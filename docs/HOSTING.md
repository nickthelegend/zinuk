# Putting Zinuk online

What the public copy needs, written on Dec 23 2026, before it is built. Nothing is online yet.
A box is ticked when the code is on the branch and a test proves it.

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

Measured on Dec 23 on a Mac, to be measured again on the server.

| | Today | Hard limit |
|---|---|---|
| Memory, idle | 61 MB | 300 MB for the container, 160 MB for the Node heap |
| Seed clips and records | 11 MB | part of the image |
| Uploads | 20 MB a clip | 2 GB and 2,000 files in all |
| Log | no limit | 3 files of 10 MB |
| Processor | mostly waiting for testnet | 0.5 of one CPU |

No database and no published port. It runs without root and read-only, with two volumes: `data` (clips, index) and `secrets` (keys).

## Keys

All new, made on the server at first start, mode 600, on the `secrets` volume. No contract knows any of them, so losing them loses test money and nothing else.

| Key | Pays for | One use costs |
|---|---|---|
| Fee sponsor | passkey accounts, gift claims, Bluesky claims | to be measured |
| 15 sample accounts, three casts (one seed) | practice launches | launch 0.31, bid 0.12, settle 0.08 XLM: about 1 XLM a launch |

Friendbot gives each account 10,000 XLM once. A host pays about 0.4 XLM a launch, so one lasts for about 25,000. USDC is bought on the testnet exchange when an account falls under 1.5.

## Before strangers may use it

- [x] **Uploads go to disk as they arrive.** Until now a clip of up to 60 MB was held in memory, so five at once would have passed the limit. Now: 20 MB a clip, 5 MB a picture, two at a time.
- [x] **Uploads have a total.** 10 an hour for each visitor, 2 GB in all. An upload that never became a launch is deleted after a day. When it is full: "There is no room for new clips here today. Pick a sample clip."
- [x] **A visitor is counted by their own address.** Behind the proxy everybody has the proxy's, so all visitors would share one budget. Set `ZINUK_PROXY_HEADER=x-real-ip`, which Traefik overwrites; without the setting the header is ignored.
- [x] **Every route that costs something has a limit**, for each visitor and for the day. The numbers are in `apps/api/src/guard.ts`.
- [x] **One person alone can always finish a launch.** Sample accounts come in casts of five, each good for three launches at the same time; `ZINUK_CASTS=3` makes nine. When all are busy, the page waits its turn and says how many seconds. To a visitor's own launch of 1 or 2 minutes they come by themselves; a longer one has a button.
- [x] **A restart loses no launch.** The sample bidders' sealed bids are written to disk before they are sent. Tried with four launches at once and `kill -9` while bids were arriving: all four settled after the restart.
- [x] **Bluesky look-ups stay outside.** The claim fetches from an address that the visitor's own Bluesky record names. It has to be `https` and public, checked where the connection is made; 10 seconds, 2 MB, no redirects.
- [x] **The event list is small.** Every open home page asked for 400 KB every 20 seconds. Now it is packed once per change (100 KB), and the answer is "nothing new" (304) in between.
- [x] **An idle connection stays open longer than the proxy's.** Node closes one after 5 seconds, Traefik keeps it for 90, and a call in between is a 502 that the server never saw. Now 120 seconds, and a stop takes under 10.
- [x] **A half-dead testnet is said in a sentence.** One line over every page: "Testnet isn't answering. Still trying." Nothing is called missing or empty meanwhile, a call without an answer ends after 20 seconds, and the page goes on by itself. The browser test cuts testnet off on eight pages.
- [x] **A clip can be taken down**, and stays down: `pnpm --filter @zinuk/api takedown <coin address, post id or clip address> "why"`. The file, its poster, its title and its words are deleted while the server runs, and the same file is refused from then on. The coin itself is a contract that nobody can delete.

## Decisions

1. **Strangers' clips on the shared pages.** Proposed: a new clip shows on its own launch page, to anybody with the link, and under You. Launches, Trade and Feed list it only after somebody has looked at it.
2. **Claude's words for a title.** It needs an Anthropic key on the server. Proposed: 5 an hour for each visitor, 100 a day in all. Without a key, people type the title themselves and the button says why.

## Going online

1. The server first: copy the commit (`git archive`) to `/opt/hk/zinuk/<commit>`, write the full commit into `COMMIT`, build with `nice` and the shared build lock, then `ZINUK_COMMIT=$(cat COMMIT) docker compose -f deploy/compose.yml up -d`. `/api/health` says which commit runs.
2. The page: in a clean checkout, `bash deploy/page.sh <new folder>`. It builds for that server, scans the result for keys and for paths of the computer it was built on, and says how to upload it. `/commit.txt` says which commit it is.
3. Check as a stranger: 390 and 1440, one launch from start to end with a new wallet, a gift link, a share link opened directly.
4. Compare `free -m` and `docker stats` before and after. If another app on the box suffers, ours stops.

To stop it: `docker compose -f deploy/compose.yml down` in the folder that runs, without `-v`, so that the clips and keys stay.
