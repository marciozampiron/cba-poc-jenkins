#!/bin/sh
# Roda no start do container (/docker-entrypoint.d da imagem nginx): mensagem
# de boas-vindas e, a cada MOTIVACAO_INTERVALO_S segundos (0 desliga), uma frase.
set -eu

frase() {
  set -- \
    "Deploy feito pelo portal, sem ticket. Bora! 🚀" \
    "Esteira verde, time feliz. ✅" \
    "Frontend servido com carinho pelo golden path. 💙" \
    "Uma página carregada, um usuário feliz. 😄" \
    "Componentes pequenos, ideias grandes." \
    "O jeito certo é o jeito mais fácil. 🛣️"
  shift $((RANDOM % $#))
  echo "$1"
}

log() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $1"; }

log "Frontend de ${{ values.name }} no ar, porta 8080, BFF em ${BFF_HOST}:3001"
log "Criado pelo golden path: repositório, esteira e deploy sem ticket. | $(frase)"

intervalo="${MOTIVACAO_INTERVALO_S:-30}"
if [ "$intervalo" -gt 0 ]; then
  ( while sleep "$intervalo"; do log "Tudo certo por aqui. | $(frase)"; done ) &
fi
