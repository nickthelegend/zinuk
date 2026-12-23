import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Zinuk's phone app, driven end to end in Chrome on Stellar testnet.
 *
 * - post: sign in, post a locally generated TEST FILE photo (its coin is
 *   launched by the factory), seal a bid, reveal it, settle the auction,
 *   claim the refund, buy, sell, redeem against the floor, comment, watch,
 *   ask Zinuk AI.
 * - raise: start a raise (SAFT issued + launchpad create), seal a private
 *   bid, open it, buy public tickets, bring the drand round on chain, draw,
 *   claim the SAFT, claim and release both milestones, launch.
 * - money: sign in, swap XLM for USDC on the DEX, post a TEST FILE clip,
 *   tip a Bluesky account, send USDC home with a post, and claim that gift
 *   on the web claim page with a (virtual) passkey.
 *
 * Every hash the app confirmed is re-checked `successful` on Horizon here and
 * written to deployments/e2e/<time>-app-<flow>.json.
 */

const HERE = __dirname;
const ROOT = join(HERE, "../../..");
const FIXTURES = join(HERE, "fixtures");
const HORIZON = "https://horizon-testnet.stellar.org";
const SHOTS = process.env.ZINUK_SHOTS ?? null;

type Tx = { label: string; tx: string };

class Run {
  txs: Tx[] = [];
  accounts: { [k: string]: string } = {};
  started = new Date().toISOString();
  viewport = "";
  constructor(public which: string) {}
  async verify() {
    for (const t of this.txs) {
      const res = await fetch(`${HORIZON}/transactions/${t.tx}`);
      expect(res.status, `${t.label} ${t.tx}`).toBe(200);
      const body = (await res.json()) as { successful: boolean };
      expect(body.successful, `${t.label} ${t.tx}`).toBe(true);
    }
  }
  write() {
    const dir = join(ROOT, "deployments/e2e");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${this.started.replace(/[:.]/g, "-")}-app-${this.which}.json`);
    writeFileSync(file, JSON.stringify({ started: this.started, finished: new Date().toISOString(), which: `app-${this.which}`, via: "apps/app web export in Chrome (Playwright)", viewport: this.viewport, accounts: this.accounts, txs: this.txs.map((t) => ({ ...t, successful: true })) }, null, 2) + "\n");
  }
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(SHOTS, `${name}-${page.viewportSize()!.width}.png`) });
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).last();

/**
 * Approve the next transaction on the app's sheet and wait for the app to
 * confirm a transaction hash it has not confirmed before. An error the app
 * shows instead (role=alert) fails the test with its text.
 */
async function approve(page: Page, rec: Run, label: string, screenshot?: string) {
  const ok = button(page, "Approve");
  await ok.waitFor({ state: "visible", timeout: 180_000 });
  if (screenshot) await shot(page, screenshot);
  const known = new Set(rec.txs.map((t) => t.tx));
  const alerts = await page.getByRole("alert").allInnerTexts();
  const landed = page.waitForResponse((r) => {
    const m = r.url().match(/horizon-testnet\.stellar\.org\/transactions\/([0-9a-f]{64})$/);
    return !!m && r.status() === 200 && !known.has(m[1]);
  }, { timeout: 240_000 });
  await ok.click();
  let done = false;
  const failed = (async () => {
    while (!done) {
      await new Promise((r) => setTimeout(r, 1000));
      const now = await page.getByRole("alert").allInnerTexts().catch(() => [] as string[]);
      const fresh = now.filter((t) => t.trim() && !alerts.includes(t));
      if (fresh.length) return fresh.join(" | ");
    }
    return new Promise<string>(() => undefined);
  })();
  const outcome = await Promise.race([landed.then((r) => ({ r })), failed.then((e) => ({ e }))]).finally(() => {
    done = true;
  });
  if ("e" in outcome) throw new Error(`${label}: the app showed "${outcome.e}"`);
  const response = outcome.r;
  const tx = response.url().split("/").pop()!;
  const body = (await response.json().catch(() => ({}))) as { source_account?: string; successful?: boolean };
  expect(body.successful, `${label} ${tx}`).toBe(true);
  if (body.source_account && !rec.accounts.wallet) rec.accounts.wallet = body.source_account;
  rec.txs.push({ label, tx });
  return tx;
}

async function signIn(page: Page, rec: Run) {
  await page.goto("/mobile/profile");
  await button(page, "Sign in").click();
  await expect(page.getByText("Sign in to Zinuk")).toBeVisible();
  await shot(page, "sheet-sign-in");
  await button(page, "Make my testnet wallet").click();
  await expect(page.getByText("Total value")).toBeVisible({ timeout: 180_000 });
  await expect(page.getByText(/USDC balance/)).toBeVisible();
}

async function waitForText(page: Page, text: string | RegExp, ms: number) {
  // Expo Router keeps earlier screens mounted (hidden), so match visible text only.
  await expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible({ timeout: ms });
}

test("post a photo, run its sealed-bid opening, trade, redeem and talk", async ({ page }) => {
  const rec = new Run("post");
  rec.viewport = `${page.viewportSize()!.width}x${page.viewportSize()!.height}`;
  await signIn(page, rec);
  await shot(page, "profile");

  // Post: a locally generated photo labelled TEST FILE.
  await page.goto("/mobile/post");
  await shot(page, "post-empty");
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Choose photo").click();
  await (await chooser).setFiles(join(FIXTURES, "test-photo.png"));
  const slug = `e2e${Date.now().toString(36).slice(-5)}`;
  await page.getByPlaceholder("night-market").fill(slug);
  await page.getByPlaceholder("Say what this is").fill("TEST FILE: an image generated locally by the Zinuk e2e run, not a real post.");
  await shot(page, "post-ready");
  await button(page, "Launch post").click();
  await approve(page, rec, `launch $${slug.toUpperCase()} through the factory (media stored by sha256)`, "sheet-approve");
  await page.waitForURL(/\/mobile\/coin\/C[A-Z2-7]{55}/, { timeout: 120_000 });
  const coin = page.url().split("/").pop()!;
  rec.accounts.coin = coin;

  // Sealed bid during the commit window.
  await expect(button(page, "Place sealed bid")).toBeVisible();
  const hero = await page.evaluate(() => [...document.querySelectorAll("img")].some((i) => /\/media\/[0-9a-f]{64}\.jpg$/.test(i.src) && i.naturalWidth > 0));
  expect(hero, "the coin page shows the posted photo").toBe(true);
  await shot(page, "coin-auction-commit");
  await button(page, "Place sealed bid").click();
  await approve(page, rec, "commit a sealed bid (50 coins, max 0.002 USDC, escrow in 0.1 USDC lots)");
  await waitForText(page, "Your bid is sealed", 60_000);

  // Reveal once the window turns.
  await expect(button(page, "Reveal my bid")).toBeEnabled({ timeout: 150_000 });
  await shot(page, "coin-auction-reveal");
  await button(page, "Reveal my bid").click();
  await approve(page, rec, "reveal the bid (amount, max price, salt)");

  // Settle once reveals close.
  await expect(button(page, "Settle the auction")).toBeVisible({ timeout: 150_000 });
  await button(page, "Settle the auction").click();
  await approve(page, rec, "settle the auction at one clearing price");
  await expect(button(page, "Buy")).toBeVisible({ timeout: 120_000 });

  // The escrow the bid did not spend.
  const refund = page.getByRole("button", { name: /Claim auction refund/ }).first();
  if (await refund.isVisible({ timeout: 20_000 }).catch(() => false)) {
    await refund.click();
    await button(page, /Claim auction refund/).click();
    await approve(page, rec, "claim the unspent bid escrow");
    await button(page, "Done").click();
  }
  await shot(page, "coin-curve");

  // Buy, sell, redeem on the trade sheet's numpad.
  const trade = async (side: "Buy" | "Sell" | "Redeem", digits: string, label: string) => {
    if (side === "Redeem") await page.getByRole("button", { name: "Redeem against the floor" }).first().click();
    else await button(page, "Buy").click();
    if (side === "Sell") await page.getByRole("button", { name: "Sell", exact: true }).first().click();
    // Switching side clears the amount; let that render before typing.
    await expect(page.getByText(/^(Held|You have|Balance)/).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 }).catch(() => undefined);
    await page.waitForTimeout(1000);
    for (const d of digits) await page.getByRole("button", { name: d, exact: true }).last().click();
    await page.waitForTimeout(1500);
    if (side === "Buy") await shot(page, "sheet-trade");
    await button(page, new RegExp(`^${side}`)).click();
    await approve(page, rec, label);
    await waitForText(page, "Done", 120_000);
    await button(page, "Done").click();
  };
  await trade("Buy", "10", "buy 10 coins on the curve (max-cost guard 1%)");
  await trade("Sell", "3", "sell 3 coins back to the curve (min-out guard 99%)");
  await trade("Redeem", "2", "redeem 2 coins against the floor vault");

  // Comment (signed by the wallet, kept by the API), watch, ask.
  await page.getByRole("button", { name: /^Comments/ }).first().click();
  await page.getByPlaceholder("Add a comment...").fill("e2e: sealed bid, reveal, settle and trade all landed on testnet.");
  await page.getByText("Post", { exact: true }).last().click();
  await waitForText(page, "e2e: sealed bid, reveal, settle", 30_000);
  await shot(page, "sheet-comments");
  await page.keyboard.press("Escape");
  await page.goto(`/mobile/coin/${coin}`);
  await button(page, "Watch").click();
  await expect(button(page, "Stop watching")).toBeVisible();
  await page.getByRole("button", { name: "Ask Zinuk AI" }).first().click();
  await page.getByRole("button", { name: "How did the opening clear?" }).click();
  await waitForText(page, /read-only, live reads|Setup required/, 90_000);
  await shot(page, "sheet-ask");
  await page.keyboard.press("Escape");

  // The caption went up as the creator's post: the feed links its thread.
  await page.goto("/mobile/social");
  await page.getByRole("link", { name: /^(Reply|\d+ repl)/ }).first().click();
  await page.waitForURL(/\/mobile\/post\/[0-9a-z-]+/, { timeout: 30_000 });
  await expect(page.getByPlaceholder("Write a reply…").filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await shot(page, "post-thread");
  // This post's own caption is a signed post about its coin.
  const own = (await (await page.request.get(`/api/social/posts?coin=${coin}`)).json()) as { posts: { body: string; author: { wallet: string } }[] };
  expect(own.posts.some((p) => p.body.startsWith("TEST FILE: an image generated locally"))).toBe(true);

  await rec.verify();
  rec.write();
  await page.context().storageState({ path: join(HERE, ".results/post-state.json") });
});

test("start a raise, run its private round, lottery and milestones", async ({ page }) => {
  const rec = new Run("raise");
  rec.viewport = `${page.viewportSize()!.width}x${page.viewportSize()!.height}`;
  await signIn(page, rec);

  await page.goto("/mobile/raises");
  await shot(page, "raises");
  await button(page, "New raise").click();
  await page.getByTestId("raise-name").fill("E2E test raise (not a real project)");
  const code = `T${Date.now().toString(36).toUpperCase().slice(-6)}`;
  await page.getByTestId("raise-code").fill(code);
  await shot(page, "raise-new");
  await button(page, "Issue SAFT and open the raise").click();
  await approve(page, rec, `issue the ${code} SAFT (issuer, SAC, launchpad admin, issuer locked; lock tx)`);
  await approve(page, rec, "open the raise on the launchpad (demo timings)");
  await page.waitForURL(/\/mobile\/raise\/\d+/, { timeout: 120_000 });
  rec.accounts.raise = page.url().split("/").pop()!;

  await page.getByTestId("private-amount").fill("10");
  await shot(page, "raise-private");
  await button(page, "Seal a private bid").click();
  await approve(page, rec, "seal a private bid (10 USDC escrow, the same for everyone)");

  await expect(button(page, "Open my private bid")).toBeVisible({ timeout: 200_000 });
  await button(page, "Open my private bid").click();
  await approve(page, rec, "open the private bid");

  await expect(button(page, /^Enter with/)).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: /^5 ×/ }).last().click();
  await shot(page, "raise-public");
  await button(page, /^Enter with/).click();
  await approve(page, rec, "enter the public sale with 5 tickets (10 USDC)");

  const submit = button(page, "Bring the drand round on chain");
  const drawBtn = button(page, "Draw the lottery");
  await expect(submit.or(drawBtn)).toBeVisible({ timeout: 300_000 });
  await shot(page, "raise-lottery");
  if (await submit.isVisible()) {
    await submit.click();
    await approve(page, rec, "bring the drand quicknet round on chain (BLS checked by the beacon)");
  }
  await expect(drawBtn).toBeVisible({ timeout: 60_000 });
  await drawBtn.click();
  await approve(page, rec, "draw the lottery with the drand randomness");

  await expect(button(page, "Claim my SAFT and any refund")).toBeVisible({ timeout: 60_000 });
  await button(page, "Claim my SAFT and any refund").click();
  await approve(page, rec, "claim the SAFT (trustline added first)");

  for (const [i, title] of ["Testnet beta", "Mainnet launch"].entries()) {
    await page.getByTestId("milestone-evidence").fill(`https://example.com/juno-e2e/milestone-${i + 1}`);
    await button(page, "Claim this milestone").click();
    await approve(page, rec, `claim milestone ${i + 1} (${title})`);
    await waitForText(page, /Veto window: /, 60_000);
    if (i === 0) await shot(page, "raise-milestones");
    await expect(button(page, "Release")).toBeVisible({ timeout: 150_000 });
    await button(page, "Release").click();
    await approve(page, rec, `release milestone ${i + 1} after the 60 s veto window`);
  }
  await button(page, "Launch: unfreeze every holder").click();
  await approve(page, rec, "launch: unfreeze every SAFT holder");
  await waitForText(page, /every SAFT holder was unfrozen in one call/, 60_000);
  await shot(page, "raise-launched");

