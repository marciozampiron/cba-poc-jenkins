/*
 * Acoes de scaffolder para ENTREGAR por GitOps:
 *
 *   poc:gitops:promote -> abre um PR no repo GitOps copiando a versao de um
 *                         ambiente para o proximo (dev -> qa, qa -> prd)
 *
 * O portal nao aplica nada no cluster: ele so abre o pedido de mudanca (PR).
 * O merge e a aprovacao; quem aplica e o Argo CD. Em QA o merge e automatico,
 * mas so depois que a validacao do repo GitOps (GitHub Actions) passar. Em PRD
 * o PR fica aberto para aprovacao humana.
 *
 * Estrutura do repo GitOps (GITOPS_REPO):
 *   apps/<system>/envs/<env>/<component>/kustomization.yaml   configuracao do ambiente
 *   apps/<system>/envs/<env>/<component>/version/kustomization.yaml
 *       a versao: k8s/base?ref=<commit> + imagem :<tag> (gravada pela esteira em dev)
 */
import {
  coreServices,
  createBackendModule,
} from '@backstage/backend-plugin-api';
import {
  createTemplateAction,
  scaffolderActionsExtensionPoint,
} from '@backstage/plugin-scaffolder-node';
import {
  DefaultGithubCredentialsProvider,
  ScmIntegrations,
} from '@backstage/integration';
import { readFileSync } from 'node:fs';
import https from 'node:https';

const KUBERNETES_ID = 'backstage.io/kubernetes-id';
// Unico caminho permitido: nao existe opcao para pular de dev direto para prd.
const PROMOTIONS: Record<string, { from: string; to: string }> = {
  'dev-qa': { from: 'dev', to: 'qa' },
  'qa-prd': { from: 'qa', to: 'prd' },
};
// Nome do job de validacao em .github/workflows/validate.yml do repo GitOps.
const VALIDATION_CHECK = 'kustomize';
const VALIDATION_TIMEOUT_MS = 4 * 60_000;

/** "system:default/checkout" ou "checkout" -> "checkout" */
function systemName(ref: string): string {
  return ref.split('/').pop()!.replace(/^system:/, '');
}

/** https://github.com/dono/poc-gitops(.git) -> "dono/poc-gitops" */
function gitopsRepo(): string {
  const url = process.env.GITOPS_REPO ?? '';
  const match = url.match(/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
  if (!match) {
    throw new Error('GITOPS_REPO nao configurado no Backstage (ex.: https://github.com/<dono>/poc-gitops.git).');
  }
  return `${match[1]}/${match[2]}`;
}

/** URL publica de cada ambiente (ingress-nginx + `make port-forward`). */
function envUrl(system: string, env: string): string {
  return env === 'prd'
    ? `http://${system}.localhost:8088`
    : `http://${system}-${env}.localhost:8088`;
}

type Version = { repo: string; ref: string; tags: string[] };

/** Le `<repo>//k8s/base?ref=<sha>` e as tags de imagem de um version/kustomization.yaml. */
function parseVersion(text: string): Version {
  const base = text.match(/-\s+(https:\/\/\S+?)\/\/k8s\/base\?ref=([0-9a-f]{7,40})/);
  if (!base) throw new Error('version/kustomization.yaml sem `//k8s/base?ref=<commit>`.');
  const tags = [...text.matchAll(/newTag:\s*"?([^"\s}]+)"?/g)].map(m => m[1]);
  return { repo: base[1], ref: base[2], tags };
}

// --- Kubernetes (somente leitura): o mesmo ServiceAccount da aba Kubernetes ---
const SA_DIR = '/var/run/secrets/kubernetes.io/serviceaccount';

