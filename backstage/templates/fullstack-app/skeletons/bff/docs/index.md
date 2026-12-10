# ${{ values.name }}-bff

BFF (Backend for Frontend) em Node/Express de **${{ values.name }}**: ${{ values.description }}

| | |
| --- | --- |
| Producao (prd) | <http://${{ values.name }}.localhost:8088> |
| QA | <http://${{ values.name }}-qa.localhost:8088> |
| Dev | <http://${{ values.name }}-dev.localhost:8088> |
| Repositorio | <https://github.com/${{ values.repoOwner }}/${{ values.name }}-bff> |
| Frontend | [${{ values.name }}-frontend](https://github.com/${{ values.repoOwner }}/${{ values.name }}-frontend) |
| Esteira | <http://localhost:8080/job/poc-golden-path/job/${{ values.name }}-bff/> |
| Entrega (Argo CD) | <http://localhost:8090/applications?search=${{ values.name }}-bff> |

## Endpoints

| Metodo | Caminho | Descricao |
| --- | --- | --- |
| GET | `/health` | health check (readiness probe do Kubernetes) |
| GET | `/api/hello` | mensagem consumida pelo frontend |

O contrato OpenAPI completo esta na aba **API** do catalogo (`${{ values.name }}-api`).

## Desenvolvimento local

```bash
make install
make dev      # http://localhost:3001
make test     # testes com supertest
make scan     # gitleaks + trivy
```

## Ciclo de entrega

Merge na `main` → esteira (Jenkins) → versao gravada em `dev` no repo GitOps
→ Argo CD aplica. De `dev` para `qa` e de `qa` para `prd`, a versao e promovida
por PR (*Create → Promover aplicacao*). Detalhes em [Esteira](esteira.md) e
[Operacao](operacao.md).
