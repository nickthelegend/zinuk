# Art

Juno's art is one family: glossy pastel lilac (`#c9b6ff`) and lime (`#d7ff4a`) objects with polished chrome accents and a tiny friendly face.
Earlier pieces and their prompts: `apps/web/public/art/new/PROMPTS.md` (ChatGPT image model) and the clay UI set in `apps/web/public/art/ui/`.
Post media in the feed is user content; nothing here stands in for a post or a person.

## More objects (Dec 18, 2026)

24 objects made with the image model behind the Codex CLI (`gpt-6.2-astra`, `assets-codex.sh`), each a 1024² transparent cutout, trimmed and saved as WebP: 512² in `apps/web/public/art/ui/` for the web app, 640² as `juno-3d-<name>.webp` in `apps/app/public/art/3d/` (mirrored in `apps/web/public/art/3d/`) for the phone app. They float gently with the existing `.float-s` / `juno-float` motion, which is off under reduced motion.

### Shared style line (sent with every prompt)

```text
Same set as Juno's existing app icons: a cute single object (or tight grouping) rendered as glossy pastel lilac (#c9b6ff) and lime (#d7ff4a) 3D with small polished chrome accents. The object carries Juno's tiny friendly face: two soft rounded dark eye marks, a small smile and rosy pink cheeks. Soft studio lighting from the top left, rounded candy-gloss surfaces, playful premium consumer-app style. Three-quarter product view. Square 1024x1024, the whole object centred with clear padding, isolated cutout on a truly transparent alpha background (transparent): no ground plane, no backdrop, no checkerboard, no glow halo. No text, letters, numbers, logos, real brands, real people or watermarks.
```

The script wraps each prompt in: *Use your built-in image generation tool… Rules: original artwork, no text or letters, no logos, no real brands, no real people. Files marked 'transparent' need a real alpha channel, not a painted checkerboard.*

