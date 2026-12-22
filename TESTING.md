# Testing

Counts from the runs on 2026-12-22. What is real, blocked or missing is in the README under [What's real and what's not](README.md#whats-real-and-whats-not). CI runs every suite except the two in Chrome on each push. Nothing here uses a mocked chain, a stub RPC or a fake anchor: contract tests run in the Soroban test environment, and everything else talks to Stellar testnet, the public Bluesky network, SDF's test anchor and the Anthropic API.

## Summary

| Suite | Command | Tests | Result |
|---|---|---|---|
| Soroban contracts | `pnpm test:contracts` | **48** | 48 passed |
| SDK unit | `pnpm --filter @juno/sdk test` | **42** | 42 passed |
| People bidding at the same moment, one account doing two things at once, Horizon timing out, a network fee that ran out, a fee just under and just over what a transaction holds (live testnet, fresh accounts) | `pnpm --filter @juno/sdk test:bids` | **7** | 7 passed, not all in one sitting |
| MCP (real MCP client, live testnet reads) | `pnpm --filter @juno/mcp test` | **6** | 6 passed |
| API (signed social writes, event index, media, sample bidders, hosting, what a fresh clone shows; live testnet) | `pnpm --filter @juno/api test` | **21** | 21 passed |
| Web app end to end (Chrome, live testnet) | `pnpm --filter @juno/web e2e` | **8** (4 tests × 390 and 1440) | 8 passed |
| Phone app end to end (Playwright, Chrome, live testnet) | `pnpm --filter @juno/app e2e` | **8** (4 tests × 390 and 1440) | 8 passed (see below) |
| **Total automated** | | **135** | 135 passed, not all in one sitting: see the phone app section |
| Live testnet end-to-end runs | `pnpm test:testnet` (per flow) | 5 flows | all finished, txs in `deployments/e2e/` |
| Phone app flows on testnet | Playwright, see below | 3 flows × 2 widths, in parallel | all finished, 52 txs in the final round, every one `successful` on Horizon |
| Web app driven by hand on testnet | browser, see below | 2 flows | done, txs below |

### Contract tests by crate

| Crate | Tests | What they cover |
|---|---|---|
| `juno-coin` | 24 | one clearing price and refunds, undersubscribed auction, snipe attacks (late commit, early reveal, early curve buy) refused, late reveal refused and unrevealed bids pay 1%, copied commitments can't be revealed by someone else, reveal must fit escrow and hash, double claim / claim before settle refused, curve buy/sell and floor, a round trip never profits, pro-rata floor redeem, earnings only to the creator, SEP-41 transfer/approve and holder perks, bad config refused, floor arbitrage after a rich auction unprofitable, settling as soon as every bid is open and never before, and 3 curve tests (same numbers as the NEAR edition, sells never pay more than buys cost, whole-curve cost) |
| `juno-factory` | 2 | launch deploys a working coin; slugs unique and windows bounded |
| `juno-gifts` | 6 | send and claim with the link key, a copied claim can't be redirected, double claim refused, expiry refunds the sender and blocks late claims, claim keys single-use, tips move money and count per moment |
| `juno-kol` | 8 | the real `@bsky.app` proof (PLC log, signed commit, MST path) passes every check in 12,159,259 instructions (3% of a transaction), tampering is caught, k256 and p256 identities bind and claim, a proof can't be redirected to another address, p256 needs the matching key, unclaimed tips refund after 30 days |
| `juno-raise` | 5 | lottery on a real drand round against the **real Lathra beacon wasm**, then milestones, then launch; missed minimum refunds everyone plus the bonus; holder veto stops releases and refunds the rest; windows and allowlist enforced; bad raises refused |
| `juno-account` | 3 | a passkey (secp256r1 WebAuthn) signature authorizes; wrong payload, unknown key or no user presence fails; keys can be added but never all removed |

## When testnet storage got expensive (2026-12-22)

Testnet's contract storage went past its 7.00 GB target that morning (UTC), and rent rose more than 20 times within hours. Whoever writes a new entry pays its rent up front, so a coin launch went from 1.5 XLM to 44.3 (`d0cd56f35e9225f552b2a8c1c569bdb5e8efbdb5ec0278736af03183a2bf8e79`). What changed:

- Every contract call is simulated first and its network cost shown before the wallet signs: a sheet to approve from 1 XLM up, one line below that. On the phone app it is a row on the approval sheet every call already has.
- Each call sets 20 XLM aside for rent that moves before the ledger. What isn't used comes back.
- One retry, only when the network says the refundable fee ran out. `fee-retry.test.ts` makes that happen on testnet by setting too little aside: `b051ea4cf0c37e3ed94154c78b4f4af3f8cb8e1cdbfc1b96915123d18b41a8a7` was refused, and `c990cdf34b8a32f1b3ebd19318c0983210a4dc47c9700e7c0159a8769a384dcb` landed by itself.
- A transaction's own fee field stops at 429.5 XLM. A call that needs more goes inside a fee bump, signed by the same key. `fee-limit.test.ts` sends one just under (`5ebe89f0ee7657d8205576cdb8f9916c30f91c3c9c01d3bfd3d23e1654fb49e3`) and one just over (`6e572a0d874c541b539c0f2597e66b38d7ccd479cdcde810e9d3160ddcc353c5`).
- Opening a raise passed that limit in the afternoon: it had to offer 480.3 XLM and was charged 417.6 (`fdb95783d7851e5885b8d110809f000449d9f7b158b80ae816ac4c55933c0e84`).

`pnpm --filter @juno/sdk exec tsx --conditions=source scripts/fees-testnet.ts` prints today's cost of each call. It only simulates.

## A whole opening, alone, on a fresh clone (2026-12-22)

`git clone`, `pnpm install`, `pnpm start`, then Chrome with an empty profile and no keys. Times are from the press on **Start an opening**.

| Run | Bid sealed | Settled | Refund collected | Coin |
|---|---|---|---|---|
| 1440 × 900 | 36.9 s | 96.4 s | 107.6 s | `CAIYPWIYMAMX4L6HU5JU6JVNURX3FW45HFTWY5VZSSNJQ5B6MH4FQUSD` |
| 390 × 844 | 15.0 s | 78.6 s | 88.4 s | `CA5S3J3FBJN33S3YLPT6VW3FL5Y6BUCS46NSOMJLBIXMAGXXL6OMGSAU` |

`apps/web/e2e/opening.spec.ts` repeats it at both widths, checks the refund on Horizon and saves the share picture.

What testing on fresh clones found, and what changed:

- **A bid could fail when others bid in the same ledger.** Every bid makes the coin's bidder list 44 bytes longer, and a transaction declares how much it will write. Bids simulated together failed with `resource_limit_exceeded` for everyone but the first to land; on one run the visitor's bid never got in. Bids now declare room for 64 more entries, for wallets and for passkey accounts. Six fresh accounts bidding at once now all land on the first try, and the same test fails without the change.
- **A launch could vanish on a new wallet.** The app let you post while the wallet was still buying its test USDC. Both transactions took the same sequence number, so the network dropped one and the page waited a minute to say so (3 out of 3 tries). Sends from one account now queue.
- **A sample showed up twice in the feed.** Coins are public on testnet, so once someone posted one of our clips from their own copy, every fresh clone matched that coin to the sample as well. Such coins now sit behind a switch on the Trade page.
- **A Horizon timeout stopped wallet setup.** The public server sometimes answers 504 without saying whether the payment landed. The SDK now looks the transaction up and sends the same signed bytes again, so it is paid exactly once. The tests put a proxy in front of the real Horizon that spoils its first answer.
- **`pnpm install` failed on every machine but one.** A committed `.npmrc` pointed pnpm at a folder on one Mac's disk. It is gone, and CI installs from the lockfile on Linux.
- **Selling coins won in an opening was refused.** The curve only buys back coins it sold. The Sell tab now offers the floor for the rest.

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

## Phone app end to end (Playwright)

**2026-12-22: all 8 pass, over two rounds.**

- Round 1: 5 passed. Two looked for a button by a name the app doesn't use, and one needed a post with a reply thread in the feed. The sample captions are signed posts now, so there is one.
- Round 2, after the sending code changed: 7 passed. The money flow at 1440 stopped when Bluesky's public server briefly answered 400 for `@bsky.app`. The API now asks Bluesky's second server too, and that flow then passed on a fresh clone.

Transaction files: `2026-12-22T01-*` and `2026-12-22T02-*` in `deployments/e2e/`.

### First full run (2026-12-17)

`apps/app/e2e/`, run with Chrome (`channel: "chrome"`) against the app's web export at `/mobile` (served by `apps/web`, which proxies `/api` and `/media` to `apps/api`). Projects: **phone** 390 × 844 and **desktop** 1440 × 900. No route is mocked. Each flow makes its own wallet with friendbot, approves every transaction on the app's own approval sheet, waits for the app to confirm a hash it has not seen before (an error the app shows fails the test with its text), checks the posted photo actually loads on the coin page, and re-checks every hash `successful` on Horizon before writing its file. The six flow runs go at the same time (`--workers=6`), then the screens test.

| Test | 390 × 844 | 1440 × 900 | Transactions per run |
|---|---|---|---|
| Post a photo (generated TEST FILE), sealed bid → reveal → settle, buy, sell, redeem, comment, watch, Ask Juno AI (live Haiku answer), open the caption's thread from the feed | passed, `2026-12-17T21-06-08-420Z-app-post.json` | passed, `2026-12-17T20-59-25-771Z-app-post.json` | 7 |
| Swap XLM→USDC, post a clip (generated TEST FILE, poster frame checked), tip `@bsky.app`, send money home with the clip, claim it on the web claim page with a virtual passkey | passed, `2026-12-17T20-59-26-324Z-app-money.json` | passed, `2026-12-17T20-59-25-819Z-app-money.json` | 6 |
| Start a raise (SAFT + launchpad), private bid, open it, 5 tickets, drand round on chain, draw, claim, two milestones claimed and released after the veto, launch | passed, `2026-12-17T20-46-33-470Z-app-raise.json` | passed, `2026-12-17T20-46-33-692Z-app-raise.json` (both at once) | 13 |
| Every screen and sheet (landing, feed, markets, reels, post, post thread, coin, trader, profile, redemptions, launchpad, raise, creators, send; sign-in, approve, create, trade, comments, Ask sheets) renders live data, no sideways scroll, no page errors | passed | passed | 0 (sign-in only; the approve sheet is opened and rejected) |

After the motion commits (Reanimated in the phone app, `motion` on the web), the post and raise flows were run again at 390 × 844 (`--workers=2`, Dec 18 04:20 to 04:30 UTC): both passed, `2026-12-18T04-20-22-643Z-app-post.json` (7 transactions) and `2026-12-18T04-20-22-476Z-app-raise.json` (13), all 20 hashes `successful` on Horizon.

Earlier runs from the same day are kept too (`2026-12-17T19-*` and `20-23`/`20-38` files, 10 more). Every recorded hash was checked against the function it invoked (`launch`, `commit`, `reveal`, `settle`, `buy`, `sell`, `redeem`, `tip`, `send`, `claim`, …) so each label names the right transaction.

What running them in parallel found, and what changed:

- **Posted media did not load in the phone app** (feed, coin, reels, trader). Under `/mobile` the API base was "", so stored media was a root-relative `/media/<sha>` path; the web build prefixes root-relative image sources with its `/mobile` base, the request got the app shell back, and nothing drew. The base is now the page's origin. Clip posts also now carry a poster frame.
- **"Cannot read properties of undefined (reading 'type')" when two raises started together.** Root cause: the launchpad numbers raises from a counter in instance storage. Two `create` calls simulated in the same ledger both plan to write raise #N; the second to land writes #N+1, outside its footprint, and fails on chain, and parsing that failed result threw the error above. The factory (coin index), gifts (gift id) and kol (tip id) work the same way, and parallel launches and tips failed for the same reason. `ContractHandle.write` now checks the on-chain status first: `launch`, `send`, `create` and `tip` re-simulate and resend up to twice, and any other failed transaction gets a readable "failed on chain" error. (A contract-side fix, such as per-caller ids, would need a redeploy.)
- **"That step isn't open right now" on opening a private bid.** The page used the wall clock, and the ledger's close time trails it by seconds. The raise page now runs 8 s behind, and demo raises give 90 s (was 30 s) to open bids.
- **tx_bad_seq on a gift claim** when two claims ran together: every sponsored call is sourced from the one sponsor account. The API now sends sponsored transactions one at a time.

Other notes: the money flow's claim uses Chrome's virtual WebAuthn authenticator (CDP), not a person's phone; the photo and clip are files generated locally for the test and labelled TEST FILE on the image itself.

Screens from these runs: `shots/stellar-ui-redo/juno-stellar/app/` in the workspace (not in this repo), 74 PNGs (37 screens and sheets at 390 and 1440).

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

## UI checks (2026-12-22)

19 routes at 1440 px and 390 px, signed out, and 5 more signed in: no sideways scroll, no text under 13 px, no console errors. The web end-to-end suite repeats the first two checks on 11 routes.

## Not covered

- A clip recorded on a real camera (BLOCKED: Nick records one). The upload path runs with a generated test clip.
- Native iOS/Android builds of the phone app (configured, not built or run here).
- A real creator's Bluesky claim (needs them to post the claim line).
- Completing SEP-24 KYC.
