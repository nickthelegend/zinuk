import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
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
  build: { target: "es2022", chunkSizeWarningLimit: 3000 },
});
