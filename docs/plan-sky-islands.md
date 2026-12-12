# Sky Islands

The Moonlit Isle (`docs/plan-moonlit-isle.md`) made the app one world, at night. This plan
gives it its next look: a bright, playful cluster of floating islands, one feature to an
island, joined by rope bridges, with pets that share the world's style and seasons that
reskin it through the year. It replaces the painted village on the Shore and, in time, the
painted places behind the other pages. Every feature, chain flow and receipt check keeps
working.

## Decisions

Made on 2026-12-12, from 30 painted home-screen mockups
(https://claude.ai/artifact/VrCA9MCt9Ncnu5x5u1K22N, private to the owner until shared; the
source pictures are in the art workspace as `mockups/mockup-NN.png`).

- **Direction: #2 Sky Islands.** Chosen because every place is its own object, which reads at
  a glance, gives every place an obvious thing to tap, and lets a place be its own picture
  without looking pasted on: the painted village showed that separate buildings on shared
  ground read as stickers, while islands in open sky are apart by nature.
- **Seasons: six of the other mockups.** #19 Blossom Shrine, #12 Coral Reef City,
  #30 Moonlit Isle Toon, #16 Snowglobe Village, #23 Board Game Path and #13 Chubby Critters
  become seasonal and event skins of the same islands (see Seasons).
- **Tone: funny and gamified rather than realistic.** Chunky shapes, bright colour, cute pets,
  a game interface with weight. Original art: the styles are in the spirit of other creature
  collectors, never copies of a specific game's characters, art or layout.
- **Pets: pre-defined groups.** Every pet is drawn from a set of designed species and parts,
  chosen by its DNA, instead of being painted one by one by an image model (see Pet groups).

## The hub

**Islands.** One place to an island, each a separate picture on a transparent ground:

| Island | Page | Notes |
|---|---|---|
| Arena | Battle (duels and team battles) | The largest island, in the centre: battles are the core loop. |
| Training ground | Training | Beside the Arena. |
| Nest | Breeding Lab | Beside the Arena; a hatchery with eggs. |
| Hall of Champions | Ranks | Second rank, with its trophy. |
| Shop | Bag | Second rank. |
| Ledger Stones | Ledger | A small rune-circle island. |
| Tower | Tower preview | Locked: half hidden in cloud, chained or gated, until the mode launches. |

The mockup put the egg basket in the centre; the Arena takes that place.

**The Pulse.** A beacon crystal above the Arena island that pulses on every drand round,
since every battle is seeded from one beat. It keeps the accessible name the moon has today
(`The Pulse, drand round N`) and the faint round number beside it.

**Life.** Waterfalls off the island edges, clouds drifting at two depths, birds, an airship
crossing now and then (later the carrier of events and deliveries), and pets wandering their
islands and crossing the bridges.

**Interface.** The HUD keeps the logo, the coin counter and the wallet key. The dock keeps its
six keys (Pets, Nest, Battle, Bag, Ranks, More) at about half the mockup's height; the
mockup's dock took a fifth of the screen and showed Battle twice. Island signs are real text
on plank or banner sprites, never words painted into a picture. A badge over an island shows
real state: a pet whose cooldown has ended, an egg ready to settle, a season reward waiting.

**Time of day.** Day and night versions of the sky and the islands (lanterns lit at night),
replacing the colour tint over one painting (`TimeTint`); dawn and dusk can stay tints over
the day version.

**Phones.** The islands rearrange rather than crop: a vertical sky path the player scrolls up
inside the scene, as the Shore's village pans sideways today. The page itself still never
scrolls.

## Scene architecture

The Shore today is one painting with buttons measured onto it (`components/shore/village.ts`).
Sky Islands is a layout of separate pieces instead, and the layout is fixed while the art can
change:

- **Layout.** Island slots (one per place), bridges between them, cloud layers, and where each
  decoration and each walking path goes, per screen shape (wide, tablet, phone). Defined once
  in code.
- **Theme.** For each slot, the picture to put in it; the sky; the bridges; the colours and the
  interface kit's look; the weather effect (snow, petals, bubbles); the ambient sound. A theme
  is a manifest plus its assets, so a season is new art in the same slots, never a new layout.
- **Islands are components.** Each is a button holding its picture, its sign, its badge and its
  idle motion (a slow bob, a waterfall). Hover and focus lift and brighten the island. The
  island keeps its place's view transition name (`constants/places`), so pages still grow out
  of it.
- **DOM first.** The hub stays HTML and CSS with Motion, so buttons, focus, screen readers and
  view transitions keep working. Moving it to the Phaser canvas the battles use (for a camera
  that flies between islands) is a later option, not part of this plan.

## Seasons

| Skin | When | The islands become |
|---|---|---|
| #2 Sky Islands | Default | Sunny grass islands, waterfalls, an airship |
| #19 Blossom Shrine | Spring | Blossom trees and lanterns, a shrine gate on the Arena |
| #12 Coral Reef City | Summer | Coral-covered islands over a turquoise sea, bubbles |
| #30 Moonlit Isle Toon | Autumn | Moonlit islands with lanterns and a big friendly moon |
| #16 Snowglobe Village | Winter | Snow-capped islands, an igloo Nest, an ice-rink Arena |
| #23 Board Game Path | Event | Bridges become board-game spaces, for a race or party event |
| #13 Chubby Critters | Event | Meadow islands, for a pet launch or collection event |

