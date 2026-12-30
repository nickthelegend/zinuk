# Zinuk: the launchpad that plays like a game. Fair coin launches: highest bids win, not fastest.

<img src="docs/screens/leap.jpg" width="100%" alt="A launch at the end: five bids, each as high as its price. One amber line shows what everybody pays, and the frog leaps over the three that won">

On most launchpads the fastest bot buys first, and everybody after it pays more. On Zinuk a coin opens with sealed bids. You set the most you would pay and hold to seal it: a closed bud on a pond at night. When bidding ends, the buds open as high as their bids and one price line comes up. Everybody above it wins, all of them pay that same price, and nobody pays more than their own bid. Then the frog jumps.

Seal your bid and close the tab. It opens by itself when bidding ends, and until then nobody can read it, not even us.

Startups can raise money there too: the token stays frozen until the launch, the money is paid out step by step, and holders can stop it. You can also send USDC in a link, or tip somebody on Bluesky who has never heard of Zinuk.

**Try it: https://zinuk-stellar.vercel.app** You need no wallet: it makes a test wallet with free test USDC. **[Watch the film](https://zinuk-stellar-film.vercel.app)** (5 min).

Built on Stellar with Soroban contracts. **Testnet only: nothing here is real money.**

## Try it

Open https://zinuk-stellar.vercel.app, or run your own copy. That needs Node 22 or newer and pnpm. No keys, no wallet extension, no account.

```bash
pnpm install
pnpm start        # prints the address to open; Ctrl-C stops everything
```

1. The pond on the first page is a practice round: press **Hold to seal** and watch. It sends nothing.
2. Open the app and press **Bid in a practice launch**. Zinuk makes you a testnet wallet with free test USDC and launches a real coin.
3. Drag your bud: wider is more coins, higher is a higher price. Hold to seal. Then you may close the tab. Four sample bidders, labelled "Sample", bid beside you.
4. After a minute the buds open and the price line stops. You see who won and what everybody paid. One of our bots bids first: next to your result stands what that would have made it from you where the fastest wins, worked out from both bids on the coin's own curve ([`first.ts`](packages/sdk/src/first.ts)), and here: 0.
5. **Collect** your coins and what is left of your deposit, then buy, sell, or cash in at the floor.

Every step in the app is a testnet transaction with a link to it. We played four launches in a row like this on Dec 23 (1440 and 390 wide, night and morning): the result was there 93 to 102 seconds after opening the app, collected after 102 to 108.

## Proof

All by our own test wallets.

