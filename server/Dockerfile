# KarmaSetu API — Express + MongoDB
# Multi-stage not needed: the server is plain Node, so we install production
# dependencies and run server.js. Build toolchain is included so the native
# bcrypt binding compiles if no prebuilt binary matches the image.
#
# Build from the REPOSITORY ROOT (the API code lives in server/ and in the
# member folders A/server, B/server, C/server, D/server):
#   docker build -f server/Dockerfile .
# docker-compose.yml does this for you.
FROM node:22-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies first for better layer caching.
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev

# Application source: the server entry files, then each member's server code.
# The folder layout must match the repository so the relative requires work.
COPY server ./server
COPY A/server ./A/server
COPY B/server ./B/server
COPY C/server ./C/server
COPY D/server ./D/server

# Runtime upload directory for evidence files. Persisted via a volume in
# docker-compose so uploaded photos survive container recreation.
RUN mkdir -p server/uploads

WORKDIR /app/server

EXPOSE 5000

# NODE_ENV / MONGO_URI / secrets are supplied at runtime (compose environment).
CMD ["node", "server.js"]
