# Interface d'admin de Glance : serveur Node (sans framework) + `yaml` + client ssh.
# L'interface (React + Vite + Vibe Design, avec l'éditeur CodeMirror) est compilée dans un premier stage :
# seul le dossier dist/ en sort, l'image finale n'a que les dépendances d'exécution.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY web ./web
RUN npm run build

FROM node:24-alpine
ENV NODE_ENV=production
RUN apk add --no-cache openssh-client
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY server ./server
COPY --from=build /app/dist ./dist
COPY --chmod=755 docker-entrypoint.sh ./docker-entrypoint.sh
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8084
# /logo.svg est servi sans mot de passe : le contrôle marche aussi avec ADMIN_PASSWORD
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:8084/logo.svg || exit 1
CMD ["./docker-entrypoint.sh"]