The game already has competitive seasons (the season board and `SeasonRewardDistributor`), so a
competitive season can bring its own skin. Which skin shows is decided by a schedule; where that
schedule lives (a frontend calendar or a backend setting) is an open question.

## Pet groups

**Today.** Each pet is painted individually by an image model from traits its DNA gives
(`petVisualTraits` in `@shared/core`): 8 body archetypes with 15 animals each (120 animals),
6 elements, 5 patterns, 4 eye shapes, 5 markings, 8 personas, 16 signature features, a rarity
aura, a build and a spark. Every pet is unique, but the painted style cannot match a cartoon
world, the pictures cannot be animated well, a new pet waits for its painting, and the free
image allowance paints about 30 pets a day.

**Proposal.** Design each animal once, and build every pet from layered parts chosen by the
same traits, drawn by the game with no image model at play time:

| Trait | Becomes |
|---|---|
| Body and animal (120) | The base design, in the Sky Islands chibi style, with anchor points (head, eyes, back, tail) |
| Element (6) | A palette swap: Fire, Water, Electric, Nature, Shadow, Cosmic |
| Pattern (5), marking (5) | Overlay layers clipped to the body |
| Eyes (4) | Eye sprites at the eye anchor |
| Persona (8) | Expression, and later pose |
| Feature (16) | An accessory sprite at its anchor: horns, wings, a lantern tail and so on |
| Rarity (5) | Aura, sparkle and frame effects |
| Build, spark | Body scale and the intensity of eyes and aura |

**Constraints.**

- The DNA and the derivation of traits do not change: `petVisualTraits` and
  `contracts/test-vectors/pet-visual-traits.json` stay as they are, so every existing pet keeps
  its identity (a fiery, spotted fox with a lantern tail stays one). Only the drawing changes.
- One skeleton per body archetype makes animation practical, and fits the pet rig plan
  (`docs/plan-pet-rigs.md`): the composed pet becomes a new `RigKit` for the battle stage.
- Seasonal costumes (scarves, hats, flower crowns) are more layers at the same anchors.
- The cost is mostly art: 120 base designs plus the part sets. The base designs can be painted
  as one consistent batch with the art workflow, then cleaned up by hand.

**Starter groups.** Separately, new players could pick a starter trio from a few pre-made groups,
which also gives team battles (3v3) a first squad. This is a design choice for onboarding, and
depends on how starters are minted on each chain.

## Island unlocks

Islands open as the player progresses, computed in the browser from data already read, as the
achievements are: Training and the Arena from the start, the Nest after the first battle, the
Tower at a set level once it launches. A locked island shows what opens it. This gives new
players a path without a separate tutorial.

## Other pages

The battle, breeding, ranks, bag and Ledger pages take the same interface kit (panels, keys,
tabs, badges) and Sky Islands backdrops of their own island, in place of the Moonlit Isle
paintings behind them today (`components/layout/scene-backdrop`). Without this the home screen
would not match the rest of the game.

## Budget

- The hub's pictures for one theme and one time of day: at most 450 KB (the sky at most
  150 KB, each island at most 40 KB, decorations the rest), loaded sky first, then islands,
  then decorations.
- A pet's parts are shared, so a screen of pets costs its distinct parts once.

## Guardrails

The Moonlit Isle's guardrails stay: fees shown as exact amounts, signatures that say what is
signed, no pressure tricks, and reduced motion, keyboard use and the no-scroll rule at every
size from 390 by 740 to 1920 by 945.

## Phases

Each phase ships on its own and keeps every feature working, verified with
`pnpm --filter frontend lint:check`, `test` and `build`, and screenshots at the sizes in
CLAUDE.md.

| Phase | Work | Done when |
|---|---|---|
| 1. Lock the look | Paint refined #2 variations: the Arena in the centre, day and night, the wide and phone layouts. Settle the island list and slots. | One variation is chosen. |
| 2. Island kit | The sky (day and night), one picture per island on a transparent ground, bridges, clouds, and the interface kit (dock, HUD, signs, badges). | Every asset is within budget and checked on light and dark grounds. |
| 3. Island hub | The layout, the theme manifest and the island components, replacing the village on the Shore; links, transition names and tests kept. | The Shore works at every size with the default theme. |
| 4. Pet groups pilot | One archetype's 15 animals and the part sets, drawn by the game. | Every trait combination of that archetype draws; the trait vectors are unchanged. |
| 5. Pet groups roster | The other 105 animals; the composed pet as a battle stage `RigKit`. | All pets draw from parts on the Shore and the battle stage. |
| 6. Seasons | The six skins, and the schedule that picks one. | A season switch changes the hub's art and nothing else. |
| 7. Other pages | The interface kit and island backdrops on every page. | No page shows the Moonlit Isle look except the autumn skin. |
| 8. Unlocks and badges | Island unlocks and live badges from game state. | A new player sees locked islands open as they play. |

## Open questions

- **The NFT's picture.** Whether a pet's token metadata keeps its painted picture from the image
  service, or switches to the composed one, rendered on the server from the same parts.
- **Who draws the base species.** An image-model batch cleaned up by hand, or an artist.
- **Where the season schedule lives.** A frontend calendar, or a backend setting that can change
  without a release.
- **The phone layout.** A vertical sky path, or a sideways pan like the village has now.

## Status

Planned. Nothing is built yet; the painted village stays on the Shore until phase 3 lands.
