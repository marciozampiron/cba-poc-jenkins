# Lab: montando a plataforma do golden path, passo a passo

Este lab monta a POC do zero, em fases. Cada fase tem o mesmo formato:

- **objetivo**;
- **comandos**;
- **checagem**: o que deve aparecer;
- **o que mostrar**: a fala para a plateia.

Ao fim de cada fase existe algo que funciona e pode ser mostrado.

| Fase | O que entrega | Tempo aprox. |
| --- | --- | --- |
| 0. Pré-requisitos | ferramentas, `.env` e repositório GitOps | 5 min |
| 1. Cluster | Minikube com Ingress | 3 min |
| 2. Imagens | Backstage e Jenkins dentro do cluster | 10–15 min |
| 3. Segredos | token do GitHub e senha do Jenkins como Secret | 1 min |
| 4. Plataforma | registry, Backstage, Jenkins e permissões | 3–5 min |
| 5. Argo CD | GitOps: AppProject e ApplicationSet apontando para o repositório GitOps | 3–5 min |
| 6. Acessos | portal, Jenkins, Argo CD e apps no navegador | 1 min |
| 7. Primeira aplicação | 2 repositórios criados pelo portal | 2 min |
| 8. Esteira e entrega em dev | pipeline verde, commit no repositório GitOps e app no ar em dev | 5 min |
| 9. Ambientes de QA e produção | qa e prd criados por PR, com a primeira versão | 5 min |
| 10. Portal | abas Jenkins, Kubernetes, Docs, API e grafo | 5 min |
| 11. Mudança por PR e promoção | v2 em dev pela esteira, promovida pelo portal até prd | 10 min |
| 12. Operar | escala, rollback e `selfHeal` pelo Git | 5 min |
| 13. Remover | ambientes, app, repos e catálogo removidos | 3 min |
| 14. Limpeza | máquina como antes | 1 min |

## Como usar numa apresentação de 1 hora

Recomendação: **não monte as fases 1 a 5 ao vivo.** O build das imagens leva de 10 a 15 minutos e depende de rede; um imprevisto ali consome a apresentação inteira.

Formato sugerido:
- **Antes (cerca de 30 min):** rode as fases 0 a 6 e prepare a app `vitrine` com as fases 7 a 9 e 11.
- **Ao vivo, fases 1 a 6 (cerca de 10 min):** mostre o comando de cada fase e rode só as **checagens**, que são instantâneas. Assim a plateia vê como a plataforma foi montada, camada por camada, sem esperar build.
- **Ao vivo, fases 7 a 13 (cerca de 35 min):** rode de verdade, com uma app nova (`checkout`). Use a `vitrine` para a esteira, a promoção e a operação sem esperar.

### Ponto de partida da apresentação

