# For judges

## See it (about two minutes, no keys)

```bash
pnpm install
pnpm start      # prints the address; Ctrl-C stops everything
```

Open the `/app` address and press **Start an opening**, then **Seal my bid**. Four labelled sample bidders join you, the envelopes open after a minute, every winner pays one price, and you collect your refund. Each step links its transaction.

## Check it (one command)

```bash
bash scripts/verify.sh
```

It runs, in order, and stops at the first failure:

1. **48 Soroban contract tests** (`cargo test`; needs Rust and about 1.5 GB of disk. Use `SKIP_CONTRACTS=1` to skip).
2. **27 SDK unit tests.**
3. **6 MCP tests** through a real MCP client, reading live testnet.
4. **Typechecks** for the SDK, MCP, API and web app.
5. **Every transaction hash linked in README.md, TESTING.md and docs/LAUNCHPAD.md checked on Horizon testnet.** Each one must exist and be `successful`.
6. **Every deployed contract answers on testnet:** the factory lists its coins, gifts reports gift #1 claimed, the launchpad shows raise #1 Launched, Kol reports the bound test DID, and the beacon is listed.

Nothing in it needs a key or an account.

## More to try (`pnpm start` still running)

1. **Me → Get test USDC.** The app buys test USDC on the DEX (a real path payment).
2. **Trade.** Open `$LANTERNS`, a sample coin: it went through sealed bids and one price, and now trades on its curve with a floor vault. Buy or sell a few coins.
3. **Bluesky tips.** Look up any handle (try `bsky.app`) and tip it; the tip waits under its DID. The account's waiting tips are listed.
4. **Launchpad.** Raise #14 is open: enter with a ticket. Or press **Start a raise**. This issues a frozen SAFT and creates a raise with labelled DEMO timings (minutes, not 72 h). It walks through sealed private bid → reveal → public ticket → drand round → draw → refund or milestones.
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
| `packages/sdk/src/chain.ts` + `packages/sdk/test/testnet/same-ledger.test.ts` | why bids sent at the same moment all land |
| `contracts/kol/src/proof.rs` | ATProto proof (PLC log, signed commit, MST path) verified in Soroban |
| `contracts/raise/src/lib.rs` | frozen-SAFT launchpad, drand lottery, milestone veto |
| `contracts/gifts/src/lib.rs` + `contracts/account/src/lib.rs` | money home claimed into a passkey account |
| `packages/mcp/src/server.ts` | the agent surface |

## What isn't there

Listed in the README under "What's real and what's not".
