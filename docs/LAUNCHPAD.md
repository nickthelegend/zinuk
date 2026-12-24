# How a raise works

A startup raise whose money unlocks step by step: the pre-sale token is a real Stellar asset frozen until launch, private amounts stay hidden until close, the public lottery uses a drand round checked on chain, and each milestone's money can be stopped by a holder veto.

Contract: `contracts/raise` (deployed as [`CB55HOQZ…D2B2`](https://stellar.expert/explorer/testnet/contract/CB55HOQZO3IJY42GXEBBNMDC5LIESKFAHTJ5VAZIX53MZWTVURWED2B2)). Randomness: Lathra's drand quicknet beacon [`CDZBPWVZ…3ZD7`](https://stellar.expert/explorer/testnet/contract/CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7).

## Coin openings and raises have a fixed number of places

One Stellar transaction settles a whole coin opening, and one unfreezes every holder of a raise. So a coin opening takes 64 bids and a raise takes 64 investors, first come, first served. "Highest bids win, not fastest" holds among the bids that got a place: no later bid pushes one out, because a bid could then be thrown out in the last second with no time to answer. The app shows how many places are taken before anybody signs, and says so when all are.

You never pay more than your bid. The price can rise up to it, and a coin's creator may bid like anybody else. So bid what a coin is worth to you, not what you hope it will cost.

You may close the page after sealing. Your browser locks the bid to the first drand round at least 3 seconds after bidding ends and hands it to our server, which opens it then and can't read it before ([SECURITY.md](../SECURITY.md#bids-that-open-by-themselves)). If the server can't be reached, the page says before the end that you have to stay. This is for coins; a private bid in a raise opens from the browser that sealed it.

A coin bid that nobody opens in time gets its deposit back less 1%. That 1% goes into the coin's floor, which belongs to the holders, not to the creator. (If nobody won a coin there are no holders, and it goes to the creator.)

## 1. The SAFT is a frozen classic asset

The founder (in the app: one button, four transactions):

1. creates an issuer account with `AUTH_REVOCABLE`,
2. deploys the asset's Stellar Asset Contract (SAC),
3. hands the token over with `take_token`: the launchpad makes itself the SAC admin and remembers for which founder, so nobody else can open a raise with that token,
4. sets the issuer's master weight to 0. From then on the issuer can't sign anything: nobody, the founder included, can change the token's rules.

The contract can't see step 4, and the lock alone isn't enough: an open sell offer of the issuer, or an allowance it gave before, still makes new tokens afterwards. A founder who opens a raise without our app could use that. So the app looks on Stellar before it shows a raise:

- the issuer is locked, holds nothing open (no offer, no trustline), and its token can be frozen,
- the issuer never gave anybody an allowance, as far back as Stellar's RPC keeps events, which is about a week,
- there are no more tokens than the raise has made. This is asked on every look and once more right before you pay,
- the money is Circle's testnet USDC.

A raise that fails isn't in the list, and its page says why and takes no money. An allowance older than a week shows only when somebody uses it, because then there are too many tokens.

**The money never waits for the token.** `claim` pays back what wasn't accepted first. If the token can't arrive, because you haven't added it to your account or the founder broke it, you claim it again later, after the launch at the latest.

The launchpad mints every SAFT itself and freezes each holder (`set_authorized(false)`) in the same call. A frozen SAFT can't be sent or sold. At `launch` one call re-authorizes every holder at once, so nobody can sell before the others, and the SAFT trades on Stellar's DEX. Who claims after the launch gets theirs unfrozen. A token belongs to one raise: a second raise with the same one is refused. On the earlier contract a SAFT was listed for USDC right after its launch ([6b32b9dd…f377](https://stellar.expert/explorer/testnet/tx/6b32b9dde82865a386bd6eceec1b257aca734d157fac8947092c95bc2c03f377)).

## 2. Private round: hidden until close

Allowlisted addresses commit `sha256(investor XDR ‖ amount ‖ salt)` plus an escrow. The web app escrows the **full private cap** for every bid (rounded up to the lot), so the deposit says nothing about the size. Amounts open in the reveal window, between the private round's close and the public sale's start: at least a minute in a demo raise and an hour in a real one. The app opens yours by itself while its page is open; a bid that doesn't match its hash or exceeds its escrow is rejected. Unfilled escrow comes back at claim.

What this hides and what it doesn't: nobody can size their bid against anyone else's before close. After close the opened amounts are public. The UI labels the round "hidden until close", not "private".

**Why not OZ Confidential Token:** we evaluated it first. A contract can receive a confidential balance but can't spend it without an off-chain secret key, so the raise contract couldn't hold tickets and pay refunds trustlessly. Commit-reveal needs no trusted key holder.

## 3. Public sale and the drand lottery

Buyers pay `ticket_size` per ticket, up to `max_tickets`. The drand quicknet round is **fixed when the raise is created** and must come after the public sale ends, so nobody (founder included) knows it while tickets are sold.

`draw` reads that round's randomness from the beacon, which only stores a round after verifying drand's BLS12-381 signature. Private tickets fill first, in commit order, up to the private cap. Then a Fisher–Yates shuffle seeded by `sha256(randomness ‖ i)` orders the public entries, and whole tickets fill until the hard cap. Anyone can submit the round to the beacon and anyone can call `draw`.

## 4. Anti-rug: milestones and the holder veto

Raised USDC stays in the contract. The founder lists milestones (percent of the raise each) at creation.

- `claim_milestone(i, evidence)` opens a veto window (`veto_secs`).
- During the window, holders call `veto`. The weight is what the raise sold them, claimed or not, so tokens from elsewhere don't count and nobody votes twice.
- If vetoes reach `veto_bps` of all SAFT (30% in the app, never more than half), releases stop for good and the locked USDC plus the founder's refund bonus go back to holders pro rata (`refund_vetoed`).
- Otherwise anyone can `release` the milestone after the window. If the founder's account can't take the money (they closed their USDC line, say), the release and the launch still go through: the money is owed to them, and `pay_founder` sends it once the account can take it.
- A founder who stops: 90 days after the draw or the last release, holders may veto the next milestone although it was never claimed. After 360 days a single holder's vote is enough, also from somebody who voted before. Otherwise a large holder who lost their key would lock everybody's money in together with the founder. The other side of it: a founder who needs a year for one step can be stopped by any holder, so steps should be shorter than that.
- A founder who never launches: seven days after the last window anyone may call `launch`. The bonus still goes to the founder.
- If that one big transaction should ever stop fitting, because the network changed its limits, say: 30 days later anyone may call `launch_one_by_one`. It ends the raise without unfreezing anybody, and `unfreeze` frees each holder in a transaction of their own.

**Production vs demo.** `PROD_VETO_SECS` is 72 hours. A raise may use a shorter window only with `demo: true`, which the contract stores and the app shows as a "Demo" label. Raises started in the app are demo raises (3 minutes per step), so that a whole raise fits in one sitting.

## 5. Refund bonus

The founder deposits `refund_bonus` at creation. If the minimum (`soft_cap`) isn't reached, every investor gets their full escrow back. The bonus is shared by those whose money was at risk, in proportion to it: opened private bids, as far as the private cap would have taken them, and public tickets. A bid that stayed sealed gets its deposit back and nothing more. If the raise launches, or nobody took part, the bonus returns to the founder. On the earlier contract, raise #2 on testnet took the failed path from the web app (draw [8e139401…9a03](https://stellar.expert/explorer/testnet/tx/8e13940128f09b658700cf6f202e56d9e82b2996ef3ef539633c0b9939c29a03), refund [6b9e0ff4…f2b9](https://stellar.expert/explorer/testnet/tx/6b9e0ff447b89918ca1fc7a09c0a16fdf3dfdcb1a2b2b2e1a6f4eae5b544f2b9)).

## 6. A sample that a visitor stops

**Launches → Startups → Put in 2 test dollars** opens an ordinary raise on this contract for one visitor, with the shortest times a demo raise may have. Our server plays the founder and two investors, and the page says that the founder is ours. Everything the visitor does is signed in their own browser.

| About | What happens |
|---|---|
| 0 s | Our founder opens the raise: 4 USDC at most, two steps of 50%, 30% of the tokens can stop one |
| 10 s | The visitor pays 2 USDC into the private round; the public sale can't start before a minute has passed after it |
| 40 s | The visitor's browser opens the bid |
| 95 s | Our two investors buy tickets for 0.2 USDC each, so little that the visitor alone can stop the founder |
| 120 s | The drand number is out, the raise is drawn |
| 130 s | The founder claims the first step with the words "Almost done. Trust me." Nothing is done. |
| then | The visitor presses **Stop it** and takes the 2 USDC back. Our investors take theirs. |

A visitor who closes the tab before the bid is open can collect the 2 USDC again after the draw, because then nobody else buys and the raise misses its minimum. Whoever leaves later can come back and stop the founder for 24 hours. After that anyone could release the first half to the founder, as in any raise: that is what the time for a veto means.

## Limits

- At most 64 investors in one raise, because one Stellar transaction has to unfreeze them all, and 8 milestones. Measured with every place taken, the longest texts and a twelve-letter token: the launch writes 13.7 of the 16.4 KB of events a transaction may have, and touches 138 of 400 ledger entries; the draw writes 65 of 200 entries and 34.9 of 132 KB. With 100 investors, the limit until Dec 23 2026, the launch would have written 16.8 KB, and no raise that full could ever have launched.
- A sale lasts 90 days at most and a veto window 30 days. If nobody has drawn 30 days after the lottery's drand round, anyone can call the raise off (`cancel`): every deposit comes back, and the bonus goes back to the founder. Nobody can bring that about alone. The round is public, the beacon takes it from anyone and keeps no owner, and `draw` asks for nobody's signature, so whoever would lose by a call-off can draw. After a draw a raise can't be called off, and after a call-off it can't be drawn.
- **A founder can buy their own tokens under other names.** With enough of them, the others can't reach the veto. No vote weighed by tokens can prevent that, and nobody can tell from the chain.
- `create` refuses numbers that could lock or cheat somebody later: a ticket that buys less than 0.001 token, a minimum closer than one ticket to the maximum, a minimum that one ticket in every place doesn't reach, a price that makes more tokens than a Stellar balance can hold, a token that can't be frozen.
- A raise that runs longer than 120 days without anybody touching it has its positions archived by the network. They come back by themselves for a claim or a veto; before a launch with many holders anyone can restore them in several transactions.
- The shuffle takes `x % i` from 32 random bits, a bias below 1 in 60 million for 64 entries.
- The veto relies on holders paying attention inside the window; the app shows the window and the current veto share on each milestone.
