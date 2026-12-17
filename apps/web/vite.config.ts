import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { cpSync, createReadStream, existsSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize } from "node:path";

/**
 * Juno's phone app (apps/app, Expo) exported for the web, served at /mobile
 * next to this site so it shares the /api and /media proxy. `pnpm --filter
 * @juno/app export:web` builds it; until then /mobile answers "Setup required".
 */
const MOBILE = fileURLToPath(new URL("../app/dist/", import.meta.url));
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
};

function mobileApp(): Plugin {
  const serve = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (!url.pathname.startsWith("/mobile")) return next();
    if (!existsSync(join(MOBILE, "index.html"))) {
      res.statusCode = 503;
      res.setHeader("content-type", "text/plain; charset=utf-8");
      return res.end("Setup required: build the phone app first (pnpm --filter @juno/app export:web).");
    }
    const rel = normalize(decodeURIComponent(url.pathname.slice("/mobile".length) || "/")).replace(/^(\.\.[/\\])+/, "");
    let file = join(MOBILE, rel);
    if (!file.startsWith(MOBILE) || !existsSync(file) || statSync(file).isDirectory()) file = join(MOBILE, "index.html");
    res.setHeader("content-type", TYPES[extname(file)] ?? "application/octet-stream");
    createReadStream(file).pipe(res);
  };
  return {
    name: "juno-mobile-app",
    configureServer: (server) => void server.middlewares.use(serve),
    configurePreviewServer: (server) => void server.middlewares.use(serve),
    closeBundle() {
      if (existsSync(join(MOBILE, "index.html"))) cpSync(MOBILE, fileURLToPath(new URL("./dist/mobile/", import.meta.url)), { recursive: true });
    },
  };
}

export default defineConfig({
  plugins: [react(), mobileApp()],
  define: { global: "globalThis" },
  resolve: {
    alias: {
      buffer: "buffer/",
      "@juno/sdk": fileURLToPath(new URL("../../packages/sdk/src/index.ts", import.meta.url)),
    },
  },
  server: {
    port: Number(process.env.JUNO_WEB_PORT ?? 5190),
    fs: { allow: ["../.."] },
    proxy: { "/api": `http://localhost:${process.env.JUNO_API_PORT ?? 8787}`, "/media": `http://localhost:${process.env.JUNO_API_PORT ?? 8787}` },
  },
  preview: {
    proxy: { "/api": `http://localhost:${process.env.JUNO_API_PORT ?? 8787}`, "/media": `http://localhost:${process.env.JUNO_API_PORT ?? 8787}` },
  },
  build: { target: "es2022", chunkSizeWarningLimit: 3000 },
});