| File | Web app | Phone app | Prompt |
|---|---|---|---|
| `alarm-clock` | Claim: gift expired | – | A cute round lilac twin-bell alarm clock with chrome bells and lime hands, the friendly face on the dial looking sleepy with closed eyes. Means "this has expired". |
| `anchor-bank` | Cash-out flow (SEP-24 anchor), on Me and on the claim page | – | A cute little lilac bank building with rounded columns, a lime rounded roof and a chrome door, a lime coin flying out of the door. The friendly face on the front. Means "cash out through an anchor". |
| `balance-scale` | Coin: the one-price settle step | auction settle step; cleared-at-one-price card | A cute lilac balance scale with a chrome beam, two lime pans perfectly level, each holding one small lilac coin. The friendly face on the scale's base. Means "everyone pays one fair price". |
| `binoculars` | – | Following feed, nobody followed yet | Cute lilac binoculars with lime lens rings and chrome hinge, the friendly face on the bridge between the barrels. Means "follow people to see their posts here". |
| `chat-bubbles` | – | comments sheet, no replies yet | Two cute overlapping speech bubbles, a large lilac one in front and a smaller lime one behind, both empty inside except the friendly face on the lilac bubble. Means "no replies yet". |
| `flame-vault` | Coin: "You" card (redeem against the floor) | burns: no redemptions yet | A cute small lilac vault box with a chrome dial and a soft lime flame rising from an open slot on top, a lime coin melting into the flame. The friendly face on the vault front. Means "redeem coins against the floor vault". |
| `gift-check` | Claim: claimed | – | A cute lilac gift box with a lime ribbon and a round lime check badge on its front corner, lid closed. The friendly face on the box. Means "the gift was claimed". |
| `hourglass` | Raise: milestones in their veto window | milestones in their veto window; profile while trades load | A cute hourglass with a lilac frame and polished chrome caps, lime sand trickling from the top bulb into the bottom. The friendly face on the lower glass bulb, calm. Means "waiting for a window to close". |
| `key-ring` | Me: "Your address" sheet header | – | A small polished chrome key ring holding one chunky lilac phone-shaped fob and one lime round fob, the friendly face on the phone fob. Means "your key stays on this device". |
| `lost-compass` | 404 page (web) | not-found screen | A cute lilac pocket compass with a polished chrome rim, its lime needle spinning in a little blur, the friendly face on the lid looking puzzled with a tiny sweat drop. Means "this page is lost". |
| `magnifier` | – | no such post / coin / wallet | A cute lilac magnifying glass with a chrome rim and lime handle, the lens empty and clear, the friendly face on the handle looking curious. Means "not found". |
| `megaphone` | – | send home: link ready to share | A cute lilac megaphone with a lime bell rim and chrome handle, two small lime sound arcs coming out. The friendly face on the side. Means "share the link". |
| `milestone-flag` | Raise: milestones not claimed yet | milestones not claimed yet | A small rounded lilac hill with a polished chrome flagpole planted on top and a waving lime pennant flag. The friendly face on the hill. Means "a milestone to reach". |
| `milestone-unlock` | Raise: outcome card and released milestones | raise outcome and released milestones | A cute lilac padlock with its chrome shackle swung open, three glossy lime coins popping out of the top. The friendly face on the lock body, happy. Means "milestone money released". |
| `open-envelope` | Coin: the reveal step | auction reveal step; opened bids | A cute lilac envelope with its flap opened and a broken lime wax seal, a blank lime card rising out of it with two tiny chrome sparkles. The friendly face on the envelope. Means "bids are opened". |
| `party-popper` | – | creators: tips paid out | A cute lilac party popper cone with lime stripes bursting lime and lilac confetti ribbons and chrome sparkles. The friendly face on the cone, delighted. Means "success". |
| `passkey` | Claim: "Claim it with a passkey" | – | A cute chunky lilac key whose round bow is a raised fingerprint swirl, with lime teeth and a small polished chrome ring. The friendly face on the bow. Means "a passkey". |
| `pencil-sparkle` | Post: while Haiku writes the words | Ask Juno AI sheet header | A cute lilac pencil with a lime eraser and chrome ferrule, writing a looping lime squiggle on a small floating lilac card, with two chrome four-point sparkles. The friendly face on the pencil. Means "the AI writes the words". |
| `rain-cloud` | Home: feed could not be read | post could not load; floor and burns panels when testnet can't be read | A cute puffy lilac cloud with a small lime lightning bolt and three lilac rain drops beneath it, the friendly face looking a bit worried. Means "could not reach the network". |
| `refund-coin` | Claim: returned to the sender; raise outcome when refunded or vetoed | raise outcome when refunded or vetoed | A cute thick lime coin with a lilac rim travelling along a curved lilac return arrow that loops back around it like a boomerang. The friendly face on the coin. Means "money goes back". |
| `rocket-rest` | Launchpad: "Start a raise" sheet header | launchpad: no raises yet | A cute lilac rocket with lime fins resting upright on a round lilac launch stand, engines off, the friendly face sleeping with closed eyes. Means "no launches yet". |
| `setup-plug` | Post: "Setup required" when the API has no Haiku key | floor and burns panels, Ask sheet: "Setup required" | A cute lilac power plug with chrome prongs, unplugged and hovering a small gap away from a rounded lime wall socket block; a short curly lilac cable. The friendly face sits on the plug, patient and calm. Means "setup required". |
| `swap-coins` | Send home: "You pay" when paying with XLM | – | Two cute coins chasing each other around a circular pair of chrome arrows: one lilac coin with a four-point star emboss and one lime coin. The friendly face on the lime coin. Means "pay in one currency, they get another". |
| `tip-jar` | Kol: "Claim my tips" tab | creators: claim my tips | A cute glass jar with a lilac lid, half full of glossy lime coins, a small chrome butterfly perched on the lid. The friendly face on the jar front. Means "tips waiting to be claimed". |
