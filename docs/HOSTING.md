# Zinuk online

Online since Dec 24 2026, 00:19 UTC: https://zinuk-stellar.vercel.app. This is what the public copy needs and how it is run.
A box is ticked when the code is there and a test proves it.

## Shape

| Part | Where | What it holds |
|---|---|---|
| Page | `https://zinuk-stellar.vercel.app` | the built web app, without the phone app |
| Server | `/opt/hk/zinuk/`, `https://zinuk-api.201-18-198-162.sslip.io` | the API in `apps/api`: clips, sample bidders, fee sponsor, event index |
| Chain | Stellar testnet | the contracts in `packages/sdk/src/network.ts`, storage paid until Feb 21 2027 at the earliest; every use of a coin moves its date on |

The page's address is final from the first visitor on: a passkey belongs to it for good.
The page calls the server directly (`VITE_ZINUK_API`), because clips are too big for a proxy. The server answers only that origin (`ZINUK_ORIGIN`).
Launching, bidding, trading and raising go from the browser straight to testnet. If the server is down, those still work for coins already open; clips, practice launches, gifts and Bluesky claims don't.

## Size

| | On the server, Dec 24 | Hard limit |
|---|---|---|
| Memory | 74 to 87 MB, with launches running | 300 MB for the container, 160 MB for the Node heap |
| Seed clips and records | 11 MB | part of the image |
| Uploads | 20 MB a clip | 2 GB and 2,000 files in all |
| Log | a few lines a day | 3 files of 10 MB |
| Processor | mostly waiting for testnet | 0.5 of one CPU |

No database and no published port. It runs without root and read-only, with two volumes: `data` (clips, index) and `secrets` (keys).

## Keys

All new, made on the server at first start, mode 600, on the `secrets` volume. No contract knows any of them, so losing them loses test money and nothing else.

| Key | Pays for | One use costs |
|---|---|---|
| Fee sponsor | passkey accounts, gift claims, Bluesky claims | to be measured |
| 15 sample accounts, three casts (one seed) | practice launches | launch 0.31, bid 0.12, settle 0.08 XLM: about 1 XLM a launch |
| 8 accounts that open bids (the same seed) | bids whose tab is closed | 0.0006 XLM a bid, 0.04 XLM for a launch with all 64 places taken |
| 3 founders, 6 investors (the same seed) | the startup a visitor stops | about 4.6 XLM each time; 4 of them stay in the token's locked account |

Friendbot gives each account 10,000 XLM once. A host pays about 0.4 XLM a launch, so one lasts for about 25,000. USDC is bought on the testnet exchange when an account falls under 1.5. The eight that open bids are looked at every half hour and filled up from friendbot under 500 XLM; `/api/health` says how many have money, how much, and how many bids wait (`bell`).

## Before strangers may use it

