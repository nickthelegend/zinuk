/**
 * One call to Claude. When it can't be reached, the error names Claude: a bare
 * "fetch failed" would be read by the page as testnet not answering.
 */
import { anthropicKey } from "./env.js";

const URL_MESSAGES = "https://api.anthropic.com/v1/messages";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function askClaude(body: object, { key = anthropicKey(), url = URL_MESSAGES, ms = 30_000 } = {}): Promise<any> {
  if (!key) throw new Error("Setup required: ANTHROPIC_API_KEY.");
  let r: Response;
  try {
    r = await fetch(url, {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    });
  } catch {
    throw new Error("Claude isn't answering. Try again in a minute.");
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Claude answered ${r.status}: ${j?.error?.message ?? "no detail"}`);
  return j;
}
