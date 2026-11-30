FROM node:22-bookworm-slim

# Chromium for Puppeteer, plus fonts so scraped pages render text.
RUN apt-get update \
    && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-noto-color-emoji ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    PUPPETEER_NO_SANDBOX=1 \
    DB_PATH=/data/stories.db \
    PORT=3000

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.js enhanced-scraper-v3.js docker-entrypoint.sh ./
COPY public ./public
# Bundled database, copied into /data on first start if none is there yet.
COPY stories.db ./seed/stories.db

RUN chmod +x docker-entrypoint.sh \
    && mkdir -p /data \
    && chown -R node:node /app /data

USER node
VOLUME /data
EXPOSE 3000

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.js"]
