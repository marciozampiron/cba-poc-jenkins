# ${{ values.name }}-frontend

Frontend React de **${{ values.name }}**: ${{ values.description }}

Depende do BFF em [${{ values.name }}-bff](https://github.com/${{ values.repoOwner }}/${{ values.name }}-bff).

## Desenvolvimento

```bash
make install
make dev      # http://localhost:5173 — /api vai para o BFF em localhost:3001
make test
make scan     # requer gitleaks e trivy instalados
```

Rode o BFF em paralelo (`make dev` no repositório dele) para a chamada `/api/hello` funcionar.

## Esteira (Jenkins)

Todo branch: `make scan install test build`. Na `main`, também `make image push deploy`:
imagem com tag do commit, push para o registry interno e deploy no namespace `apps`.

O nginx da imagem encaminha `/api/` para o Service `${{ values.name }}-bff`, criado pelo deploy do BFF.

Publicado em <http://${{ values.name }}.localhost:8088> (Ingress; requer `make port-forward` na plataforma).
A documentacao completa esta na aba **Docs** do Backstage.

## Deploy manual no Minikube

```bash
eval $(minikube -p platform-poc docker-env)
make image deploy
```
