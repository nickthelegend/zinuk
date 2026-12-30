# Security

Zinuk is a hackathon build on **testnet only**. It has not been audited. Don't point it at mainnet or real money.

Report a problem by opening an issue on the repository. Please don't post a working exploit against a live deployment in public.

## Keys and secrets

| Secret | Where it lives | Notes |
|---|---|---|
| Web wallet key | the browser's `localStorage` (`juno.wallet.v1`) | Testnet only, and every screen that shows the wallet says so. "Remove wallet from this browser" deletes it. |
| Passkey | the device's authenticator | The smart account (`contracts/account`) only accepts a WebAuthn assertion with user presence for a registered P-256 key. Keys can be added, never all removed. |
| Gift link key | after `#k=` in the link | The fragment never reaches a server. The key signs `(gift id, recipient account)`, so a copied claim can't be redirected to another account; the key is single-use. Anyone who has the link can claim first, which the send screen says. |
| Fee sponsor | `.secrets/sponsor.json` (gitignored, mode 600) or `ZINUK_SPONSOR_SECRET` | A friendbot-funded testnet account the API uses to pay fees for passkey accounts. |
| Sample bidders | `.secrets/house.json` (gitignored, mode 600), made on first start | Five testnet accounts your copy of the API runs so one person can finish an opening. Your bid's amount, price and salt leave your browser only locked ([below](#bids-that-open-by-themselves)), so neither they nor the API can read them early. |
| Founders and investors of the sample startup | made from the same seed | Nine testnet accounts with friendbot money. The founders can only do what any founder can: ask for a step's money, and wait whether somebody stops them. |
| Accounts that open bids | made from the same seed | Eight testnet accounts with friendbot money. They pay for `reveal` and can do nothing with a bid but open it as it was sealed. |
| Anthropic key | `ANTHROPIC_API_KEY` or `~/.config/grokbot/anthropic.env` | Read by the API only; never logged or returned. Missing key → "Setup required". |
| MCP agent key | `ZINUK_AGENT_SECRET` in the MCP server's environment | Never returned or logged. A test checks that a malformed value isn't echoed back. Missing key → "Setup required", nothing sent. |

## What each contract defends against

Each attack with the contract's answer, its test and a failed transaction on testnet: [docs/ATTACKS.md](docs/ATTACKS.md). `pnpm attacks` runs them again.

**Coin (sealed-bid opening).**
- A bid is `sha256(bidder XDR ‖ amount ‖ max price ‖ salt)`, so copying someone's commitment doesn't let you reveal it.
- Escrow is posted in fixed lots, so the deposit doesn't give the bid away.
- Commits after the window, early reveals and curve buys before settlement are refused (snipe tests in `contracts/coin/src/test.rs`).
- An unopened bid loses 1%, and that goes to the holders' floor. It must not go to the creator: a creator who bids from many addresses and opens only the most useful bid would get the 1% back.
- `settle` publishes one event for everybody. With one event for each winner it went past the network's 16 KB of events with 55 winners, and an opening that can't settle keeps every escrow. A test runs a full book of 64 against testnet's limits.
- A coin settles before the reveal window ends only when every bid is open, so nobody can cut a bidder out by settling early.
- Curve buys round up and sells round down, so a buy/sell round trip can't profit. A sell never pays below the floor.
- **The floor can't be drained.** A buy pays into the floor a fifth of the curve price, and never less than the share of the floor those coins could take out at once. A sale takes the curve price from the curve's own reserve and only the rest from the floor. So no call lowers the floor per coin, and somebody who comes with no coins and leaves with none can't take anything along, as long as nobody else trades in between.
- Don't simplify that to "a fifth, or the share minus the curve price". We tried it on paper: in 60,000 random runs of a copy of the maths it lost up to 28 USDC to one attacker, because it judges a block of coins by its average while each coin leaves by the better exit. With the rule above no run paid. The contract's own random test also checks after every step that the USDC it holds is exactly floor + curve reserve + creator's earnings + refunds not collected.
- Nothing is left behind: money kept for coins that no longer exist moves to the floor, and when the last coin goes, what is left goes to the creator.
- The Bluesky mark on a coin needs the creator's signature and the Kol contract that the factory set at launch.
- Texts have a longest length, so nobody can make an entry too big to be changed again. Slugs are capital letters, digits and dashes only, so nobody can copy a name with an invisible sign or a letter from another alphabet. O and 0 still look alike.

