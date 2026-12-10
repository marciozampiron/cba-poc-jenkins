FROM jenkins/jenkins:lts-jdk21

USER root

ARG NODE_MAJOR=22
ARG GITLEAKS_VERSION=8.24.3
ARG TRIVY_VERSION=0.76.2
ARG KUBECTL_VERSION=v1.37.3

# make    -> a esteira so sabe falar Makefile
# node    -> lint/test/build rodam nativos aqui (sem docker-in-workspace)
# docker  -> apenas para `docker build/push`, apontando para o daemon `dind`
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends make ca-certificates curl gnupg jq; \
    install -m 0755 -d /etc/apt/keyrings; \
    curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc; \
    chmod a+r /etc/apt/keyrings/docker.asc; \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
      > /etc/apt/sources.list.d/docker.list; \
    curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -; \
    apt-get update; \
    apt-get install -y --no-install-recommends docker-ce-cli nodejs; \
    rm -rf /var/lib/apt/lists/*

# Scanners como binario no agente: sem isso `docker run -v $PWD` sofreria com
# divergencia de path entre o workspace do Jenkins e o daemon de build.
RUN set -eux; \
    arch="$(dpkg --print-architecture)"; \
    case "$arch" in \
      amd64) gl_arch=x64;   tv_arch=Linux-64bit ;; \
      arm64) gl_arch=arm64; tv_arch=Linux-ARM64 ;; \
      *) echo "arquitetura nao suportada: $arch" >&2; exit 1 ;; \
    esac; \
    curl -fsSL "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_${gl_arch}.tar.gz" \
      | tar -xz -C /usr/local/bin gitleaks; \
    curl -fsSL "https://github.com/aquasecurity/trivy/releases/download/v${TRIVY_VERSION}/trivy_${TRIVY_VERSION}_${tv_arch}.tar.gz" \
      | tar -xz -C /usr/local/bin trivy; \
    gitleaks version; trivy --version

# kubectl -> so para o `make deploy` local dos repos gerados. No cluster a
# esteira NAO faz deploy (GitOps: quem aplica e o Argo CD) e o pod do Jenkins
# roda sem token de ServiceAccount (ver kubernetes/base/platform.yaml).
RUN set -eux; \
    arch="$(dpkg --print-architecture)"; \
    curl -fsSL -o /usr/local/bin/kubectl "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/${arch}/kubectl"; \
    chmod 0755 /usr/local/bin/kubectl; \
    kubectl version --client

# Plugins antes da configuracao: mudar o casc nao baixa os plugins de novo.
COPY plugins.txt /usr/share/jenkins/ref/plugins.txt
RUN jenkins-plugin-cli --plugin-file /usr/share/jenkins/ref/plugins.txt

# O casc fica FORA de /var/jenkins_home: no Kubernetes esse caminho e coberto
# pelo PVC (que nao herda o conteudo da imagem) e a configuracao sumiria.
COPY --chown=jenkins:jenkins casc /usr/share/jenkins/casc
ENV CASC_JENKINS_CONFIG=/usr/share/jenkins/casc \
    JAVA_OPTS="-Djenkins.install.runSetupWizard=false"
# Sufixo .override: o Jenkins recopia para o JENKINS_HOME a cada start, mesmo
# com o PVC ja populado por uma versao anterior.
COPY init.groovy.d/org-folder-trigger.groovy /usr/share/jenkins/ref/init.groovy.d/org-folder-trigger.groovy.override

# Entrega por GitOps: `make release` dos repos gerados chama este script da
# plataforma, que grava a versao no ambiente dev do repo GitOps.
COPY --chmod=0755 gitops-release /usr/local/bin/gitops-release

USER jenkins
