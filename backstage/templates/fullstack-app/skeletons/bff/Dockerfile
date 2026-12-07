FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
# Manifests primeiro (cache de camada): so reinstala se dependencias mudarem.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node src ./src
USER node
EXPOSE 3001
# node direto (sem npm start) para o SIGTERM chegar ao processo.
CMD ["node", "src/server.js"]
