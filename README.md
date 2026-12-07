# Platform Engineering POC: golden path com Backstage, Jenkins e Kubernetes

Uma prova de conceito de **engenharia de plataforma** que roda inteira no laptop. O desenvolvedor faz o ciclo de vida completo de uma aplicação pelo portal: **criar, entregar, entender, operar e remover**. Ele não precisa de `kubectl`, não abre ticket e não escreve pipeline.

- **Backstage** é o portal: catálogo, templates (Scaffolder), TechDocs, abas de Jenkins e Kubernetes, e ações customizadas para operar o cluster.
- **Jenkins** é a esteira, configurada 100% como código (CasC + Job DSL). Ele descobre sozinho os repositórios criados pelo portal.
- **Kubernetes (Minikube)** roda a plataforma e as aplicações, em namespaces separados e com mínimo privilégio.
- **GitHub** guarda o código. Cada repositório nasce com `Jenkinsfile`, `Makefile`, `Dockerfile`, manifests, documentação e `catalog-info.yaml`.

> Os diagramas abaixo são Mermaid e o GitHub os renderiza direto. As versões em PNG (para artigo ou slides) e os fontes `.mmd` estão em [docs/diagramas/](docs/diagramas/); as capturas de tela estão em [docs/imagens/](docs/imagens/).

## Sumário

