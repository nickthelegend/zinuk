# Fresh-clone judge round (2026-12-19)

A judge's pass: `git clone` of this repo into an empty scratch folder on the SSD, no `.env`, no `apps/api/data`, no
Anthropic key (`JUNO_ANTHROPIC_ENV=/nonexistent`), then the README's "Run it" block line by line. Ports were moved
off the defaults (API `:8897`, web `:5397`) because other projects on this machine use `:8787`.

Toolchain: Node 26.5, pnpm 10.29.2, cargo 1.94.0 with `wasm32v1-none`, stellar CLI 30.1.0, Chrome (Playwright 1.66).

## Steps

| # | Step (README / JUDGES) | First clean clone (2870a7a) | Fix | Last clean clone (ce975ad) |
|---|---|---|---|---|
| 1 | `pnpm install` | pass (9 s; esbuild build script ignored by pnpm 10, harmless) | — | pass |
| 2 | `pnpm test` | **fail**: `ERR_PNPM_RECURSIVE_RUN_NO_SCRIPT None of the selected packages has a "./packages/sdk" script` (the shell expanded `./packages/*`) | `edac20b` quotes the filter | pass: SDK 13/13, MCP 6/6 (live testnet reads) |
| 3 | `pnpm test:contracts` | **fail**: `juno-factory` tests `contractimport!` `../target/wasm32v1-none/release/juno_coin.wasm`, which only exists after a separate `stellar contract build` | `650ea52` imports the committed `contracts/wasm/out/juno_coin.wasm`, whose sha256 `19c6fd87…5306` is the deployed coin wasm | pass: 44/44 (coin 20, factory 2, gifts 6, kol 8, raise 5, account 3) |
| 4 | `bash scripts/verify.sh` | failed at step 3 (same cause) | as above | **All checks passed**: 44 + 13 + 6 tests, 5 typechecks, 79/79 doc txs `successful` on Horizon, every deployed contract answers |
| 5 | `pnpm --filter @juno/api test` (TESTING.md) | pass 14/14 | — | pass 14/14 |
| 6 | `pnpm build` | pass | — | pass |
| 7 | `pnpm --filter @juno/app export:web` | pass | — | pass |
| 8 | `pnpm dev` | pass on the defaults; **no way to move the API off :8787** (the API read `PORT`, the web proxy read `JUNO_API_PORT`) | `8a945b5`: API reads `JUNO_API_PORT` (then `PORT`), documented in README + JUDGES | `JUNO_API_PORT=8897 JUNO_WEB_PORT=5397 pnpm dev` pass; `/api/health` says `haiku: Setup required: ANTHROPIC_API_KEY …` |

## Every route at 1440 and 390 (Playwright, Chrome)

28 routes × 2 widths = 56 page loads: web `/`, `/app`, `/app/reels`, `/app/post`, `/app/trade`, `/app/coin/:id`,
`/app/me`, `/app/send`, `/app/kol`, `/app/launch`, `/app/launch/1`, `/app/launch/2`, `/claim/1`, a 404; phone app
`/mobile`, `/social`, `/trade`, `/post`, `/reels`, `/profile`, `/burns`, `/coin/:id`, `/creators`, `/raises`,
`/raise/1`, `/send`, `/trader/:wallet`, a 404.

| Finding (first clean clone) | Fix | Now |
|---|---|---|
| Phone app with the API **off**: every screen said "Could not load … **API 500**" (the web proxy's bare 500) | `1a0cd19`, `eadfd29`: a 5xx with no JSON error from Juno's API reads "Juno's API is not reachable. Start it with pnpm dev, then try again." | readable error + Try again on feed, leaderboard, coin, send; landing label says "Juno's API is offline" |
| Phone landing error line said "on **NEAR** testnet" | `1a0cd19` | says Stellar testnet |
| Clean clone: coins the e2e runs launched point at media the API never stored → 404 `/media/<sha>.jpg|.mp4`, blank coin art, a `NotSupportedError` page error on Reels, web feed "No clip stored" | `8909303`: `fixtures/api-seed/` (the runs' TEST FILE photo + clip, named by their on-chain sha256, and their signed captions/comments) is copied into `apps/api/data/` on first start | no 404s; posts show their TEST FILE media |
| Web app drew photo moments as a `<video>` with a `.webm` URL (404, broken tile) | `b019d40`: images render as `<img>` | pass |
| Web feed joined a moment to a different coin with the same media hash (title E2ehctoh, chip $E2EY0GNG), and two moments to one coin (React duplicate-key error on Home and Trade) | `8a89c0e`, `ce975ad` | no console errors |
| Overflow (`scrollWidth > innerWidth`) | none found | none |

Clicked through by hand in the script: **web Me → Make my wallet** (friendbot + DEX path payment: 55.50 USDC,
9,975 XLM after 19 s) and **phone Profile → Sign in → Make my testnet wallet** (55.53 USDC after 19 s). Both real
testnet transactions; no page errors. The full phone e2e (`pnpm --filter @juno/app e2e`, 3 flows × 2 widths, ~25 min,
~50 txs) was **not** re-run this round; its last run (2026-12-17, 8/8) is in TESTING.md.

## On-chain references

`node scripts/check-txs.mjs README.md TESTING.md docs/LAUNCHPAD.md`: 79/79 hashes exist and are `successful` on
`horizon-testnet.stellar.org`. `scripts/check-contracts.ts`: factory (21 coins), gifts (12 gifts, #1 claimed),
launchpad (13 raises, #1 Launched), kol (test DID bound), drand beacon all answer on Soroban RPC. No dead IDs.

## Still BLOCKED / not done (labelled in the README)

- **A clip recorded on a real camera**: needs Nick to record one; runs use a generated TEST FILE clip.
- **Native iOS / Android builds**: need `EXPO_PUBLIC_JUNO_API` pointed at a hosted API (none deployed).
- **A real Bluesky creator claim**: needs a real account to post `juno:<address>`.
- **Haiku captions**: need `ANTHROPIC_API_KEY`; without it the post screen shows Setup required (checked via `/api/health`).
- Verified human (no testnet credential a Soroban contract can check), SEP-24 KYC completion, paid video calls.

## Score (honest, out of 10 per rubric line)

| Line | Weight | Score | Why |
|---|---|---|---|
| Working product | 30 | 7.5 | After the fixes a clean clone passes every README step and verify.sh; both apps run; real wallet creation works. Minus: two README steps failed on a clean clone before this round, the phone e2e is long and wasn't re-run, no hosted demo |
| Innovation | 25 | 7.5 | ATProto proof (PLC log, signed commit, MST path) verified inside Soroban; sealed-bid coin openings with one clearing price and a floor vault; frozen-SAFT launchpad with drand lottery and holder veto |
| Market | 25 | 6 | Creator-coin and remittance-by-video are real wants, but it's a crowded category and the product is testnet-only with test media |
| Code | 20 | 7 | Typed SDK shared by two apps, 85 automated tests, contracts with attack tests; large surface with some duplicated web/phone logic |
| **Weighted** | | **7.1** | |
