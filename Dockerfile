# KarmaSetu SPA — build the Vite app and serve it behind NGINX.
#
# The SPA is built in HTTP mode and pointed at the same-origin "/api" path.
# At runtime the NGINX layer (see nginx.conf) serves the static shell and
# reverse-proxies /api to the API container, giving one same-origin host.
FROM node:22-slim AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Wire the SPA to the real backend at build time (no backend needed to build).
ENV VITE_API_MODE=http
ENV VITE_API_URL=/api
RUN npm run build

# ---- Runtime: static serve + API reverse proxy ----
FROM nginx:1.27-alpine

COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