function k8sGet(path: string): Promise<any> {
  const token = readFileSync(`${SA_DIR}/token`, 'utf8');
  const ca = readFileSync(`${SA_DIR}/ca.crt`);
  return new Promise((resolve, reject) => {
    const req = https.request(
      { host: 'kubernetes.default.svc', port: 443, path, method: 'GET', ca, headers: { Authorization: `Bearer ${token}` } },
      res => {
        let body = '';
        res.on('data', chunk => (body += chunk));
        res.on('end', () => {
          if ((res.statusCode ?? 0) >= 400) {
            reject(new Error(`GET ${path} -> HTTP ${res.statusCode}: ${body}`));
          } else {
            resolve(JSON.parse(body));
          }
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/**
 * Guardrail: so promove o que esta rodando e saudavel na origem. Procura os
 * Deployments da aplicacao no namespace <system>-<env> cuja imagem tem a tag da
 * versao; todos precisam estar com as replicas atualizadas e prontas.
 */
async function assertHealthy(system: string, env: string, tag: string): Promise<string[]> {
  const ns = `${system}-${env}`;
  const selector = encodeURIComponent(`${KUBERNETES_ID}=${system}`);
  const list = await k8sGet(`/apis/apps/v1/namespaces/${ns}/deployments?labelSelector=${selector}`);
  const running = (list.items ?? []).filter((d: any) =>
    d.spec.template.spec.containers.some((c: any) => String(c.image).endsWith(`:${tag}`)),
  );
  if (running.length === 0) {
    throw new Error(`A versao ${tag} nao esta rodando em ${ns}: o Argo CD ja sincronizou ${env}?`);
  }
  for (const d of running) {
    const want = d.spec.replicas ?? 1;
    const { readyReplicas = 0, updatedReplicas = 0 } = d.status ?? {};
    if (readyReplicas < want || updatedReplicas < want) {
      throw new Error(
        `${ns}/${d.metadata.name} nao esta saudavel (${readyReplicas}/${want} prontas): nada foi promovido.`,
      );
    }
  }
  return running.map((d: any) => `${ns}/${d.metadata.name}`);
}

export default createBackendModule({
  pluginId: 'scaffolder',
  moduleId: 'poc-gitops',
  register(env) {
    env.registerInit({
      deps: {
        scaffolder: scaffolderActionsExtensionPoint,
        config: coreServices.rootConfig,
      },
      async init({ scaffolder, config }) {
        const credentials = DefaultGithubCredentialsProvider.fromIntegrations(
          ScmIntegrations.fromConfig(config),
        );

        /** Chamada a API do GitHub no repo GitOps com o token da integracao. */
        async function gh(repo: string, method: string, path: string, body?: unknown): Promise<any> {
          const { token } = await credentials.getCredentials({ url: `https://github.com/${repo}` });
          const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
            method,
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/vnd.github+json',
              ...(body !== undefined && { 'Content-Type': 'application/json' }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
          });
          if (res.status === 404 && method === 'GET') return undefined;
          if (!res.ok) {
            throw new Error(`GitHub ${method} ${path} -> HTTP ${res.status}: ${await res.text()}`);
          }
          return res.status === 204 ? {} : res.json();
        }

        async function readFile(repo: string, path: string): Promise<string | undefined> {
          const file = await gh(repo, 'GET', `/contents/${path}?ref=main`);
          return file && Buffer.from(file.content, 'base64').toString('utf8');
        }

        scaffolder.addActions(
          createTemplateAction({
            id: 'poc:gitops:promote',
            description:
              'Abre um PR no repo GitOps promovendo a versao de um ambiente para o proximo (dev -> qa -> prd). Em QA faz o merge apos a validacao.',
            schema: {
              input: {
                system: z => z.string(),
                component: z => z.string().default('todos'),
                promotion: z => z.enum(['dev-qa', 'qa-prd']),
                reason: z => z.string().optional(),
                autoMergeQa: z => z.boolean().default(true),
              },
              output: {
                prUrl: z => z.string(),
                merged: z => z.boolean(),
                status: z => z.string(),
                changes: z => z.array(z.string()),
                envUrl: z => z.string(),
                argoUrl: z => z.string(),
              },
            },
            async handler(ctx) {
              const name = systemName(ctx.input.system);
              const { from, to } = PROMOTIONS[ctx.input.promotion];
              const repo = gitopsRepo();
              const base = `apps/${name}/envs`;

              // Componentes do sistema na origem (pastas de apps/<system>/envs/<from>/).
              const listing = await gh(repo, 'GET', `/contents/${base}/${from}?ref=main`);
              if (!listing) throw new Error(`${name} nao tem ambiente ${from} no repo GitOps (${repo}).`);
              const all: string[] = listing.filter((e: any) => e.type === 'dir').map((e: any) => e.name);
              const wanted = ctx.input.component === 'todos' ? all : all.filter(c => c === ctx.input.component);
              if (wanted.length === 0) {
                throw new Error(`Componente "${ctx.input.component}" nao existe em ${name}/${from}.`);
              }

              const files: { path: string; content: string }[] = [];
              const rows: string[] = [];
              const changes: string[] = [];
              for (const component of wanted) {
                const srcPath = `${base}/${from}/${component}/version/kustomization.yaml`;
                const dstPath = `${base}/${to}/${component}/version/kustomization.yaml`;
                const src = await readFile(repo, srcPath);
                if (!src) throw new Error(`Nao existe ${srcPath}.`);
                // A configuracao do ambiente (replicas, host) nasce por PR proprio,
                // nao pela promocao.
                if (!(await readFile(repo, `${base}/${to}/${component}/kustomization.yaml`))) {
                  throw new Error(`${name}/${component} ainda nao tem configuracao em ${to}.`);
                }
                const dst = await readFile(repo, dstPath);
                const next = parseVersion(src);
                const current = dst ? parseVersion(dst) : undefined;
                if (current?.ref === next.ref) {
                  ctx.logger.info(`${component}: ${to} ja esta em ${next.ref.slice(0, 12)}; nada a promover.`);
                  continue;
                }
                const healthy = await assertHealthy(name, from, next.tags[0]);
                ctx.logger.info(`${component}: ${next.ref.slice(0, 12)} saudavel em ${healthy.join(', ')}`);

                files.push({ path: dstPath, content: src });
                const was = current ? current.ref.slice(0, 12) : '(nenhuma)';
                const diff = current ? `[diff](${next.repo}/compare/${current.ref}...${next.ref})` : '—';
                rows.push(`| ${component} | \`${was}\` | \`${next.ref.slice(0, 12)}\` | ${diff} |`);
                changes.push(`${component}: ${was} -> ${next.ref.slice(0, 12)}`);
              }

              const argoUrl = `http://localhost:8090/applications?search=${name}`;
              if (files.length === 0) {
                ctx.output('prUrl', '');
                ctx.output('merged', false);
                ctx.output('status', `Nada a promover: ${to} ja esta na mesma versao de ${from}.`);
                ctx.output('changes', []);
                ctx.output('envUrl', envUrl(name, to));
                ctx.output('argoUrl', argoUrl);
                return;
              }

              // Um commit so, numa branch nova a partir da main (API Git Data).
              const requester = ctx.user?.ref ?? 'desconhecido';
              const title = `${name}: promove ${from} -> ${to}`;
              const head = (await gh(repo, 'GET', '/git/ref/heads/main')).object.sha;
              const headCommit = await gh(repo, 'GET', `/git/commits/${head}`);
              const tree = await gh(repo, 'POST', '/git/trees', {
                base_tree: headCommit.tree.sha,
                tree: files.map(f => ({ path: f.path, mode: '100644', type: 'blob', content: f.content })),
              });
              const commit = await gh(repo, 'POST', '/git/commits', {
                message: `${title}\n\nPedido por ${requester} pelo Backstage.`,
                tree: tree.sha,
                parents: [head],
                author: { name: 'Backstage (POC)', email: 'backstage@poc.invalid' },
              });
              const branch = `promote/${name}-${to}-${Date.now()}`;
              await gh(repo, 'POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commit.sha });

              const autoMerge = to === 'qa' && ctx.input.autoMergeQa;
              const checklist = [
                `- [ ] versao saudavel em \`${from}\` (verificado pelo portal antes de abrir o PR)`,
                `- [ ] testes/validacao de \`${from}\` OK`,
                ...(to === 'prd' ? ['- [ ] janela de mudanca / GMUD'] : []),
              ];
              const body = [
                `Promocao **${from} -> ${to}** de \`${name}\`, pedida por \`${requester}\` pelo Backstage.`,
                ...(ctx.input.reason ? ['', `**Motivo:** ${ctx.input.reason}`] : []),
                '',
                `| Componente | ${to} hoje | Nova versao | Mudancas |`,
                '|---|---|---|---|',
                ...rows,
                '',
                autoMerge
                  ? '**QA e self-service:** o portal faz o merge assim que a validacao (`kustomize`) passar.'
                  : '**Aguardando aprovacao:** o merge deste PR aplica a mudanca em producao (Argo CD).',
                '',
                ...checklist,
              ].join('\n');
              const pr = await gh(repo, 'POST', '/pulls', { title, head: branch, base: 'main', body });
              ctx.logger.info(`PR aberto: ${pr.html_url}`);

              let merged = false;
              let status = `PR aberto, aguardando aprovacao: o merge aplica em ${to}.`;
              if (autoMerge) {
                // Guardrail: so faz o merge com a validacao do repo GitOps verde.
                ctx.logger.info(`Aguardando a validacao "${VALIDATION_CHECK}" do PR...`);
                const deadline = Date.now() + VALIDATION_TIMEOUT_MS;
                let conclusion: string | undefined;
                while (Date.now() < deadline) {
                  const runs = await gh(repo, 'GET', `/commits/${commit.sha}/check-runs?check_name=${VALIDATION_CHECK}`);
                  const run = runs?.check_runs?.[0];
                  if (run?.status === 'completed') {
                    conclusion = run.conclusion;
                    break;
                  }
                  await new Promise(r => setTimeout(r, 10_000));
                }
                if (conclusion !== 'success') {
                  throw new Error(
                    `Validacao do PR ${conclusion ? `terminou com "${conclusion}"` : 'nao terminou a tempo'}; o merge NAO foi feito: ${pr.html_url}`,
                  );
                }
                await gh(repo, 'PUT', `/pulls/${pr.number}/merge`, {
                  merge_method: 'squash',
                  commit_title: `${title} (#${pr.number})`,
                });
                await gh(repo, 'DELETE', `/git/refs/heads/${branch}`);
                merged = true;
                status = `Validacao OK e merge feito: o Argo CD aplica em ${to} em ate ~1 min.`;
                ctx.logger.info(status);
              }

              ctx.output('prUrl', pr.html_url);
              ctx.output('merged', merged);
              ctx.output('status', status);
              ctx.output('changes', changes);
              ctx.output('envUrl', envUrl(name, to));
              ctx.output('argoUrl', argoUrl);
            },
          }),
        );
      },
    });
  },
});
