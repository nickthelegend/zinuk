import { defineConfig } from "@playwright/test";

/**
 * The web app in real Chrome against Stellar testnet. Start Zinuk first
 * (`pnpm start`), then point this at the address it printed:
 *
 *   ZINUK_WEB_URL=http://localhost:5190 pnpm --filter @zinuk/web e2e
 *
 * Nothing is mocked: each run makes a fresh wallet and sends real transactions.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 5 * 60_000,
  expect: { timeout: 60_000 },
  workers: 2,
  fullyParallel: true,
  reporter: [["list"]],
  outputDir: "./e2e/.results",
  use: { baseURL: process.env.ZINUK_WEB_URL ?? "http://localhost:5190", channel: "chrome", headless: true, trace: "retain-on-failure", launchOptions: { args: ["--mute-audio"] } },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 }, colorScheme: "dark" } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: "light" } },
  ],
});
