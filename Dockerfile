# Zinuk in one container: the API, the web app and the phone app at /mobile.
#   docker compose up --build   ->  http://localhost:8080
FROM node:22-slim AS build
ENV CI=1 PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /zinuk
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @zinuk/sdk build && pnpm --filter @zinuk/app export:web && pnpm --filter @zinuk/web build

FROM node:22-slim
ENV NODE_ENV=production PORT=8080 ZINUK_WEB_DIST=/zinuk/apps/web/dist
WORKDIR /zinuk
COPY --from=build --chown=node:node /zinuk /zinuk
# The volumes take this ownership when they are first created.
RUN mkdir -p .secrets apps/api/data && chown node:node .secrets apps/api/data
USER node
EXPOSE 8080
WORKDIR /zinuk/apps/api
CMD ["node", "--conditions=source", "--import", "tsx", "src/server.ts"]
