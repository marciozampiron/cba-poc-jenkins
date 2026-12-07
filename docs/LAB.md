# Lab: montando a plataforma do golden path, passo a passo

Este lab monta a POC do zero, em fases. Cada fase tem o mesmo formato:

- **objetivo**;
- **comandos**;
- **checagem**: o que deve aparecer;
- **o que mostrar**: a fala para a plateia.

Ao fim de cada fase existe algo que funciona e pode ser mostrado.

| Fase | O que entrega | Tempo aprox. |
| --- | --- | --- |
| 0. Pré-requisitos | ferramentas e `.env` | 5 min |
| 1. Cluster | Minikube com Ingress | 3 min |
| 2. Imagens | Backstage e Jenkins dentro do cluster | 10–15 min |
| 3. Segredos | token do GitHub e senha do Jenkins como Secret | 1 min |
| 4. Plataforma | registry, Backstage, Jenkins e permissões | 3–5 min |
| 5. Acessos | portal, Jenkins e apps no navegador | 1 min |
| 6. Primeira aplicação | 2 repositórios criados pelo portal | 2 min |
| 7. Esteira e deploy | pipeline verde e app no ar | 5 min |
| 8. Portal | abas Jenkins, Kubernetes, Docs, API e grafo | 5 min |
| 9. Mudança por PR | v2 publicada pela esteira | 5 min |
| 10. Operar | escala e rollback pelo portal | 5 min |
| 11. Remover | app, repos e catálogo removidos | 3 min |
| 12. Limpeza | máquina como antes | 1 min |

## Como usar numa apresentação de 1 hora

Recomendação: **não monte as fases 1 a 4 ao vivo.** O build das imagens leva de 10 a 15 minutos e depende de rede; um imprevisto ali consome a apresentação inteira.

Formato sugerido:
- **Antes (cerca de 30 min):** rode as fases 0 a 5 e crie a app `vitrine` com as fases 6, 7 e 9.
- **Ao vivo, fases 1 a 5 (cerca de 10 min):** mostre o comando de cada fase e rode só as **checagens**, que são instantâneas. Assim a plateia vê como a plataforma foi montada, camada por camada, sem esperar build.
- **Ao vivo, fases 6 a 11 (cerca de 35 min):** rode de verdade, com uma app nova (`checkout`). Use a `vitrine` para a esteira, a operação e o rollback sem esperar.

### Ponto de partida da apresentação

As fases 0 a 5 já estão prontas, e a `vitrine` já foi criada, publicada e atualizada por PR para a v2 e depois para a v3 (logs com frases de motivação). **Ao vivo, o lab começa na fase 6:** criar uma aplicação nova pelo Backstage.

Checklist rápido antes de começar:

```bash
kubectl -n platform-poc get pods       # backstage 1/1, jenkins 2/2, registry 1/1
make port-forward                       # se não estiver rodando
curl -s http://vitrine.localhost:8088/api/hello   # ... — v3
```

- No Backstage, *Create* lista os 5 templates.
- No Jenkins, *POC — Golden Path* mostra só `vitrine-bff` e `vitrine-frontend`.
- No GitHub, não existe nenhum repositório `checkout-*`.

O roteiro de falas está em [APRESENTACAO.md](APRESENTACAO.md). Este lab é o passo a passo técnico por trás dele, e serve também para quem quiser reproduzir depois.

> **Atenção:** o catálogo do Backstage é efêmero, porque usa SQLite dentro do pod. Se o pod do Backstage reiniciar depois da preparação, a `vitrine` some do catálogo, mas os repositórios e o deploy continuam. Não rode `make deploy` nem reinicie pods entre a preparação e a apresentação.

---

## Fase 0: Pré-requisitos

**Objetivo:** ferramentas instaladas e credenciais do GitHub em `.env`.

Ferramentas: Docker, kubectl, Minikube, Make, Node 22+ com Yarn, e um token clássico do GitHub com os escopos `repo` e `delete_repo`.

```bash
make check                    # falha se faltar docker, kubectl, minikube ou make
cp .env.example .env          # preencha GITHUB_USER e GITHUB_TOKEN
set -a; source .env; set +a   # carrega as variáveis neste terminal
```

