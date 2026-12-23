import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// @zinuk/sdk is consumed as TypeScript source (no build step), like `tsx --conditions=source` does for the server.
export default defineConfig({
  resolve: { alias: { "@zinuk/sdk": fileURLToPath(new URL("../../packages/sdk/src/index.ts", import.meta.url)) } },
  test: { testTimeout: 120_000, hookTimeout: 120_000, fileParallelism: false },
});
