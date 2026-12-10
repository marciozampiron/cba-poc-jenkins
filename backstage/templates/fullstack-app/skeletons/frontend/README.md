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

## Esteira (Jenkins) e entrega (GitOps)

Todo branch: `make scan install test build`. Na `main`, tambem `make image push release`:
imagem com tag do commit, push para o registry interno e **release**: a esteira grava
esta versao (imagem + `k8s/base` do mesmo commit) em
`apps/${{ values.name }}/envs/dev/frontend/version/` do repo GitOps. Quem aplica no
cluster e o Argo CD; o Jenkins nao tem acesso ao cluster.

| Ambiente | Endereco | Como a versao chega |
| --- | --- | --- |
| dev | <http://${{ values.name }}-dev.localhost:8088> | automatico, a cada merge na `main` |
| qa | <http://${{ values.name }}-qa.localhost:8088> | Backstage: *Create → Promover aplicacao* (dev → qa) |
| prd | <http://${{ values.name }}.localhost:8088> | Backstage: *Create → Promover aplicacao* (qa → prd) + aprovacao do PR |

O nginx da imagem encaminha `/api/` para o Service `${{ values.name }}-bff` do mesmo
ambiente (namespace `${{ values.name }}-<env>`).

Os enderecos exigem o `make port-forward` da plataforma.
A documentacao completa esta na aba **Docs** do Backstage.

## Deploy manual (teste local)

So para testar fora da esteira: aplica direto no namespace `apps` do Minikube,
sem passar pelo repo GitOps. No cluster da plataforma a entrega oficial e a do
Argo CD.

```bash
eval $(minikube -p platform-poc docker-env)
make image deploy
```
