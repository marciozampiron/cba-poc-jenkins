/*
 * Acoes de scaffolder para OPERAR e DESCOMISSIONAR uma
 * aplicacao do golden path:
 *
 *   poc:kubernetes:scale-app    -> ajusta o numero de replicas
 *   poc:kubernetes:rollback-app -> volta os Deployments para a revisao anterior
 *   poc:app:confirm             -> exige que o usuario digite o nome da aplicacao
 *   poc:kubernetes:delete-app   -> remove Deployments/Services/Ingresses do namespace `apps`
 *   poc:github:delete-repos     -> apaga os repositorios no GitHub
 *   poc:catalog:unregister-app  -> remove System, Components e API do catalogo
 *
 * Tudo parte do System no catalogo: os componentes dele dizem de quais
 * repositorios vieram (anotacao managed-by-origin-location) e qual label
 * identifica os workloads (backstage.io/kubernetes-id = nome do System).
 */
import {
  coreServices,
  createBackendModule,
} from '@backstage/backend-plugin-api';
import {
  createTemplateAction,
  scaffolderActionsExtensionPoint,
} from '@backstage/plugin-scaffolder-node';
import { catalogServiceRef } from '@backstage/plugin-catalog-node';
import {
  DefaultGithubCredentialsProvider,
  ScmIntegrations,
} from '@backstage/integration';
import { readFileSync } from 'node:fs';
import https from 'node:https';

const KUBERNETES_ID = 'backstage.io/kubernetes-id';
const ORIGIN_LOCATION = 'backstage.io/managed-by-origin-location';
const GOLDEN_PATH_TOPIC = 'golden-path';

/** "system:default/checkout" ou "checkout" -> "checkout" */
function systemName(ref: string): string {
  return ref.split('/').pop()!.replace(/^system:/, '');
}

type CatalogEntity = {
  kind: string;
  metadata: {
    name: string;
    uid?: string;
    annotations?: Record<string, string>;
  };
};

type Catalog = {
  getEntities(
    req: { filter: Record<string, string>[] },
    opts: { credentials: unknown },
  ): Promise<{ items: CatalogEntity[] }>;
};

/** O System e tudo que declara `spec.system` igual a ele. */
async function appEntities(
  catalog: Catalog,
  name: string,
  credentials: unknown,
): Promise<CatalogEntity[]> {
  const { items } = await catalog.getEntities(
    {
      filter: [
        { kind: 'System', 'metadata.name': name },
        { 'spec.system': name },
      ],
    },
    { credentials },
  );
  return items;
}

/** owner/repo de cada repositorio de onde as entidades foram registradas. */
function githubRepos(entities: CatalogEntity[]): string[] {
  const repos = new Set<string>();
  for (const entity of entities) {
    const origin = entity.metadata.annotations?.[ORIGIN_LOCATION] ?? '';
    const match = origin.match(/github\.com\/([^/]+)\/([^/]+)/);
    if (match) repos.add(`${match[1]}/${match[2]}`);
  }
  return [...repos];
}

// --- Kubernetes: API do cluster com o token do ServiceAccount do pod ---------
const SA_DIR = '/var/run/secrets/kubernetes.io/serviceaccount';

function k8s(
  method: string,
  path: string,
  patch?: { contentType: string; body: unknown },
): Promise<any> {
  const token = readFileSync(`${SA_DIR}/token`, 'utf8');
  const ca = readFileSync(`${SA_DIR}/ca.crt`);
  const payload = patch ? JSON.stringify(patch.body) : undefined;
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: 'kubernetes.default.svc',
        port: 443,
        path,
        method,
        ca,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(patch && { 'Content-Type': patch.contentType }),
        },
      },
      res => {
        let body = '';
        res.on('data', chunk => (body += chunk));
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          if (status >= 400 && status !== 404) {
            reject(new Error(`${method} ${path} -> HTTP ${status}: ${body}`));
          } else {
            resolve(body ? JSON.parse(body) : {});
          }
        });
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

const REVISION = 'deployment.kubernetes.io/revision';

/** Deployments da aplicacao; `component` (ex.: "bff") filtra pelo sufixo do nome. */
async function appDeployments(
  ns: string,
  name: string,
  component?: string,
): Promise<any[]> {
  const selector = encodeURIComponent(`${KUBERNETES_ID}=${name}`);
  const list = await k8s(
    'GET',
    `/apis/apps/v1/namespaces/${ns}/deployments?labelSelector=${selector}`,
  );
  const items: any[] = list.items ?? [];
  if (!component || component === 'todos') return items;
  return items.filter(d => d.metadata.name.endsWith(`-${component}`));
}

