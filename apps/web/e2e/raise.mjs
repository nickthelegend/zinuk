/**
 * Two startups raised on Stellar testnet through the page, one click at a time.
 *
 * - `launch`: start a raise, seal a private bid, open it, buy 5 public tickets,
 *   draw the lottery, claim the tokens, claim and release both milestones, launch.
 * - `veto`: the same until the first milestone, which its holder stops; then the
 *   holder takes the locked share back.
 *
 * A raise lasts about 17 minutes and most of that is waiting, so nothing stays
 * open in between. One call does whatever can be done now and closes the browser:
 *
 *   ZINUK_WEB_URL=http://localhost:5190 node e2e/raise.mjs [folder]          one visit
 *   ZINUK_WEB_URL=http://localhost:5190 node e2e/raise.mjs [folder] --for 170   stay that many seconds; with --until enter, only until that step is done
 *   ZINUK_WEB_URL=http://localhost:5190 node e2e/raise.mjs [folder] --wait      until both are through
 *
 * Every transaction is looked up on Horizon. The result is written to
 * deployments/e2e/<time>-web-raise-<which>.json. The folder holds the browser's
 * storage, a testnet wallet's key included: it is ignored by git.
 */
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const after = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const dir = resolve(args.find((a, i) => !a.startsWith("--") && !["--for", "--only", "--until"].includes(args[i - 1])) ?? "e2e/.raise");
const until = Date.now() + Number(after("--for") ?? 0) * 1000;
const base = process.env.ZINUK_WEB_URL ?? "http://localhost:5190";
mkdirSync(dir, { recursive: true });

