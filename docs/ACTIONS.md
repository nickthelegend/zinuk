# What a person can do

Written on Dec 23 2026, before the app changed its name from Juno to Zinuk and got a new design. It lists every action on `main` at `735abaa`; the Check column follows the branch `zinuk`.
Nothing on it may disappear. **Goes to** says where the action lives in the new design, and **Check** names what proves it still works: a browser test (`apps/web/e2e`), a look at the finished page (`by eye`), or `owed` until something does.

An address in brackets is one that keeps working after its page moves.

## Web app

### Everywhere

| # | Action | Today | Goes to | Check |
|---|---|---|---|---|
| W1 | Make a test wallet, funded with test XLM and test USDC | any page that needs one | same places | `opening.spec` |
| W2 | Get more test USDC when short | next to the button that needs it, Me | same places | owed |
| W3 | See a call's network cost, and approve or cancel it from 1 XLM up | sheet or line, before signing | same | `cost.ts` |
| W4 | Open the transaction behind any result | "On chain" links | same | `opening.spec` |
| W5 | Go to Home, Trade, Reels, Send home, Bluesky tips, Launchpad, Me, Post | rail and tab bar | Launches, Trade, Feed, Send, Tips, You, Launch | `opening.spec` (every page) |

### Landing `/`

| # | Action | Goes to | Check |
|---|---|---|---|
| W6 | Open the app, open the phone app, jump to the proof | same | `opening.spec` |
| W7 | See live counts of coins, gifts and raises, read from testnet | same | by eye |
| W8 | Replay a real settled opening | the pond, with a real opening in it | `opening.spec` (the try-out) |
| W9 | Open 6 or all proof transactions, and the contracts | same | by eye |

### Home `/app`

| # | Action | Goes to | Check |
|---|---|---|---|
| W10 | Start an opening with four sample bidders | Launches | `opening.spec` |
| W11 | Scroll the moments, play and mute a clip | Feed | owed |
| W12 | Tip a moment 0.5, 1, 2 or 5 USDC | Feed | owed |
| W13 | Send money home with a moment | Feed | owed |
| W14 | Open a moment's coin | Feed | owed |
| W15 | See the last opening, top coins and the latest transactions | Launches | by eye |

### Trade `/app/trade`

| # | Action | Goes to | Check |
|---|---|---|---|
| W16 | Go to a coin that takes bids now, or start an opening | Launches | by eye |
| W17 | Sort coins by trending, top or new, and show all | Trade | owed |
| W18 | Also show practice coins, copies and test coins | Trade | owed |

### A coin `/app/coin/:id`

| # | Action | Goes to | Check |
|---|---|---|---|
| W19 | Watch the bids arrive, the countdown and the step it is in | the pond | `opening.spec` |
| W20 | Choose how many coins (slider, 5 quick sizes) | the pond, bud width | `opening.spec` |
| W21 | Choose a top price (field, 3 quick prices) | the pond, bud height | `opening.spec` |
| W22 | Seal the bid | the pond, hold to close | `opening.spec` |
| W23 | Have the bid open by itself, or open it by hand if that failed | the pond | `opening.spec` |
| W24 | Invite the sample bidders to a coin that has none; to a launch of 1 or 2 minutes they come by themselves | the pond | `post.spec` (by themselves); button owed |
| W25 | Settle the opening | the pond | `no-inputs.test` (kit), `opening.spec` (the sample host) |
| W26 | See who bid what, who won and what came back; replay it | the pond | `opening.spec` |
| W27 | Collect coins won and USDC left over | the pond | `opening.spec` |
| W28 | Run another opening after a practice one | the pond | owed |
| W29 | Buy and sell on the curve, with a quote first | after the leap | `opening.spec` (buy); sell owed |
| W30 | Redeem at the floor | after the leap | owed |
| W31 | Withdraw creator earnings | after the leap | `no-inputs.test` (kit); button owed |
| W32 | See the curve, supply, floor, volume and trades | after the leap | by eye |
| W33 | See the sample bidders' transactions as they land | the pond | by eye |
| W34 | Play the coin's clip, share the coin, open its contract | the pond | `opening.spec` |

### Share `/share/:id`, Reels `/app/reels`, Post `/app/post`

| # | Action | Goes to | Check |
|---|---|---|---|
| W35 | Save the share picture, copy the link, share to another app, open the coin | same | `opening.spec` |
| W36 | Swipe full-screen clips, sound on and off | Feed | owed |
| W37 | Tip a reel, copy its link, send money with it, open its coin | Feed | owed |
| W38 | Record a clip with one or both cameras, swap them, stop, retake | Launch | owed (needs a camera) |
| W39 | Upload a clip, or use a sample clip | Launch | `post.spec` |
| W40 | Edit title, caption and ticker; read the alt text | Launch | `post.spec` |
| W41 | Have Claude Haiku write the words, with a hint | Launch | owed (needs a key) |
| W42 | Choose a 1 or 10 minute bidding window | Launch | `post.spec` |
| W43 | Launch the coin, and read the reason if it fails | Launch | `post.spec` |

