FROM node:22-alpine AS build
WORKDIR /app
# Manifests primeiro (cache de camada): so reinstala se dependencias mudarem.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:1.29-alpine
# Vai para templates/: a imagem nginx roda envsubst e gera conf.d/default.conf.
COPY nginx.conf /etc/nginx/templates/default.conf.template
# Boas-vindas e frases de motivacao no log (roda antes do nginx subir).
COPY motivacao.sh /docker-entrypoint.d/90-motivacao.sh
RUN chmod 755 /docker-entrypoint.d/90-motivacao.sh
ENV BFF_HOST=${{ values.name }}-bff
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
