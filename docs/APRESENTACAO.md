# Roteiro da apresentação (1 hora): Golden Path com Backstage, Jenkins, Argo CD e Kubernetes

Mensagem central: **o desenvolvedor faz o ciclo de vida inteiro da aplicação pelo portal**: criar, entregar, promover até produção, entender, operar e remover. Ele não precisa de `kubectl`, não abre ticket e não configura pipeline. A plataforma põe os guardrails no caminho, e o **Git é a fonte da verdade** do que roda em cada ambiente.

## Agenda

| Tempo | Bloco | Onde |
| --- | --- | --- |
| 0:00 – 0:04 | 1. Abertura: o problema | slides / fala |
| 0:04 – 0:10 | 2. Arquitetura da POC | diagrama abaixo |
| 0:10 – 0:14 | 3. Tour do portal | Backstage |
| 0:14 – 0:21 | 4. Criar uma aplicação ao vivo (`checkout`) | Backstage + GitHub |
| 0:21 – 0:29 | 5. Entregar: esteira e release em dev | Jenkins + poc-gitops + Argo CD |
| 0:29 – 0:38 | 6. Promover: dev → qa → prd | Backstage + GitHub + Argo CD + app |
| 0:38 – 0:43 | 7. Entender: catálogo, API e docs | Backstage |
| 0:43 – 0:48 | 8. Operar pelo Git: `selfHeal` e rollback | terminal + Argo CD + GitHub |
| 0:48 – 0:52 | 9. Remover a aplicação | Backstage + GitHub + Jenkins |
| 0:52 – 0:55 | 10. Fechamento e próximos passos | fala |
| 0:55 – 1:00 | Perguntas | |

Duas aplicações:
- **`vitrine`**: já pronta, nos três ambientes. **prd** está na v3; **dev** e **qa** estão na v4. Mostra esteira, promoção até produção e operação sem esperar build.
- **`checkout`**: criada ao vivo, entregue em dev pela esteira e removida no fim.

---

## Antes de começar (15 min antes)

```bash
kubectl config use-context platform-poc
kubectl -n platform-poc get pods        # backstage, jenkins e registry Running
kubectl -n argocd get applications      # vitrine-{bff,frontend}-{dev,qa,prd}: Synced / Healthy
make port-forward                        # deixe este terminal aberto
make jenkins-password                    # login do Jenkins
make argocd-password                     # login do Argo CD (admin)
```

Confira e deixe abertas, nesta ordem:
1. Backstage: <http://localhost:7007> (entre como Guest).
2. Backstage: `vitrine-frontend` → aba **Kubernetes**.
3. Jenkins: <http://localhost:8080> → *POC — Golden Path*.
4. Argo CD: <http://localhost:8090> → filtro `vitrine` (6 Applications verdes).
5. GitHub: repositório `poc-gitops` → *Commits* e *Pull requests*.
6. Aplicação em prd: <http://vitrine.localhost:8088>. Deve mostrar "— v3".
7. Aplicação em qa: <http://vitrine-qa.localhost:8088>. Deve mostrar "— v4".
8. GitHub: a sua conta, na lista de repositórios.

Não reinicie cluster nem pods depois disso: o catálogo é efêmero e perderia a `vitrine`. Se acontecer, registre de novo os `catalog-info.yaml` (*Create → Register Existing Component*) e reinicie o `make port-forward`.

---

## 1. Abertura: o problema (4 min)

> "Para colocar um serviço novo em produção, um time precisa de repositório, padrão de código, pipeline, imagem, registry, manifests, permissão no cluster, ambientes de teste, um processo de aprovação para produção e documentação. Hoje isso é ticket, copiar e colar de outro projeto e dias de espera."

> "Engenharia de plataforma é tratar isso como produto: um **caminho pavimentado** (golden path), em que o jeito certo é também o jeito mais fácil."

Quatro ideias para a plateia guardar:
- **Autosserviço:** o dev resolve sozinho, pelo portal.
- **Guardrails, não portões:** segurança e padrão já vêm no caminho.
- **Tudo como código:** catálogo, pipeline, infraestrutura, ambientes e documentação vivem em repositórios.
- **O Git é a fonte da verdade:** promover, aprovar e voltar versão são pull requests.

## 2. Arquitetura da POC (6 min)

Mostre o diagrama [docs/diagramas/01-arquitetura.png](diagramas/01-arquitetura.png) ou esta versão em texto:

