# Contexto de build = raiz do repositorio: o package-lock.json e unico (npm
# workspaces) e fica la. Ex.: docker build -f frontend/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /app
# Manifests primeiro (cache de camada): so reinstala se dependencias mudarem.
# O package.json do bff entra porque o lockfile referencia os dois workspaces.
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/
COPY bff/package.json bff/
RUN npm ci --workspace frontend --no-audit --no-fund
COPY frontend/ frontend/
RUN npm run build --workspace frontend

FROM nginx:1.29-alpine
# Vai para templates/: a imagem nginx roda envsubst e gera conf.d/default.conf.
COPY frontend/nginx.conf /etc/nginx/templates/default.conf.template
ENV BFF_HOST=bff
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 8080
