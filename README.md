# Juno on Stellar

**Post a moment. It becomes a coin.** Juno is a candid video app where money lives inside the moment: every clip can open as a coin through a sealed-bid auction, you can send money home with a video, tip anyone on Bluesky, and startups can raise through a launchpad their holders can veto. Everything runs on Stellar testnet with Soroban contracts, and every claim below links to a transaction.

> Stellar Hacks: Full Orbit entry. Testnet only: no real money moves anywhere.

<p>
<img src="docs/screens/landing.jpg" width="100%" alt="Juno's landing page: the juno wordmark on a lilac frame with clay illustrations">
</p>
<p>
<img src="docs/screens/app_me-wallet.jpg" width="19%" alt="Profile with ring avatar, counts and the USDC money card">
<img src="docs/screens/app_coin.jpg" width="19%" alt="A moment coin trading on its curve">
<img src="docs/screens/app_send.jpg" width="19%" alt="Send money home: the framed money card">
<img src="docs/screens/claim_1.jpg" width="19%" alt="The page a gift link opens">
<img src="docs/screens/app_launch_2.jpg" width="19%" alt="A launchpad raise that missed its minimum and refunded">
</p>

## What it does

| | What happens | Where it's checked |
|---|---|---|
| **Moments** | Record with both cameras at once (where the browser allows). Claude Haiku (`claude-haiku-5-5`) drafts the title, caption and alt text from three frames; you edit them. AI never makes the video. | `apps/api` stores the clip by sha256; the coin stores the same hash |
| **Coins** | Posting launches the moment's coin. It opens with a **sealed-bid auction**: bids are hashes until the window closes, then everyone opens theirs and all winners pay **one clearing price**. Then it trades on a 16-step curve in USDC, and part of every buy goes to a **floor vault** any holder can redeem against. | `contracts/coin`, `contracts/factory` |
| **Money home** | Put USDC on a moment and share a link. The person who opens it makes a passkey; Juno deploys a Stellar smart account for it (fee sponsored) and the link's one-time key signs the claim **for that account only**. They can cash out through a SEP-24 anchor. Senders can pay in XLM and the recipient still gets exact USDC (path payment). Unclaimed gifts go back after expiry. | `contracts/gifts`, `contracts/account` |
| **Bluesky tips** | Tip any Bluesky account, even one that has never heard of Juno. The tip waits under its DID. The author claims by posting `juno:<address>`; the contract checks the DID's PLC log, the repo's signed commit and the Merkle path to that post with Soroban's own hash and signature host functions. No OAuth, no relayer. A real `@bsky.app` proof costs 12.16M instructions (3% of a transaction). | `contracts/kol` |
| **Launchpad** | A startup's pre-sale token (SAFT) is a real Stellar asset kept frozen by its own auth flags, with the raise contract as admin. Private round: commit-reveal, amounts **hidden until close**, every bid escrows the same full cap so the deposit says nothing. Public sale: oversubscription lottery on a **drand** round verified on chain. Money unlocks milestone by milestone with a **holder veto window** (72 h in production; demo raises use minutes and are labelled DEMO). Missed minimum: everyone is refunded plus a bonus the founder staked. One call unfreezes every holder and the SAFT trades on the DEX. | `contracts/raise` + Lathra's drand beacon |
| **Agents** | An MCP server lets an AI agent read coins, raises and a Bluesky account's waiting tips, and pay a creator on Bluesky in USDC. | `packages/mcp` |
| **Verified human** | **Setup required.** We found no proof-of-personhood credential a Soroban contract can verify on testnet today, so Juno shows no badge rather than a fake one. | — |

## Live on Stellar testnet