```text
 Desenvolvedor
      |  formulário
      v
 +-----------+  cria repos   +--------------------+  descobre (tópico golden-path)  +---------+
 | Backstage | ------------> | GitHub             | <------------------------------ | Jenkins |
 |  (portal) | <-- catálogo  |  repos das apps    |                                 |  (CI)   |
 |           | -- PR de ---> |  poc-gitops        | <-- commit da versão em dev --- |         |
 +-----------+   promoção    +--------------------+                                 +---------+
      |  lê pods/logs                  ^  polling 30 s                                   |  push
      v                                |                                                 v
 +------------------------------------ Minikube ------------------------------------------------+
 |  platform-poc: backstage, jenkins (+ docker-in-docker), registry 10.96.0.50:5000              |
 |  argocd:       Argo CD (ApplicationSet golden-path) --- sync --->                             |
 |  <app>-dev / <app>-qa / <app>-prd: <app>-frontend, <app>-bff, Ingress                          |
 +-----------------------------------------------------------------------------------------------+
```

Pontos para falar:
- **Backstage:** portal e catálogo. Templates criam, promovem e operam as aplicações; plugins mostram Jenkins, Kubernetes, APIs e docs na mesma página.
- **Jenkins:** CI configurado 100% como código (CasC + Job DSL). Varre a conta do GitHub e cria os pipelines sozinho. **Não tem acesso ao cluster:** a entrega dele é um commit no repositório GitOps.
- **Argo CD:** o CD. Lê o `poc-gitops` e aplica cada ambiente. Pasta nova no Git vira aplicação nova; mudança manual no cluster é desfeita.
- **Kubernetes:** a plataforma roda em `platform-poc`; cada aplicação tem três namespaces, `-dev`, `-qa` e `-prd`.
- **Mínimo privilégio:**
  - o Jenkins não tem permissão nenhuma no cluster;
  - o Argo CD só cria workloads nos namespaces de ambiente, nunca Secrets nem RBAC;
  - o Backstage só lê o cluster.

## 3. Tour do portal (4 min)

- **Catálogo:** Systems, Components, APIs, Groups. Filtre por *Kind*.
- Abra o System `vitrine`: dono, componentes, API e links.
  > "Ninguém cadastrou isso à mão: cada repositório tem um `catalog-info.yaml`."
- **Create:** mostre os 6 templates.
  - criar: *Aplicacao Full-stack* e *Frontend com BFF*;
  - entregar entre ambientes: *Promover aplicacao*;
  - operar: *Escalar aplicacao* e *Rollback da aplicacao*;
  - remover: *Remover aplicacao*.

## 4. Criar uma aplicação ao vivo (7 min)

*Create → Aplicacao Full-stack (React + BFF)*:
- Nome `checkout`. Mostre a validação: tente `Checkout_1`.
- Descrição, time dono `guests`, owner do GitHub = sua conta, visibilidade pública.
- Enquanto roda, explique os passos: gerar código, criar o repositório, registrar no catálogo. Isso acontece duas vezes, uma para o BFF e outra para o frontend.

Abra `checkout-bff` no GitHub e passeie pelos arquivos:

| Arquivo | O que mostra |
| --- | --- |
| `Jenkinsfile` | a esteira já vem no repositório, com o estágio `Release` |
| `Makefile` | o mesmo `make test` roda no laptop e no Jenkins; `make release` é a entrega GitOps |
| `Dockerfile` | imagem padronizada, `npm ci` com lockfile |
| `k8s/base` | Deployment + Service com label do catálogo: a base que o repositório GitOps referencia |
| `docs/` + `mkdocs.yml` | documentação desde o primeiro commit |
| `catalog-info.yaml` | System, Component e API |

Mostre também o tópico `golden-path` e a branch `main` protegida. Depois rode no terminal:

```bash
make scan-now
```

> "Nenhum template de pipeline para copiar e colar: o padrão da empresa já vem dentro do repositório."

## 5. Entregar: esteira e release em dev (8 min)

Enquanto a `checkout` builda, use a **vitrine**:
- Jenkins → *POC — Golden Path* → `vitrine-bff` → branch `main`: um build por merge.
- GitHub → `vitrine-bff` → *Pull requests* → *Closed*: o check `continuous-integration/jenkins/pr-merge` verde. Depois do merge, o Jenkins remove o job do PR, então a prova da validação fica no GitHub.
  > "Toda versão entrou por pull request, validado pelo Jenkins antes do merge. Nem o dono do repositório publica direto na `main`."
