# What Zinuk refuses

We attacked our own contracts on Stellar testnet: 42 tries, and each was refused. The failed transactions are linked below. Each attack has a test as well, and a few are only tests.

Try it yourself. It takes about seven minutes, makes its own throwaway accounts and needs no key:

```bash
pnpm attacks
```

It sends every attack as a real transaction, reads the contract's reason out of the failed one, and ends with an error if anything gets through or fails for another reason. An attack that fails because the attempt itself was broken doesn't count. The run below is from Dec 30 2026: [deployments/attacks.json](../deployments/attacks.json).

Refused doesn't mean safe. Read [what it does not stop](#what-it-does-not-stop) as well. Nobody outside has audited it.

## A coin's launch

| Somebody tries to | The contract answers | The test | On testnet |
|---|---|---|---|
| Buy before everybody else, as a sniper does | `NotSettled` | [`snipe_attack_early_reveal_and_early_curve_buy_are_refused`](../contracts/coin/src/test.rs#L136) | [cb584b29…1745](https://stellar.expert/explorer/testnet/tx/cb584b29adafa4253cd1b48dfc4d36e07e6dcd26edf3afb7e24da9ec734b1745 "failed") |
| Open a bid while others still bid | `RevealWindow` | [`snipe_attack_early_reveal_and_early_curve_buy_are_refused`](../contracts/coin/src/test.rs#L136) | [5d185840…5132](https://stellar.expert/explorer/testnet/tx/5d185840e76708e85c19068dd7e298c776d85f5cb0a9f79ab9aef013c0c75132 "failed") |
| Bid late, after reading an opened bid | `CommitClosed` | [`snipe_attack_commit_after_window_is_refused`](../contracts/coin/src/test.rs#L127) | [3c392676…3ebf](https://stellar.expert/explorer/testnet/tx/3c392676ae06c7bc9c2f98254971ac6e2be7f0a6592db6a7195bbf3e915b3ebf "failed") |
| Open somebody's bid with a guess | `HashMismatch` | [`reveal_must_fit_escrow_and_match_hash`](../contracts/coin/src/test.rs#L270) | [11a1b3ec…366f](https://stellar.expert/explorer/testnet/tx/11a1b3ecc232ae7679c16062095f3b06986f927387a122617d52a68b493a366f "failed") |
| Copy a sealed bid, then open the copy with the original's numbers | `HashMismatch` | [`copied_commitment_cannot_be_revealed_by_someone_else`](../contracts/coin/src/test.rs#L259) | [ddc5ebc5…4456](https://stellar.expert/explorer/testnet/tx/ddc5ebc5d7ba5bbd01562f31ab5eb53078f10783e60e9cc1655a76e2231c4456 "failed") |
| Bid without a deposit | `BadEscrow` | [`a_bid_without_the_money_behind_it_is_refused`](../contracts/coin/src/test.rs#L296) | [4b702ddd…fa8e](https://stellar.expert/explorer/testnet/tx/4b702dddca91d9e5a0e2a3fd5f0a1c412a9fe9e2b05dc006359647897057fa8e "failed") |
| Bid with money that isn't there | `BalanceError`, from USDC itself | [`a_bid_without_the_money_behind_it_is_refused`](../contracts/coin/src/test.rs#L296) | [81123f1b…08a3](https://stellar.expert/explorer/testnet/tx/81123f1b765dae438fe094e7c10071a467042f6b5d2322f1597ed05a0a1808a3 "failed") |
| Open a bid higher than its deposit | `EscrowTooSmall` | [`reveal_must_fit_escrow_and_match_hash`](../contracts/coin/src/test.rs#L270) | [bccf2b95…9a78](https://stellar.expert/explorer/testnet/tx/bccf2b9522807f1314acc85553fcaafd89a59c2897708525d92be9ea46499a78 "failed") |
| Bid a second time from the same wallet | `DuplicateBid` | [`bid_rules`](../contracts/coin/src/test.rs#L281) | [e227cc1b…f679](https://stellar.expert/explorer/testnet/tx/e227cc1b104f66a3f58cb4e7f85bfecd47331e21641e1f9db7f893f59100f679 "failed") |
| Wait for the final price, then open a bid | `RevealWindow`, and 1% of the deposit is gone | [`late_reveal_is_refused_and_unrevealed_bid_pays_one_percent`](../contracts/coin/src/test.rs#L217) | [75254e88…d37a](https://stellar.expert/explorer/testnet/tx/75254e888949f668644b1736e48ad80fdbf90a1fc0f77e6971fd24ce28ddd37a "failed") |
| End the opening while bids are still closed | `SettleWindow` | [`early_settle_attacks_are_refused`](../contracts/coin/src/test.rs#L168) | [a4c5e7ab…ab50](https://stellar.expert/explorer/testnet/tx/a4c5e7ab3ef97cba0b1f747ea5b9c548500bfe12df50a52f8a0135960207ab50 "failed") |
| Settle again to change the result | `AlreadySettled` | [`early_settle_attacks_are_refused`](../contracts/coin/src/test.rs#L168) | [9d6dfbf6…eb73](https://stellar.expert/explorer/testnet/tx/9d6dfbf6b3248e85c1845099c8f89118161511c94e9a1f6fbf53d6784da1eb73 "failed") |
| Collect the same deposit twice | `NothingToClaim` | [`double_claim_is_refused`](../contracts/coin/src/test.rs#L237) | [d31a530b…a486](https://stellar.expert/explorer/testnet/tx/d31a530bd869491ec950aa15f06f2ea7719c10f28842a5f2acb71ec42321a486 "failed") |
| Launch a second coin under the same name | `SlugTaken` | [`slugs_are_unique_and_windows_bounded`](../contracts/factory/src/test.rs#L76) | [f2a13353…ee87](https://stellar.expert/explorer/testnet/tx/f2a133530497698b7bbbdad9265a5d966c9bf4ba5487b7b425dc7890e059ee87 "failed") |
| Launch under a name that only looks the same | `BadSlug` | [`names_that_look_alike_are_refused`](../contracts/factory/src/test.rs#L93) | Test only |
| Move somebody else's coins | The signature is not theirs | [`a_strangers_signature_takes_neither_coins_nor_earnings`](../contracts/coin/src/test.rs#L377) | [f6c5f07d…8637](https://stellar.expert/explorer/testnet/tx/f6c5f07d01cce33a4da6002fca3b15bf37b7efb7da6042e7b2e8326717328637 "failed") |
| Take the founder's earnings | The signature is not theirs | [`a_strangers_signature_takes_neither_coins_nor_earnings`](../contracts/coin/src/test.rs#L377) | [acaceaec…612c](https://stellar.expert/explorer/testnet/tx/acaceaeccb3380cd0e77289593a7b65f1372f8867427b3fb624e3f23d1ab612c "failed") |
| Take the founder's earnings twice | `NothingToClaim` | [`creator_earnings_only_to_creator`](../contracts/coin/src/test.rs#L366) | [4cb69681…dfad](https://stellar.expert/explorer/testnet/tx/4cb69681b9dcf19290fec359c205a556e77f67d257307fc74b27325b2d7ddfad "failed") |
| Cash in coins at the floor without having any | `Balance` | [`nobody_cashes_in_coins_that_are_not_there`](../contracts/coin/src/test.rs#L395) | [d39b421a…02d3](https://stellar.expert/explorer/testnet/tx/d39b421a8c067a5799e6ea23b6a8b068dc7d13a84e882ae1a66697e742e002d3 "failed") |
| Sell the curve more than it ever sold | `BadQuantity` | [`nobody_cashes_in_coins_that_are_not_there`](../contracts/coin/src/test.rs#L395) | [5c52e30e…5fa2](https://stellar.expert/explorer/testnet/tx/5c52e30ec3f638ffe55d1f78573ef0485fddb48cb0a8dfd369581d28015b5fa2 "failed") |
| Drain the curve by buying and selling | It lets them, and they lose. 20 coins cost 0.11608 USDC and brought 0.08274 back | [`round_trip_never_profits`](../contracts/coin/src/test.rs#L341)<br>[`no_round_trip_pays_and_everything_can_be_taken_out`](../contracts/coin/src/test.rs#L873)<br>[`after_a_rise_and_a_fall_nobody_drains_the_floor`](../contracts/coin/src/test.rs#L714) | [bb9c2838…66a9](https://stellar.expert/explorer/testnet/tx/bb9c2838f784d0431754491c757231f1735a97ed491150b60a65f9877fb366a9), then [870eeaba…b823](https://stellar.expert/explorer/testnet/tx/870eeaba0351ed9b8ae8c707d48fffaaa4f1fc2063fa7492e0de6184038db823) |

## A startup's raise

| Somebody tries to | The contract answers | The test | On testnet |
|---|---|---|---|
| Open a raise with somebody else's token | `SaftTaken` | [`a_token_belongs_to_one_raise`](../contracts/raise/src/test/attacks.rs#L41)<br>[`nobody_else_can_raise_with_your_token`](../contracts/raise/src/test/attacks.rs#L591) | [27a1ca8d…a292](https://stellar.expert/explorer/testnet/tx/27a1ca8d3ef839b58d1e8f0617fe1312082c67ae43e38b1ea687a422ce13a292 "failed") |
| Bid in the private round without an invitation | `NotAllowlisted` | [`windows_and_allowlist_are_enforced`](../contracts/raise/src/test.rs#L260) | [28b522f8…f361](https://stellar.expert/explorer/testnet/tx/28b522f89af488483e8b407f9beed2d7df55e96ca2ce6ebfead204132df5f361 "failed") |
| Buy before the public sale | `Window` | [`windows_and_allowlist_are_enforced`](../contracts/raise/src/test.rs#L260) | [36165396…e3a1](https://stellar.expert/explorer/testnet/tx/361653969e06b35798fefe87600c05b88fe229bad9f805b44fce656fb517e3a1 "failed") |
| Take more tickets than allowed | `TicketLimit` | [`windows_and_allowlist_are_enforced`](../contracts/raise/src/test.rs#L260) | [a27f8b18…6b96](https://stellar.expert/explorer/testnet/tx/a27f8b1857c5ff31dc83332b8b2301ad95b86ad75477e06ee0f1911d0d7d6b96 "failed") |
| Give friends more than the private round's share | The rest of their bids comes back | [`many_friends_never_get_past_the_private_cap`](../contracts/raise/src/test/attacks.rs#L154) | Test only |
| Draw the lottery before the sale ends | `Window` | [`a_founder_gets_no_money_before_the_draw_and_no_step_out_of_order`](../contracts/raise/src/test/attacks.rs#L994) | [7ecfc034…2cca](https://stellar.expert/explorer/testnet/tx/7ecfc0345db9e491698a91af4fcee48f841f2a80bec557459a7ad638cd652cca "failed") |
| Draw again for a better result | `AlreadyDrawn` | [`windows_and_allowlist_are_enforced`](../contracts/raise/src/test.rs#L260) | [2d21de59…9867](https://stellar.expert/explorer/testnet/tx/2d21de5960b075c7f6d17aba4f63c4ba133af2d841689a74b235fb65ae219867 "failed") |
| Collect twice | `AlreadyClaimed` | [`lottery_on_a_real_drand_round_then_milestones_then_launch`](../contracts/raise/src/test.rs#L170) | [ecfb7258…d625](https://stellar.expert/explorer/testnet/tx/ecfb725877eaebb9fd4d33d18318b5c0a2bc5a49247c94c3320473d734f6d625 "failed") |
| Sell the token before the launch | `BalanceDeauthorizedError`, from the token itself | [`lottery_on_a_real_drand_round_then_milestones_then_launch`](../contracts/raise/src/test.rs#L170) | [c99246a2…475d](https://stellar.expert/explorer/testnet/tx/c99246a29854a00092f6be4a9a98a717a03220dd54941a0bad084786cc8e475d "failed") |
| As the founder, print more tokens | The signature is not theirs | [`only_the_founder_reports_a_step_and_nobody_prints_tokens`](../contracts/raise/src/test/attacks.rs#L1012) | [5c20f36a…f0a7](https://stellar.expert/explorer/testnet/tx/5c20f36a5ec4cbb72a5913444eddb26b95527823315084212f51eb5b2073f0a7 "failed") |
| As the founder, take the money before the draw | `MilestoneState` | [`a_founder_gets_no_money_before_the_draw_and_no_step_out_of_order`](../contracts/raise/src/test/attacks.rs#L994) | [b0a22e94…2d10](https://stellar.expert/explorer/testnet/tx/b0a22e94d1aa7732134954930010804740cb9fc7ef6f3ac13e1da560205c2d10 "failed") |
| As the founder, skip to the last step's money | `MilestoneState` | [`a_founder_gets_no_money_before_the_draw_and_no_step_out_of_order`](../contracts/raise/src/test/attacks.rs#L994) | [6a13b54b…db5b](https://stellar.expert/explorer/testnet/tx/6a13b54bf7358ba7a4390f1ec9328f9a08b882bf4a43e902c2aff48da45ddb5b "failed") |
| As the founder, report a step and take its money at once | `Window` | [`lottery_on_a_real_drand_round_then_milestones_then_launch`](../contracts/raise/src/test.rs#L170) | [5b36f2cc…affb](https://stellar.expert/explorer/testnet/tx/5b36f2cc54c59935e404d545b42c5d2c26497f438dc4d98a7fea18beac49affb "failed") |
| As the founder, take the money of a stopped raise | `Vetoed` | [`holder_veto_stops_releases_and_refunds_the_rest`](../contracts/raise/src/test.rs#L233) | [066afb09…b476](https://stellar.expert/explorer/testnet/tx/066afb09a720f2d8279575b8c76a417972be60ab8b95adb3bdcc5fd7e162b476 "failed") |
| As the founder, close the token's account and keep the money | Holders stop the raise and are paid back | [`a_founder_who_breaks_the_token_cannot_keep_the_money`](../contracts/raise/src/test/attacks.rs#L540)<br>[`nor_can_they_after_a_veto`](../contracts/raise/src/test/attacks.rs#L549) | [7b11dbfd…a458](https://stellar.expert/explorer/testnet/tx/7b11dbfded4d86913ef7a32365e8a11f9f93e8034100f183b7c1f505df9aa458): closed. [3075d732…adc2](https://stellar.expert/explorer/testnet/tx/3075d7327e8c5da1b846a242f96b0e6f85e404cc36b4eca772aec9fac2eaadc2): money out. [8c720f97…0b61](https://stellar.expert/explorer/testnet/tx/8c720f977f365491570c6ccb8cdab70c9bd83fb8df30027a58c74678d88f0b61): stopped |
| As the founder, disappear | One holder's vote is enough after 360 days | [`a_founder_who_stops_can_be_stopped`](../contracts/raise/src/test/attacks.rs#L253) | Test only |
| Report a step as done without being the founder | The signature is not theirs | [`only_the_founder_reports_a_step_and_nobody_prints_tokens`](../contracts/raise/src/test/attacks.rs#L1012) | [8e6534ea…fcdc](https://stellar.expert/explorer/testnet/tx/8e6534ea49b62e072462e46e6dff4b35b51c037da1d9d601108b9df0faccfcdc "failed") |
| Vote without having invested | `NoWeight` | [`tokens_from_outside_the_raise_have_no_vote`](../contracts/raise/src/test/attacks.rs#L76) | [894e8a81…0b4e](https://stellar.expert/explorer/testnet/tx/894e8a81712369ac8aa08685af6fb62c9978e5219a009540ee096f099efc0b4e "failed") |
| Take the money back twice | `NothingToClaim` | [`holder_veto_stops_releases_and_refunds_the_rest`](../contracts/raise/src/test.rs#L233) | [d2a134e5…a6f6](https://stellar.expert/explorer/testnet/tx/d2a134e5ab3456721624ea45d1a87668bd19eb8843241079b07fd25bc02aa6f6 "failed") |

## Gifts, tips and passkeys

| Somebody tries to | The contract answers | The test | On testnet |
|---|---|---|---|
| Copy a friend's claim of a gift and point it at oneself | The signature is for another address | [`copied_claim_cannot_be_redirected`](../contracts/gifts/src/test.rs#L76) | [160bce4a…af7c](https://stellar.expert/explorer/testnet/tx/160bce4a5a3b15dddf66bbaa0e80e950721798a6ed12430351bea92c7d3caf7c "failed") |
| Claim the same gift twice | `NotOpen` | [`double_claim_is_refused`](../contracts/gifts/src/test.rs#L95) | [119bb7f0…1141](https://stellar.expert/explorer/testnet/tx/119bb7f0c10cb3727430e08ea8e951448724eaa0f82c44b70a6209976a741141 "failed") |
| As the sender, take a gift back while its link is good | `NotExpired` | [`expiry_refunds_the_sender_and_blocks_late_claims`](../contracts/gifts/src/test.rs#L108) | [a6614123…94e3](https://stellar.expert/explorer/testnet/tx/a66141232e2d8ab6d079b10c7415b92224ce2a50a5c6dd524704ae84c01b94e3 "failed") |
| Take the tips of a Bluesky account nobody has linked | `NotBound` | [`k256_identity_binds_and_claims_tips`](../contracts/kol/src/test.rs#L185) | [23ffcb0b…f306](https://stellar.expert/explorer/testnet/tx/23ffcb0bf6a71d95952c3bd38c798509de29da17297e6284522156cdc33cf306 "failed") |
| Claim an account with a post that names somebody else | `NoClaimText` | [`proof_cannot_be_redirected_to_another_address`](../contracts/kol/src/test.rs#L223) | [e0185bd0…c654](https://stellar.expert/explorer/testnet/tx/e0185bd010009ba0115372a0b2185cffe6aa70e6dd927ac645489d6f7a82c654 "failed") |
| Change the post so that it names oneself | `BadRecord` | [`tampering_with_the_real_proof_is_caught`](../contracts/kol/src/test.rs#L135) | [a846d98d…b70a](https://stellar.expert/explorer/testnet/tx/a846d98ddb38fb11aad75a7cf57390b01fb5f751d4c3a6d50298fae3f119b70a "failed") |
| Take an account back with an older post | `StaleProof` | [`an_older_post_cannot_take_the_account_back`](../contracts/kol/src/test.rs#L462) | Test only |
| Hide one's address in a link card of somebody's post | `NoClaimText` | [`a_link_card_does_not_name_an_address`](../contracts/kol/src/test.rs#L407) | Test only |
| Take a tip back before its 30 days are over | `TooEarly` | [`unclaimed_tips_refund_after_30_days`](../contracts/kol/src/test.rs#L241) | [65e42324…eaeb](https://stellar.expert/explorer/testnet/tx/65e4232402a510d6e7b93f14402cbdf59bead89092ae64c431aec6a8cf50eaeb "failed") |
| Use a passkey account with a wrong key, or without the person | Refused | [`wrong_payload_or_unknown_key_or_no_presence_fails`](../contracts/account/src/test.rs#L51) | Test only |

## What it does not stop

- **One person with many wallets.** The contract sees wallets, not people. Somebody who sends 64 small bids first fills an opening, for about 6.40 USDC tied up until it ends, or 0.064 USDC if none is ever opened. Raises have 64 places as well.
- **A price driven up to your own bid.** Bids open one after the other. A founder who also bids can wait, read what is open, and open only what suits them. You never pay more than you bid, but you can pay all of it: [`a_creator_who_waits_can_raise_the_price_up_to_a_fans_own_bid`](../contracts/coin/src/test.rs#L535) has a fan paying 4.90 USDC instead of 1.00. A bid left closed costs its owner only 1% of the deposit.
- **A founder who votes for themselves.** With enough of their own tokens under other names, the others can't reach the veto.
- **A founder who lies about a step.** The contract takes any text as proof. It gives holders time to look and to stop the money. If they don't, it goes out.
- **New tokens from an issuer that was never locked.** The contract can't see that. Our app checks it before it lists a raise, and explains [what can still slip through](../SECURITY.md#what-each-contract-defends-against).
- **A gift link in the wrong hands.** Whoever has the whole link can claim it.
- **Whoever controls a Bluesky account's keys** can claim its tips. An old claim post counts too, until a newer one is used.
- **Our server or drand being away.** Bids open by themselves only with both. Without them, your browser has to do it in time. [What you trust](../SECURITY.md#bids-that-open-by-themselves).
- **A price that falls.** It can fall to the floor. Only the floor per coin holds.

More, with numbers: [SECURITY.md](../SECURITY.md#known-gaps).
