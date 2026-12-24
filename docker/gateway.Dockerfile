# syntax=docker/dockerfile:1
# Gateway (Express 5 + Socket.IO) image for the local docker-compose stack.
# Secrets are never copied: .dockerignore excludes .env*, certs/ and node_modules.
FROM node:24-bookworm-slim AS builder
WORKDIR /app
COPY . .
# Install production dependencies for the gateway workspace and its service packages.
# The root `prepare` script is "husky || true", so this works without git or devDependencies.
RUN npm ci --omit=dev

FROM node:24-bookworm-slim AS runtime
# ffmpeg is required by fluent-ffmpeg (declared in apps/gateway) and the media backfill script.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production \
    PORT=5000
COPY --from=builder --chown=node:node /app /app
USER node
WORKDIR /app/apps/gateway
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "app.js"]
