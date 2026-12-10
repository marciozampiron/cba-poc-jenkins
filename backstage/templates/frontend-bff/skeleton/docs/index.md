# ${{ values.name }}

${{ values.description }}

Monorepo (npm workspaces) com frontend React em `frontend/` e BFF Node em `bff/`.

| | |
| --- | --- |
| Producao (prd) | <http://${{ values.name }}.localhost:8088> |
| QA | <http://${{ values.name }}-qa.localhost:8088> |
| Dev | <http://${{ values.name }}-dev.localhost:8088> |
| Esteira | <http://localhost:8080/job/poc-golden-path/job/${{ values.repo }}/> |
| Entrega (Argo CD) | <http://localhost:8090/applications?search=${{ values.name }}-app> |

## Desenvolvimento

```bash
make install
make dev     # Docker Compose: frontend + BFF
make test
```

## Esteira e entrega

A cada push na `main` o Jenkins roda `make install test build images push release`.
As imagens levam a tag do commit e vao para o registry interno. O `release` grava a
versao (as duas imagens + `k8s/base` do mesmo commit) no ambiente `dev` do repo GitOps
(`apps/${{ values.name }}/envs/dev/app/version/`), e o Argo CD aplica. A esteira nao
tem acesso ao cluster. O historico aparece na aba **Jenkins** do catalogo.

| Ambiente | Namespace | Como a versao chega |
| --- | --- | --- |
| dev | `${{ values.name }}-dev` | automatico, a cada merge na `main` |
| qa | `${{ values.name }}-qa` | *Create → Promover aplicacao* (dev → qa), merge automatico apos a validacao |
| prd | `${{ values.name }}-prd` | *Create → Promover aplicacao* (qa → prd), PR aguardando aprovacao |

Os ambientes `qa` e `prd` sao criados uma vez, por PR no repo GitOps, pelo time
de plataforma: a configuracao (replicas, host) junto com a primeira versao,
copiada de dev.

## Operacao

O que roda em cada ambiente e decidido pelo repo GitOps: o Argo CD desfaz qualquer
mudanca feita direto no cluster.

- **Voltar versao:** revert do PR de promocao no repo GitOps.
- **Escalar:** PR alterando `replicas` em `apps/${{ values.name }}/envs/<env>/app/kustomization.yaml`.
- *Escalar aplicacao*, *Rollback da aplicacao* e *Remover aplicacao* (Backstage) ainda
  atuam no namespace legado `apps` e estao sendo migrados para PRs no repo GitOps.
  Antes de *Remover aplicacao*, apague a pasta `apps/${{ values.name }}` do repo GitOps
  por PR, para o Argo CD remover os ambientes.
