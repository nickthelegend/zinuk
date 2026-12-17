# Testing

Real counts from the runs on 2026-12-17. Nothing here uses a mocked chain, a stub RPC or a fake anchor: contract tests run in the Soroban test environment, and everything else talks to Stellar testnet, the public Bluesky network, SDF's test anchor and the Anthropic API.

## Summary

| Suite | Command | Tests | Result |
|---|---|---|---|
| Soroban contracts | `pnpm test:contracts` | **44** | 44 passed |
| SDK unit | `pnpm --filter @juno/sdk test` | **13** | 13 passed |
| MCP (real MCP client, live testnet reads) | `pnpm --filter @juno/mcp test` | **6** | 6 passed |
| API (signed social writes, event index, media; live testnet) | `pnpm --filter @juno/api test` | **14** | 14 passed |
| Phone app end to end (Playwright, Chrome, live testnet) | `pnpm --filter @juno/app e2e` | **8** (4 tests × 390 and 1440) | 8 passed (see below) |
| **Total automated** | | **85** | **85 passed** |
| Live testnet end-to-end runs | `pnpm test:testnet` (per flow) | 5 flows | all finished, txs in `deployments/e2e/` |
| Phone app flows on testnet | Playwright, see below | 3 flows × 2 widths | all finished, 52 txs, every one `successful` on Horizon |
| Web app driven by hand on testnet | browser, see below | 2 flows | done, txs below |

### Contract tests by crate

| Crate | Tests | What they cover |
|---|---|---|
| `juno-coin` | 20 | one clearing price and refunds, undersubscribed auction, snipe attacks (late commit, early reveal, early curve buy) refused, late reveal refused and unrevealed bids pay 1%, copied commitments can't be revealed by someone else, reveal must fit escrow and hash, double claim / claim before settle refused, curve buy/sell and floor, a round trip never profits, pro-rata floor redeem, earnings only to the creator, SEP-41 transfer/approve and holder perks, bad config refused, floor arbitrage after a rich auction unprofitable, and 3 curve tests (same numbers as the NEAR edition, sells never pay more than buys cost, whole-curve cost) |
| `juno-factory` | 2 | launch deploys a working coin; slugs unique and windows bounded |
| `juno-gifts` | 6 | send and claim with the link key, a copied claim can't be redirected, double claim refused, expiry refunds the sender and blocks late claims, claim keys single-use, tips move money and count per moment |
| `juno-kol` | 8 | the real `@bsky.app` proof (PLC log, signed commit, MST path) passes every check in 12,159,259 instructions (3% of a transaction), tampering is caught, k256 and p256 identities bind and claim, a proof can't be redirected to another address, p256 needs the matching key, unclaimed tips refund after 30 days |
| `juno-raise` | 5 | lottery on a real drand round against the **real Lathra beacon wasm**, then milestones, then launch; missed minimum refunds everyone plus the bonus; holder veto stops releases and refunds the rest; windows and allowlist enforced; bad raises refused |
| `juno-account` | 3 | a passkey (secp256r1 WebAuthn) signature authorizes; wrong payload, unknown key or no user presence fails; keys can be added but never all removed |

## Live testnet runs

Each run uses fresh friendbot accounts that buy test USDC with XLM on the testnet DEX (a real path payment), then drives the flow. Full transaction lists:

