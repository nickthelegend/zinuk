import { defineConfig } from "@playwright/test";

/**
 * The app's end-to-end run, in real Chrome against Stellar testnet: the
 * exported web build served at /mobile by apps/web (which proxies /api and
 * /media to apps/api). Start both first:
 *
 *   pnpm start                               # wait for "Phone app ready"
 *   pnpm --filter @zinuk/app e2e              # ZINUK_WEB_URL if it isn't on :5190
 *
 * Nothing is mocked: every test makes its own fresh wallet (friendbot), and
 * every transaction is approved on the app's own sheet and checked
 * `successful` on Horizon. The three flows run in parallel because two of
 * them wait on real on-chain windows (auction and raise).
 */
/** Night on the phone and morning on the wide screen; ZINUK_THEME=light swaps them. */
const phone = process.env.ZINUK_THEME === "light" ? "light" : "dark";

export default defineConfig({
  testDir: "./e2e",
  timeout: 25 * 60_000,
  expect: { timeout: 60_000 },
  fullyParallel: true,
  workers: 3,
  retries: 0,
  reporter: [["list"]],
  outputDir: "./e2e/.results",
  use: {
    baseURL: process.env.ZINUK_WEB_URL ?? "http://localhost:5190",
    channel: "chrome",
    headless: true,
    actionTimeout: 60_000,
    navigationTimeout: 60_000,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 }, colorScheme: phone } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 }, colorScheme: phone === "dark" ? "light" : "dark" } },
  ],
});
