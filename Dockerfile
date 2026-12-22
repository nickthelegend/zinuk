# Juno in one container: the API, the web app and the phone app at /mobile.
#   docker compose up --build   ->  http://localhost:8080
FROM node:22-slim AS build
ENV CI=1 PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /juno
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @juno/sdk build && pnpm --filter @juno/app export:web && pnpm --filter @juno/web build

FROM node:22-slim
ENV NODE_ENV=production PORT=8080 JUNO_WEB_DIST=/juno/apps/web/dist
WORKDIR /juno
COPY --from=build --chown=node:node /juno /juno
# The volumes take this ownership when they are first created.
RUN mkdir -p .secrets apps/api/data && chown node:node .secrets apps/api/data
USER node
EXPOSE 8080
WORKDIR /juno/apps/api
CMD ["node", "--conditions=source", "--import", "tsx", "src/server.ts"]
