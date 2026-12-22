/** One person with an empty browser runs a whole sealed-bid opening, on testnet. */
import { expect, test, type Page } from "@playwright/test";
import { approveCost } from "./cost";

const HORIZON = "https://horizon-testnet.stellar.org";
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test("start an opening, bid, watch it settle at one price, collect the refund, share it", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await page.goto("/app");
  await page.getByRole("button", { name: "Start an opening" }).first().click();
  await page.waitForURL(/\/app\/coin\/C[A-Z2-7]{55}$/);
  const coin = page.url().split("/").pop()!;
  await expect(page.getByText("practice opening")).toBeVisible();

  const seal = page.getByRole("button", { name: "Seal my bid" });
  await expect(seal).toBeEnabled();
  await seal.click();
  await approveCost(page);
  await expect(page.getByText("Keep this page open")).toBeVisible();
  expect(await wide(page)).toBeLessThanOrEqual(0);

  // Your envelope opens by itself once bidding closes, then the house settles.
  await expect(page.getByRole("heading", { name: /^Opened at one price/ })).toBeVisible({ timeout: 150_000 });
  await expect(page.getByRole("heading", { name: /^(You won|Outbid)/ })).toBeVisible();
  await page.getByRole("button", { name: /^Collect/ }).click();
  await expect(page.getByText("Refund collected")).toBeVisible();

  // The refund is a successful transaction on Horizon.
  const href = await page.getByRole("link", { name: /stellar\.expert/ }).first().getAttribute("href");
  const tx = await (await fetch(`${HORIZON}/transactions/${href!.split("/").pop()}`)).json() as { successful: boolean };
  expect(tx.successful).toBe(true);

  await page.goto(`/share/${coin}`);
  await expect(page.getByRole("button", { name: "Save the picture" })).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save the picture" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^juno-.+\.png$/);
  expect(errors).toEqual([]);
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
  await expect(page.getByText("Juno sample").first()).toBeVisible();
  await expect(page.getByText(/TEST FILE|E2E/)).toHaveCount(0);
  expect(errors).toEqual([]);
});
