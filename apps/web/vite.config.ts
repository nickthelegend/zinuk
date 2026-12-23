import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { cpSync, createReadStream, existsSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize } from "node:path";

// Zinuk was called Juno until Dec 23 2026: settings under their old names still count.
for (const [name, value] of Object.entries(process.env)) if (name.startsWith("JUNO_")) process.env[`ZINUK_${name.slice(5)}`] ??= value;

/**
 * Zinuk's phone app (apps/app, Expo) exported for the web, served at /mobile
 * next to this site so it shares the /api and /media proxy. `pnpm start` builds it in the background
 * the first time, and this page waits for it; `pnpm --filter @zinuk/app
 * export:web` builds it by hand.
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

const WAIT = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="5"><title>Zinuk's phone app is being built</title>
<body style="margin:0;min-height:100vh;display:grid;place-content:center;gap:12px;text-align:center;padding:24px;background:#0e0720;color:#f4efff;font:500 18px/1.5 system-ui,sans-serif">
<h1 style="margin:0;font-size:34px;letter-spacing:-.03em">Building the phone app</h1><p style="margin:0 auto;max-width:36ch">This happens once and usually takes under a minute. The page opens by itself when it's done.</p>
<p style="margin:12px 0 0"><a href="/app" style="color:inherit;font-weight:700">Run an opening on the web app meanwhile</a></p></body>`;

function mobileApp(): Plugin {
  const serve = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (!url.pathname.startsWith("/mobile")) return next();
    if (!existsSync(join(MOBILE, "index.html"))) {
      res.statusCode = 503;
      if (process.env.ZINUK_PHONE_BUILDING) {
        res.setHeader("content-type", "text/html; charset=utf-8");
        return res.end(WAIT);
      }
      res.setHeader("content-type", "text/plain; charset=utf-8");
      return res.end("Setup required: build the phone app first (pnpm --filter @zinuk/app export:web).");
    }
    const rel = normalize(decodeURIComponent(url.pathname.slice("/mobile".length) || "/")).replace(/^(\.\.[/\\])+/, "");
    let file = join(MOBILE, rel);
    if (!file.startsWith(MOBILE) || !existsSync(file) || statSync(file).isDirectory()) file = join(MOBILE, "index.html");
    res.setHeader("content-type", TYPES[extname(file)] ?? "application/octet-stream");
    createReadStream(file).pipe(res);
  };
  return {
    name: "zinuk-phone-app",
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
      "@zinuk/sdk": fileURLToPath(new URL("../../packages/sdk/src/index.ts", import.meta.url)),
    },
  },
  server: {
    port: Number(process.env.ZINUK_WEB_PORT ?? 5190),
    fs: { allow: ["../.."] },
    proxy: { "/api": `http://localhost:${process.env.ZINUK_API_PORT ?? 8787}`, "/media": `http://localhost:${process.env.ZINUK_API_PORT ?? 8787}` },
  },
  preview: {
    proxy: { "/api": `http://localhost:${process.env.ZINUK_API_PORT ?? 8787}`, "/media": `http://localhost:${process.env.ZINUK_API_PORT ?? 8787}` },
  },
  build: { target: "es2022", chunkSizeWarningLimit: 3000 },
});