As fases 0 a 6 já estão prontas, e a `vitrine` já está nos três ambientes:
- **prd:** a v3 (<http://vitrine.localhost:8088>);
- **dev e qa:** a v4 (<http://vitrine-dev.localhost:8088> e <http://vitrine-qa.localhost:8088>).

Assim, ao vivo, sobra uma promoção para prd para mostrar. **O lab começa na fase 7:** criar uma aplicação nova pelo Backstage.

Checklist rápido antes de começar:

```bash
kubectl -n platform-poc get pods       # backstage 1/1, jenkins 2/2, registry 1/1
kubectl -n argocd get applications     # vitrine-{bff,frontend}-{dev,qa,prd}: Synced / Healthy
make port-forward                       # se não estiver rodando
curl -s http://vitrine.localhost:8088/api/hello      # ... — v3 (prd)
curl -s http://vitrine-qa.localhost:8088/api/hello   # ... — v4 (qa)
```

- No Backstage, *Create* lista os 6 templates.
- No Jenkins, *POC — Golden Path* mostra só `vitrine-bff` e `vitrine-frontend`.
- No Argo CD (<http://localhost:8090>), as 6 Applications da `vitrine` estão verdes.
- No GitHub, não existe nenhum repositório `checkout-*` nem a pasta `apps/checkout` no `poc-gitops`.

O roteiro de falas está em [APRESENTACAO.md](APRESENTACAO.md). Este lab é o passo a passo técnico por trás dele, e serve também para quem quiser reproduzir depois.

> **Atenção:** o catálogo do Backstage é efêmero, porque usa SQLite dentro do pod. Se o pod do Backstage reiniciar depois da preparação, a `vitrine` some do catálogo, mas os repositórios e os ambientes continuam. Não rode `make deploy` nem reinicie pods entre a preparação e a apresentação. Se acontecer, registre de novo os `catalog-info.yaml` (*Create → Register Existing Component*).

---

## Fase 0: Pré-requisitos

**Objetivo:** ferramentas instaladas, credenciais do GitHub em `.env` e um repositório GitOps na sua conta.

Ferramentas: Docker, kubectl, Minikube, Make, Node 22+ com Yarn, e um token clássico do GitHub com os escopos `repo` e `delete_repo`.

```bash
make check                    # falha se faltar docker, kubectl, minikube ou make
cp .env.example .env          # preencha GITHUB_USER e GITHUB_TOKEN
set -a; source .env; set +a   # carrega as variáveis neste terminal
```

**Repositório GitOps:** crie `poc-gitops` na sua conta (`https://github.com/$GITHUB_USER/poc-gitops`). Use como base o [poc-gitops de referência](https://github.com/marciozampiron/poc-gitops): copie `Makefile`, `scripts/promote.sh`, `.github/workflows/validate.yml` e o `README.md`, e deixe `apps/` vazio. O primeiro Release de cada aplicação cria o ambiente `dev` sozinho.

**Checagem:**
- `make check` termina sem erro;
- `echo $GITHUB_USER` mostra a sua conta;
- `gh repo view $GITHUB_USER/poc-gitops` encontra o repositório.

Nunca mostre o token na tela.

**O que mostrar:**
- O `.env` fica fora do Git (`.gitignore`). Em produção, o token vira um GitHub App com permissão escopada.
- O repositório GitOps é público e não tem segredo nenhum: só versões e configuração de ambiente.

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

**O que mostrar:** o `--insecure-registry` deixa o cluster puxar imagens do registry interno, um Service com IP fixo `10.96.0.50`. O Ingress dá a cada ambiente um endereço `<nome>[-dev|-qa].localhost`, que resolve para a máquina local sem mexer em `/etc/hosts`.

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
- `minikube image build` do Jenkins, com plugins, trivy, gitleaks e o script `gitops-release`.

**Checagem:**

```bash
minikube -p platform-poc image ls | grep platform-poc
# docker.io/platform-poc/backstage:dev
# docker.io/platform-poc/jenkins:dev
```

**O que mostrar:**
- [jenkins/casc/jenkins.yaml](../jenkins/casc/jenkins.yaml): o Jenkins inteiro é código. Usuários, permissões, credenciais e o job que varre o GitHub saem desse arquivo. Destaque o filtro `gitHubTopicsFilter('golden-path')`: só repositórios do golden path entram.
- [jenkins/gitops-release](../jenkins/gitops-release): a entrega da esteira é um commit no repositório GitOps, não um `kubectl apply`.
- [backstage/packages/backend/src/modules/pocGitops.ts](../backstage/packages/backend/src/modules/pocGitops.ts): a ação que promove entre ambientes por PR.
- [backstage/packages/backend/src/modules/pocDecommission.ts](../backstage/packages/backend/src/modules/pocDecommission.ts): as ações de escalar, rollback e remover.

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

kubectl -n platform-poc exec deploy/jenkins -c jenkins -- printenv GITOPS_REPO
# https://github.com/<sua conta>/poc-gitops.git
```

Mínimo privilégio, verificável ao vivo:

```bash
SA=system:serviceaccount:platform-poc
kubectl auth can-i create deployments -A --as=$SA:jenkins            # no  (a esteira não toca no cluster)
kubectl auth can-i list pods -A --as=$SA:jenkins                     # no
kubectl auth can-i list deployments -A --as=$SA:backstage            # yes (aba Kubernetes e checagem de saúde)
kubectl auth can-i delete secrets -n apps --as=$SA:backstage         # no
kubectl -n platform-poc get pod -l app=jenkins -o jsonpath='{.items[0].spec.automountServiceAccountToken}'   # false
```

**O que mostrar:**
- [kubernetes/base/apps.yaml](../kubernetes/base/apps.yaml): a ServiceAccount do Jenkins não tem Role nenhuma, e o pod nem monta o token. Quem aplica é o Argo CD.
- [kubernetes/base/backstage-rbac.yaml](../kubernetes/base/backstage-rbac.yaml): o Backstage lê o cluster e só escreve no namespace legado `apps` (templates de escalar, rollback e remover, em migração para GitOps).
- [kubernetes/base/platform.yaml](../kubernetes/base/platform.yaml): `GITOPS_REPO` é montado a partir de `GITHUB_USER` com a sintaxe `$(VAR)` do Kubernetes.

---

## Fase 5: Argo CD

**Objetivo:** instalar o Argo CD e apontá-lo para o repositório GitOps.

```bash
make argocd
make argocd-password       # usuário admin e a senha gerada na instalação
```

O alvo faz três coisas:
- aplica [kubernetes/argocd](../kubernetes/argocd/kustomization.yaml) com `kubectl apply --server-side --force-conflicts`. O Argo CD está fixado na v3.6.4, sem HA, com polling de 30 s e `dex` e `notifications` desligados;
- espera os rollouts de `argocd-server`, `argocd-repo-server`, `argocd-applicationset-controller`, `argocd-redis` e `argocd-application-controller`;
- aplica [golden-path.yaml](../kubernetes/argocd/golden-path.yaml) (AppProject + ApplicationSet), trocando `GITOPS_REPO_URL` pela URL do seu `poc-gitops`.

**Checagem:**

```bash
kubectl -n argocd get pods                  # todos Running (dex e notifications com 0 réplicas)
kubectl -n argocd get appproject,applicationset
# appproject.argoproj.io/golden-path
# applicationset.argoproj.io/golden-path
kubectl -n argocd get applicationset golden-path \
  -o jsonpath='{range .status.conditions[*]}{.type}={.status}{"\n"}{end}'
# ErrorOccurred=False, ParametersGenerated=True, ResourcesUpToDate=True
```

Com `apps/` vazio, ainda não existe nenhuma Application. Elas nascem quando as pastas aparecem no repositório.

**O que mostrar:**
- O **ApplicationSet** cria uma Application por `apps/<sistema>/envs/<ambiente>/<componente>`. Ninguém vai cadastrar app no Argo CD.
- O **AppProject** é o guardrail do cluster: só namespaces `*-dev`, `*-qa` e `*-prd`, e só Deployment, Service, ConfigMap, Ingress, HPA e Namespace. Nada de Secret, Role ou ClusterRole vindo do Git.
- `prune` + `selfHeal`: o que sai do Git sai do cluster, e mudança manual é desfeita.

---

## Fase 6: Acessos

**Objetivo:** abrir portal, Jenkins, Argo CD e apps no navegador.

```bash
make port-forward          # deixe este terminal aberto
```

| Serviço | Endereço |
| --- | --- |
| Backstage | <http://localhost:7007> (entre como Guest) |
| Jenkins | <http://localhost:8080> (`make jenkins-password`) |
| Argo CD | <http://localhost:8090> (`make argocd-password`) |
| Apps | `http://<nome>-dev.localhost:8088`, `http://<nome>-qa.localhost:8088`, `http://<nome>.localhost:8088` (prd) |

**Checagem:**

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:7007/healthcheck   # 200
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/login         # 200
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8090/healthz       # 200
```

**O que mostrar:**
- No Backstage, **Create** lista os 6 templates:
  - duas formas de criar;
  - promover;
  - escalar, rollback e remover.
- No Jenkins, a pasta *POC — Golden Path* existe, mas está vazia: ninguém criou job à mão.
- No Argo CD, nenhuma Application ainda.

> Se um pod reiniciar, o túnel cai: `Ctrl+C` e `make port-forward` de novo.

---

## Fase 7: Primeira aplicação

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
- `Jenkinsfile` e `Makefile` (destaque o estágio `Release` e o alvo `release`);
- `Dockerfile`;
- `k8s/base`;
- `docs/` e `mkdocs.yml`;
- `catalog-info.yaml`.

Tudo nasceu do template.

---

## Fase 8: Esteira e entrega em dev

**Objetivo:** ver o primeiro build rodar, a versão ser gravada no repositório GitOps e o Argo CD subir o ambiente `dev`.

No Jenkins, abra *POC — Golden Path → checkout-bff → main* e acompanhe os estágios:

```text
Scan → Install → Test → Build → Image → Push → Release
```

- Em todo branch e PR rodam `Scan`, `Install`, `Test` e `Build`.
- Só na `main` rodam também `Image`, `Push` e `Release`.
- O scan usa gitleaks para segredos e trivy para CVEs HIGH/CRITICAL com correção. Um problema ali quebra o build.
- No log do `Release`, a última linha é `gitops-release: checkout/bff em dev -> <commit> (<commit do poc-gitops>)`.

**Checagem:**

No GitHub, o `poc-gitops` ganhou dois commits de `Jenkins (POC)`: `checkout/bff: dev -> <commit>` e `checkout/frontend: dev -> <commit>`. Eles criaram:

```text
apps/checkout/envs/dev/bff/kustomization.yaml            # configuração de dev (criada na 1ª entrega)
apps/checkout/envs/dev/bff/version/kustomization.yaml    # a versão: k8s/base?ref=<commit> + tag
apps/checkout/envs/dev/frontend/...
```

Em até 30 s, o Argo CD cria as Applications e o namespace:

```bash
kubectl -n argocd get applications | grep checkout
# checkout-bff-dev        Synced   Healthy
# checkout-frontend-dev   Synced   Healthy
kubectl -n checkout-dev get deploy,svc,ing
curl -s http://checkout-dev.localhost:8088/api/hello
# {"message":"Frontend conectado ao BFF de checkout 🚀"}
```

Abra também <http://checkout-dev.localhost:8088> no navegador e a Application `checkout-frontend-dev` no Argo CD, com a árvore de recursos.

**O que mostrar:**
- A imagem tem como tag o hash do commit, por exemplo `10.96.0.50:5000/checkout-bff:c3f480d913ba`, e o manifest vem do mesmo commit (`?ref=`). **Uma versão = um SHA.**
- O Jenkins não tem acesso ao cluster. A entrega foi um commit; quem aplicou foi o Argo CD.
- Ninguém cadastrou nada no Argo CD: a pasta nova no Git virou Application.

---

## Fase 9: Ambientes de QA e produção

**Objetivo:** criar, uma vez, os ambientes `qa` e `prd` da aplicação. A partir daí, toda versão nova chega a eles por promoção (fase 11).

A esteira só cria `dev`. A configuração de qa e prd (réplicas e host) é decisão do time com a plataforma, e entra num PR próprio no `poc-gitops`. Nesse primeiro PR, cada ambiente recebe também a sua pasta `version/`, copiada de dev. Duas razões:
- o Argo CD cria uma Application para **qualquer** pasta `apps/*/envs/*/*`, e uma pasta só com a configuração não renderiza;
- o workflow `validate` reprovaria o PR e bloquearia as próximas promoções.

```bash
gh repo clone $GITHUB_USER/poc-gitops /tmp/poc-gitops && cd /tmp/poc-gitops
git switch -c env/checkout-qa-prd
for env in qa prd; do
  for c in bff frontend; do
    mkdir -p apps/checkout/envs/$env/$c
    cp -r apps/checkout/envs/dev/$c/version apps/checkout/envs/$env/$c/   # 1ª versão = a de dev
  done
done

cat > apps/checkout/envs/qa/bff/kustomization.yaml <<'EOF'
resources: [version]
replicas:
  - {name: checkout-bff, count: 1}
EOF
cat > apps/checkout/envs/qa/frontend/kustomization.yaml <<'EOF'
resources: [version]
replicas:
  - {name: checkout-frontend, count: 1}
patches:
  - target: {kind: Ingress}
    patch: |-
      - {op: replace, path: /spec/rules/0/host, value: checkout-qa.localhost}
EOF
cat > apps/checkout/envs/prd/bff/kustomization.yaml <<'EOF'
resources: [version]
replicas:
  - {name: checkout-bff, count: 2}
EOF
cat > apps/checkout/envs/prd/frontend/kustomization.yaml <<'EOF'
resources: [version]
replicas:
  - {name: checkout-frontend, count: 2}
EOF

make validate                          # renderiza tudo localmente, como o CI e o Argo CD
git add -A && git commit -m "checkout: ambientes de qa e prd"
git push -u origin env/checkout-qa-prd
gh pr create --fill
```

Em prd, o frontend usa o host padrão da base (`checkout.localhost`), por isso não tem patch.

Espere o check `kustomize` ficar verde e faça o merge. **O merge é a aprovação** da primeira entrega em qa e prd.

**Checagem:**

```bash
kubectl -n argocd get applications | grep checkout     # 6 Applications Synced / Healthy
kubectl -n checkout-prd get deploy                     # 2/2 nos dois componentes
curl -s http://checkout-qa.localhost:8088/api/hello
curl -s http://checkout.localhost:8088/api/hello
```

Agora rode *Create → Promover aplicacao*, `checkout`, `dev -> qa`. Como qa já está na mesma versão de dev, a execução termina com **"Nada a promover"** e nenhum PR é aberto. É o primeiro guardrail.

**O que mostrar:**
- Configuração e versão ficam em arquivos separados. A configuração é de cada ambiente e muda pouco; a versão anda de um ambiente para o outro.
- Ambiente novo é um PR revisado, não um ticket.

> Na POC, este bootstrap é manual. O próximo passo do golden path é o próprio template de criação abrir esse PR.

---

## Fase 10: O portal como painel único

**Objetivo:** tudo da aplicação num lugar só.

| Onde | O que aparece |
| --- | --- |
| `checkout-bff` → aba **Jenkins** | builds, status e link para o log |
| `checkout-bff` → aba **Kubernetes** | Deployments, Pods, Service e Ingress dos três ambientes |
| aba **Kubernetes** → clique no pod do BFF ou do frontend | logs: uma linha por requisição e uma frase de motivação a cada 30 s |
| `checkout-bff` → aba **Docs** | visão geral, esteira, ambientes e operação, gerados de `docs/` |
| `checkout-api` → aba **Definition** | contrato OpenAPI |
| System `checkout` → card **Catalog Graph** | frontend → API → BFF |
| link **Abrir aplicacao** | a app publicada em prd |
| Argo CD → `checkout-*` | estado de sincronização, histórico e árvore de recursos de cada ambiente |

**Checagem:** todas as abas carregam com dados. A aba **Docs** leva cerca de 10 s na primeira vez, enquanto o mkdocs roda no pod.

---

## Fase 11: Mudança por pull request e promoção até produção

**Objetivo:** publicar uma v2 pelo caminho oficial e levá-la, pelo portal, de dev até produção.

> **Pré-requisito numa conta pessoal:** o template protege a `main` exigindo 1 aprovação, e o GitHub não deixa ninguém aprovar o próprio PR. No repositório do BFF, vá em *Settings → Branches*, edite a regra da `main` e desmarque **Require approvals**. O PR continua obrigatório.

### 11.1 A v2 chega em dev

1. No GitHub, edite `src/app.js` do BFF e acrescente `— v2` à mensagem de `/api/hello`.
2. Escolha *Create a new branch and start a pull request*.
3. Rode `make scan-now`: o Jenkins builda o **PR-1** e marca o PR com 2 checks verdes.
4. Faça o merge e rode `make scan-now` de novo. A `main` builda, e o Release grava a v2 em `dev`.

```bash
curl -s http://checkout-dev.localhost:8088/api/hello   # ... — v2
curl -s http://checkout-qa.localhost:8088/api/hello    # ainda sem o "— v2"
```

### 11.2 dev → qa (self-service)

No Backstage, *Create → Promover aplicacao*:

| Campo | Valor |
| --- | --- |
| Aplicação | `checkout` |
| De onde para onde | `dev -> qa (merge automatico apos a validacao)` |
| Componente | Frontend e BFF |
| Motivo | "v2: nova mensagem do BFF" |

Acompanhe o log da execução:
1. `frontend: qa ja esta em ...; nada a promover`: o frontend não mudou e fica de fora;
2. `bff: <commit> saudavel em checkout-bff`: checagem de saúde em `checkout-dev`;
3. `PR aberto: https://github.com/.../poc-gitops/pull/N`;
4. `Aguardando a validacao "kustomize" do PR...`;
5. merge e a mensagem de status.

**Checagem:**

```bash
curl -s http://checkout-qa.localhost:8088/api/hello    # ... — v2 em até 30 s
```

No GitHub, o PR está *Merged*. Ele traz a tabela "qa hoje → nova versão", o link de diff (exatamente a mudança da v2), quem pediu e o motivo. O branch `promote/...` foi apagado.

### 11.3 qa → prd (com aprovação)

Rode o mesmo template com `qa -> prd (PR para aprovacao)`. Desta vez a execução termina com o PR **aberto**, e o checklist inclui a GMUD.

1. Abra o PR pelo link da tela final e mostre o diff e o check `kustomize` verde.
2. Faça o merge: é a aprovação.
3. Em até 30 s, o Argo CD sincroniza `checkout-bff-prd`.

```bash
curl -s http://checkout.localhost:8088/api/hello       # ... — v2 só depois do merge
```

No `poc-gitops`, o histórico conta a história inteira: o commit da esteira em dev, o PR de qa e o PR de prd.

### 11.4 Guardrails para demonstrar

| Tente | Resultado |
| --- | --- |
| Promover de novo dev → qa sem mudança | "Nada a promover", nenhum PR aberto |
| Procurar a opção dev → prd | não existe no formulário |
| Promover uma app sem os ambientes da fase 9 | erro: "ainda nao tem configuracao em qa" |
| Promover enquanto a versão de origem não está saudável (por exemplo, logo depois de um Release, antes do rollout terminar) | erro: "nao esta rodando em ..." ou "nao esta saudavel", e nenhum PR é aberto |

**O que mostrar:**
- A promoção não rebuilda: é o **mesmo SHA** testado em qa que vai para prd.
- QA é self-service; produção é um PR, e o merge é a aprovação. O histórico do `poc-gitops` é a auditoria de quem mudou o quê, quando e por quê.
- Nem o dono do repositório publica sem passar pela esteira, e nada chega à produção sem um PR aprovado.
- A linha de comando faz o mesmo: `make promote SYSTEM=checkout FROM=qa TO=prd` no `poc-gitops`.

> Sem webhook, o Jenkins não percebe push, PR ou merge em repositório que ele já conhece. Por isso o `make scan-now` reindexa todos os repositórios. Em produção, um webhook do GitHub resolve, e o mesmo vale para o polling de 30 s do Argo CD.

---

## Fase 12: Operar pelo Git

**Objetivo:** mostrar que, com GitOps, o Git é a única porta de entrada para mudar um ambiente.

**`selfHeal`:** tente mudar produção direto no cluster.

```bash
kubectl -n checkout-prd scale deploy/checkout-bff --replicas=5
kubectl -n checkout-prd get deploy checkout-bff -w     # volta para 2 em segundos
```

**Escalar:** PR no `poc-gitops` mudando `count` em `apps/checkout/envs/prd/bff/kustomization.yaml` para 3. Depois do merge:

```bash
kubectl -n checkout-prd get deploy checkout-bff      # 3/3
```

**Rollback:** no GitHub, abra o PR de promoção para prd da fase 11.3 e clique em **Revert**. Isso abre um PR que devolve a versão anterior. Faça o merge:

```bash
curl -s http://checkout.localhost:8088/api/hello      # sem o "— v2"
```

**O que mostrar:**
- `kubectl scale`, `kubectl edit` e `rollout undo` não "colam" mais: o Argo CD reaplica o Git.
- Rollback é um revert, com autor, motivo e horário no histórico.
- Para corrigir de vez, o caminho continua sendo um PR no repositório da aplicação, passando pela esteira e pelas promoções.

> Os templates *Escalar aplicacao* e *Rollback da aplicacao* do portal ainda atuam no namespace legado `apps` e estão sendo migrados para abrir PR no `poc-gitops`, como o *Promover aplicacao*. Nos ambientes GitOps, use os PRs acima.

---

## Fase 13: Remover

**Objetivo:** descomissionar por completo, com segurança.

1. **Ambientes primeiro:** PR no `poc-gitops` apagando `apps/checkout/` e merge. O ApplicationSet remove as 6 Applications, e o finalizer apaga Deployments, Services e Ingresses.
2. Apague os namespaces vazios, que o Argo CD não remove porque foram criados por `CreateNamespace`:
   ```bash
   kubectl delete ns checkout-dev checkout-qa checkout-prd
   ```
3. *Create → Remover aplicacao*, System `checkout`:
   - digite um nome errado: o template para e nada é apagado;
   - rode de novo digitando `checkout`.
4. `make scan-now`, para o Jenkins apagar os pipelines órfãos.

**Checagem:**

```bash
kubectl -n argocd get applications | grep checkout    # nada
kubectl get ns | grep checkout                        # nada
gh repo view $GITHUB_USER/checkout-bff                # not found
```

No Backstage, o System `checkout` sumiu do catálogo. No Jenkins, os pipelines sumiram.

**O que mostrar:** a ação só apaga repositórios com o tópico `golden-path`; qualquer outro repo da conta é recusado. O token precisa do escopo `delete_repo`.

> **A ordem importa.** Se os repositórios forem apagados antes da pasta do `poc-gitops`, as Applications ficam apontando para um `k8s/base` que não existe mais e entram em erro. Nesse caso, apague a pasta no `poc-gitops` do mesmo jeito: as Applications somem.

---

## Fase 14: Limpeza

Remova a `vitrine` pelo mesmo caminho da fase 13. Depois apague o cluster:

```bash
make clean                 # minikube delete -p platform-poc
```

As imagens antigas ficam no registry interno, mas ele some junto com o cluster. O repositório `poc-gitops` continua no GitHub; apague-o à mão se não for mais usar.

---

## Problemas comuns

| Sintoma | Causa provável | Ação |
| --- | --- | --- |
| Backstage, Jenkins ou Argo CD não abre | pod reiniciou e o túnel caiu | `Ctrl+C` e `make port-forward` |
| Pipeline não aparece | repo sem tópico `golden-path`, ou scan pendente | `make scan-now` |
| Push, PR ou merge não builda | sem webhook | `make scan-now` |
| Estágio Release pulado | `GITOPS_REPO` ou `IMAGE_REGISTRY` vazios no Jenkins | conferir com `printenv` (fase 4) |
| Release falha com "push recusado" 3 vezes | muitos pushes simultâneos no `poc-gitops`, ou token sem `repo` | rodar o build de novo; conferir o escopo do token |
| Application não aparece no Argo CD | pasta não está na `main` do `poc-gitops`, ou `GITOPS_REPO` errado no `make argocd` | conferir o repositório e as *conditions* do ApplicationSet (fase 5) |
| Application em erro logo depois de criar um ambiente | pasta com `kustomization.yaml` mas sem `version/` | criar a configuração junto com a versão (fase 9) |
| Application em `Unknown`/`ComparisonError` | `k8s/base?ref=` aponta para repositório apagado ou commit inexistente | corrigir ou apagar a pasta no `poc-gitops` |
| Commit novo no `poc-gitops`, mas nada muda | polling de 30 s | esperar, ou *Refresh* na Application |
| Promoção: "ainda nao tem configuracao em qa" | ambiente ainda não criado | fase 9 |
| Promoção: "nao esta rodando/saudavel" | a versão de origem não está no ar | ver a aba Kubernetes e o Argo CD da origem |
| Promoção qa termina com erro e PR aberto | check `kustomize` falhou ou demorou mais de 4 min | abrir o PR, ver o log do Actions, corrigir e fazer o merge |
| `kubectl scale` não tem efeito | `selfHeal` do Argo CD | mudar pelo Git (fase 12) |
| `ImagePullBackOff` | profile criado sem `--insecure-registry` | `make clean && make up` |
| `kube-proxy` em CrashLoop | limite de inotify do host | apagar clusters kind/minikube sem uso |
| Remover falha com 403 | token sem `delete_repo` | gerar token com o escopo |
| App sumiu do catálogo, mas está no ar | pod do Backstage reiniciou (catálogo efêmero) | registrar o `catalog-info.yaml` de novo em *Create → Register Existing Component* |
