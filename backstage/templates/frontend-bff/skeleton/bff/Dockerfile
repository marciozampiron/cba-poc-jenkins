# Contexto de build = raiz do repositorio: o package-lock.json e unico (npm
# workspaces) e fica la. Ex.: docker build -f bff/Dockerfile .
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
# O package.json do frontend entra porque o lockfile referencia os dois
# workspaces; as dependencias dele nao sao instaladas (--workspace bff).
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/
COPY bff/package.json bff/
RUN npm ci --workspace bff --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node bff/src bff/src
USER node
WORKDIR /app/bff
EXPOSE 3001
# node direto (sem npm start) para o SIGTERM do Kubernetes chegar ao processo.
CMD ["node", "src/server.js"]
