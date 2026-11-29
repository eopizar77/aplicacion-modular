# syntax=docker/dockerfile:1
# ============================================================================
# Forja Modular — Dockerfile optimizado para discos mecánicos (HDD) y 16 GB RAM
#   1. Cachea node_modules por separado (0s en despliegues posteriores)
#   2. Evita chown masivo sobre node_modules (reduce I/O en HDD un 99 %)
#   3. Desacopla runtime (Nginx) de build para evitar compilaciones duplicadas
# ============================================================================

FROM node:24-alpine AS deps
WORKDIR /app
ENV ASTRO_TELEMETRY_DISABLED=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false

# Copiamos SOLO manifiestos de paquetes primero -> esta capa queda en caché permanente
COPY package.json package-lock.json ./
COPY generator/package.json ./generator/
COPY studio/package.json ./studio/
COPY templates/restaurante/package.json ./templates/restaurante/
COPY templates/corporativo/package.json ./templates/corporativo/

RUN npm ci --no-audit --no-fund --prefer-offline

# ----------------------------------------------------------------------------
# Target: studio (Panel visual + Motor de ensamblaje Astro/Three.js, UID 1000)
FROM deps AS studio
ARG DOMINIO_BASE=homelab.lan
ARG ESQUEMA_URL=http
ARG WEB_PORT=19085
ARG MOSTRAR_INDICE=true
ENV DOMINIO_BASE=${DOMINIO_BASE} \
    ESQUEMA_URL=${ESQUEMA_URL} \
    WEB_PORT=${WEB_PORT} \
    MOSTRAR_INDICE=${MOSTRAR_INDICE} \
    STUDIO_HOST=0.0.0.0 \
    STUDIO_PORT=4322 \
    NODE_OPTIONS="--max-old-space-size=768"

COPY . .

RUN node generator/bin/forja.mjs validate --all \
 && node generator/bin/forja.mjs build --all \
 && mkdir -p /app/.seed \
 && cp -r /app/sites /app/.seed/sites \
 && cp -r /app/dist-sites /app/.seed/dist-sites \
 && chown -R node:node /app/sites /app/dist-sites /app/.seed /app/templates

USER node
EXPOSE 4322
HEALTHCHECK --interval=30s --timeout=3s --start-period=8s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4322/healthz || exit 1
CMD ["node", "studio/src/server.mjs"]

# ----------------------------------------------------------------------------
# Target: runtime (Servidor Nginx ligero e instantáneo — no recompila Node)
FROM nginxinc/nginx-unprivileged:1.29-alpine AS runtime
LABEL org.opencontainers.image.title="forja-sitios" \
      org.opencontainers.image.description="Sitios web generados por Forja Modular" \
      org.opencontainers.image.version="0.2.0"

COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY deploy/nginx/seguridad.conf /etc/nginx/snippets/seguridad.conf

USER root
RUN mkdir -p /usr/share/nginx/html/sites \
 && chown -R 1000:1000 /usr/share/nginx/html/sites \
 && chmod 0775 /usr/share/nginx/html/sites
USER 101

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