| Flow | File | Transactions | Ends with |
|---|---|---|---|
| Moment coin | `deployments/e2e/2026-12-17T14-30-32-023Z-coins.json` | 15 | clearing price 0.002 USDC, 205 coins out, curve trades, floor redeem |
| Money home + passkey | `deployments/e2e/2026-12-17T14-35-01-833Z-gifts.json` | 9 | gift #4 claimed by passkey account `CAQ66GTL…7GQJ`, which then spends with a WebAuthn signature |
| Bluesky tips | `deployments/e2e/2026-12-17T14-29-25-111Z-kol.json` | 6 | test DID bound on chain and paid; real `@bsky.app` proof passes every check and stops at `NoClaimText` |
| Launchpad | `deployments/e2e/2026-12-17T14-34-15-770Z-raise.json` | 25 | raise #1 Launched, SAFT unfrozen and listed on the DEX |
| MCP agent pays a creator | `deployments/e2e/2026-12-17T15-36-37-332Z-mcp.json` | 2 | the stdio `juno-mcp` binary tipped `@bsky.app` 1 USDC; waiting tips went 1 → 2 |
| SEP-45 + SEP-24 cash-out spike | `deployments/testnet-runs.jsonl` (lines 84–86) | 3 | passkey-authenticated SEP-45 token, interactive SEP-24 withdrawal started (KYC page is the user's) |

Key transactions (all in the README tables too):

- Coin settled at one price: [80487d5a…fcc6](https://stellar.expert/explorer/testnet/tx/80487d5a81f1cb3d819881e8908862ff886f992639f8c21ae493233a1e47fcc6)
- Gift claimed into a passkey account: [644fb26e…d9aa](https://stellar.expert/explorer/testnet/tx/644fb26edf1ca797f399a12d28cfc95230bc27359059c245ad90ee8895d4d9aa)
- ATProto proof bound on chain: [e982623b…3552](https://stellar.expert/explorer/testnet/tx/e982623b948486e0db551ab5af7cb183e7780d62a2e7445ad087dde5c8c93552)
- drand round verified, lottery drawn: [b8476213…8e27](https://stellar.expert/explorer/testnet/tx/b847621345f43dcd8a38bd3b8f821e87b2f1a43020f9cea116427da8f32e8e27)
- MCP agent tip: [134759df…eb1a](https://stellar.expert/explorer/testnet/tx/134759df3b7c6eca658aa96e3804802fa9c580e80dad095b913353c35085eb1a)

## Phone app end to end (Playwright, 2026-12-17)

`apps/app/e2e/`, run with Chrome (`channel: "chrome"`) against the app's web export at `/mobile` (served by `apps/web`, which proxies `/api` and `/media` to `apps/api`). Projects: **phone** 390 × 844 and **desktop** 1440 × 900. No route is mocked. Each flow makes its own wallet with friendbot, approves every transaction on the app's own approval sheet, waits for the app to confirm a hash it has not seen before (an error the app shows fails the test with its text), and re-checks every hash `successful` on Horizon before writing its file.

| Test | 390 × 844 | 1440 × 900 | Transactions per run |
|---|---|---|---|
| Post a photo (generated TEST FILE), sealed bid → reveal → settle, buy, sell, redeem, comment, watch, Ask Juno AI (live Haiku answer) | passed, `2026-12-17T19-41-02-062Z-app-post.json` | passed, `2026-12-17T19-34-38-837Z-app-post.json` | 7 |
| Swap XLM→USDC, post a clip (generated TEST FILE), tip `@bsky.app`, send money home with the clip, claim it on the web claim page with a virtual passkey | passed, `2026-12-17T19-23-37-802Z-app-money.json` | passed, `2026-12-17T19-34-13-379Z-app-money.json` | 6 |
| Start a raise (SAFT + launchpad), private bid, open it, 5 tickets, drand round on chain, draw, claim, two milestones claimed and released after the veto, launch | passed, `2026-12-17T19-53-49-286Z-app-raise.json` (raise #6) | passed, `2026-12-17T20-03-59-345Z-app-raise.json` | 13 |
| Every screen and sheet (landing, feed, markets, reels, post, post thread, coin, trader, profile, redemptions, launchpad, creators, send; sign-in, approve, create, trade, comments, Ask sheets) renders live data, no sideways scroll, no page errors | passed | passed | 0 (sign-in only; the approve sheet is opened and rejected) |

An earlier photo-post run at 1280 × 720 is also kept (`2026-12-17T19-18-46-687Z-app-post.json`). Every recorded hash was also checked against the function it invoked (`launch`, `commit`, `reveal`, `settle`, `buy`, `sell`, `redeem`, `tip`, `send`, `claim`, …) to make sure each label names the right transaction.

Honest notes:

- The two raise flows failed when run **at the same time** (one at the SAFT step with "Cannot read properties of undefined (reading 'type')", one at the drand step with "That step isn't open right now."). Run one at a time, both passed. Not yet diagnosed; run the raise test alone (`pnpm --filter @juno/app e2e -g "start a raise" --workers=1`).
- The money flow's claim uses Chrome's virtual WebAuthn authenticator (CDP), not a person's phone.
- The photo and clip are files generated locally for the test and labelled TEST FILE on the image itself.

Screens from these runs: `shots/stellar-ui-redo/juno-stellar/app/` in the workspace (not in this repo), 68 PNGs at 390 and 1440.

## Driven by hand in the web app

| Flow | Result |
|---|---|
| Make a wallet → tip `@bsky.app` 2 USDC | [d3a0f69b…8df5](https://stellar.expert/explorer/testnet/tx/d3a0f69b68d4890c904d74b3856029a2299820c5aa1dd1c0532e05ed0e818df5) |
| Start raise #2 → seal a private bid → reveal → buy a ticket → bring the drand round on chain → draw → minimum missed → claim refund | refund [6b9e0ff4…f2b9](https://stellar.expert/explorer/testnet/tx/6b9e0ff447b89918ca1fc7a09c0a16fdf3dfdcb1a2b2b2e1a6f4eae5b544f2b9); every step's tx is in the README |

## Claude Haiku captions (live)

`POST /api/moments/write` with one JPEG frame (one of Juno's own illustrations, labelled as a test frame in the note) returned, from `claude-haiku-5-5`:

```json
{"title":"Video Sent Home Illustration","caption":"A test frame for a short clip, drawn in Juno's own illustration style.","tags":["test","illustration","video","juno"],"ticker":"JUNO"}
```

Without a key the endpoint answers 503 "Setup required" and the post screen lets you write the words yourself.

## UI checks (2026-12-17)

13 routes shot at 1440 px and 390 px from the production build with the API running: horizontal overflow 0 on every one, no page errors. Shots: `shots/stellar-ui-redo/juno-stellar/after/` in the workspace (not in this repo); a few are in `docs/screens/`.

## Not covered

- A clip recorded on a real camera (BLOCKED: Nick records one). The upload path runs with a generated test clip.
- Native iOS/Android builds of the phone app (configured, not built or run here).
- A real creator's Bluesky claim (needs them to post the claim line).
- Completing SEP-24 KYC.
