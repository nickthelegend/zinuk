# Every flow on testnet, step by step

Every hash below is checked as `successful` on Horizon by `bash scripts/verify.sh`. Every run is by our own test wallets.

Everything up to the heading "Earlier contracts" ran on the contracts the page uses now. They were deployed on Dec 23 2026: coin factory [`CB6KBFDO…HVNF`](https://stellar.expert/explorer/testnet/contract/CB6KBFDOLZVCEDBDVGBGSSFJF3S36NINDLO6LTQ3WE6OP67XTWODHVNF), Bluesky tips [`CAWZDAJR…P57W`](https://stellar.expert/explorer/testnet/contract/CAWZDAJRPE73RCEE72PGMT3FVTOVX64XYLEGDAI3PAQCYZYSGBE3P57W), raises [`CB55HOQZ…D2B2`](https://stellar.expert/explorer/testnet/contract/CB55HOQZO3IJY42GXEBBNMDC5LIESKFAHTJ5VAZIX53MZWTVURWED2B2). All wallets are ours.

## A full launch: every place taken by its own wallet

`$FULLMRB78`, [`CBA5LAGV…7PHE`](https://stellar.expert/explorer/testnet/contract/CBA5LAGVAMXHSZ6CLJ2H3VUWEUJ36UMGLQWL5F4PFQH5XMUKVVBY7PHE): 64 bids, 64 winners, one price of 0.002 USDC. Bid 65 was refused.

| Step | Transaction |
|---|---|
| The coin is launched | [25b14d75…1a5e](https://stellar.expert/explorer/testnet/tx/25b14d757673b0b17d4c958c9a3e6a19b2b6d1e6b6610f843027bdf0882a1a5e) |
| Settled, everybody at once | [0304a383…de84](https://stellar.expert/explorer/testnet/tx/0304a3835f34fe569c86e9a914fa3ed676be42c0f1468cff910e859a9148de84) |

The settlement took 36 of 400 million instructions, 130 of 400 ledger entries, 43.6 of 132.1 KB written, 3.6 of 16.4 KB of events.

## A full raise: every place taken by its own wallet

Raise #6: 64 investors, 20 of them with a private bid as well. Investor 65 was refused, and a frozen token can't be thrown out of a wallet.

| Step | Transaction |
|---|---|
| The raise is opened | [3c7db73f…b7d0](https://stellar.expert/explorer/testnet/tx/3c7db73f3d5455091a4fcf9deecb8cbcade28cc962084ee741cdc54fd11bb7d0) |
| The lottery is drawn | [f8a41f62…e91b](https://stellar.expert/explorer/testnet/tx/f8a41f62fa57abfdd80f55574cdda5d4da822032a896b179f9b9f9f61a84e91b) |
| Launched, every token unfrozen at once | [65876869…cd2a](https://stellar.expert/explorer/testnet/tx/65876869571316de39c720b49da8bea31e0d72e5a88cc1289580b3bc02f8cd2a) |

The draw took 27 of 400 million instructions, 71 of 400 ledger entries, 32.5 of 132.1 KB written, 0.2 of 16.4 KB of events. The launch took 23 of 400 million instructions, 136 of 400 ledger entries, 10.2 of 132.1 KB written, 13.7 of 16.4 KB of events.

## A raise from start to launch, on the page

Raise #10, record [`2026-12-23T22-45-13-200Z-web-raise-launch.json`](../deployments/e2e/2026-12-23T22-45-13-200Z-web-raise-launch.json).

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

## A raise its holder stops, on the page

Raise #9, record [`2026-12-23T22-17-51-854Z-web-raise-veto.json`](../deployments/e2e/2026-12-23T22-17-51-854Z-web-raise-veto.json). The first step is claimed, the holder votes against it, and takes the locked money back.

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

## A founder who closes the token's account

Raise #5, record [`2026-12-23T22-08-33-965Z-closed-issuer.json`](../deployments/e2e/2026-12-23T22-08-33-965Z-closed-issuer.json). The lottery is drawn, then the founder closes the issuer. Everybody's leftover money comes back without the token, and the holders stop the raise and take the rest.

| Step | Transaction |
|---|---|
| Issuer account, its key kept by the founder | [e1043b81…a539](https://stellar.expert/explorer/testnet/tx/e1043b817e41ffbd5c9e698cbb15cb55e7ff88078be9f8adf63dd7b3e568a539) |
| The token's asset contract | [5778d18d…439a](https://stellar.expert/explorer/testnet/tx/5778d18d2fe7c224c2abb89998930c8612fce9d98fe99f8af03bbfdae91d439a) |
| The launchpad takes the token | [001d2889…d509](https://stellar.expert/explorer/testnet/tx/001d2889f4dac714fa9e3af8f6ccb07a2f6f17a47540b36f6c4adc27edf6d509) |
| Raise #5 opened | [132f93a0…6e58](https://stellar.expert/explorer/testnet/tx/132f93a0f7747616dba59140f57308d96ac8fa457b5c4a9e7c8c82043d286e58) |
| Anna seals a private bid with 3 USDC | [2a0dbba0…743b](https://stellar.expert/explorer/testnet/tx/2a0dbba043a1cf5d0db692de3cd29b83c3c95c727c9af488990547b26fb1743b) |
| Anna opens it: 2 USDC | [99217dd9…eb0b](https://stellar.expert/explorer/testnet/tx/99217dd9706e6862abf68284906c4f67219f62ed661392e084d3093d300deb0b) |
| Ben buys 3 tickets | [d2d4bd4e…0dfa](https://stellar.expert/explorer/testnet/tx/d2d4bd4e896602b9c61791b3b6badceeafb52fcc978d88c3c334c9fa14030dfa) |
| Cleo buys 2 tickets, more than there are | [612be98f…e31a](https://stellar.expert/explorer/testnet/tx/612be98f3048413b6a8028efc822795b66b9f458d575d1cb7ac59bea8959e31a) |
| The drand round | [8ad9da65…6cdd](https://stellar.expert/explorer/testnet/tx/8ad9da65f8e1b7ac821fcebfc8c9dfc70ec946b058d542cde3e920c4536d6cdd) |
| The lottery is drawn | [7d025d57…08ae](https://stellar.expert/explorer/testnet/tx/7d025d5779c09808988837ab336710b2f9ec42b9882e994a0538e847b59008ae) |
| The founder closes the issuer account | [7b11dbfd…a458](https://stellar.expert/explorer/testnet/tx/7b11dbfded4d86913ef7a32365e8a11f9f93e8034100f183b7c1f505df9aa458) |
| Anna claims: 1.00 USDC back, no token | [3075d732…adc2](https://stellar.expert/explorer/testnet/tx/3075d7327e8c5da1b846a242f96b0e6f85e404cc36b4eca772aec9fac2eaadc2) |
| Ben claims: 2.00 USDC back, no token | [66626035…b970](https://stellar.expert/explorer/testnet/tx/66626035182a64e23129be6960e37e213640810539359a0e3bf54a59e648b970) |
| The founder claims the first step | [15015e95…c5f9](https://stellar.expert/explorer/testnet/tx/15015e95e3a8c90d02615d296473022e6e639ad12fb5c6caefe3eb3ca05dc5f9) |
| Anna stops the money | [8c720f97…0b61](https://stellar.expert/explorer/testnet/tx/8c720f977f365491570c6ccb8cdab70c9bd83fb8df30027a58c74678d88f0b61) |
| Anna takes their share back | [5a3cae2f…5c62](https://stellar.expert/explorer/testnet/tx/5a3cae2f9b0794312bf45abab7ba45b19e79f95aca4c99cf5d056bb9fbbe5c62) |
| Ben takes their share back | [43df8d30…aaf8](https://stellar.expert/explorer/testnet/tx/43df8d3005b4a54a42f893e82a21f477cbdfc82ee70ddbc8b296a3ec8981aaf8) |
| Cleo takes their share back | [7e6523ba…3de9](https://stellar.expert/explorer/testnet/tx/7e6523badb62fbfa51861978da5408982a78f972d8ce7da4d7c117c1a0913de9) |

## A small launch, step by step

Record [`2026-12-23T21-07-37-190Z-coins.json`](../deployments/e2e/2026-12-23T21-07-37-190Z-coins.json).

| Step | Transaction |
|---|---|
| Creator: buy USDC with XLM on the DEX (path payment) | [17eedd92…76f2](https://stellar.expert/explorer/testnet/tx/17eedd92a295c8998fc256e4fcb02a257cd689ec6af300ab37c03178090776f2) |
| Fan A: buy USDC with XLM on the DEX (path payment) | [37d3dfac…b63b](https://stellar.expert/explorer/testnet/tx/37d3dfaccc3cc957ab74d75379eafae30a0d1ac73af3a63d718c688d2f0cb63b) |
| Fan B: buy USDC with XLM on the DEX (path payment) | [2dfa6f1d…b588](https://stellar.expert/explorer/testnet/tx/2dfa6f1d9d1ad47089c9b248f500cd1bee953686947bd8600bb9255bb3acb588) |
| Launch coin E2E0MK0JW via factory | [57ebde79…aa2e](https://stellar.expert/explorer/testnet/tx/57ebde794f40cf93ad509d47fc7445d77924bda8d96aefce966e335dc870aa2e) |
| A commits a sealed bid | [810b705e…4812](https://stellar.expert/explorer/testnet/tx/810b705eb6533ba54c79eb6302a55a0ea2c82a3c0ed5ca272b2a51c7c7c34812) |
| B commits a sealed bid | [21e9b994…6ec5](https://stellar.expert/explorer/testnet/tx/21e9b994aeda7b4453e40c4f587195fbc61e2aa98faf6ec692b274aba6f56ec5) |
| A reveals | [ffe6165a…6fe2](https://stellar.expert/explorer/testnet/tx/ffe6165aa8a64ec8e5cf09464300e47678a371201dfaac9405f8fdda90c16fe2) |
| B reveals | [9ae165d3…9381](https://stellar.expert/explorer/testnet/tx/9ae165d3e4f93c10d2d88f5dce63950093855c9717ad5f8738e6e8d5dbc79381) |
| Settle at one clearing price | [a3b9fc69…0f81](https://stellar.expert/explorer/testnet/tx/a3b9fc69c983c2824a80588f025e069ea7f0f49a7d6e793a8b767aae53150f81) |
| A claims refund | [2fb222ac…498f](https://stellar.expert/explorer/testnet/tx/2fb222ac0d7cadb8867786685e0264f1383081e70e393fafba99c9918278498f) |
| B claims refund | [93343d34…7eb1](https://stellar.expert/explorer/testnet/tx/93343d34b63888fba26de796ba7ab141c7204efb9f4d78381aa463cece9f7eb1) |
| A buys 20 on the curve | [0d732bad…5342](https://stellar.expert/explorer/testnet/tx/0d732badd2fad21849fa68d879367cd75356856d6ae97e6faf712e87e3d45342) |
| A sells 5 | [80e59aa0…f541](https://stellar.expert/explorer/testnet/tx/80e59aa0105b507c9fbdcbae8a7b8e752c037ebb6be9b6f7c35cea4e9de0f541) |
| B redeems 10 against the floor vault | [44efc32a…d9b8](https://stellar.expert/explorer/testnet/tx/44efc32a0e634d551f08cec9d4301050d361c7707d1b62b7955fd82c833bd9b8) |
| Creator withdraws earnings | [ac865a13…292f](https://stellar.expert/explorer/testnet/tx/ac865a13f4daf63be7aa7459a5a36d11bedd4e331026d50b013f624833b1292f) |

## A tip on Bluesky, claimed by our own test identity

Record [`2026-12-23T21-11-08-434Z-kol.json`](../deployments/e2e/2026-12-23T21-11-08-434Z-kol.json). The account `did:plc:75mfks2lqzzmym2fbpdoelq2` is ours, made for tests. No real Bluesky account has claimed a tip yet.

| Step | Transaction |
|---|---|
| Creator: buy USDC with XLM on the DEX (path payment) | [2dd8b671…2369](https://stellar.expert/explorer/testnet/tx/2dd8b67199b15c577c93c9608d7847dc4b5484e9bee6bfd99f71ab6963f12369) |
| Fan A: buy USDC with XLM on the DEX (path payment) | [c78638de…3223](https://stellar.expert/explorer/testnet/tx/c78638de277faff4220668cdba96e29b26a1aa2cf40813b2c1659a6cc6953223) |
| Fan B: buy USDC with XLM on the DEX (path payment) | [e036aaf6…376a](https://stellar.expert/explorer/testnet/tx/e036aaf6f6b6c14449921eb26a82cb62a6207f4277bd3202a725e045d3d4376a) |
| Tip a Bluesky DID 0.75 USDC (synthetic test identity) | [e91eb7bf…c192](https://stellar.expert/explorer/testnet/tx/e91eb7bfcea58952e7314dd48a33df00688fc478cc090eb58e3ec44e0ae5c192) |
| Bind the DID with an ATProto signed-commit proof (verified on chain) | [699b5e41…95c6](https://stellar.expert/explorer/testnet/tx/699b5e41227e8a334722bf33ad422186367fd230d910a8d3bbc97f1dda1f95c6) |
| Claim the DID's tips to the bound address | [18b9486d…6138](https://stellar.expert/explorer/testnet/tx/18b9486d4d37970e1c240314b7c2d82539a2afece455395f2d2b6be04ea96138) |

## An agent tips a creator

Record [`2026-12-23T21-54-26-741Z-mcp.json`](../deployments/e2e/2026-12-23T21-54-26-741Z-mcp.json).

| Step | Transaction |
|---|---|
| Agent buys USDC with XLM on the DEX (path payment) | [53a71b9a…49b0](https://stellar.expert/explorer/testnet/tx/53a71b9a0584564b007d3b43a02b8664934f3c818c2eea2debb0021f90ec49b0) |
| Zinuk_pay_bluesky: agent tips @bsky.app 1 USDC through the MCP server | [07c6bbd2…a3ae](https://stellar.expert/explorer/testnet/tx/07c6bbd2cb8a7bad36d7b65b958c858e164794d03bafc679dead19fa6266a3ae) |

## Send, claim and swap, on the page

Record [`2026-12-23T22-56-53-364Z-web-money.json`](../deployments/e2e/2026-12-23T22-56-53-364Z-web-money.json).

| Step | Transaction |
|---|---|
| Swap XLM for 5 USDC | [89295408…703f](https://stellar.expert/explorer/testnet/tx/89295408febfa8175ade7065934ffebdc85810e7b616715535ba6e2186f0703f) |
| Send 1 USDC | [8d62643f…9a5c](https://stellar.expert/explorer/testnet/tx/8d62643fbcf4d5ee492f4b9ada4720ae6d957008bc465603f88612d834cc9a5c) |
| XLM into 1 USDC for a gift | [e3e868f4…7f21](https://stellar.expert/explorer/testnet/tx/e3e868f4b1e205e50282bb0f4f51eadf1a02cd26b02c990752c071e05bcf7f21) |
| Send it | [078bdb11…5543](https://stellar.expert/explorer/testnet/tx/078bdb11ec0e36f3825f089dfdc1340c606be1ee71856f8ea237e86270065543) |
| Claim it to a passkey account, fee paid for them | [4c69de9f…3410](https://stellar.expert/explorer/testnet/tx/4c69de9fb24dae2d15ed9e9a738f4c5b6378e637febe291b1f5d93623df83410) |

## Sample raise #1: Lantern Night, a short film

Run by our labelled sample accounts.

| Step | Transaction |
|---|---|
| Owl issued the frozen SAFT LNTRN | [893db7ac…34be](https://stellar.expert/explorer/testnet/tx/893db7ac294d5e98349891f4f7a03df5e9090054f9ba836f5a894a4fb54534be) |
| Owl gave its admin to the launchpad | [b826a9be…e63d](https://stellar.expert/explorer/testnet/tx/b826a9be7829ab66bbca3d8ae50002907db628814da850058e9d54e6b79ee63d) |
| Owl locked the issuer for good | [04700c57…8f10](https://stellar.expert/explorer/testnet/tx/04700c57c110aa59bc9c1190a5f05faf25e2df4a0e0342760c9f3e1254dd8f10) |
| Owl opened raise #1 | [1c843b59…0aac](https://stellar.expert/explorer/testnet/tx/1c843b59fb8bba0b100ecb9a09b33586c0d45ab5f2f054e3bd890cbf60010aac) |
| Fox bought 3 lottery tickets | [dda1b145…bd76](https://stellar.expert/explorer/testnet/tx/dda1b14503faa890da4bb24346762b133c740e24c554e8bc3634b541a328bd76) |
| Bunny bought 4 lottery tickets | [66f0c4ce…c8d8](https://stellar.expert/explorer/testnet/tx/66f0c4ce64a7ccad82a6873969caa3125a05c8ac5c39846116cc9cac88c5c8d8) |

## Sample raise #7: Paper Boats, the game

Run by our labelled sample accounts.

| Step | Transaction |
|---|---|
| Duck issued the frozen SAFT PBOAT | [0ee0f3d5…df76](https://stellar.expert/explorer/testnet/tx/0ee0f3d5ad258146fdf1b246e37d5213dcd815fd30f3b8d9416ffc6f38cddf76) |
| Duck gave its admin to the launchpad | [0254dce0…12d8](https://stellar.expert/explorer/testnet/tx/0254dce073d645cf45d2000e2503fc4e9e093209f6cf82780cd5463a334712d8) |
| Duck locked the issuer for good | [ddd60f0f…44d3](https://stellar.expert/explorer/testnet/tx/ddd60f0fd6798d8176f600dbd12f6474eadfef159833470764f056a879cf44d3) |
| Duck opened raise #7 | [5c197966…a263](https://stellar.expert/explorer/testnet/tx/5c197966aa8ce46e96bf129189527cdc2c0c8528fd53f2f2077540c73e73a263) |
| Cat sealed a private ticket | [314f44df…ddae](https://stellar.expert/explorer/testnet/tx/314f44dfe21e748771716f3e298a04dbdcede8b33f1e27043cd7bd45a16bddae) |
| Cat opened the private ticket: 6 USDC | [f4e67106…dd04](https://stellar.expert/explorer/testnet/tx/f4e67106bd5ce4fbceeb195e11535fac09044466063fb0ecc9f58aa6b0a4dd04) |
| Fox bought 5 lottery tickets | [42c83fa0…2322](https://stellar.expert/explorer/testnet/tx/42c83fa015105eb356890a6da40f0816f2c03520a08a24daecebcfc23dd92322) |
| Bunny bought 4 lottery tickets | [8804b823…9ddf](https://stellar.expert/explorer/testnet/tx/8804b823e30cf014574b34743754194a7d30c922fe41c4b7b4c505224d579ddf) |
| Duck put drand round 35086892 on chain | [529b2f27…1e1f](https://stellar.expert/explorer/testnet/tx/529b2f27316e1ed8656c9e1579668746e4ffd298280438e589bf195f776c1e1f) |
| Duck drew the lottery | [a51355d0…468c](https://stellar.expert/explorer/testnet/tx/a51355d06a5eca3adf70acf9a2995526f067f3533d4340d5ae98b14fa807468c) |
| Cat collected the frozen SAFT and any refund | [5431dd15…ec1c](https://stellar.expert/explorer/testnet/tx/5431dd15ee9931fd85b7498b1c0bb642fcbcf7e391fe836325908375d4a1ec1c) |
| Fox collected the frozen SAFT and any refund | [9016466b…32bb](https://stellar.expert/explorer/testnet/tx/9016466b626120564316b0c9b5fe57c51d8691f5b6b7fbaa42897efd081932bb) |
| Duck claimed milestone 1 | [e3a1fd34…c94c](https://stellar.expert/explorer/testnet/tx/e3a1fd343b1b6c913558c585937ebd8f564b93f044776398a0a9eea79422c94c) |
| Duck milestone 1 paid, nobody vetoed | [84fdfcdc…c42e](https://stellar.expert/explorer/testnet/tx/84fdfcdc9d2b67eca78715fdb793323e4eace06189c9816246f2ec477eaec42e) |
| Duck claimed milestone 2 | [cda347e9…bd17](https://stellar.expert/explorer/testnet/tx/cda347e94bc36a1582616822c3515959c561a43217b55b9827cbff3063babd17) |
| Duck milestone 2 paid, nobody vetoed | [ba535309…76e2](https://stellar.expert/explorer/testnet/tx/ba535309486a076dcc8bead653762034ae36b88c796b5ffe833a5381dc7176e2) |
| Duck launched: every SAFT unfroze in one call | [63081a24…b0b8](https://stellar.expert/explorer/testnet/tx/63081a24e799c9cbbc14bf7c11609066b4388ec6a71f1de464324549fe81b0b8) |
| Bunny collected the token after the launch, free to trade | [0e6666a3…ac67](https://stellar.expert/explorer/testnet/tx/0e6666a371eb6bed90ff568b86f84b99704eb2801558a4bbe5250cc9b3d6ac67) |

## Sample coins

Eight coins posted, bid on and traded by our five labelled sample accounts. Every step is in [`deployments/samples.json`](../deployments/samples.json).

| Coin | Settled |
|---|---|
| `$DAWNSWIM` [`CBFWHWMQ…XS7R`](https://stellar.expert/explorer/testnet/contract/CBFWHWMQKTOWTYKW3SOVCPXM3K4YWMZMIXODHFXOHGDPER6CEXMFXS7R) | 0.0035 USDC in [9957a1e0…91b1](https://stellar.expert/explorer/testnet/tx/9957a1e05fba857ec018e73acd303d136b459d94286ae0ab5db42b61cc6291b1) |
| `$MOONRISE` [`CDGLYNA4…L3BS`](https://stellar.expert/explorer/testnet/contract/CDGLYNA4MYHDT6X3KY4VMA2CUYDUUNLRDCV3VPSDCZB4JN2CSCXBL3BS) | 0.0045 USDC in [b17f9389…e6d1](https://stellar.expert/explorer/testnet/tx/b17f938914bcd68ea1e00c59ead169f887b7eb96a24d3b10faeda6bcf5ebe6d1) |
| `$BUSWINDOW` [`CDWGC5EH…JVDP`](https://stellar.expert/explorer/testnet/contract/CDWGC5EHBFNPUEY3PCMBJS7NKASRKXDUKFIGF7JK367U45S3APKLJVDP) | 0.0032 USDC in [20b8e3e6…d4a0](https://stellar.expert/explorer/testnet/tx/20b8e3e68614588e98bdd37c4863f77c0d17fdd768e364d089cbd3f83293d4a0) |
| `$PAPERBOATS` [`CCJ732MI…GHWW`](https://stellar.expert/explorer/testnet/contract/CCJ732MIBOVMVNEP6BSXCFMBE4DH5IEXWOAA6CWWACHKME64J6BYGHWW) | 0.0023 USDC in [663eb6c7…82e4](https://stellar.expert/explorer/testnet/tx/663eb6c7991398262d94a084ed333abf4ab0af91e07212e27273a22c790e82e4) |
| `$LANTERNS` [`CD7FTK6C…YWLX`](https://stellar.expert/explorer/testnet/contract/CD7FTK6CFGDX6K75KLDTHV2IXFWTQTHCPBGIEQU63AT7KA6XTJGYYWLX) | 0.0037 USDC in [a0448569…bf5a](https://stellar.expert/explorer/testnet/tx/a04485692a0ad9a1ec5b701aef840946adea835e833a6f728b3a06319347bf5a) |
| `$PUDDLEDOG` [`CDUBGUPS…O3NI`](https://stellar.expert/explorer/testnet/contract/CDUBGUPSM2Z3VO6R3E65ECFCSI4Y3URYKARDPAV5C6OCQYRKCPM2O3NI) | 0.0018 USDC in [37f05a2f…9067](https://stellar.expert/explorer/testnet/tx/37f05a2fc6dae6a04cbc93856e701ed66cdb62a2401c5e6f96ea527ec8959067) |
| `$WOKFIRE` [`CCHRGWLM…2CNI`](https://stellar.expert/explorer/testnet/contract/CCHRGWLM2NB675O273HWEUYKPJAPQNJ3EVDPBWTK2BJM4E4TXYZ22CNI) | 0.0027 USDC in [77b82a09…c331](https://stellar.expert/explorer/testnet/tx/77b82a09d6ab8875eb1ad0cd77e8222d350bc40bf3b997f7cee6d410c6fbc331) |
| `$TOASTCAT` [`CBE35JTZ…ZGJX`](https://stellar.expert/explorer/testnet/contract/CBE35JTZWIPREJOOUY3RX7ZFJATDROIWBYU2ZTCUPI7TVEKVQXQ5ZGJX) | 0.0027 USDC in [5b9277cf…785e](https://stellar.expert/explorer/testnet/tx/5b9277cfb9ba8972aa21423a380bc256a665a260d4694d2ab4722b122f4a785e) |

## Earlier contracts (Dec 17 to 23 2026)

These runs were made while Zinuk was called Juno, on contracts the page no longer shows: factory [`CC356IAZ…JNDK`](https://stellar.expert/explorer/testnet/contract/CC356IAZX4LX55EMU33R6WKYTCMEM66DADBWWL26CQCJGPIGGP4YJNDK), tips [`CC2VJ44D…SM26`](https://stellar.expert/explorer/testnet/contract/CC2VJ44DOGSX7CLKQJ6TN3X52XUACQYQUUF2YUPZG2D36W25HQZASM26), raises [`CCBXS2GB…Q4KJ`](https://stellar.expert/explorer/testnet/contract/CCBXS2GBZMRUSSC5FU6RK34XTTXEKK6PNWHC4SNEFV6FC2TGEYPHQ4KJ), [`CAXHNY6G…NVGO`](https://stellar.expert/explorer/testnet/contract/CAXHNY6GTSDOGQJJEHS6DNI425PQSO5CN4LIJHXYDMFA5GV2NABTNVGO). They still stand on testnet with their coins and raises.

### A coin: sealed bids → one price → curve → floor (run `coins`, 2026-12-17)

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

The web export of `apps/app` at `/mobile`, a fresh wallet per flow, each transaction approved on the app's own sheet and then checked `successful` on Horizon by the test itself. All six flow runs (three flows at 390 and at 1440) run at the same time; every run's file is in [`deployments/e2e/`](../deployments/e2e/) (`*-app-post.json`, `*-app-money.json`, `*-app-raise.json`).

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

Raise #15, "Paper Boats, the game", went from a sealed private ticket to launch on demo timings. Its steps are in [`deployments/samples.json`](../deployments/samples.json).
