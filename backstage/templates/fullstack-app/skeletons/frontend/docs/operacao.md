# Operacao

Tudo pelo Backstage e por pull request, sem `kubectl` na maquina do
desenvolvedor. O que roda em cada ambiente e decidido pelo repo GitOps
(`poc-gitops`): o Argo CD aplica o que esta la e **desfaz qualquer mudanca
manual** no cluster (`selfHeal`).

| Acao | Onde |
| --- | --- |
| Ver pods, deployments e eventos | aba **Kubernetes** desta pagina |
| Ver logs (com frases de motivacao) | aba **Kubernetes** → clique no pod |
| Publicar em dev | merge na `main` (a esteira grava a versao em dev) |
| Promover dev → qa | *Create → Promover aplicacao* (System `${{ values.name }}`, "dev -> qa") |
| Promover qa → prd | *Create → Promover aplicacao* ("qa -> prd") e aprovar o PR |
| Voltar para a versao anterior | revert do PR de promocao no repo GitOps |
| Escalar | PR no repo GitOps alterando `replicas` em `apps/${{ values.name }}/envs/<env>/frontend/kustomization.yaml` |
| Ver o estado da entrega | Argo CD, <http://localhost:8090> (Application `${{ values.name }}-frontend-<env>`) |

## Promover aplicacao

O template *Promover aplicacao* copia a pasta `version/` do ambiente de
origem para o de destino, num PR do repo GitOps:

- so permite `dev → qa` e `qa → prd` (nao pula ambiente);
- confere se a versao esta rodando e saudavel no ambiente de origem;
- nao faz nada se o destino ja estiver na mesma versao;
- o PR traz a tabela versao atual → nova, links de diff, quem pediu e o motivo;
- **dev → qa**: merge automatico depois que o check `kustomize` (GitHub
  Actions do repo GitOps) passa;
- **qa → prd**: o PR fica aberto; o merge e a aprovacao.

## Templates em migracao

*Escalar aplicacao*, *Rollback da aplicacao* e *Remover aplicacao* ainda
atuam no namespace legado `apps` e estao sendo migrados para PRs no repo
GitOps. Ate la:

- escale e volte versao pelo repo GitOps (tabela acima); mudancas feitas
  direto no cluster sao desfeitas pelo Argo CD;
- antes de usar *Remover aplicacao*, apague a pasta `apps/${{ values.name }}`
  do repo GitOps por PR, para o Argo CD remover os ambientes. Depois o
  template apaga os repositorios e as entidades do catalogo.

Os workloads levam o label `backstage.io/kubernetes-id: ${{ values.name }}`:
e por ele que a aba **Kubernetes** encontra os recursos em todos os ambientes.
