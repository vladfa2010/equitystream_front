# =============================================================================
# EquityStream Frontend — production image (multi-stage)
#
# Сборка:  docker build -t equitystream-frontend .
#          VITE_API_URL по умолчанию '/api/v1' — относительный путь,
#          nginx сам проксирует /api на контейнер api:3001.
#
# Для сборки с абсолютным URL API:
#   docker build --build-arg VITE_API_URL=https://api.example.com/api/v1 .
# =============================================================================

# ---------- Stage 1: build
FROM node:20-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ARG VITE_API_URL=/api/v1
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

# ---------- Stage 2: nginx runtime
FROM nginx:1.27-alpine

# Статика SPA
COPY --from=build /app/dist /usr/share/nginx/html

# Конфиг: SPA fallback + прокси /api, /graphql, /socket.io + internal /uploads/
# (X-Accel-Redirect, см. backend src/modules/materials/material-upload.service.ts)
COPY nginx.docker.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
