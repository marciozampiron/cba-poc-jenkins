# Platform Engineering POC — Backstage + Jenkins + Minikube

Golden path de estudo: o desenvolvedor preenche um formulário no Backstage; o Scaffolder cria um repositório GitHub privado com frontend React, BFF Node, catálogo, Docker, Makefile, Jenkinsfile e manifests Kubernetes.

## Pré-requisitos

Docker, kubectl, Minikube, Make, Node 22+ e um PAT do GitHub com permissão para criar repositórios privados e administrar branches.

```bash
cp .env.example .env
# edite .env e nunca faça commit do token
set -a; source .env; set +a
make up
```

Instale o Minikube pelo guia oficial (ou `brew install minikube`). O alvo `make up` cria o profile `platform-poc`, compila a imagem Backstage, cria o Secret sem gravar o PAT no Git e aplica os manifests.

> O profile é criado com `--container-runtime=docker --insecure-registry=10.96.0.50:5000` (necessário para o registry interno). Se você já tinha um profile `platform-poc` criado antes, rode `make clean` e depois `make up`.

> Se o `kube-proxy` entrar em `CrashLoopBackOff` com `too many open files`, o limite de inotify do host está baixo (comum com vários clusters kind/minikube na mesma máquina):
>
> ```bash
> sudo sysctl -w fs.inotify.max_user_instances=512
> echo 'fs.inotify.max_user_instances=512' | sudo tee /etc/sysctl.d/99-inotify.conf
> kubectl -n kube-system delete pod -l k8s-app=kube-proxy
> ```

Para abrir os serviços:

```bash
make port-forward
# Backstage: http://localhost:7007
# Jenkins:   http://localhost:8080
# Apps:      http://<nome>.localhost:8088  (ingress-nginx do Minikube)
```

Login do Jenkins: `make jenkins-password`. A senha vem de `JENKINS_ADMIN_PASSWORD` no `.env`; se estiver vazia, o `make up` gera uma aleatória e a guarda no Secret `jenkins-admin` (ela não muda nas próximas execuções). A leitura anônima continua liberada para ver o status dos builds.

Use o port-forward, não o `minikube service`: o Backstage só funciona quando o navegador acessa exatamente a `baseUrl` configurada (`http://localhost:7007`). A URL de NodePort gerada pelo Minikube quebra a comunicação da UI com a API.

No Backstage, entre como Guest, acesse **Create** e escolha um dos templates:

| Template | Repositórios | Diferenciais |
| --- | --- | --- |
| **Frontend com BFF** (`backstage/templates/frontend-bff`) | 1 monorepo (npm workspaces) | mais simples; `make dev` sobe tudo com Docker Compose |
| **Aplicacao Full-stack (React + BFF)** (`backstage/templates/fullstack-app`) | 2: `<nome>-frontend` e `<nome>-bff` | estágio `Scan` (gitleaks + trivy), testes reais no BFF, System/API/Components separados no catálogo |

Use como owner do GitHub a mesma conta de `GITHUB_USER`: é ela que o Jenkins varre. Para o Jenkins encontrar os repositórios novos na hora, rode `make scan-now` (com `make port-forward` ativo).

## Fluxo da esteira

1. O template cria o(s) repositório(s) já com `Jenkinsfile`, `Makefile` e `k8s/base`.
2. O Jenkins varre a conta do GitHub a cada minuto e cria o pipeline sozinho.
3. Em todo branch: `make install test build` (no `fullstack-app`, antes disso `make scan`: gitleaks no histórico e trivy no lockfile, quebrando a esteira em segredo vazado ou CVE HIGH/CRITICAL com correção). Na `main`, também:
   - `make images` / `make image`: constrói as imagens com tag = commit (12 caracteres);
   - `make push`: publica no registry interno `10.96.0.50:5000` (`kubernetes/base/registry.yaml`);
   - `make deploy`: gera um overlay kustomize apontando para essa tag e aplica no namespace `apps`, esperando o rollout.
4. O Jenkins só tem permissão no namespace `apps` (ServiceAccount + Role em `kubernetes/base/apps.yaml`).

A aplicação publicada fica em `http://<nome>.localhost:8088` (Ingress criado pelo próprio repositório; `*.localhost` resolve para a máquina local sem mexer em `/etc/hosts`). O link **Abrir aplicacao** aparece na página do System e do frontend no catálogo.

No `docker-compose.yml` (Jenkins sem cluster) a esteira publica no registry do compose e o estágio Deploy é pulado.

## Roteiro da demo: ciclo de vida completo pelo Backstage

Pré-condição: `make port-forward` rodando; Backstage em <http://localhost:7007> (Guest) e Jenkins em <http://localhost:8080>. Roteiro detalhado, com falas e plano B: [docs/APRESENTACAO.md](docs/APRESENTACAO.md).

| Etapa | No Backstage | O que acontece |
| --- | --- | --- |
| 1. Criar | *Create → Aplicacao Full-stack (React + BFF)* | 2 repositórios (`<nome>-frontend`, `<nome>-bff`) com tópico `golden-path`, registrados no catálogo |
| 2. Entregar | aba **Jenkins** e aba **Kubernetes** dos componentes; link **Abrir aplicacao** | Jenkins descobre os repos e roda Scan → Install → Test → Build → Image → Push → Deploy; app em `http://<nome>.localhost:8088` |
| 3. Entender | aba **Docs** (TechDocs), card **Catalog Graph**, aba **APIs** (OpenAPI do BFF), página do Group dono | documentação, dependências e contrato vêm do próprio repositório |
| 4. Operar | *Create → Escalar aplicacao* e *Create → Rollback da aplicacao* | patch em `deployments/scale`; rollback copia o template do ReplicaSet anterior (como `kubectl rollout undo`) |
| 5. Remover | *Create → Remover aplicacao* (digitar o nome para confirmar) | apaga Deployments/Services/Ingress, os repositórios (só com tópico `golden-path`; token com `delete_repo`) e as entidades do catálogo; o Jenkins remove os pipelines no scan seguinte |

As ações customizadas estão em `backstage/packages/backend/src/modules/pocDecommission.ts`. O Backstage usa o ServiceAccount `backstage` (`kubernetes/base/backstage-rbac.yaml`): leitura no cluster para a aba Kubernetes e, só no namespace `apps`, escala, rollback e remoção de Deployments/Services/Ingresses.

## O que a POC prova

- autosserviço com guardrails e repositório privado;
- ciclo de vida completo pelo portal: criar, implantar, observar, documentar, operar (escala/rollback) e descomissionar;
- entidades System, Component e API registradas como código;
- contrato de automação único via Makefile;
- pipeline declarativa dentro do repositório;
- workloads reproduzíveis em containers e Kubernetes.

## Limites intencionais

A POC usa SQLite efêmero e login Guest. Para produção, use PostgreSQL, GitHub/OIDC, GitHub App em vez de PAT, NetworkPolicies, secrets externos, registry com TLS e agentes Jenkins Kubernetes isolados.
