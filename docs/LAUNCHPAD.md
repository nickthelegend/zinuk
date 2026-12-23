# How a raise works

A startup raise that can't rug its buyers: the pre-sale token is a real Stellar asset frozen until launch, private amounts stay hidden until close, the public lottery uses a drand round checked on chain, and the money unlocks milestone by milestone with a holder veto.

Contract: `contracts/raise` (deployed as [`CAXHNY6G…TNVGO`](https://stellar.expert/explorer/testnet/contract/CAXHNY6GTSDOGQJJEHS6DNI425PQSO5CN4LIJHXYDMFA5GV2NABTNVGO)). Randomness: Lathra's drand quicknet beacon [`CDZBPWVZ…3ZD7`](https://stellar.expert/explorer/testnet/contract/CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7).

## 1. The SAFT is a frozen classic asset

The founder (in the app: one button, four transactions):

1. creates an issuer account with `AUTH_REVOCABLE`,
2. deploys the asset's Stellar Asset Contract (SAC),
3. makes the launchpad the SAC admin,
4. sets the issuer's master weight to 0, so nobody (the founder included) can mint or unfreeze outside the contract.

The launchpad mints every SAFT itself and freezes each holder (`set_authorized(false)`) in the same call. A frozen SAFT can't be sent or sold. At `launch` one call re-authorizes every holder and the SAFT trades on Stellar's DEX. In the e2e run the SAFT was listed for USDC right after launch ([6b32b9dd…f377](https://stellar.expert/explorer/testnet/tx/6b32b9dde82865a386bd6eceec1b257aca734d157fac8947092c95bc2c03f377)).

## 2. Private round: hidden until close

Allowlisted addresses commit `sha256(investor XDR ‖ amount ‖ salt)` plus an escrow. The web app escrows the **full private cap** for every bid (rounded up to the lot), so the deposit says nothing about the size. Amounts open in the reveal window (between the private round's close and the public sale's start); a bid that doesn't match its hash or exceeds its escrow is rejected. Unfilled escrow comes back at claim.

What this hides and what it doesn't: nobody can size their bid against anyone else's before close. After close the opened amounts are public. The UI labels the round "hidden until close", not "private".

**Why not OZ Confidential Token:** we evaluated it first. A contract can receive a confidential balance but can't spend it without an off-chain secret key, so the raise contract couldn't hold tickets and pay refunds trustlessly. Commit-reveal needs no trusted key holder.

## 3. Public sale and the drand lottery

Buyers pay `ticket_size` per ticket, up to `max_tickets`. The drand quicknet round is **fixed when the raise is created** and must come after the public sale ends, so nobody (founder included) knows it while tickets are sold.

`draw` reads that round's randomness from the beacon, which only stores a round after verifying drand's BLS12-381 signature. Private tickets fill first, in commit order, up to the private cap. Then a Fisher–Yates shuffle seeded by `sha256(randomness ‖ i)` orders the public entries, and whole tickets fill until the hard cap. Anyone can submit the round to the beacon and anyone can call `draw`.

## 4. Anti-rug: milestones and the holder veto

Raised USDC stays in the contract. The founder lists milestones (percent of the raise each) at creation.

- `claim_milestone(i, evidence)` opens a veto window (`veto_secs`).
- During the window, SAFT holders call `veto`. Their frozen SAFT is the vote weight; it can't be sold and re-used to vote twice.
- If vetoes reach `veto_bps` of all SAFT, releases stop for good and the locked USDC plus the founder's refund bonus go back to holders pro rata (`refund_vetoed`).
- Otherwise anyone can `release` the milestone after the window.

**Production vs demo.** `PROD_VETO_SECS` is 72 hours. A raise may use a shorter window only with `demo: true`, which the contract stores and the app shows as a "Demo" label. Raises started in the app are demo raises (3 minutes per step), so that a whole raise fits in one sitting.

## 5. Refund bonus

The founder deposits `refund_bonus` at creation. If the minimum (`soft_cap`) isn't reached, every investor gets their full escrow back plus a share of the bonus proportional to what they paid. If the raise launches, the bonus returns to the founder. Raise #2 on testnet took the failed path from the web app (draw [8e139401…9a03](https://stellar.expert/explorer/testnet/tx/8e13940128f09b658700cf6f202e56d9e82b2996ef3ef539633c0b9939c29a03), refund [6b9e0ff4…f2b9](https://stellar.expert/explorer/testnet/tx/6b9e0ff447b89918ca1fc7a09c0a16fdf3dfdcb1a2b2b2e1a6f4eae5b544f2b9)).

## Limits

- Up to 100 investors and 8 milestones per raise (keeps `draw` and `launch` inside one transaction's budget).
- The shuffle takes `x % i` from 32 random bits, a bias below 1 in 40 million for 100 entries.
- The veto relies on holders paying attention inside the window; the app shows the window and the current veto share on each milestone.
