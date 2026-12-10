SHELL := /bin/bash
APP ?= ${{ values.name }}-bff
# No Jenkins, IMAGE_REGISTRY vem do ambiente do controller. Localmente caem
# nos defaults: imagem `local/...` e namespace `apps` (so no `make deploy` local).
REGISTRY ?= $(or $(IMAGE_REGISTRY),local)
NAMESPACE ?= apps
# Onde esta versao e entregue no repo GitOps: apps/<SYSTEM>/envs/dev/<COMPONENT>/.
SYSTEM ?= ${{ values.name }}
COMPONENT ?= bff
# Tag imutavel: o commit identifica exatamente o que esta rodando no cluster.
TAG ?= $(shell git rev-parse --short=12 HEAD 2>/dev/null || echo dev)
IMAGE := $(REGISTRY)/$(APP):$(TAG)
.PHONY: install dev test build scan image push deploy release
install:
	npm ci
dev:
	npm run dev
test:
	npm test
build:
	@echo "BFF em JavaScript puro: nada para compilar."
# Segredos no historico (gitleaks) e CVEs HIGH/CRITICAL com correcao
# disponivel nas dependencias do lockfile (trivy). Qualquer achado quebra a esteira.
scan:
	gitleaks git --no-banner --redact .
	trivy fs --quiet --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 --skip-dirs node_modules .
image:
	docker build -t $(IMAGE) .
push:
	docker push $(IMAGE)
# Deploy direto, so para teste local. No cluster quem aplica e o Argo CD, a
# partir do repo GitOps (ver `release`).
# Overlay gerado na hora: aponta k8s/base para a imagem desta tag sem
# reescrever arquivos versionados.
deploy:
	@mkdir -p .deploy
	@printf '%s\n' \
	  'resources: [../k8s/base]' \
	  'namespace: $(NAMESPACE)' \
	  'images:' \
	  '  - {name: $(APP), newName: $(REGISTRY)/$(APP), newTag: "$(TAG)"}' \
	  > .deploy/kustomization.yaml
	kubectl apply -k .deploy
	kubectl -n $(NAMESPACE) rollout status deployment/$(APP) --timeout=180s
# Entrega (GitOps): grava esta versao (imagem + k8s/base deste commit) no
# ambiente dev do repo GitOps; o Argo CD aplica. `gitops-release` e um script
# da plataforma que vem na imagem do Jenkins: a esteira nao acessa o cluster.
release:
	gitops-release $(SYSTEM) $(COMPONENT) $(APP)=$(IMAGE)