**Checagem:** `make check` termina sem erro e `echo $GITHUB_USER` mostra a sua conta. Nunca mostre o token na tela.

**O que mostrar:** o `.env` fica fora do Git (`.gitignore`). Em produção, o token vira um GitHub App com permissão escopada.

---

## Fase 1: Cluster

**Objetivo:** um Kubernetes local que puxa imagens do registry interno e publica apps via Ingress.

```bash
make cluster
```

Esse alvo faz três coisas:
- `minikube start -p platform-poc --container-runtime=docker --insecure-registry=10.96.0.50:5000`;
- muda o contexto do kubectl para `platform-poc`;
- liga o addon `ingress`.

**Checagem:**

```bash
kubectl get nodes                          # platform-poc   Ready
kubectl -n ingress-nginx get pods          # ingress-nginx-controller ... Running
```

**O que mostrar:** o `--insecure-registry` deixa o cluster puxar imagens do registry interno, um Service com IP fixo `10.96.0.50`. O Ingress dá a cada app um endereço `<nome>.localhost`, que resolve para a máquina local sem mexer em `/etc/hosts`.

> Se o `kube-proxy` cair com `too many open files`, há clusters kind/minikube demais na máquina, e o limite de inotify acaba. Apague os clusters que não usa (`kind get clusters`, `kind delete cluster --name ...`).

---

## Fase 2: Imagens da plataforma

**Objetivo:** construir o Backstage e o Jenkins direto dentro do Minikube.

```bash
make build
```

O alvo roda três passos:
- `yarn install`, `yarn tsc` e `yarn build:backend` no Backstage, com os plugins e as ações customizadas;
- `minikube image build` do Backstage, com o mkdocs para a aba Docs;
- `minikube image build` do Jenkins, com plugins, trivy, gitleaks e kubectl.

**Checagem:**

```bash
minikube -p platform-poc image ls | grep platform-poc
# docker.io/platform-poc/backstage:dev
# docker.io/platform-poc/jenkins:dev
```

**O que mostrar:**
- [jenkins/casc/jenkins.yaml](../jenkins/casc/jenkins.yaml): o Jenkins inteiro é código. Usuários, permissões, credenciais e o job que varre o GitHub saem desse arquivo. Destaque o filtro `gitHubTopicsFilter('golden-path')`: só repositórios do golden path entram.
- [backstage/packages/backend/src/modules/pocDecommission.ts](../backstage/packages/backend/src/modules/pocDecommission.ts): as ações que o portal ganhou, escalar, rollback e remover.

---

## Fase 3: Segredos

**Objetivo:** o token do GitHub e a senha do Jenkins entram no cluster como Secret, nunca no Git.

```bash
make secret
make jenkins-password      # mostra usuário e senha do Jenkins
```

**Checagem:**

```bash
kubectl -n platform-poc get secrets
# backstage-secrets   Opaque   2
# jenkins-admin       Opaque   2
```

**O que mostrar:** se `JENKINS_ADMIN_PASSWORD` estiver vazia, o script gera uma senha aleatória e a mantém entre execuções. `admin/admin` é recusado.

---

## Fase 4: Plataforma

**Objetivo:** subir registry, Backstage, Jenkins e as permissões.

```bash
make deploy                # kubectl apply -k kubernetes/base
kubectl -n platform-poc rollout status deploy/backstage --timeout=300s
kubectl -n platform-poc rollout status deploy/jenkins --timeout=300s
```

**Checagem:**

```bash
kubectl -n platform-poc get pods
# backstage-...   1/1   Running
# jenkins-...     2/2   Running    (jenkins + docker-in-docker)
# registry-...    1/1   Running
```

Mínimo privilégio, verificável ao vivo:

```bash
SA=system:serviceaccount:platform-poc
kubectl auth can-i patch deployments/scale -n apps --as=$SA:backstage   # yes
kubectl auth can-i delete secrets -n apps --as=$SA:backstage            # no
kubectl auth can-i create ingresses -n apps --as=$SA:jenkins            # yes
kubectl auth can-i get secrets -n platform-poc --as=$SA:jenkins         # no
```

**O que mostrar:**
- [kubernetes/base/apps.yaml](../kubernetes/base/apps.yaml): o Jenkins só faz deploy no namespace `apps`.
- [kubernetes/base/backstage-rbac.yaml](../kubernetes/base/backstage-rbac.yaml): o Backstage lê o cluster e, em `apps`, só escala, faz rollback e remove.

