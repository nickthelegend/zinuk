import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
// Point @zinuk/sdk at its TypeScript source (a "source" export condition would also hit node_modules).
export default defineConfig({
  resolve: { alias: { "@zinuk/sdk": fileURLToPath(new URL("../sdk/src/index.ts", import.meta.url)) } },
  test: { testTimeout: 120_000 },
});
