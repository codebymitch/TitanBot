FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --include=dev
COPY prisma ./prisma
COPY tsconfig*.json ./
COPY src ./src
COPY lavalink/nodes.json ./lavalink/nodes.json
RUN npm run build && npm prune --omit=dev
# Applies pending migrations, then starts the bot.
CMD ["npm", "start"]