---

## Fase 5: Acessos

**Objetivo:** abrir portal, Jenkins e apps no navegador.

```bash
make port-forward          # deixe este terminal aberto
```

| Serviço | Endereço |
| --- | --- |
| Backstage | <http://localhost:7007> (entre como Guest) |
| Jenkins | <http://localhost:8080> (`make jenkins-password`) |
| Apps | `http://<nome>.localhost:8088` |

**Checagem:**

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:7007/healthcheck   # 200
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/login         # 200
```

**O que mostrar:**
- No Backstage, **Create** lista os 5 templates: duas formas de criar, escalar, rollback e remover.
- No Jenkins, a pasta *POC — Golden Path* existe, mas está vazia: ninguém criou job à mão.

> Se um pod reiniciar, o túnel cai: `Ctrl+C` e `make port-forward` de novo.

---

## Fase 6: Primeira aplicação

**Objetivo:** o desenvolvedor cria frontend e BFF pelo portal.

No Backstage, abra *Create → Aplicacao Full-stack (React + BFF)* e preencha:

| Campo | Valor |
| --- | --- |
| Nome | `checkout` (tente `Checkout_1` para mostrar a validação) |
| Descrição | uma frase |
| Time dono | `guests` |
| Owner do GitHub | o mesmo `GITHUB_USER` |
| Visibilidade | Público |

Depois avise o Jenkins sem esperar o ciclo de 1 minuto:

```bash
make scan-now
```

**Checagem:**
- No GitHub, existem `checkout-frontend` e `checkout-bff`, com o tópico `golden-path` e a `main` protegida.
- No Backstage, o catálogo mostra o System `checkout`, dois Components e uma API.
- No Jenkins, aparecem os pipelines `checkout-bff` e `checkout-frontend`.

**O que mostrar:** passeie pelo repositório do BFF:
- `Jenkinsfile` e `Makefile`;
- `Dockerfile`;
- `k8s/base`;
- `docs/` e `mkdocs.yml`;
- `catalog-info.yaml`.

Tudo nasceu do template.

---

## Fase 7: Esteira e deploy

**Objetivo:** ver o primeiro build rodar e a app ir para o ar.

No Jenkins, abra *POC — Golden Path → checkout-bff → main* e acompanhe os estágios:

```
Scan → Install → Test → Build → Image → Push → Deploy
```

- Em todo branch e PR rodam `Scan`, `Install`, `Test` e `Build`.
- Só na `main` rodam também `Image`, `Push` e `Deploy`.
- O scan usa gitleaks para segredos e trivy para CVEs HIGH/CRITICAL com correção. Um problema ali quebra o build.

**Checagem:**

```bash
kubectl -n apps get deploy,svc,ing -l backstage.io/kubernetes-id=checkout
curl -s http://checkout.localhost:8088/api/hello
# {"message":"Frontend conectado ao BFF de checkout 🚀"}
```

Abra também <http://checkout.localhost:8088> no navegador.

**O que mostrar:** a imagem tem como tag o hash do commit, por exemplo `10.96.0.50:5000/checkout-bff:c3f480d913ba`. Cada versão no cluster aponta para um commit exato.

---

## Fase 8: O portal como painel único

**Objetivo:** tudo da aplicação num lugar só.

| Onde | O que aparece |
| --- | --- |
| `checkout-bff` → aba **Jenkins** | builds, status e link para o log |
| `checkout-bff` → aba **Kubernetes** | Deployments, Pods, Service e Ingress |
| aba **Kubernetes** → clique no pod do BFF ou do frontend | logs: uma linha por requisição e uma frase de motivação a cada 30 s |
| `checkout-bff` → aba **Docs** | visão geral, esteira e operação, gerados de `docs/` |
| `checkout-api` → aba **Definition** | contrato OpenAPI |
| System `checkout` → card **Catalog Graph** | frontend → API → BFF |
| link **Abrir aplicacao** | a app publicada |

**Checagem:** todas as abas carregam com dados. A aba **Docs** leva cerca de 10 s na primeira vez, enquanto o mkdocs roda no pod.

---

## Fase 9: Mudança por pull request

**Objetivo:** publicar uma v2 pelo caminho oficial.

> **Pré-requisito numa conta pessoal:** o template protege a `main` exigindo 1 aprovação, e o GitHub não deixa ninguém aprovar o próprio PR. No repositório do BFF, vá em *Settings → Branches*, edite a regra da `main` e desmarque **Require approvals**. O PR continua obrigatório.

1. No GitHub, edite `src/app.js` do BFF e acrescente `— v2` à mensagem de `/api/hello`.
2. Escolha *Create a new branch and start a pull request*.
3. Rode `make scan-now`: o Jenkins builda o **PR-1** e marca o PR com 2 checks verdes.
4. Faça o merge e rode `make scan-now` de novo. A `main` builda e faz o deploy.

**Checagem:**

```bash
curl -s http://checkout.localhost:8088/api/hello      # ... — v2
kubectl -n apps rollout history deploy/checkout-bff   # 2 revisões ou mais
```

**O que mostrar:** nem o dono do repositório publica sem passar pela esteira.

> Sem webhook, o Jenkins não percebe push, PR ou merge em repositório que ele já conhece. Por isso o `make scan-now` reindexa todos os repositórios. Em produção, um webhook do GitHub resolve.

---

## Fase 10: Operar pelo portal

**Objetivo:** escalar e voltar versão sem `kubectl` e sem acesso ao cluster.

**Escalar:** *Create → Escalar aplicacao*, System `checkout`, *Frontend e BFF*, 3 réplicas.

```bash
kubectl -n apps get deploy -l backstage.io/kubernetes-id=checkout   # 3/3
```

**Rollback:** *Create → Rollback da aplicacao*, System `checkout`, *So o BFF*.

```bash
curl -s http://checkout.localhost:8088/api/hello      # sem o "— v2"
```

**O que mostrar:**
- Guardrails: no máximo 5 réplicas, só no namespace `apps`.
- A escala sobrevive aos próximos deploys, porque os manifests não fixam `replicas`.
- O rollback é um `kubectl rollout undo`: copia o template do ReplicaSet anterior. Para fixar a versão de vez, reverta o commit no Git.

---

## Fase 11: Remover

**Objetivo:** descomissionar por completo, com segurança.

1. *Create → Remover aplicacao*, System `checkout`.
2. Digite um nome errado: o template para e nada é apagado.
3. Rode de novo digitando `checkout`.
4. `make scan-now`, para o Jenkins apagar os pipelines órfãos.

**Checagem:**

```bash
kubectl -n apps get all,ing -l backstage.io/kubernetes-id=checkout   # No resources found
gh repo view $GITHUB_USER/checkout-bff                               # not found
```

No Backstage, o System `checkout` sumiu do catálogo. No Jenkins, os pipelines sumiram.

**O que mostrar:** a ação só apaga repositórios com o tópico `golden-path`; qualquer outro repo da conta é recusado. O token precisa do escopo `delete_repo`.

---

## Fase 12: Limpeza

Remova a `vitrine` pelo mesmo template da fase 11. Depois apague o cluster:

```bash
make clean                 # minikube delete -p platform-poc
```

As imagens antigas ficam no registry interno, mas ele some junto com o cluster.

---

## Problemas comuns

| Sintoma | Causa provável | Ação |
| --- | --- | --- |
| Backstage ou Jenkins não abre | pod reiniciou e o túnel caiu | `Ctrl+C` e `make port-forward` |
| Pipeline não aparece | repo sem tópico `golden-path`, ou scan pendente | `make scan-now` |
| Push, PR ou merge não builda | sem webhook | `make scan-now` |
| `ImagePullBackOff` em `apps` | profile criado sem `--insecure-registry` | `make clean && make up` |
| `kube-proxy` em CrashLoop | limite de inotify do host | apagar clusters kind/minikube sem uso |
| Remover falha com 403 | token sem `delete_repo` | gerar token com o escopo |
| Rollback diz "sem revisão anterior" | só houve 1 deploy | publicar uma v2 (fase 9) |
| App sumiu do catálogo, mas está no ar | pod do Backstage reiniciou (catálogo efêmero) | registrar o `catalog-info.yaml` de novo em *Create → Register Existing Component* |
