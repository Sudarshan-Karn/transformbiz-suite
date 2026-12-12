# TransformBiz app server. Built by Cloud Build when deploy.sh runs "gcloud run deploy --source".
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY server.mjs tb-config.json ./
COPY public ./public
USER node
CMD ["node", "server.mjs"]
