# Sky Islands

The Moonlit Isle (`docs/plan-moonlit-isle.md`) made the app one world, at night. This plan
gives it its next look: a bright, playful cluster of floating islands, one feature to an
island, joined by rope bridges, with preset pets that share the world's style and come alive on
the Phaser stage, and seasons that reskin it through the year. It replaces the painted village
on the Shore and, in time, the painted places behind the other pages. Every feature, chain flow
and receipt check keeps working.

## Decisions

Made on 2026-12-12, from 30 painted home-screen mockups
(https://claude.ai/artifact/VrCA9MCt9Ncnu5x5u1K22N), a mockup of every page
(https://claude.ai/artifact/1vTtPjGrATUcPkqvX6ZaEo) and a motion test of a duel on the game's
own battle stage (https://claude.ai/artifact/C8U58iBiPQsFPAfDeC7o4n). The three are private to
the owner until shared; their source pictures are in the art workspace.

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
- **Pets: preset species with pose sheets.** Every pet is one of a catalogue of designed
  species. A species has a small pose sheet of transparent pictures (idle, attack, hurt,
  defeated, victory), shared by every pet of that species and dressed by the pet's DNA with
  colour, pattern, accessories and rarity effects (see Preset pets). Nothing is painted per pet
  at mint. This replaces both the per-pet paintings of art version 7 and this plan's first
  version, which animated every species with Spine on nine skeletons: the motion test showed
  that living paintings with a few poses look alive enough, without a Spine licence or a person
  rigging in its editor. Spine stays a possible later upgrade.
- **Art: drafted by an image model, now.** FLUX.3 Image Klein in ComfyUI drafts every picture
  in the Sky Islands style, and every picture is reviewed before it ships. An artist may clean or
  redraw pictures later (see Ownership).
- **Transparency: painted on a colour screen and keyed out.** FLUX cannot paint transparency.
  Its image decoder outputs three colour channels, and asked for a transparent background it
  paints a fake checkerboard into the picture (tested on 2026-12-12). So every picture that needs
  a transparent ground is painted on a flat colour screen that appears nowhere in it, and the
  screen is keyed out (see Making the art).
- **Home screen: the approved mockup's own painting.** The home screen is one painting of all
  the islands, the hub mockup cleaned of its interface, with real-text signs, buttons and the
  player's pets laid over it and its crystal and the foot of its waterfalls brought to life in
  code (decided on 2026-12-12). The first build cut every island out as its own picture and laid them
  out in code. Seen in the browser, the pieces read as stickers: each kept a faint rim of the
  keying screen, the painted waterfalls stood still, and the islands no longer shared one light.
  The mockup looked better because it was one painting, so it is used as one.
- **Not real-time 3D, for now** (see Why not real-time 3D yet).

## The hub

**Islands.** One place to an island, all in one painting:

| Island | Page | Notes |
|---|---|---|
| Arena | Battle (duels and team battles) | The largest island, in the centre: battles are the core loop. |
| Training ground | Training | Beside the Arena. |
| Nest | The Nest (breeding) | Beside the Arena; a hatchery with eggs. |
| Hall of Champions | Ranks | Second rank, with its trophy. |
| Market | Sky Market preview | Second rank. The painting shows a market stall, so it opens the Market rather than the Bag, which has its key on the dock. |
| Ledger Stones | Ledger | A small rune-circle island. |
| Tower | Tower preview | Locked: half hidden in cloud, chained or gated, until the mode launches. |

The mockup put the egg basket in the centre; the Arena takes that place.

**The Pulse.** A beacon crystal far off in the sky above the Arena island, small with distance
so it reads as apart from the islands rather than sitting on the Arena, that pulses on every drand
round, since every battle is seeded from one beat. It keeps the accessible name the moon has today
(`The Pulse, drand round N`) and the faint round number beside it.

**Life.** Steam rising where the painted waterfalls land, motes of light by day and stars at
night, the Pulse glowing and flaring on the beat, and pets walking paths along their islands'
grass and over the painted bridges, never off the ground, each at its animal's gait. The
waterfalls themselves stay as painted, and the painting never moves: water drawn flowing over
the falls, clouds drawn drifting in front and a sway leaning toward the pointer were all tried and
taken out. Later: birds, and pets crossing the bridges.

**Interface.** The HUD keeps the logo, the coin counter and the wallet key. The dock keeps its
six keys (Pets, Nest, Battle, Bag, Ranks, More) at about half the mockup's height; the
mockup's dock took a fifth of the screen and showed Battle twice. Island signs are real text
on plank or banner sprites, never words painted into a picture. A badge over an island shows
real state: a pet whose cooldown has ended, an egg ready to settle, a season reward waiting.
The mouse pointer is the game's own: a brass arrow, lit with a sparkle over anything that can be
clicked (`scripts/sky-art/cursors.mjs`).

**Time of day.** A day and a night painting (lanterns lit and a moon at night), switched by the
player's clock at six in the morning and eight in the evening; dawn and dusk are tints over the
day painting's first and last two hours (`TimeTint`). The pages, which have day paintings only,
take a deep blue wash at night on the same clock, so going from the night islands into a page
does not step back into noon.

**Phones.** A second painting arranges the islands as a vertical sky path, the phone mockup
cleaned of its interface, with its duplicate rune circle repainted as the market stall. It fits the
screen whole; nothing scrolls or pans.

## Scene architecture

- **Two paintings, two layouts.** A wide painting and a tall one (`frontend/src/assets/sky/hub/`,
  each by day and by night), and for each a layout measured off it (`components/shore/layout.ts`):
  every place's island, the middle of its sign, the paths its pets walk, every painted waterfall,
  the Pulse crystal, and the part that must stay on screen (`keep`). A painting made again (a
  season, a repaint) keeps its layout, or the layout is measured again.
- **Fitting.** The scene takes the painting that suits its shape, scaled to cover it where it can
  but never so large that the islands leave the room between the HUD and the dock, or the Pulse's
  crystal leaves the screen; the crystal may pass under the HUD, whose middle is open. Where the
  window is a very different shape, the painting stops short of an edge, its edges fade, and the
  ground round it carries on the colours of its own edges.
- **Theme.** The paintings (`components/shore/theme.ts`). A season is new paintings in the same
  layouts.
- **Islands are buttons over the painting.** Each is an oval over its island (its rounded corners
  take no clicks, so neighbours do not steal them) with a plank sign of real text. Hover and focus
  brighten the painting under it with a backdrop filter. It keeps its place's view transition
  name (`constants/places`), and as it leaves it shows its own piece of the painting, so the page
  still grows out of the island.
- **Phaser brings the painting to life** (`game/sky-hub/scene.ts`), on a transparent canvas between
  the painting and the buttons, loaded once the painting is on screen and the browser is idle:
  steam where every painted waterfall lands, the Pulse's glow and sparks, motes or stars.
  Where WebGL is missing, under reduced motion or when the browser asks to save data, the painting
  stays still and the Pulse flares in CSS.
- **Walking behind buildings** would need each building painted apart from its island. Until then,
  pets walk paths in front of their buildings.

## Seasons

| Skin | When | The islands become |
|---|---|---|
| #2 Sky Islands | Default | Sunny grass islands, waterfalls, a distant Pulse crystal |
| #19 Blossom Shrine | Spring | Blossom trees and lanterns, a shrine gate on the Arena |
| #12 Coral Reef City | Summer | Coral-covered islands over a turquoise sea, bubbles |
| #30 Moonlit Isle Toon | Autumn | Moonlit islands with lanterns and a big friendly moon |
| #16 Snowglobe Village | Winter | Snow-capped islands, an igloo Nest, an ice-rink Arena |
| #23 Board Game Path | Event | Bridges become board-game spaces, for a race or party event |
| #13 Chubby Critters | Event | Meadow islands, for a pet launch or collection event |

The game already has competitive seasons (the season board and `SeasonRewardDistributor`), so a
competitive season can bring its own skin. Which skin shows is decided by a schedule; where that
schedule lives (a frontend calendar or a backend setting) is an open question. Seasonal pet
costumes (scarves, hats, flower crowns) are accessories placed at the same anchors as the
signature features, so a season dresses the pets as well as the islands.

## Preset pets

**Today.** Each pet is painted individually by an image model from traits its DNA gives
(`petVisualTraits` in `@shared/core`): 8 body archetypes with 15 animals each (120 animals),
6 elements, 5 patterns, 4 eye shapes, 5 markings, 8 personas, 16 signature features, a rarity
aura, a build and a spark. Every pet is unique, but the painted style cannot match a cartoon
world, a single painting can only bend as a whole on the stage (`rigs/painted.ts`), a new pet
waits for its painting, and the free image allowance paints about 30 pets a day. A matching set
of poses cannot be painted per pet either: the model changes the pet a little each time, and at
mint time nobody would check the result.

**Instead.** Every animal is designed once, as a species with a pose sheet, and every pet is
that species dressed by its DNA. Nothing is painted per pet, and a pet still looks unlike any
other, because its traits combine on top of the shared poses.

### Pose sheets

Each species has a few transparent pictures, all of the same animal at the same scale, facing
left (the stage mirrors your own pet), with its feet on the same line:

| Pose | When it shows |
|---|---|
| Idle | On the islands and in the arena, bent and breathed by the living painting |
| Attack | For a moment as it strikes |
| Hurt | For a moment as it is struck, so its face reacts mid-fight |
| Defeated | Sitting and crying after a loss, with dizzy stars and falling tears drawn in code |
| Victory | Cheering and bouncing after a win, and on its pedestal after a level or a training |
| Happy | Smiling and waving on its card |
| Sleep | Curled up on the islands while its battle cooldown runs |
| Love | Blushing beside its spouse on the islands, at the altar and in the marriage lists |

`PetArt` draws a sheet everywhere a pet is pictured, not only on the stage: a portrait zooms in on
the animal (measured off the idle pose), since the frame leaves room round it for the other poses.
The stage loads only the five fight poses.

With every pose come two things made from it:

- **A colour mask:** a greyscale picture marking the fur or skin that takes the pet's element
  colour, made by selecting the species' main colour and checked by eye.
- **Anchors:** named points (head, eyes, neck, back, tail, feet) where accessories sit and where
  the stars and tears start, measured per pose. The motion test placed the crying dragon's stars
  and tears this way.

### Body shapes

The eight archetypes mix very different bodies (Bloodlust has a wolf, a bat, a snake, a spider
and a shark), so poses are framed by body shape, not archetype. Eleven shapes cover all 120
animals. A shape fixes a pose template: how the animal is framed, where its feet stand, which
anchors it has and how each pose is described to the image model. A floating sea creature swims
through the air with no legs, which suits islands in the sky; the octopus stands on its
tentacles and the starfish on two of its arms.

| Shape | Animals | Count |
|---|---|---|
| Four-legged | Bear, Ox, Rhino, Elephant, Hippo, Buffalo, Moose, Camel, Panda, Mammoth, Polar Bear, Armadillo, Pangolin, Hedgehog, Porcupine, Fox, Horse, Deer, Cheetah, Squirrel, Antelope, Greyhound, Zebra, Otter, Chipmunk, Cat, Tiger, Raccoon, Lynx, Weasel, Mouse, Meerkat, Red Panda, Bull, Pig, Ram, Goat, Lion, Badger, Wolverine, Tasmanian Devil, Hyena, Bulldog, Warthog, Donkey, Wolf, Panther, Husky, Coyote, Jaguar | 50 |
| Bird | Owl, Eagle, Crane, Raven, Parrot, Heron, Falcon, Pelican, Toucan, Penguin, Peacock, Ibis, Phoenix, Rooster, Duck, Hummingbird, Canary, Flamingo, Dove, Vulture, Crow, Velociraptor | 22 |
| Low crawler | Turtle, Tortoise, Crocodile, Ankylosaurus, Chameleon, Gecko, Komodo Dragon, Axolotl | 8 |
| Many-legged | Crab, Lobster, Hermit Crab, Beetle, Spider, Ladybug, Ant, Scorpion, Grasshopper, Praying Mantis | 10 |
| Floating | Whale, Manatee, Nautilus, Dolphin, Anglerfish, Pufferfish, Narwhal, Manta Ray, Jellyfish, Koi, Piranha | 11 |
| Flyer | Bat, Butterfly, Dragonfly, Bee, Firefly, Luna Moth | 6 |
| Hopper | Rabbit, Hare, Kangaroo, Frog | 4 |
| Ape | Gorilla, Monkey, Lemur | 3 |
| Arms | Octopus, Starfish | 2 |
| Legless | Snake, Snail | 2 |
| Finned | Walrus, Shark | 2 |

### How the DNA dresses a species

| Trait | How it shows |
|---|---|
| Body and animal | The species: its pose sheet |
| Element (6) | The masked body recoloured to the element's palette, a light and a dark colour that keep the painted shading |
| Pattern (5) | A pattern texture laid inside the colour mask |
| Eyes (4) | Kept as drawn in the pilot; whether eye overlays at the eye anchors read well is tested there |
| Marking (5) | An overlay at the head anchor |
| Persona (8) | The tempo of its idle sway and of its moods |
| Feature (16) | An accessory picture at its anchor: horns, wings, a lantern tail and so on |
| Rarity (5) | Code: rim light, glow and motes by tier; Legendary may add an ornament |
| Build, spark | Width scale; the glow's strength |

The DNA and the derivation of traits do not change: `petVisualTraits` and
`contracts/test-vectors/pet-visual-traits.json` stay as they are, so every existing pet keeps
its identity (a fiery, spotted fox with a lantern tail stays one). The one exception is a slot
whose animal was replaced: on 2026-12-23 twenty-one look-alikes gave way to sea creatures and
insects, each new animal in the slot of the one it replaced, so the pets in those slots became
the new animal (art version 8).

### On the stage

A new `RigKit` dresses each pet from its species' pose sheet, building on the living painting
(`rigs/painted.ts`):

- **Idle** is the living painting as today: the picture hung on a bending strip that sways,
  breathes, leans into a blow and recoils.
- **Attack and hurt** swap in for the wind-up and the impact, then back.
- **The ending** replaces the stage's knockout (a glitch, a grey drain, a slump and a rising
  ghost). The loser drops onto its bottom in its defeated pose, with stars circling its head,
  tears springing from its eyes and a sob now and then. The winner wears its victory pose and
  bounces until the screen closes: a crouch before each leap, a stretch in the air, a squash on
  landing, a shrinking shadow, sparkles and dust on each landing, and the camera easing in.
- **Edges stay soft.** A picture that arrives already cut out keeps its own transparency. Today
  the stage drops every pixel under half opaque and draws the pet three times for its neon rim,
  which hardens every pet's edge; the motion test confirmed both.

A pet whose species has no pose sheet yet stays its painting, so species can ship a few at a
time.

### Where pets appear

- **The battle stage** (above).
- **The islands:** DOM pictures (see Scene architecture).
- **Still pictures** for the tray, the pet sheet, cards, the mobile app and the NFT: the
  species' idle pose with the pet's colour, pattern, accessories and rarity. The art service
  (`services/image-generator`) becomes a compositor of these rather than a painter: the same
  pet always gives the same picture, cheaply, with no image model per pet. It is a new art
  version at a new address, never the old one. Whether existing pets' NFT pictures move to
  their species' preset is an open question.

### Making the art

Pictures are made with `scripts/sky-art/`, kept in the repo so any picture can be remade.
`assets.json` lists the paintings, pages and icons one by one. `pets.json` lists the preset pets
by species: the shared build settings and pet templates once, then each species' screen, look and
poses, each pose with its own text and seed and anything of its own (a larger budget, another
screen); the script builds every pet picture's entry from it, `pet-<species>-<pose>`.

1. **Draft.** The ComfyUI driver paints from a prompt, or edits a reference picture, at a fixed
   size and seed.
2. **Species first.** A species' idle pose is painted from its shape's template, and the best of
   several seeds is chosen. Its other poses are painted from that picture as the reference, so
   the animal stays itself. A pose whose shared template does not fit the body names a template
   of its own: the front view asks for front legs side by side, which gave the snake feet, so the
   snake's front view takes `pet-front-coiled`, its neck rising out of its coils, the snail's
   and the sea creatures' take `pet-front-legless`, and the octopus's and the nautilus's take
   `pet-front-tentacles`, since "no legs" took their tentacles away too. The style
   reference is a fox, and a seed can copy it, ears, tail and orange coat: the bear came out
   orange and the phoenix with four legs until their looks said what they are not ("a bear cub,
   not a fox", "a bird, not a fox and not a four-legged animal"). Seed 3 copied it for most
   animals whatever the look said, so an idle pose's candidates are seeds 1, 2 and 4. Birds
   came out lifelike, with small eyes and feathers like a photograph's (the raven most of all),
   until their looks began "a round, fluffy chibi bird with a big round head and big round shiny
   friendly eyes". A pose painted at its idle picture's own seed came back as a copy of the
   idle picture, so a pose's candidates are two seeds other than its idle's.
3. **Screen.** A picture that needs transparency is painted on a flat screen colour that appears
   nowhere in it: blue for most pets, magenta for anything with grass, water or blue in it,
   green for blue or purple pets and for white feathers or a pale belly, where magenta left a pink
   rim (the heron's). A green or teal insect goes on blue too: on magenta the model painted the
   screen's pink into thin wings, feathery antennae and the gap between two wings, where no
   keying can tell it from the insect's own colour, and leaf green and teal key as solid on
   blue. The home paintings need none: they are whole scenes, edited from the approved mockups.
4. **Key.** The keyer fits the screen's gentle falloff, takes each pixel's transparency from how
   strongly it shows the screen colour, keeps everything the screen cannot reach from the
   picture's edge solid, takes the screen's colour back out of the edge pixels, and keeps only
   the subject. The motion test's pets came out this way with soft fur and no fringe.
5. **Regrade.** Each edit of an edit drifts the colours a little. The phone's day painting, three
   edits deep, ended with blue bands down its sides, a white haze across its middle, a cyan
   floor and over-saturated islands, while the first edit's colours were still right. An asset
   can name an earlier step in `regrade`, and its painting takes that step's colours while
   keeping its own detail (`regrade.mjs`). Boxes mark what the two paint differently: the
   rune stones, and the sky where a crystal, an airship and a rabbit were painted out (sky
   there is redrawn smoothly from the sky around it), and the distant crystal, which keeps its
   own contrast. A pet's pose is a different picture from its idle one, so it cannot be relit
   pixel for pixel; a species whose redrawn poses drifted from its coat (the lynx painted tan,
   the husky violet, the wolf brown, the duck cream, the pig orange, the raccoon brown, the panther purple, the rhino and the elephant tan, the coyote and the pangolin orange, the hippo
   violet, the badger tan, the hyena yellow, the falcon warm) has `"match": "idle"`, and each pose's colour axes in CIELAB are moved onto
   the idle picture's over the animal's own pixels, its lightness left alone (`match.mjs`). It
   is only for a species that drifted: on one that had not, it dulled the poses.
6. **Normalise and export.** Facing, trim, scale and baseline to the template, then WebP within
   the budget.
7. **Masks and anchors** for pets, per pose.
8. **Review.** Every picture is checked at game size and close up, on light, dark and grass
   grounds, before it ships. A picture that fails is painted again.

### Ownership

Purely AI-drafted pictures may have weak or no copyright protection in many places, which
matters for NFTs and the game's look. An artist's cleanup or redraw strengthens it. Decide
before the NFT picture moves to presets.

### Starter groups

Separately, new players could pick a starter trio from a few predefined groups, which also gives
team battles (3v3) a first squad. This is a design choice for onboarding, and depends on how
starters are minted on each chain.

## Why not real-time 3D yet

| Approach | What it means | Effect on the game |
|---|---|---|
| A. Preset pose pictures (chosen) | Each species drawn in a few poses, brought to life as living paintings | None: Phaser draws the battles and the home screen, as a 2D engine |
| B. Spine rigs | Each species split into parts and rigged on a skeleton per body shape | A Spine licence, a person in its editor, and its runtime on the stage |
| C. Real-time 3D | The browser draws live 3D models | A 3D engine (Three.js or Babylon.js) in place of Phaser on the stage, and a 3D or mixed hub |

Real-time 3D is left for later because 120 animals in 3D each need a model, textures, a
skeleton and clips; image-to-3D models give a start but need cleanup and rigging by hand, which
is hardest for animals; the DNA's colours and accessories become materials and attached models
per species; and a screen can hold eight pets on the islands and six in a team battle, in a
phone browser. The chosen look is 2D art in a 3D-cartoon style, which does not need 3D to read
as 3D. Real-time 3D is worth it for specific features: a pet to turn round and admire, a 3D
model on the NFT, a battle camera that circles the fight, or a hub to walk through.

## Island unlocks

Islands open as the player progresses, computed in the browser from data already read, as the
achievements are: Training and the Arena from the start, the Nest after the first battle, the
Tower at a set level once it launches. A locked island shows what opens it. This gives new
players a path without a separate tutorial.

## Other pages

Every page stands on a backdrop of its own island, made from its approved page mockup with the
interface and the creatures painted out (`page-clean` in `scripts/sky-art/assets.json`, and a
sentence of its own where the model kept something the page draws itself, such as the arena's
pedestals or the nest's egg): the arena, the nest, the Hall of Champions, the Ledger Stones, the
Training Ground, the Trainer's Lodge, the potion island for Level Up, the Tower and the Sky
Market, and the open sky for the rest; the title screen has its own panorama. Marriage stays on
the open sky: the model kept the mockup's flower arch however it was asked, and the page draws
an arch of its own. The interface is the islands' wood and brass: plank title signs, boards with brass rims
for panels and cards, a wooden pets tray, gates on a board with a brass medallion, sandstone
pedestals, and pet portraits in sky-blue windows, set by the shared tokens in
`frontend/src/styles/variables.css` so a new panel follows without a colour of its own.

## Budget

- The hub's painting for one screen shape and one time of day: at most 300 KB (the wide one
  2048 by 1152, the tall one 1152 by 2048), and only the one on screen loads.
- A pose picture: at most 768 pixels tall and 70 KB as WebP. A battle loads the idle, attack
  and hurt poses of the pets in it first, and the defeated and victory poses while it plays.

## Guardrails

The Moonlit Isle's guardrails stay: fees shown as exact amounts, signatures that say what is
signed, no pressure tricks, and reduced motion, keyboard use and the no-scroll rule at every
size from 390 by 740 to 1920 by 945. With reduced motion pets keep still: poses still swap, but
nothing bounces, sways or circles.

## Phases

Each phase ships on its own and keeps every feature working, verified with
`pnpm --filter frontend lint:check`, `test` and `build`, and screenshots at the sizes in
CLAUDE.md.

| Phase | Work | Done when |
|---|---|---|
| 1. Lock the look | Mockups of the hub and every page; a motion test of the pets on the stage. | Done on 2026-12-12. |
| 2. Art kit | `scripts/sky-art/` (the ComfyUI driver, the keyer and the asset list); the hub paintings (wide and tall, day and night), the dock icons and the cursors. | Every asset is within budget and checked at game size. |
| 3. Island hub | The layouts measured off the paintings, the theme, and the buttons, signs and walking paths over them, replacing the village on the Shore; then the Phaser layer bringing the painting to life. Links, transition names and tests kept. Pets walk as today's pictures until phase 4. | The Shore works at every size with the default theme, with and without WebGL. |
| 4. Preset pets pilot | The fox, the owl and the crab: pose sheets, masks and anchors; the pose `RigKit` with the new ending and soft edges; the art service composing still pictures. | The three species draw with every trait on the stage, the islands and the cards; the trait vectors are unchanged. |
| 5. Launch roster | About 24 species, covering all nine body shapes. | Every pet of those species draws from its pose sheet. |
| 6. Seasons | The six island skins, pet costumes, and the schedule that picks one. | A season switch changes the hub's art and the costumes, and nothing else. |
| 7. Other pages | The interface kit and island backdrops on every page. | No page shows the Moonlit Isle look except the autumn skin. |
| 8. Unlocks and badges | Island unlocks and live badges from game state. | A new player sees locked islands open as they play. |
| 9. Full roster | The other species, a few each season. | All 120 animals have pose sheets. |

Phases 2 and 3 run in order. Phase 4 needs only the art tooling from phase 2, so it can run
beside phase 3.

## Open questions

- **Existing pets' pictures.** Whether a pet minted with a version 7 painting moves to its
  species' preset (at a new address) or keeps its painting, on the NFT and in the game.
- **Ownership of AI-drafted art.** Whether an artist cleans or redraws the pictures, and when.
- **The launch roster.** Which 24 or so species ship first.
- **Eye shapes.** Overlays at the eye anchors, or dropped from the look.
- **Where the season schedule lives.** A frontend calendar, or a backend setting that can change
  without a release.

## Status

Phases 1 and 2 done on 2026-12-12. Phase 3 done the same day, then rebuilt on the mockup's own
painting (see Decisions): the home screen is one painting per screen shape with buttons, signs and
pets over it, and Phaser adds the steam at its waterfalls' feet, the Pulse's glow and drifting light. Phase 4 started: the fox, the owl and the crab have pose sheets, and the battle stage draws
them with the pose kit (`rigs/posed.ts`) and its ending, in place of the knockout. On 2026-12-13
ten more species joined, covering every pet then on the development wallet (the ox, the moose,
the mammoth, the meerkat, the velociraptor, the swan, the gorilla, the otter, the komodo dragon
and the walrus), every sheet gained three moods (happy, sleep, love), and `PetArt` began drawing the
sheets everywhere a pet is pictured; every other pet keeps its version 7 painting. Until colour
masks arrive, two pets of one species look alike. Still to come in phase 4: colour masks and
accessory anchors, and the art service composing still pictures. The crab's
attack pose barely differs from its idle one, so its strikes rely on the living painting's lunge.
Later on 2026-12-13 every sheet gained a front view, which a pet on the islands turns through
instead of flipping, and eleven more species joined, covering the other players' pets met so far
(the puma, the lynx, the gecko, the chameleon, the kangaroo, the lobster, the dove, the peacock,
the crane, the husky and the warthog): 24 species, all with every pose. Their recipes moved into
`pets.json`, by species. On 2026-12-19 six more joined (the bat, the snake, the rabbit, the
penguin, the wolf and the turtle), so phase 5 is done: 30 species, covering all nine body shapes,
with the bat the first flyer and the snake the first legless one. Later that day six more joined,
chosen to even out the archetypes rather than by count, since every animal is equally
likely: the cat, the bear, the lion, the duck, the frog and the phoenix, three of them for the
Phoenix archetype, which had only the dove. Then the hedgehog, the crocodile, the pig, the goat,
the deer and the butterfly, so every archetype has at least five, and then the armadillo, the
horse, the tiger, the bull, the parrot and the flamingo, so every one has six. On 2026-12-20 one
more joined each archetype (the panda, the ankylosaurus, the squirrel, the raccoon, the bulldog,
the eagle, the axolotl and the panther): 56 species, seven to every archetype. On 2026-12-21
the other 64 animals were started, six at a time, so that every one of the 120 has a sheet: first
the rhino, the tortoise, the cheetah, the raven, the rooster and the coyote, 62 species, then
the monkey, the ram, the elephant, the snail, the antelope and the hummingbird, 68, then the
boar, the jaguar, the heron, the weasel, the hippo and the pangolin, 74, then the zebra, the
lemur, the dingo, the badger, the falcon and the chicken, 80, then the bison, the beetle, the
hare, the red panda, the hyena and the toucan, 86. On 2026-12-23 a map of every animal showed
too many look-alikes, so twenty-one were replaced: the bison, the yak, the alligator, the
iguana, the ferret, the gazelle, the jackal, the mongoose, the leopard, the boar, the baboon,
the swan, the stork, the hawk, the chicken, the robin, the goose, the sparrow, the puma, the
dingo and the stoat gave way to the whale, the manatee, the ladybug, the nautilus, the dolphin,
the grasshopper, the octopus, the ant, the anglerfish, the pufferfish, the bee, the narwhal,
the luna moth, the manta ray, the jellyfish, the firefly, the starfish, the koi, the scorpion,
the piranha and the praying mantis, each in its predecessor's slot. Six of the dropped animals
had sheets, so 80 species had one, and 40 were still to make. Then the whale, the octopus, the
jellyfish, the firefly, the shark and the spider, the first of the new shapes, 86. Then the
manatee, the ladybug, the dolphin, the pufferfish, the narwhal and the scorpion, 92. Then the
nautilus, the anglerfish, the manta ray, the koi, the piranha and the starfish, 98: the
anglerfish's lantern was first painted glowing, and its glow over the green screen keyed out as
a lime halo, so its look asks for a lantern lit inside its glass with no glow around it, and
the poses that came out without the lantern name it. Then the grasshopper, the ant, the bee, the
luna moth, the dragonfly and the praying mantis, 104: the grasshopper, the luna moth, the
dragonfly and the mantis moved from magenta to blue (see Screen, above). Then the buffalo, the
camel, the wolverine, the Tasmanian devil, the donkey and the polar bear, 110. Then the pelican,
the ibis, the canary, the vulture, the crow and the hermit crab, 116: the vulture's attack first
spread its wings past the edges of the picture, so it raises them half open. Then the
porcupine, the greyhound, the chipmunk and the mouse, 120, so every animal has its sheet: the
porcupine's fine quills did not fit the usual size budget at 768 pixels, so each of its
pictures may take 96 KB.

Phase 7 started on 2026-12-13: every page has its island's backdrop and the wood and brass
interface, and the fight and result screens play on the arena's island with wooden plates and
boards, the team map in plots of grass. The title screen, the More sheet, the dialogs and the
Defence tab followed, then the controls: buttons, tabs, round keys, fields and selects in the
mockups' candy, wood, parchment and brass. Still to come: the pages behind sign-in checked
with a signed-in wallet.
 The pages are then brought to their mockups one at a time, the
arena first: plank signs naming each side with its stats as coloured chips, the bronze VS
medallion over a brass-framed gauge of the odds and the win rate on a plank, the start key large
and Cancel small under it, and the two pets standing whole on the arena's blue and red rune
pedestals (painted pieces cut from the mockup, as the dock's icons were), each with its health on
a bar over the pedestal's front. On a short window the signs stand beside the pets instead of over
them. Every page's stage now stands its pet whole on a pedestal rather than in a round window. The breeding lab
followed: both parents on the lab's stone drums with a slate plaque on each holding the keys that
cycle them, the painted straw nest with its egg glowing and its generation on a hanging tag, the
egg's name and the key side by side under it with any warning on a plank beside the key, and on the
spouse tab the partner on the other drum instead of a ring. The team challenge then took the arena's
look: plank signs for the two sides, and the battle map laid on the arena's floor in perspective with
the pets standing on its flagstones, yours lit blue and the rival's red and hidden behind standing
question marks until the fight. The defence team (the Your Team tab) stands in the same arena: your
team's sign on the left, the map with your zone and the challengers' hidden one, the save key under
it, and the challenge rules and formation check as plank signs on the right, which take turns
behind a switch wherever the window is under 900 pixels tall or narrower than a desktop. The team
fight followed its mockup onto the same floor: the 6 by 3 map in perspective, each pet upright on a
glowing ring with its health over its head, the Pulse's crystal over the centre line, and Pause and
Skip to result under the field. Every element's blow became grander for both battles: a rune circle
under a pet that casts, and where a blow lands a pillar of fire, a geyser, lightning from the sky,
thorned vines, a swirling void or a nova and falling stars. Both battles then end on the result
mockup: the verdict on a gold plaque (slate for a loss) with a ribbon, confetti on a win, the pets
on the arena floor cheering or crying, a row of what the fight paid (its XP, a level up, a drop),
and Watch Again, the numbered Ledger Stone and Leave. The duel's fight then followed its own
mockup: a plate in each top corner with the pet's portrait, the two pets facing off with the
Pulse's crystal floating between them where a VS emblem stood, and the banter and the log on
parchment boards. The Ledger Stones followed theirs: each battle a granite stone on the grass, and
the chosen one standing large beside them with its checks on a slate, ticked green as it is read,
and its verdict on a plank. The Hall of Champions followed: its top three standing crowned on gold,
silver and bronze blocks, and the rest on parchment rows with your own lit gold. The Sky Market's
stalls became cream cards on a parchment board, its pets painted from their pose sheets; the
Tower's floors became plank signs up its painted tower; and the Trainer's Lodge stood its card on
the left with a glimpse of the bestiary and the medals on the right. The reward card became the
hatch mockup's parchment card with a ribbon title and the pet standing in light, and the More
sheet the mockup's wooden board of coloured tiles. The Marriage page followed: its island was
painted again without the arch (seeds 3 and 4 had kept it; seed 5, with a firmer instruction,
did not), and the arch was cut from the mockup as a piece the page stands behind the two pets. The More
sheet's tiles took painted icons too, most cut from their place as the home painting shows it.
The Bag became the mockup's leather backpack, and its Equipment tab the character screen with
the weapon and the trinket on boards either side of the pet. Messages followed, its conversations
on a wooden board and the open one on parchment, and Level Up its plaques and stone pedestal.