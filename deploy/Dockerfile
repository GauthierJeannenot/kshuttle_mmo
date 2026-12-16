# Images de production de kshuttle_mmo, construites depuis la racine du dépôt :
#   docker build -f deploy/Dockerfile --target server .
#   docker build -f deploy/Dockerfile --target web --build-arg DOMAIN=jeu.exemple.fr .

# ---------- Dépendances de build du client ----------
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund

# ---------- Compilation du client (Vite) ----------
FROM deps AS client-build
# Adresse WebSocket publique, figée dans le bundle au moment du build.
ARG DOMAIN
ARG WS_URL=wss://${DOMAIN}/ws
COPY shared shared
COPY client client
RUN test -n "$DOMAIN" || (echo "DOMAIN manquant (--build-arg DOMAIN=...)" && exit 1)
RUN cd client && VITE_SERVER_URL="$WS_URL" npx vite build

# ---------- Image du serveur de jeu ----------
# Le serveur tourne avec tsx, comme en développement et en CI : `shared/simulation.ts`
# importe `./protocol` sans extension, ce que Node seul ne résout pas après compilation.
FROM node:24-alpine AS server
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
# Dépendances du seul espace de travail serveur (pg, ws, tsx).
RUN npm ci --include=dev --no-audit --no-fund -w server && npm cache clean --force
COPY shared shared
COPY server/src server/src
WORKDIR /app/server
USER node
EXPOSE 8080
# Les migrations de la base s'appliquent au démarrage.
CMD ["node", "--import", "tsx", "src/main.ts"]

# ---------- Image web : Caddy (HTTPS automatique) + client statique ----------
FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=client-build /app/client/dist /srv
