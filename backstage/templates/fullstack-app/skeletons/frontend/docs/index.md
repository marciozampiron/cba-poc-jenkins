# ${{ values.name }}-frontend

Frontend React de **${{ values.name }}**: ${{ values.description }}

| | |
| --- | --- |
| Aplicacao publicada | <http://${{ values.name }}.localhost:8088> |
| Repositorio | <https://github.com/${{ values.repoOwner }}/${{ values.name }}-frontend> |
| BFF | [${{ values.name }}-bff](https://github.com/${{ values.repoOwner }}/${{ values.name }}-bff) |
| Esteira | <http://localhost:8080/job/poc-golden-path/job/${{ values.name }}-frontend/> |

## Arquitetura

```
navegador -> Ingress (${{ values.name }}.localhost) -> ${{ values.name }}-frontend (nginx)
                                                        |  /api/*
                                                        v
                                                 ${{ values.name }}-bff (Node)
```

O nginx da imagem serve o build do Vite e encaminha `/api/` para o Service
`${{ values.name }}-bff`. A API consumida esta descrita na aba **API** do
catalogo (`${{ values.name }}-api`).

## Desenvolvimento local

```bash
make install
make dev      # http://localhost:5173 — /api vai para o BFF em localhost:3001
make test
make scan     # gitleaks + trivy
```