- Abra o último build da `main` e mostre os estágios: **Scan** (gitleaks + trivy) → Install → Test → Build → Image → Push → **Release**.
  > "Segredo vazado ou CVE crítica com correção disponível quebram a esteira antes de virar imagem."
- Abra o log do **Release**: `gitops-release: vitrine/bff em dev -> <commit>`.
  > "A esteira não faz deploy. Ela só grava no Git qual versão deve rodar em dev. O Jenkins nem tem credencial do cluster."
- GitHub → `poc-gitops` → *Commits*: os commits `vitrine/bff: dev -> ...` do `Jenkins (POC)`. Abra `apps/vitrine/envs/dev/bff/version/kustomization.yaml`:
  > "Uma versão é um SHA: os manifests vêm de `k8s/base?ref=<commit>` e a imagem tem a tag do mesmo commit."
- Argo CD → `vitrine-bff-dev`: Synced/Healthy, a árvore de recursos e o histórico de sync.
  > "O Argo CD viu o commit e aplicou. Ninguém cadastrou essa aplicação no Argo CD: a pasta no Git virou Application."
- Volte para o Jenkins: os pipelines da `checkout` estão rodando ou verdes. Em até 30 s depois do Release, o Argo CD cria `checkout-bff-dev` e `checkout-frontend-dev`. Se der tempo, abra <http://checkout-dev.localhost:8088>.

## 6. Promover: dev → qa → prd (9 min)

Use a **vitrine**: qa está na v4, e prd ainda na v3.

- Mostre as duas abas: <http://vitrine-qa.localhost:8088> ("— v4") e <http://vitrine.localhost:8088> ("— v3").
- *Create → Promover aplicacao*: `vitrine`, **`dev -> qa`**.
  - Resultado: **"Nada a promover"**, e nenhum PR é aberto.
  > "Primeiro guardrail: qa já tem a mesma versão de dev, e a plataforma não cria mudança vazia."
- Mostre o campo *De onde para onde*: só existem `dev -> qa` e `qa -> prd`.
  > "Não existe atalho de dev para produção."
- *Create → Promover aplicacao*: `vitrine`, **`qa -> prd`**, Frontend e BFF, motivo "v4 validada em QA".
  - No log: a checagem de saúde em `vitrine-qa` (`... saudavel em vitrine-bff`), a abertura do PR e o fim com o **PR aguardando aprovação**.
  > "Antes de abrir o PR, a plataforma confere se essa versão está rodando e saudável em qa."
- Abra o PR pelo link da tela final:
  - a tabela "prd hoje → nova versão";
  - os links de *diff*: exatamente o código que muda em produção;
  - quem pediu, o motivo e o checklist com a GMUD;
  - o check `kustomize` verde: o PR renderiza do mesmo jeito que o Argo CD vai renderizar.
  > "QA é self-service, com merge automático depois da validação. Produção é um PR: o merge é a aprovação. Numa empresa, `envs/prd/` teria CODEOWNERS de um grupo de produção."
- Faça o **merge**. No Argo CD, `vitrine-bff-prd` e `vitrine-frontend-prd` sincronizam em até 30 s.
- Recarregue <http://vitrine.localhost:8088>: agora mostra "— v4".
  > "A versão que chegou em produção é byte a byte a que foi testada em qa. Não houve rebuild."

## 7. Entender: catálogo, API e docs (5 min)

- System `vitrine` → card **Catalog Graph**: frontend → consome API → BFF, mesmo System e mesmo time.
- `vitrine-api` → aba **Definition**: contrato OpenAPI renderizado.
- `vitrine-bff` → aba **Docs**: visão geral, esteira, ambientes e operação.
  > "Docs-as-code: a documentação está em `docs/` e muda no mesmo PR que o código."
- `vitrine-bff` → aba **Kubernetes**: pods dos três ambientes, com logs, sem `kubectl`.

## 8. Operar pelo Git: `selfHeal` e rollback (5 min)

- No terminal, tente mudar produção à mão:

  ```bash
  kubectl -n vitrine-prd scale deploy/vitrine-bff --replicas=5
  kubectl -n vitrine-prd get deploy vitrine-bff -w
  ```

  Em segundos, volta para 2 réplicas.
  > "Nem quem tem acesso ao cluster muda produção por fora. O Git manda; o Argo CD desfaz o resto."