### Send `/app/send`, Claim `/claim/:id`, Tips `/app/kol`

| # | Action | Goes to | Check |
|---|---|---|---|
| W44 | Pick a moment, an amount (or all of it), USDC or XLM, and 1 to 7 days to claim | Send | owed |
| W45 | Send it, copy the link, share it, send another | Send | owed |
| W46 | See what was sent, and take back an expired one | Send | owed |
| W47 | Claim a gift with a passkey, without a wallet | Claim | owed |
| W48 | Cash out claimed money at the test anchor | Claim | owed |
| W49 | Find a Bluesky account and tip it | Tips | owed |
| W50 | Copy the claim text, open Bluesky, paste the post link and claim | Tips | owed |

### Launchpad `/app/launch`, a raise `/app/launch/:id`

| # | Action | Goes to | Check |
|---|---|---|---|
| W51 | See every raise, with test runs on request | Launches, filter Startups [`/app/launch`] | by eye |
| W52 | Start a raise: name, token code, who can join privately | Launches | owed |
| W53 | Seal a private bid, and open it later | the raise | owed |
| W54 | Enter the public round with 1 to 5 tickets | the raise | owed |
| W55 | Bring in the drand round and draw the lottery | the raise | owed |
| W56 | Claim tokens, or a refund | the raise | owed |
| W57 | As founder: claim a milestone with a link to the proof | the raise | owed |
| W58 | As holder: veto a milestone, then take a share back | the raise | owed |
| W59 | Release a milestone nobody stopped, open its proof | the raise | owed |
| W60 | As founder: launch, which unfreezes every holder | the raise | owed |

### Me `/app/me`

| # | Action | Goes to | Check |
|---|---|---|---|
| W61 | See balances, posts, coins held and bids | You | owed |
| W62 | Open any of them | You | owed |
| W63 | See badges earned on chain | You | owed |
| W64 | Copy the address, open the account on chain | You | owed |
| W65 | Cash out, from the wallet or a passkey account | You | owed |
| W66 | Remove the wallet's key from this browser | You | owed |

## Phone app `/mobile`

It keeps its layouts, so every action stays on its screen. It gets the name, both themes and the new art.

| # | Screen | Action | Check |
|---|---|---|---|
| P1 | any | Make a testnet wallet; approve or reject every call after seeing what it does and costs | `juno.spec` |
| P2 | any | Create: a post, a raise, a tip or money home | `screens.spec` |
| P3 | Feed | Switch between For you and Following; play the reels row | owed |
| P4 | Feed | Like, comment, share, buy, bid; follow the author; open the coin, the author and the thread | owed |
| P5 | Thread | Read replies, write one | `juno.spec` |
| P6 | Leaderboard | Rank posts or traders; open one; trade from the list; show test coins | owed |
| P7 | Reels | Swipe; tap for sound; double tap to like; hold to pause; follow; share; open the post | owed |
| P8 | Reels | Buy or sell from the reel | owed |
| P9 | Post | Take a photo, choose a photo or a clip, paste an image link, or use a sample | `juno.spec` |
| P10 | Post | Name, caption, 1 or 10 minute window; launch; open the receipts | `juno.spec` |
| P11 | Coin | Place a sealed bid, reveal it, settle, claim the refund | `juno.spec` |
| P12 | Coin | Buy, sell and redeem on the number pad, with quick sizes and a slippage guard | `juno.spec` |
| P13 | Coin | Read the price over a chosen time, the depth, activity, holders and details; copy any of them | `screens.spec` |
| P14 | Coin | Comment; ask the AI about the coin, with 4 ready questions | `juno.spec` |
| P15 | Coin | Watch it; set a price alert; plan a daily, weekly or monthly buy, with a goal; pay into the plan | `juno.spec` (watch), rest owed |
| P16 | Coin | Share, open the creator, claim creator fees | owed |
| P17 | Trader | Follow, see results, holdings and trades, buy what they hold | owed |
| P18 | Launchpad | See raises, show test raises, start one | `juno.spec` |
| P19 | Raise | Everything in W53 to W60 | `juno.spec` |
| P20 | Bluesky tips | Find, tip, copy the claim text, open Bluesky, claim | `juno.spec` |
| P21 | Send home | Pick a post, amount and days; send; copy or share the link; take back | `juno.spec` |
| P22 | Redemptions | See every redemption at the floor, and open its transaction | `screens.spec` |
| P23 | Profile | Swap XLM for USDC, copy the account, see holdings, posts and activity | `juno.spec` |
| P24 | Profile | Open the explorer, sign out | owed |

## Agents (MCP)

| # | Tool | Action |
|---|---|---|
| A1 | `juno_coins` | List coins with phase, price, floor and volume |
| A2 | `juno_raises` | List raises with status and milestones |
| A3 | `juno_bluesky_tips` | Tips waiting for a Bluesky account, and its proven address |
| A4 | `juno_pay_bluesky` | Pay a Bluesky account in test USDC |

A new name for a tool keeps the old one working.
