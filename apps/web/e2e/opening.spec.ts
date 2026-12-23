/** One person with an empty browser plays a whole launch, on testnet. */
import { expect, test, type Page } from "@playwright/test";
import { approveCost, holdToSeal } from "./cost";

const HORIZON = "https://horizon-testnet.stellar.org";
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const succeeded = async (href: string | null) => {
  const tx = await (await fetch(`${HORIZON}/transactions/${href!.split("/").pop()}`)).json() as { successful: boolean };
  expect(tx.successful, href!).toBe(true);
};

test("try it on the landing page, then set a bud, hold to seal, watch it settle, collect, trade and share", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  // The try-out sends nothing and needs no wallet.
  await page.goto("/");
  await holdToSeal(page);
  await expect(page.getByRole("heading", { name: /^You won 60 coins/ })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /wallet/i.test(k)))).toEqual([]);

  await page.goto("/app");
  await page.getByRole("button", { name: "Bid in a practice launch" }).click();
  await page.waitForURL(/\/app\/coin\/C[A-Z2-7]{55}$/);
  const coin = page.url().split("/").pop()!;
  await expect(page.getByText("Practice", { exact: true })).toBeAttached();

  // A bud follows the arrow keys as well as a finger, and a short press sends nothing.
  await expect(page.locator(".hold")).toBeEnabled();
  const top = page.locator(".stepper input").first();
  const before = Number(await top.inputValue());
  await page.getByRole("slider").first().focus();
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => Number(await top.inputValue())).toBeGreaterThan(before);
  await page.locator(".hold").click();
  await expect(page.locator(".hold")).toContainText("Hold to seal");

  await holdToSeal(page);
  await approveCost(page);
  await expect(page.getByText("Sealed", { exact: true })).toBeVisible();
  await succeeded(await page.locator(".sealed a").getAttribute("href"));
  expect(await wide(page)).toBeLessThanOrEqual(0);

  // The bud opens by itself once bidding closes, then the house settles.
  await expect(page.getByRole("heading", { name: /^(You won|Under water)/ })).toBeVisible({ timeout: 150_000 });
  await page.getByRole("button", { name: /^Collect/ }).click();
  await expect(page.getByText(/^Collected/)).toBeVisible();
  await succeeded(await page.locator(".result a").getAttribute("href"));

  await page.getByRole("button", { name: "Trade", exact: true }).click();
  await page.locator(".btn-buy").click();
  await approveCost(page);
  await expect(page.locator(".trade .txlink")).toBeVisible();
  await succeeded(await page.locator(".trade .txlink").getAttribute("href"));

  await page.goto(`/share/${coin}`);
  await expect(page.getByRole("button", { name: "Save the picture" })).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save the picture" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^zinuk-.+\.png$/);
  expect(errors).toEqual([]);
});

test("someone who asked for no motion sees the same launch, drawn and already settled", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  // One settled launch, not the home page: that one shows whatever takes bids right now.
  await page.goto("/app/coin/CCFV7ZW3Y7B5P46BCBTSQAOUKBTS2QIKTWPOKBU2DWTRNXXWEZG5YGB3");
  await page.getByRole("button", { name: "Launch", exact: true }).click();
  await expect(page.locator('.pond-over[data-lit="true"]')).toBeAttached();
  await expect(page.locator(".pond")).toHaveAttribute("data-mode", "flat");
  await expect(page.locator(".pond-gl")).toHaveCount(0);
  await expect(page.locator(".pond-line b")).toBeVisible();
});

test("while testnet doesn't answer, no page says that something is missing, and it goes on by itself", async ({ page }) => {
  const coin = "CCFV7ZW3Y7B5P46BCBTSQAOUKBTS2QIKTWPOKBU2DWTRNXXWEZG5YGB3";
  const rpc = "https://soroban-testnet.stellar.org/**";
  await page.route(rpc, (r) => r.abort());
  for (const path of ["/", "/app", "/app/trade", `/app/coin/${coin}`, `/share/${coin}`, "/app/launch", "/app/launch/1", "/claim/1"]) {
    await page.goto(path);
    await expect(page.getByText("Testnet isn't answering. Still trying."), path).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/not found|No such|No gift|No coin|No launches|Failed to fetch/i), path).toHaveCount(0);
    expect(await wide(page), path).toBeLessThanOrEqual(0);
  }
  await page.goto(`/app/coin/${coin}`);
  await expect(page.getByText("Testnet isn't answering. Still trying.")).toBeVisible({ timeout: 15_000 });
  await page.unroute(rpc);
  await expect(page.getByRole("button", { name: "Launch", exact: true })).toBeVisible();
  await expect(page.getByText("Testnet isn't answering. Still trying.")).toHaveCount(0);
});

test("every page loads with real data, no sideways scroll and no text under 13 px", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const path of ["/", "/app", "/app/trade", "/app/reels", "/app/post", "/app/send", "/app/kol", "/app/launch", "/app/me", "/claim/1", "/nope"]) {
    await page.goto(path);
    await page.waitForTimeout(1500);
    await page.waitForFunction(() => !document.querySelector(".skeleton"), null, { timeout: 45_000 });
    expect(await wide(page), path).toBeLessThanOrEqual(0);
    const small = await page.evaluate(() => [...document.querySelectorAll("body *")]
      .filter((e) => [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent!.trim()) && parseFloat(getComputedStyle(e).fontSize) < 13 && e.getBoundingClientRect().width > 0)
      .map((e) => e.textContent!.slice(0, 40)));
    expect(small, path).toEqual([]);
  }
  await page.goto("/app");
  await expect(page.getByText(/^Samples?$/).first()).toBeVisible();
  await expect(page.getByText(/juno/i)).toHaveCount(0);
  await expect(page.getByText(/TEST FILE|E2E/)).toHaveCount(0);
  expect(errors).toEqual([]);
});
