# ============================================================================
# Imagen de produccion de la API hibrida (Node.js 20 + Express).
# Construccion: docker build -t ecommerce-hybrid-api .
# ============================================================================
FROM node:20-alpine AS dependencies

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:20-alpine AS runtime

ENV NODE_ENV=production \
    PORT=4000

WORKDIR /app

# El usuario `node` ya existe en la imagen oficial; se reutiliza para no
# ejecutar la API como root.
COPY --from=dependencies --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node src ./src
COPY --chown=node:node sql ./sql
COPY --chown=node:node scripts ./scripts
# Tests de aceptacion: permiten ejecutar la bateria dentro del contenedor
# (docker compose exec api node tests/run-all.js) sin instalar Node en el host.
COPY --chown=node:node tests ./tests

USER node
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:4000/health').then((r) => process.exit(r.status === 200 ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/server.js"]
