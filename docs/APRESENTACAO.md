# Roteiro da apresentação (1 hora): Golden Path com Backstage + Jenkins + Kubernetes

Mensagem central: **o desenvolvedor faz o ciclo de vida inteiro da aplicação pelo portal**: criar, entregar, entender, operar e remover. Ele não precisa de `kubectl`, não abre ticket e não configura pipeline. A plataforma põe os guardrails no caminho.

## Agenda

| Tempo | Bloco | Onde |
| --- | --- | --- |
| 0:00 – 0:05 | 1. Abertura: o problema | slides / fala |
| 0:05 – 0:12 | 2. Arquitetura da POC | diagrama abaixo |
| 0:12 – 0:17 | 3. Tour do portal | Backstage |
| 0:17 – 0:25 | 4. Criar uma aplicação ao vivo (`checkout`) | Backstage + GitHub |
| 0:25 – 0:35 | 5. Entregar: esteira e deploy | Jenkins + Backstage + app |
| 0:35 – 0:42 | 6. Entender: catálogo, API e docs | Backstage |
| 0:42 – 0:48 | 7. Operar: escalar e rollback | Backstage + app |
| 0:48 – 0:52 | 8. Remover a aplicação | Backstage + GitHub + Jenkins |
| 0:52 – 0:55 | 9. Fechamento e próximos passos | fala |
| 0:55 – 1:00 | Perguntas | |

Duas aplicações:
- **`vitrine`**: já pronta, com 3 versões publicadas (a v2 e a v3 entraram por PR). Mostra esteira, deploy, operação e rollback sem esperar build.
- **`checkout`**: criada e removida ao vivo.

---

## Antes de começar (15 min antes)

```bash
kubectl config use-context platform-poc
kubectl -n platform-poc get pods   # backstage, jenkins e registry Running
make port-forward                   # deixe este terminal aberto
make jenkins-password               # login do Jenkins
```

Confira e deixe abertas, nesta ordem:
1. Backstage: <http://localhost:7007> (entre como Guest).
2. Backstage: `vitrine-frontend` → aba **Kubernetes**.
3. Jenkins: <http://localhost:8080> → *POC — Golden Path*.
4. Aplicação: <http://vitrine.localhost:8088>. Deve mostrar a mensagem com "— v3".
5. GitHub: a sua conta, na lista de repositórios.

Não reinicie cluster nem pods depois disso: o catálogo é efêmero e perderia a `vitrine`.

---

## 1. Abertura: o problema (5 min)

> "Para colocar um serviço novo em produção, um time precisa de repositório, padrão de código, pipeline, imagem, registry, manifests, permissão no cluster e documentação. Hoje isso é ticket, copiar e colar de outro projeto e dias de espera."

> "Engenharia de plataforma é tratar isso como produto: um **caminho pavimentado** (golden path), em que o jeito certo é também o jeito mais fácil."

Três ideias para a plateia guardar:
- **Autosserviço:** o dev resolve sozinho, pelo portal.
- **Guardrails, não portões:** segurança e padrão já vêm no caminho.
- **Tudo como código:** catálogo, pipeline, infraestrutura e documentação vivem no repositório.

## 2. Arquitetura da POC (7 min)

```
 Desenvolvedor
      |  formulário
      v
 +-----------+   cria repos    +--------+   descobre (tópico golden-path)   +---------+
 | Backstage | --------------> | GitHub | <-------------------------------- | Jenkins |
 |  (portal) | <-- catálogo -- |        |                                   | (CI/CD) |
 +-----------+                 +--------+                                   +---------+
      |  lê / escala / rollback / remove                                        |  build, scan, push, deploy
      v                                                                         v
 +---------------------------- Minikube --------------------------------------------+
 |  platform-poc: backstage, jenkins (+ docker-in-docker), registry 10.96.0.50:5000  |
 |  apps:         <app>-frontend, <app>-bff, Ingress <app>.localhost                 |
 +-----------------------------------------------------------------------------------+
```

Pontos para falar:
- **Backstage:** portal e catálogo. Templates criam e operam as aplicações; plugins mostram Jenkins, Kubernetes, APIs e docs na mesma página.
- **Jenkins:** configurado 100% como código (CasC + Job DSL). Varre a conta do GitHub e cria os pipelines sozinho. Ninguém cria job à mão.
- **Kubernetes:** a plataforma roda em `platform-poc`; as aplicações vão para `apps`.
- **Mínimo privilégio:** o Jenkins só faz deploy em `apps`. O Backstage só lê o cluster e, em `apps`, escala, faz rollback e remove. Nenhum dos dois enxerga Secrets.

## 3. Tour do portal (5 min)

- **Catálogo:** Systems, Components, APIs, Groups. Filtre por *Kind*.
- Abra o System `vitrine`: dono, componentes, API e links.
  > "Ninguém cadastrou isso à mão: cada repositório tem um `catalog-info.yaml`."
- **Create:** mostre os 5 templates.
  - criar: *Aplicacao Full-stack* e *Frontend com BFF*;
  - operar: *Escalar aplicacao* e *Rollback da aplicacao*;
  - remover: *Remover aplicacao*.

## 4. Criar uma aplicação ao vivo (8 min)

*Create → Aplicacao Full-stack (React + BFF)*:
- Nome `checkout`. Mostre a validação: tente `Checkout_1`.
- Descrição, time dono `guests`, owner do GitHub = sua conta, visibilidade pública.
- Enquanto roda, explique os passos: gerar código, criar o repositório, registrar no catálogo. Isso acontece duas vezes, uma para o BFF e outra para o frontend.

Abra `checkout-bff` no GitHub e passeie pelos arquivos:

| Arquivo | O que mostra |
| --- | --- |
| `Jenkinsfile` | a esteira já vem no repositório |
| `Makefile` | o mesmo `make test` roda no laptop e no Jenkins |
| `Dockerfile` | imagem padronizada, `npm ci` com lockfile |
| `k8s/base` | Deployment + Service com label do catálogo |
| `docs/` + `mkdocs.yml` | documentação desde o primeiro commit |
| `catalog-info.yaml` | System, Component e API |

Mostre também o tópico `golden-path` e a branch `main` protegida. Depois rode no terminal:

```bash
make scan-now
```

> "Nenhum template de pipeline para copiar e colar: o padrão da empresa já vem dentro do repositório."

## 5. Entregar: esteira e deploy (10 min)

Enquanto a `checkout` builda, use a **vitrine**:
- Jenkins → *POC — Golden Path* → `vitrine-bff`: branch `main` com os builds #1 a #4, um por merge (v1, v2, v3 e docs).
- GitHub → `vitrine-bff` → *Pull requests* → *Closed* → PR #2: o check `continuous-integration/jenkins/pr-merge` verde. Depois do merge o Jenkins remove o job do PR, então a prova da validação fica no GitHub.
  > "A versão 3 entrou por pull request: o Jenkins validou o PR antes do merge. Nem o dono do repositório publica direto na `main`."
- Abra um build da `main` e mostre os estágios: **Scan** (gitleaks + trivy) → Install → Test → Build → Image → Push → Deploy.
  > "Segredo vazado ou CVE crítica com correção disponível quebram a esteira antes de virar imagem."
- No Backstage, `vitrine-bff` → aba **Jenkins**: o mesmo histórico dentro do portal.
- Aba **Kubernetes**: Deployments, Pods, Service e Ingress, sem `kubectl`.
- Clique no pod do BFF ou do frontend para ver os **logs**: cada acesso à aplicação vira uma linha com uma frase de motivação.
- Link **Abrir aplicacao** → <http://vitrine.localhost:8088>: o frontend chama o BFF via `/api/hello`.
- Volte para o Jenkins: os pipelines da `checkout` estão rodando ou verdes. Se der tempo, abra <http://checkout.localhost:8088>.

## 6. Entender: catálogo, API e docs (7 min)

- System `vitrine` → card **Catalog Graph**: frontend → consome API → BFF, mesmo System e mesmo time.
- `vitrine-api` → aba **Definition**: contrato OpenAPI renderizado.
- `vitrine-bff` → aba **Docs**: visão geral, esteira e operação.
  > "Docs-as-code: a documentação está em `docs/` e muda no mesmo PR que o código."
- Página do Group `guests`: tudo o que o time possui.

## 7. Operar: escalar e rollback (6 min)

- *Create → Escalar aplicacao*: `vitrine`, *Frontend e BFF*, 3 réplicas.
  - Na aba **Kubernetes**, os pods novos aparecem.
  > "Guardrail: no máximo 5 réplicas, e só no namespace `apps`. A escala continua valendo nos próximos deploys."
- *Create → Rollback da aplicacao*: `vitrine`, *So o BFF*.
  - Recarregue a aplicação: a mensagem volta de "— v3" para "— v2", e os logs com frases de motivação somem, porque eles vieram na v3.
  > "É um `kubectl rollout undo`, sem dar acesso ao cluster para ninguém. Para fixar a versão de vez, o caminho continua sendo o Git."

## 8. Remover a aplicação (4 min)

*Create → Remover aplicacao*: System `checkout`. Primeiro digite um nome errado e mostre que nada é apagado. Depois digite `checkout`.
- O resultado lista: Deployments, Services e Ingress removidos; os 2 repositórios apagados; System, Components e API fora do catálogo.
- No GitHub, os repositórios sumiram.
- Rode `make scan-now`: no Jenkins, os pipelines da `checkout` somem.
  > "Guardrails: confirmação digitada, e só apaga repositório com o tópico `golden-path`. Qualquer outro repositório da conta é recusado."

## 9. Fechamento (3 min)

O que foi provado, em uma única tela (o portal):
- autosserviço com guardrails, de criar a remover;
- tudo como código: catálogo, pipeline, manifests e docs;
- contrato único via `Makefile`, igual no laptop e no Jenkins;
- mínimo privilégio entre plataforma e aplicações.

Próximos passos para produção:
- SSO/OIDC no lugar do login Guest;
- GitHub App no lugar do PAT;
- PostgreSQL;
- registry com TLS;
- agentes Jenkins efêmeros no Kubernetes;
- webhooks do GitHub (fim do `make scan-now`);
- ArgoCD/GitOps;
- permissões do Backstage por time.

---

## Se algo der errado

| Sintoma | Ação |
| --- | --- |
| Backstage ou Jenkins não abre | `Ctrl+C` no `make port-forward` e rode de novo |
| Pipeline não aparece no Jenkins | `make scan-now`; confira o tópico `golden-path` no repositório |
| Push, PR ou merge não dispara build | `make scan-now` (sem webhook, o Jenkins só reindexa quando mandado) |
| App `*.localhost:8088` não abre | o `make port-forward` precisa estar ativo; `kubectl -n ingress-nginx get pods` |
| Aba **Docs** demora | a 1ª geração roda o mkdocs no pod (~10 s); recarregue |
| Aba **Jenkins** vazia | o job só existe depois do 1º scan do Jenkins |
| `checkout` não terminou o build a tempo | siga com a vitrine; volte à `checkout` no bloco 8 |
| Remover falha com 403 no GitHub | o token precisa do escopo `delete_repo` |
