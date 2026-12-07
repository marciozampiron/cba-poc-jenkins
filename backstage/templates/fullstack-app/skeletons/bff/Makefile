SHELL := /bin/bash
APP ?= ${{ values.name }}-bff
# No Jenkins, IMAGE_REGISTRY e DEPLOY_NAMESPACE vem do ambiente do controller.
# Localmente caem nos defaults: imagem `local/...` e namespace `apps`.
REGISTRY ?= $(or $(IMAGE_REGISTRY),local)
NAMESPACE ?= $(or $(DEPLOY_NAMESPACE),apps)
# Tag imutavel: o commit identifica exatamente o que esta rodando no cluster.
TAG ?= $(shell git rev-parse --short=12 HEAD 2>/dev/null || echo dev)
IMAGE := $(REGISTRY)/$(APP):$(TAG)
.PHONY: install dev test build scan image push deploy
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
