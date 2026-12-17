import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Every screen and sheet of the phone app, read live from Stellar testnet,
 * with no sideways scroll at either width. Screens are saved when JUNO_SHOTS
 * names a folder. The only write here is the sign-in itself (friendbot and
 * the USDC swap); the approval sheet is opened on a swap and rejected.
 */

const SHOTS = process.env.JUNO_SHOTS ?? null;

async function snap(page: Page, name: string, settle = 2500) {
  await page.waitForTimeout(settle);
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll, `${name} scrolls sideways`).toBeLessThanOrEqual(inner);
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}-${page.viewportSize()!.width}.png`) });
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).last();

test("every screen and sheet renders live data without sideways scroll", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/mobile/");
  await expect(page.getByText(/sealed-bid/i).first()).toBeVisible();
  await snap(page, "landing");

  await page.goto("/mobile/profile");
  await snap(page, "profile-signed-out");
  await button(page, "Sign in").click();
  await expect(page.getByText("Sign in to Juno")).toBeVisible();
  await snap(page, "sheet-sign-in", 800);
  await button(page, "Make my testnet wallet").click();
  await expect(page.getByText("Total value")).toBeVisible({ timeout: 180_000 });
  await snap(page, "profile");

  // The approval sheet, rejected: nothing is signed.
  await button(page, /^Swap 50 XLM for USDC/).click();
  await expect(button(page, "Approve")).toBeVisible({ timeout: 60_000 });
  await snap(page, "sheet-approve", 800);
  await button(page, "Reject").click();

  await page.goto("/mobile/social");
  await expect(page.getByRole("button", { name: "Comments" }).first()).toBeVisible();
  await snap(page, "feed");
  await page.getByRole("button", { name: "Comments" }).first().click();
  await expect(page.getByPlaceholder("Add a comment...")).toBeVisible();
  await snap(page, "sheet-comments", 1500);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /^Create/ }).first().click();
  await expect(page.getByRole("button", { name: /^Start a raise/ })).toBeVisible();
  await snap(page, "sheet-create", 1000);
  await page.keyboard.press("Escape");

  for (const [route, name] of [
    ["/mobile/trade", "markets"],
    ["/mobile/reels", "reels"],
    ["/mobile/post", "post"],
    ["/mobile/burns", "redemptions"],
    ["/mobile/raises", "raises"],
    ["/mobile/creators", "creators"],
    ["/mobile/send", "send"],
  ] as const) {
    await page.goto(route);
    await snap(page, name, 6000);
  }

  // The newest coin, its post, its first holder's trader page and its trade sheet.
  const market = (await (await page.request.get("/api/market")).json()) as { coins: { id: string; creator: string }[] };
  const coin = market.coins.at(-1)!;
  await page.goto(`/mobile/coin/${coin.id}`);
  await expect(page.getByText("Opening auction")).toBeVisible({ timeout: 60_000 });
  await snap(page, "coin", 5000);
  await button(page, "Buy").click();
  await page.getByRole("button", { name: "5", exact: true }).last().click();
  await snap(page, "sheet-trade", 2500);
  await page.getByRole("button", { name: "Close" }).last().click();
  await page.getByRole("button", { name: "Ask Juno AI" }).first().click();
  await snap(page, "sheet-ask", 1000);
  await page.keyboard.press("Escape");

  await page.goto(`/mobile/trader/${coin.creator}`);
  await snap(page, "trader", 6000);

  const moments = (await (await page.request.get("/api/moments")).json()) as { moments: { id: string; coin?: string | null }[] };
  const post = moments.moments.find((m) => m.coin);
  if (post) {
    await page.goto(`/mobile/post/${post.id}`);
    await snap(page, "post-detail", 6000);
  }

  await page.goto("/mobile/raises");
  const first = page.getByRole("link", { name: /, raise \d+\. Open it\./ }).first();
  if (await first.isVisible({ timeout: 10_000 }).catch(() => false)) {
    await first.click();
    await page.waitForURL(/\/mobile\/raise\/\d+/);
    await snap(page, "raise", 6000);
  }

  expect(errors).toEqual([]);
});
