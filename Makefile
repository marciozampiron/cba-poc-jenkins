SHELL := /bin/bash
PROFILE ?= platform-poc
.PHONY: check cluster build secret deploy argocd up urls port-forward jenkins-password argocd-password scan-now status clean
check:
	@command -v docker >/dev/null
	@command -v kubectl >/dev/null
	@command -v minikube >/dev/null
	@command -v make >/dev/null
# --insecure-registry: o runtime do node precisa puxar via HTTP do registry
# interno (ver kubernetes/base/registry.yaml). Endereco exato, nao CIDR: o
# containerd nao aceita faixa de IP. A flag so vale na criacao do profile: se
# ele ja existia, rode `make clean` antes.
# --container-runtime=docker: o minikube >= 1.39 usa containerd por padrao, e o
# deploy manual dos repos gerados usa `eval $(minikube docker-env)`.
cluster:
	minikube start -p $(PROFILE) --cpus=4 --memory=7168 --container-runtime=docker --insecure-registry=10.96.0.50:5000
	kubectl config use-context $(PROFILE)
# Ingress: cada app gerada fica em http://<nome>.localhost:8088 (link
# "Abrir aplicacao" no catalogo). *.localhost resolve para 127.0.0.1 sem /etc/hosts.
	minikube -p $(PROFILE) addons enable ingress
build:
	cd backstage && yarn install --immutable && yarn tsc && yarn build:backend
	minikube -p $(PROFILE) image build -t platform-poc/backstage:dev -f packages/backend/Dockerfile backstage
	minikube -p $(PROFILE) image build -t platform-poc/jenkins:dev jenkins
# `minikube image build` pode sair com 0 mesmo quando o build falha; confere de fato.
	@for img in platform-poc/backstage:dev platform-poc/jenkins:dev; do \
	  minikube -p $(PROFILE) image ls | grep -q "$$img" || { echo "imagem $$img nao foi gerada" >&2; exit 1; }; \
	done
secret:
	./scripts/create-secret.sh
deploy:
	kubectl apply -k kubernetes/base
# GitOps: Argo CD com versao fixa (kubernetes/argocd/kustomization.yaml) e o
# ApplicationSet que cria uma Application por apps/<system>/envs/<env>/<component>
# do repo GitOps. --server-side: os CRDs do Argo CD passam do limite do apply comum.
GITOPS_REPO ?= https://github.com/$(shell kubectl -n platform-poc get secret backstage-secrets -o jsonpath='{.data.github-user}' 2>/dev/null | base64 -d)/poc-gitops.git
argocd:
	kubectl apply --server-side --force-conflicts -k kubernetes/argocd
	for d in argocd-server argocd-repo-server argocd-applicationset-controller argocd-redis; do \
	  kubectl -n argocd rollout status deployment/$$d --timeout=300s; done
	kubectl -n argocd rollout status statefulset/argocd-application-controller --timeout=300s
	sed 's#GITOPS_REPO_URL#$(GITOPS_REPO)#g' kubernetes/argocd/golden-path.yaml | kubectl apply -f -
up: check cluster build secret deploy argocd
urls:
	@echo "Rode 'make port-forward' e acesse:"
	@echo "  Backstage: http://localhost:7007"
	@echo "  Jenkins:   http://localhost:8080 (credenciais: make jenkins-password)"
	@echo "  Argo CD:   http://localhost:8090 (credenciais: make argocd-password)"
	@echo "  Apps:      http://<nome>.localhost:8088 (prd), http://<nome>-dev.localhost:8088, http://<nome>-qa.localhost:8088"
# O Backstage exige que o navegador use exatamente a baseUrl configurada
# (http://localhost:7007). O NodePort do `minikube service` gera outra URL e
# quebra a chamada da UI para a API (baseUrl/CORS).
port-forward:
	@echo "Backstage: http://localhost:7007 | Jenkins: http://localhost:8080 | Argo CD: http://localhost:8090 | Apps: http://<nome>[-dev|-qa].localhost:8088 (Ctrl+C encerra)"
	@trap 'kill 0' INT TERM EXIT; \
	kubectl -n platform-poc port-forward svc/backstage 7007:7007 & \
	kubectl -n platform-poc port-forward svc/jenkins 8080:8080 & \
	kubectl -n argocd port-forward svc/argocd-server 8090:80 & \
	kubectl -n ingress-nginx port-forward svc/ingress-nginx-controller 8088:80 & \
	wait
jenkins-password:
	@echo "usuario: $$(kubectl -n platform-poc get secret jenkins-admin -o jsonpath='{.data.username}' | base64 -d)"
	@echo "senha:   $$(kubectl -n platform-poc get secret jenkins-admin -o jsonpath='{.data.password}' | base64 -d)"
argocd-password:
	@echo "usuario: admin"
	@echo "senha:   $$(kubectl -n argocd get secret argocd-initial-admin-secret -o jsonpath='{.data.password}' | base64 -d)"
# Dispara agora, sem esperar o ciclo de 1 min: o scan da organizacao (descobre
# repositorios novos/apagados) e a indexacao de cada repositorio ja conhecido
# (descobre branches, PRs e commits novos; o scan da organizacao nao reindexa
# repositorios que ja existiam).
# Requer `make port-forward` ativo. O crumb (CSRF) e ligado a sessao, por isso
# o cookie jar; ele fica em .jenkins-cookies e e sobrescrito a cada execucao.
JENKINS_URL ?= http://localhost:8080
scan-now:
	@user=$$(kubectl -n platform-poc get secret jenkins-admin -o jsonpath='{.data.username}' | base64 -d); \
	pass=$$(kubectl -n platform-poc get secret jenkins-admin -o jsonpath='{.data.password}' | base64 -d); \
	crumb=$$(curl -fsS -c .jenkins-cookies -u "$$user:$$pass" \
	  '$(JENKINS_URL)/crumbIssuer/api/xml?xpath=concat(//crumbRequestField,":",//crumb)') && \
	curl -fsS -b .jenkins-cookies -u "$$user:$$pass" -H "$$crumb" -X POST \
	  '$(JENKINS_URL)/job/poc-golden-path/build?delay=0' && \
	echo "Scan disparado: $(JENKINS_URL)/job/poc-golden-path/computation/console" && \
	for repo in $$(curl -gfsS -u "$$user:$$pass" '$(JENKINS_URL)/job/poc-golden-path/api/json?tree=jobs[name]' | \
	    python3 -c 'import sys,json; print(*[j["name"] for j in json.load(sys.stdin)["jobs"]])'); do \
	  curl -fsS -b .jenkins-cookies -u "$$user:$$pass" -H "$$crumb" -X POST \
	    "$(JENKINS_URL)/job/poc-golden-path/job/$$repo/build?delay=0" && echo "Indexando $$repo"; \
	done
status:
	kubectl get pods,svc -n platform-poc
clean:
	minikube delete -p $(PROFILE)