- [x] **Uploads go to disk as they arrive.** Until now a clip of up to 60 MB was held in memory, so five at once would have passed the limit. Now: 20 MB a clip, 5 MB a picture, two at a time.
- [x] **Uploads have a total.** 10 an hour for each visitor, 2 GB in all. An upload that never became a launch is deleted after a day. When it is full: "There is no room for new clips here today. Pick a sample clip."
- [x] **A visitor is counted by their own address.** Behind the proxy everybody has the proxy's, so all visitors would share one budget. Set `ZINUK_PROXY_HEADER=x-real-ip`, which Traefik overwrites; without the setting the header is ignored.
- [x] **Every route that costs something has a limit**, for each visitor and for the day. The numbers are in `apps/api/src/guard.ts`.
- [x] **One person alone can always finish a launch.** Sample accounts come in casts of five, each good for three launches at the same time; `ZINUK_CASTS=3` makes nine. When all are busy, the page waits its turn and says how many seconds. To a visitor's own launch of 1 or 2 minutes they come by themselves; a longer one has a button.
- [x] **A restart loses no launch.** The sample bidders' sealed bids are written to disk before they are sent. Tried with four launches at once and `kill -9` while bids were arriving: all four settled after the restart.
- [x] **A restart loses no sealed bid.** The locked bids are a file on the `data` volume. Tried with `kill -9` between sealing and the bell: all of them opened. But a server that is down through a whole opening costs every bidder with a closed tab 1%, so new versions go online between launches.
- [x] **A startup to stop is there at once.** Every raise needs a token of its own, for good, and making one takes half a minute, so three are kept ready. Six can run at the same time, 10 an hour for each visitor and 300 a day. A restart goes on from what the chain says; tried with `kill -9` in the middle. `ZINUK_STOP=off` in front of `docker compose … up -d` is the switch: no new ones, and those that run go on to their end.
- [x] **Bluesky look-ups stay outside.** The claim fetches from an address that the visitor's own Bluesky record names. It has to be `https` and public, checked where the connection is made; 10 seconds, 2 MB, no redirects.
- [x] **The event list is small.** Every open home page asked for 400 KB every 20 seconds. Now it is packed once per change (100 KB), and the answer is "nothing new" (304) in between.
- [x] **An idle connection stays open longer than the proxy's.** Node closes one after 5 seconds, Traefik keeps it for 90, and a call in between is a 502 that the server never saw. Now 120 seconds, and a stop takes under 10.
- [x] **A half-dead testnet is said in a sentence.** One line over every page: "Testnet isn't answering. Still trying." Nothing is called missing or empty meanwhile, a call without an answer ends after 20 seconds, and the page goes on by itself. The browser test cuts testnet off on eight pages.
- [x] **A clip can be taken down**, and stays down: `pnpm --filter @zinuk/api takedown <coin address, post id or clip address> "why"`. The file, its poster, its title and its words are deleted while the server runs, and the same file is refused from then on. The coin itself is a contract that nobody can delete.

- [x] **A stranger's clip waits before others find it.** It shows at once on its own launch page, to anybody with the link, under You, and in the lists of the browser that posted it. Launches, Trade, Feed and the landing leave it out until somebody has looked at that post. So do a stranger's words on one of our sample clips. Practice launches, and our samples posted again under their own words, are listed at once. A coin launched without this server is not listed, whatever clip and name it took.

## Looking at strangers' clips

On the server, or with `pnpm --filter @zinuk/api waiting` and so on in a copy of your own:

```bash
look() { docker exec zinuk-server-1 node --conditions=source --import tsx src/look.ts "$@"; }
look                                      # what waits: the words, the wallet, the page to open
look <coin address or post id>            # looked at: everybody's lists show it from now on
docker exec zinuk-server-1 node --conditions=source --import tsx src/takedown.ts <coin address or post id> "why"
```

It works at once, without a restart. What was looked at is that one post: the same clip under other words waits again. Look at the words too. If one of our own sample clips waits here under other words, leave it waiting: `takedown` would delete our sample with it.

## No key for Claude here

The server has no Anthropic key. The button says "Setup required" and people write the words themselves. With one, the limits would be 5 an hour for each visitor and 100 a day in all.

## Bringing a new version online

1. The server first: copy the commit (`git archive`) to `/opt/hk/zinuk/<commit>`, write the full commit into `COMMIT`, build with `nice` and the shared build lock, then `ZINUK_COMMIT=$(cat COMMIT) docker compose -f deploy/compose.yml up -d`. `/api/health` says which commit runs.
2. The page: in a clean checkout, `bash deploy/page.sh <new folder>`. It builds for that server, scans the result for keys and for paths of the computer it was built on, and says how to upload it. `/commit.txt` says which commit it is.
3. Check as a stranger: 390 and 1440, one launch from start to end with a new wallet, a gift link, a share link opened directly.
4. Compare `free -m` and `docker stats` before and after. If another app on the box suffers, ours stops.

To stop it: `docker compose -f deploy/compose.yml down` in the folder that runs, without `-v`, so that the clips and keys stay.
