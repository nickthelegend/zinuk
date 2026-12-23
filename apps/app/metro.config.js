const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

/**
 * Metro for a pnpm workspace. Expo detects the monorepo and watches the
 * workspace root. `@zinuk/sdk` is bundled straight from its TypeScript source
 * (packages/sdk/src), whose relative imports use Node ESM `.js` suffixes; the
 * resolver maps those to the `.ts` files beside them.
 */
const config = getDefaultConfig(__dirname);
const SDK = path.resolve(__dirname, "../../packages/sdk/src");

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "@zinuk/sdk") return { type: "sourceFile", filePath: path.join(SDK, "index.ts") };
  if (context.originModulePath.startsWith(SDK) && moduleName.startsWith(".") && moduleName.endsWith(".js")) {
    return { type: "sourceFile", filePath: path.resolve(path.dirname(context.originModulePath), moduleName.replace(/\.js$/, ".ts")) };
  }
  return context.resolveRequest(context, moduleName, platform);
};
module.exports = config;
