# For judges

## One command

```bash
pnpm install
bash scripts/verify.sh
```

It runs, in order, and stops at the first failure:

1. **44 Soroban contract tests** (`cargo test`; needs Rust and about 1.5 GB of disk. Use `SKIP_CONTRACTS=1` to skip).
2. **13 SDK unit tests.**
3. **6 MCP tests** through a real MCP client, reading live testnet.
4. **Typechecks** for the SDK, MCP, API and web app.
5. **Every transaction hash linked in README.md, TESTING.md and docs/LAUNCHPAD.md checked on Horizon testnet.** Each one must exist and be `successful`.
6. **Every deployed contract answers on testnet:** the factory lists its coins, gifts reports gift #1 claimed, the launchpad shows raise #1 Launched, Kol reports the bound test DID, and the beacon is listed.

Nothing in it needs a key or an account.

## Try it yourself (5 minutes, no extension)

```bash
pnpm dev        # API on :8787, web on :5190
# ports taken? JUNO_API_PORT=8897 JUNO_WEB_PORT=5397 pnpm dev
```

1. **Me → Make my wallet.** Friendbot funds a testnet account and the app buys test USDC on the DEX (a real path payment).
2. **Trade.** Open `$E2ERNQ5KA`: it went through sealed bids, one clearing price, and now trades on its curve with a floor vault. Buy or sell a few coins.
3. **Bluesky tips.** Look up any handle (try `bsky.app`) and tip it; the tip waits under its DID. The account's waiting tips are listed.
4. **Launchpad → Start a raise.** This issues a frozen SAFT and creates a raise with labelled DEMO timings (minutes, not 72 h). It walks through sealed private bid → reveal → public ticket → drand round → draw → refund or milestones.
5. **Post** (needs a camera or a clip). Haiku drafts the words, and posting launches the moment's coin. **Send home** then puts USDC on it, and the claim link opens a passkey flow.

Re-run a whole flow on testnet with fresh accounts:

```bash
cd packages/sdk && npx tsx --conditions=source scripts/e2e-testnet.ts coins   # or gifts | kol | raise | all
cd packages/mcp && pnpm test:testnet                                           # an agent pays @bsky.app 1 USDC via MCP
```

Each run writes its transactions to `deployments/e2e/`.

## What to look at in the code

| File | Why |
|---|---|
| `contracts/coin/src/lib.rs` | sealed-bid opening, one clearing price, floor vault |
| `contracts/kol/src/proof.rs` | ATProto proof (PLC log, signed commit, MST path) verified in Soroban |
| `contracts/raise/src/lib.rs` | frozen-SAFT launchpad, drand lottery, milestone veto |
| `contracts/gifts/src/lib.rs` + `contracts/account/src/lib.rs` | money home claimed into a passkey account |
| `packages/mcp/src/server.ts` | the agent surface |

## What isn't there

Listed in the README under "Not done, said plainly": verified human (Setup required), a real creator's Bluesky claim, completing SEP-24 KYC, paid video calls, and a camera-to-coin post run end to end.
