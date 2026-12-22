# Art

Juno's art is one family: glossy pastel lilac (`#c9b6ff`) and lime (`#d7ff4a`) objects with polished chrome accents and a tiny friendly face.
Earlier pieces and their prompts: `apps/web/public/art/new/PROMPTS.md` (ChatGPT image model) and the clay UI set in `apps/web/public/art/ui/`.
The eight sample moments in the feed use pictures and clips we made ourselves. Each one carries a "Juno sample" label, and none stands in for a real person's post.

**The logo** is the chrome heart alone, cut out, with no tile behind it: `apps/web/public/art/juno-mark.webp` (rail, landing, share picture), `apps/web/public/favicon.png` and `apps/app/assets/` (app icon, splash, favicon).

**Rims cleaned (Dec 22, 2026):** twelve of the older `juno-3d-*` cut-outs carried a pink rim from their background removal. Only that rim was recoloured; the objects are unchanged.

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

## Scenes and sample stills (Dec 22, 2026)

Eight pictures made with ChatGPT's image model.

### Scenes, `apps/web/public/art/scenes/`

Style line sent with each: *Same set as Juno's existing icons: cute objects rendered as glossy pastel lilac (#c9b6ff) and lime (#d6ff3d) 3D with small polished chrome accents, rounded candy-gloss surfaces, soft studio light from the top left. Each main object has Juno's tiny friendly face: two soft rounded dark eye marks, a small smile and rosy pink cheeks. Playful premium consumer app. No other strong colours (no gold, blue, green or red). No text, letters, numbers, logos, brands or people. The LEFT 45% of the picture is calm and nearly empty (a headline sits there) and all four edges end in the flat background colour given for the image, so it can bleed into a card.*

| File | Where | Prompt |
|---|---|---|
| `opening-hero` | Home: Start an opening | Background: very dark olive-black #12150e at all edges with a soft lilac glow behind the subject. On the right 55%: five fat glossy lilac envelopes, each sealed with a round lime wax seal with a tiny padlock, float in a loose fan at different heights above ONE long perfectly level polished chrome bar that crosses the right side. The two highest envelopes are popping open and blank lime cards jump out of them towards the bar. Excited, a little theatrical. The main banner on the home screen for the sealed-bid opening. |
| `send-scene` | Send home header | Background: soft lilac #e4d9ff at all edges. On the right 55%: a small glossy lilac house with a lime roof on a rounded lilac hill, one window glowing, and a heart-sealed lime envelope with little chrome wings flying down a curved dotted path of lime beads towards its door from the upper middle. Warm, homely. Header band of the "Send money home" page. |
| `launch-scene` | Launchpad header | Background: very dark olive-black #12150e at all edges with a soft lime glow behind the subject. On the right 55%: a glossy lilac rocket with lime fins standing beside a chrome staircase of four rounded lilac steps; a lime flag is planted on the first two steps and the top two steps are still locked with small chrome padlocks. Header band of the Launchpad page (money unlocks step by step). |

### Stills behind five sample clips

Each still was animated into a short clip on our own machine. Style line sent with each: *Photoreal candid phone photo, the kind a friend posts without thinking: real available light, slightly imperfect framing, natural colours, fine sensor grain, shallow phone depth of field, believable textures. Portrait 2:3. Subject inside the middle 70% of the frame; the top 12% and the bottom 22% are quieter (app buttons and a caption sit there). No people, no hands, no faces of people, no text, letters, numbers, signs, logos, brands or watermarks.*

| Still | Sample coin | Prompt |
|---|---|---|
| `post-toast` | $TOASTCAT | A ginger cat standing with its front paws on a sunlit wooden kitchen table, caught in the act with a whole slice of toast in its mouth, eyes wide and staring straight into the camera. A plate with crumbs, a mug, morning light through a window behind. |
| `post-wok` | $WOKFIRE | A night-market noodle stall with nobody in frame: a blackened wok on a roaring burner with a tall orange flame licking up its side, noodles and greens mid-toss above it, thick steam rising, strings of warm bulbs out of focus behind, wet ground reflecting the light. |
| `post-puddle` | $PUDDLEDOG | A scruffy brown-and-white street dog shaking itself dry on a rain-wet pavement, ears flying, hundreds of water drops frozen in the air around it and lit by low golden sun from behind, a big puddle under its feet. |
| `post-boats` | $PAPERBOATS | Three folded paper boats (one red, one white, one yellow) racing down a fast little rain stream along a stone kerb after a storm, seen from very low, water splashing round the first boat, golden evening light, fallen leaves. |
| `post-roofs` | $MOONRISE | An enormous orange full moon rising behind a hillside of tin-roofed houses with a few warm lit windows, potted plants and a line of washing on the balcony in the foreground, deep blue dusk sky with thin clouds. Quiet, homesick feeling. |