async function visit(which) {
  const file = join(dir, `${which}.json`), storage = join(dir, `${which}.storage.json`);
  const run = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { which, started: new Date().toISOString(), txs: [], over: false };
  if (run.over) return run;
  const browser = await chromium.launch({ channel: "chrome", args: ["--mute-audio"] });
  const phone = which === "veto";
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, colorScheme: phone ? "light" : "dark", ...(existsSync(storage) ? { storageState: storage } : {}) });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name) => page.getByRole("button", { name }).first();
  const keep = async () => {
    await context.storageState({ path: storage });
    writeFileSync(file, JSON.stringify(run, null, 2) + "\n");
  };
  /** Presses a button, approves the network cost when the page asks, and waits for the page's own link to the transaction. */
  const link = page.locator(".raise-act .txlink").first(), cost = page.getByRole("dialog", { name: "Network cost" });
  const unseen = async () => {
    const hash = (await link.isVisible()) ? (await link.getAttribute("href"))?.match(/[0-9a-f]{64}/)?.[0] : undefined;
    return hash && !run.txs.some((t) => t.tx === hash) ? hash : undefined;
  };
  const act = async (label, name) => {
    if (name) await button(name).click();
    const alert = page.getByRole("alert").first();
    for (const end = Date.now() + 150_000; Date.now() < end; await page.waitForTimeout(400)) {
      if (await cost.isVisible()) await cost.getByRole("button", { name: "Approve" }).click().catch(() => undefined);
      if (await alert.isVisible()) throw new Error(`${label}: the page says "${await alert.innerText()}"`);
      const hash = await unseen();
      if (!hash) continue;
      const seen = await (await fetch(`https://horizon-testnet.stellar.org/transactions/${hash}`)).json();
      if (seen.successful !== true) throw new Error(`${label}: ${hash} is not successful on Horizon`);
      run.txs.push({ label, tx: hash, successful: true, at: new Date().toISOString() });
      console.log(which, label, hash);
      await page.screenshot({ path: join(dir, `${which}-${String(run.txs.length).padStart(2, "0")}.png`) });
      await keep();
      return;
    }
    throw new Error(`${label}: nothing landed in 150 seconds`);
  };

  try {
    if (!run.raise) {
      await page.goto(`${base}/app/launch`);
      await button("Make a wallet to raise").click();
      await button("Start a raise").click({ timeout: 120_000 });
      const code = `Z${Date.now().toString(36).toUpperCase().slice(-6)}`;
      await page.getByLabel("Project name").fill(`E2E test raise ${which}, not real`);
      await page.getByLabel("Token code").fill(code);
      await button("Open the raise").click();
      const cost = page.getByRole("dialog", { name: "Network cost" });
      for (const end = Date.now() + 170_000; !/\/app\/launch\/\d+/.test(page.url()); await page.waitForTimeout(400)) {
        if (Date.now() > end) throw new Error("the raise did not open in 170 seconds");
        if (await cost.isVisible()) await cost.getByRole("button", { name: "Approve" }).click().catch(() => undefined);
        const alert = page.getByRole("alert").first();
        if (await alert.isVisible()) throw new Error(`start: the page says "${await alert.innerText()}"`);
      }
      run.raise = Number(page.url().split("/").pop());
      run.code = code;
      run.opened = new Date().toISOString();
      console.log(which, "raise", run.raise);
      await keep();
    } else await page.goto(`${base}/app/launch/${run.raise}`);
    await page.locator(".raise-act").waitFor({ timeout: 60_000 });
    await page.waitForTimeout(6000);

    const steps = [
      ["seal a private bid", /^Seal a private bid/, async () => page.getByLabel("Your bid, USDC").fill("10")],
      ["open the private bid", /^Open my private bid/],
      ["claim the refund", /^Claim my refund/],
      ["enter the public round with 5 tickets", /^Enter with/, async () => page.getByRole("slider", { name: "Tickets" }).press("End")],
      ["bring the drand round on chain", /^Bring in the drand round/],
      ["draw the lottery", /^Draw the lottery/],
      ["claim the tokens", /^Claim my tokens/],
      ["veto the milestone", /^Veto with/, null, "veto"],
      ["take the locked share back", /^Take my share back/],
      ["release the milestone", /^Release$/, null, "launch"],
      ["claim the milestone", /^Claim$/, async () => page.getByLabel("Link to your proof").fill(`https://example.com/zinuk-e2e/${run.raise}/${run.txs.length}`)],
      ["launch: unfreeze every holder", /^Launch: unfreeze/],
    ];
    for (let again = true; again; ) {
      again = false;
      // An open page opens its own private bid once the private round has closed.
      if ((await unseen()) || (await page.getByText("Opening…").isVisible())) {
        await act("the page opens the private bid");
        again = true;
        continue;
      }
      for (const [label, name, before, only] of steps) {
        if (only && only !== which) continue;
        const b = button(name);
        if (!(await b.isVisible()) || !(await b.isEnabled().catch(() => false))) {
          // Without a proof the claim button is off; the field beside it says it can be filled.
          if (!before || !(await b.isVisible())) continue;
        }
        if (before) await before();
        await act(label, name);
        await page.waitForTimeout(7000);
        again = true;
        break;
      }
      const last = run.txs.at(-1)?.label ?? "";
      if (!again && Date.now() < until && !/^(launch:|take the locked|claim the refund)/.test(last) && !(after("--until") && last.startsWith(after("--until")))) {
        await page.waitForTimeout(3000);
        again = true;
      }
    }
    const last = run.txs.at(-1)?.label ?? "";
    run.over = /^(launch:|take the locked|claim the refund)/.test(last);
    run.stands = (await page.locator(".raise-act").innerText()).replace(/\s+/g, " ").trim().slice(0, 140);
    run.errors = [...(run.errors ?? []), ...errors];
    const [wide, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    if (wide > inner) throw new Error(`the page is ${wide - inner} px too wide`);
    await page.screenshot({ path: join(dir, `${which}-now.png`), fullPage: true });
    await keep();
    if (run.over) {
      // Named by how it ended: a raise whose tickets came too late misses its minimum and is refunded.
      const end = last.startsWith("launch:") ? "launch" : last.startsWith("take") ? "veto" : "refund";
      const out = resolve("../../deployments/e2e");
      mkdirSync(out, { recursive: true });
      writeFileSync(join(out, `${run.started.replace(/[:.]/g, "-")}-web-raise-${end}.json`), JSON.stringify({ started: run.started, finished: new Date().toISOString(), which: `web-raise-${end}`, via: "apps/web in Chrome (Playwright)", viewport: phone ? "390x844 light" : "1440x900 dark", raise: run.raise, token: run.code, txs: run.txs, pageErrors: run.errors }, null, 2) + "\n");
    }
    console.log(which, run.over ? "is through" : `waits: ${run.stands}`);
  } catch (e) {
    await page.screenshot({ path: join(dir, `${which}-failed.png`), fullPage: true }).catch(() => undefined);
    await keep().catch(() => undefined);
    console.log(which, "FAILED", e.message.split("\n")[0]);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
  return run;
}

const which = after("--only")?.split(",") ?? ["launch", "veto"];
for (;;) {
  const runs = await Promise.all(which.map(visit));
  if (!args.includes("--wait") || runs.every((r) => r.over) || process.exitCode) break;
  await new Promise((r) => setTimeout(r, 30_000));
}
