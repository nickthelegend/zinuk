# For judges

## See it (about two minutes, no keys)

Open **https://zinuk-stellar.vercel.app**, or run your own copy:

```bash
pnpm install
pnpm start      # prints the address; Ctrl-C stops everything
```

The first page is already playable: press **Hold to seal** on the pond. That is a practice round and sends nothing.
Then open the app and press **Bid in a practice launch**. Shape your bud, hold to seal, and four sample bidders join you. Close the tab if you like and come back later: your bid opens by itself. After a minute the buds open, one price line comes up, and everybody above it pays that price. One of our bots bids first. Next to your result stands what that would have made it from you on a launchpad where the fastest wins (calculated from the two bids), and here: 0. Collect what is left of your deposit. Each step links its transaction.

## Check it (one command)

```bash
bash scripts/verify.sh
```

It runs, in order, and stops at the first failure:

1. **122 Soroban contract tests** (`cargo test`; needs Rust and about 1.5 GB of disk. Use `SKIP_CONTRACTS=1` to skip).
2. **63 SDK unit tests.**
3. **7 MCP tests** through a real MCP client, reading live testnet.
4. **80 tests of the page's rules:** what a launch shows at every moment, and whose lists show a clip.
5. **Typechecks** for the SDK, MCP, API, web app and phone app.
6. **Every line of code linked in the README and docs/ATTACKS.md** is still that function.
7. **Every transaction linked in README.md, TESTING.md, JUDGES.md, docs/TESTNET.md, docs/LAUNCHPAD.md and docs/ATTACKS.md,** checked on Horizon testnet. Each one must exist and be `successful`; the few that are shown because they failed must have failed.
8. **Every deployed contract answers on testnet:** the factory lists its coins, the coin whose 64 places were all taken is settled, gifts reports gift #1 claimed, the raise with all 64 places taken is launched, the Bluesky contract reports our own test identity as bound, and the beacon is listed.

Nothing in it needs a key or an account.

## Attack it

```bash
pnpm attacks
```

42 attacks on our contracts on testnet, from throwaway accounts, in about seven minutes: buying early, bidding late, opening somebody's bid, a founder who takes the money at once. Each is a real transaction, and it prints the contract's reason. [All of them, and what Zinuk doesn't stop](docs/ATTACKS.md).

## Try to make it forget your bid

That is what we did on the live server on Dec 24. A new wallet [sealed a bid](https://stellar.expert/explorer/testnet/tx/e6948dc157ff5c27cf2a307e17e15c0233082295c50849ac35553a5450c127cd), handed it over and did nothing more. 55 seconds before the bell we threw the server's container away and started a new one. The new one [opened the bid](https://stellar.expert/explorer/testnet/tx/a69b66ea3bba118182c0ed292b1bb27649e1846d7549ac661d5d04f1e4343a7d) when the bell came. In between, all that was left of it was a text on the disk that nobody could read yet, not even we: its key is a signature that drand hadn't published.

## More to try (on the live page or your own copy)

1. **You.** Your garden. **Swap** buys test USDC on Stellar's own exchange.
2. **Trade.** Open `$LANTERNS`, a sample coin: it went through sealed bids and one price, and now trades on its curve. Buy, sell, or cash in at the floor.
3. **Send.** Put 1 USDC in a link and open the link in a private window: a passkey claims it, with no wallet and no fee.
4. **Tips.** Look up any Bluesky name (try `bsky.app`) and tip it. The tip waits until that person claims it.
5. **Launches → Startups → Put in 2 test dollars.** After about two minutes our founder asks for the first half, although nothing is done. Press **Stop it** and take your 2 USDC back.
6. **More startups.** **Lantern Night**, a sample raise of ours, sells tickets until Jan 22: buy one with your test money. Then press **Start a raise**: minutes instead of days, and labelled so. Seal a private bid, buy tickets, draw the lottery, then release or veto a step.
7. **Launch.** Post a clip (yours or a sample) and it becomes a coin. Haiku drafts the words if there is a key.

Re-run a whole flow on testnet with fresh accounts:

```bash
cd packages/sdk && npx tsx --conditions=source scripts/e2e-testnet.ts coins   # or gifts | kol | raise | all
cd packages/mcp && pnpm test:testnet                                           # an agent pays @bsky.app 1 USDC via MCP
```

Each run writes its transactions to `deployments/e2e/`.

## What to look at in the code

| File | Why |
|---|---|
| `contracts/coin/src/lib.rs` | sealed bids, one clearing price, the floor |
| `packages/sdk/src/refused.ts` | how a refused call still becomes a transaction, and how its reason is read; a broken attempt never counts |
| `contracts/raise/src/test/attacks.rs` | what a founder, a bidder or a stranger could try against a raise; 31 of them failed before the hole was closed |
| `apps/api/test/bell.test.ts` | a sealed bid opens with its tab closed and the server killed in between, and one second before the end nobody can read it |
| `packages/sdk/scripts/full-house.ts` | 64 bidders settled in one transaction, 64 investors launched in one, on testnet |
| `apps/web/src/pond/rules.ts` | what a launch looks like at every moment: the picture is computed from the bids on chain |
| `packages/sdk/src/chain.ts` + `packages/sdk/test/testnet/same-ledger.test.ts` | why bids sent at the same moment all land |
| `packages/sdk/src/raise-check.ts` | what no contract can see: who else could still make a startup's tokens |
| `contracts/kol/src/proof.rs` | ATProto proof (PLC log, signed commit, MST path) verified in Soroban |
| `contracts/raise/src/lib.rs` | frozen pre-sale token, drand lottery, veto |
| `contracts/gifts/src/lib.rs` + `contracts/account/src/lib.rs` | money claimed into a passkey account |
| `packages/mcp/src/server.ts` | the agent surface |

## What isn't there

Listed in the README under "What is not live".
