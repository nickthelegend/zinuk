/**
 * Serves the built web app from the API's own port, so one process hosts all of
 * Zinuk (see Dockerfile). Only when ZINUK_WEB_DIST names the build folder;
 * `pnpm start` uses Vite instead.
 */
import "./names.js";
import { createReadStream, existsSync, statSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".ttf": "font/ttf", ".woff": "font/woff", ".woff2": "font/woff2", ".mp4": "video/mp4",
};
const isFile = (f: string) => existsSync(f) && statSync(f).isFile();

/** Answers with a file from the build, or the page that routes the address. False when there is no build to serve. */
export function serveWeb(res: ServerResponse, pathname: string, dist = process.env.ZINUK_WEB_DIST): boolean {
  if (!dist) return false;
  const root = resolve(dist);
  let rel: string;
  try {
    rel = normalize(decodeURIComponent(pathname));
  } catch {
    return false;
  }
  let file = join(root, rel);
  if (!file.startsWith(root + sep) || !isFile(file)) {
    if (extname(rel)) return false;
    file = join(root, rel.startsWith("/mobile") && isFile(join(root, "mobile/index.html")) ? "mobile/index.html" : "index.html");
  }
  if (!isFile(file)) return false;
  const hashed = /[-.][\w-]{8,}\.(js|css|woff2?|ttf)$/.test(file);
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "content-length": statSync(file).size, "cache-control": hashed ? "public, max-age=31536000, immutable" : "no-cache" });
  createReadStream(file).pipe(res);
  return true;
}