- **Rollback:** GitHub → `poc-gitops` → o PR de promoção que acabou de entrar → **Revert** → merge. Em até 30 s, <http://vitrine.localhost:8088> volta para "— v3".
  > "Voltar versão é um revert: autor, motivo e horário ficam no histórico. Escalar é a mesma coisa, um PR mudando `replicas`."
- Se quiser deixar prd na v4 para o resto da apresentação, reverta o revert.

> Os templates *Escalar aplicacao* e *Rollback da aplicacao* do portal são do modelo anterior, que aplicava direto no namespace `apps`. Eles estão sendo migrados para abrir PR no `poc-gitops`. Não os use na demo dos ambientes GitOps.

## 9. Remover a aplicação (4 min)

A `checkout` só tem o ambiente `dev`, criado pela esteira.

1. GitHub → `poc-gitops` → apague a pasta `apps/checkout/` por PR e faça o merge. O Argo CD remove as Applications e os recursos.
2. `kubectl delete ns checkout-dev`: o Argo CD não apaga namespace criado por `CreateNamespace`.
3. *Create → Remover aplicacao*: System `checkout`. Primeiro digite um nome errado e mostre que nada é apagado. Depois digite `checkout`.
   - O resultado lista os 2 repositórios apagados e System, Components e API fora do catálogo.
4. No GitHub, os repositórios sumiram. Rode `make scan-now`: no Jenkins, os pipelines da `checkout` somem.

> "Guardrails: confirmação digitada, e só apaga repositório com o tópico `golden-path`. Qualquer outro repositório da conta é recusado."

Se o tempo estiver curto, mostre só o passo 3 e explique os passos 1 e 2.

## 10. Fechamento (3 min)

O que foi provado, em uma única tela (o portal):
- autosserviço com guardrails, de criar a remover;
- tudo como código: catálogo, pipeline, manifests, ambientes e docs;
- contrato único via `Makefile`, igual no laptop e no Jenkins;
- GitOps: a esteira não toca no cluster, a promoção é um PR e o Git é a auditoria;
- mínimo privilégio entre plataforma e aplicações.

Próximos passos para produção:
- SSO/OIDC no lugar do login Guest, com permissões por time (inclusive quem promove para prd);
- GitHub App no lugar do PAT;
- CODEOWNERS e aprovação obrigatória em `envs/prd/`;
- um cluster por ambiente, com promoção da imagem por digest;
- PostgreSQL para o Backstage;
- registry com TLS e assinatura de imagens;
- agentes Jenkins efêmeros no Kubernetes;
- webhooks do GitHub (fim do `make scan-now` e do polling);
- Escalar, Rollback e Remover como PRs no repositório GitOps.

---

## Se algo der errado

| Sintoma | Ação |
| --- | --- |
| Backstage, Jenkins ou Argo CD não abre | `Ctrl+C` no `make port-forward` e rode de novo |
| Pipeline não aparece no Jenkins | `make scan-now`; confira o tópico `golden-path` no repositório |
| Push, PR ou merge não dispara build | `make scan-now` (sem webhook, o Jenkins só reindexa quando mandado) |
| Release rodou, mas o Argo CD não mudou | polling de 30 s; clique em *Refresh* na Application |
| Promoção qa → prd falha com "nao esta saudavel" | confira `vitrine-*-qa` no Argo CD e na aba Kubernetes |
| Promoção termina com erro e PR aberto | o check `kustomize` falhou ou demorou; abra o PR e mostre o log do Actions (bom gancho para falar de validação) |
| `kubectl scale` "não funciona" | é o `selfHeal`, e é esse o ponto do bloco 8 |
| App `*.localhost:8088` não abre | o `make port-forward` precisa estar ativo; `kubectl -n ingress-nginx get pods` |
| Aba **Docs** demora | a 1ª geração roda o mkdocs no pod (~10 s); recarregue |
| Aba **Jenkins** vazia | o job só existe depois do 1º scan do Jenkins |
| `checkout` não terminou o build a tempo | siga com a vitrine; volte à `checkout` no bloco 9 |
| `vitrine` sumiu do catálogo | o Backstage reiniciou; registre os `catalog-info.yaml` de novo |
| Remover falha com 403 no GitHub | o token precisa do escopo `delete_repo` |
