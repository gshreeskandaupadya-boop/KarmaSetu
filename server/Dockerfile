# KarmaSetu API — Express + MongoDB
# Multi-stage not needed: the server is plain Node, so we install production
# dependencies and run server.js. Build toolchain is included so the native
# bcrypt binding compiles if no prebuilt binary matches the image.
FROM node:22-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies first for better layer caching.
COPY package*.json ./
RUN npm ci --omit=dev

# Copy application source.
COPY . .

# Runtime upload directory for evidence files. Persisted via a volume in
# docker-compose so uploaded photos survive container recreation.
RUN mkdir -p uploads

EXPOSE 5000

# NODE_ENV / MONGO_URI / secrets are supplied at runtime (compose environment).
CMD ["node", "server.js"]