export default createBackendModule({
  pluginId: 'scaffolder',
  moduleId: 'poc-decommission',
  register(env) {
    env.registerInit({
      deps: {
        scaffolder: scaffolderActionsExtensionPoint,
        catalog: catalogServiceRef,
        config: coreServices.rootConfig,
      },
      async init({ scaffolder, catalog, config }) {
        const github = DefaultGithubCredentialsProvider.fromIntegrations(
          ScmIntegrations.fromConfig(config),
        );

        scaffolder.addActions(
          createTemplateAction({
            id: 'poc:kubernetes:scale-app',
            description:
              'Ajusta as replicas dos Deployments da aplicacao (label backstage.io/kubernetes-id).',
            schema: {
              input: {
                system: z => z.string(),
                replicas: z => z.number().int().min(0).max(5),
                component: z => z.string().default('todos'),
                namespace: z => z.string().default('apps'),
              },
              output: { scaled: z => z.array(z.string()) },
            },
            async handler(ctx) {
              const name = systemName(ctx.input.system);
              const ns = ctx.input.namespace ?? 'apps';
              const deployments = await appDeployments(ns, name, ctx.input.component);
              if (deployments.length === 0) {
                throw new Error(
                  `Nenhum Deployment de ${name} em ${ns}: a esteira ja fez o deploy?`,
                );
              }
              const scaled: string[] = [];
              for (const d of deployments) {
                const before = d.spec.replicas;
                await k8s(
                  'PATCH',
                  `/apis/apps/v1/namespaces/${ns}/deployments/${d.metadata.name}/scale`,
                  {
                    contentType: 'application/merge-patch+json',
                    body: { spec: { replicas: ctx.input.replicas } },
                  },
                );
                ctx.logger.info(
                  `${d.metadata.name}: ${before} -> ${ctx.input.replicas} replica(s)`,
                );
                scaled.push(`${d.metadata.name}: ${before} -> ${ctx.input.replicas}`);
              }
              ctx.output('scaled', scaled);
            },
          }),

          createTemplateAction({
            id: 'poc:kubernetes:rollback-app',
            description:
              'Volta cada Deployment da aplicacao para a revisao anterior (equivale a kubectl rollout undo).',
            schema: {
              input: {
                system: z => z.string(),
                component: z => z.string().default('todos'),
                namespace: z => z.string().default('apps'),
              },
              output: { rolledBack: z => z.array(z.string()) },
            },
            async handler(ctx) {
              const name = systemName(ctx.input.system);
              const ns = ctx.input.namespace ?? 'apps';
              const deployments = await appDeployments(ns, name, ctx.input.component);
              if (deployments.length === 0) {
                throw new Error(`Nenhum Deployment de ${name} em ${ns}.`);
              }
              const selector = encodeURIComponent(`${KUBERNETES_ID}=${name}`);
              const replicaSets: any[] =
                (await k8s('GET', `/apis/apps/v1/namespaces/${ns}/replicasets?labelSelector=${selector}`))
                  .items ?? [];

              const rolledBack: string[] = [];
              for (const d of deployments) {
                const current = Number(d.metadata.annotations?.[REVISION] ?? 0);
                // ReplicaSets deste Deployment, da revisao mais nova para a mais antiga.
                const previous = replicaSets
                  .filter(rs => rs.metadata.ownerReferences?.some((o: any) => o.uid === d.metadata.uid))
                  .map(rs => ({ rs, revision: Number(rs.metadata.annotations?.[REVISION] ?? 0) }))
                  .filter(({ revision }) => revision > 0 && revision < current)
                  .sort((a, b) => b.revision - a.revision)[0];
                if (!previous) {
                  ctx.logger.warn(
                    `${d.metadata.name}: sem revisao anterior (revisao atual ${current}); nada a fazer.`,
                  );
                  continue;
                }
                // Mesmo procedimento do `kubectl rollout undo`: copia o template
                // de pod do ReplicaSet antigo, sem o label gerado pelo controller.
                const template = previous.rs.spec.template;
                delete template.metadata?.labels?.['pod-template-hash'];
                await k8s(
                  'PATCH',
                  `/apis/apps/v1/namespaces/${ns}/deployments/${d.metadata.name}`,
                  {
                    contentType: 'application/json-patch+json',
                    body: [{ op: 'replace', path: '/spec/template', value: template }],
                  },
                );
                const image = template.spec.containers.map((c: any) => c.image).join(', ');
                ctx.logger.info(
                  `${d.metadata.name}: revisao ${current} -> ${previous.revision} (${image})`,
                );
                rolledBack.push(`${d.metadata.name} -> ${image}`);
              }
              if (rolledBack.length === 0) {
                throw new Error(
                  'Nenhum Deployment tem revisao anterior: faca um segundo deploy (commit na main) antes do rollback.',
                );
              }
              ctx.output('rolledBack', rolledBack);
            },
          }),

          createTemplateAction({
            id: 'poc:app:confirm',
            description:
              'Interrompe o template se o nome digitado nao for o da aplicacao.',
            schema: {
              input: {
                system: z => z.string().describe('entityRef do System'),
                confirmation: z => z.string().describe('Nome digitado'),
              },
            },
            async handler(ctx) {
              const name = systemName(ctx.input.system);
              if (ctx.input.confirmation.trim() !== name) {
                throw new Error(
                  `Confirmacao nao confere: digite exatamente "${name}". Nada foi removido.`,
                );
              }
              ctx.logger.info(`Confirmado: removendo a aplicacao ${name}`);
            },
          }),

          createTemplateAction({
            id: 'poc:kubernetes:delete-app',
            description:
              'Remove Deployments, Services e Ingresses com o label backstage.io/kubernetes-id da aplicacao.',
            schema: {
              input: {
                system: z => z.string(),
                namespace: z => z.string().default('apps'),
              },
              output: { deleted: z => z.array(z.string()) },
            },
            async handler(ctx) {
              const name = systemName(ctx.input.system);
              const ns = ctx.input.namespace ?? 'apps';
              const selector = encodeURIComponent(`${KUBERNETES_ID}=${name}`);
              const kinds = [
                { kind: 'deployment', base: `/apis/apps/v1/namespaces/${ns}/deployments` },
                { kind: 'service', base: `/api/v1/namespaces/${ns}/services` },
                { kind: 'ingress', base: `/apis/networking.k8s.io/v1/namespaces/${ns}/ingresses` },
              ];
              const deleted: string[] = [];
              for (const { kind, base } of kinds) {
                const list = await k8s('GET', `${base}?labelSelector=${selector}`);
                for (const item of list.items ?? []) {
                  const itemName = item.metadata.name;
                  // Background: o Kubernetes apaga ReplicaSets e Pods em seguida.
                  await k8s('DELETE', `${base}/${itemName}?propagationPolicy=Background`);
                  ctx.logger.info(`Removido ${kind}/${itemName} do namespace ${ns}`);
                  deleted.push(`${kind}/${itemName}`);
                }
              }
              if (deleted.length === 0) {
                ctx.logger.info(`Nenhum workload de ${name} encontrado em ${ns}.`);
              }
              ctx.output('deleted', deleted);
            },
          }),

          createTemplateAction({
            id: 'poc:github:delete-repos',
            description:
              'Apaga os repositorios do GitHub de onde a aplicacao foi registrada.',
            schema: {
              input: { system: z => z.string() },
              output: { deleted: z => z.array(z.string()) },
            },
            async handler(ctx) {
              const name = systemName(ctx.input.system);
              const credentials = await ctx.getInitiatorCredentials();
              const repos = githubRepos(await appEntities(catalog, name, credentials));
              if (repos.length === 0) {
                ctx.logger.info(`Nenhum repositorio do GitHub associado a ${name}.`);
              }
              const deleted: string[] = [];
              for (const repo of repos) {
                const url = `https://github.com/${repo}`;
                const { token } = await github.getCredentials({ url });
                const headers = {
                  Authorization: `Bearer ${token}`,
                  Accept: 'application/vnd.github+json',
                };
                const api = `https://api.github.com/repos/${repo}`;

                const info = await fetch(api, { headers });
                if (info.status === 404) {
                  ctx.logger.info(`${repo} ja nao existe.`);
                  continue;
                }
                const { topics = [] } = (await info.json()) as { topics?: string[] };
                // Guardrail: so apaga o que o golden path criou.
                if (!topics.includes(GOLDEN_PATH_TOPIC)) {
                  throw new Error(
                    `${repo} nao tem o topico "${GOLDEN_PATH_TOPIC}"; por seguranca nao sera apagado.`,
                  );
                }

                const res = await fetch(api, { method: 'DELETE', headers });
                if (res.status === 403) {
                  throw new Error(
                    `Sem permissao para apagar ${repo}: o token do GitHub precisa do escopo delete_repo.`,
                  );
                }
                if (!res.ok && res.status !== 404) {
                  throw new Error(`Falha ao apagar ${repo}: HTTP ${res.status} ${await res.text()}`);
                }
                ctx.logger.info(`Repositorio apagado: ${url}`);
                deleted.push(repo);
              }
              ctx.output('deleted', deleted);
            },
          }),

          createTemplateAction({
            id: 'poc:catalog:unregister-app',
            description:
              'Remove do catalogo as locations da aplicacao e as entidades que sobrarem.',
            schema: {
              input: { system: z => z.string() },
              output: { removed: z => z.array(z.string()) },
            },
            async handler(ctx) {
              const name = systemName(ctx.input.system);
              const credentials = await ctx.getInitiatorCredentials();
              const opts = { credentials };
              const entities = await appEntities(catalog, name, credentials);

              const origins = new Set(
                entities
                  .map(e => e.metadata.annotations?.[ORIGIN_LOCATION])
                  .filter((ref): ref is string => !!ref),
              );
              for (const ref of origins) {
                const location = await catalog.getLocationByRef(ref, opts);
                if (location) {
                  await catalog.removeLocationById(location.id, opts);
                  ctx.logger.info(`Location removida: ${ref}`);
                }
              }

              // O que nao saiu junto com a location e removido entidade a entidade.
              const removed = entities.map(e => `${e.kind}:${e.metadata.name}`);
              for (const entity of await appEntities(catalog, name, credentials)) {
                if (entity.metadata.uid) {
                  await catalog.removeEntityByUid(entity.metadata.uid, opts);
                }
              }
              ctx.logger.info(`Removidos do catalogo: ${removed.join(', ') || 'nada'}`);
              ctx.output('removed', removed);
            },
          }),
        );
      },
    });
  },
});
