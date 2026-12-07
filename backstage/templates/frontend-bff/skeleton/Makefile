SHELL := /bin/bash
APP ?= ${{ values.name }}
# No Jenkins, IMAGE_REGISTRY e DEPLOY_NAMESPACE vem do ambiente do controller.
# Localmente caem nos defaults: imagens `local/...` e namespace `apps`.
REGISTRY ?= $(or $(IMAGE_REGISTRY),local)
NAMESPACE ?= $(or $(DEPLOY_NAMESPACE),apps)
# Tag imutavel: o commit identifica exatamente o que esta rodando no cluster.
TAG ?= $(shell git rev-parse --short=12 HEAD 2>/dev/null || echo dev)
FRONTEND_IMAGE := $(REGISTRY)/$(APP)-frontend:$(TAG)
BFF_IMAGE := $(REGISTRY)/$(APP)-bff:$(TAG)
.PHONY: install dev test build images push deploy clean
install:
	npm ci
dev:
	docker compose up --build
test:
	npm test
build:
	npm run build
images:
	docker build -f frontend/Dockerfile -t $(FRONTEND_IMAGE) .
	docker build -f bff/Dockerfile -t $(BFF_IMAGE) .
push:
	docker push $(FRONTEND_IMAGE)
	docker push $(BFF_IMAGE)
# Overlay gerado na hora: aponta os manifests de k8s/base para as imagens
# desta tag sem reescrever arquivos versionados.
deploy:
	@mkdir -p .deploy
	@printf '%s\n' \
	  'resources: [../k8s/base]' \
	  'namespace: $(NAMESPACE)' \
	  'images:' \
	  '  - {name: $(APP)-frontend, newName: $(REGISTRY)/$(APP)-frontend, newTag: "$(TAG)"}' \
	  '  - {name: $(APP)-bff, newName: $(REGISTRY)/$(APP)-bff, newTag: "$(TAG)"}' \
	  > .deploy/kustomization.yaml
	kubectl apply -k .deploy
	kubectl -n $(NAMESPACE) rollout status deployment/$(APP)-bff --timeout=180s
	kubectl -n $(NAMESPACE) rollout status deployment/$(APP)-frontend --timeout=180s
clean:
	docker compose down --volumes
	rm -rf .deploy
