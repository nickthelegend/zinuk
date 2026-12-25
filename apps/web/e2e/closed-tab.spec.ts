/** Somebody seals a bid and closes the tab. What happens to the bid, on testnet. */
import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { approveCost, holdToSeal } from "./cost";

const HORIZON = "https://horizon-testnet.stellar.org";
const CLOSE = "You can close this tab. It opens by itself.", ASLEEP = "Our server is asleep. Stay until it opens, or lose 1%.";
/** Counts up with every transaction the account sends. */
const sent = async (address: string) => ((await (await fetch(`${HORIZON}/accounts/${address}`)).json()) as { sequence: string }).sequence;
const MOMENT = "One moment, keep this tab open.";
/** Where a page hands its sealed bid over. The quick question, which text the server holds, has the bidder behind it. */
const HANDOVER = /\/api\/bids\/C[A-Z2-7]{55}$/;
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

test("the server takes 20 seconds to confirm: the page waits, never calls it asleep, and then lets you go", async ({ browser, viewport, colorScheme, hasTouch, baseURL }) => {
  let sentOff = 0;
  // Our server gets the bid 20 seconds late. The page stops waiting for its answer after 12.
  const { context, page, url, me } = await seal(browser, { viewport, colorScheme, hasTouch, baseURL }, (p) => p.route(HANDOVER, async (r) => {
    sentOff++;
    await wait(20);
    const response = await r.fetch();
    await r.fulfill({ response }).catch(() => undefined);
  }));
  const start = Date.now(), read = new Set<string>(), line = page.locator(".sealed-next");
  while (!(await page.getByText(CLOSE).isVisible())) {
    const text = (await line.innerText({ timeout: 2000 }).catch(() => "")).replace(/\s+/g, " ").trim();
    if (text && text !== CLOSE) read.add(text);
    expect(Date.now() - start, `still "${text}"`).toBeLessThan(40_000);
    await wait(0.3);
  }
  expect(Date.now() - start).toBeGreaterThan(17_000);
  expect([...read]).toEqual([MOMENT]);
  expect(sentOff).toBe(1);
  // The text the server names is the one this browser locked.
  const coin = url.split("/").pop()!, kept = await page.evaluate((c) => (JSON.parse(localStorage.getItem("juno.bids.v1") ?? "[]") as { coin: string; kept?: string }[]).find((b) => b.coin === c)?.kept, coin);
  expect(kept).toMatch(/^[0-9a-f]{64}$/);
  expect(((await (await page.request.get(`/api/bids/${coin}/${me}`)).json()) as { kept: string }).kept).toBe(kept);
  await context.close();
});

test("loaded again before the server's answer came: the page asks first, and sends nothing twice", async ({ browser, viewport, colorScheme, hasTouch, baseURL }) => {
  let sentOff = 0, there = false;
  // The server has the bid, and its answer never reaches the page.
  const { context, page } = await seal(browser, { viewport, colorScheme, hasTouch, baseURL }, (p) => p.route(HANDOVER, async (r) => {
    sentOff++;
    there = (await r.fetch()).ok();
  }));
  await expect.poll(() => there, { timeout: 11_000 }).toBe(true);
  await expect(page.getByText(MOMENT)).toBeVisible();
  await page.reload();
  await expect(page.getByText(CLOSE)).toBeVisible({ timeout: 20_000 });
  expect(sentOff).toBe(1);
  await context.close();
});

test("the server is silent to the end: the page warns, and the tab opens the bid by itself", async ({ browser, viewport, colorScheme, hasTouch, baseURL }) => {
  const { context, page, me } = await seal(browser, { viewport, colorScheme, hasTouch, baseURL }, async (p) => {
    await p.route("**/api/bids**", () => undefined);
    await p.route("**/api/bids/**", () => undefined);
  });
  const before = await sent(me);
  await expect(page.getByText(ASLEEP)).toBeVisible({ timeout: 45_000 });
  const over = page.getByRole("heading", { name: /^(You won|Under water)/ }), complaints: string[] = [];
  while (!(await over.isVisible())) {
    expect(await page.getByText(CLOSE).isVisible()).toBe(false);
    for (const t of await page.locator(".error-box").allTextContents()) complaints.push(t);
    await wait(0.5);
  }
  expect(complaints).toEqual([]);
  // The server never had the bid: the one transaction since is the bidder's own.
  await expect.poll(async () => BigInt(await sent(me)) - BigInt(before), { timeout: 15_000 }).toBe(1n);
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