| Contract | Address | Deploy tx |
|---|---|---|
| Coin factory | [`CC356IAZ…JNDK`](https://stellar.expert/explorer/testnet/contract/CC356IAZX4LX55EMU33R6WKYTCMEM66DADBWWL26CQCJGPIGGP4YJNDK) | [41bf2ce1…2547](https://stellar.expert/explorer/testnet/tx/41bf2ce1225aafeb11528fb2584851ade3528dbb83f5fd94fce59cefd1ae2547) |
| Gifts + tips | [`CBIS7Q4T…KUH7`](https://stellar.expert/explorer/testnet/contract/CBIS7Q4TXMSGRFYZS5TD56KOAZN3XXD7ONHPLLNUFSFB65RYQ2ZIKUH7) | [1069c947…d3a3](https://stellar.expert/explorer/testnet/tx/1069c9475c91ce5696279fd491b87a1c4b29960c6b7e9711121fb9db9ecad3a3) |
| Kol (Bluesky) | [`CC2VJ44D…SM26`](https://stellar.expert/explorer/testnet/contract/CC2VJ44DOGSX7CLKQJ6TN3X52XUACQYQUUF2YUPZG2D36W25HQZASM26) | [06ac3419…92e1](https://stellar.expert/explorer/testnet/tx/06ac3419d276aa632e3193c347881ba5823421a10cde0732a41b390539d192e1) |
| Launchpad | [`CAXHNY6G…TNVGO`](https://stellar.expert/explorer/testnet/contract/CAXHNY6GTSDOGQJJEHS6DNI425PQSO5CN4LIJHXYDMFA5GV2NABTNVGO) | [894e1a5b…1158](https://stellar.expert/explorer/testnet/tx/894e1a5bde194fc24e8515004d142887b0a9cc9999fc5c9883113778c05a1158) |
| Coin wasm (one contract per coin) | hash `19c6fd87…5306` | [upload cdd2e29e…b932](https://stellar.expert/explorer/testnet/tx/cdd2e29e6e6b444690f73d3d673def8bd94641410572f69dba5e3b1bb8bcb932) |
| Passkey account wasm | hash `ae84d2fe…7624` | [upload 934c612b…e900](https://stellar.expert/explorer/testnet/tx/934c612b5e9cf1d9f0c9b649f3d08dd1014407ece0fb6e9486eeca320af8e900) |
| drand quicknet beacon (Lathra, reused) | [`CDZBPWVZ…3ZD7`](https://stellar.expert/explorer/testnet/contract/CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7) | deployed by Lathra |
| USDC (testnet SAC) | [`CBIELTK6…DAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) | Circle's testnet USDC |

All addresses and wasm hashes are in [`deployments/testnet.json`](deployments/testnet.json). Each end-to-end run writes its full transaction list to [`deployments/e2e/`](deployments/e2e/).

## Proof: one transaction per claim

Every hash below was checked as `successful` on Horizon testnet by `node scripts/check-txs.mjs README.md TESTING.md` (part of `bash scripts/verify.sh`).

### Moment coin: sealed bids → one price → curve → floor (run `coins`, 2026-12-17)

| Step | Transaction |
|---|---|
| Launch coin `$E2ERNQ5KA` through the factory | [5dbf63c1…e49a](https://stellar.expert/explorer/testnet/tx/5dbf63c10086d29a13835b738b4b01a17c3f4962c6bf5ec849342dfc3ebfe49a) |
| Fan A commits a sealed bid | [9e188b9b…eb87](https://stellar.expert/explorer/testnet/tx/9e188b9b9eac727ee4d511685b8b5d2f7391f95d005ba3d7d03f085bef40eb87) |
| Fan B commits a sealed bid | [a70213f2…75f6](https://stellar.expert/explorer/testnet/tx/a70213f29fc3d69c85f8aba9bd440d699cb12ab6bea8302c4810e7dc579e75f6) |
| A reveals | [faa0ffc0…0cd7](https://stellar.expert/explorer/testnet/tx/faa0ffc0d19e7022d5df3b8dd5417f1569740e6fd192eefc9effc2cbf70b0cd7) |
| B reveals | [4f9c0d12…878a](https://stellar.expert/explorer/testnet/tx/4f9c0d12f9393482daab050c30c687f31e1edea33f2db485e02977d922b1878a) |
| Settle at one clearing price (0.002 USDC) | [80487d5a…fcc6](https://stellar.expert/explorer/testnet/tx/80487d5a81f1cb3d819881e8908862ff886f992639f8c21ae493233a1e47fcc6) |
| A claims coins + refund | [a4ba8cff…d513](https://stellar.expert/explorer/testnet/tx/a4ba8cff1489b738d4fddcf3c09fc429cd7d9929596b175e1e5e31e7715fd513) |
| A buys 20 on the curve | [2bcf5788…4a39](https://stellar.expert/explorer/testnet/tx/2bcf5788bb26bf87c673d882da8d08793e2221d637e2f4f166f34d23b91b4a39) |
| A sells 5 | [1284f1c2…1401](https://stellar.expert/explorer/testnet/tx/1284f1c25e06f69d51ab607ac277c8258bc5fbb992d90a2f9db435ad28cd1401) |
| B redeems 10 against the floor vault | [03a7b12c…596e](https://stellar.expert/explorer/testnet/tx/03a7b12cf99074fd2bf8bb06ff562a3812966f724bf3f6d855c5d3e99bee596e) |
| Creator withdraws earnings | [d5787dda…5066](https://stellar.expert/explorer/testnet/tx/d5787ddab7b77c1b5b7775e5c5e6a91c1ce06906ea0d2759cd9948deb2895066) |

### Money home with a video, claimed by passkey (run `gifts`)

| Step | Transaction |
|---|---|
| Pay a creator 1 USDC while spending XLM (path payment strict receive) | [8a8b280f…ea24](https://stellar.expert/explorer/testnet/tx/8a8b280fde47a9e9811ed174674309a99fe56d63561c5e07ba700ff27355ea24) |
| Tip a moment 0.5 USDC (counted per moment) | [1d1741ec…971a](https://stellar.expert/explorer/testnet/tx/1d1741ec8386f68b45b9d2d5ea95424996e596db7f8273d6555e14b34d06971a) |
| Send 2 USDC home attached to a moment (gift #4) | [742caf89…4b6d](https://stellar.expert/explorer/testnet/tx/742caf8946d4f990f264215333f4a87a743b4c943756776843fa50f2b0486b4d) |
| Deploy the recipient's passkey account (fee sponsored) | [5abe19f9…bf91](https://stellar.expert/explorer/testnet/tx/5abe19f93c3f9f7ee9663e1f30403ed5f5c4744c0775bf657a72c4916adcbf91) |
| Claim the gift into that account (link-key signature) | [644fb26e…d9aa](https://stellar.expert/explorer/testnet/tx/644fb26edf1ca797f399a12d28cfc95230bc27359059c245ad90ee8895d4d9aa) |
| The passkey account sends 0.5 USDC (secp256r1 WebAuthn signature, fee sponsored) | [f3711525…a9d5](https://stellar.expert/explorer/testnet/tx/f37115250d571687e6473165363adb44ce95ef2124e86cd4703dcf4fdcc9a9d5) |
| Cash-out spike: fund a passkey account for a SEP-45 + SEP-24 withdrawal on SDF's test anchor | [0756cb40…4338](https://stellar.expert/explorer/testnet/tx/0756cb40a29441aa85bcdc6e0197956ccb4e25f37a5a61bdb849ca9f262a4338) |

The scripted run signs with a software P-256 key in the WebAuthn format; in the app the same account is created from a real browser passkey. The cash-out spike authenticated with SEP-45 (passkey-signed) and started an interactive SEP-24 withdrawal; finishing it needs a person to fill the anchor's KYC page, which we did not do.

### Bluesky tips with an on-chain ATProto proof (run `kol`)

| Step | Transaction |
|---|---|
| Tip a DID 0.75 USDC | [11ff4baa…cb54](https://stellar.expert/explorer/testnet/tx/11ff4baa145d09a346e37f29621547ab688074a4698d03d8af39f8eeeb7dcb54) |
| Bind the DID with a signed-commit proof, verified on chain | [e982623b…3552](https://stellar.expert/explorer/testnet/tx/e982623b948486e0db551ab5af7cb183e7780d62a2e7445ad087dde5c8c93552) |
| Claim the DID's tips to the bound address | [87cff0b8…e24a](https://stellar.expert/explorer/testnet/tx/87cff0b876d4af055d32fa9895af825c52a477e6e975d1ca0c2891d76919e24a) |
| Tip `@bsky.app` 2 USDC from the web app | [d3a0f69b…8df5](https://stellar.expert/explorer/testnet/tx/d3a0f69b68d4890c904d74b3856029a2299820c5aa1dd1c0532e05ed0e818df5) |
| An AI agent tips `@bsky.app` 1 USDC through the MCP server | [134759df…eb1a](https://stellar.expert/explorer/testnet/tx/134759df3b7c6eca658aa96e3804802fa9c580e80dad095b913353c35085eb1a) |

Honest scope: the bind above used a **test identity** (`did:plc:75mf…`, a real PLC-format DID and repo we generated, see `packages/sdk/scripts/make-atproto-test-repo.ts`), because binding a real account needs its owner to post the claim line. The real `@bsky.app` account's proof (its live PLC log, signed commit and MST path) passes every signature and hash check on chain and stops at `NoClaimText`, because that post doesn't name an address. A real creator claim needs a real creator to post `juno:<address>`.

### Launchpad (run `raise`, DEMO timings: 60 s veto window; production is 72 h)

| Step | Transaction |
|---|---|
| Create SAFT issuer `ORBNV7D9` (AUTH_REVOCABLE) | [de7cb25d…9c23](https://stellar.expert/explorer/testnet/tx/de7cb25d3fc1bcd0ed9c1b9cdc001f0023423ca6af15e11219f4e503bb239c23) |
| Hand the SAFT's SAC admin to the launchpad | [57239ebb…6fd2](https://stellar.expert/explorer/testnet/tx/57239ebb219caec76c0d7bf5e105f494e02ba992da98de923823340a01ac6fd2) |
| Lock the issuer (master weight 0) | [df2ad0c4…51a2](https://stellar.expert/explorer/testnet/tx/df2ad0c44ecc94b34eb675aac7425c21e86a72253354d2dd448e5952643251a2) |
| Create raise #1 | [8fac3954…f5a7](https://stellar.expert/explorer/testnet/tx/8fac395459a84bf0be4c1843468131d73446077042084427ebc051735d1cf5a7) |
| Private ticket committed (amount hidden) | [13368a05…861e](https://stellar.expert/explorer/testnet/tx/13368a0539387d3a7bef91d608d3eb41ed975fa34c5c641a7af0d75893861e6a) |
| Private ticket revealed after close | [49087ccd…22cd](https://stellar.expert/explorer/testnet/tx/49087ccd5cb84b379669741d9c4ba018f7a303f4e450ce44ba49245d97b222cd) |
| Public sale oversubscribed | [13256227…7005](https://stellar.expert/explorer/testnet/tx/13256227544d3b08f10b348d44b2133300cfc71bfce1fe6e40f59fa0ca857005) |
| drand round 34904998 submitted to the beacon (BLS12-381 verified on chain) | [cfa0ab7c…6a3c](https://stellar.expert/explorer/testnet/tx/cfa0ab7c4121a92f2af08bb7fd354e20d21805d210f68f8deffa14318b036a3c) |
| Lottery drawn from that round | [b8476213…8e27](https://stellar.expert/explorer/testnet/tx/b847621345f43dcd8a38bd3b8f821e87b2f1a43020f9cea116427da8f32e8e27) |
| Investor claims refund + frozen SAFT | [d32106bc…beaf](https://stellar.expert/explorer/testnet/tx/d32106bcd9b730aa11f1f35d5c1d4d55e70012fe3c1ca6511402184daab6beaf) |
| Founder claims milestone 1 | [a827bb14…f897](https://stellar.expert/explorer/testnet/tx/a827bb14b21ef09e857f22285250ac1f9c885db31688f0741cdb1c5f16ddf897) |
| Milestone 1 released after the veto window | [bd880f07…f028](https://stellar.expert/explorer/testnet/tx/bd880f0731f256c548ec1205d085bb8dc0a4d0eb58b5f4ac979019511fb4f028) |
| Launch: one call re-authorizes every SAFT holder | [b55465ab…d2fa](https://stellar.expert/explorer/testnet/tx/b55465abdcf26fe9018646db4297d1b94852a841e470f8545b03e5543b2ad2fa) |
| SAFT listed for USDC on the DEX (tradable after launch) | [6b32b9dd…f377](https://stellar.expert/explorer/testnet/tx/6b32b9dde82865a386bd6eceec1b257aca734d157fac8947092c95bc2c03f377) |

### The failed-raise path, driven from the web app (raise #2 "Juno UI raise", DEMO timings)

| Step | Transaction |
|---|---|
| Wallet created (friendbot) | [ed1927d6…8130](https://stellar.expert/explorer/testnet/tx/ed1927d6b667bff54cccb8fa92de96c12736d99f2e84e86a4ddbc56e9aa98130) |
| Test USDC bought with XLM on the DEX | [b8e3cb6f…6ba0](https://stellar.expert/explorer/testnet/tx/b8e3cb6ff9e72ddeeb7650d9e1c57fc056cfaa5e40130f09838c8e3638876ba0) |
| SAFT `JUNOUI` issuer created | [a42209bd…397c](https://stellar.expert/explorer/testnet/tx/a42209bde4da0d7fbcb4e7e152e49a2fba44834a3e0efac690ebf666fe9c397c) |
| Raise #2 created | [cbdbb4f0…736b](https://stellar.expert/explorer/testnet/tx/cbdbb4f0721899ce5134889d7693b9077e916599d288590fa1edea6a7fd7736b) |
| Private bid sealed | [9be5803f…4657](https://stellar.expert/explorer/testnet/tx/9be5803f988ddbab1910722767b76351dc446ac6c0e89ace17b961ac40424657) |
| Private bid revealed | [febe6a46…b913](https://stellar.expert/explorer/testnet/tx/febe6a4673097e25e1810d55bd9eeb5a0dbc98226db3e3701f1ed031d011b913) |
| One public ticket | [980c36e7…690c](https://stellar.expert/explorer/testnet/tx/980c36e7b547e2c30c2ec1863dc0ace84fcd22979af48e401f34a8c92a08690c) |
| drand round 34905667 submitted | [bcc72048…ad6a](https://stellar.expert/explorer/testnet/tx/bcc7204853fbce9cf7beab1f8a91a1d1c12ab63c312f11de911969806d72ad6a) |
| Draw → minimum missed → Refunding | [8e139401…9a03](https://stellar.expert/explorer/testnet/tx/8e13940128f09b658700cf6f202e56d9e82b2996ef3ef539633c0b9939c29a03) |
| Refund claimed | [6b9e0ff4…f2b9](https://stellar.expert/explorer/testnet/tx/6b9e0ff447b89918ca1fc7a09c0a16fdf3dfdcb1a2b2b2e1a6f4eae5b544f2b9) |

## Not done, said plainly

- **Verified human: Setup required.** Human ID's SBTs are mainnet-only; World ID and Rarimo verify on EVM. No credential a Soroban contract can check on testnet, so no badge.
- **A real creator's Bluesky claim** needs the creator to post `juno:<address>` (see above).
- **SEP-24 cash-out** reaches the anchor's interactive page; completing it is the user's KYC to fill.
- **Paid video calls with a creator** (spec item, through Daka) are not built.
- **Posting a real clip end to end has not been run yet.** The scripted run launched a coin straight through the factory (so the feed shows it as "no clip stored"), and our test browser has no camera or file picker. The pieces are each checked: clip upload and hash, Haiku's caption call (live, see TESTING.md) and the factory launch. Sending money home from the app needs a posted moment, so it waits on the same thing; the scripted `gifts` run covers it on chain.
- Testnet only. No audit.

## Run it

```bash
pnpm install
pnpm test                      # SDK unit tests + MCP tests (the MCP tests read testnet)
pnpm test:contracts            # 44 Soroban contract tests
bash scripts/verify.sh         # everything judges need, see JUDGES.md
pnpm dev                       # API on :8787 and the web app on :5190
```

The API reads `ANTHROPIC_API_KEY` from the environment (or `~/.config/grokbot/anthropic.env`); without it the post screen says **Setup required** and lets you write the words yourself. It creates a friendbot-funded fee sponsor in `.secrets/` (gitignored) on first start. Everything else is public testnet.

MCP for agents:

```json
{ "mcpServers": { "juno": { "command": "npx", "args": ["tsx", "--conditions=source", "packages/mcp/src/main.ts"], "env": { "JUNO_AGENT_SECRET": "<testnet secret key with USDC>" } } } }
```

## Layout

```
contracts/   coin · factory · gifts · kol · raise · account (Soroban, soroban-sdk 30)
packages/sdk     @juno/sdk: every contract call, drand, ATProto proofs, anchors (SEP-10/24/45), path payments
packages/mcp     @juno/mcp: 4 tools for agents
apps/api         clip storage, Haiku captions, fee-sponsored passkey accounts, Kol proof fetcher
apps/web         the app (Vite + React)
deployments/     testnet addresses and every e2e run's transactions
```

More: [TESTING.md](TESTING.md) · [SECURITY.md](SECURITY.md) · [JUDGES.md](JUDGES.md) · [docs/LAUNCHPAD.md](docs/LAUNCHPAD.md) · [HACKATHON_SUBMISSION_FORM.md](HACKATHON_SUBMISSION_FORM.md)

## Prior work (disclosed)

Only work from the hackathon window is meant to be scored. This repo's first commit is 2026-12-17. Reused or ported:

- **Juno itself** (Nick's earlier editions on Robinhood Chain, NEAR and Avalanche): the idea, the brand, the illustrations in `apps/web/public/art/` (copied unaltered), the UI patterns, and the bonding-curve maths, ported from the NEAR edition to Rust/Soroban with the same fixture values (`contracts/coin/src/curve.rs`). The sealed-bid opening, floor vault, gifts, Kol, launchpad and passkey account contracts are new Soroban code.
- **Lathra** (our other Full Orbit entry): its deployed drand quicknet beacon contract is used for lotteries; `packages/sdk/src/drand.ts` is copied from Lathra's SDK, and `chain.ts` / `money.ts` are adapted from it.
- **Daka** (our other Full Orbit entry): the anchor code (SEP-1, SEP-10, SEP-24, SEP-45) in `packages/sdk/src/anchor.ts`.
- **Pitayon** (our other Full Orbit entry): the WebAuthn assertion check in `contracts/account/src/webauthn.rs`.

Prior art we learned from, credited: Zama's encrypted ICO, Boundless (Stellar milestone crowdfunding), MetaDAO raises, MagicPay social escrow, Tipper (Stellar tips), and JellyJelly's approach to candid video with money inside it (approach only; nothing of its brand, look or copy is used).

## Credits

Art generated with ChatGPT's image model (the illustrations, and the 2D kit of avatars, reactions, stickers and badges) and with the Codex image tool (the eight clay UI pieces in `apps/web/public/art/ui/`). Fonts: Urbanist and Space Mono (OFL).

## License

MIT, Copyright (c) 2026 Nivesh Gajengi. See [LICENSE](LICENSE).