  await rec.verify();
  rec.write();
});

test("swap, post a clip, tip a Bluesky account and send money home", async ({ page, browser }) => {
  const rec = new Run("money");
  rec.viewport = `${page.viewportSize()!.width}x${page.viewportSize()!.height}`;
  await signIn(page, rec);

  await button(page, /^Swap 50 XLM for USDC/).click();
  await approve(page, rec, "swap 50 XLM for USDC on the testnet DEX (path payment)");

  // A clip post: the upload path with a locally generated TEST FILE clip.
  await page.goto("/mobile/post");
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Choose clip").click();
  await (await chooser).setFiles(join(FIXTURES, "test-clip.mp4"));
  const slug = `clip${Date.now().toString(36).slice(-5)}`;
  await page.getByPlaceholder("night-market").fill(slug);
  await page.getByPlaceholder("Say what this is").fill("TEST FILE: a clip generated locally by the Zinuk e2e run, not a real post.");
  await button(page, "Launch post").click();
  await approve(page, rec, `launch $${slug.toUpperCase()} with a clip stored by sha256`);
  await page.waitForURL(/\/mobile\/coin\/C[A-Z2-7]{55}/, { timeout: 120_000 });
  rec.accounts.clipCoin = page.url().split("/").pop()!;
  // The clip went up with a poster frame, and its moment is linked to the coin.
  const moments = (await (await page.request.get("/api/moments")).json()) as { moments: { coin: string | null; poster?: string; mime: string }[] };
  const clip = moments.moments.find((m) => m.coin === rec.accounts.clipCoin);
  expect(clip?.mime, "clip moment").toBe("video/mp4");
  expect(clip?.poster, "clip poster frame").toMatch(/^\/media\/[0-9a-f]{64}\.jpg$/);
  await expect(page.locator("img[src*='/media/']").first()).toBeAttached({ timeout: 30_000 });
  await shot(page, "coin-clip");

  // Tip a Bluesky account (the tip waits under its DID; refundable after 30 days).
  await page.goto("/mobile/creators");
  await page.getByTestId("kol-handle").fill("testaccount.bsky.social");
  await button(page, "Find").click();
  await waitForText(page, /^@testaccount\.bsky\.social$/, 60_000);
  await shot(page, "creators-tip");
  await button(page, /^Tip @testaccount\.bsky\.social/).click();
  await approve(page, rec, "tip @testaccount.bsky.social 1 USDC (waits under its DID in the kol contract)");
  await waitForText(page, "Tip sent.", 60_000);
  await page.getByRole("tab", { name: "Claim my tips" }).click();
  await shot(page, "creators-claim");

  // Money home with the clip post.
  await page.goto("/mobile/send");
  await expect(page.getByRole("radio").first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("radio", { name: slug.replace(/^./, (c) => c.toUpperCase()) }).first().click().catch(() => undefined);
  await shot(page, "send");
  await button(page, /^Send 1 USDC with this post/).click();
  await approve(page, rec, "send 1 USDC home with the clip post (gift with a one-time claim key)");
  const link = (await page.getByTestId("gift-link").innerText()).trim();
  expect(link).toMatch(/\/claim\/\d+#k=/);
  await shot(page, "send-link");

  // The person at home: a fresh browser, a virtual passkey, the web claim page.
  const home = await browser.newContext();
  const claimPage = await home.newPage();
  const cdp = await home.newCDPSession(claimPage);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await claimPage.goto(link);
  const deployTx = claimPage.waitForResponse((r) => r.url().endsWith("/api/accounts") && r.request().method() === "POST", { timeout: 180_000 });
  const claimTx = claimPage.waitForResponse((r) => /\/api\/gifts\/\d+\/claim$/.test(r.url()), { timeout: 180_000 });
  await claimPage.getByRole("button", { name: /^Claim 1(\.00)? USDC/ }).click();
  const deployed = (await (await deployTx).json()) as { txHash?: string; error?: string };
  expect(deployed.error ?? null).toBeNull();
  if (deployed.txHash) rec.txs.push({ label: "create the receiver's passkey smart account (fee sponsored)", tx: deployed.txHash });
  const claimed = (await (await claimTx).json()) as { txHash?: string; error?: string };
  expect(claimed.error ?? null).toBeNull();
  rec.txs.push({ label: "claim the gift on the web claim page (passkey smart account, sponsored)", tx: claimed.txHash! });
  await expect(claimPage.getByText(/It's yours/)).toBeVisible({ timeout: 120_000 });
  await home.close();

  await rec.verify();
  rec.write();
  await page.context().storageState({ path: join(HERE, ".results/money-state.json") });
});
