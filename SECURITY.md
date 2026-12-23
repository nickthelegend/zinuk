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
| Sample bidders | `.secrets/house.json` (gitignored, mode 600), made on first start | Five testnet accounts your copy of the API runs so one person can finish an opening. Your bid's amount, price and salt stay in your browser until you open it, so neither they nor the API can read it early. |
| Anthropic key | `ANTHROPIC_API_KEY` or `~/.config/grokbot/anthropic.env` | Read by the API only; never logged or returned. Missing key → "Setup required". |
| MCP agent key | `ZINUK_AGENT_SECRET` in the MCP server's environment | Never returned or logged. A test checks that a malformed value isn't echoed back. Missing key → "Setup required", nothing sent. |

## What each contract defends against

**Coin (sealed-bid opening).**
- A bid is `sha256(bidder XDR ‖ amount ‖ max price ‖ salt)`, so copying someone's commitment doesn't let you reveal it.
- Escrow is posted in fixed lots, so the deposit doesn't give the bid away.
- Commits after the window, early reveals and curve buys before settlement are refused (snipe tests in `contracts/coin/src/test.rs`).
- Unrevealed bids lose 1% to the creator, so bidders can't spam commits for free.
- A coin settles before the reveal window ends only when every bid is open, so nobody can cut a bidder out by settling early.
- Curve buys round up and sells round down, so a buy/sell round trip can't profit. A sell never pays below the floor.
- A test checks that floor arbitrage after a rich auction doesn't pay.

**Gifts.** Claims need the link key's ed25519 signature over the recipient; double claims and claims after expiry are refused; an expired gift can only go back to its sender.

**Kol (Bluesky).**
- `bind` verifies the DID's whole PLC operation log from genesis (the DID is the hash of the genesis op), every rotation-key signature, the repo's signed commit and the MST path to a record whose text names the address.
- Only `did:plc` is supported. Tampered logs, commits and records are rejected (tests).
- Anyone may submit a proof; it can only bind the DID to the address written in the post.
- Trust assumption: whoever controls the DID's keys controls the claim. That's the same trust Bluesky itself relies on.
- Unclaimed tips go back to the tipper after 30 days.

**Raise.**
- A token belongs to one raise for good. "Only the contract mints" was true before as well, and not enough: until Dec 23 2026 anybody could open a second raise with another startup's token and have it minted for next to nothing. `create` now refuses a token that already has a raise.
- The veto weighs what the raise sold a holder, not what lies in their wallet, so tokens from anywhere else have no vote.
- Tokens are frozen until `launch`. Who claims later gets them unfrozen.
- Taking every place with one small ticket each can't make a raise fail: `create` only accepts numbers where that already reaches the minimum.
- A full raise fits into one transaction with room to spare, for the draw and for the launch. A test runs both with every place taken and the longest texts, against the network's limits. (With 100 places, the limit until Dec 23 2026, the launch would never have gone through.) One holder whose token can't be unfrozen doesn't stop the others, and neither does a founder who can't be paid: a milestone's money or the bonus is then owed to them, and can be fetched later.
- No deposit is ever stuck. If a draw doesn't come for 30 days, anyone can call the raise off. If a founder stops, holders can veto the missing milestone after 90 days. If a founder never launches, anyone can, seven days after the last window.
- The bonus of a missed minimum goes to those whose money was at risk: opened bids as far as the private cap would have taken them, and tickets. Never a bid that stayed sealed.
- The drand round is fixed at creation, must come after the sale and is BLS-verified by the beacon.
- Veto windows shorter than 72 h are refused unless the raise is flagged `demo`, and the app shows that flag.
- Each attack above is a test in `contracts/raise/src/test/attacks.rs`.

What the raise contract can't see, the app checks before it lists a raise (`packages/sdk/src/raise-check.ts`): the money is Circle's testnet USDC, the token is a real Stellar asset, its issuing account is locked, and no tokens exist that the raise didn't make. A raise that fails isn't in the list, and its page says why and takes no money.

What nobody can check: a founder who buys most of their own raise, from other wallets, can't be outvoted. And because a veto pays the founder's bonus out, holders gain a little by using it. Both follow from letting the money vote. See [docs/LAUNCHPAD.md](docs/LAUNCHPAD.md) for the numbers.

**Account.**
- The WebAuthn check requires the challenge to be the Soroban auth payload and the user-presence flag to be set.
- The signature is verified with Soroban's secp256r1 host function. (The check is reused from Pitayon.)

## API (fee sponsor) limits

- Sponsored calls may only touch Zinuk's own contracts, USDC and coins launched by Zinuk's factory.
- Each IP gets 40 sponsored transactions an hour.
- Sample bidders only join coins launched by Zinuk's factory, and only a few openings run at once.
- Clips are size-capped and stored by sha256. A moment can only be linked to a coin whose on-chain `media_hash` matches its clip.

## Known gaps

- No audit.
- The browser wallet is a hot key in `localStorage`, which is acceptable for testnet only.
- Private-round amounts are hidden only until close.
- The per-IP limit is easy to get around on a public deployment. A real deployment would need accounts or proof-of-personhood, which is "Setup required" today.
