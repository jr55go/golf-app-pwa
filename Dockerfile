FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY curator ./curator
COPY content ./content
COPY scripts/keep-backup.js ./scripts/keep-backup.js

ENV NODE_ENV=production
ENV DATA_DIR=/data
ENV HOST=0.0.0.0
ENV PORT=18787

EXPOSE 18787
VOLUME ["/data"]

CMD ["node", "server/index.js"]