1. [O problema](#1-o-problema)
2. [Arquitetura](#2-arquitetura)
3. [O golden path em cinco etapas](#3-o-golden-path-em-cinco-etapas)
4. [Criar](#4-criar-uma-aplicação-pelo-portal)
5. [Entregar](#5-entregar-a-esteira)
6. [Executar](#6-executar-o-caminho-de-uma-requisição)
7. [Entender](#7-entender-catálogo-api-e-docs)
8. [Operar](#8-operar-escala-e-rollback)
9. [Remover](#9-remover-a-aplicação)
10. [Ciclo de vida da aplicação](#10-ciclo-de-vida-da-aplicação)
11. [Segurança e guardrails](#11-segurança-e-guardrails)
12. [Como rodar](#12-como-rodar)
13. [Estrutura do repositório](#13-estrutura-do-repositório)
14. [Aprendizados](#14-aprendizados)
15. [Limites e caminho para produção](#15-limites-e-caminho-para-produção)

---

## 1. O problema

Para colocar um serviço novo em produção, um time precisa de repositório, padrão de código, pipeline, imagem, registry, manifests, permissão no cluster e documentação. Sem plataforma, isso vira ticket, copiar e colar de outro projeto e dias de espera.

Engenharia de plataforma trata isso como produto: um **caminho pavimentado** (*golden path*) em que o jeito certo é também o jeito mais fácil. Três ideias guiam a POC:

- **Autosserviço:** o desenvolvedor resolve sozinho, pelo portal.
- **Guardrails, não portões:** segurança e padrão já vêm no caminho, não numa revisão depois.
- **Tudo como código:** catálogo, pipeline, infraestrutura e documentação vivem no repositório.

## 2. Arquitetura

```mermaid
flowchart LR
  dev(["👩‍💻 Desenvolvedor"])
  gh[("GitHub<br/>repos com tópico golden-path")]
  subgraph mk["Minikube (profile platform-poc)"]
    direction LR
    subgraph plat["namespace platform-poc"]
      direction TB
      bs["Backstage<br/>portal · catálogo · TechDocs<br/>Scaffolder + ações customizadas"]
      jk["Jenkins<br/>CasC + Job DSL<br/>+ docker-in-docker"]
      reg[("Registry interno<br/>10.96.0.50:5000")]
    end
    subgraph apps["namespace apps"]
      direction TB
      ing["Ingress<br/>‹app›.localhost"]
      fe["‹app›-frontend<br/>React + nginx"]
      bff["‹app›-bff<br/>Node + Express"]
      ing --> fe -->|"/api/*"| bff
    end
  end
  dev -->|"1 · formulário (Create)"| bs
  bs -->|"2 · cria repos + main protegida"| gh
  gh -->|"catalog-info.yaml"| bs
  jk -->|"3 · varre a conta (1 min)"| gh
  jk -->|"4 · push ‹app›:commit"| reg
  jk -->|"5 · kubectl apply -k"| apps
  reg -.->|pull| apps
  bs -.->|"lê pods/logs · escala<br/>rollback · remove"| apps
  dev -->|"6 · http://‹app›.localhost:8088"| ing
```

<sub>PNG: [docs/diagramas/01-arquitetura.png](docs/diagramas/01-arquitetura.png)</sub>

| Peça | Onde roda | Papel |
| --- | --- | --- |
| Backstage | `platform-poc` | portal, catálogo, templates, TechDocs (mkdocs dentro do pod), plugins de Jenkins e Kubernetes, ações customizadas de escala, rollback e remoção |
| Jenkins | `platform-poc` | *Organization Folder* que varre a conta do GitHub, filtra pelo tópico `golden-path` e cria um pipeline multibranch por repositório; builda imagens num sidecar docker-in-docker |
| Registry | `platform-poc` | registry interno em `10.96.0.50:5000` (ClusterIP fixo), de onde o nó puxa as imagens |
| ingress-nginx | addon do Minikube | publica cada aplicação em `http://<app>.localhost:8088`; `*.localhost` resolve para a máquina local sem mexer em `/etc/hosts` |
| Aplicações | `apps` | `<app>-frontend` (React estático servido por nginx, que faz proxy de `/api/*`) e `<app>-bff` (Node 22 + Express) |

## 3. O golden path em cinco etapas

```mermaid
flowchart LR
  A["1 · Criar<br/>template Full-stack"] --> B["2 · Entregar<br/>Jenkins: scan, testes,<br/>imagem, deploy"]
  B --> C["3 · Entender<br/>catálogo, API,<br/>TechDocs, grafo"]
  C --> D["4 · Operar<br/>escala e rollback<br/>pelo portal"]
  D --> E["5 · Remover<br/>workloads, repos<br/>e catálogo"]
  D -->|"nova versão por PR"| B
  classDef s fill:#E6F7F5,stroke:#0F7C72,color:#0E1A2B
  classDef e fill:#FDEBD8,stroke:#F29E4C,color:#0E1A2B
  class A,B,C,D s
  class E e
```

<sub>PNG: [docs/diagramas/02-golden-path.png](docs/diagramas/02-golden-path.png)</sub>

| Etapa | No Backstage | O que acontece por trás |
| --- | --- | --- |
| 1. Criar | *Create → Aplicacao Full-stack (React + BFF)* | 2 repositórios com tópico `golden-path` e `main` protegida, registrados no catálogo como System, Components e API |
| 2. Entregar | abas **Jenkins** e **Kubernetes** | o Jenkins descobre os repositórios e roda Scan → Install → Test → Build → Image → Push → Deploy |
| 3. Entender | **TechDocs**, **Catalog Graph**, aba **APIs** | documentação, dependências e contrato OpenAPI vêm do próprio repositório |
| 4. Operar | *Escalar aplicacao* e *Rollback da aplicacao* | ações customizadas fazem `PATCH` no Deployment, só no namespace `apps` |
| 5. Remover | *Remover aplicacao* (nome digitado para confirmar) | apaga workloads, repositórios (só com tópico `golden-path`) e entidades do catálogo |

![Templates do golden path no Backstage](docs/imagens/backstage-templates.png)

## 4. Criar uma aplicação pelo portal

O template *Aplicacao Full-stack* ([backstage/templates/fullstack-app](backstage/templates/fullstack-app/template.yaml)) pede nome, descrição, time dono, owner do GitHub e visibilidade. Depois executa seis passos: gerar, publicar e registrar o BFF; e o mesmo para o frontend.

```mermaid
sequenceDiagram
  autonumber
  participant D as 👩‍💻 Dev
  participant P as Backstage (Scaffolder)
  participant G as GitHub
  participant C as Catálogo
  participant J as Jenkins
  D->>P: Create → "Aplicacao Full-stack": nome, time, owner, visibilidade
  P->>P: valida o nome (regex) e renderiza o skeleton do BFF
  P->>G: publish:github → ‹app›-bff (tópicos golden-path, bff, main protegida)
  P->>C: catalog:register → System, Component ‹app›-bff, API ‹app›-api
  P->>P: renderiza o skeleton do frontend
  P->>G: publish:github → ‹app›-frontend (tópico golden-path)
  P->>C: catalog:register → Component ‹app›-frontend
  P-->>D: links para os repositórios e para o catálogo
  D->>J: make scan-now (ou espera o ciclo de 1 min)
  J->>G: Organization Folder filtra pelo tópico golden-path
  J->>J: cria os pipelines multibranch e roda o build da main
```

<sub>PNG: [docs/diagramas/03-sequencia-criacao.png](docs/diagramas/03-sequencia-criacao.png)</sub>

O que cada repositório já traz no primeiro commit:

| Arquivo | Para quê |
| --- | --- |
| `Jenkinsfile` | a esteira vem dentro do repositório; ninguém cria job à mão |
| `Makefile` | contrato único: o mesmo `make test` roda no laptop e no Jenkins |
| `Dockerfile` | imagem padronizada, `npm ci` com lockfile |
| `k8s/base` | Deployment + Service (+ Ingress no frontend) com o label do catálogo |
| `docs/` + `mkdocs.yml` | documentação desde o primeiro dia, publicada no TechDocs |
| `catalog-info.yaml` | System, Component e API como código, com anotações de Jenkins, Kubernetes e TechDocs |

Há também um template mais simples, *Frontend com BFF* ([backstage/templates/frontend-bff](backstage/templates/frontend-bff/template.yaml)), que gera um monorepo com npm workspaces e `make dev` via Docker Compose.

## 5. Entregar: a esteira

```mermaid
flowchart LR
  subgraph todos["todo branch e pull request"]
    direction LR
    sc["Scan<br/>gitleaks + trivy"] --> in["Install<br/>npm ci"] --> te["Test"] --> bu["Build"]
  end
  subgraph main["só na main"]
    direction LR
    im["Image<br/>tag = commit"] --> pu["Push<br/>registry interno"] --> de["Deploy<br/>kustomize em apps"]
  end
  bu --> im
  sc -. "segredo vazado ou CVE<br/>HIGH/CRITICAL com correção" .-> x(["❌ esteira quebra"])
  classDef all fill:#FFFFFF,stroke:#0E1A2B,color:#0E1A2B
  classDef m fill:#0F7C72,stroke:#0F7C72,color:#FFFFFF
  class sc,in,te,bu all
  class im,pu,de m
```

<sub>PNG: [docs/diagramas/04-esteira.png](docs/diagramas/04-esteira.png)</sub>

- **Scan:** `gitleaks` procura segredos em todo o histórico; `trivy` procura CVEs HIGH e CRITICAL com correção disponível no lockfile. Qualquer achado quebra a esteira antes de virar imagem.
- **Image:** a tag é o hash do commit (12 caracteres), então toda imagem é rastreável até o código.
- **Deploy:** `make deploy` gera um overlay kustomize apontando para essa tag, aplica em `apps` e espera o rollout.

Como uma mudança chega à produção:

```mermaid
sequenceDiagram
  autonumber
  participant D as 👩‍💻 Dev
  participant G as GitHub
  participant J as Jenkins
  participant R as Registry
  participant K as Kubernetes (apps)
  participant P as Backstage
  D->>G: push em um branch e abre o pull request
  D->>J: make scan-now (a POC não usa webhook)
  J->>G: descobre o PR (tópico golden-path)
  J->>J: Scan → Install → Test → Build
  J-->>G: status continuous-integration/jenkins/pr-merge ✅
  D->>G: merge na main (PR obrigatório)
  J->>J: Scan → Install → Test → Build na main
  J->>J: Image: docker build, tag = commit (12 caracteres)
  J->>R: Push vitrine-bff:‹commit›
  J->>K: kubectl apply -k (overlay) + rollout status
  K->>R: pull da imagem nova
  K-->>J: rollout concluído
  P->>J: aba Jenkins mostra o build
  P->>K: aba Kubernetes mostra pods novos e logs
```

<sub>PNG: [docs/diagramas/05-sequencia-entrega.png](docs/diagramas/05-sequencia-entrega.png)</sub>

![Stage View do Jenkins: quatro builds da main, todos verdes](docs/imagens/jenkins-vitrine-bff-main.png)

O mesmo histórico aparece dentro do portal, na aba **Jenkins** do componente:

![Aba Jenkins no Backstage](docs/imagens/backstage-bff-jenkins.png)

## 6. Executar: o caminho de uma requisição

O navegador só fala com o Ingress. O nginx do frontend serve o React e repassa `/api/*` para o Service do BFF, então não há CORS nem URL de backend embutida no bundle.

```mermaid
sequenceDiagram
  autonumber
  participant U as 👤 Usuário
  participant B as Navegador (React)
  participant I as Ingress (ingress-nginx)
  participant F as vitrine-frontend (nginx)
  participant S as vitrine-bff (Express)
  U->>B: abre http://vitrine.localhost:8088
  B->>I: GET / (Host: vitrine.localhost)
  I->>F: Service vitrine-frontend:80 → pod :8080
  F-->>B: index.html + bundle do Vite
  Note over F: log: GET / 200 0.000s | frase
  B->>B: React monta a tela: "Carregando..."
  B->>I: GET /api/hello
  I->>F: mesma regra do Ingress
  F->>S: proxy_pass http://vitrine-bff:3001/api/hello
  activate S
  S->>S: middleware mede o tempo da requisição
  S-->>F: 200 {"message": "Frontend conectado ao BFF de vitrine 🚀 — v3"}
  deactivate S
  Note over S: log: GET /api/hello 200 1.2ms | frase
  F-->>B: 200 (JSON repassado)
  B->>U: mostra a mensagem do BFF
  alt BFF fora do ar ou sem pods prontos
    F-->>B: 502 Bad Gateway (HTML)
    B->>U: "BFF indisponivel"
  end
```

<sub>PNG: [docs/diagramas/06-sequencia-requisicao.png](docs/diagramas/06-sequencia-requisicao.png)</sub>

![Aplicação vitrine na v3](docs/imagens/app-vitrine.png)

## 7. Entender: catálogo, API e docs

Ninguém cadastrou nada à mão: o catálogo lê o `catalog-info.yaml` de cada repositório.

![System vitrine com o grafo de relações](docs/imagens/backstage-system-vitrine.png)

O contrato OpenAPI do BFF aparece renderizado na entidade `API`:

![Definição OpenAPI da vitrine-api](docs/imagens/backstage-api-definition.png)

A documentação (docs-as-code) é gerada pelo TechDocs a partir de `docs/` e muda no mesmo PR que o código:

![TechDocs do vitrine-bff](docs/imagens/backstage-bff-docs-arquitetura.png)

## 8. Operar: escala e rollback

Os templates *Escalar aplicacao* e *Rollback da aplicacao* chamam ações customizadas do Scaffolder ([pocDecommission.ts](backstage/packages/backend/src/modules/pocDecommission.ts)). O Backstage usa a própria ServiceAccount, com permissão só no namespace `apps`. O desenvolvedor não recebe acesso ao cluster.

```mermaid
sequenceDiagram
  autonumber
  participant D as 👩‍💻 Dev
  participant P as Backstage (Scaffolder)
  participant K as API do Kubernetes (namespace apps)
  D->>P: Create → "Escalar aplicacao": app, componente, réplicas (0 a 5)
  P->>K: PATCH deployments/‹app›-bff/scale
  K-->>P: réplicas ajustadas
  D->>P: Create → "Rollback da aplicacao": app, "So o BFF"
  P->>K: GET deployment (revisão atual) + GET replicasets do app
  P->>P: escolhe o ReplicaSet de maior revisão abaixo da atual
  P->>K: PATCH deployment com o template de pod desse ReplicaSet
  K->>K: rollout: pods novos com a imagem anterior
  P-->>D: resumo: revisão de origem e imagem aplicada
  Note over D,K: igual a kubectl rollout undo, sem dar acesso ao cluster a ninguém
```

<sub>PNG: [docs/diagramas/07-sequencia-operacao.png](docs/diagramas/07-sequencia-operacao.png)</sub>

O rollback funciona como `kubectl rollout undo`: ele cria uma revisão nova com o template do ReplicaSet anterior. Por isso, rodar o rollback duas vezes alterna entre as duas últimas versões:

```mermaid
stateDiagram-v2
  direction LR
  state "v3 · revisão 10<br/>(atual)" as V3
  state "v2 · revisão 11<br/>(ReplicaSet da revisão 9 reaproveitado)" as V2
  state "v3 · revisão 12<br/>(ReplicaSet da revisão 10 reaproveitado)" as V3b
  [*] --> V3: deploy da main
  V3 --> V2: rollback
  V2 --> V3b: rollback de novo
  V3b --> V2: rollback de novo
  note right of V2
    o rollback cria uma revisão nova,
    por isso rodar duas vezes
    alterna entre as duas versões
  end note
```

<sub>PNG: [docs/diagramas/10-estado-rollback.png](docs/diagramas/10-estado-rollback.png)</sub>

O resultado aparece na aba **Kubernetes**, sem `kubectl`:

![Aba Kubernetes no Backstage](docs/imagens/backstage-bff-kubernetes.png)

> O rollback é para emergência. Para fixar a versão de vez, o caminho continua sendo o Git: um revert por PR passa pela esteira e vira a nova versão oficial.

## 9. Remover a aplicação

```mermaid
sequenceDiagram
  autonumber
  participant D as 👩‍💻 Dev
  participant P as Backstage (Scaffolder)
  participant K as Kubernetes (apps)
  participant G as GitHub
  participant C as Catálogo
  participant J as Jenkins
  D->>P: Create → "Remover aplicacao": System + nome digitado
  P->>P: poc:app:confirm (nome digitado ≠ System → para tudo)
  P->>K: poc:kubernetes:delete-app → Deployments, Services, Ingress
  P->>G: poc:github:delete-repos (só repos com tópico golden-path)
  G-->>P: repositórios apagados
  P->>C: poc:catalog:unregister-app → System, Components e API
  P-->>D: resumo do que foi removido
  J->>G: próximo scan: repositório sumiu → pipeline removido
```

<sub>PNG: [docs/diagramas/08-sequencia-remocao.png](docs/diagramas/08-sequencia-remocao.png)</sub>

Dois guardrails protegem a remoção: o nome precisa ser digitado igual ao do System, e só são apagados repositórios com o tópico `golden-path`. Qualquer outro repositório da conta é recusado.

## 10. Ciclo de vida da aplicação

```mermaid
stateDiagram-v2
  state "Criada" as Criada
  state "Na esteira" as Esteira
  state "Publicada" as Publicada
  state "Revertida" as Revertida
  state "Removida" as Removida
  [*] --> Criada: template "Aplicacao Full-stack"
  Criada --> Esteira: make scan-now
  Esteira --> Publicada: main verde → deploy em apps
  Esteira --> Criada: esteira quebrou (scan, teste)
  Publicada --> Esteira: PR mergeado (nova versão)
  note right of Publicada
    "Escalar aplicacao": 0 a 5 réplicas,
    sem sair do estado Publicada
  end note
  Publicada --> Revertida: "Rollback da aplicacao"
  Revertida --> Esteira: correção ou revert por PR
  Publicada --> Removida: "Remover aplicacao" (nome digitado)
  Removida --> [*]
```

<sub>PNG: [docs/diagramas/09-estado-ciclo-de-vida.png](docs/diagramas/09-estado-ciclo-de-vida.png)</sub>

## 11. Segurança e guardrails

```mermaid
flowchart LR
  subgraph plat["namespace platform-poc"]
    jsa["ServiceAccount jenkins"]
    bsa["ServiceAccount backstage"]
  end
  subgraph apps["namespace apps"]
    w["Deployments · Services · Ingresses"]
    s["ReplicaSets · Pods · logs"]
  end
  sec[("Secrets")]
  cl["Cluster inteiro"]
  jsa -->|"Role jenkins-deployer:<br/>create · update · patch"| w
  jsa -->|"get · list · watch"| s
  bsa -->|"ClusterRole: só leitura<br/>(aba Kubernetes)"| cl
  bsa -->|"Role backstage-decommission:<br/>scale · patch · delete"| w
  jsa -. "❌ negado" .-> sec
  bsa -. "❌ negado" .-> sec
```

<sub>PNG: [docs/diagramas/11-rbac.png](docs/diagramas/11-rbac.png)</sub>

| Guardrail | Onde está |
| --- | --- |
| `main` protegida, merge só por PR validado pelo Jenkins | `publish:github` no template (`protectDefaultBranch`) |
| Segredo vazado ou CVE crítica quebra a esteira | estágio `Scan` (gitleaks + trivy) no `Jenkinsfile` gerado |
| Jenkins só faz deploy em `apps` e não lê Secrets | [kubernetes/base/apps.yaml](kubernetes/base/apps.yaml) |
| Backstage só lê o cluster; escreve apenas em `apps`, sem Secrets | [kubernetes/base/backstage-rbac.yaml](kubernetes/base/backstage-rbac.yaml) |
| Escala limitada a 5 réplicas | template *Escalar aplicacao* + ação `poc:kubernetes:scale-app` |
| Remoção exige o nome digitado e o tópico `golden-path` | ações `poc:app:confirm` e `poc:github:delete-repos` |
| Token do GitHub nunca vai para o Git | `.env` no `.gitignore`; [scripts/create-secret.sh](scripts/create-secret.sh) cria o Secret direto no cluster |

## 12. Como rodar

Pré-requisitos: Docker, kubectl, Minikube, Make, Node 22+ e um PAT do GitHub com os escopos `repo` e `delete_repo` (o segundo só para o template de remoção).

```bash
cp .env.example .env
# edite .env (GITHUB_USER, GITHUB_TOKEN) e nunca faça commit dele
set -a; source .env; set +a
make up            # cria o profile platform-poc, builda as imagens, cria o Secret e aplica os manifests
make port-forward  # deixe este terminal aberto
```

| Serviço | URL |
| --- | --- |
| Backstage | <http://localhost:7007> (entre como Guest) |
| Jenkins | <http://localhost:8080> (credenciais: `make jenkins-password`) |
| Aplicações | `http://<nome>.localhost:8088` |

Outros alvos úteis:

- `make scan-now`: o Jenkins descobre na hora repositórios, branches e PRs novos (a POC não usa webhook).
- `make status`: mostra os pods da plataforma.
- `make clean`: apaga o cluster inteiro.

Notas:

- O profile é criado com `--container-runtime=docker --insecure-registry=10.96.0.50:5000`. Se você já tinha um profile `platform-poc`, rode `make clean` antes do `make up`.
- Use o port-forward, não o `minikube service`. O Backstage só funciona quando o navegador acessa exatamente a `baseUrl` (`http://localhost:7007`).
- Se o `kube-proxy` entrar em `CrashLoopBackOff` com `too many open files`, o limite de inotify do host está baixo (comum com vários clusters locais): `sudo sysctl -w fs.inotify.max_user_instances=512`.
- No `docker-compose.yml` (Jenkins sem cluster), a esteira publica no registry do compose e o estágio Deploy é pulado.

Roteiro de apresentação de 1 hora, com falas e plano B: [docs/APRESENTACAO.md](docs/APRESENTACAO.md).

## 13. Estrutura do repositório

```
backstage/                        app Backstage (create-app) + customizações
  app-config*.yaml                catálogo, TechDocs, integrações, Jenkins, Kubernetes
  packages/backend/src/modules/   ações customizadas (escala, rollback, remoção)
  templates/
    fullstack-app/                template principal: 2 repos (frontend + BFF)
    frontend-bff/                 template monorepo
    scale-app/ rollback-app/ decommission-app/
jenkins/
  casc/jenkins.yaml               Jenkins como código: credenciais, Organization Folder, Job DSL
  plugins.txt, Dockerfile
kubernetes/base/                  namespaces, plataforma, registry, RBAC (kustomize)
scripts/create-secret.sh          Secret a partir do .env, sem gravar o token no Git
docs/
  APRESENTACAO.md                 roteiro da apresentação
  LAB.md                          lab: monta a plataforma do zero, em fases
  diagramas/                      fontes .mmd e PNGs dos diagramas deste README
  imagens/                        capturas de tela da POC rodando
Makefile                          up, port-forward, scan-now, clean...
```

A aplicação de demonstração **vitrine**, criada por este golden path, está publicada com o histórico de PRs, os builds e a documentação detalhada (TechDocs com diagramas de estado e sequência):

- [vitrine-bff](https://github.com/marciozampiron/vitrine-bff)
- [vitrine-frontend](https://github.com/marciozampiron/vitrine-frontend)

## 14. Aprendizados

Detalhes que custaram tempo e valem para quem montar algo parecido:

- **Backstage e `baseUrl`:** a UI só fala com a API se o navegador usar exatamente a `baseUrl`. A URL de NodePort do `minikube service` quebra isso; o port-forward resolve.
- **Minikube ≥ 1.39 usa containerd por padrão.** A POC fixa `--container-runtime=docker`. O `--insecure-registry` precisa do IP exato (não aceita CIDR) e só vale na criação do profile; por isso o registry tem ClusterIP fixo.
- **`minikube image build` pode sair com código 0 mesmo quando o build falha.** O `make build` confere se a imagem existe de fato.
- **Proteção de branch em conta pessoal free:** proteger a `main` de repositório **privado** retorna 403 e derruba o passo do Scaffolder. O template só protege quando o repositório é público.
- **PR obrigatório sem aprovação:** numa conta pessoal o autor não pode aprovar o próprio PR, então `requiredApprovingReviewCount: 0`. O PR continua obrigatório e validado pelo Jenkins.
- **Jenkins sem webhook:** o scan da organização descobre repositórios novos, mas não reindexa os que já existiam. O `make scan-now` dispara as duas coisas.
- **Jobs de PR somem depois do merge:** o multibranch remove o job quando o branch é apagado (`deleteBranchOnMerge`). A prova da validação fica no check `continuous-integration/jenkins/pr-merge` do PR no GitHub.
- **Card do Jenkins procura `master`:** o plugin do Backstage usa `master` por padrão; foi preciso configurar `branch: main`.
- **"View TechDocs" desabilitado:** o botão depende da anotação `backstage.io/techdocs-ref` em **cada** entidade. O template põe a anotação no System, nos Components e na API.
- **Diagramas no TechDocs:** o `mkdocs-techdocs-core` roda dentro do pod do Backstage, sem plugin de Mermaid. As docs usam PNG gerado do `.mmd`, com o código-fonte num bloco recolhível ao lado.
- **Rollback por ReplicaSet:** a ação escolhe o ReplicaSet de maior revisão abaixo da atual. Se um deploy novo tiver o mesmo template de pod que a revisão anterior, o "anterior" é igual ao atual e o rollback não muda nada visível.

## 15. Limites e caminho para produção

A POC usa SQLite em memória (o catálogo é efêmero), login Guest, PAT pessoal e registry sem TLS, de propósito. Para produção:

- SSO/OIDC no lugar do login Guest e permissões do Backstage por time;
- GitHub App no lugar do PAT;
- PostgreSQL para o Backstage;
- registry com TLS e assinatura de imagens;
- agentes Jenkins efêmeros no Kubernetes;
- webhooks do GitHub (fim do `make scan-now`);
- GitOps com Argo CD no lugar do `kubectl apply` da esteira;
- NetworkPolicies e secrets externos (Vault, External Secrets).
