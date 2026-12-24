/** Somebody seals a bid and closes the tab. What happens to the bid, on testnet. */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { approveCost, holdToSeal } from "./cost";

/** Seals a bid in a practice launch, then closes every page of this browser. Its storage stays, like a phone put away. */
async function sealAndLeave(browser: Browser, use: object) {
  const context = await browser.newContext(use);
  let page: Page = await context.newPage();
  await page.goto("/app");
  await page.getByRole("button", { name: "Bid in a practice launch" }).click();
  await page.waitForURL(/\/app\/coin\/C[A-Z2-7]{55}$/);
  const url = page.url();
  await expect(page.locator(".hold")).toBeEnabled();
  await holdToSeal(page);
  await approveCost(page);
  await expect(page.getByText("Sealed", { exact: true })).toBeVisible();
  const left = await page.locator(".launch-clock").innerText();
  await page.close();
  return { context, url, seconds: Number(/\d+/.exec(left)?.[0] ?? 60) };
}
const back = async (context: Awaited<ReturnType<typeof sealAndLeave>>["context"], url: string) => {
  const page = await context.newPage();
  await page.goto(url);
  return page;
};

test("a tab closed after sealing: come back while the bids open, and yours opens by itself", async ({ browser, contextOptions, viewport, colorScheme, hasTouch, baseURL }) => {
  const { context, url, seconds } = await sealAndLeave(browser, { ...contextOptions, viewport, colorScheme, hasTouch, baseURL });
  await new Promise((done) => setTimeout(done, (seconds + 8) * 1000));
  const page = await back(context, url);
  await expect(page.getByRole("heading", { name: /^(You won|Under water)/ })).toBeVisible({ timeout: 100_000 });
  await page.getByRole("button", { name: /^Collect/ }).click();
  await expect(page.getByText(/^Collected/)).toBeVisible();
  await context.close();
});

test("a tab closed until everything is over: the bid never opened, and 99% of the deposit comes back", async ({ browser, contextOptions, viewport, colorScheme, hasTouch, baseURL }) => {
  const { context, url, seconds } = await sealAndLeave(browser, { ...contextOptions, viewport, colorScheme, hasTouch, baseURL });
  await new Promise((done) => setTimeout(done, (seconds + 75) * 1000));
  const page = await back(context, url);
  await expect(page.getByRole("heading", { name: "Never opened" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("1% of what it locked went to the holders.")).toBeVisible();
  const collect = page.getByRole("button", { name: /^Collect/ });
  // 60 coins at 0.004 lock 0.24 or, rounded up so that the deposit tells nobody the price, 0.3 USDC.
  const amount = /([\d.]+) USDC/.exec(await collect.innerText())![1]!;
  expect(Number(amount)).toBeGreaterThan(0.2);
  await collect.click();
  // The same amount as on the button, also after the coin has marked the bid as paid out.
  await expect(page.getByText(/^Collected/)).toContainText(`Collected, ${amount} USDC back`);
  await page.getByRole("button", { name: "Who paid what" }).click();
  await expect(page.locator(".oresult li", { hasText: "You" }).locator(".back b")).toHaveText(amount);
  await context.close();
});
