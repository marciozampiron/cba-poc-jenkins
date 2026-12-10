# ${{ values.name }}

${{ values.description }}

## Uso local

```bash
make install
make dev
```

Frontend: http://localhost:8080 · BFF: http://localhost:3001/health

## Esteira (Jenkins) e entrega (GitOps)

A cada push na `main` o Jenkins roda `make install test build images push release`:
as imagens recebem como tag o commit (`git rev-parse --short=12 HEAD`) e vao para o
registry interno da plataforma. O `release` nao faz deploy: grava esta versao (as duas
imagens + `k8s/base` do mesmo commit) em `apps/${{ values.name }}/envs/dev/app/version/`
do repo GitOps, e o Argo CD aplica no namespace `${{ values.name }}-dev`. O Jenkins nao
tem acesso ao cluster.

| Ambiente | Endereco | Como a versao chega |
| --- | --- | --- |
| dev | <http://${{ values.name }}-dev.localhost:8088> | automatico, a cada merge na `main` |
| qa | <http://${{ values.name }}-qa.localhost:8088> | Backstage: *Create → Promover aplicacao* (dev → qa) |
| prd | <http://${{ values.name }}.localhost:8088> | Backstage: *Create → Promover aplicacao* (qa → prd) + aprovacao do PR |

Os enderecos exigem o `make port-forward` da plataforma. O estado da entrega aparece no
Argo CD (<http://localhost:8090>, Application `${{ values.name }}-app-<env>`).

## Deploy manual (teste local)

So para testar fora da esteira, construindo direto no Docker do node. Aplica no
namespace `apps`, sem passar pelo repo GitOps; no cluster da plataforma a entrega
oficial e a do Argo CD.

```bash
eval $(minikube -p platform-poc docker-env)
make images deploy
```
