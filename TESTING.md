# Testing

Counts from the runs on 2026-12-23 to 25, under the name Zinuk. What is missing is in the README under [What is not live](README.md#what-is-not-live). GitHub's CI ([ci.yml](.github/workflows/ci.yml)) passed on Dec 29, at [`9ce74dc`](https://github.com/nickthelegend/zinuk/commit/9ce74dc): the contract tests, the SDK, API and MCP tests against live testnet, the unit tests, types and the web build. While the repository was private it didn't run, and the full runs were made on a clean checkout, on one Mac: on Dec 23 a fresh clone of `ff3d35b` passed all 122 contract tests. On Dec 24, with the same contracts, a fresh clone of `09111f7` was installed from the lockfile and passed every typecheck and the SDK, MCP, web and server tests. Nothing here uses a mocked chain or a fake anchor: contract tests run in the Soroban test environment, and everything else talks to Stellar testnet, the public Bluesky network, SDF's test anchor and the Anthropic API. One thing can't be ordered from testnet, a server that is too busy to answer. For that a small server on this machine says what testnet said to us ([When testnet is busy](#when-testnet-is-busy)).

## Summary

| Suite | Command | Tests | Result |
|---|---|---|---|
| Soroban contracts | `pnpm test:contracts` | **122** | passed, 0 ignored |
| SDK unit, with a testnet that is busy | `pnpm --filter @zinuk/sdk test` | **72** | passed |
| SDK on live testnet: people bidding at the same moment, four launching a coin at once, one account doing two things at once, Horizon timing out, a network fee that ran out, a fee just under and just over what a transaction holds, a founder who leaves a way to make more tokens, many raises read at once | `pnpm --filter @zinuk/sdk test:bids` | **16** | passed |
| MCP (real MCP client, live testnet reads; the old tool names too) | `pnpm --filter @zinuk/mcp test` | **7** | passed |
| API (signed social writes, event index, uploads and their limits, sample bidders, bids that open by themselves, a startup that one visitor stops, two people asking at once, strangers' clips, hosting, what a fresh clone shows, a bell that rings while testnet is busy; live testnet) | `pnpm --filter @zinuk/api test` | **50** | passed |
| Web app: what a launch does moment by moment, two ways to open one bid, whose lists show a clip, what a page says while testnet is busy, when somebody who sealed a bid may close the tab, and a pond that stays in the picture at every window size | `pnpm --filter @zinuk/web test` | **92** | passed |
| Web app in Chrome, live testnet: a launch, a tab closed after sealing, a startup stopped, posting a clip, somebody else who is quicker, who sees a stranger's clip, send, claim, swap, tips, every page | `pnpm --filter @zinuk/web e2e` | **38** | passed: 19 tests, each at 1440 and 390 |
| Phone app in Chrome, live testnet | `pnpm --filter @zinuk/app e2e` | **8** | passed on Dec 22, with the earlier contracts; not run again and not in the total |
| **Total automated** | | **397** | |

### Contract tests by crate

| Crate | Tests | What they cover |
|---|---|---|
| `juno-coin` | 36 | One clearing price and refunds; bids after the close and buys before it refused; a copied bid can't be opened by somebody else; a bid left closed costs 1%; the curve and the floor: a round trip never profits, nobody drains the floor after a rise and a fall, and when everybody leaves nothing stays behind; 64 winners settle; what a creator can do by opening one of many bids late, and what it costs them; the curve's numbers match the earlier NEAR edition |
| `juno-factory` | 6 | A launch deploys a working coin; a full book of 64 and a claim of many tips fit into testnet's limits, measured with the built wasm; no names with invisible signs or letters of another alphabet; who may set the Bluesky mark |
| `juno-gifts` | 6 | Send and claim with the link's key; a copied claim can't be redirected; expiry gives the money back; keys work once; tips count per moment |
| `juno-kol` | 21 | The real `@bsky.app` proof (key history, signed commit, path to the post) passes every check and fits into one transaction; tampering is caught; a proof can't pay another address; an older post can't take the account back; a replaced signing key; nobody can fill an account's list so that its tips can't be paid; tips go back after 30 days |
| `juno-raise` | 50 | The lottery on a real drand round against the real beacon wasm, then steps, then the launch; a missed minimum pays everyone back with the bonus; a veto stops the money; 45 more tests of what a founder, a bidder or a stranger could try |
| `juno-account` | 3 | A passkey signature authorizes; a wrong payload, an unknown key or nobody present fails; keys can be added but never all removed |

### Every place taken

If the last step of a full opening or a full raise didn't fit into one Stellar transaction, whoever took all places could lock everybody's money. That was so for raises until Dec 23: the limit said 100 investors, and `launch` for 100 writes 16,828 bytes of events, where the network allows 16,384. It says 64 now, with one transaction for everybody, so that nobody can sell before the others. And if the network ever changed its limits, holders could free themselves one by one 37 days after the last veto window.

Measured in the test environment with the built wasm, the longest texts and a full allowlist (`a_full_raise_fits_the_networks_limits`; the test fails above three quarters of any limit, or 85% for the events of a launch with the longest token code):

| | CPU | Memory | Disk reads | Writes | Entries | Bytes written | Bytes of events |
|---|---|---|---|---|---|---|---|
| The raise is opened | 2% | 10% | 2 of 200 | 61 of 200 | 68 of 400 | 12,632 of 132,096 | 672 of 16,384 |
| A ticket is bought | 0% | 4% | 2 of 200 | 6 of 200 | 10 of 400 | 7,584 of 132,096 | 240 of 16,384 |
| The lottery is drawn | 5% | 12% | 0 of 200 | 65 of 200 | 71 of 400 | 34,916 of 132,096 | 192 of 16,384 |
| One investor collects | 0% | 4% | 2 of 200 | 3 of 200 | 7 of 400 | 4,404 of 132,096 | 832 of 16,384 |
| A step is paid | 0% | 3% | 0 of 200 | 3 of 200 | 6 of 400 | 8,260 of 132,096 | 436 of 16,384 |
| Launched for everybody | 4% | 17% | 64 of 200 | 68 of 200 | 138 of 400 | 16,268 of 132,096 | 13,676 of 16,384 |

The same on testnet, each place with its own wallet (`packages/sdk/scripts/full-house.ts`, [`deployments/full-house.json`](deployments/full-house.json)):

| | Transaction | Instructions | Writes | Entries | Bytes written | Bytes of events |
|---|---|---|---|---|---|---|
| A coin settled, 64 winners | [0304a383…de84](https://stellar.expert/explorer/testnet/tx/0304a3835f34fe569c86e9a914fa3ed676be42c0f1468cff910e859a9148de84) | 36 of 400 M | 129 of 200 | 130 of 400 | 43,632 of 132,096 | 3,552 of 16,384 |
| A raise drawn, 64 investors | [f8a41f62…e91b](https://stellar.expert/explorer/testnet/tx/f8a41f62fa57abfdd80f55574cdda5d4da822032a896b179f9b9f9f61a84e91b) | 27 of 400 M | 65 of 200 | 71 of 400 | 32,500 of 132,096 | 192 of 16,384 |
| The same raise launched | [65876869…cd2a](https://stellar.expert/explorer/testnet/tx/65876869571316de39c720b49da8bea31e0d72e5a88cc1289580b3bc02f8cd2a) | 23 of 400 M | 67 of 200 | 136 of 400 | 10,160 of 132,096 | 13,684 of 16,384 |

### What the contracts got wrong before

**Twenty tests of the raise fail against the contract that was on testnet from Dec 17 to 23.** All pass now.

| Test | What went wrong before |
|---|---|
| `a_founder_who_cannot_be_paid_does_not_block_a_release` | A founder who couldn't receive USDC made the release fail, and the raise stood still |
| `a_founder_who_cannot_be_paid_does_not_block_the_launch` | For the same reason nobody's tokens were unfrozen at the launch |
| `one_holder_in_trouble_does_not_stop_the_launch_for_the_others` | One investor who couldn't be unfrozen held up all the others |
| `a_founder_who_never_launches_cannot_keep_the_tokens_frozen` | A founder who took the money and never launched left the tokens frozen for good |
| `a_founder_who_stops_can_be_stopped` | A founder who never claimed the next step locked the rest of the money |
| `deposits_cannot_be_locked_for_years` | A raise could be set to end in many years, with the deposits inside |
| `a_full_raise_fits_the_networks_limits` | 100 investors were allowed, but a launch for 100 doesn't fit into one transaction |
| `a_raise_cannot_outgrow_its_ledger_entry` | Texts too long to store made the draw fail, and locked every deposit |
| `a_full_house_always_reaches_the_minimum` | Somebody could fill every place with the smallest ticket, make the raise miss its minimum, and earn the bonus |
| `a_token_belongs_to_one_raise` | A second raise could mint the token of the first |
| `tokens_from_outside_the_raise_have_no_vote` | Tokens from outside counted when holders vote |
| `a_vote_needs_no_claim_first` | Whoever hadn't collected yet couldn't vote |
| `a_token_that_cannot_be_frozen_is_refused` | With a token that can't be frozen every claim failed, and the founder was still paid |
| `who_claims_after_the_launch_can_trade_too` | Whoever collected after the launch got frozen tokens |
| `a_raise_nobody_joined_gives_the_bonus_back` | The founder's bonus stayed in the contract if nobody came |
| `an_unopened_bid_earns_no_bonus` | A private bid that was never opened earned a share of the bonus |
| `opening_a_crumb_of_a_big_deposit_earns_a_crumb` | A big deposit with a tiny bid earned the bonus of the whole deposit |
| `a_deposit_that_could_never_be_taken_earns_no_bonus` | So did a deposit above the private cap |
| `a_negative_private_cap_is_refused` | With a negative private cap the founder's friend was paid more than they put in, from the public's money |
| `a_price_that_breaks_the_claims_is_refused` | At a price near zero a raise sold more tokens than a Stellar balance can hold, and nobody could claim |

**Seven more fail against the first draft of the new contract.** It was never deployed.

| Test | What went wrong before |
|---|---|
| `a_founder_who_breaks_the_token_cannot_keep_the_money` | A founder who switched freezing off after the lottery stopped every refund |
| `nor_can_they_after_a_veto` | The same after holders had stopped the raise |
| `whoever_has_not_added_the_token_gets_the_money_first` | No refund for whoever hadn't added the token to their wallet yet |
| `nobody_else_can_raise_with_your_token` | A stranger could open a raise with somebody else's token between two of the founder's steps |
| `a_token_handed_over_for_nobody_is_refused` | A token handed over without naming a founder was accepted |
| `a_price_that_buys_next_to_nothing_is_refused` | A ticket could buy one ten-millionth of a token |
| `a_private_bid_that_buys_nothing_is_refused` | A private bid could be opened that buys nothing |

**Four more fail against the second draft.** That one was deployed (`CCBXS2GBZMRUSSC5FU6RK34XTTXEKK6PNWHC4SNEFV6FC2TGEYPHQ4KJ`) and only used for our own trial runs.

| Test | What went wrong before |
|---|---|
| `a_large_holder_who_vanishes_with_the_founder_locks_nobody_in` | If the founder and a large holder were gone, the rest never reached the votes to get their money back |
| `a_founder_who_vanishes_after_a_step_never_locks_the_rest` | The same after a first step was paid out |
| `nine_of_ten_can_stop_a_founder` | A raise could demand every single vote for a veto, so one friend with one ticket switched it off |
| `private_bidders_get_time_to_open` | The public sale could start one second after the private round, and no sealed bid could be opened |

All 31 are in [`contracts/raise/src/test/attacks.rs`](contracts/raise/src/test/attacks.rs). The other tests in that file passed on the first version too, or test functions and rules that came with the fixes.

What the contract can't see, the app checks on Stellar before it shows a raise. `packages/sdk/test/testnet/raise-check.test.ts` makes three locked issuers on testnet. One is clean and passes. One signed an allowance before the lock, one left a sell offer open; both could still make 1,000,000 tokens, and the check refuses them before and after that. The earlier check let both pass.

### A founder who closes the token's account

The test environment can't delete an account, so `packages/sdk/scripts/closed-issuer.ts` did it on testnet: three investors, the lottery, then the founder closes the issuer. Issuer closed in [7b11dbfd…a458](https://stellar.expert/explorer/testnet/tx/7b11dbfded4d86913ef7a32365e8a11f9f93e8034100f183b7c1f505df9aa458). The two who had money coming got it without a token ([3075d732…adc2](https://stellar.expert/explorer/testnet/tx/3075d7327e8c5da1b846a242f96b0e6f85e404cc36b4eca772aec9fac2eaadc2), [66626035…b970](https://stellar.expert/explorer/testnet/tx/66626035182a64e23129be6960e37e213640810539359a0e3bf54a59e648b970)), and a second claim stops at `TokenNotReady`. The founder then claimed the first step, one investor's vote stopped the raise ([8c720f97…0b61](https://stellar.expert/explorer/testnet/tx/8c720f977f365491570c6ccb8cdab70c9bd83fb8df30027a58c74678d88f0b61)), and all three took their share back. Each ended with more than before, because the founder's bonus of 0.5 USDC was shared among them. Raise #5, record `deployments/e2e/2026-12-23T22-08-33-965Z-closed-issuer.json`.

## When testnet is busy

On Dec 24 testnet answered "preflight queue full; retry later", and a payment gave up at once with those words. Since then every question before a signature (the account, other entries, the newest ledger, what a call would do, a price on the DEX) is asked up to five more times in eight seconds. If testnet is still busy, the error reads "Testnet is busy. Try again in a moment."

| What a server says | What happens |
|---|---|
| Code -32000 or -32004, HTTP 429, 502, 503 or 504, "queue full" or "retry later" | Asked again |
| A refusal, also one whose number or log looks like it: `Error(Contract, #503)`, "retry later" inside a contract's log | An answer. Asked once |
| Busy when a signed transaction is sent | The same signed bytes again, never a new transaction. Then we look for it for 90 seconds, and say "It may still land" if nobody knows |

`packages/sdk/test/unit/busy.test.ts` plays these answers from a small server on this machine: busy twice and then an answer, busy for ever, slow and busy, a refusal, Horizon, and busy while sending.

Our server has the same patience, and more where a launch depends on it. `apps/api/test/bell.test.ts` runs a launch on testnet, and for 21 seconds from the bell every question gets "queue full", longer than any single try lasts. Our sample bidders and a bid whose owner has closed the tab still open, and the launch is worked out. With the server's code from before, the same test fails: that launch was never worked out.

Cash out had a gap of its own. When Horizon didn't say whether the payment had landed, the page paid again four seconds later. Now it follows the first payment, and pays again only when nothing was sent. No browser test covers that path.

## Starting it by hand

`pnpm start` uses ports 8790 and 5190, or the next free ones, and makes a testnet account that pays fees in `.secrets/` (gitignored). `ZINUK_PHONE=1` also builds the phone app and serves it at `/mobile`. An agent starts the MCP server with `npx tsx --conditions=source packages/mcp/src/main.ts` and `ZINUK_AGENT_SECRET` set to a testnet key that holds USDC.

## Runs in the browser (2026-12-23)

Each run starts with an empty browser and a wallet made on the page. Every hash was looked up on Horizon by the run itself.

### Four launches in a row

1440 × 900 and 390 × 844, night and morning. Times count from opening the app, the bid was dragged into shape and held to seal.

| Launch | Sealed | Result shown | Collected | Everybody paid | Bid | Settled |
|---|---|---|---|---|---|---|
| 1440, night | 31.5 s | 95.7 s | 101.9 s | 0.0046 USDC | [a7851106…aa71](https://stellar.expert/explorer/testnet/tx/a7851106e46510e9e378df90cc08340b9342f3192da4f38817b2a5726c42aa71) | [6f135f85…fcf0](https://stellar.expert/explorer/testnet/tx/6f135f856d0eb9d6abf747a7e643939240a40906a9f53ad2ebcc1340270afcf0) |
| 390, morning | 32.9 s | 102.0 s | 108.3 s | 0.004 USDC | [a51551d5…53d9](https://stellar.expert/explorer/testnet/tx/a51551d5d04890a101f568a9c5237040daeb1e644254d5df13f0598e192353d9) | [b870bc51…a9d2](https://stellar.expert/explorer/testnet/tx/b870bc51c32223c394c54a5eec26cca2ac02abfc9381759d965fd21e07b6a9d2) |
| 1440, morning | 26.4 s | 93.1 s | 102.9 s | 0.0023 USDC | [20d9cb4c…5c67](https://stellar.expert/explorer/testnet/tx/20d9cb4c1dfc7c4408b9ddb515c18f656367ddc9db238fda5a4c64a5a0675c67) | [a7269178…a77c](https://stellar.expert/explorer/testnet/tx/a7269178fa451534bfd010faa9bbf8c9831677ae28c6ed10247aa44c089da77c) |
| 390, night | 33.6 s | 98.5 s | 104.9 s | 0.0041 USDC | [722fc3de…b854](https://stellar.expert/explorer/testnet/tx/722fc3de97f2a636a688ad10f60543c17848a165ba526f3de997232b446ab854) | [051bbf1d…bee8](https://stellar.expert/explorer/testnet/tx/051bbf1d1c48b5ecc2ef0d4c3c7c6f7fe092b8a832ecf00eb02a1dc12719bee8) |

### Every page test, once

`pnpm --filter @zinuk/web e2e` holds 15 tests. On Dec 23 there were 11, and each ran at 1440 and at 390, one after another between 22:23 and 23:45 UTC, while small fixes went in. Five of those 22 runs needed another try:

- One launch test lost its bid and then had too few coins to sell. It bids higher now. Its next try stopped when this Mac couldn't look up testnet's address for a moment, and the third passed.
- The page test started while Chrome was replacing itself with a new version.
- Both tests of posting a clip met a moment without network, and showed a real mistake: when Claude couldn't be reached, the page said that testnet wasn't answering. It names Claude now.
- The test that comes back when everything is over found another: the page didn't say that the money had arrived. It does now.

On Dec 24 there were 12, and all ran again from the clean clone of `ee32129`, at both widths. 22 of the 24 runs passed at the first try. The other two, a launch and a closed tab at 390, were stopped by our own limit of 170 seconds, seconds before their end. Looking into it showed a mistake that neither test had noticed: for a bid that never opened, the page said "Collected, 0.00 USDC back" after the deposit less 1% had arrived. It names the right amount now, and both tests compare it. With that fix, at `14271a9`, the launch, both closed tabs, sorting, the launch without motion and every page ran again at both widths. All 12 runs passed at the first try.

With bids that open by themselves there are 13. Each passed at the first try at both widths, from clean clones of three commits:

| Commit | What ran there |
|---|---|
| `baccd3e` | 11 of the 13 in the browser, every typecheck, and the SDK, MCP, web and server tests |
| `b97616f`, the sealed card says bigger whether the tab may close | The closed tab, and the server that falls asleep and wakes up, once more |
| `cf9f89b`, a new wallet's first purchase waits for a Horizon node that lags | The launch, the server that never answers, every typecheck, the SDK, MCP and web tests, and the 12 on testnet, one file after another (`--no-file-parallelism`) |

With a startup that one visitor stops, and somebody else who launches a moment earlier, there are 15. Each passed at the first try at both widths:

| Commit | What ran there |
|---|---|
| `e2d5439` | All 15 in the browser, every typecheck, the SDK, MCP and web tests, and the 16 on testnet, all from a clean clone. Of the server's 48 one failed, because it was too short of time itself ([why](#a-bid-that-opens-without-its-bidder)) |
| `1a0ab26`, the sample startups can be switched off | Every typecheck, the SDK, MCP and web tests, and the server's 49, from a clean clone |
| `574d53e`, that one test gets more time | The test itself, just before the commit |

`0411bbb` differs from that only in this file and one link in the README. An earlier run of the startup, from the clean clone of `cc42ba8` at 1440, was stopped by our own limit of 176 seconds, because the server had just started and still had to make its first token.

The 16th test, somebody who comes too late for a sample startup, came with `a6647f8`, a change of the page alone. From a clean clone of it that test, the startup that is stopped, every page, and send with claim passed at the first try at both widths, and so did every typecheck and the SDK, MCP and web tests.

On Dec 25, after the change for [a busy testnet](#when-testnet-is-busy), everything but the contract tests ran once more from a clean clone of `554bf75`: every typecheck, the SDK, MCP and web tests, the 16 on testnet, the server's 50, and all 16 in the browser at both widths. All passed at the first try. The contracts are the same as on Dec 23. The server online differs from `554bf75` only in this file and one number in the README.

The page has moved on twice since. First to `0d2bd77`: the pond stays in sight under a tall list, and your own row in a list keeps its rounded sides. Nothing but the page changed, so the contract tests, the 16 on testnet and the server's 50 did not run again. From a clean clone of it ran every typecheck, the SDK, MCP and web tests, and the 16 in the browser at both widths. Of those 32 runs 28 passed at the first try. Four failed, each at one width only, and passed at the second try on the same commit. Each time our test server, on the same computer as the browsers, was slow; what slowed it down we don't know:

| Failed at first | What was late |
|---|---|
| A startup that is stopped, 1440 | Our two sample investors paid two seconds after the sale had closed. The contract refused both |
| A closed tab, and the server that falls asleep, both 390 | The server took more than 12 seconds to confirm the bid, and the page had stopped waiting. It did hold the bid, and opened it |
| A launch from the landing page, 390 | The launch opened after 17 seconds, so 49 were left to bid. The test wants 50 |

Then to `28621a1`: the page no longer calls our server asleep when it is only slow to confirm a sealed bid. That came out of the second row above. From a clean clone ran every typecheck, the SDK, MCP and web tests, and the 13 browser tests that bid, open a page or open a startup, at both widths. The other six (posting, sending, swapping, strangers' clips) don't touch this and did not run again. Of those 26 runs 25 passed at the first try. "Loaded again before the server's answer came" failed at 1440: the test gives our server 11 seconds to take the bid, and the test server on this computer needed longer, so the test ended before it had checked anything. It passed at the second try on the same commit.

### What the launch tests check

`apps/web/e2e/opening.spec.ts` repeats a launch at both widths, and also checks that every page loads with real data, no sideways scroll and no text under 13 px, that someone who asked for no motion sees the same launch drawn, and that no page calls anything missing while testnet doesn't answer.

`apps/web/e2e/closed-tab.spec.ts` seals a bid, in six ways. In the first three the tab closes, or could:

- The page has said "You can close this tab." All of the browser's pages are closed, and it comes back when the launch is over. The bid was opened, and the bidder's own account had sent nothing since: [f0b5a47b…d4ca](https://stellar.expert/explorer/testnet/tx/f0b5a47b6f07b3761c67cb2517aa649a2c6801f2c4ee516b970e461938a3d4ca) sealed, tab closed → [8dacadb1…3f35](https://stellar.expert/explorer/testnet/tx/8dacadb181ef75831b7183ed82e133e4d459a9be94305c803a9f670c25a43f35) opened by an account of our server.
- The server stops answering, and the page says to stay. It answers again, and the page says that the tab may close. Then the tab can't ask whether the server is at it already, so both open the bid at the same moment. No error shows up.
- The server never answers and the tab closes anyway. The page had said "Our server is asleep. Stay until it opens, or lose 1%." Whoever comes back after everything is over reads "Never opened" and collects the deposit less 1%; the page names the same amount before and after.

The other three are about what the page says while it waits for our server:

- The server gets the bid 20 seconds late. Until it is there the page says "One moment, keep this tab open.", and nothing else, then "You can close this tab." The text the server names is the one this browser locked, and it was sent once.
- The server has the bid, but its answer never arrives, and the page is loaded again. It asks first which text the server holds, finds its own, and sends nothing twice.
- The server is silent to the end. The page warns, and the tab opens the bid itself: the one transaction since the sealing is the bidder's own.

### People who press at the same moment

A coin, a gift, a tip and a raise take the next number of their contract. A transaction says beforehand which entries it will write, so two that were simulated on the same ledger plan for the same number. One gets it. The other is in the ledger as failed ("outside of the footprint") and has cost about 0.001 XLM; nothing else moved. Only then it is simulated, signed and sent again, up to three times, so nobody pays twice.

`packages/sdk/test/testnet/at-once.test.ts` does it with new accounts on testnet:

- Four people launch a coin at once, and each has one in the end. In one run the fourth needed all four tries: too late in ledgers [6423276](https://stellar.expert/explorer/testnet/tx/3983ac90d6c1ce2e15f6e9ac012cd16081b79942252de58140a200efcb20e129 "failed"), [6423277](https://stellar.expert/explorer/testnet/tx/e4760a3328629767d532af3e6afa1f28f9c66d56f62f92af36fa52fc0610f237 "failed") and [6423279](https://stellar.expert/explorer/testnet/tx/5f5e1986ca79dd118f6372174ee172de3135efd95f81b20cc8de6357c4eb9988 "failed"), launched in [6423281](https://stellar.expert/explorer/testnet/tx/078d921cd027eee922942470bfe9d928dc356502357651cf9519a2e55cf59b87). Until then we stopped after three tries, and that person would have read an error. More than four at once can still end that way.
- Two people send a gift at once, and the money leaves each wallet once.
- Two founders open a raise at once, and the later one keeps its full times.

`apps/api/test/at-once.test.ts` asks our own server for two things at the same moment. Two practice launches came after 18.9 and 22.7 seconds, two startups to stop after 8.0 and 12.4 seconds.

In the browser, `post.spec.ts` holds the page's launch back until another wallet has launched. The first try [fails](https://stellar.expert/explorer/testnet/tx/f60b98b9a28bf8527f07945af0b1987e5dcae6bc432c1fe8945734ade66bb7c9 "failed"), the page says "Others were quicker. Sending it again.", and the second [lands](https://stellar.expert/explorer/testnet/tx/ba5ae76d722f7f8232b57286a3169195cc58d0b117962c86d7df524eb80b5eb6). The wallet in the page signs by itself; it only asks again if the network cost reads differently by then.

### A bid that opens without its bidder

`apps/api/test/bell.test.ts` starts the server as a process of its own and launches a coin with four bidders on testnet, 80 seconds for bidding and 60 for opening:

- It refuses nonsense, a text that is too long, a bid locked to the round before, and a wallet without a bid on that coin. A second text from the same bidder takes the first one's place.
- Between sealing and the end the server is killed with `kill -9` and started again.
- Four seconds before the bids can open, drand's newest signature opens none of them, and neither the file on the disk nor the log has a number of any bid.
- For the first 10 seconds of the opening the server has no line to testnet: open connections are dropped and new ones refused ([`cut.mjs`](apps/api/test/cut.mjs)).
- One bidder's tab is open and opens its own bid. Another one comes when the server is at it already, and is told so.
- All four bids are open afterwards with the numbers that were sealed. The server's eight accounts sent exactly three calls, the open tab one, and none was refused on chain.

This test failed once on Dec 24, at `e2d5439`, and the mistake was in the test. It allowed one second for reading drand and testnet before the open tab had to ask for its turn, and that takes just over one. The bell had rung by then, so the tab was told that the server is at it already. We did the same on purpose, with the tab asking 1.55 seconds after the bell: the server opened all four bids by itself, 21.9 seconds after the bell, and none of its calls was refused. The test has four seconds now.

`packages/sdk/test/unit/timelock.test.ts` locks and opens bids with real rounds of drand, and refuses the signature of any other round and a text that was changed.

### A startup that one visitor stops

`apps/web/e2e/stop.spec.ts` comes with an empty browser, presses "Put in 2 test dollars", waits for our founder's claim, presses "Stop it" and takes the money back. Horizon then has to show 2 USDC out of the wallet and 2 USDC into it. Times count from opening the page on Dec 24, the new wallet and its test USDC included:

| Width | 2 USDC in | They count | Our two investors | The founder asks | Stopped | Money back |
|---|---|---|---|---|---|---|
| 1440 | 33 s | 61 s | 117 s | 148 s | 151 s | 157 s, [5c8da547…7ca2](https://stellar.expert/explorer/testnet/tx/5c8da5473341fe5fc75ca491bc7ef4bce6e8e5d83ab28927d9f5395259617ca2) |
| 390 | 29 s | 59 s | 117 s | 144 s | 150 s | 153 s, [7a2fff7b…b8ae](https://stellar.expert/explorer/testnet/tx/7a2fff7b8e911647131402711d3f4db68ff83111605f8e2d6acc503de598b8ae) |

In the run at 390 the server was killed with `kill -9` after 80 seconds and started again 12 seconds later; the raise went on. The first try at 1440 looked for "2 USDC in" while the page said "2.00 USDC in". The page says 2 now.

The second test in that file comes too late. Its money is held back until the private round is over. Then the page says "Too late for this one" and has the same button again; one press opens a fresh startup and puts the 2 USDC into it. On chain the old one has no investor, and the new one has this visitor.

`apps/api/test/stop.test.ts` does the same without a browser. It also checks that the raise passes the check every raise has to pass, that one visitor holds more than 80% of the tokens, that nothing was paid to the founder, and that our two investors took theirs back.

### A stranger's clip

`apps/web/e2e/strangers.spec.ts` (added on Dec 24) uploads a clip nobody has seen before. The browser that posted it finds it in Launches, Trade and Feed. A second browser with the link sees it on its own page, and in none of the three lists. The server's tests check the same for our own sample clips under a stranger's words, and refuse a coin that is called something else on chain.

### A startup stopped, on the live page (2026-12-24, 21:03 to 21:09 UTC)

Page and server at `0411bbb`. At each width somebody comes with an empty browser and presses "Put in 2 test dollars". Every transaction of the two wallets went through, and Horizon shows 2 USDC out of each and 2 USDC into it. Both visits passed at the first try. Times count from opening the page:

| Width | 2 USDC in | Our founder asks | Stopped by the visitor | Money back |
|---|---|---|---|---|
| 1440 | 29 s, [c3971e28…4b16](https://stellar.expert/explorer/testnet/tx/c3971e2892383848b45a1f16a52d9887212be4d0f2279a60ae2d7ce6a36a4b16) | 147 s, [9b4a4da7…c9bc](https://stellar.expert/explorer/testnet/tx/9b4a4da773aa01071cb076c5c4ce1000e3c498bf987b650f87df036002b6c9bc) | 152 s, [6ba13bf0…2fd9](https://stellar.expert/explorer/testnet/tx/6ba13bf02e315e59f3b8889fa94b3bef6a958ee45525df7500a5ef50e1322fd9) | 157 s, [d47fd281…1974](https://stellar.expert/explorer/testnet/tx/d47fd281292ea2f747a52b8908bec37facacd248b9672497859d6a8f74b21974) |
| 390 | 25 s, [a0cdfd49…f6bd](https://stellar.expert/explorer/testnet/tx/a0cdfd4908950310d4ddd56e1d0a09d3b5b21f2d3eef48e297247611c09bf6bd) | 140 s, [1458300e…c874](https://stellar.expert/explorer/testnet/tx/1458300e7195fe06c78cd17e3136b212ac78186b94f3d02172f0a8c0e9ebc874) | 146 s, [96a63171…84af](https://stellar.expert/explorer/testnet/tx/96a63171072b5e3b45dced8a8b0d27f05127c40cecbb6a26c7ce2865e30b84af) | 149 s, [733b454a…f669](https://stellar.expert/explorer/testnet/tx/733b454a0b09db1e02071295b51d8460632f1b161933f5303cd5be51aa78f669) |

### A closed tab, on the live page (2026-12-24, 19:46 to 19:54 UTC)

Page and server at `f388214`. At each width somebody with a new wallet joins a practice launch, seals, closes the tab as soon as the page says so, comes back two minutes later and collects. The bidder's own account sent nothing in between. Both passed at the first try.

| Width | Sealed | Tab closed | Opened by our server | Back | Collected |
|---|---|---|---|---|---|
| 1440 | [c53c2b00…3416](https://stellar.expert/explorer/testnet/tx/c53c2b0019fa984c05172499a8b99c83acf33ff803348f8c00665f3a3f623416) | 19:49:33 | [ed5b6d39…9d5e](https://stellar.expert/explorer/testnet/tx/ed5b6d39656079b78649702c9e860a2515d6c11f7c3af5fa6886099e331a9d5e) | 19:51:33 | [2c3da89d…2e4b](https://stellar.expert/explorer/testnet/tx/2c3da89d062e09ff8cf8a0ca3830bcd003adf3db7749282e8546c25ac8112e4b) |
| 390 | [ce6ded57…3a65](https://stellar.expert/explorer/testnet/tx/ce6ded57d887dbae7b08c2a43f603b4b3f65a9f896686a33266909a821633a65) | 19:52:24 | [c5be3f85…a843](https://stellar.expert/explorer/testnet/tx/c5be3f85814013ebefc2f7218261d08b81f5505ee0ef9904cc3fe25bbc3fa843) | 19:54:24 | [82189bb2…b576](https://stellar.expert/explorer/testnet/tx/82189bb21716045f3cb55eff9e872e85b0775a8f937f053fe32b1f9db235b576) |

**A new container between sealing and the bell.** A bid was sealed ([e6948dc1…27cd](https://stellar.expert/explorer/testnet/tx/e6948dc157ff5c27cf2a307e17e15c0233082295c50849ac35553a5450c127cd)) and handed over with 57 seconds left. Two seconds later the server's container was replaced by a new one; the server didn't answer for about 6 seconds. The new one found the locked bid on the volume and opened it ([a69b66ea…3a7d](https://stellar.expert/explorer/testnet/tx/a69b66ea3bba118182c0ed292b1bb27649e1846d7549ac661d5d04f1e4343a7d)).

### A launch on the live page (2026-12-24, 16:59 to 17:06 UTC)

One practice launch at each width against https://zinuk-stellar.vercel.app at `e17da52`, each with a new wallet. The times count from the tap on "Bid in a practice launch". Making the wallet, getting its test USDC and launching the coin come first, so the whole minute is left for bidding.

| Width | Coin page | You can seal | On the clock then | Result | Collected | Transactions |
|---|---|---|---|---|---|---|
| 390 | 19.4 s | 21.7 s | 1m 00s | 101.8 s | 111.7 s | [0de34fef…87cc](https://stellar.expert/explorer/testnet/tx/0de34fefb33e8b66125989d5ecabd0cc3486e9901b3b41a12f3dccd12f9f87cc) bid → [8db4c583…739b](https://stellar.expert/explorer/testnet/tx/8db4c583f9a5c9fb31afb0d57b89d6d328a67750aa7b8953f02e0030b85e739b) collected |
| 1440 | 16.8 s | 19.1 s | 1m 00s | 99.1 s | 109.1 s | [c048f6a1…beb3](https://stellar.expert/explorer/testnet/tx/c048f6a1eabeedcbb94595d0652c6bec8f76cde9869a7353da89e8055f09beb3) bid → [3594a0ec…63e2](https://stellar.expert/explorer/testnet/tx/3594a0eca95104fd9edbb7797a452dbb70b00d68139f15d924ff93232db363e2) collected |

The corrected amount for a bid that never opened was checked there too, on [a coin](https://zinuk-stellar.vercel.app/app/coin/CBMAYVBQKCGXZT6SG645FT77RWMEF3FXYUB7VIDGDAYG2B4ZO7BUHMBN) from the run at `ee32129`: 0.297 USDC, as in [60cf8650…e03d](https://stellar.expert/explorer/testnet/tx/60cf86505aeb065c5704846771bc1e2f5570962ea235f9966d408314a7b8e03d).

### On the live page before that (2026-12-24, 00:20 to 00:29 UTC)

The same tests against https://zinuk-stellar.vercel.app at `90334f6`, each with a new wallet. All three passed at the first try. The landing, the coin, its share link (opened directly and reloaded), Startups and Tips were opened at both widths too: nothing in the browser's log, no sideways scroll.

| Run | Transactions |
|---|---|
| Launch at 1440 | [7c4e04e9…f051](https://stellar.expert/explorer/testnet/tx/7c4e04e97d3a3577bdd37e5eed47824152916bd0b21524ede0eb7ce8dcd4f051) bid → [f0088ca7…f45e](https://stellar.expert/explorer/testnet/tx/f0088ca794313749b194f5c98e8bf3984dd335b78ba5c30c566233ff6775f45e) settled at 0.0053 USDC |
| Launch at 390 | [d1f63cfc…879f](https://stellar.expert/explorer/testnet/tx/d1f63cfc116cbd20acb2963905df4dadf240de86034253e19333a32f21c5879f) bid → [f012efa6…9d01](https://stellar.expert/explorer/testnet/tx/f012efa608937e82f2c34a5ecbe77f641ae7ceee401578affa805325ad289d01) settled at 0.0038 USDC |
| A gift, claimed in a second browser | [4e066c86…127b](https://stellar.expert/explorer/testnet/tx/4e066c862bd9a0c136044b00614cf34ca541200867b3a518d16e9d51a489127b) sent → [e0991810…b4fd](https://stellar.expert/explorer/testnet/tx/e0991810281297fa19c86f3b2c90002addcfea106fd68c9cf498296d63c2b4fd) claimed |

### Send, claim, swap and tips

`apps/web/e2e/money.spec.ts`. The claim happens in a second, empty browser at 390 × 844 with Chrome's virtual passkey, not a person's phone.

390x844, [`2026-12-23T22-56-53-364Z-web-money.json`](deployments/e2e/2026-12-23T22-56-53-364Z-web-money.json)

| Step | Transaction |
|---|---|
| Swap XLM for 5 USDC | [89295408…703f](https://stellar.expert/explorer/testnet/tx/89295408febfa8175ade7065934ffebdc85810e7b616715535ba6e2186f0703f) |
| Send 1 USDC | [8d62643f…9a5c](https://stellar.expert/explorer/testnet/tx/8d62643fbcf4d5ee492f4b9ada4720ae6d957008bc465603f88612d834cc9a5c) |
| XLM into 1 USDC for a gift | [e3e868f4…7f21](https://stellar.expert/explorer/testnet/tx/e3e868f4b1e205e50282bb0f4f51eadf1a02cd26b02c990752c071e05bcf7f21) |
| Send it | [078bdb11…5543](https://stellar.expert/explorer/testnet/tx/078bdb11ec0e36f3825f089dfdc1340c606be1ee71856f8ea237e86270065543) |
| Claim it to a passkey account, fee paid for them | [4c69de9f…3410](https://stellar.expert/explorer/testnet/tx/4c69de9fb24dae2d15ed9e9a738f4c5b6378e637febe291b1f5d93623df83410) |

1440x900, [`2026-12-24T00-25-43-028Z-web-money.json`](deployments/e2e/2026-12-24T00-25-43-028Z-web-money.json)

| Step | Transaction |
|---|---|
| Swap XLM for 5 USDC | [38768ca3…d991](https://stellar.expert/explorer/testnet/tx/38768ca35992dc40228f7dc6a0064b20aa3b2d3e92d75ef57381d858c5a5d991) |
| Send 1 USDC | [4e066c86…127b](https://stellar.expert/explorer/testnet/tx/4e066c862bd9a0c136044b00614cf34ca541200867b3a518d16e9d51a489127b) |
| XLM into 1 USDC for a gift | [c76a5da0…5bd6](https://stellar.expert/explorer/testnet/tx/c76a5da0730507ae66f9d18297d1df90ad3ea374004437b980de6de4a46b5bd6) |
| Send it | [0c726769…3696](https://stellar.expert/explorer/testnet/tx/0c7267698c67dbdc68dedd2c45fa6941baed637fe9f5d50cb080730cf5503696) |
| Claim it to a passkey account, fee paid for them | [e0991810…b4fd](https://stellar.expert/explorer/testnet/tx/e0991810281297fa19c86f3b2c90002addcfea106fd68c9cf498296d63c2b4fd) |

1440x900, [`2026-12-23T22-26-18-267Z-web-tips.json`](deployments/e2e/2026-12-23T22-26-18-267Z-web-tips.json)

| Step | Transaction |
|---|---|
| Tip @testaccount.bsky.social 1 USDC | [dace0468…7702](https://stellar.expert/explorer/testnet/tx/dace0468e61d02e9e1b1fcf3747107e1d69a3150e0008aa30555c0b3ba0d7702) |
| Tip a clip 0.5 USDC | [107623ca…5e3d](https://stellar.expert/explorer/testnet/tx/107623ca82a9532c590d556e49f9b0e942daf090ff2887198089d709bccb5e3d) |

390x844, [`2026-12-23T23-02-52-891Z-web-tips.json`](deployments/e2e/2026-12-23T23-02-52-891Z-web-tips.json)

| Step | Transaction |
|---|---|
| Tip @testaccount.bsky.social 1 USDC | [4d01db4f…e321](https://stellar.expert/explorer/testnet/tx/4d01db4f01faa5977e8946d147a715c77d959286271b8bc436bfb49f2325e321) |
| Tip a clip 0.5 USDC | [efbe0fe3…33e8](https://stellar.expert/explorer/testnet/tx/efbe0fe325be8b727534d3a3d853fc196da709888fa4ef5de33eb2a16beb33e8) |

### Two raises, from start to end

`apps/web/e2e/raise.mjs` starts them in the app and comes back whenever a step is due. Each run is one browser with one wallet: the founder, who also buys tickets and votes. In the raise that launches and the one that is stopped, two sample accounts bought 5 tickets each, so that the minimum was reached. In the launched one the browser was closed when its private bid should have been opened: the page said so, and those 10 USDC came back.

**Released step by step, then launched** (raise #10, 1440x900 dark, [`2026-12-23T22-45-13-200Z-web-raise-launch.json`](deployments/e2e/2026-12-23T22-45-13-200Z-web-raise-launch.json))

| Step | Transaction |
|---|---|
| Seal a private bid | [ade59212…fe67](https://stellar.expert/explorer/testnet/tx/ade592123c82b896f0c476a55aed5b6e475ae2c734d89860bafcdf48b4bbfe67) |
| Enter the public round with 5 tickets | [c153ac96…6f84](https://stellar.expert/explorer/testnet/tx/c153ac961b221808db4f2b8b536fdfba2da7de77c25c8e139ca3d070b36b6f84) |
| Bring the drand round on chain | [930953a5…00f3](https://stellar.expert/explorer/testnet/tx/930953a5f75ce05ab1c5a73ea1677a4d15f065ba9acafc688b9ebca016c600f3) |
| Draw the lottery | [65f39fad…a1a8](https://stellar.expert/explorer/testnet/tx/65f39fad2939992183eb5ee18af4cae4252b8e9b86c17c230aa4ab586480a1a8) |
| Claim the tokens | [d6e87c2a…feee](https://stellar.expert/explorer/testnet/tx/d6e87c2adbb348e11d8f1c608eef9eef90ed8294a3c306c95bccbd8c9d0ffeee) |
| Claim the milestone | [c748eb9c…5355](https://stellar.expert/explorer/testnet/tx/c748eb9c484e8bfd52a2e7ec8cec862712cca6711b8be6d1b3acc26942bd5355) |
| Release the milestone | [909d5cb2…35e1](https://stellar.expert/explorer/testnet/tx/909d5cb271e62bee8eb182821b8de935a22a6dff37bf723dd617ad49fc0435e1) |
| Claim the milestone | [ea01f98b…677e](https://stellar.expert/explorer/testnet/tx/ea01f98bf61206a03780ef1a4254197ddd087eb3027824aa9395a6e76072677e) |
| Release the milestone | [3ab2fe80…ecc6](https://stellar.expert/explorer/testnet/tx/3ab2fe80df7acf89353734e4bf882dc69f04d395a9cc81228e4e69fcdfa0ecc6) |
| Launch: unfreeze every holder | [e24ddbbc…7478](https://stellar.expert/explorer/testnet/tx/e24ddbbc1955c134f0a83c837adf563b89fdddacb2f7739a6b4f104e0f6c7478) |

**Stopped by a veto, and paid back** (raise #9, 390x844 light, [`2026-12-23T22-17-51-854Z-web-raise-veto.json`](deployments/e2e/2026-12-23T22-17-51-854Z-web-raise-veto.json))

| Step | Transaction |
|---|---|
| Seal a private bid | [587db1d2…2bc3](https://stellar.expert/explorer/testnet/tx/587db1d2a5a8af7d18364eddb6a657b76528af7a5a34a1e6b3c67333541b2bc3) |
| The page opens the private bid | [729762fa…582a](https://stellar.expert/explorer/testnet/tx/729762fafc36eb088e23b866000fdc09cb6f52284aa84d2c751968cd54ad582a) |
| Enter the public round with 5 tickets | [f6575c0e…0aee](https://stellar.expert/explorer/testnet/tx/f6575c0e7013a2275e18a84b093d7a35834d42090bfa5281112689da0ded0aee) |
| Bring the drand round on chain | [bcd96e1a…7363](https://stellar.expert/explorer/testnet/tx/bcd96e1a5388f2d4e259fa19de70f74ee20061ca2647ca393a30f0e253997363) |
| Draw the lottery | [22cf369d…acf0](https://stellar.expert/explorer/testnet/tx/22cf369d75599a25ea3feedc8361fa118c0a23a27ea222de5806f4cc3f0aacf0) |
| Claim the tokens | [24c1a99b…8382](https://stellar.expert/explorer/testnet/tx/24c1a99bfcffd67b686da705dbaf78b505572ee076cce2ec57d602eaf6158382) |
| Claim the milestone | [a6a3a6da…e167](https://stellar.expert/explorer/testnet/tx/a6a3a6daa946621c6caa77f31e14cb19d7380c436c4a7622fd6363a4e079e167) |
| Veto the milestone | [4c8a26f4…f379](https://stellar.expert/explorer/testnet/tx/4c8a26f451c0fc8f319a0ed9e103f01d788d5fc3bfce0e4ffbeb250d6f61f379) |
| Take the locked share back | [3331c7d7…0ee8](https://stellar.expert/explorer/testnet/tx/3331c7d777a85a3819b9884cdca97b46e314f35c91aa50012c8cbf75e1cc0ee8) |

**Below its minimum, and refunded** (raise #8, 1440x900 dark, [`2026-12-23T22-14-46-803Z-web-raise-refund.json`](deployments/e2e/2026-12-23T22-14-46-803Z-web-raise-refund.json))

| Step | Transaction |
|---|---|
| Seal a private bid | [891e9c41…2660](https://stellar.expert/explorer/testnet/tx/891e9c41666c9cc58751ca4783db7044ef28f7dde3c7e2f87ec6965aeab52660) |
| The page opens the private bid | [204a9066…17bb](https://stellar.expert/explorer/testnet/tx/204a906604bb7f95e42c42953fc5b6d13309dce3412b4934af1d40b736f117bb) |
| Bring the drand round on chain | [185b14d7…a6da](https://stellar.expert/explorer/testnet/tx/185b14d7ba4c46f7b6e716da6fd1662e64fddaead2c440b517e5d0eb22e4a6da) |
| Draw the lottery | [0b0b7f6b…15ab](https://stellar.expert/explorer/testnet/tx/0b0b7f6bf335105dbb35be3573cdb6d1cfc390e1002db8c45de6e0f09b6215ab) |
| Claim the refund | [29e63c96…34fa](https://stellar.expert/explorer/testnet/tx/29e63c96d342596c084090c2248eeb2acc2cec1c943c98241d7e8689f11e34fa) |

## When testnet storage got expensive (2026-12-22)

Testnet's contract storage went past its 7.00 GB target that morning (UTC), and rent rose more than 20 times within hours. Whoever writes a new entry pays its rent up front, so a coin launch went from 1.5 XLM to 44.3 (`d0cd56f35e9225f552b2a8c1c569bdb5e8efbdb5ec0278736af03183a2bf8e79`). What changed:

- Every contract call is simulated first and its network cost shown before the wallet signs: a sheet to approve from 1 XLM up, one line below that. On the phone app it is a row on the approval sheet every call already has.
- Each call sets 20 XLM aside for rent that moves before the ledger. What isn't used comes back.
- One retry, only when the network says the refundable fee ran out. `fee-retry.test.ts` makes that happen on testnet by setting too little aside: `b051ea4cf0c37e3ed94154c78b4f4af3f8cb8e1cdbfc1b96915123d18b41a8a7` was refused, and `c990cdf34b8a32f1b3ebd19318c0983210a4dc47c9700e7c0159a8769a384dcb` landed by itself.
- A transaction's own fee field stops at 429.5 XLM. A call that needs more goes inside a fee bump, signed by the same key. `fee-limit.test.ts` sends one just under (`5ebe89f0ee7657d8205576cdb8f9916c30f91c3c9c01d3bfd3d23e1654fb49e3`) and one just over (`6e572a0d874c541b539c0f2597e66b38d7ccd479cdcde810e9d3160ddcc353c5`).
- Opening a raise passed that limit in the afternoon: it had to offer 480.3 XLM and was charged 417.6 (`fdb95783d7851e5885b8d110809f000449d9f7b158b80ae816ac4c55933c0e84`).

`pnpm --filter @zinuk/sdk exec tsx --conditions=source scripts/fees-testnet.ts` prints today's cost of each call. It only simulates.

## A whole launch, alone, on a fresh clone (2026-12-22, under the old name)

`git clone`, `pnpm install`, `pnpm start`, then Chrome with an empty profile and no keys. Times are from the press on **Start an opening**.

| Run | Bid sealed | Settled | Refund collected | Coin |
|---|---|---|---|---|
| 1440 × 900 | 36.9 s | 96.4 s | 107.6 s | `CAIYPWIYMAMX4L6HU5JU6JVNURX3FW45HFTWY5VZSSNJQ5B6MH4FQUSD` |
| 390 × 844 | 15.0 s | 78.6 s | 88.4 s | `CA5S3J3FBJN33S3YLPT6VW3FL5Y6BUCS46NSOMJLBIXMAGXXL6OMGSAU` |

What testing on fresh clones found, and what changed:

- **A bid could fail when others bid in the same ledger.** Every bid makes the coin's bidder list 44 bytes longer, and a transaction declares how much it will write. Bids simulated together failed with `resource_limit_exceeded` for everyone but the first to land; on one run the visitor's bid never got in. Bids now declare room for 64 more entries, for wallets and for passkey accounts. Six fresh accounts bidding at once now all land on the first try, and the same test fails without the change.
- **A launch could vanish on a new wallet.** The app let you post while the wallet was still buying its test USDC. Both transactions took the same sequence number, so the network dropped one and the page waited a minute to say so (3 out of 3 tries). Sends from one account now queue.
- **A sample showed up twice in the feed.** Coins are public on testnet, so once someone posted one of our clips from their own copy, every fresh clone matched that coin to the sample as well. Such coins now sit behind a switch on the Trade page.
- **A Horizon timeout stopped wallet setup.** The public server sometimes answers 504 without saying whether the payment landed. The SDK now looks the transaction up and sends the same signed bytes again, so it is paid exactly once. The tests put a proxy in front of the real Horizon that spoils its first answer.
- **`pnpm install` failed on every machine but one.** A committed `.npmrc` pointed pnpm at a folder on one Mac's disk. It is gone, and CI installs from the lockfile on Linux.
- **Selling coins won in an opening was refused.** The curve only buys back coins it sold. The Sell tab now offers the floor for the rest.

## Scripted testnet runs (2026-12-17)

Each run uses fresh friendbot accounts that buy test USDC with XLM on the testnet DEX (a real path payment), then drives the flow. Full transaction lists:

| Flow | File | Transactions | Ends with |
|---|---|---|---|
| Moment coin | `deployments/e2e/2026-12-17T14-30-32-023Z-coins.json` | 15 | clearing price 0.002 USDC, 205 coins out, curve trades, floor redeem |
| Money home + passkey | `deployments/e2e/2026-12-17T14-35-01-833Z-gifts.json` | 9 | gift #4 claimed by passkey account `CAQ66GTL…7GQJ`, which then spends with a WebAuthn signature |
| Bluesky tips | `deployments/e2e/2026-12-17T14-29-25-111Z-kol.json` | 6 | test DID bound on chain and paid; real `@bsky.app` proof passes every check and stops at `NoClaimText` |
| Launchpad | `deployments/e2e/2026-12-17T14-34-15-770Z-raise.json` | 25 | raise #1 Launched, SAFT unfrozen and listed on the DEX |
| MCP agent pays a creator | `deployments/e2e/2026-12-17T15-36-37-332Z-mcp.json` | 2 | the stdio `juno-mcp` binary tipped `@bsky.app` 1 USDC; waiting tips went 1 → 2 |
| SEP-45 + SEP-24 cash-out spike | `deployments/testnet-runs.jsonl` (lines 84–86) | 3 | passkey-authenticated SEP-45 token, interactive SEP-24 withdrawal started (KYC page is the user's) |

Key transactions (every step is in [docs/TESTNET.md](docs/TESTNET.md)):

- Coin settled at one price: [80487d5a…fcc6](https://stellar.expert/explorer/testnet/tx/80487d5a81f1cb3d819881e8908862ff886f992639f8c21ae493233a1e47fcc6)
- Gift claimed into a passkey account: [644fb26e…d9aa](https://stellar.expert/explorer/testnet/tx/644fb26edf1ca797f399a12d28cfc95230bc27359059c245ad90ee8895d4d9aa)
- ATProto proof bound on chain: [e982623b…3552](https://stellar.expert/explorer/testnet/tx/e982623b948486e0db551ab5af7cb183e7780d62a2e7445ad087dde5c8c93552)
- drand round verified, lottery drawn: [b8476213…8e27](https://stellar.expert/explorer/testnet/tx/b847621345f43dcd8a38bd3b8f821e87b2f1a43020f9cea116427da8f32e8e27)
- MCP agent tip: [134759df…eb1a](https://stellar.expert/explorer/testnet/tx/134759df3b7c6eca658aa96e3804802fa9c580e80dad095b913353c35085eb1a)

## Phone app in Chrome

The app isn't released, and the page doesn't link to it. Since the contracts were replaced on Dec 23 it was only type-checked; the runs below used the earlier ones.

### Earlier runs (2026-12-17 and 22, under the old name)

On 2026-12-22 all 8 passed, over two rounds.

- Round 1: 5 passed. Two looked for a button by a name the app doesn't use, and one needed a post with a reply thread in the feed. The sample captions are signed posts now, so there is one.
- Round 2, after the sending code changed: 7 passed. The money flow at 1440 stopped when Bluesky's public server briefly answered 400 for `@bsky.app`. The API now asks Bluesky's second server too, and that flow then passed on a fresh clone.

Transaction files: `2026-12-22T01-*` and `2026-12-22T02-*` in `deployments/e2e/`.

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
- **"Cannot read properties of undefined (reading 'type')" when two raises started together.** Root cause: the launchpad numbers raises from a counter in instance storage. Two `create` calls simulated in the same ledger both plan to write raise #N; the second to land writes #N+1, outside its footprint, and fails on chain, and parsing that failed result threw the error above. The factory (coin index), gifts (gift id) and kol (tip id) work the same way, and parallel launches and tips failed for the same reason. `ContractHandle.write` now checks the on-chain status first: `launch`, `send`, `create` and `tip` simulate, sign and send again, up to three times ([how that is tested](#people-who-press-at-the-same-moment)), and any other call that fails on chain says so in plain words. (A contract-side fix, such as per-caller ids, would need a redeploy.)
- **"That step isn't open right now" on opening a private bid.** The page used the wall clock, and the ledger's close time trails it by seconds. The raise page now runs 8 s behind, and demo raises give 90 s (was 30 s) to open bids.
- **tx_bad_seq on a gift claim** when two claims ran together: every sponsored call is sourced from the one sponsor account. The API now sends sponsored transactions one at a time.

Other notes: the money flow's claim uses Chrome's virtual WebAuthn authenticator (CDP), not a person's phone; the photo and clip are files generated locally for the test and labelled TEST FILE on the image itself.

## Claude Haiku captions (live)

`POST /api/moments/write` with one JPEG frame (one of Juno's own illustrations, labelled as a test frame in the note) returned, from `claude-haiku-5-5`:

```json
{"title":"Video Sent Home Illustration","caption":"A test frame for a short clip, drawn in Juno's own illustration style.","tags":["test","illustration","video","juno"],"ticker":"JUNO"}
```

Without a key the endpoint answers 503 "Setup required" and the post screen lets you write the words yourself.

## Pages

Two checks look at every page:

- `opening.spec.ts` opens 11 pages at both widths: real data, no sideways scroll, no text under 13 px, no error on the page.
- Before every hand-in we open 13 pages at 1440 × 900 and 390 × 844, night and morning (52 pictures), and measure words, contrast, type size and errors in the browser's log. On Dec 23 this found a headline and a name with too little contrast, our own test coin at the top of Trade, and a request for an account that no longer exists. All three are fixed. In the last round one call to testnet was refused by its public server; the page asked again and showed its data.

## Not covered

- A clip recorded on a real camera (needs a person). The upload path runs with a generated test clip.
- Taking back a gift nobody claimed, from the page: the shortest expiry is a day. The contract test covers it.
- Cashing out at the test anchor beyond opening its page, whose form is the user's to fill.
- **A claim by a real Bluesky account.** Proven: the real `@bsky.app` proof passes every signature and hash check on chain, and stops at `NoClaimText` because that post names no address. Proven with our own test identity: the whole way, from the tip to the money. Not done yet: a person who posts the line from their own account and gets paid. It needs one post.
- Native iOS and Android builds of the phone app (configured, not built or run here).
- The phone app on the contracts of Dec 23 (see above).