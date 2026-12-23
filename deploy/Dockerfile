# The server alone, for a page that is hosted elsewhere. Clips, sample bidders, fees for passkey accounts, the event index.
ARG NODE=node:24-alpine
FROM ${NODE}
RUN corepack enable && corepack prepare pnpm@10.29.2 --activate
WORKDIR /zinuk
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/sdk/package.json packages/sdk/
COPY packages/mcp/package.json packages/mcp/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/app/package.json apps/app/
# The root brings tsx, which runs the TypeScript as it is.
RUN pnpm install --frozen-lockfile --filter zinuk --filter "@zinuk/api..."
COPY packages/sdk packages/sdk
COPY apps/api apps/api
COPY fixtures/api-seed fixtures/api-seed
# Keys and clips: both are volumes, and both take this ownership when they are first created.
RUN mkdir -p .secrets apps/api/data && chown node:node .secrets apps/api/data && chmod 700 .secrets
USER node
ENV NODE_ENV=production PORT=8787
WORKDIR /zinuk/apps/api
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD node -e "fetch('http://127.0.0.1:8787/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "--conditions=source", "--import", "tsx", "src/server.ts"]
