# Juno on Stellar: Stellar Hacks: Full Orbit submission (draft)

> This is a draft for Nick to rewrite in his own words before submitting. The deadline is Dec 29 2026 20:00 UTC on DoraHacks. Only work from Dec 14–29 is scored. This repo's first commit is Dec 17, and everything reused is disclosed under "Prior work" in the README.

## Project name

Juno

## One line

Post a moment and it becomes a coin. Send money home with a video, tip anyone on Bluesky, and launch a raise that holders can veto, all on Stellar.

## Summary

Juno is a candid video app where the money lives inside the moment.

**Moments become coins.**
- Record with both cameras. Claude Haiku drafts the words, and AI never makes the video.
- Posting launches the moment's coin, which opens with a **sealed-bid auction**. Bids stay hashes until close, and every winner pays one clearing price, so there's no sniping and no presale.
- The coin then trades on a curve. Part of every buy funds a floor vault that any holder can redeem against.

**Money home with a video.**
- Put USDC on a moment and share a link.
- The recipient makes a passkey. Juno deploys a Stellar smart account for them and pays the fee. The link's key can only claim for that account.
- They can cash out through a SEP-24 anchor.
- A sender can pay in XLM while the recipient gets exact USDC.

**Tip anyone on Bluesky.**
- Tips wait under the account's DID.
- The author claims by posting `juno:<address>`. The contract verifies the DID's PLC log, the repo's signed commit and the Merkle path on chain, with no OAuth and no relayer. That costs 12.16M instructions, 3% of a transaction.
- An MCP server lets AI agents pay creators the same way.

**A launchpad that can't rug.**
- The SAFT is a real Stellar asset, frozen by its own auth flags, with the raise contract as admin.
- Private bids stay hidden until close.
- The public lottery runs on a drand round that is BLS-verified on chain.
- Money unlocks milestone by milestone, with a 72-hour holder veto.
- If the raise misses its minimum, everyone is refunded plus a bonus the founder staked.
- One call unfreezes every holder, and the SAFT trades on the DEX.

## What is new on Stellar

- **Bluesky identity checked inside Soroban.** The full ATProto chain (PLC log, signed commit, MST path) is verified with native sha256, secp256k1 and secp256r1. A real `@bsky.app` proof passes every check in one transaction.
- **A pre-sale token frozen by classic asset flags and governed by a contract.** It has a holder veto, and the frozen balance doubles as the vote lock.
- **Sealed-bid uniform-price openings for social coins,** with a redeemable floor vault.
- **Money home that needs no wallet, no app and no XLM for the person receiving it.** The gift claim is bound to a passkey smart account.

## What runs today (testnet; every hash is in the README and checked by `scripts/verify.sh`)

- 4 Juno contracts are deployed (factory, gifts, Kol, launchpad), plus coin and passkey-account wasm.
- Lathra's drand beacon is reused for the lottery.
- **Coin lifecycle:** sealed bids → reveal → one price (0.002 USDC) → curve buy/sell → floor redeem.
- **Gift sent home** and claimed into a passkey account, which then spends with a WebAuthn signature. The fee is sponsored.
- **Bluesky:** a tip, a test DID bound by an on-chain proof, and its tips claimed. The real `@bsky.app` proof passes every check and stops only because its post names no address.
- **Launchpad:** a full raise from frozen SAFT to launch and a DEX listing. Another raise took the missed-minimum refund path, driven from the web app.
- **MCP:** the agent binary tipped `@bsky.app` 1 USDC.
- **One person can run a whole opening alone:** `pnpm start`, no keys, four sample bidders labelled as ours, about two minutes from the first press to the refund.
- **115 automated tests:** 48 contract, 27 SDK unit, 2 for people bidding at the same moment, 6 MCP, 20 API, 4 web and 8 phone app runs in Chrome. All but the contract and unit tests use live testnet.

## Setup required / not done (also in the app and README)

- **Verified human:** no proof-of-personhood credential a Soroban contract can verify on testnet today, so there's no badge.
- **A real creator's claim** needs them to post the claim line.
- **SEP-24 KYC** is the user's to fill.
- **Paid video calls** are not built.

## Target users

- **People who send money to family.** The recipient opens a link with a video and a balance, with no wallet setup.
- **Creators** who want tips from anywhere and a coin that has a real use: priority, discounts and drops for holders.
- **Startups** raising from a community that wants a vote on whether the money gets spent.

## Market and competition

- **JellyJelly** proved people want candid video with money inside it. Its token has no clear in-app use, and Juno's coins have rules enforced on chain.
- **pump.fun and Zora coins** have no sealed opening (snipers win) and no floor.
- **Boundless** does milestone crowdfunding on Stellar without a tradable frozen SAFT or a drand lottery.
- **MetaDAO** and Zama's encrypted ICO are the closest launchpad designs, on other chains.
- **Tipper** does Stellar tips without Bluesky identity.

## Team

Nick: product, design and engineering.

## Links

- Repo: (public repo URL, once Nick publishes)
- Web app: (hosted URL, if deployed)
- Video: (to record)
