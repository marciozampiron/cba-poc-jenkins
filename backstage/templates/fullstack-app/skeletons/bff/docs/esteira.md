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
| Deploy | `make deploy` — overlay kustomize no namespace `apps` | `main` |

A esteira so chama alvos do `Makefile`: o mesmo comando roda na maquina do
desenvolvedor e no Jenkins.
