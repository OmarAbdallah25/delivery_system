# ─── Étape 1 : installer les bibliothèques ─────────────────────────────────────
FROM node:26-alpine AS build
WORKDIR /app

# Seulement ces deux fichiers : si le code change, Docker réutilise cette étape
COPY notification-service/package.json notification-service/package-lock.json ./
# --ignore-scripts : aucune bibliothèque ne lance de script pendant l'installation
RUN npm ci --omit=dev --ignore-scripts

# ─── Étape 2 : l'image finale ──────────────────────────────────────────────────
FROM node:26-alpine
WORKDIR /app

# On prend le résultat de l'étape 1, pas ses restes (cache npm)
COPY --from=build /app/node_modules ./node_modules
COPY notification-service/ .
COPY proto/ ./proto/

# Le seul dossier où le service a le droit d'écrire
RUN mkdir data && chown node:node data

ENV PROTO_DIR=/app/proto
EXPOSE 50053 9103

# Le service tourne avec le compte "node", pas avec root
USER node
CMD ["node", "index.js"]
