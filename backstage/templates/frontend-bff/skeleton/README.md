# ${{ values.name }}

${{ values.description }}

## Uso local

```bash
make install
make dev
```

Frontend: http://localhost:8080 · BFF: http://localhost:3001/health

## Esteira (Jenkins)

A cada push na `main` o Jenkins roda `make install test build images push deploy`:
as imagens recebem como tag o commit (`git rev-parse --short=12 HEAD`), vão para o
registry interno da plataforma e são aplicadas no namespace `apps` do Minikube.

```bash
kubectl -n apps get pods
# aplicacao: http://${{ values.name }}.localhost:8088 (Ingress; `make port-forward` na plataforma)
```

## Deploy manual no Minikube

Sem passar pelo Jenkins, construindo direto no Docker do node:

```bash
eval $(minikube -p platform-poc docker-env)
make images deploy
```
