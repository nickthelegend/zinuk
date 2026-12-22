import { expect, type Page } from "@playwright/test";

/** The wallet shows the network cost before it signs: a sheet from 1 XLM up, one line below that. */
export async function approveCost(page: Page) {
  const sheet = page.getByRole("dialog", { name: "Network cost" });
  await expect(sheet.or(page.getByText(/^Network cost: /))).toBeVisible({ timeout: 45_000 });
  if (!(await sheet.isVisible())) return;
  await expect(sheet.getByText(/^At most [\d,.]+ XLM\.$/)).toBeVisible();
  await sheet.getByRole("button", { name: "Approve" }).click();
}
