# Platform Engineering POC: golden path com Backstage, Jenkins, Argo CD e Kubernetes

Uma prova de conceito de **engenharia de plataforma** que roda inteira no laptop. Pelo portal, o desenvolvedor faz o ciclo de vida completo de uma aplicação: **criar, entregar, promover entre ambientes, entender, operar e remover**. Ele não precisa de `kubectl`, não abre ticket e não escreve pipeline.

- **Backstage** é o portal: catálogo, templates (Scaffolder), TechDocs, abas de Jenkins e Kubernetes, e ações customizadas, entre elas a **promoção dev → qa → prd**.
- **Jenkins** é a esteira de CI, configurada 100% como código (CasC + Job DSL). Ele descobre sozinho os repositórios criados pelo portal, builda, testa, publica a imagem e grava a nova versão no repositório GitOps. **Ele não tem acesso ao cluster.**
- **Argo CD** é a entrega (CD). Ele observa o repositório GitOps e aplica em cada ambiente o que está no Git. Mudança manual no cluster é desfeita (`selfHeal`).
- **Kubernetes (Minikube)** roda a plataforma e três ambientes por aplicação (`<app>-dev`, `<app>-qa` e `<app>-prd`), em namespaces separados e com mínimo privilégio.
- **GitHub** guarda o código das aplicações e o repositório [poc-gitops](https://github.com/marciozampiron/poc-gitops), a fonte da verdade do que roda em cada ambiente. Cada repositório de aplicação nasce com `Jenkinsfile`, `Makefile`, `Dockerfile`, manifests, documentação e `catalog-info.yaml`.

> O GitHub renderiza direto os diagramas abaixo, que são Mermaid. Em [docs/diagramas/](docs/diagramas/) estão os fontes `.mmd` e as versões em PNG, para artigo ou slides; as versões em inglês ficam em [docs/diagramas/en/](docs/diagramas/en/). As capturas de tela estão em [docs/imagens/](docs/imagens/).

## Sumário

1. [O problema](#1-o-problema)
2. [Arquitetura](#2-arquitetura)
3. [O golden path em seis etapas](#3-o-golden-path-em-seis-etapas)
4. [Criar](#4-criar-uma-aplicação-pelo-portal)
5. [Entregar](#5-entregar-a-esteira-e-o-release-em-dev)
6. [Promover](#6-promover-entre-ambientes-com-gitops)
7. [Executar](#7-executar-o-caminho-de-uma-requisição)
8. [Entender](#8-entender-catálogo-api-e-docs)
9. [Operar](#9-operar-escala-e-rollback)
10. [Remover](#10-remover-a-aplicação)
11. [Ciclo de vida da aplicação](#11-ciclo-de-vida-da-aplicação)
12. [Segurança e guardrails](#12-segurança-e-guardrails)
13. [Como rodar](#13-como-rodar)
14. [Estrutura do repositório](#14-estrutura-do-repositório)
15. [Aprendizados](#15-aprendizados)
16. [Limites e caminho para produção](#16-limites-e-caminho-para-produção)

---

## 1. O problema

Para colocar um serviço novo em produção, um time precisa de repositório, padrão de código, pipeline, imagem, registry, manifests, permissão no cluster, ambientes de teste, um processo de aprovação para produção e documentação. Sem plataforma, isso vira ticket, copiar e colar de outro projeto e dias de espera.

Engenharia de plataforma trata isso como produto: um **caminho pavimentado** (*golden path*) em que o jeito certo é também o jeito mais fácil. Quatro ideias guiam a POC:

- **Autosserviço:** o desenvolvedor resolve sozinho, pelo portal.
- **Guardrails, não portões:** segurança e padrão já vêm no caminho, não numa revisão depois.
- **Tudo como código:** catálogo, pipeline, infraestrutura, ambientes e documentação vivem em repositórios.
- **O Git é a fonte da verdade:** o que roda em cada ambiente é o que está no repositório GitOps. Promover, aprovar e voltar versão são pull requests, e o histórico do Git é a auditoria.

## 2. Arquitetura

```mermaid
flowchart LR
  dev(["👩‍💻 Desenvolvedor"])
  subgraph plat["Minikube · namespace platform-poc"]
    direction TB
    bs["Backstage<br/>portal · catálogo · TechDocs<br/>Scaffolder + ações customizadas"]
    jk["Jenkins<br/>CasC + Job DSL + docker-in-docker<br/>(sem acesso ao cluster)"]
    reg[("Registry interno<br/>10.96.0.50:5000")]
  end
  subgraph gh["GitHub"]
    direction TB
    repos[("repos das apps<br/>tópico golden-path")]
    gitops[("poc-gitops<br/>fonte da verdade<br/>dev · qa · prd")]
  end
  subgraph argo["Minikube · namespace argocd"]
    acd["Argo CD<br/>ApplicationSet golden-path<br/>prune + selfHeal"]
  end
  subgraph envs["Minikube · namespaces ‹app›-dev · ‹app›-qa · ‹app›-prd"]
    direction TB
    ing["Ingress<br/>‹app›-dev / ‹app›-qa / ‹app›.localhost"]
    fe["‹app›-frontend<br/>React + nginx"]
    bff["‹app›-bff<br/>Node + Express"]
    ing --> fe -->|"/api/*"| bff
  end
  dev -->|"1 · formulário (Create)"| bs
  bs -->|"2 · cria repos + registra no catálogo"| repos
  jk -->|"3 · varre a conta (1 min)"| repos
  jk -->|"4 · push ‹app›:commit"| reg
  jk -->|"5 · commit da versão em dev"| gitops
  bs -->|"6 · PR de promoção dev → qa → prd"| gitops
  gitops -->|"polling 30 s"| acd
  acd -->|"7 · sync"| envs
  reg -.->|pull| envs
  dev -.->|"8 · http://‹app›.localhost:8088"| ing
```

<sub>PNG: [docs/diagramas/01-arquitetura.png](docs/diagramas/01-arquitetura.png)</sub>

| Peça | Onde roda | Papel |
| --- | --- | --- |
| Backstage | `platform-poc` | portal, catálogo, templates, TechDocs (mkdocs dentro do pod), plugins de Jenkins e Kubernetes, ações customizadas de promoção, escala, rollback e remoção |
| Jenkins | `platform-poc` | *Organization Folder* que varre a conta do GitHub, filtra pelo tópico `golden-path` e cria um pipeline multibranch por repositório. Builda as imagens num sidecar docker-in-docker e, na `main`, grava a versão nova em `dev` no repositório GitOps. Não tem nenhuma permissão no cluster |
| Registry | `platform-poc` | registry interno em `10.96.0.50:5000` (ClusterIP fixo), de onde o nó puxa as imagens |
| Argo CD | `argocd` | v3.6.4 sem HA. Um **ApplicationSet** cria uma Application por `apps/<sistema>/envs/<ambiente>/<componente>` do repositório GitOps e sincroniza a cada 30 s, com `prune` e `selfHeal` |
| poc-gitops | GitHub | repositório central de ambientes: a versão (imagem + manifests) e a configuração (réplicas, host) de cada componente em `dev`, `qa` e `prd`. Valida todo PR com GitHub Actions |
| ingress-nginx | addon do Minikube | publica cada ambiente em `http://<app>-dev.localhost:8088`, `http://<app>-qa.localhost:8088` e `http://<app>.localhost:8088` (prd). `*.localhost` resolve para a máquina local sem mexer em `/etc/hosts` |
| Aplicações | `<app>-dev`, `<app>-qa`, `<app>-prd` | `<app>-frontend` (React estático servido por nginx, que faz proxy de `/api/*`) e `<app>-bff` (Node 22 + Express) |

**Quem faz o quê na entrega:**

| Etapa | Responsável | Acesso que precisa |
| --- | --- | --- |
| build, teste, scan, imagem | Jenkins | repositório da app + registry |
| "esta versão vai para dev" | Jenkins (`gitops-release`) | commit no repositório GitOps |
| "esta versão vai para qa/prd" | Backstage (*Promover aplicacao*) ou `make promote` | pull request no repositório GitOps |
| aplicar no cluster | Argo CD | escrita só nos namespaces `*-dev`, `*-qa` e `*-prd`, e só nos tipos de recurso permitidos |

## 3. O golden path em seis etapas

```mermaid
flowchart LR
  A["1 · Criar<br/>template Full-stack"] --> B["2 · Entregar<br/>Jenkins: scan, testes,<br/>imagem, release em dev"]
  B --> P["3 · Promover<br/>dev → qa → prd<br/>PR no repo GitOps"]
  P --> C["4 · Entender<br/>catálogo, API,<br/>TechDocs, grafo"]
  C --> D["5 · Operar<br/>escala e rollback<br/>pelo portal"]
  D --> E["6 · Remover<br/>workloads, repos<br/>e catálogo"]
  D -->|"nova versão por PR"| B
  classDef s fill:#E6F7F5,stroke:#0F7C72,color:#0E1A2B
  classDef g fill:#0F7C72,stroke:#0F7C72,color:#FFFFFF
  classDef e fill:#FDEBD8,stroke:#F29E4C,color:#0E1A2B
  class A,B,C,D s
  class P g
  class E e
```

<sub>PNG: [docs/diagramas/02-golden-path.png](docs/diagramas/02-golden-path.png)</sub>

| Etapa | No Backstage | O que acontece por trás |
| --- | --- | --- |
| 1. Criar | *Create → Aplicacao Full-stack (React + BFF)* | 2 repositórios com o tópico `golden-path` e a `main` protegida, registrados no catálogo como System, Components e API |
| 2. Entregar | abas **Jenkins** e **Kubernetes** | o Jenkins descobre os repositórios e roda Scan → Install → Test → Build → Image → Push → Release. O Release grava a versão em `envs/dev` do repositório GitOps e o Argo CD sobe `<app>-dev` |
| 3. Promover | *Create → Promover aplicacao* | PR no repositório GitOps copiando a versão de `dev` para `qa` (merge automático depois da validação) ou de `qa` para `prd` (o PR espera aprovação) |
| 4. Entender | **TechDocs**, **Catalog Graph**, aba **APIs** | documentação, dependências e contrato OpenAPI vêm do próprio repositório |
| 5. Operar | *Escalar aplicacao* e *Rollback da aplicacao* | com GitOps, escala e rollback viram PR no repositório GitOps. Os templates do portal ainda atuam no namespace legado `apps` e estão em migração; veja a [seção 9](#9-operar-escala-e-rollback) |
| 6. Remover | *Remover aplicacao* (nome digitado para confirmar) | apaga repositórios (só com o tópico `golden-path`) e entidades do catálogo; os ambientes saem do repositório GitOps; veja a [seção 10](#10-remover-a-aplicação) |

![Templates do golden path no Backstage, incluindo Promover aplicacao](docs/imagens/backstage-templates.png)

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
| `Makefile` | contrato único: o mesmo `make test` roda no laptop e no Jenkins. O alvo `release` faz a entrega GitOps |
| `Dockerfile` | imagem padronizada, `npm ci` com lockfile |
| `k8s/base` | Deployment + Service (+ Ingress no frontend) com o label do catálogo. É a **base** que o repositório GitOps referencia, fixada no commit de cada versão |
| `docs/` + `mkdocs.yml` | documentação desde o primeiro dia, publicada no TechDocs |
| `catalog-info.yaml` | System, Component e API como código, com anotações de Jenkins, Kubernetes e TechDocs |

Há também um template mais simples, *Frontend com BFF* ([backstage/templates/frontend-bff](backstage/templates/frontend-bff/template.yaml)), que gera um monorepo com npm workspaces e `make dev` via Docker Compose. O Release dele publica as duas imagens no componente `app`.

## 5. Entregar: a esteira e o release em dev

```mermaid
flowchart LR
  subgraph todos["todo branch e pull request"]
    direction LR
    sc["Scan<br/>gitleaks + trivy"] --> in["Install<br/>npm ci"] --> te["Test"] --> bu["Build"]
  end
  subgraph main["só na main"]
    direction LR
    im["Image<br/>tag = commit"] --> pu["Push<br/>registry interno"] --> re["Release<br/>commit em envs/dev<br/>do repo GitOps"]
  end
  bu --> im
  re -. "Argo CD sincroniza<br/>‹app›-dev" .-> argo(["☸ dev no ar"])
  sc -. "segredo vazado ou CVE<br/>HIGH/CRITICAL com correção" .-> x(["❌ esteira quebra"])
  classDef all fill:#FFFFFF,stroke:#0E1A2B,color:#0E1A2B
  classDef m fill:#0F7C72,stroke:#0F7C72,color:#FFFFFF
  class sc,in,te,bu all
  class im,pu,re m
```

<sub>PNG: [docs/diagramas/04-esteira.png](docs/diagramas/04-esteira.png)</sub>

- **Scan:** `gitleaks` procura segredos em todo o histórico; `trivy` procura CVEs HIGH e CRITICAL com correção disponível no lockfile. Qualquer achado quebra a esteira antes de virar imagem.
- **Image:** a tag é o hash do commit (12 caracteres), então toda imagem é rastreável até o código.
- **Release:** `make release` chama o [`gitops-release`](jenkins/gitops-release), um script da plataforma embarcado na imagem do Jenkins. Ele clona o repositório GitOps e grava `apps/<sistema>/envs/dev/<componente>/version/kustomization.yaml`. Se é a primeira entrega do componente, cria também a configuração do ambiente (`kustomization.yaml`, com o host `<app>-dev.localhost`). Depois faz commit e push na `main`. Quem aplica no cluster é o Argo CD.

O arquivo gravado pelo Release é a **versão**: a base de manifests no mesmo commit da imagem, mais a tag da imagem.

```yaml
# apps/vitrine/envs/dev/bff/version/kustomization.yaml (gerado pela esteira)
resources:
  - https://github.com/marciozampiron/vitrine-bff//k8s/base?ref=8cac7579c7a766dcfcbbfc5c6c67a4b3608e8a7e
images:
  - {name: vitrine-bff, newName: 10.96.0.50:5000/vitrine-bff, newTag: "8cac7579c7a7"}
```

Detalhes do `gitops-release` que importam:

- **Sem token do cluster:** o pod do Jenkins roda com `automountServiceAccountToken: false` e a ServiceAccount não tem Role. O único acesso de escrita da esteira é o commit no repositório GitOps, feito com a credencial `github-pat` (`withCredentials`). O token passa só por um *credential helper* inline, nunca pela linha de comando nem pela URL.
- **Idempotente:** se `dev` já está naquele commit, o script termina com "nada a fazer" e não cria commit vazio.
- **Concorrência:** frontend e BFF podem terminar ao mesmo tempo. O push tenta até 3 vezes, com `pull --rebase` entre as tentativas.
- **Identidade do bot:** commits saem como `Jenkins (POC)`. A identidade é exportada como variável de ambiente para valer também no rebase de uma nova tentativa.
- **Sem `GITOPS_REPO`** (por exemplo, no `docker-compose.yml`, onde o Jenkins roda sem cluster), o estágio Release é pulado.

Como uma mudança chega ao ambiente de dev:

```mermaid
sequenceDiagram
  autonumber
  participant D as 👩‍💻 Dev
  participant G as GitHub (repo da app)
  participant J as Jenkins
  participant R as Registry
  participant O as GitHub (poc-gitops)
  participant A as Argo CD
  participant K as Kubernetes (‹app›-dev)
  D->>G: push em um branch e abre o pull request
  D->>J: make scan-now (a POC não usa webhook)
  J->>G: descobre o PR (tópico golden-path)
  J->>J: Scan → Install → Test → Build
  J-->>G: status continuous-integration/jenkins/pr-merge ✅
  D->>G: merge na main (PR obrigatório)
  J->>J: Scan → Install → Test → Build na main
  J->>J: Image: docker build, tag = commit (12 caracteres)
  J->>R: Push vitrine-bff:‹commit›
  J->>O: Release: gitops-release grava envs/dev/bff/version (k8s/base?ref=‹commit› + tag)
  Note over J,O: o Jenkins não tem token do cluster: a entrega é um commit
  A->>O: polling (30 s): commit novo em main
  A->>K: sync da Application vitrine-bff-dev
  K->>R: pull da imagem nova
  A-->>A: Synced · Healthy
  D->>K: http://vitrine-dev.localhost:8088
```

<sub>PNG: [docs/diagramas/05-sequencia-entrega.png](docs/diagramas/05-sequencia-entrega.png)</sub>

![Stage View do Jenkins: builds da main, todos verdes](docs/imagens/jenkins-vitrine-bff-main.png)

O mesmo histórico aparece dentro do portal, na aba **Jenkins** do componente:

![Aba Jenkins no Backstage](docs/imagens/backstage-bff-jenkins.png)

## 6. Promover entre ambientes com GitOps

A promoção não rebuilda nada. Ela leva **a mesma versão** que já foi testada no ambiente anterior: o mesmo commit de manifests e a mesma imagem. Promover é copiar a pasta `version/` de um ambiente para o próximo, por pull request no repositório GitOps.

### O repositório GitOps

[poc-gitops](https://github.com/marciozampiron/poc-gitops) tem uma pasta por sistema, ambiente e componente:

```text
apps/<sistema>/envs/<ambiente>/<componente>/
  kustomization.yaml          # configuração do ambiente: réplicas, host do Ingress (dono: time + plataforma)
  version/kustomization.yaml  # a versão: k8s/base?ref=<commit> + tag da imagem (dono: esteira e promoção)
```

```mermaid
flowchart LR
  subgraph app["repo da app (vitrine-bff)"]
    c["commit 8cac757<br/>código + k8s/base"]
  end
  img[("imagem<br/>vitrine-bff:8cac7579c7a7")]
  subgraph gitops["repo poc-gitops · apps/vitrine/envs/"]
    direction TB
    subgraph dev["dev/bff/"]
      dk["kustomization.yaml<br/>host vitrine-dev.localhost"]
      dv["version/<br/>k8s/base?ref=8cac757… + tag"]
    end
    subgraph qa["qa/bff/"]
      qk["kustomization.yaml<br/>host vitrine-qa.localhost"]
      qv["version/"]
    end
    subgraph prd["prd/bff/"]
      pk["kustomization.yaml<br/>2 réplicas"]
      pv["version/"]
    end
  end
  c -->|"Jenkins: build + push"| img
  c -->|"Jenkins: Release (automático)"| dv
  dv -->|"PR de promoção<br/>merge automático"| qv
  qv -->|"PR de promoção<br/>aprovação = merge"| pv
  classDef v fill:#0F7C72,stroke:#0F7C72,color:#FFFFFF
  classDef k fill:#E6F7F5,stroke:#0F7C72,color:#0E1A2B
  class dv,qv,pv v
  class dk,qk,pk k
```

<sub>PNG: [docs/diagramas/13-repo-gitops.png](docs/diagramas/13-repo-gitops.png)</sub>

A separação entre **configuração** e **versão** é o que permite promover sem conflito. A versão anda entre os ambientes, enquanto o que é de cada ambiente fica parado. Em `prd`, por exemplo, o BFF tem 2 réplicas. O frontend de prd usa o host padrão da base (`vitrine.localhost`); em dev e qa, um patch troca o host do Ingress:

```yaml
# apps/vitrine/envs/prd/bff/kustomization.yaml
resources: [version]
replicas:
  - {name: vitrine-bff, count: 2}
```

```yaml
# apps/vitrine/envs/qa/frontend/kustomization.yaml
resources: [version]
replicas:
  - {name: vitrine-frontend, count: 1}
patches:
  - target: {kind: Ingress}
    patch: |-
      - {op: replace, path: /spec/rules/0/host, value: vitrine-qa.localhost}
```

| Ambiente | Namespace | URL | Quem muda a versão |
| --- | --- | --- | --- |
| dev | `vitrine-dev` | <http://vitrine-dev.localhost:8088> | a esteira, a cada merge na `main` (automático) |
| qa | `vitrine-qa` | <http://vitrine-qa.localhost:8088> | *Promover aplicacao* dev → qa (merge automático após a validação) |
| prd | `vitrine-prd` | <http://vitrine.localhost:8088> | *Promover aplicacao* qa → prd (o merge do PR é a aprovação) |

### Argo CD: uma Application por pasta

O ApplicationSet `golden-path` ([kubernetes/argocd/golden-path.yaml](kubernetes/argocd/golden-path.yaml)) usa o *Git directory generator* sobre `apps/*/envs/*/*`. Cada pasta vira uma Application chamada `<sistema>-<componente>-<ambiente>`, por exemplo `vitrine-bff-qa`, que aplica no namespace `<sistema>-<ambiente>`.

- **Pasta nova, Application nova.** O primeiro Release de uma app cria `envs/dev/...` e o ambiente `dev` nasce sozinho, sem ninguém mexer no Argo CD.
- **`prune`:** o que sai do Git sai do cluster.
- **`selfHeal`:** mudanças feitas à mão no cluster (`kubectl scale`, `kubectl edit`, `rollout undo`) são desfeitas em segundos.
- **`CreateNamespace`:** os namespaces `<sistema>-dev`, `-qa` e `-prd` são criados pelo Argo CD.
- **Finalizer:** apagar a Application apaga também os recursos que ela criou.
- **Polling de 30 s:** o GitHub não alcança o Minikube, então não há webhook. O padrão do Argo CD é 3 minutos; a POC baixa para 30 s.

O **AppProject** `golden-path` é o guardrail do lado do cluster: o que vem do repositório GitOps só pode ir para namespaces `*-dev`, `*-qa` e `*-prd`, e só pode criar `Namespace`, `Deployment`, `Service`, `ConfigMap`, `Ingress` e `HorizontalPodAutoscaler`. Um PR que tente criar um `Secret`, uma `Role` ou um `ClusterRole` é recusado pelo Argo CD.

### O template *Promover aplicacao*

No Backstage: **Create → Promover aplicacao** ([backstage/templates/promote-app](backstage/templates/promote-app/template.yaml)).

| Campo | Opções |
| --- | --- |
| Aplicação | System do catálogo (por exemplo, `vitrine`) |
| De onde para onde | `dev -> qa (merge automatico apos a validacao)` ou `qa -> prd (PR para aprovacao)`; não existe a opção dev → prd |
| Componente | Frontend e BFF, só o frontend ou só o BFF |
| Motivo | opcional; vai na descrição do PR, para quem aprova |

![Formulário do template Promover aplicacao: vitrine, qa → prd](docs/imagens/backstage-promover-form.png)

Antes de executar, o Backstage mostra a revisão do que vai ser pedido:

![Revisão da promoção antes do Create](docs/imagens/backstage-promover-review.png)

O template chama a ação customizada `poc:gitops:promote` ([pocGitops.ts](backstage/packages/backend/src/modules/pocGitops.ts)):

```mermaid
sequenceDiagram
  autonumber
  participant D as 👩‍💻 Dev
  participant P as Backstage (poc:gitops:promote)
  participant K as Kubernetes (‹app›-dev)
  participant O as GitHub (poc-gitops)
  participant V as GitHub Actions (kustomize)
  participant A as Argo CD
  D->>P: Create → "Promover aplicacao": vitrine, dev → qa, motivo
  P->>O: lê envs/dev/*/version e envs/qa/*/version
  P->>P: mesma versão no destino? → nada a promover
  P->>K: a versão de dev está rodando e saudável?
  K-->>P: ready = desejado ✅ (senão, para tudo)
  P->>O: branch promote/vitrine-qa-‹ts› + 1 commit (copia version/)
  P->>O: abre o PR: tabela atual → nova, links de diff, quem pediu, motivo
  O->>V: workflow validate: make validate (kustomize de cada pasta)
  P->>V: aguarda o check kustomize (até 4 min)
  V-->>P: success ✅
  alt dev → qa
    P->>O: merge (squash) + apaga o branch
    A->>O: polling: commit novo em main
    A->>A: sync vitrine-bff-qa e vitrine-frontend-qa
    P-->>D: "promovido": links do PR, do ambiente e do Argo CD
  else qa → prd
    P-->>D: "PR aguardando aprovação" (checklist com GMUD)
    D->>O: revisão e merge do PR (a aprovação)
    A->>A: sync vitrine-*-prd
  end
```

<sub>PNG: [docs/diagramas/12-sequencia-promocao.png](docs/diagramas/12-sequencia-promocao.png)</sub>

Passo a passo do que a ação faz:

1. Lista os componentes do sistema no ambiente de origem (API de conteúdo do GitHub).
2. Para cada componente, lê `version/kustomization.yaml` da origem e do destino e extrai o commit (`?ref=`) e a tag.
3. **Pula** o componente se o destino já está na mesma versão; se nenhum mudou, termina com "nada a promover", sem abrir PR.
4. **Para tudo** se o destino ainda não tem configuração de ambiente (`envs/<destino>/<componente>/kustomization.yaml`). Um ambiente novo é criado uma vez, por PR próprio, não pela promoção ([seção 13](#13-como-rodar)).
5. **Checa a saúde na origem:** procura no namespace `<sistema>-<origem>` os Deployments com aquela tag de imagem e exige `ready` e `updated` iguais ao número de réplicas. Uma versão quebrada em dev não chega a qa.
6. Cria o branch `promote/<sistema>-<destino>-<timestamp>` com **um único commit** (API de Git Data: tree, commit e ref), assinado como `Backstage (POC)`.
7. Abre o PR com a tabela "versão atual → nova versão", links de *diff* no repositório da aplicação, quem pediu (o usuário logado no Backstage), o motivo e um checklist (em `prd`, com a linha da GMUD).
8. **dev → qa:** espera o check `kustomize` do GitHub Actions (até 4 minutos). Se passar, faz o merge (squash) e apaga o branch. Se falhar ou demorar, a execução termina com erro e o PR fica aberto para análise.
9. **qa → prd:** termina com o PR aberto, aguardando aprovação.

A tela final do template mostra o status e as versões que mudaram, com links para o PR, para o ambiente de destino, para a Application no Argo CD e para o catálogo.

### Validação dos PRs

Todo PR no repositório GitOps (promoção, rollback ou escala) roda o workflow `validate` ([.github/workflows/validate.yml](https://github.com/marciozampiron/poc-gitops/blob/main/.github/workflows/validate.yml)). Ele executa `make validate`, que renderiza com `kubectl kustomize` cada pasta `apps/*/envs/*/*`, exatamente como o Argo CD faria. Uma pasta que não renderiza (YAML inválido, `ref` inexistente, patch quebrado) reprova o PR, e o merge automático de qa não acontece.

### Promoção pela linha de comando

Quem não usa o portal tem o mesmo fluxo no próprio repositório GitOps:

```bash
make promote SYSTEM=vitrine FROM=dev TO=qa                 # todos os componentes
make promote SYSTEM=vitrine COMPONENT=bff FROM=qa TO=prd    # só o BFF
```

O [scripts/promote.sh](https://github.com/marciozampiron/poc-gitops/blob/main/scripts/promote.sh) aplica os mesmos guardrails de transição e de ambiente configurado, e abre o PR com `gh`. Ele **não** checa a saúde no cluster e **não** faz merge automático.

### Por que "uma versão = um SHA"

- O manifest vem de `k8s/base?ref=<commit>` e a imagem tem a tag do mesmo commit. Código, imagem e manifest andam juntos: não existe "imagem nova com manifest velho".
- O que foi testado em qa é byte a byte o que vai para prd. A promoção não rebuilda nem retagueia a imagem.
- O link de *diff* do PR (`compare/<versão atual>...<nova versão>`) mostra para quem aprova exatamente o que muda em produção.
- **Rollback** é um `git revert` do PR de promoção: a versão anterior volta a ser a desejada, e o Argo CD aplica.

## 7. Executar: o caminho de uma requisição

O navegador só fala com o Ingress. O nginx do frontend serve o React e repassa `/api/*` para o Service do BFF **do mesmo namespace**, então não há CORS nem URL de backend embutida no bundle, e cada ambiente fala só com o próprio BFF. O exemplo abaixo é o de produção; em dev e qa muda só o host (`vitrine-dev.localhost` e `vitrine-qa.localhost`).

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

## 8. Entender: catálogo, API e docs

Ninguém cadastrou nada à mão: o catálogo lê o `catalog-info.yaml` de cada repositório.

![System vitrine com o grafo de relações](docs/imagens/backstage-system-vitrine.png)

O contrato OpenAPI do BFF aparece renderizado na entidade `API`:

![Definição OpenAPI da vitrine-api](docs/imagens/backstage-api-definition.png)

A documentação (docs-as-code) é gerada pelo TechDocs a partir de `docs/` e muda no mesmo PR que o código:

![TechDocs do vitrine-bff](docs/imagens/backstage-bff-docs-arquitetura.png)

A aba **Kubernetes** encontra os pods pelo label `backstage.io/kubernetes-id` em todos os namespaces. Por isso mostra, na mesma página, os três ambientes da aplicação.

## 9. Operar: escala e rollback

Com GitOps, **o Git é a única porta de entrada para mudar um ambiente**. Uma mudança feita direto no cluster é desfeita pelo `selfHeal` do Argo CD em segundos. Dá para ver isso ao vivo:

```bash
kubectl -n vitrine-prd scale deploy/vitrine-bff --replicas=5
kubectl -n vitrine-prd get deploy vitrine-bff -w     # volta para 2 réplicas: o Git manda
```

Como operar no modelo GitOps:

| Operação | Como fazer | Quem aplica |
| --- | --- | --- |
| Escalar | PR no repositório GitOps mudando `replicas` em `envs/<ambiente>/<componente>/kustomization.yaml` | Argo CD, depois do merge |
| Voltar versão (rollback) | `git revert` do PR de promoção (o botão *Revert* do GitHub abre o PR) | Argo CD, depois do merge |
| Corrigir de vez | correção ou revert no repositório da aplicação → esteira → dev → promoção | esteira + Argo CD |

> **Em migração:** os templates *Escalar aplicacao* e *Rollback da aplicacao* do portal foram feitos para o modelo anterior, em que a esteira aplicava direto no namespace `apps`. Eles ainda fazem `PATCH` nos Deployments de `apps`, que agora está vazio, e nos ambientes GitOps qualquer patch seria desfeito pelo `selfHeal`. O próximo passo é migrá-los para abrir PR no repositório GitOps, como o *Promover aplicacao* já faz. Até lá, use a tabela acima.

<details>
<summary>Modelo anterior (namespace <code>apps</code>): escala e rollback por PATCH no Deployment</summary>

Os templates chamam ações customizadas do Scaffolder ([pocDecommission.ts](backstage/packages/backend/src/modules/pocDecommission.ts)). O Backstage usa a própria ServiceAccount, com permissão de escrita só no namespace `apps`.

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

</details>

O resultado de qualquer operação aparece na aba **Kubernetes**, sem `kubectl`, e o histórico de sincronizações aparece no Argo CD (<http://localhost:8090>):

![Aba Kubernetes no Backstage: Deployments, Services e Ingress da vitrine em vitrine-dev, vitrine-qa e vitrine-prd](docs/imagens/backstage-bff-kubernetes.png)

A mesma aba mostra os três ambientes lado a lado: 1 pod em dev e em qa, 2 em prd, todos sem erro.

## 10. Remover a aplicação

O template *Remover aplicacao* pede o System e a confirmação do nome digitado. Em seguida:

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

> **Ordem com GitOps (enquanto o template não é migrado):** o passo de Kubernetes do template ainda limpa só o namespace legado `apps`. Os ambientes da aplicação vivem no repositório GitOps e referenciam `k8s/base` dos repositórios da app. Por isso, **antes** de rodar o template, abra um PR no poc-gitops apagando `apps/<sistema>/`. Com o merge, o ApplicationSet remove as Applications e o finalizer apaga Deployments, Services e Ingresses. Os namespaces vazios ficam, porque o Argo CD não apaga namespace criado por `CreateNamespace`: `kubectl delete ns <sistema>-dev <sistema>-qa <sistema>-prd`. Só então rode *Remover aplicacao* para apagar os repositórios e o catálogo. Na ordem inversa, as Applications ficam apontando para repositórios que não existem mais e entram em erro.

## 11. Ciclo de vida da aplicação

```mermaid
stateDiagram-v2
  state "Criada" as Criada
  state "Na esteira" as Esteira
  state "Em dev" as Dev
  state "Em QA" as QA
  state "Em produção" as Prd
  state "Removida" as Removida
  [*] --> Criada: template "Aplicacao Full-stack"
  Criada --> Esteira: make scan-now
  Esteira --> Criada: esteira quebrou (scan, teste)
  Esteira --> Dev: main verde → Release grava envs/dev
  Dev --> Esteira: PR mergeado (nova versão)
  Dev --> QA: "Promover aplicacao" dev → qa (merge automático)
  QA --> Prd: "Promover aplicacao" qa → prd (PR aprovado)
  Prd --> Prd: rollback = revert por PR
  note right of Prd
    uma versão = um SHA:
    a mesma imagem e o mesmo
    manifesto passam por dev, qa e prd
  end note
  Prd --> Removida: "Remover aplicacao" (nome digitado)
  Removida --> [*]
```

<sub>PNG: [docs/diagramas/09-estado-ciclo-de-vida.png](docs/diagramas/09-estado-ciclo-de-vida.png)</sub>

## 12. Segurança e guardrails

```mermaid
flowchart LR
  jsa["Jenkins<br/>ServiceAccount sem Role<br/>(token não montado)"]
  bsa["Backstage<br/>ServiceAccount backstage"]
  acd["Argo CD<br/>AppProject golden-path"]
  gitops[("repo poc-gitops")]
  cl["Cluster inteiro<br/>(Deployments, Pods, logs...)"]
  w["‹app›-dev · ‹app›-qa · ‹app›-prd<br/>Deployments · Services · ConfigMaps<br/>Ingresses · HPAs"]
  sec[("Secrets · RBAC<br/>recursos de cluster")]
  jsa -->|"commit da versão em envs/dev<br/>(gitops-release, PAT)"| gitops
  jsa -. "❌ nenhuma permissão" .-> cl
  bsa -->|"PR de promoção<br/>(merge automático só em qa)"| gitops
  bsa -->|"ClusterRole só leitura<br/>(aba Kubernetes + checagem de saúde)"| cl
  bsa -. "❌ negado" .-> sec
  gitops -->|"lido pelo"| acd
  acd -->|"cria e atualiza<br/>(whitelist do AppProject)"| w
  acd -. "❌ fora da whitelist" .-> sec
  classDef id fill:#0E1A2B,stroke:#0E1A2B,color:#FFFFFF
  class jsa,bsa,acd id
```

<sub>PNG: [docs/diagramas/11-rbac.png](docs/diagramas/11-rbac.png)</sub>

| Guardrail | Onde está |
| --- | --- |
| `main` das apps protegida, merge só por PR validado pelo Jenkins | `publish:github` no template (`protectDefaultBranch`) |
| Segredo vazado ou CVE crítica quebra a esteira | estágio `Scan` (gitleaks + trivy) no `Jenkinsfile` gerado |
| **Jenkins sem nenhum acesso ao cluster**: sem Role e sem token montado; a entrega é um commit no Git | [kubernetes/base/apps.yaml](kubernetes/base/apps.yaml) e `automountServiceAccountToken: false` em [platform.yaml](kubernetes/base/platform.yaml) |
| Argo CD só aplica em `*-dev`, `*-qa` e `*-prd`, e só Namespace, Deployment, Service, ConfigMap, Ingress e HPA (sem Secrets, RBAC ou recursos de cluster) | AppProject em [kubernetes/argocd/golden-path.yaml](kubernetes/argocd/golden-path.yaml) |
| Mudança manual no cluster é desfeita | `selfHeal: true` no ApplicationSet |
| Promoção só dev → qa → prd, nunca pulando ambiente | `enum` do template + validação na ação `poc:gitops:promote` e no `promote.sh` |
| Só versão saudável é promovida | checagem de `readyReplicas`/`updatedReplicas` na origem (ação `poc:gitops:promote`) |
| Todo PR do repositório GitOps precisa renderizar | workflow `validate` (`kubectl kustomize` de cada pasta) |
| Produção exige aprovação | qa → prd sempre termina com PR aberto; o merge é a aprovação |
| Backstage só lê o cluster (aba Kubernetes e checagem de saúde); escreve apenas no namespace legado `apps`, sem Secrets | [kubernetes/base/backstage-rbac.yaml](kubernetes/base/backstage-rbac.yaml) |
| Escala limitada a 5 réplicas | template *Escalar aplicacao* + ação `poc:kubernetes:scale-app` |
| Remoção exige o nome digitado e o tópico `golden-path` | ações `poc:app:confirm` e `poc:github:delete-repos` |
| Token do GitHub nunca vai para o Git | `.env` no `.gitignore`; [scripts/create-secret.sh](scripts/create-secret.sh) cria o Secret direto no cluster; na esteira, o token só passa pelo credential helper |
| O repositório GitOps não tem segredos | só versões e configuração de ambiente (público) |

## 13. Como rodar

**Pré-requisitos:**

- Docker, kubectl, Minikube, Make e Node 22+.
- Um PAT clássico do GitHub com os escopos `repo` e `delete_repo` (o segundo só para o template de remoção). O mesmo token é usado:
  - pelo Backstage, para criar repositórios e abrir e fazer merge dos PRs de promoção;
  - pelo Jenkins, para varrer a conta e gravar a versão de dev no repositório GitOps.
- Um repositório **`poc-gitops`** na sua conta do GitHub. O `make argocd` aponta o Argo CD para `https://github.com/<GITHUB_USER>/poc-gitops.git`. O jeito mais simples é usar [marciozampiron/poc-gitops](https://github.com/marciozampiron/poc-gitops) como base: copie `Makefile`, `scripts/` e `.github/workflows/`, e deixe `apps/` vazio. O primeiro Release de cada app cria `envs/dev` sozinho.

```bash
cp .env.example .env
# edite .env (GITHUB_USER, GITHUB_TOKEN) e nunca faça commit dele
set -a; source .env; set +a
make up            # profile platform-poc, imagens, Secret, manifests da plataforma e Argo CD
make port-forward  # deixe este terminal aberto
```

O `make up` roda, em ordem: `check`, `cluster`, `build`, `secret`, `deploy` (plataforma em `kubernetes/base`) e `argocd`. O alvo `argocd` aplica o Argo CD com `kubectl apply --server-side`, porque os CRDs passam do limite do apply comum. Depois espera os rollouts e aplica o AppProject e o ApplicationSet, trocando `GITOPS_REPO_URL` pela URL do seu repositório GitOps. Para usar outro repositório: `make argocd GITOPS_REPO=https://github.com/<dono>/<repo>.git`.

| Serviço | URL |
| --- | --- |
| Backstage | <http://localhost:7007> (entre como Guest) |
| Jenkins | <http://localhost:8080> (credenciais: `make jenkins-password`) |
| Argo CD | <http://localhost:8090> (usuário `admin`, senha: `make argocd-password`) |
| Aplicações | `http://<nome>-dev.localhost:8088`, `http://<nome>-qa.localhost:8088` e `http://<nome>.localhost:8088` (prd) |

**Primeira vez de uma app nova em qa e prd.** A esteira cria só `dev`. Para qa e prd, abra um PR no repositório GitOps criando, para cada ambiente e componente, a configuração **e** a primeira versão (uma cópia de `envs/dev/<componente>/version/`). As duas coisas vão juntas porque o Argo CD cria Application para qualquer pasta `apps/*/envs/*/*`, e uma pasta sem `version/` não renderiza: a Application entraria em erro e o workflow `validate` reprovaria o PR. Exemplo para o BFF em qa:

```yaml
# apps/<app>/envs/qa/bff/kustomization.yaml   (+ apps/<app>/envs/qa/bff/version/, copiado de dev)
resources: [version]
replicas:
  - {name: <app>-bff, count: 1}
```

Para o frontend em qa, inclua também o patch do host do Ingress (`<app>-qa.localhost`), como no exemplo da [seção 6](#6-promover-entre-ambientes-com-gitops). Em prd, o frontend usa o host padrão da base (`<app>.localhost`) e não precisa de patch. O passo a passo completo, com os comandos, está na fase 9 do [LAB](docs/LAB.md). Depois do merge, as versões seguintes chegam a qa e prd pelo template *Promover aplicacao*.

Outros alvos úteis:

- `make scan-now`: o Jenkins descobre na hora repositórios, branches e PRs novos (a POC não usa webhook).
- `make status`: mostra os pods da plataforma.
- `make urls`: lista os endereços.
- `make clean`: apaga o cluster inteiro.

Notas:

- O profile é criado com `--container-runtime=docker --insecure-registry=10.96.0.50:5000`. Se você já tinha um profile `platform-poc`, rode `make clean` antes do `make up`.
- Use o port-forward, não o `minikube service`. O Backstage só funciona quando o navegador acessa exatamente a `baseUrl` (`http://localhost:7007`).
- Se um pod da plataforma reiniciar, o túnel do port-forward cai: `Ctrl+C` e `make port-forward` de novo.
- O catálogo do Backstage é efêmero (SQLite em memória). Depois de reiniciar o Backstage, registre de novo os `catalog-info.yaml` das apps (*Create → Register Existing Component*).
- Se o `kube-proxy` entrar em `CrashLoopBackOff` com `too many open files`, o limite de inotify do host está baixo, o que é comum com vários clusters locais. Apague os clusters kind/minikube que não usa.
- No `docker-compose.yml` (Jenkins sem cluster), a esteira publica no registry do compose e o estágio Release é pulado.

Roteiro de apresentação de 1 hora, com falas e plano B: [docs/APRESENTACAO.md](docs/APRESENTACAO.md). Lab passo a passo: [docs/LAB.md](docs/LAB.md).

## 14. Estrutura do repositório

```text
backstage/                        app Backstage (create-app) + customizações
  app-config*.yaml                catálogo, TechDocs, integrações, Jenkins, Kubernetes, templates
  packages/backend/src/modules/
    pocGitops.ts                  ação poc:gitops:promote (promoção por PR no repo GitOps)
    pocDecommission.ts            ações de escala, rollback e remoção
  templates/
    fullstack-app/                template principal: 2 repos (frontend + BFF)
    frontend-bff/                 template monorepo
    promote-app/                  Promover aplicacao (dev → qa → prd)
    scale-app/ rollback-app/ decommission-app/
jenkins/
  casc/jenkins.yaml               Jenkins como código: credenciais, Organization Folder, Job DSL
  gitops-release                  script da plataforma: grava a versão de dev no repo GitOps
  plugins.txt, Dockerfile
kubernetes/
  base/                           namespaces, plataforma, registry, RBAC (kustomize)
  argocd/                         Argo CD fixado em v3.6.4 + AppProject e ApplicationSet golden-path
scripts/create-secret.sh          Secret a partir do .env, sem gravar o token no Git
docs/
  APRESENTACAO.md                 roteiro da apresentação
  LAB.md                          lab: monta a plataforma do zero, em fases
  diagramas/                      fontes .mmd e PNGs dos diagramas deste README (en/ em inglês)
  imagens/                        capturas de tela da POC rodando
Makefile                          up, argocd, port-forward, scan-now, clean...
```

Repositórios relacionados:

- [poc-gitops](https://github.com/marciozampiron/poc-gitops): os ambientes (dev, qa, prd) da aplicação de demonstração, a validação dos PRs e a promoção pela linha de comando.
- [vitrine-bff](https://github.com/marciozampiron/vitrine-bff) e [vitrine-frontend](https://github.com/marciozampiron/vitrine-frontend): a aplicação de demonstração **vitrine**, criada por este golden path, com o histórico de PRs, os builds e a documentação detalhada (TechDocs com diagramas de estado e sequência).

## 15. Aprendizados

Detalhes que custaram tempo e valem para quem montar algo parecido.

**Portal, esteira e cluster**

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

**GitOps e Argo CD**

- **CRDs do Argo CD e `kubectl apply`:** os CRDs passam do limite de 256 KB da anotação `last-applied-configuration`. A instalação usa `--server-side --force-conflicts`.
- **Sem webhook, polling:** o GitHub não alcança o Minikube. O `timeout.reconciliation` caiu de 3 min para 30 s; em produção, um webhook resolve.
- **Versão fixada no commit:** a base remota `repo//k8s/base?ref=<sha completo>` amarra o manifest à imagem. Com `ref=main`, uma mudança de manifest entraria em todos os ambientes ao mesmo tempo, sem promoção.
- **Configuração separada da versão:** com réplicas e host num arquivo e a versão em `version/`, a promoção copia só uma pasta e nunca conflita com o que é próprio de cada ambiente.
- **Frontend e BFF entregam ao mesmo tempo:** os dois pushes no repositório GitOps disputam a `main`. O `gitops-release` refaz sobre a `main` (`pull --rebase`) e tenta de novo.
- **Rebase precisa de identidade:** o agente do Jenkins não tem `user.name`/`user.email`, e o rebase recria o commit. A identidade do bot vai em `GIT_AUTHOR_*` e `GIT_COMMITTER_*`, não só no `git commit`.
- **`$(VAR)` no Kubernetes:** a URL do repositório GitOps é montada no próprio manifest (`https://github.com/$(GITHUB_USER)/poc-gitops.git`), a partir de outra variável vinda do Secret. A variável referenciada precisa estar declarada **antes** no `env`.
- **Um commit por promoção:** a API de conteúdo do GitHub cria um commit por arquivo. A ação usa a API de Git Data (tree, commit, ref), e o PR fica com um commit só, fácil de reverter.
- **Merge automático só depois do check:** a ação espera o check `kustomize` terminar com sucesso antes do merge. Sem isso, o merge entraria antes da validação, porque o GitHub Actions leva alguns segundos para começar.
- **`selfHeal` muda o jeito de operar:** escala e rollback direto no cluster deixam de funcionar, e é isso que se quer. Toda mudança precisa passar pelo Git, inclusive as do próprio portal.

## 16. Limites e caminho para produção

A POC usa, de propósito:

- SQLite em memória (o catálogo é efêmero);
- login Guest e PAT pessoal;
- registry sem TLS;
- os três ambientes como namespaces do mesmo cluster;
- aprovação de produção representada pelo merge do próprio dono da conta.

Para produção:

- SSO/OIDC no lugar do login Guest, com permissões do Backstage por time, inclusive quem pode promover para prd;
- GitHub App no lugar do PAT, com permissões separadas para a esteira (só `envs/dev`) e para a promoção;
- aprovação real de produção: CODEOWNERS em `envs/prd/` e regra de branch exigindo revisão de um grupo de produção;
- um cluster por ambiente: o ApplicationSet ganha o gerador de clusters, e a imagem é copiada por digest entre registries, sem rebuild;
- PostgreSQL para o Backstage;
- registry com TLS e assinatura de imagens (cosign), com verificação na admissão;
- agentes Jenkins efêmeros no Kubernetes;
- webhooks do GitHub para o Jenkins e para o Argo CD (fim do `make scan-now` e do polling);
- SSO e notificações no Argo CD (hoje `dex` e `notifications` estão desligados);
- migrar Escalar, Rollback e Remover para PRs no repositório GitOps;
- criar os ambientes qa e prd de uma app nova automaticamente (hoje é um PR manual da plataforma);
- NetworkPolicies e secrets externos (Vault, External Secrets).
