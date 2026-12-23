# Juno on Stellar

**Post a moment and it becomes a coin that opens with sealed bids: everyone bids in secret, the envelopes open together, and every winner pays the same price.**

<img src="docs/screens/opening.jpg" width="100%" alt="A finished opening on Juno: five bids drawn as bars, one lime price line across them, and the coins each winner got">

## Try it: about two minutes after the install

You need Node 22 or newer and pnpm. No keys, no wallet extension, no account.

```bash
pnpm install
pnpm start        # prints the address to open; Ctrl-C stops everything
```

1. Open the printed `/app` address and press **Start an opening**. Juno makes you a Stellar testnet wallet with free test USDC and opens a practice coin.
2. Press **Seal my bid**. Four sample bidders, run by Juno and labelled "Juno sample", bid beside you. Only a hash of each bid goes on chain.
3. Bidding closes after a minute. The envelopes open, one price line drops, and you see who won what and paid what.
4. Press **Collect** for your coins and your refund, then trade the coin or save its share card.

Every step is a real testnet transaction. On a fresh clone it was running 4 seconds after `pnpm start`, and an opening took 90 to 110 seconds from the first press to the refund (Dec 22, 2026).

## Proof

| Claim | On testnet | In the code |
|---|---|---|
| One person with a fresh clone can finish a whole opening | [b842c3ab…ba85](https://stellar.expert/explorer/testnet/tx/b842c3abf2e06acf9175a537f6df556c350832a69ea1d157ab8ea685130eba85) bid → [d0e35be6…694d](https://stellar.expert/explorer/testnet/tx/d0e35be6145ffa19daafbe953e06d8ef7bce45fb81c740ab010990c4f9aa694d) opened → [e73d1fc4…31c7](https://stellar.expert/explorer/testnet/tx/e73d1fc43e460f33eb48c85e97f9aaf6b51957e4e482a81b7ead8c521a6631c7) settled → [e38a349c…b918](https://stellar.expert/explorer/testnet/tx/e38a349cf18acd378cc98b442f00584150e949eb9d0a28de23991d185facb918) collected | [`apps/api/src/house.ts:137`](apps/api/src/house.ts#L137) |
| Every winner pays one price | [e73d1fc4…31c7](https://stellar.expert/explorer/testnet/tx/e73d1fc43e460f33eb48c85e97f9aaf6b51957e4e482a81b7ead8c521a6631c7): three winners, all at 0.0041 USDC | [`contracts/coin/src/lib.rs:448`](contracts/coin/src/lib.rs#L448) |
| Bids are secret until bidding closes | the bid above carries only a hash | [`contracts/coin/src/lib.rs:370`](contracts/coin/src/lib.rs#L370), [`contracts/coin/src/lib.rs:415`](contracts/coin/src/lib.rs#L415) |
| People who bid at the same moment all get in | [b842c3ab…ba85](https://stellar.expert/explorer/testnet/tx/b842c3abf2e06acf9175a537f6df556c350832a69ea1d157ab8ea685130eba85) and [1d01619b…530c](https://stellar.expert/explorer/testnet/tx/1d01619b1b161a12f6a4c1315c5989aad710f7af3cd607fa19d01fb0a166530c) landed in one ledger, 6375499 | [`packages/sdk/src/chain.ts:274`](packages/sdk/src/chain.ts#L277), [test](packages/sdk/test/testnet/same-ledger.test.ts) |
| A coin settles as soon as every bid is open (coin v2) | [5ffb3fad…c1bc](https://stellar.expert/explorer/testnet/tx/5ffb3fad91dc3c607ee6cf54ec2134a1a4d004bccfe7a69ac1c94457cd81c1bc) factory switched to v2 | [`contracts/coin/src/lib.rs:265`](contracts/coin/src/lib.rs#L265) |
| Any holder can redeem at the floor | [03a7b12c…596e](https://stellar.expert/explorer/testnet/tx/03a7b12cf99074fd2bf8bb06ff562a3812966f724bf3f6d855c5d3e99bee596e) | [`contracts/coin/src/lib.rs:644`](contracts/coin/src/lib.rs#L644) |
| Money home is claimed into a passkey account, with no wallet and no fee | [644fb26e…d9aa](https://stellar.expert/explorer/testnet/tx/644fb26edf1ca797f399a12d28cfc95230bc27359059c245ad90ee8895d4d9aa) | [`contracts/gifts/src/lib.rs:192`](contracts/gifts/src/lib.rs#L192), [`contracts/account/src/lib.rs:111`](contracts/account/src/lib.rs#L111) |
| A Bluesky post is checked by the contract itself (our own test identity) | [e982623b…3552](https://stellar.expert/explorer/testnet/tx/e982623b948486e0db551ab5af7cb183e7780d62a2e7445ad087dde5c8c93552) | [`contracts/kol/src/lib.rs:174`](contracts/kol/src/lib.rs#L174), [`contracts/kol/src/proof.rs`](contracts/kol/src/proof.rs) |
| A raise's lottery uses public randomness | [b8476213…8e27](https://stellar.expert/explorer/testnet/tx/b847621345f43dcd8a38bd3b8f821e87b2f1a43020f9cea116427da8f32e8e27) | [`contracts/raise/src/lib.rs:417`](contracts/raise/src/lib.rs#L417) |
| Raise money waits out a holder veto window | [bd880f07…f028](https://stellar.expert/explorer/testnet/tx/bd880f0731f256c548ec1205d085bb8dc0a4d0eb58b5f4ac979019511fb4f028) released after the window; a veto that stops one is covered by a contract test, not a testnet run | [`contracts/raise/src/lib.rs:590`](contracts/raise/src/lib.rs#L590), [`contracts/raise/src/lib.rs:559`](contracts/raise/src/lib.rs#L559) |
| An AI agent can tip a creator | [134759df…eb1a](https://stellar.expert/explorer/testnet/tx/134759df3b7c6eca658aa96e3804802fa9c580e80dad095b913353c35085eb1a) | [`packages/mcp/src/server.ts`](packages/mcp/src/server.ts) |

`bash scripts/verify.sh` checks every transaction linked in these docs on Horizon.

## What's real and what's not

| | |
|---|---|
| **Real** | The contracts, every transaction, every price and balance. All on Stellar testnet with Circle's test USDC. Nothing here is real money. |
| **Ours, labelled "Juno sample"** | The accounts Cat, Fox, Bunny, Duck and Owl. They posted the eight sample moments, bid on them and traded them. They are not users. Each carries a `juno.sample` entry on chain, and every step is in [`deployments/samples.json`](deployments/samples.json). |
| **Made by us** | The eight sample clips: three drawn in code, five animated from stills made with ChatGPT's image model. Two sample raises: #14 is open for tickets, #15 ran to launch on demo timings. |
| **Run by your own copy** | The sample bidders in your opening. `pnpm start` makes their testnet accounts on your machine, and they bid random amounts. |
| **Hidden behind a switch** | Coins and raises left by our automated tests. |
| **Blocked** | A clip recorded on a real camera: it needs a person to record one. The upload path runs with generated clips. |
| **Blocked** | A real creator claiming Bluesky tips: it needs the owner of a Bluesky account to post `juno:<address>`. The real `@bsky.app` proof passes every signature and hash check and stops at `NoClaimText`, because that post names no address. |
| **Setup required** | Claude Haiku drafting captions needs `ANTHROPIC_API_KEY`. Without it you write the words yourself. |
| **Setup required** | Verified human: Human ID is mainnet-only, and World ID and Rarimo verify on EVM. We found no credential a Soroban contract can check on testnet, so there is no badge. |
| **Not finished** | Cashing out reaches SDF's test anchor and its form (SEP-45, SEP-24). Filling in that form is the user's to do. |
| **Not built** | Paid video calls. Native iOS and Android builds are configured but were not built or run; the phone app is tested as a web export. A clip posted from a native build would have no poster frame until it plays. |
| **Not tried** | `Dockerfile`, `compose.yml` and `vercel.json` are included, but the image was never built and nothing is deployed. The single-server mode the image uses was run without Docker. |
| **Storage paid ahead** | Testnet storage rent rose more than 20 times on Dec 22 2026 and fell again on Dec 23. We paid test XLM from a throwaway account so our four contracts, the coin and account code and the eight sample coins last to Jun 20 2027. The first write after May 21 renews them ([48 transactions](deployments/storage.jsonl)). `pnpm extend:storage` shows the dates and the price, and `--send` pays again. |
| **No audit** | See [SECURITY.md](SECURITY.md). |

## What it does

A web app (`apps/web`) and Juno's phone app (`apps/app`, Expo) share the same contracts and the same SDK.

| | What happens | Where it's checked |
|---|---|---|
| **Moments** | Record with both cameras at once (where the browser allows). Claude Haiku (`claude-haiku-5-5`) drafts the title, caption and alt text from three frames; you edit them. AI never makes the video. | `apps/api` stores the clip by sha256; the coin stores the same hash |
| **Coins** | Posting launches the moment's coin. It opens with a **sealed-bid auction**: bids are hashes until the window closes, then everyone opens theirs and all winners pay **one clearing price**. Then it trades on a 16-step curve in USDC, and part of every buy goes to a **floor vault** any holder can redeem against. | `contracts/coin`, `contracts/factory` |
| **Money home** | Put USDC on a moment and share a link. The person who opens it makes a passkey; Juno deploys a Stellar smart account for it (fee sponsored) and the link's one-time key signs the claim **for that account only**. They can cash out through a SEP-24 anchor. Senders can pay in XLM and the recipient still gets exact USDC (path payment). Unclaimed gifts go back after expiry. | `contracts/gifts`, `contracts/account` |
| **Bluesky tips** | Tip any Bluesky account, even one that has never heard of Juno. The tip waits under its DID. The author claims by posting `juno:<address>`; the contract checks the DID's PLC log, the repo's signed commit and the Merkle path to that post with Soroban's own hash and signature host functions. No OAuth, no relayer. A real `@bsky.app` proof costs 12.16M instructions (3% of a transaction). | `contracts/kol` |
| **Launchpad** | A startup's pre-sale token (SAFT) is a real Stellar asset kept frozen by its own auth flags, with the raise contract as admin. Private round: commit-reveal, amounts **hidden until close**, every bid escrows the same full cap so the deposit says nothing. Public sale: oversubscription lottery on a **drand** round verified on chain. Money unlocks milestone by milestone with a **holder veto window** (72 h in production; demo raises use minutes and are labelled DEMO). Missed minimum: everyone is refunded plus a bonus the founder staked. One call unfreezes every holder and the SAFT trades on the DEX. | `contracts/raise` + Lathra's drand beacon |
| **Agents** | An MCP server lets an AI agent read coins, raises and a Bluesky account's waiting tips, and pay a creator on Bluesky in USDC. | `packages/mcp` |
| **Verified human** | **Setup required.** We found no proof-of-personhood credential a Soroban contract can verify on testnet today, so Juno shows no badge rather than a fake one. | — |

<p>
<img src="docs/screens/home.jpg" width="49%" alt="Juno's home: start an opening, and a finished one with its price line">
<img src="docs/screens/trade.jpg" width="49%" alt="Trade: start an opening, and sample coins with their curve, price and volume">
</p>
<p>
<img src="docs/screens/launchpad.jpg" width="49%" alt="Launchpad: two sample raises, each with what it raised against its minimum">
<img src="docs/screens/share.jpg" width="49%" alt="A coin's share card with its opening price and bids">
</p>
<p>
<img src="docs/screens/phone-feed.jpg" width="19%" alt="Phone app: the feed">
<img src="docs/screens/phone-board.jpg" width="19%" alt="Phone app: the leaderboard">
<img src="docs/screens/phone-reels.jpg" width="19%" alt="Phone app: reels">
<img src="docs/screens/phone-coin.jpg" width="19%" alt="Phone app: a coin">
<img src="docs/screens/phone-raises.jpg" width="19%" alt="Phone app: raises">
</p>

## Live on Stellar testnet

| Contract | Address | Deploy tx |
|---|---|---|
| Coin factory | [`CC356IAZ…JNDK`](https://stellar.expert/explorer/testnet/contract/CC356IAZX4LX55EMU33R6WKYTCMEM66DADBWWL26CQCJGPIGGP4YJNDK) | [41bf2ce1…2547](https://stellar.expert/explorer/testnet/tx/41bf2ce1225aafeb11528fb2584851ade3528dbb83f5fd94fce59cefd1ae2547) |
| Gifts + tips | [`CBIS7Q4T…KUH7`](https://stellar.expert/explorer/testnet/contract/CBIS7Q4TXMSGRFYZS5TD56KOAZN3XXD7ONHPLLNUFSFB65RYQ2ZIKUH7) | [1069c947…d3a3](https://stellar.expert/explorer/testnet/tx/1069c9475c91ce5696279fd491b87a1c4b29960c6b7e9711121fb9db9ecad3a3) |
| Kol (Bluesky) | [`CC2VJ44D…SM26`](https://stellar.expert/explorer/testnet/contract/CC2VJ44DOGSX7CLKQJ6TN3X52XUACQYQUUF2YUPZG2D36W25HQZASM26) | [06ac3419…92e1](https://stellar.expert/explorer/testnet/tx/06ac3419d276aa632e3193c347881ba5823421a10cde0732a41b390539d192e1) |
| Launchpad | [`CAXHNY6G…TNVGO`](https://stellar.expert/explorer/testnet/contract/CAXHNY6GTSDOGQJJEHS6DNI425PQSO5CN4LIJHXYDMFA5GV2NABTNVGO) | [894e1a5b…1158](https://stellar.expert/explorer/testnet/tx/894e1a5bde194fc24e8515004d142887b0a9cc9999fc5c9883113778c05a1158) |
| Coin wasm v2, used for new coins | hash `9a2c889e…8abd` | upload [2d4ac2b4…36ad](https://stellar.expert/explorer/testnet/tx/2d4ac2b4863fe2e07d160efeab5bccb1cbf64da800bc7a6bb92341c91cdc36ad), set on the factory [5ffb3fad…c1bc](https://stellar.expert/explorer/testnet/tx/5ffb3fad91dc3c607ee6cf54ec2134a1a4d004bccfe7a69ac1c94457cd81c1bc) |
| Coin wasm v1, still running the coins launched before Dec 22 | hash `19c6fd87…5306` | [upload cdd2e29e…b932](https://stellar.expert/explorer/testnet/tx/cdd2e29e6e6b444690f73d3d673def8bd94641410572f69dba5e3b1bb8bcb932) |
| Passkey account wasm | hash `ae84d2fe…7624` | [upload 934c612b…e900](https://stellar.expert/explorer/testnet/tx/934c612b5e9cf1d9f0c9b649f3d08dd1014407ece0fb6e9486eeca320af8e900) |
| drand quicknet beacon (Lathra, reused) | [`CDZBPWVZ…3ZD7`](https://stellar.expert/explorer/testnet/contract/CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7) | deployed by Lathra |
| USDC (testnet SAC) | [`CBIELTK6…DAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) | Circle's testnet USDC |

All addresses and wasm hashes are in [`deployments/testnet.json`](deployments/testnet.json). Each end-to-end run writes its full transaction list to [`deployments/e2e/`](deployments/e2e/).

## Every flow, step by step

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

### The phone app, driven in Chrome by Playwright (2026-12-17, 390 × 844)

`apps/app`'s web export at `/mobile`, a fresh wallet per flow, each transaction approved on the app's own sheet and then checked `successful` on Horizon by the test itself. All six flow runs (three flows at 390 and at 1440) run at the same time; every run's file is in [`deployments/e2e/`](deployments/e2e/) (`*-app-post.json`, `*-app-money.json`, `*-app-raise.json`).

Post a photo (a locally generated image labelled TEST FILE), run its sealed-bid opening, trade and redeem; the caption goes up as the creator's signed post and its thread opens from the feed:

| Step | Transaction |
|---|---|
| Launch $E2E1UHVW through the factory (media stored by sha256) | [5ffa3e52…1079](https://stellar.expert/explorer/testnet/tx/5ffa3e527aa1050e50ddc4ea1349dd21cf9306120b040f748bc21bfdd9711079) |
| Commit a sealed bid (50 coins, max 0.002 USDC, escrow in 0.1 USDC lots) | [d49aee66…5b03](https://stellar.expert/explorer/testnet/tx/d49aee6603bd23de818d8c244de69b08e70957a6cfe98fd20e99297bcec45b03) |
| Reveal the bid (amount, max price, salt) | [035ae7eb…bbb7](https://stellar.expert/explorer/testnet/tx/035ae7ebf8f59fe29d1a0885798f976cf5735fb6e0b6f30d1fda7eb1ce1cbbb7) |
| Settle the auction at one clearing price | [1ccf6788…3284](https://stellar.expert/explorer/testnet/tx/1ccf678817aac77603a80974465c19acb0616e6353a29fa048192089666c3284) |
| Buy 10 coins on the curve (max-cost guard 1%) | [946db0a7…cf8b](https://stellar.expert/explorer/testnet/tx/946db0a757cdbd30f2d49fb2b45480d19cd0d09fed1c376a08eabd8ce7b4cf8b) |
| Sell 3 coins back to the curve (min-out guard 99%) | [79e5c838…10f6](https://stellar.expert/explorer/testnet/tx/79e5c83816f2852332418f551800db51debd8014c438c9ea9c073b07e31d10f6) |
| Redeem 2 coins against the floor vault | [82295192…7b83](https://stellar.expert/explorer/testnet/tx/82295192705cccb637853c921dae659cb2a9d1339872f7481bb5761fd7fe7b83) |

Swap, post a clip (a generated 3-second clip labelled TEST FILE, with a poster frame), tip a Bluesky account, send money home and claim it on the web claim page with a passkey (a Chrome virtual authenticator):

| Step | Transaction |
|---|---|
| Swap 50 XLM for USDC on the testnet DEX (path payment) | [2e7b262a…ead2](https://stellar.expert/explorer/testnet/tx/2e7b262aab801547dbf78b98394794e799019195662c86cde8a6d9cc06f6ead2) |
| Launch $CLIP1LWDJ with a clip stored by sha256 | [f0ace4cc…50af](https://stellar.expert/explorer/testnet/tx/f0ace4cc4099aaf54ff763249f9da610317624de6e8567ae0ce80faec89d50af) |
| Tip @bsky.app 1 USDC (waits under its DID in the kol contract) | [4b7be31f…7769](https://stellar.expert/explorer/testnet/tx/4b7be31fbd603da22a99487f12ee43810163cc677411833ea53e2859495f7769) |
| Send 1 USDC home with the clip post (gift with a one-time claim key) | [a3d52bc8…97b6](https://stellar.expert/explorer/testnet/tx/a3d52bc86a59e3d175dfb1088cd81aff0de8511e17b5178f327fe611b8e097b6) |
| Create the receiver's passkey smart account (fee sponsored) | [2dff7a74…2993](https://stellar.expert/explorer/testnet/tx/2dff7a7449d4e2851c26cdcc007fe467af4874dcad4074ffe140b583fb902993) |
| Claim the gift on the web claim page (passkey smart account, sponsored) | [9fcc0a83…8155](https://stellar.expert/explorer/testnet/tx/9fcc0a83b7e6c1bc1be3158a4828fe1eb1d805875c5e39318396a0452f9b8155) |

Start a raise and run it to launch (DEMO timings, labelled in the app):

| Step | Transaction |
|---|---|
| Issue the TS15ATZ SAFT (issuer, SAC, launchpad admin, issuer locked; lock tx) | [cfa7ccd5…954c](https://stellar.expert/explorer/testnet/tx/cfa7ccd531deec9bf708ffc442c38fe5203e8c269fb7982042eeb678cc29954c) |
| Open the raise on the launchpad (demo timings) | [a0c8d5df…92ca](https://stellar.expert/explorer/testnet/tx/a0c8d5dfd4bfbee67990e866ecc12d1fdc8c483e58b2dc7e38bb682ff31e92ca) |
| Seal a private bid (10 USDC escrow, the same for everyone) | [c40c8c23…4054](https://stellar.expert/explorer/testnet/tx/c40c8c2384c5e38223b745112d6dcf3523e73202f8e909b51ff6ae8957294054) |
| Open the private bid | [83e3ed2e…8cf0](https://stellar.expert/explorer/testnet/tx/83e3ed2e136ecc7d04f13fbbfc119c149ad24b1031b214b90e3a12ee0c8d8cf0) |
| Enter the public sale with 5 tickets (10 USDC) | [ef26461c…7f10](https://stellar.expert/explorer/testnet/tx/ef26461c538c514c12e52403d5d6af5218edfc05363cb2bb1318da05f33f7f10) |
| Bring the drand quicknet round on chain (BLS checked by the beacon) | [cc12a348…e973](https://stellar.expert/explorer/testnet/tx/cc12a34895e124560f6e54ac71261f9f1cb9f196798dc73da32cff4a7c23e973) |
| Draw the lottery with the drand randomness | [55f92887…40b2](https://stellar.expert/explorer/testnet/tx/55f928874eaaa910f7e6c878da5df93e0cdddfce24ae541a053430278bc640b2) |
| Claim the SAFT (trustline added first) | [55e645d3…276e](https://stellar.expert/explorer/testnet/tx/55e645d3d96a57586d3886102b7c9a60fae3c268f28a523820c87642dced276e) |
| Claim milestone 1 (Testnet beta) | [f4b61c2c…d364](https://stellar.expert/explorer/testnet/tx/f4b61c2cf7f93e228d82999fd3f40e1c3856b5c4cc0eca6876e2fbfb3cb6d364) |
| Release milestone 1 after the 60 s veto window | [fcde53af…fb03](https://stellar.expert/explorer/testnet/tx/fcde53afacad554a9b5e82d6ba58881bb7dd4cc1c462e7e879291ffba191fb03) |
| Claim milestone 2 (Mainnet launch) | [e25425bc…eb32](https://stellar.expert/explorer/testnet/tx/e25425bc2271923461a3594df1d8d152c4829d80964b4d70949be305b05feb32) |
| Release milestone 2 after the 60 s veto window | [90a2dbd5…90da](https://stellar.expert/explorer/testnet/tx/90a2dbd5f48128c0b700689390dd78e04a5b8482d5100f30df7515f6f72590da) |
| Launch: unfreeze every SAFT holder | [a8f24b1a…0b1c](https://stellar.expert/explorer/testnet/tx/a8f24b1a4cc7218b4b721e823cd57e32aebed30df4a3649bf222a4a3be760b1c) |

### Sample raises (run `seed-raises`, 2026-12-22)

| Step | Transaction |
|---|---|
| Raise #14, "Lantern Night, a short film": opened with a 72-hour veto window | [7d4bfb3b…c5d9](https://stellar.expert/explorer/testnet/tx/7d4bfb3b120a05c3be64930029394dabd81b8ee0133639d384967b1f2503c5d9) |
| Fox enters with 3 tickets | [a697198b…04a2](https://stellar.expert/explorer/testnet/tx/a697198b466770f2f2e8362efe5f6d630e686baee3277f9149bf0f8c4e4904a2) |
| Bunny enters with 4 tickets | [a4206c31…967c](https://stellar.expert/explorer/testnet/tx/a4206c31d3ffb0973f29a46928a9911d1c8a228cd756a512976b8f3f7a12967c) |

Raise #15, "Paper Boats, the game", went from a sealed private ticket to launch on demo timings. Its steps are in [`deployments/samples.json`](deployments/samples.json).

## Other commands

```bash
pnpm test                      # SDK unit tests and MCP tests (the MCP tests read testnet)
pnpm test:contracts            # 48 Soroban contract tests
bash scripts/verify.sh         # everything judges need, see JUDGES.md
pnpm demo:opening              # a whole opening from the terminal, against a running API
JUNO_WEB_URL=<address> pnpm --filter @juno/web e2e   # the web app in Chrome, real testnet transactions
JUNO_WEB_URL=<address> pnpm --filter @juno/app e2e   # the phone app in Chrome, real testnet transactions
```

`pnpm start` uses ports 8790 and 5190, or the next free ones. It builds the phone app's web export in the background and serves it at `/mobile/`. `JUNO_NO_PHONE=1` skips that build.

The API reads `ANTHROPIC_API_KEY` from the environment (or a file named in `JUNO_ANTHROPIC_ENV`); without it the post screen says **Setup required** and lets you write the words yourself. It creates a friendbot-funded fee sponsor in `.secrets/` (gitignored) on first start, and copies `fixtures/api-seed/` (the sample clips and captions, the files our automated runs posted, and the coin history that testnet's RPC drops after a week) into `apps/api/data/`. Everything else is public testnet.

MCP for agents:

```json
{ "mcpServers": { "juno": { "command": "npx", "args": ["tsx", "--conditions=source", "packages/mcp/src/main.ts"], "env": { "JUNO_AGENT_SECRET": "<testnet secret key with USDC>" } } } }
```

## Layout

```
contracts/   coin · factory · gifts · kol · raise · account (Soroban, soroban-sdk 30)
packages/sdk     @juno/sdk: every contract call, drand, ATProto proofs, anchors (SEP-10/24/45), path payments
packages/mcp     @juno/mcp: 4 tools for agents
apps/api         clip storage, Haiku captions, sample bidders, fee-sponsored passkey accounts, Kol proof fetcher
apps/web         the web app (Vite + React); serves the phone app's web export at /mobile
apps/app         Juno's phone app (Expo Router: iOS, Android, web), e2e in apps/app/e2e
deployments/     testnet addresses and every e2e run's transactions
```

More: [TESTING.md](TESTING.md) · [SECURITY.md](SECURITY.md) · [JUDGES.md](JUDGES.md) · [docs/LAUNCHPAD.md](docs/LAUNCHPAD.md) · [HACKATHON_SUBMISSION_FORM.md](HACKATHON_SUBMISSION_FORM.md)

## Prior work (disclosed)

Only work from the hackathon window is meant to be scored. This repo's first commit is 2026-12-17. Reused or ported:

- **Juno itself** (Nick's earlier editions on Robinhood Chain, NEAR and Avalanche): the idea, the brand, the illustrations in `apps/web/public/art/` (copied unaltered), the UI patterns, and the bonding-curve maths, ported from the NEAR edition to Rust/Soroban with the same fixture values (`contracts/coin/src/curve.rs`). The sealed-bid opening, floor vault, gifts, Kol, launchpad and passkey account contracts are new Soroban code.
- **The phone app** (`apps/app`) is Juno's Expo app from the NEAR edition (juno-near `491e156`, first commit here copies it unchanged: `0261115`), plus the burns, post thread, comments and save screens from the WIF edition (juno-wif `4badda1`, commit `737cc03`) and the Ask Juno AI sheet from the Avalanche edition (juno-avax `8a3fa36`). The screens, layout, fonts and nav are kept as they were. The work in this window is everything after those copies: the data layer rewritten for Stellar (Soroban reads, the event index, signed social writes, Horizon-confirmed approvals), sealed bids and floor redemptions in place of NEAR's flows, and four new screens in the same card style (launchpad list, raise, creators, send money home). The Avalanche edition's eERC vault screen is not ported: it is an Avalanche-only encrypted-token feature with no Stellar counterpart.
- **Lathra** (our other Full Orbit entry): its deployed drand quicknet beacon contract is used for lotteries; `packages/sdk/src/drand.ts` is copied from Lathra's SDK, and `chain.ts` / `money.ts` are adapted from it.
- **Daka** (our other Full Orbit entry): the anchor code (SEP-1, SEP-10, SEP-24, SEP-45) in `packages/sdk/src/anchor.ts`.
- **Pitayon** (our other Full Orbit entry): the WebAuthn assertion check in `contracts/account/src/webauthn.rs`.

Prior art we learned from, credited: Zama's encrypted ICO, Boundless (Stellar milestone crowdfunding), MetaDAO raises, MagicPay social escrow, Tipper (Stellar tips), and JellyJelly's approach to candid video with money inside it (approach only; nothing of its brand, look or copy is used).

## Credits

Art generated with ChatGPT's image model (the illustrations, the scenes on Home, Send home and Launchpad, the stills behind five of the sample clips, and the 2D kit of avatars, reactions, stickers and badges) and with the Codex image tool (the eight clay UI pieces in `apps/web/public/art/ui/`, plus 24 more glossy lilac-and-lime objects for empty, error, setup and milestone states on the web and phone apps; prompts in [docs/ART.md](docs/ART.md)). Fonts: Urbanist and Space Mono (OFL).

## License

MIT, Copyright (c) 2026 Nivesh Gajengi. See [LICENSE](LICENSE).
