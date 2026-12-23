import { expect, test, type Page } from "@playwright/test";
import { approveCost } from "./cost";

/** The first of the sample clips on offer; which four show depends on what was posted last. */
const sample = (page: Page) => page.locator(".rec-samples button").first();

/**
 * Posting without a camera: a fresh wallet takes a sample clip, launches its
 * coin, and the sample bidders come by themselves. Everything lands on Stellar testnet.
 * The first answer to the wallet's own purchase is a 504, as the public Horizon
 * sometimes gives, so this also covers a wallet still being set up.
 */
test("post a sample clip from a new wallet while Horizon times out, and the sample bidders come by themselves", async ({ page }) => {
  let spoiled = 0;
  await page.route("https://horizon-testnet.stellar.org/transactions", async (route) => {
    if (route.request().method() !== "POST" || spoiled++) return route.fallback();
    return route.fulfill({ status: 504, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ title: "Timeout", status: 504 }) });
  });

  await page.goto("/app/post");
  await page.getByRole("button", { name: "Make one" }).click();
  await sample(page).click();

  // Without a Claude key the page says so, and doesn't credit Claude for the words.
  const setup = page.getByText("Setup required: ANTHROPIC_API_KEY");
  const drafted = page.getByText("drafted by Claude Haiku");
  await expect(setup.or(drafted)).toBeVisible({ timeout: 60_000 });
  if (await setup.isVisible()) {
    await expect(drafted).toHaveCount(0);
    await expect(page.getByText("from the sample clip", { exact: true })).toBeVisible();
  }

  // An E2E ticker, so every copy of Zinuk files this coin under test coins.
  await page.getByLabel("Ticker").fill(`E2E${Date.now().toString(36).slice(-6)}`);
  await page.getByRole("button", { name: "Post and open bids" }).click();
  await approveCost(page);
  await expect(page.getByText("It takes bids now")).toBeVisible({ timeout: 90_000 });
  expect(spoiled).toBeGreaterThan(1);
  await page.getByRole("button", { name: "Open the launch" }).click();
  // A one-minute launch gets them without asking; a longer one has a button for it.
  await expect(page.locator('.pond-tag[data-state="sealed"]')).toHaveCount(4, { timeout: 60_000 });
  // The purchase went through on the second try, so there is money to bid with.
  await expect(page.locator(".hold")).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("when a launch fails, the reason is on screen next to the button", async ({ page }) => {
  await page.goto("/app/post");
  await page.getByRole("button", { name: "Make one" }).click();
  await sample(page).click();
  const go = page.getByRole("button", { name: "Post and open bids" });
  await expect(go).toBeEnabled({ timeout: 60_000 });
  await page.getByLabel("Title").fill("");
  await go.click();
  const why = page.getByRole("alert").filter({ hasText: "A moment needs a title and a caption." });
  await expect(why).toHaveCount(1);
  await expect(why).toBeInViewport({ ratio: 1 });
});
