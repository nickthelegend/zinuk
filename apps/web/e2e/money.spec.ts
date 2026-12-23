import { expect, test, type Locator, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { approveCost } from "./cost";

/**
 * Money that isn't a launch, from a fresh wallet on Stellar testnet: a swap on
 * the DEX, a gift paid in USDC and one paid in XLM, the gift claimed with a
 * passkey by somebody who has no wallet, a tip for a Bluesky account and a tip
 * for a clip. Every transaction the page links to is looked up on Horizon, and
 * a run that got through is written to deployments/e2e.
 */
const started = new Date().toISOString();
const txs: { label: string; tx: string; successful: true }[] = [];
test.afterEach(({}, info) => {
  if (info.status !== "passed") return void (txs.length = 0);
  const { width, height } = info.project.use.viewport!;
  const which = info.title.startsWith("tip") ? "web-tips" : "web-money";
  mkdirSync("../../deployments/e2e", { recursive: true });
  writeFileSync(`../../deployments/e2e/${started.replace(/[:.]/g, "-")}-${which}.json`, JSON.stringify({ started, finished: new Date().toISOString(), which, via: "apps/web in Chrome (Playwright)", viewport: `${width}x${height}`, txs: txs.splice(0) }, null, 2) + "\n");
});

async function landed(link: Locator, label: string) {
  await expect(link).toBeVisible({ timeout: 120_000 });
  const hash = (await link.getAttribute("href"))!.match(/[0-9a-f]{64}/)![0];
  const seen = (await (await fetch(`https://horizon-testnet.stellar.org/transactions/${hash}`)).json()) as { successful?: boolean };
  expect(seen.successful, `${label} ${hash}`).toBe(true);
  console.log(`${label}: ${hash}`);
  txs.push({ label, tx: hash, successful: true });
  return hash;
}
/** Pictures of the steps, when ZINUK_SHOTS names a folder. */
const snap = async (page: Page, name: string) => void (process.env.ZINUK_SHOTS && (await page.waitForTimeout(1500), await page.screenshot({ path: `${process.env.ZINUK_SHOTS}/${name}-${page.viewportSize()!.width}.png` })));
async function makeWallet(page: Page) {
  await page.goto("/app/me");
  await page.getByRole("button", { name: "Make my wallet" }).click();
  await expect(page.getByRole("button", { name: "Swap", exact: true })).toBeVisible({ timeout: 120_000 });
  // The wallet buys its first test USDC while the garden is already open.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^[1-9][\d.]* USDC$/, { timeout: 120_000 });
}

test("swap XLM, send a gift in USDC and one paid in XLM, and claim it with a passkey", async ({ page, browser }) => {
  await makeWallet(page);
  await page.getByRole("button", { name: "Swap", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Swap" });
  await sheet.getByRole("button", { name: "5", exact: true }).click();
  await expect(sheet.getByText(/^\d+\.\d\d$/)).toBeVisible();
  await sheet.getByRole("button", { name: "Swap", exact: true }).click();
  await landed(sheet.locator(".txlink"), "swap XLM for 5 USDC");

  await page.goto("/app/send");
  await expect(page.getByRole("radio").first()).toBeVisible();
  await page.getByLabel("Amount in USDC").fill("1");
  await page.getByRole("button", { name: "Send 1 USDC" }).click();
  await approveCost(page);
  await landed(page.locator(".gone .txlink").last(), "send 1 USDC");
  await snap(page, "sent");
  const link = (await page.locator(".sent-link").innerText()).trim();
  expect(link).toMatch(/\/claim\/\d+#k=/);

  await page.getByRole("button", { name: "Send another" }).click();
  await page.getByRole("button", { name: "Pay XLM" }).click();
  await expect(page.getByText(/^About [\d.]+ XLM$/)).toBeVisible();
  await page.getByRole("button", { name: "Send 1 USDC" }).click();
  await approveCost(page);
  await landed(page.locator(".gone .txlink").first(), "XLM into 1 USDC for a gift");
  await landed(page.locator(".gone .txlink").last(), "send it");

  // Somebody else's phone: no wallet, no XLM, only the link and a passkey.
  const home = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light" });
  const other = await home.newPage();
  const cdp = await home.newCDPSession(other);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await other.goto(link);
  await expect(other.getByRole("button", { name: "Claim 1.00 USDC" })).toBeEnabled();
  await snap(other, "claim");
  await other.getByRole("button", { name: "Claim 1.00 USDC" }).click();
  await expect(other.getByText("It's yours. Only your passkey moves it.")).toBeVisible({ timeout: 120_000 });
  await landed(other.locator(".claim-body .txlink"), "claim it to a passkey account, fee paid for them");
  await expect(other.locator(".paywell b")).toHaveText("1.00 USDC");
  await snap(other, "claimed");
  await home.close();

  // The link works once, and the sender sees that it was used.
  await page.goto(link.replace(/#.*/, ""));
  await expect(page.getByText("Already claimed")).toBeVisible();
  await page.goto("/app/send");
  await expect(page.getByText(/ago, claimed$/)).toBeVisible();
});

test("tip a Bluesky account, and a clip in the feed", async ({ page }) => {
  await makeWallet(page);
  await page.goto("/app/kol");
  await page.getByLabel("Bluesky handle").fill("testaccount.bsky.social");
  await page.getByRole("button", { name: "Find" }).click();
  await page.getByRole("button", { name: "1", exact: true }).click();
  await page.getByRole("button", { name: "Tip @testaccount.bsky.social 1 USDC" }).click();
  await approveCost(page);
  await landed(page.locator(".mframe .txlink"), "tip @testaccount.bsky.social 1 USDC");
  await snap(page, "tipped");

  await page.goto("/app/reels");
  await page.getByRole("button", { name: "Love: tip 0.5 USDC" }).first().click();
  await approveCost(page);
  await landed(page.locator(".reel-react a").first(), "tip a clip 0.5 USDC");
  await snap(page, "clip-tipped");
});
