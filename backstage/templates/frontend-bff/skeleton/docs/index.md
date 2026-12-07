# ${{ values.name }}

${{ values.description }}

Monorepo (npm workspaces) com frontend React em `frontend/` e BFF Node em `bff/`.

| | |
| --- | --- |
| Aplicacao publicada | <http://${{ values.name }}.localhost:8088> |
| Esteira | <http://localhost:8080/job/poc-golden-path/job/${{ values.repo }}/> |

## Desenvolvimento

```bash
make install
make dev     # Docker Compose: frontend + BFF
make test
```

## Esteira

A cada push na `main` o Jenkins roda `make install test build images push deploy`:
imagens com tag = commit, push para o registry interno e deploy no namespace `apps`.
O historico aparece na aba **Jenkins** do catalogo.

## Operacao

Escalar, rollback e remocao pelo Backstage: *Create → Escalar aplicacao*,
*Rollback da aplicacao* e *Remover aplicacao*.
