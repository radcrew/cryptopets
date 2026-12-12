# Sky Islands

The Moonlit Isle (`docs/plan-moonlit-isle.md`) made the app one world, at night. This plan
gives it its next look: a bright, playful cluster of floating islands, one feature to an
island, joined by rope bridges, with predefined pets that share the world's style, are
animated with Spine on Phaser, and seasons that reskin it through the year. It replaces the
painted village on the Shore and, in time, the painted places behind the other pages. Every
feature, chain flow and receipt check keeps working.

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
- **Pets: all predefined, animated with Spine on Phaser.** Every pet is one of 120 designed
  species, dressed by its DNA from shared part sets, and animated on one of nine skeletons by
  body shape, so an animation made once plays on every species of that shape (see Predefined
  pets). No pet is painted one by one by an image model any more. This supersedes, in
  `docs/plan-pet-rigs.md`, the two skeleton families and the 2026-12-04 choice to keep each
  pet's own painting as its character; that plan's runtime, licence and skin findings still
  hold.
- **Not real-time 3D, for now.** Pets and islands are 2D art drawn in a soft 3D-cartoon style
  (see Why not real-time 3D yet).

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
- **DOM for the islands, one canvas for the pets.** The islands stay HTML and CSS with Motion,
  so buttons, focus, screen readers and view transitions keep working. The pets walking on
  them are Spine skeletons, so they are drawn by one Phaser canvas laid over the islands, with
  one shared atlas per skeleton. Each pet keeps an invisible HTML button that follows it, so a
  tap, the keyboard and screen readers still open its sheet as they do today. Moving the
  islands into Phaser too (for a camera that flies between them) is a later option, not part of
  this plan.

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
schedule lives (a frontend calendar or a backend setting) is an open question. Seasonal pet
costumes (scarves, hats, flower crowns) are Spine skins at the same anchors as the signature
features, so a season dresses the pets as well as the islands.

## Predefined pets

**Today.** Each pet is painted individually by an image model from traits its DNA gives
(`petVisualTraits` in `@shared/core`): 8 body archetypes with 15 animals each (120 animals),
6 elements, 5 patterns, 4 eye shapes, 5 markings, 8 personas, 16 signature features, a rarity
aura, a build and a spark. Every pet is unique, but the painted style cannot match a cartoon
world, a single painting can only bend as a whole on the stage (`rigs/painted.ts`), a new pet
waits for its painting, and the free image allowance paints about 30 pets a day.

**Instead.** Every animal is designed once, as a Spine species, and every pet is that species
dressed by its DNA at runtime. Nothing is painted per pet, and a pet still looks unlike any
other, because its traits combine as they do in the painting.

### Skeletons by body shape

Animations belong to a skeleton, and a species is a skin on it, so a clip is made once per
skeleton and plays on every species that shares it. The eight archetypes mix very different
bodies (Bloodlust has a wolf, a bat, a snake, a spider and a shark), so skeletons follow body
shape, not archetype. Nine cover all 120 animals:

| Skeleton | Animals | Count |
|---|---|---|
| Four-legged | Bear, Ox, Rhino, Elephant, Hippo, Bison, Yak, Buffalo, Moose, Camel, Panda, Mammoth, Polar Bear, Armadillo, Pangolin, Hedgehog, Porcupine, Fox, Horse, Deer, Cheetah, Squirrel, Antelope, Greyhound, Zebra, Gazelle, Otter, Ferret, Chipmunk, Cat, Tiger, Raccoon, Lynx, Weasel, Leopard, Mouse, Meerkat, Mongoose, Red Panda, Jackal, Bull, Pig, Ram, Boar, Goat, Lion, Badger, Wolverine, Tasmanian Devil, Hyena, Bulldog, Warthog, Donkey, Wolf, Panther, Husky, Coyote, Jaguar, Dingo, Puma, Stoat | 61 |
| Bird | Owl, Eagle, Crane, Raven, Parrot, Heron, Falcon, Swan, Stork, Pelican, Hawk, Toucan, Penguin, Peacock, Ibis, Phoenix, Rooster, Duck, Hummingbird, Chicken, Goose, Robin, Canary, Flamingo, Dove, Sparrow, Vulture, Crow, Velociraptor | 29 |
| Low crawler | Turtle, Tortoise, Crocodile, Alligator, Ankylosaurus, Iguana, Chameleon, Gecko, Komodo Dragon, Axolotl | 10 |
| Many-legged | Crab, Lobster, Hermit Crab, Beetle, Spider | 5 |
| Ape | Gorilla, Monkey, Lemur, Baboon | 4 |
| Hopper | Rabbit, Hare, Kangaroo, Frog | 4 |
| Flyer | Bat, Butterfly, Dragonfly | 3 |
| Legless | Snake, Snail | 2 |
| Finned | Walrus, Shark | 2 |