**Gifts.** Claims need the link key's ed25519 signature over the recipient; double claims and claims after expiry are refused; an expired gift can only go back to its sender.

**Kol (Bluesky).**
- `bind` verifies the DID's PLC operation log from genesis (the DID is the hash of the genesis op), every rotation-key signature, the repo's signed commit and the MST path to a post whose own text names the address. A link card inside the post doesn't count: its words come from somebody else's web page.
- A binding moves only with a newer post in a newer commit. Without that, an old claim post that is still up would take the account back. Times more than 10 minutes ahead of the ledger are refused.
- Tips are USDC only, from 0.10 up. A claim names the tips it wants, at most 30 at a time, so worthless or countless tips can't keep a real one from being paid.
- Only `did:plc` is supported. Tampered logs, commits and records are rejected (tests).
- Anyone may submit a proof; it can only bind the DID to the address written in the post.
- Trust assumption: whoever controls the DID's keys controls the claim. That's the same trust Bluesky itself relies on.
- Unclaimed tips go back to the tipper after 30 days; anyone can call `refund`.

**Raise.**
- **The money never waits for the token.** `claim` pays back what wasn't accepted first, once. A founder who breaks the token after the draw, by switching freezing off or closing the issuer's account, holds up the token and nobody's USDC, also after a veto. Before the launch nobody gets a token that can't be frozen; after it, whoever is still waiting can claim theirs. The closed account is tested on testnet, because the contract's test environment can't close one: the founder closed the issuer ([7b11dbfd…a458](https://stellar.expert/explorer/testnet/tx/7b11dbfded4d86913ef7a32365e8a11f9f93e8034100f183b7c1f505df9aa458)), everybody's leftover money came back ([3075d732…adc2](https://stellar.expert/explorer/testnet/tx/3075d7327e8c5da1b846a242f96b0e6f85e404cc36b4eca772aec9fac2eaadc2)), and one investor stopped the raise and all took the rest ([8c720f97…0b61](https://stellar.expert/explorer/testnet/tx/8c720f977f365491570c6ccb8cdab70c9bd83fb8df30027a58c74678d88f0b61)).
- A token is handed over with `take_token`, signed by whoever runs it, for one founder. Only that founder can open a raise with it, so nobody can step in between and raise money under a startup's real token. Only a Stellar asset's own contract is taken, as the token and as the money: a contract somebody wrote themselves could use up a transaction's whole budget, and then no claim would ever go through.
- A token belongs to one raise for good. "Only the contract mints" was true before as well, and not enough: until Dec 23 2026 anybody could open a second raise with another startup's token and have it minted for next to nothing. `create` now refuses a token that already has a raise.
- The veto weighs what the raise sold a holder, not what lies in their wallet, so tokens from anywhere else have no vote.
- Tokens are frozen until `launch`. Who claims later gets them unfrozen.
- A ticket buys at least 0.001 token, and a private bid that buys nothing is refused. Otherwise somebody would pay, get nothing and have no vote.
- Taking every place with one small ticket each can't make a raise fail: `create` only accepts numbers where that already reaches the minimum.
- A full raise fits into one transaction with room to spare, for the draw and for the launch. A test runs both with every place taken and the longest texts, against the network's limits. (With 100 places, the limit until Dec 23 2026, the launch would never have gone through.) One holder whose token can't be unfrozen doesn't stop the others, and neither does a founder who can't be paid: a milestone's money or the bonus is then owed to them, and can be fetched later.
- Every deposit has a way out, but not always a quick one. If a draw doesn't come for 30 days, anyone can call the raise off. If a founder stops, holders can stop the raise and get the rest back: 90 days after the last step with enough votes, and after 360 days with the vote of any one holder. If all holders are gone, the money stays. If a founder never launches, anyone can, seven days after the last window. If that one big transaction should ever stop fitting, because the network changed its limits, say, then 30 days later anyone can end the raise with `launch_one_by_one`, and every holder is unfrozen in a transaction of their own.
- The bonus of a missed minimum goes to those whose money was at risk: opened bids as far as the private cap would have taken them, and tickets. Never a bid that stayed sealed.
- The drand round is fixed at creation, must come after the sale and is BLS-verified by the beacon.
- A veto never needs more than half the tokens. If it could need all of them, a founder's friend with one ticket would switch it off.
- Between the private round and the public sale there is time to open a bid: at least a minute in a demo, an hour otherwise. Without it a sealed bid could never have been opened.
- Veto windows shorter than 72 h are refused unless the raise is flagged `demo`, and the app shows that flag.
- Each attack above is a test in `contracts/raise/src/test/attacks.rs`. 20 of those tests failed against the contract that was on testnet until Dec 23 2026, 7 more against the first draft of the new one, and 4 more against the second.

**What the raise contract can't see: who else can make tokens.** Our app locks the issuer; the contract can't demand that. And a lock isn't the end of it: an issuer's open sell offer, or an allowance it signed before, still makes new tokens that aren't frozen. So before the app lists a raise it looks on Stellar itself (`packages/sdk/src/raise-check.ts`): the issuer has master weight 0, no other signer and nothing open, it never gave an allowance, freezing is switched on, and the money is Circle's testnet USDC. Whether there are more tokens than the raise has made is asked on every look and again right before a payment. A raise that fails isn't in the list, and its page says why and takes no money.

What stays: Stellar's RPC keeps events for about a week, so an allowance older than that is only seen once it is used, through the number of tokens. We also haven't tested whether Horizon still counts tokens that lay untouched in a contract for months, until its entry was archived. By the time either shows, somebody may have paid. The money itself stays in the contract, and holders can stop it.

What nobody can check: a founder can buy their own tokens under other names, and with enough of them the others can't reach the veto. No vote by tokens prevents that. And because a veto pays the founder's bonus out, holders gain a little by using it. Both follow from letting the money vote. See [docs/LAUNCHPAD.md](docs/LAUNCHPAD.md) for the numbers.

**Account.**
- The WebAuthn check requires the challenge to be the Soroban auth payload and the user-presence flag to be set.
- The signature is verified with Soroban's secp256r1 host function. (The check is reused from Pitayon.)

## Bids that open by themselves

A bidder may close the tab. The browser locks amount, top price and secret to a round of drand's `quicknet` and hands the locked text to our server, which opens the bid when that round comes. Until then the text can't be read, not even by us: its key is drand's signature of that round, and nobody has it before. We wrote no cryptography for this. The locking is [tlock-js](https://github.com/drand/tlock-js) 0.9.0, made by drand's own team ([audited by Kudelski](https://kudelskisecurity.com/research/audit-of-drand-timelock-encryption) in March 2023, at an earlier version). Stelvin and SealMarket had sealed bids that open by themselves before us.

**What you trust:**

- **drand's members.** If enough of them worked together, they could make a signature early. With our copy of the locked text the bid could then be read before the end.
- **That our server wakes up.** If it is down from the end of bidding until the end of the opening time, your bid opens only if your browser comes back, and otherwise it loses 1%. If only testnet is out of reach, the server tries on until the opening time is over. The page says "You can close this tab" only while the server names the very text it was sent, has an account with money, and drand is on time. It asks again until the tab closes; what happens after that, it can't tell you.

**The round is the first one at least 3 seconds after bidding ends**, so 3 to 6 seconds after. A bid counts by the ledger's time, the lock goes by the real clock, and a ledger is finished a little after its own time. If one from before the end came later than the bell, we could read the locked bids and still place one. So we measured 300 ledgers in a row (Dec 24 2026, 6420217 to 6420516): Horizon showed them 0.87 seconds after their own time, 1.42 at most; Stellar's RPC server 1.88, 3.19 at most, with up to a quarter of a second of our own asking in it. A bid also has to be sent before its ledger is put together. If testnet ever took several seconds longer for a ledger than in that measurement, the margin would be gone for that launch.

**What the server can and can't do with a bid:**

- It keeps coin, wallet, round, times and the locked text, in a file of its own, until the bid is open or its time is over. The log names the coin and how many bids there were, never a bidder or a number.
- It can't change a bid. The coin takes only the amount, price and secret that were sealed.
- It takes a text only from the wallet that has a bid on that coin, signed, and only if it is locked to the end of that very launch. One for each wallet and coin, 64 for each coin, 40 for each wallet, 1,000 characters, 60 an hour for each visitor.
- It never takes more than eight accounts can open in time. In a launch with one minute for opening that is 32 to 40 bids. Whoever comes after that reads that their tab has to stay.
- An open tab still opens its own bid. It asks the server first, so the two don't pay for the same call; if both send it anyway, the coin takes one. Anybody can ask that in somebody else's name. All it does is make the server wait with that bid, 12 seconds at most.

Private bids in a startup's raise are not part of this. They open from the browser that sealed them, and the page says so.

## API (fee sponsor) limits

- Sponsored calls may only touch Zinuk's own contracts, USDC and coins launched by Zinuk's factory.
- Each IP gets 40 sponsored transactions an hour.
- Sample bidders only join coins launched by Zinuk's factory, and only a few openings run at once.
- Clips are size-capped and stored by sha256. A moment can only be linked to a coin whose on-chain `media_hash`, title and ticker match it, and only once. A clip that a stranger uploads, and a stranger's words on one of our clips, stay out of everybody else's lists until somebody at Zinuk has looked at them. A coin launched without our server stays out too. Anyone with a link sees its page at once ([HOSTING.md](docs/HOSTING.md)).

## Known gaps

- No audit.
- **An opening has 64 places, first come, first served, so somebody can fill it.** Whoever sends 64 small bids from 64 accounts first keeps everybody else out of that opening. With today's smallest deposit of 0.10 USDC that ties up 6.40 USDC until the opening ends and costs 0.064 USDC if none of them is ever opened, plus network fees. If they are opened, the coins go to that one person at the lowest price. The curve opens to everybody after it. A raise has 64 places as well; there a place costs a stranger one ticket, and that money comes back if it doesn't win. We don't let a larger deposit push out a smaller one: then somebody could wait for the last second and push out every bid at once, with no time left to answer.
- **Launches, gifts, tips and startups are numbered, and everybody shares those numbers.** One call for each gets into a ledger; the others fail there and are sent again, up to three times. More than about four launches in the same few seconds can end in "Others were quicker". That costs about 0.001 XLM a try and nothing else.
- **Envelopes are opened one by one, not all at once.** Nobody ever pays more than their own bid. But the price can rise up to it, and the creator can bid too: somebody with several bids can wait, see what others opened, and open only the one that suits them. In our test a fan then paid 4.90 USDC instead of 1.00, with a bid of 5.00. Each bid left closed costs 1% of its deposit, and a part of that comes back to them if they hold coins. Our page hands every bid over so that it opens by itself, but the contract can't demand it: whoever bids with a program of their own can keep the choice. The fix is a contract that takes only bids locked to a drand round; that is for a later version.
- Auction winners may sell into the curve's reserve. If they do, the last curve buyers find fewer coins to sell back to the curve and can only redeem at the floor.
- Whoever holds every coin there is should redeem, not sell. Selling pays the curve's price only, and the floor then goes to the creator; redeeming pays both. The page has to ask both ways and take the better one. A test holds the difference fixed.
- The Bluesky mark on a coin says who the account belonged to when the mark was set. It stays when the account is bound to somebody else later.
- An account's list of tips only grows, because a paid tip leaves its place empty. Listing 3,000 tips takes 100 calls that only read and cost nothing but time. It never blocks a claim: a claim names its tips itself.
- Kol can't see whether a PLC log goes on after the last entry it was given. A signing key the account has replaced since can still make a proof with a shortened log, for a post it signs itself.
- A claim post counts as long as it is in the account's history, and anyone may hand it in. Somebody who once posted `zinuk:` or `juno:` with an address they no longer use should post the new one and bind it before anything else. Until then somebody can bind the old post, and tips would go to the old address.
- Bluesky accounts from its first months, whose log starts with a `create` entry, can't claim tips yet. The contract says so (`EarlyAccount`); tips to them go back after 30 days.
- The browser wallet is a hot key in `localStorage`, which is acceptable for testnet only.
- Private-round amounts are hidden only until close.
- The per-IP limit is easy to get around on a public deployment. A real deployment would need accounts or proof-of-personhood, which is "Setup required" today.
