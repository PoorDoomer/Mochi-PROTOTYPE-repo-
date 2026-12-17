# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim
RUN --mount=type=secret,id=proxy_ca \
    apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --chown=node:node server/media/runtime.package.json ./package.json
COPY --chown=node:node server/media/runtime.package-lock.json ./package-lock.json
COPY --chown=node:node vendor/ip-compat ./vendor/ip-compat
RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    npm ci --omit=dev --strict-ssl=true && npm cache clean --force
COPY --chown=node:node server/security.mjs ./server/security.mjs
COPY --chown=node:node server/native ./server/native
COPY --chown=node:node server/media ./server/media
USER node
ENV MOCHI_MEDIA_BIND=0.0.0.0 MOCHI_MEDIA_PORT=7400
EXPOSE 7400
CMD ["node","server/media/index.mjs"]
