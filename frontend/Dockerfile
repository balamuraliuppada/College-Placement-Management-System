FROM node:22.19.0-bookworm-slim AS dependencies
WORKDIR /app
RUN chown node:node /app
COPY --chown=node:node package*.json ./
USER node
RUN npm ci
COPY --chown=node:node . .
FROM dependencies AS development
EXPOSE 5173
CMD ["npm","run","dev"]
FROM dependencies AS build
RUN npm run build
FROM nginx:1.28.0-alpine AS production
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
