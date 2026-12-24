/** Somebody seals a bid and closes the tab. What happens to the bid, on testnet. */
import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { approveCost, holdToSeal } from "./cost";

const HORIZON = "https://horizon-testnet.stellar.org";
const CLOSE = "You can close this tab. It opens by itself.", ASLEEP = "Our server is asleep. Stay until it opens, or lose 1%.";
/** Counts up with every transaction the account sends. */
const sent = async (address: string) => ((await (await fetch(`${HORIZON}/accounts/${address}`)).json()) as { sequence: string }).sequence;
const wait = (secs: number) => new Promise((done) => setTimeout(done, secs * 1000));
const secondsLeft = async (page: Page) => {
  const [, min, sec] = /^(?:(\d+)m )?(\d+)s$/.exec((await page.locator(".launch-clock b").textContent())!)!;
  return Number(min ?? 0) * 60 + Number(sec);
};

/** Seals a bid in a practice launch, in a browser that has never been here. */
async function seal(browser: Browser, use: BrowserContextOptions, before?: (page: Page) => Promise<void>) {
  const context = await browser.newContext(use), page = await context.newPage();
  await before?.(page);
  await page.goto("/app");
  await page.getByRole("button", { name: "Bid in a practice launch" }).click();
  await page.waitForURL(/\/app\/coin\/C[A-Z2-7]{55}$/);
  await expect(page.locator(".hold")).toBeEnabled();
  const handed = page.waitForRequest((r) => r.method() === "POST" && /\/api\/bids\/C[A-Z2-7]{55}$/.test(r.url()));
  await holdToSeal(page);
  await approveCost(page);
  await expect(page.getByText("Sealed", { exact: true })).toBeVisible();
  const request = await handed;
  // Nothing of the bid leaves the browser readable: one locked text goes out, and that is all.
  expect(Object.keys(request.postDataJSON() as object)).toEqual(["text"]);
  expect((request.postDataJSON() as { text: string }).text).toMatch(/^-----BEGIN AGE ENCRYPTED FILE-----/);
  return { context, page, url: page.url(), me: request.headers()["x-juno-wallet"]! };
}

test("close the tab after sealing, and the bid opens by itself", async ({ browser, viewport, colorScheme, hasTouch, baseURL }) => {
  const { context, page, url, me } = await seal(browser, { viewport, colorScheme, hasTouch, baseURL });
  await expect(page.getByText(CLOSE)).toBeVisible({ timeout: 15_000 });
  const left = await secondsLeft(page), before = await sent(me);
  await page.close();
  // Bidding ends, the bell rings, the server opens the bid, the launch settles. No page of this browser is open.
  await wait(left + 35);
  const later = await context.newPage();
  await later.goto(url);
  await expect(later.getByRole("heading", { name: /^(You won|Under water)/ })).toBeVisible({ timeout: 40_000 });
  // The bidder's own account has sent nothing since. Somebody else opened the bid.
  expect(await sent(me)).toBe(before);
  await later.getByRole("button", { name: /^Collect/ }).click();
  await expect(later.getByText(/^Collected/)).toBeVisible();
  await context.close();
});

test("the server falls asleep and wakes up, then both open the bid at the same moment, and nobody notices", async ({ browser, viewport, colorScheme, hasTouch, baseURL }) => {
  const { context, page } = await seal(browser, { viewport, colorScheme, hasTouch, baseURL });
  await expect(page.getByText(CLOSE)).toBeVisible({ timeout: 15_000 });
  await page.route("**/api/bids/**", (r) => r.abort());
  await expect(page.getByText(ASLEEP)).toBeVisible({ timeout: 20_000 });
  await page.unroute("**/api/bids/**");
  await expect(page.getByText(CLOSE)).toBeVisible({ timeout: 15_000 });
  // The tab's question whether the server is at it gets no answer, so neither knows of the other.
  await page.route("**/api/bids/*/*/open", () => undefined);
  const complaints: string[] = [];
  const over = page.getByRole("heading", { name: /^(You won|Under water)/ });
  while (!(await over.isVisible())) {
    for (const t of await page.locator(".error-box").allTextContents()) complaints.push(t);
    await wait(0.5);
  }
  expect(complaints).toEqual([]);
  await context.close();
});

test("the server never answers and the tab closes anyway: the page said so, and 99% of the deposit comes back", async ({ browser, viewport, colorScheme, hasTouch, baseURL }) => {
  const { context, page, url } = await seal(browser, { viewport, colorScheme, hasTouch, baseURL }, async (p) => {
    await p.route("**/api/bids**", (r) => r.abort());
    await p.route("**/api/bids/**", (r) => r.abort());
  });
  await expect(page.getByText(ASLEEP)).toBeVisible({ timeout: 20_000 });
  const left = await secondsLeft(page);
  await page.close();
  await wait(left + 68);
  const later = await context.newPage();
  await later.goto(url);
  await expect(later.getByRole("heading", { name: "Never opened" })).toBeVisible({ timeout: 60_000 });
  await expect(later.getByText("1% of what it locked went to the holders.")).toBeVisible();
  const collect = later.getByRole("button", { name: /^Collect/ });
  // 60 coins at 0.004 lock 0.24 or, rounded up so that the deposit tells nobody the price, 0.3 USDC.
  const amount = /([\d.]+) USDC/.exec(await collect.innerText())![1]!;
  expect(Number(amount)).toBeGreaterThan(0.2);
  await collect.click();
  // The same amount as on the button, also after the coin has marked the bid as paid out.
  await expect(later.getByText(/^Collected/)).toContainText(`Collected, ${amount} USDC back`);
  await later.getByRole("button", { name: "Who paid what" }).click();
  await expect(later.locator(".oresult li", { hasText: "You" }).locator(".back b")).toHaveText(amount);
  await context.close();
});
