#!/usr/bin/env bash
# Cria/atualiza os Secrets da plataforma sem gravar nada sensivel no Git.
set -euo pipefail
: "${GITHUB_TOKEN:?Exporte GITHUB_TOKEN antes de continuar}"
: "${GITHUB_USER:?Exporte GITHUB_USER antes de continuar}"
NS=platform-poc

kubectl apply -f kubernetes/base/namespace.yaml

kubectl -n "$NS" create secret generic backstage-secrets \
  --from-literal=github-token="$GITHUB_TOKEN" \
  --from-literal=github-user="$GITHUB_USER" \
  --dry-run=client -o yaml | kubectl apply -f -

# --- Admin do Jenkins ---------------------------------------------------------
# Ordem de precedencia da senha:
#   1. JENKINS_ADMIN_PASSWORD exportada (ex.: vinda do .env);
#   2. a senha que ja esta no Secret (re-rodar `make up` nao troca a senha);
#   3. uma senha aleatoria gerada agora.
JENKINS_ADMIN_ID="${JENKINS_ADMIN_ID:-admin}"
JENKINS_ADMIN_PASSWORD="${JENKINS_ADMIN_PASSWORD:-}"

if [[ "$JENKINS_ADMIN_PASSWORD" == "admin" || "$JENKINS_ADMIN_PASSWORD" == "$JENKINS_ADMIN_ID" ]]; then
  echo "JENKINS_ADMIN_PASSWORD fraca demais (igual a 'admin' ou ao usuario)." >&2
  echo "Defina outra no .env ou deixe vazia para gerar uma aleatoria." >&2
  exit 1
fi

generated=false
if [[ -z "$JENKINS_ADMIN_PASSWORD" ]]; then
  JENKINS_ADMIN_PASSWORD="$(kubectl -n "$NS" get secret jenkins-admin \
    -o jsonpath='{.data.password}' 2>/dev/null | base64 -d || true)"
fi
if [[ -z "$JENKINS_ADMIN_PASSWORD" ]]; then
  # Alfanumerica: evita caracteres que o CasC interpretaria (ex.: '$').
  JENKINS_ADMIN_PASSWORD="$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 24)"
  generated=true
fi

kubectl -n "$NS" create secret generic jenkins-admin \
  --from-literal=username="$JENKINS_ADMIN_ID" \
  --from-literal=password="$JENKINS_ADMIN_PASSWORD" \
  --dry-run=client -o yaml | kubectl apply -f -

if [[ "$generated" == true ]]; then
  echo "Senha do Jenkins gerada para o usuario '$JENKINS_ADMIN_ID'. Consulte com: make jenkins-password"
fi
