/** Somebody uploads a clip of their own. Who sees it before anybody has looked at it, on testnet. */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { approveCost } from "./cost";

/** Our test card ("TEST FILE"), made into a file nobody has seen before: an empty box at the end, which players skip. */
function newClip(): Buffer {
  const card = readFileSync(new URL("../../../fixtures/api-seed/media/abf54ff4417c895274991fdb89aee4cc8b6e25a7e8e1424594ea8b7ebd35652a.mp4", import.meta.url));
  const box = Buffer.concat([Buffer.alloc(4), Buffer.from("free"), randomBytes(16)]);
  box.writeUInt32BE(box.length);
  return Buffer.concat([card, box]);
}

const TITLE = "Our own test clip";
/** The three lists, once they have loaded: how often each names the clip. */
async function lists(page: Page, slug: string) {
  const found: Record<string, number> = {};
  await page.goto("/app");
  await expect(page.locator(".lx-body a[href^='/app/coin/']").first()).toBeVisible();
  found.launches = await page.locator(".lx-body").getByText(TITLE).count();
  await page.goto("/app/trade");
  await expect(page.locator(".crows .crow").first()).toBeVisible();
  const all = page.locator(".crows-all");
  if (await all.isVisible()) await all.click();
  found.trade = await page.locator(".crows").getByText(new RegExp(slug)).count();
  await page.goto("/app/reels");
  await expect(page.locator(".reel").first()).toBeVisible();
  found.feed = await page.locator(".reel").filter({ hasText: TITLE }).count();
  return found;
}

test("a clip of your own shows on its page to anyone with the link and in your lists, and waits in everybody else's", async ({ browser, page, contextOptions, viewport, colorScheme, hasTouch, baseURL }) => {
  await page.goto("/app/post");
  await page.getByRole("button", { name: "Make one" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "clip.mp4", mimeType: "video/mp4", buffer: newClip() });
  const slug = `LOOK${Date.now().toString(36).slice(-6).toUpperCase()}`;
  await expect(page.getByLabel("Ticker")).toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Title").fill(TITLE);
  await page.getByLabel("Caption").fill("A test card, uploaded by our own browser test.");
  await page.getByLabel("Ticker").fill(slug);
  await page.getByRole("button", { name: "Post and open bids" }).click();
  await approveCost(page);
  await expect(page.getByText("It takes bids now")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText("Share the link: others find it in the lists once we've looked at your clip.")).toBeVisible();
  await page.getByRole("button", { name: "Open the launch" }).click();
  await page.waitForURL(/\/app\/coin\/C[A-Z2-7]{55}$/);
  const url = page.url();
  console.log(`      ${slug} ${url}`);

  // The browser that posted it.
  const mine = await lists(page, slug);
  expect(mine.launches, "your Launches").toBeGreaterThan(0);
  expect(mine.trade, "your Trade").toBeGreaterThan(0);
  expect(mine.feed, "your Feed").toBe(1);

  // Somebody else with the link, and without it.
  const context = await browser.newContext({ ...contextOptions, viewport, colorScheme, hasTouch, baseURL });
  const other = await context.newPage();
  await other.goto(url);
  await expect(other.getByRole("button", { name: `About ${TITLE}` })).toBeVisible();
  expect(await lists(other, slug)).toEqual({ launches: 0, trade: 0, feed: 0 });
  await context.close();
});
