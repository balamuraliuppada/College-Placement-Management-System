FROM node:22.19.0-bookworm-slim AS base
WORKDIR /app
RUN mkdir -p /data/resumes && chown -R node:node /app /data/resumes
COPY --chown=node:node package*.json ./
USER node
FROM base AS development
RUN npm ci
COPY --chown=node:node . .
EXPOSE 5000
CMD ["npm","run","dev"]
FROM base AS production
ENV NODE_ENV=production
RUN npm ci --omit=dev
COPY --chown=node:node src ./src
EXPOSE 5000
CMD ["node","src/server.js"]
