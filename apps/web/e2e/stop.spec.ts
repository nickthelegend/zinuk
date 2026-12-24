/** A stranger puts 2 test USDC into a sample startup, stops its founder and takes the money back, on testnet. The time it takes is printed. */
import { expect, test } from "@playwright/test";
import { investors } from "@zinuk/sdk";
import { approveCost } from "./cost";

test("2 USDC in, the founder claims a step that isn't done, one press stops it, 2 USDC back", async ({ page }, info) => {
  const picture = async (n: string) => { if (process.env.ZINUK_SHOTS) await page.screenshot({ path: `${process.env.ZINUK_SHOTS}/stop-${info.project.name}-${n}.png` }); };
  const start = Date.now(), times: string[] = [];
  const said = (what: string) => times.push(`${what} ${Math.round((Date.now() - start) / 1000)} s`);
  const account = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/api/stop"));
  const panel = page.locator(".raise-act");

  await page.goto("/app/launch");
  await expect(page.locator(".raise-card").first()).toBeVisible();
  await picture("1-start");
  await page.getByRole("button", { name: "Put in 2 test dollars" }).click();
  const me = ((await account).postDataJSON() as { wallet: string }).wallet;
  said("wallet");
  await page.waitForURL(/\/app\/launch\/\d+$/);
  await expect(panel.getByText("2 USDC in")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  said("in");
  await picture("2-in");
  await expect(panel.getByText("Locked until a step is done")).toBeVisible();
  said("counted");
  await expect(page.getByText("Bunny put in 0.20")).toBeVisible({ timeout: 80_000 });
  said("others");
  await picture("3-waiting");
  await expect(panel.getByRole("heading", { name: "“Almost done. Trust me.”" })).toBeVisible({ timeout: 60_000 });
  said("founder asks");
  await picture("4-asks");
  // The way out is on the screen without scrolling.
  await expect(panel.getByRole("button", { name: "Stop it" })).toBeInViewport();
  await panel.getByRole("button", { name: "Stop it" }).click();
  await approveCost(page);
  await expect(panel.getByRole("heading", { name: "You stopped it" })).toBeVisible();
  said("stopped");
  await picture("5-stopped");
  await panel.getByRole("button", { name: "Take my 2 USDC back" }).click();
  await approveCost(page);
  await expect(panel.getByRole("heading", { name: "Your 2 USDC are back" })).toBeVisible();
  said("back");
  await picture("6-back");
  console.log(`${info.project.name}: ${times.join(", ")}`);
  expect(Date.now() - start).toBeLessThan(200_000);

  // And they really are, on the chain: into the raise and out of it again, the same amount.
  const paid = (await (await fetch(`https://horizon-testnet.stellar.org/accounts/${me}/effects?order=desc&limit=60`)).json()) as { _embedded: { records: { type: string; amount?: string; asset_code?: string }[] } };
  const usdc = (type: string) => paid._embedded.records.filter((x) => x.type === type && x.asset_code === "USDC" && x.amount === "2.0000000").length;
  expect(usdc("account_debited")).toBe(1);
  expect(usdc("account_credited")).toBe(1);
});

test("too late for the private round: the same button is there at once and opens a fresh startup", async ({ page }, info) => {
  const picture = async (n: string) => { if (process.env.ZINUK_SHOTS) await page.screenshot({ path: `${process.env.ZINUK_SHOTS}/late-${info.project.name}-${n}.png` }); };
  const again = page.getByRole("button", { name: "Put in 2 test dollars" }), panel = page.locator(".raise-act");
  // Somebody comes to the startup's page before their money is in: nothing is sent to testnet until then.
  let held = false;
  await page.route("https://soroban-testnet.stellar.org/**", (route) => (held && route.request().postData()?.includes('"sendTransaction"') ? route.abort() : route.fallback()));
  page.once("request", function first(r) { if (r.method() === "POST" && r.url().endsWith("/api/stop")) held = true; else page.once("request", first); });
  await page.goto("/app/launch");
  const opened = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/api/stop"));
  await again.click();
  const answer = await opened, late = ((await answer.json()) as { id: number }).id, me = (answer.request().postDataJSON() as { wallet: string }).wallet;
  await page.goto(`/app/launch/${late}`);
  await expect(panel.getByRole("button", { name: "Put in 2 USDC" })).toBeVisible({ timeout: 20_000 });
  await picture("1-not-in-yet");

  // They wait too long. No countdown to a sale that lasts seconds: a fresh one, with one press.
  await expect(panel.getByRole("heading", { name: "Too late for this one" })).toBeVisible({ timeout: 45_000 });
  await expect(panel.getByRole("button")).toHaveCount(1);
  await expect(again).toBeInViewport({ ratio: 1 });
  await picture("2-too-late");
  held = false;
  await again.click();
  await page.waitForURL((u) => /\/app\/launch\/\d+$/.test(u.pathname) && !u.pathname.endsWith(`/${late}`), { timeout: 60_000 });
  await expect(panel.getByText("2 USDC in")).toBeVisible();
  await expect(panel.getByText("Our founder asks for money in")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await picture("3-in-the-next");
  // The one left behind has nobody in it, and the new one has them.
  expect(await investors(late)).toEqual([]);
  expect(await investors(Number(page.url().split("/").pop()))).toEqual([me]);
});
