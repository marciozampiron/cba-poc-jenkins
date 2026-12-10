SHELL := /bin/bash
APP ?= ${{ values.name }}
# No Jenkins, IMAGE_REGISTRY vem do ambiente do controller. Localmente caem
# nos defaults: imagens `local/...` e namespace `apps` (so no `make deploy` local).
REGISTRY ?= $(or $(IMAGE_REGISTRY),local)
NAMESPACE ?= apps
# Onde esta versao e entregue no repo GitOps: apps/<SYSTEM>/envs/dev/<COMPONENT>/.
SYSTEM ?= $(APP)
COMPONENT ?= app
# Tag imutavel: o commit identifica exatamente o que esta rodando no cluster.
TAG ?= $(shell git rev-parse --short=12 HEAD 2>/dev/null || echo dev)
FRONTEND_IMAGE := $(REGISTRY)/$(APP)-frontend:$(TAG)
BFF_IMAGE := $(REGISTRY)/$(APP)-bff:$(TAG)
.PHONY: install dev test build images push deploy clean release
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
# Deploy direto, so para teste local. No cluster quem aplica e o Argo CD, a
# partir do repo GitOps (ver `release`).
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
# Entrega (GitOps): grava esta versao (imagem + k8s/base deste commit) no
# ambiente dev do repo GitOps; o Argo CD aplica. `gitops-release` e um script
# da plataforma que vem na imagem do Jenkins: a esteira nao acessa o cluster.
release:
	gitops-release $(SYSTEM) $(COMPONENT) $(APP)-frontend=$(FRONTEND_IMAGE) $(APP)-bff=$(BFF_IMAGE)