Within a skeleton, a species carries its own proportions as data (the setup length and scale of
its bones: a giraffe-necked crane against a round robin, a mouse against a mammoth), which the
code applies before the DNA's build. A species needing a bone its skeleton lacks (the elephant's
trunk, the peacock's fan) adds it as a skin bone, which Spine supports.

### How the DNA dresses a species

| Trait | In Spine |
|---|---|
| Body and animal | The species skin: its parts on its skeleton, with its proportions |
| Element (6) | A palette on every coloured slot, as a light and a dark colour (two-colour tint) |
| Pattern (5) | One pattern sheet per skeleton, clipped to each part's shape, so it serves every species |
| Eyes (4) | An eyes skin, swapped in the eye slots |
| Marking (5) | An overlay skin on the head |
| Persona (8) | An expression skin (brows and mouth), and later its own idle variant |
| Feature (16) | An accessory skin at its anchor bone: horns, wings, a lantern tail and so on |
| Rarity (5) | Code on the stage: rim light, glow and motes by tier; Legendary may add an ornament |
| Build, spark | Torso and leg bone scale; the eye glow's brightness and the aura's strength |

Each pet's skin is built at runtime from these (`new Skin`, `addSkin`, `setSkin`, then
`setupPoseSlots` in Spine 4.3), named per pet, as `docs/plan-pet-rigs.md` (How it plugs into
the stage) found in the trial. The DNA and the derivation of traits do not change:
`petVisualTraits` and `contracts/test-vectors/pet-visual-traits.json` stay as they are, so
every existing pet keeps its identity (a fiery, spotted fox with a lantern tail stays one).

### Clips

Made once per skeleton, to the stage's timing (`game/battle-stage/choreography.ts`, and the clip
table in `docs/plan-pet-rigs.md`): idle, blink, attack (a weapon blow), cast (a spell), shoot
(a ranged strike), hurt, ko (the slump), victory; and for the islands, walk, sleep (a pet on its
battle cooldown) and happy (a tap). The stage still moves the whole pet along the strike line in
code, so a clip only poses the body.

### Where pets appear

- **The battle stage.** A new `RigKit` (`rigs/kit.ts`) dresses each pet from its traits; a pet
  whose skeleton is not made yet stays its painted picture, so skeletons can ship one at a time.
- **The islands.** The pets' canvas over the islands (see Scene architecture).
- **Pictures.** The tray, the pet sheet, cards, the mobile app (which has no Spine runtime) and
  the NFT need a still picture. It is rendered from the same Spine pet: drawn in a browser and
  cached, or rendered on a server, which needs WebGL because the canvas runtime cannot draw
  meshes. Which, and whether the NFT's `image` changes, is an open question; any new picture
  gets a new versioned address, never the old one.

### Making the art

Each species is drawn to its skeleton's template: a parts list and a layer naming that matches
the skeleton's slots. An image model drafts the species in the Sky Islands style, a person
splits the draft into named layers and cleans them, Spine's Photoshop import turns the layers
into the species skin, and the person fits meshes and weights in the editor. Rigging the nine
skeletons and animating their clips is also editor work. The image model saves drawing time;
it does not replace the person in the editor, and today the project has none (the 2026-12-04
decision in `docs/plan-pet-rigs.md`).

### Licence

From `docs/plan-pet-rigs.md` (Tooling and licence), checked on 2026-12-04: Spine Professional,
not Essential, because meshes and IK are Professional features; Enterprise if the business is
above $500,000 a year in revenue, counting investment; the runtime ships only once an editor
licence is held; skeletons are exported from Spine 4.3 to match the 4.3 runtime. The Spine trial
stays development-only until then, and a production build is searched for `esotericsoftware`
after any change to it.

### Starter groups

Separately, new players could pick a starter trio from a few predefined groups, which also gives
team battles (3v3) a first squad. This is a design choice for onboarding, and depends on how
starters are minted on each chain.

## Why not real-time 3D yet

Three ways give pets a 3D look:

| Approach | What it means | Effect on the game |
|---|---|---|
| A. 2D in a 3D-cartoon style (chosen) | Parts drawn once with soft 3D shading, rigged in Spine | None: the Phaser stage and the islands stay as they are |
| B. Modelled in 3D, drawn as 2D | Each species modelled in 3D, rendered ahead of time into the layered parts Spine uses | None at runtime; more art work per species |
| C. Real-time 3D | The browser draws live 3D models | A 3D engine (Three.js or Babylon.js) in place of Phaser on the stage, and a 3D or mixed hub |

Real-time 3D is left for later because:

- Phaser, which draws every fight, is a 2D engine, and the stage was just built on it.
- 120 animals in 3D each need a model, textures, a skeleton and clips; image-to-3D models give a
  start but need cleanup and rigging by hand, which is hardest for animals.
- Each pet's DNA has to change its colours, patterns, eyes, accessories and aura, which are
  simple layers in 2D and materials and attached models per species in 3D.
- A screen can hold eight pets on the islands and six in a team battle, in a phone browser.
- The chosen look is 2D art in a 3D-cartoon style; it does not need 3D to read as 3D.

Real-time 3D is worth it for specific features: a pet to turn round and admire, a 3D model on the
NFT (marketplaces can show one), a battle camera that circles the fight, or a hub to walk through.
The same trait derivation would drive the models, so this choice does not close that door.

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
- One Spine atlas per skeleton, up to 2048 by 2048 and about 600 KB or less compressed, loaded
  only for the skeletons on screen; parts are shared, so a screen of pets costs each skeleton's
  atlas once.

## Guardrails

The Moonlit Isle's guardrails stay: fees shown as exact amounts, signatures that say what is
signed, no pressure tricks, and reduced motion, keyboard use and the no-scroll rule at every
size from 390 by 740 to 1920 by 945. Reduced motion keeps pets in their idle pose.

## Phases

Each phase ships on its own and keeps every feature working, verified with
`pnpm --filter frontend lint:check`, `test` and `build`, screenshots at the sizes in CLAUDE.md,
and, once Spine ships, the build searched for the trial's files.

| Phase | Work | Done when |
|---|---|---|
| 1. Lock the look | Paint refined #2 variations: the Arena in the centre, day and night, the wide and phone layouts, and pets on an island in the chibi style. Settle the island list and slots. | One variation is chosen. |
| 2. Island kit | The sky (day and night), one picture per island on a transparent ground, bridges, clouds, and the interface kit (dock, HUD, signs, badges). | Every asset is within budget and checked on light and dark grounds. |
| 3. Island hub | The layout, the theme manifest and the island components, replacing the village on the Shore; links, transition names and tests kept. Pets walk as today's pictures until phase 4. | The Shore works at every size with the default theme. |
| 4. Predefined pets pilot | The Spine licence bought; the four-legged, bird and many-legged skeletons with all clips; the fox, the owl and the crab as species, with every trait part set; the stage `RigKit` and the islands' pet canvas. Optionally the fox drawn both as 2D parts (approach A) and from a 3D model (approach B), to compare. | All trait combinations of the three species draw on the stage and the islands; the trait vectors are unchanged. |
| 5. The roster | The other six skeletons and the other 117 species; still pictures for cards, the mobile app and, if decided, the NFT. | Every pet draws from its species everywhere. |
| 6. Seasons | The six island skins, pet costumes, and the schedule that picks one. | A season switch changes the hub's art and the costumes, and nothing else. |
| 7. Other pages | The interface kit and island backdrops on every page. | No page shows the Moonlit Isle look except the autumn skin. |
| 8. Unlocks and badges | Island unlocks and live badges from game state. | A new player sees locked islands open as they play. |

Phases 1 to 3 run in order. Phase 4 depends only on the licence and a person in the Spine
editor, so it can run beside phases 2 and 3.

## Open questions

- **Who works in the Spine editor.** Rigging nine skeletons, animating their clips and fitting
  120 species needs a person with Spine Professional: someone on the team, a contractor or a
  studio. Phase 4 cannot start without one.
- **The Spine tier.** Professional, or Enterprise if the business is above the revenue line.
- **The still picture.** Rendered in the browser and cached, or on a server with WebGL; and
  whether the NFT's `image` switches to it (at a new address) or keeps the painting.
- **Where the season schedule lives.** A frontend calendar, or a backend setting that can change
  without a release.
- **The phone layout.** A vertical sky path, or a sideways pan like the village has now.

## Status

Planned. Nothing is built yet; the painted village stays on the Shore until phase 3 lands, and
pets keep their version 7 paintings until phase 4.