| Claim | On testnet | In the code |
|---|---|---|
| **A full launch settles in one transaction** | [0304a383…de84](https://stellar.expert/explorer/testnet/tx/0304a3835f34fe569c86e9a914fa3ed676be42c0f1468cff910e859a9148de84): 64 bids from 64 wallets, 64 winners, one price of 0.002 USDC. Bid 65 was refused | [`contracts/coin/src/lib.rs:481`](contracts/coin/src/lib.rs#L481), [script](packages/sdk/scripts/full-house.ts) |
| **A full raise is drawn in one transaction and launched in one** | [f8a41f62…e91b](https://stellar.expert/explorer/testnet/tx/f8a41f62fa57abfdd80f55574cdda5d4da822032a896b179f9b9f9f61a84e91b) drawn → [65876869…cd2a](https://stellar.expert/explorer/testnet/tx/65876869571316de39c720b49da8bea31e0d72e5a88cc1289580b3bc02f8cd2a) launched, every token unfrozen at once: 64 investors. Investor 65 was refused | [`contracts/raise/src/lib.rs:867`](contracts/raise/src/lib.rs#L867), [script](packages/sdk/scripts/full-house.ts) |
| **Holders can stop a raise's money and get it back** | [8c720f97…0b61](https://stellar.expert/explorer/testnet/tx/8c720f977f365491570c6ccb8cdab70c9bd83fb8df30027a58c74678d88f0b61) an investor stops it → [5a3cae2f…5c62](https://stellar.expert/explorer/testnet/tx/5a3cae2f9b0794312bf45abab7ba45b19e79f95aca4c99cf5d056bb9fbbe5c62) paid back, although the founder had closed the token's account | [`contracts/raise/src/lib.rs:773`](contracts/raise/src/lib.rs#L773), [`contracts/raise/src/lib.rs:846`](contracts/raise/src/lib.rs#L846) |
| **Stop a sample startup yourself, in under three minutes** | [1458300e…c874](https://stellar.expert/explorer/testnet/tx/1458300e7195fe06c78cd17e3136b212ac78186b94f3d02172f0a8c0e9ebc874) on the live page our founder claims a step that isn't done → [96a63171…84af](https://stellar.expert/explorer/testnet/tx/96a63171072b5e3b45dced8a8b0d27f05127c40cecbb6a26c7ce2865e30b84af) a visitor stops it → [733b454a…f669](https://stellar.expert/explorer/testnet/tx/733b454a0b09db1e02071295b51d8460632f1b161933f5303cd5be51aa78f669) 2 USDC back | [`apps/api/src/stop.ts:153`](apps/api/src/stop.ts#L153) |
| **The contract itself checks a Bluesky post** (our own test identity) | [699b5e41…95c6](https://stellar.expert/explorer/testnet/tx/699b5e41227e8a334722bf33ad422186367fd230d910a8d3bbc97f1dda1f95c6) checked → [18b9486d…6138](https://stellar.expert/explorer/testnet/tx/18b9486d4d37970e1c240314b7c2d82539a2afece455395f2d2b6be04ea96138) tip paid out | [`contracts/kol/src/lib.rs:257`](contracts/kol/src/lib.rs#L257), [`proof.rs`](contracts/kol/src/proof.rs) |
| One person alone can play a whole launch | [a7851106…aa71](https://stellar.expert/explorer/testnet/tx/a7851106e46510e9e378df90cc08340b9342f3192da4f38817b2a5726c42aa71) bid → [8b5e7190…873c](https://stellar.expert/explorer/testnet/tx/8b5e71906721f90d26cf4277195452042bd302ea0bccb6c10469c8a40c24873c) opened → [6f135f85…fcf0](https://stellar.expert/explorer/testnet/tx/6f135f856d0eb9d6abf747a7e643939240a40906a9f53ad2ebcc1340270afcf0) settled → [f7523b47…d641](https://stellar.expert/explorer/testnet/tx/f7523b47803047b3cfd217141b215bb626a634f38d5b280660eff5138d86d641) collected | [`apps/api/src/house.ts:273`](apps/api/src/house.ts#L273) |
| Everybody who wins pays one price | [6f135f85…fcf0](https://stellar.expert/explorer/testnet/tx/6f135f856d0eb9d6abf747a7e643939240a40906a9f53ad2ebcc1340270afcf0): three winners had bid 0.0058, 0.0057 and 0.0046 USDC, and all three paid 0.0046 | [`contracts/coin/src/lib.rs:481`](contracts/coin/src/lib.rs#L481) |
| Highest bids win, not the fastest | in the same launch the first two bids ([a9af026f…0e37](https://stellar.expert/explorer/testnet/tx/a9af026f8cc9dbd2ad66e2453911437f5d8116a00a71d8f6b0cbb5b9d0fb0e37), 0.0036, and [cffd1b40…c810](https://stellar.expert/explorer/testnet/tx/cffd1b40657dab58ccc8eedbd4b5e7e63299009fef28dea3602e93944621c810), 0.0018) got nothing, and the last one ([288292a8…fe91](https://stellar.expert/explorer/testnet/tx/288292a82aea9b3e276e37ba98abdb3261e6559b7d992c3eba00b435d926fe91), 0.0058) won | [`contracts/coin/src/lib.rs:481`](contracts/coin/src/lib.rs#L481) |
| Bids are secret until bidding closes | the bid above carries only a hash | [`contracts/coin/src/lib.rs:403`](contracts/coin/src/lib.rs#L403), [`contracts/coin/src/lib.rs:448`](contracts/coin/src/lib.rs#L448) |
| **Close the tab, and your bid opens by itself** | [f0b5a47b…d4ca](https://stellar.expert/explorer/testnet/tx/f0b5a47b6f07b3761c67cb2517aa649a2c6801f2c4ee516b970e461938a3d4ca) sealed, tab closed → [8dacadb1…3f35](https://stellar.expert/explorer/testnet/tx/8dacadb181ef75831b7183ed82e133e4d459a9be94305c803a9f670c25a43f35) opened by an account of our server | [`timelock.ts`](packages/sdk/src/timelock.ts), [`apps/api/src/bell.ts:157`](apps/api/src/bell.ts#L157) |
| A raise's lottery uses public randomness | [65f39fad…a1a8](https://stellar.expert/explorer/testnet/tx/65f39fad2939992183eb5ee18af4cae4252b8e9b86c17c230aa4ab586480a1a8) | [`contracts/raise/src/lib.rs:584`](contracts/raise/src/lib.rs#L584) |
| Raise money waits until holders had time to stop it | [909d5cb2…35e1](https://stellar.expert/explorer/testnet/tx/909d5cb271e62bee8eb182821b8de935a22a6dff37bf723dd617ad49fc0435e1) | [`contracts/raise/src/lib.rs:818`](contracts/raise/src/lib.rs#L818) |
| Money sent with a link is claimed with a passkey: no wallet, no fee | [4e066c86…127b](https://stellar.expert/explorer/testnet/tx/4e066c862bd9a0c136044b00614cf34ca541200867b3a518d16e9d51a489127b) sent → [e0991810…b4fd](https://stellar.expert/explorer/testnet/tx/e0991810281297fa19c86f3b2c90002addcfea106fd68c9cf498296d63c2b4fd) claimed | [`contracts/gifts/src/lib.rs:192`](contracts/gifts/src/lib.rs#L192), [`contracts/account/src/lib.rs:111`](contracts/account/src/lib.rs#L111) |
| Pay in XLM, and the other person gets exact USDC | [c76a5da0…5bd6](https://stellar.expert/explorer/testnet/tx/c76a5da0730507ae66f9d18297d1df90ad3ea374004437b980de6de4a46b5bd6) | [`packages/sdk/src/money.ts:111`](packages/sdk/src/money.ts#L111) |
| An AI agent can tip a creator | [07c6bbd2…a3ae](https://stellar.expert/explorer/testnet/tx/07c6bbd2cb8a7bad36d7b65b958c858e164794d03bafc679dead19fa6266a3ae) | [`packages/mcp/src/server.ts`](packages/mcp/src/server.ts) |

Before Dec 23 a launch could take more winners than one Stellar transaction can settle: a full one could never have been paid out. The contracts were replaced that night. Now both take at most 64, measured with every place taken.

**What it refuses:** we attacked it 42 times on testnet, and every try failed. [Each attack, the contract's answer, its test and its transaction](docs/ATTACKS.md), and what Zinuk does not stop.

122 contract tests and 397 tests in all: [TESTING.md](TESTING.md). `bash scripts/verify.sh` runs all that need no browser and no wallet, and looks up every transaction linked in these docs on Horizon.

## What is not live

- **Testnet only, and no audit.** We attacked it ourselves: [what it refuses and what it doesn't stop](docs/ATTACKS.md). What we found is in [SECURITY.md](SECURITY.md).
- **64 places, first come, first served,** for a launch and for a raise, because one Stellar transaction has to settle or unfreeze everybody. "Highest bids win" holds among the bids that got a place. The page shows how many are taken before you sign.
- **Bids open one by one,** not all in one moment, so the price can still rise up to your bid while others open theirs. The creator may bid too, and whoever bids with a program of their own can keep a bid closed for 1% of its deposit.
- **Bids that open by themselves need our server and drand.** The page tells you before the end if you have to stay. [What you trust](SECURITY.md#bids-that-open-by-themselves).
- **No real Bluesky account has claimed a tip yet.** The claim above is by our own test identity. The proof of the real `@bsky.app` passes every signature check on chain and stops at `NoClaimText`, because that post names no address. Accounts from Bluesky's first months can't claim yet; the page says so before you tip.
- **The sample accounts are ours, not users:** Cat, Fox, Bunny, Duck and Owl, their coins, raises and tips. Each one says "Sample" in the app, and every step is in [`deployments/samples.json`](deployments/samples.json). The four bidders in your launch run on your own copy and bid random amounts. The founder and the two small investors of the startup you can stop are ours as well, and the page says so.
- **Raises you start in the app run in minutes** and are labelled "Demo". Without that flag the contract refuses less than 72 hours for a veto.
- **The phone app** (`apps/app`) is in the repository, but not released.
- **Cashing out** reaches SDF's test anchor and its form. Filling it in is yours to do.
- **Captions by Claude Haiku** need `ANTHROPIC_API_KEY`. Without it the page says "Setup required" and you write the words yourself.
- **No clip from a real camera yet:** uploads were tried with files we generated.

## How it uses Stellar

| | |
|---|---|
| **Coins** (`contracts/coin`, `contracts/factory`) | Sealed bids, one price, then a 16-step curve in USDC. Part of every buy goes to a floor any holder can cash in against. |
| **Raises** (`contracts/raise`) | The token is a real Stellar asset, and the contract is the admin of its Stellar Asset Contract: frozen when handed out, unfrozen for everybody in one transaction. Hidden private bids, then a lottery on a drand number checked on chain (BLS12-381). [How a raise works](docs/LAUNCHPAD.md). |
| **Send** (`contracts/gifts`, `contracts/account`) | USDC in a link. Whoever opens it makes a passkey (secp256r1) and the money lands in a smart account made for it; we pay the fee. Path payments let the sender pay in XLM. |
| **Tips** (`contracts/kol`) | The contract follows a Bluesky account's key history, the signed commit and the path to the post that names an address. No sign-in, no server to trust. Unclaimed tips can be taken back after 30 days. |
| **Agents** (`packages/mcp`) | An MCP server reads coins, raises and tips, and tips a creator in USDC. |

| Contract | Address | Deploy tx |
|---|---|---|
| Coin factory | [`CB6KBFDO…HVNF`](https://stellar.expert/explorer/testnet/contract/CB6KBFDOLZVCEDBDVGBGSSFJF3S36NINDLO6LTQ3WE6OP67XTWODHVNF) | [38c19132…1020](https://stellar.expert/explorer/testnet/tx/38c191329e269ad6c70efdf9e94b1d34876f251fbeb2e0f926b94eaf08c41020) |
| Gifts and tips on a coin | [`CBIS7Q4T…KUH7`](https://stellar.expert/explorer/testnet/contract/CBIS7Q4TXMSGRFYZS5TD56KOAZN3XXD7ONHPLLNUFSFB65RYQ2ZIKUH7) | [1069c947…d3a3](https://stellar.expert/explorer/testnet/tx/1069c9475c91ce5696279fd491b87a1c4b29960c6b7e9711121fb9db9ecad3a3) |
| Bluesky tips | [`CAWZDAJR…P57W`](https://stellar.expert/explorer/testnet/contract/CAWZDAJRPE73RCEE72PGMT3FVTOVX64XYLEGDAI3PAQCYZYSGBE3P57W) | [7768923f…1854](https://stellar.expert/explorer/testnet/tx/7768923f7d812d24c0b9ea2ece020c80e9342464c7fa6ee6fd0b25a307ee1854) |
| Raises | [`CB55HOQZ…D2B2`](https://stellar.expert/explorer/testnet/contract/CB55HOQZO3IJY42GXEBBNMDC5LIESKFAHTJ5VAZIX53MZWTVURWED2B2) | [64cfa392…7299](https://stellar.expert/explorer/testnet/tx/64cfa392ba7710ed5b603a6447f6634931142923853d7d280030db1d451c7299) |
| Coin code, one contract for each coin | hash `cbcae335…dae1` | upload [dc0cbc9f…8d8a](https://stellar.expert/explorer/testnet/tx/dc0cbc9fc423af2ea81205c9047ab5179883daceac4a1bc5f26eef95357d8d8a) |
| Passkey account code | hash `ae84d2fe…7624` | upload [934c612b…e900](https://stellar.expert/explorer/testnet/tx/934c612b5e9cf1d9f0c9b649f3d08dd1014407ece0fb6e9486eeca320af8e900) |
| drand quicknet beacon (Lathra, reused) | [`CDZBPWVZ…3ZD7`](https://stellar.expert/explorer/testnet/contract/CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7) | deployed by Lathra |
| USDC (testnet SAC) | [`CBIELTK6…DAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) | Circle's testnet USDC |

The coin factory, the tips and the raises were deployed again on Dec 23 2026, after our own review. Nobody can change a contract here in place. The earlier ones keep their coins and raises: factory [`CC356IAZ…JNDK`](https://stellar.expert/explorer/testnet/contract/CC356IAZX4LX55EMU33R6WKYTCMEM66DADBWWL26CQCJGPIGGP4YJNDK), tips [`CC2VJ44D…SM26`](https://stellar.expert/explorer/testnet/contract/CC2VJ44DOGSX7CLKQJ6TN3X52XUACQYQUUF2YUPZG2D36W25HQZASM26), raises [`CCBXS2GB…Q4KJ`](https://stellar.expert/explorer/testnet/contract/CCBXS2GBZMRUSSC5FU6RK34XTTXEKK6PNWHC4SNEFV6FC2TGEYPHQ4KJ), [`CAXHNY6G…NVGO`](https://stellar.expert/explorer/testnet/contract/CAXHNY6GTSDOGQJJEHS6DNI425PQSO5CN4LIJHXYDMFA5GV2NABTNVGO).

Zinuk was called Juno until Dec 23; the contracts still carry that word. Addresses and code hashes: [`deployments/testnet.json`](deployments/testnet.json). Every flow, step by step: [docs/TESTNET.md](docs/TESTNET.md).

<p>
<img src="docs/screens/buds.jpg" width="49%" alt="The price line has stopped at the third bid: three flowers above it, two buds under water">
<img src="docs/screens/morning.jpg" width="49%" alt="Another launch in the light theme: You won 60 coins at 0.0023 USDC each, bid 0.0057">
</p>
<p>
<img src="docs/screens/startups.jpg" width="49%" alt="A raise: private round, public round, lottery and the steps that release the money">
<img src="docs/screens/send.jpg" width="49%" alt="Send: an amount, a clip and a link">
</p>

## Commands

```bash
pnpm test                      # SDK and MCP tests (the MCP tests read testnet)
pnpm test:contracts            # 122 Soroban contract tests
bash scripts/verify.sh         # everything judges need, see JUDGES.md
pnpm attacks                   # 42 attacks on our own testnet contracts, about 7 minutes: docs/ATTACKS.md
pnpm full-house coin           # 64 wallets take every place of a launch; `raise` does the same for a raise
ZINUK_WEB_URL=<address> pnpm --filter @zinuk/web e2e   # the page in Chrome, real testnet transactions
```

```
contracts/       coin · factory · gifts · kol · raise · account (soroban-sdk 30)
packages/sdk     every contract call, drand, Bluesky proofs, anchors (SEP-10/24/45), path payments
packages/mcp     4 tools for agents
apps/api         clips, captions, sample bidders, sponsored passkey accounts, Bluesky proof fetcher
apps/web         the page (Vite, React, three.js)
apps/app         the phone app (Expo)
deployments/     addresses and every run's transactions
```

More: [JUDGES.md](JUDGES.md) · [TESTING.md](TESTING.md) · [SECURITY.md](SECURITY.md) · [docs/LAUNCHPAD.md](docs/LAUNCHPAD.md) · [docs/ACTIONS.md](docs/ACTIONS.md) · [docs/ART.md](docs/ART.md) · [docs/HOSTING.md](docs/HOSTING.md)

## Prior work (disclosed)

Only work from the hackathon window is meant to be scored. This repo's first commit is 2026-12-17. Reused or ported:

- **Juno** (our earlier editions on Robinhood Chain, NEAR and Avalanche): the idea, the UI patterns, and the bonding-curve maths, ported from the NEAR edition to Rust/Soroban with the same fixture values (`contracts/coin/src/curve.rs`). The sealed-bid launch, the floor, gifts, Bluesky tips, the raise and the passkey account are new Soroban contracts. The pond, the frog, all of today's art and the web app's design were made for this hackathon.
- **The phone app** (`apps/app`) is Juno's Expo app from the NEAR edition (juno-near `491e156`, first commit here copies it unchanged: `0261115`), plus the burns, post thread, comments and save screens from the WIF edition (juno-wif `4badda1`, commit `737cc03`) and the Ask AI sheet from the Avalanche edition (juno-avax `8a3fa36`). Its layouts are kept as they were. The work in this window is everything after those copies: the data layer rewritten for Stellar (Soroban reads, the event index, signed social writes, Horizon-confirmed approvals), sealed bids and floor redemptions in place of NEAR's flows, four new screens (raises, a raise, Bluesky tips, send money), and the name, colours, light theme and art. The app stays in this repository, but it isn't released and the page doesn't link to it. It uses the same addresses as the page; since the contracts were replaced on Dec 23 it was type-checked, not run again.
- **Pictures:** none of the earlier editions' art, screenshots or phone pictures is used here any more. Everything drawn was made for this hackathon. Some files of our look before Dec 23 are still in the repository, unused (`docs/screens`, `fixtures/api-seed/media`).
- **Lathra** (our other Full Orbit entry): its deployed drand quicknet beacon contract is used for lotteries; `packages/sdk/src/drand.ts` is copied from Lathra's SDK, and `chain.ts` / `money.ts` are adapted from it.
- **Daka** (another project of ours from the same days): the anchor code (SEP-1, SEP-10, SEP-24, SEP-45) in `packages/sdk/src/anchor.ts`.
- **Pitayon** (another project of ours from the same days): the WebAuthn assertion check in `contracts/account/src/webauthn.rs`.

Sealed bids that open by themselves are not our idea: Stelvin and SealMarket had them before. The lock is drand's own [tlock-js](https://github.com/drand/tlock-js).

Prior art we learned from, credited: Zama's encrypted ICO, Boundless (Stellar milestone crowdfunding), MetaDAO raises, MagicPay social escrow, Tipper (Stellar tips), and JellyJelly's approach to candid video with money inside it (approach only; nothing of its brand, look or copy is used).

## Credits

Art made with ChatGPT's image model, from our own model sheet of the frog; what is where in [docs/ART.md](docs/ART.md), every prompt in [docs/ART-PROMPTS.md](docs/ART-PROMPTS.md). Fonts: Fredoka and Pitagon Sans Mono (OFL).

## License

MIT, Copyright (c) 2026 Nivesh Gajengi. See [LICENSE](LICENSE).
