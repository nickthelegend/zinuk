/** One person with an empty browser plays a whole launch, on testnet. */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { approveCost, holdToSeal } from "./cost";

/** A sample coin that went through its launch long ago. */
const SETTLED = (JSON.parse(readFileSync(new URL("../../../deployments/samples.json", import.meta.url), "utf8")) as { coins: { coin: string }[] }).coins[0]!.coin;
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

  // The minute starts with the launch, and by then the test money is there.
  await expect(page.locator(".hold")).toBeEnabled({ timeout: 10_000 });
  const [, min, sec] = /^(?:(\d+)m )?(\d+)s$/.exec((await page.locator(".launch-clock b").textContent())!)!;
  expect(Number(min ?? 0) * 60 + Number(sec)).toBeGreaterThanOrEqual(50);

  // A bud follows the arrow keys as well as a finger, and a short press sends nothing.
  const top = page.locator(".stepper input").first();
  const before = Number(await top.inputValue());
  await page.getByRole("slider").first().focus();
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => Number(await top.inputValue())).toBeGreaterThan(before);
  await page.locator(".hold").click();
  await expect(page.locator(".hold")).toContainText("Hold to seal");
  // Above what the sample bidders ever bid, because the rest of this test sells coins it won.
  await page.getByRole("button", { name: "6×" }).click();
  await page.getByRole("slider").first().focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowUp");
  expect(Number(await top.inputValue())).toBeGreaterThanOrEqual(0.0064);

  await holdToSeal(page);
  await approveCost(page);
  await expect(page.getByText("Sealed", { exact: true })).toBeVisible();
  await succeeded(await page.locator(".sealed a").getAttribute("href"));
  expect(await wide(page)).toBeLessThanOrEqual(0);

  // The bud opens by itself once bidding closes, then the house settles.
  await expect(page.getByRole("heading", { name: /^You won/ })).toBeVisible({ timeout: 150_000 });
  // One of our bots bid before anybody could. What it would have made elsewhere, and here.
  const bot = page.locator(".firstbot dd");
  expect(parseFloat((await bot.first().textContent())!)).toBeGreaterThan(0);
  await expect(bot.last()).toHaveText("0");
  await expect(page.getByRole("button", { name: "Calculated" })).toBeVisible();
  const collect = page.getByRole("button", { name: /^Collect/ });
  const back = /([\d.]+) USDC/.exec(await collect.innerText())![1]!;
  await collect.click();
  await expect(page.getByText(/^Collected/)).toContainText(`Collected, ${back} USDC back`);
  await succeeded(await page.locator(".result a").getAttribute("href"));

  await page.getByRole("button", { name: "Trade", exact: true }).click();
  // The large price is the one you pay: times the coins, it is the total.
  await expect(page.locator(".paywell > b")).toContainText("USDC");
  const each = Number(await page.locator(".bigprice").textContent()), total = parseFloat((await page.locator(".paywell > b").textContent())!);
  expect(Math.abs(each * 5 - total) / total).toBeLessThan(0.01);
  await page.locator(".btn-buy").click();
  await approveCost(page);
  await expect(page.locator(".trade .txlink")).toBeVisible();
  const link = page.locator(".trade .txlink");
  let last = await link.getAttribute("href");
  await succeeded(last);

  // The curve buys back what it sold. More than that goes out from the floor, behind the same button.
  await page.getByRole("group", { name: "Side" }).getByRole("button", { name: "Sell" }).click();
  for (const [coins, name] of [[3, /^Sell 3 /], [20, /^Sell 20 /]] as const) {
    await page.locator(".trade").getByRole("slider", { name: "Coins" }).fill(String(coins));
    await page.getByRole("button", { name }).click();
    await approveCost(page);
    await expect.poll(() => link.getAttribute("href").catch(() => last), { timeout: 60_000 }).not.toBe(last);
    last = await link.getAttribute("href");
    await succeeded(last);
  }
  await expect(page.getByRole("button", { name: "Play another launch" })).toBeVisible();

  // The garden: the launch grew into a plant that leads back to the coin.
  await page.goto("/app/me");
  const plant = page.getByRole("list", { name: "Launches you joined" }).getByRole("link");
  await expect(plant).toHaveCount(1, { timeout: 60_000 });
  await expect(page.locator(".me-coin")).toContainText("42 coins");
  await expect(page.getByRole("list", { name: "Badges earned" }).getByRole("listitem").first()).toBeVisible();
  await plant.click();
  await page.waitForURL(`**/app/coin/${coin}`);

  await page.goto(`/share/${coin}`);
  await expect(page.getByRole("button", { name: "Save the picture" })).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save the picture" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^zinuk-.+\.png$/);

  // Removing the key asks first, then this browser has no wallet.
  await page.goto("/app/me");
  await page.getByRole("button", { name: "Show my address" }).click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Remove wallet" }).click();
  await expect(page.getByRole("button", { name: "Make my wallet" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("someone who asked for no motion sees the same launch, drawn and already settled", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  // One settled launch, not the home page: that one shows whatever takes bids right now.
  await page.goto(`/app/coin/${SETTLED}`);
  await page.getByRole("button", { name: "Launch", exact: true }).click();
  await expect(page.locator('.pond-over[data-lit="true"]')).toBeAttached();
  await expect(page.locator(".pond")).toHaveAttribute("data-mode", "flat");
  await expect(page.locator(".pond-gl")).toHaveCount(0);
  await expect(page.locator(".pond-line b")).toBeVisible();
});

test("while testnet doesn't answer, no page says that something is missing, and it goes on by itself", async ({ page }) => {
  const coin = SETTLED;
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

test("coins can be sorted and the hidden ones shown; a clip can be heard, shared, sent and bid on", async ({ page }) => {
  await page.goto("/app/trade");
  const rows = page.locator(".crows .crow");
  await expect(rows.first()).toBeVisible({ timeout: 45_000 });
  for (const t of ["Top", "New"]) {
    await page.getByRole("tab", { name: t }).click();
    await expect(page.getByRole("list", { name: `Coins, ${t.toLowerCase()}. Price and volume in USDC.` })).toBeVisible();
  }
  const before = await rows.count();
  await page.getByRole("group", { name: "Also show" }).getByRole("button", { name: /practice/ }).click();
  await expect.poll(async () => (await rows.count()) + (await page.getByRole("button", { name: /^All \d+/ }).count())).toBeGreaterThan(before);

  await page.goto("/app/reels");
  const clip = page.locator(".reel").first();
  await expect(clip.locator("video")).toBeVisible({ timeout: 45_000 });
  await clip.getByRole("button", { name: "Sound on" }).click();
  await expect(clip.getByRole("button", { name: "Sound off" })).toBeVisible();
  await clip.getByRole("button", { name: "Copy link" }).click();
  await expect(clip.getByText("Copied")).toBeVisible();
  await expect(clip.getByRole("link", { name: "Send money home with this moment" })).toHaveAttribute("href", /\/app\/send\?moment=/);
  await clip.locator(".reel-bar a").click();
  await page.waitForURL(/\/app\/coin\/C[A-Z2-7]{55}$/);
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
  // The button a page is for lies on top, never under the menu bar.
  for (const path of [`/app/coin/${SETTLED}`, "/app/send"]) {
    await page.goto(path);
    const main = page.locator(".trade > .btn-huge, .mframe-in > .btn-huge");
    await expect(main).toBeVisible();
    await expect.poll(() => main.evaluate((b) => {
      const { left, right, top, bottom } = b.getBoundingClientRect(), x = (left + right) / 2;
      return [top + 4, bottom - 4].every((y) => b.contains(document.elementFromPoint(x, y)));
    }), path).toBe(true);
  }
  await page.goto("/app");
  await expect(page.getByText(/^Samples?$/).first()).toBeVisible();
  await expect(page.getByText(/juno/i)).toHaveCount(0);
  await expect(page.getByText(/TEST FILE|E2E/)).toHaveCount(0);
  expect(errors).toEqual([]);
});
