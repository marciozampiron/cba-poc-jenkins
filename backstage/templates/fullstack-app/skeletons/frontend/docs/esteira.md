# Esteira

O Jenkins descobre este repositorio sozinho (topico `golden-path` no GitHub)
e roda o `Jenkinsfile` em todo branch e pull request. O historico aparece na
aba **Jenkins** desta pagina do catalogo.

| Estagio | Comando | Quando |
| --- | --- | --- |
| Scan | `make scan` — gitleaks no historico + trivy no lockfile (HIGH/CRITICAL) | todo branch |
| Install / Test / Build | `make install test build` | todo branch |
| Image | `make image` — tag = commit (12 caracteres) | `main` |
| Push | `make push` — registry interno `10.96.0.50:5000` | `main` |
| Release | `make release` — grava a versao no ambiente `dev` do repo GitOps | `main` |

A esteira so chama alvos do `Makefile`: o mesmo comando roda na maquina do
desenvolvedor e no Jenkins.

## Entrega por GitOps

A esteira **nao faz deploy** e nao tem acesso ao cluster. O estagio Release
chama `gitops-release`, um script da plataforma que vem na imagem do Jenkins.
Ele faz um commit no repo GitOps (`poc-gitops`, variavel `GITOPS_REPO` do
Jenkins), em:

```
apps/${{ values.name }}/envs/dev/frontend/version/kustomization.yaml
```

Esse arquivo e a **versao**:

- os manifestos de `k8s/base` deste repositorio, fixados no commit exato
  (`//k8s/base?ref=<commit completo>`);
- a imagem com a tag desse mesmo commit (12 caracteres).

Uma versao e um SHA: codigo, imagem e manifesto andam juntos. O Argo CD
consulta o repo GitOps a cada 30 s e aplica a mudanca no namespace
`${{ values.name }}-dev`.

Na primeira entrega o script cria tambem a configuracao do ambiente dev
(`apps/${{ values.name }}/envs/dev/frontend/kustomization.yaml`, com o
host `${{ values.name }}-dev.localhost`). Os ambientes `qa` e `prd` sao criados uma vez, por PR no repo GitOps,
pelo time de plataforma: a configuracao (replicas, host) junto com a
primeira versao, copiada de dev. Depois disso, as versoes seguintes
chegam por *Create → Promover aplicacao*.

## Ambientes

| Ambiente | Namespace | Endereco | Como a versao chega |
| --- | --- | --- | --- |
| dev | `${{ values.name }}-dev` | <http://${{ values.name }}-dev.localhost:8088> | automatico, a cada merge na `main` |
| qa | `${{ values.name }}-qa` | <http://${{ values.name }}-qa.localhost:8088> | *Create → Promover aplicacao* (dev → qa) |
| prd | `${{ values.name }}-prd` | <http://${{ values.name }}.localhost:8088> | *Create → Promover aplicacao* (qa → prd) + aprovacao |

Os enderecos exigem o `make port-forward` da plataforma.
