# Rigged pets

A pet is drawn today as one painted picture, so on the battle stage it can only move as a
whole: squash, lunge, flop. This plan investigates option 2 from the discussion on 2026-12-04:
2.5D rigged characters, built from parts on a skeleton, so pets have legs that step, heads that
turn, mouths that bite and tails that sway, while every pet still looks the way its DNA says.
Work happens on `feat/frontend-pet-rigs`, branched from the Phaser battle stage
(`docs/plan-phaser-battle.md`), which the rigs plug into.

Superseded in part on 2026-12-12 by `docs/plan-sky-islands.md` (Predefined pets): every pet
becomes one of 120 predefined Spine species on nine skeletons by body shape, instead of the two
skeleton families below and the pets' own paintings as their characters. This plan's findings
on the runtime, the licence, runtime skins and clip timing still hold, and that plan relies on
them.

## Summary

- **It fits.** A pet's look is already a pure function of its DNA: `derivePetVisualTraits`
  (`services/image-generator/src/traits.ts`) turns `(dna, rarity, speciesId)` into eight trait
  indices, and the painting is one way of drawing them. A rig is a second way, fed the same
  traits, so the NFT logic does not change: the chain's DNA stays the source of truth, and the
  NFT's `image` can stay the painting.
- **Spine is the tool.** Its official Phaser 4 runtime (`@esotericsoftware/spine-phaser-v4`
  4.3.13) needs Phaser 4.2.1 or later, which the stage uses, and adds 67 kB gzipped to the
  battle chunk (measured), which the background fetch already covers.
- **Two skeletons cover all eight bodies.** Animations belong to a skeleton and a body is a
  skin on it, so animations are made twice, not eight times.
- **The cost is art, not code.** Someone has to draw eight bodies in parts and animate two
  skeletons. The code can be built and tested against Spine's own example skeletons before any
  of our art exists.
- **Recommendation:** buy one Spine Professional seat, commission a pilot of one body on the
  four-legged skeleton with every trait layer and the battle animations, and wire it into the
  stage behind the token fallback. Decide on the other seven bodies after seeing it.

## What the DNA decides

From `derivePetVisualTraits`, each value a small index:

| Trait | Source | Values | How a rig shows it |
|---|---|---|---|
| Body | `speciesId % 8` (DNA pair 6 for v1 and Solana pets) | Bulwark, Shelled, Sleek, Sly, Brute, Mystic, Phoenix, Fanged | A body skin: the parts of that creature on its family's skeleton |
| Element | DNA pair 0 % 6 | Fire, Water, Electric, Nature, Shadow, Cosmic | A palette: each coloured slot tinted at runtime with a light and a dark colour (two-colour tint) |
| Pattern | cosmetic pair % 5 | Solid, Spotted, Striped, Patched, Dappled | Overlay parts on the torso and head (Solid draws none) |
| Eyes | cosmetic pair / 5 % 4 | Round, Sharp, Sleepy, Blazing | Eye parts swapped in the eye slots |
| Marking | cosmetic pair / 20 % 5 | None, Mask, Blaze, Cheeks, Crown | An overlay part on the head |
| Rarity (aura) | stored rarity | Common to Legendary | Code: a rim light, glow and motes by tier on the stage; Legendary may add an ornament part |
| Build | DNA pair 1 (0 to 99) | Slight, sturdy, heavyset | Bone scale on the torso and legs, roughly 0.9 to 1.15 |
| Spark | DNA pair 4 (0 to 99) | Glow intensity | The eye glow slot's brightness, and the aura's strength |

The painting's prompt (`services/image-generator/src/prompt.ts`) already describes each body
and element in words, which is the art brief's starting point:

- **Bulwark:** a stocky armour-plated beast with a broad shielded back.
- **Shelled:** a turtle-like creature carrying a thick ridged shell.
- **Sleek:** a slender fox-like creature built for speed, long tapered tail.
- **Sly:** a lithe cat-like creature with a sly narrow face and tufted ears.
- **Brute:** a muscular horned brute with heavy shoulders and clenched claws.
- **Mystic:** an owl-like mystic creature with glowing arcane sigils in its plumage.
- **Phoenix:** a winged phoenix-like bird with long trailing tail feathers.
- **Fanged:** a wolf-like predator with bared fangs and a bristling ruff.
- **Element palettes:** Fire molten orange and ember red; Water deep teal and aqua; Electric
  yellow and violet; Nature verdant green and moss; Shadow indigo and charcoal; Cosmic starlit
  violet and cyan.
- **Style:** cute chibi collectible creature, clean stylised game art, crisp bold outlines.

## Without an artist: rigs drawn in code

Decided on 2026-12-04, when it turned out there is no artist. Spine's value is its editor, which
an artist uses; without one, and with the trial unable to save or export, the rigs are drawn and
animated in code instead, and Spine stays available for any body an artist later draws, through
the same `RigKit`.

- **Drawn per pet, not tinted.** Each part (tail, four legs, body, head, two ears, the eyes in
  four states, the mouth open and shut) is painted on a canvas from the pet's traits when its
  battle opens: the element's palette, the coat pattern clipped to each part, the eye shape and
  its glow, the marking, a rarity aura and a Legendary collar, the build as body width. Every pet
  is drawn from its own DNA, the way its painting is.
- **Posed on Phaser containers.** The parts hang on containers that act as bones (tail, body,
  head, eyes, ears, legs), and tweens pose them: breathing, a head bob, a tail sway, random
  blinks and ear twitches while idle; a crouch and forepaw swipe for a weapon blow; rearing up
  with raised forepaws for a spell; eyes shut, ears pinned and head thrown back when hurt; X
  eyes when out; happy eyes, a grin and a wagging tail when it wins. The stage still moves,
  squashes and flattens the whole pet around them.
- **The cost.** No licence, no editor, and 4.3 kB gzipped for the fox, loaded only when asked for.
  The ceiling is lower than an artist's: clean bold-outline vector cartoons, not illustration,
  and a different look from the paintings beside them.
- **Each body is its own drawing.** The fox lives in `rigs/fox.ts`; the other seven bodies need
  drawings of their own on the same pattern. The four-legged ones can share the leg drawing and
  most of the animation.

## Two skeleton families

- **Four-legged:** Bulwark, Shelled, Sleek, Sly and Fanged, and Brute if it stays on four legs.
  Bones: root, hips, torso, chest, neck, head, jaw, two ears, two eyes, brow, a three-bone tail,
  and four legs of upper, lower and paw. Body skins add their own parts on extra bones where
  needed: a back plate, a shell, horns, a ruff, ear tufts.
- **Bird:** Mystic and Phoenix. Bones: root, body, chest, neck, head, beak, eyes, crest, two
  three-segment wings, tail feathers, two legs.
- **Open question: Brute.** "Clenched claws" reads as a creature that rears onto its hind legs.
  On the four-legged skeleton it can rear in its attack; a third, two-legged skeleton would cost
  a third set of animations.

## Animations

Made once per skeleton. The stage moves the whole pet along the strike line in code (the lunge,
the knockback, the camera), so the clips only pose the body, and they must keep the stage's
timing (`frontend/src/components/game/battle-stage/choreography.ts`): a strike's wind-up is
110 ms, its blow lands 260 ms after it starts, the frame may hold up to 140 ms on a hard blow,
and recovery takes 240 ms. A duel strikes every 700 ms and a team battle every 650 ms, so a
strike's clips must finish within about 600 ms.

| Clip | Use | Timing |
|---|---|---|
| idle | Standing and breathing, tail and ears swaying | Loop, about 1.6 to 2 s |
| blink | On a second track, at random intervals from code | About 120 ms |
| attack | A weapon blow (`StrikeShow.style` physical): crouch, then bite or swipe | Contact pose at 260 ms, settled by 600 ms |
| cast | A spell (`style` magic): rear or raise the head, glow | Release pose at 260 ms, settled by 600 ms |
| hurt | Struck: recoil and wince | About 300 ms |
| ko | Knocked out: collapse, ending lying down | About 500 ms, holding its last frame |
| victory | Won: hops and cheers | Loop |
| walk, sleep, happy | Later, for the Shore (walking, a cooldown nap, a tap) | Loops |

## Tooling and licence

Checked on 2026-12-04 against Esoteric Software's own pages.

- **Spine Professional, not Essential.** Essential "is unable to save or export projects
  containing Spine Professional features, such as meshes or IK". Meshes let a part bend
  (breathing, squash) and IK plants feet, so Professional is the working tier. Its listed price
  is $379, shown against $449; Essential is $69 against $99.
- **The revenue line.** Businesses above $500,000 a year in revenue, which the licence counts as
  including investment income and venture capital, need Spine Enterprise: $2,499 plus $379 per
  user, renewed yearly. This has to be answered before buying.
- **Players need nothing.** The runtimes licence (updated 2026-11-14) allows integrating the
  runtimes when we hold an editor licence and comply with its Section 2, and requires the
  licence and copyright notice to travel with the runtime. It is not open source, so it stays in
  `frontend` and never reaches the MIT packages. A licence that lapses still lets us keep
  shipping what was already integrated. The licence lets anyone integrate the runtimes to
  evaluate them, so the stage plumbing can be built before buying, but it must not ship until
  the editor licence is held.
- **Version lock.** Skeletons must be exported from Spine 4.3 to match the 4.3 runtime.
- **Not chosen.** Rive renders into a canvas of its own with no Phaser runtime, so six pets
  would mean six canvases or copying frames into textures. A paper doll drawn in code (vector
  parts, tween-driven, no editor) needs no licence and could even render the NFT picture on the
  server as SVG, but has no mesh bending and depends on someone designing every part in code;
  it is the fallback if Spine is ruled out.

## How it plugs into the stage

- **Loading.** `SpinePlugin` is registered on the Phaser game in `stage.ts`, and each family's
  skeleton (`.skel` binary) and atlas load with `this.load.spineBinary` and
  `this.load.spineAtlas`, only for the families on stage. Budget: one atlas of up to 2048 by
  2048 per family, compressed, about 600 kB or less (a budget, not yet measured).
- **A pet's look.** For each pet, a skin is built at runtime from its body, eyes, marking and
  pattern skins (`new Skin(...)`, `addSkin`, then `skeleton.setSkin` and
  `setSlotsToSetupPose`), named uniquely per pet, because skins with the same name are shared
  between instances. Coloured slots take the element's palette as a light and a dark colour
  (`color` and `darkColor`); build scales the torso and leg bones; spark sets the eye glow.
- **Facing.** Parts are drawn facing left, like the painted pictures (art version 5); the
  player's own pet is mirrored with a negative `skeleton.scaleX` so the two face each other.
- **Strikes.** The stage keeps moving the pet in code and plays clips over it: attack or cast for
  the attacker, hurt for the victim, ko for a pet that is out, victory for a winner. This
  replaces the token's squash and stretch, and keeps `StageMoods` and the hook unchanged.
- **Fallback.** A pet whose family is not drawn yet, or whose rig fails to load, stays the
  painted token it is today, so the pilot can ship with one body while the rest stay tokens.
- **Spine 4.3's API.** Per-frame values moved into pose objects in 4.3 (a slot's colour is
  `slot.pose.color`), and some calls were renamed: `setupPoseSlots`, not `setSlotsToSetupPose`;
  `getTrack`, not `getCurrent`. Code must follow 4.3 rather than older examples. A forum report
  of combined skins mapping textures wrongly in spine-webgl 4.2.4 did not show in the trial.

## Keeping the trait derivation in one place

The client needs the same traits the art service computes. `derivePetVisualTraits` is a few
lines of pure integer maths, but the art service deliberately imports no monorepo package, so
it cannot be shared directly. Port it to `@shared/core`, and hold the two copies together with
a vector file both test against, the pattern the combat ports use: a list of
`(dna, rarity, speciesId)` inputs and the traits each must give. A rig built from traits that
disagree with the painting's would draw a different pet than the NFT shows.

**A data gap to close first.** Body is `speciesId % 8`, falling back to DNA pair 6 only for
pets that have no species. Pets in duels carry `speciesId`, and team battle fighters carry
`skill`, which is the same index. The Ledger's stone summary does not: it gives each pet only
`petId`, DNA, rarity and level (`shared/src/hooks/battle/useLedgerStones.ts`), so a replayed
duel would fall back to the DNA and could draw a v2 pet with the wrong body. The summary needs
the skill, or the replay must read it from the verified receipt.

## The NFT side

- **Unchanged in the first phases.** The chain, the DNA, the metadata route and the painted
  `image` all stay as they are; rigs appear in the game only.
- **Marketplaces later.** NFT metadata's `animation_url` may point to an HTML page, which
  OpenSea and Magic Eden show in place of the picture. The art service could serve one per pet
  that draws its rig from its DNA, the same way the game does, at a new versioned route.
- **Never overwrite art.** Pet art is served as immutable for a year, so any new kind of art
  gets a new address; replacing bytes at an existing one would leave every cache showing the
  old picture.
- **Open question: one look or two.** In battle a pet would be a rig, while the tray, the pet
  sheet, the Lodge and marketplaces show its painting. Many games pair card art with an in-game
  model, but if the two should match, the NFT picture would have to become a render of the rig,
  which needs a server that can draw WebGL (the canvas runtime cannot draw meshes). Decide after
  the pilot.

## Phases

| Phase | Scope | Who |
|---|---|---|
| 0. Decisions | Spine tier against the revenue line; an artist; Brute's skeleton; the art brief signed off | You |
| 1. Trait parity | Port `derivePetVisualTraits` to `@shared/core` with shared vectors (done); add the skill to the Ledger stone summary (open) | Code |
| 2. Stage plumbing | `SpinePlugin` in `stage.ts`, per-pet skins, palettes and bone scales, clips on strikes and moods, the token fallback; tested against one of Spine's example skeletons, kept out of the repository; not shipped until the licence is bought (trial done, see Status) | Code |
| 3. Pilot rig | One body (Sleek, the fox) on the four-legged skeleton: every eye, marking and pattern part, palettes checked in all six elements, and the battle clips | Artist |
| 4. The rest | The other four-legged bodies, then the bird skeleton and its two bodies | Artist |
| 5. Beyond battles | Rigs on the Shore (walk, sleep, happy), portraits, the `animation_url` page | Decided after phase 4 |

Each code phase is verified with `pnpm --filter frontend lint:check`, `test` and `build`, the
trait vectors in both packages, and a look at a Ledger replay in a browser at 390 by 740,
1366 by 657 and 1920 wide.

## Open questions

1. Does the company's revenue, counting investment, cross $500,000 a year? That decides
   Professional ($379 a seat) or Enterprise ($2,499 plus $379 a seat, yearly).
2. Who draws and animates: an artist on the team, a contractor, or a studio? The parts list and
   clip table above are the brief.
3. Should rigs match the paintings' chibi style closely, or is this the moment to settle one
   house style that later replaces the paintings too?
4. Brute on four legs, or a third skeleton?

## Status

- Investigation: done. Facts checked: the runtime's version, peer range and size; the skin,
  two-colour tint and animation calls in its type definitions; Spine's tiers, prices and
  licence terms on Esoteric's site; which battle data carries each pet's body.
- Phase 1, trait parity: the derivation is ported to `@shared/core` as `petVisualTraits`, and
  `contracts/test-vectors/pet-visual-traits.json` (222 cases, generated from the art service's
  `derivePetVisualTraits`) holds both: the art service tests against it when the monorepo is
  present, and `@shared/core` always does. Still open: the Ledger stone summary's missing skill.
- Phase 2, the trial: done on the Spine trial, which can open and use Esoteric's exported
  examples but cannot save or export. `stage.ts` takes a `RigKit` (a scene plugin, files to
  load, and a `PetRig` per pet with `fit`, `play` and `tint`), and draws a pet the kit cannot
  dress as its token. `rig-eval.ts` is the trial kit: Esoteric's "mix-and-match" character
  stands in for every pet, its skin combined at runtime from the pet's traits (eyes pick the
  eyes, marking the hair, pattern the clothes, element the legs and the clothing's tint, rarity
  an accessory, build the width), facing its rival, idling, playing "aware" for a blow and
  dancing when it wins, while the stage's own lunge, knockback, flatten and hop still move it.
  Seen in a Ledger duel replay with `?rigs`: both pets dressed differently from their DNA, the
  loser flattened and the winner dancing. It answers the plan's risks: the runtime works with
  Phaser 4.2.1 in our transparent, device-pixel stage; combined skins draw correctly; slot tints
  apply; mirroring works. Two findings for the art brief: none of the example's slots enable
  two-colour tint, so ours must switch it on for every coloured slot, and a rig only multiplies
  its tint, so a struck rig flushes red where a token brightens.
- Not shipped: the trial loads only in a development build with `?rigs`, behind
  `import.meta.env.DEV`, and its files live in the git-ignored `trial-rig/` beside it, not in
  `public/`, which every build copies (the first attempt put them there, and a local build
  copied them into its output). Checked: a production build contains no Spine code, no trial
  module and no example files.
- Code-drawn pilot: the Sleek body is drawn and animated in code (`rigs/look.ts` for the traits'
  look, `rigs/fox.ts` for the drawing and the bones, `rigs/kit.ts` for the moods), behind
  `?rigs` (only foxes drawn) and `?rigs=all` (every pet drawn as a fox, for looking). Seen in
  Ledger replays: a Water fox with spots, a mask and round eyes against a Fire fox with blazing
  eyes and an aura, facing each other; crouching and swiping, rearing to cast, wincing when hit;
  the loser flattened and the winner grinning with its tail wagging; and six foxes on the team
  map. On a team map the fox is wider than the token it replaces and overhangs its tile a little;
  sizing per board is open. Awaiting the user's call on the look before drawing the other seven
  bodies.
- Second pass on the fox, after the first read as a flat cartoon beside the arena's neon: every
  part is now lit rather than filled. A shaded fill, fur strokes seeded from the traits, soft
  shadow inside each edge and a highlight; a neon rim along the back and top edges in the side's
  colour (cyan for yours, magenta for the rival's), as if lit by the arena behind it; the
  element's marks (flames, waves, bolts, leaves, wisps or stars) drawn twice, as a dark ground in
  the part and as a glow on an additive layer over it that pulses, so they read on a bright coat
  too; the element's particles rising from the tail tip; a pool of the element's light on the
  ground, stronger with rarity; fur tufts on the cheeks, chest and tail; haunches, hocks and
  toes; larger eyes with a shaded iris, two highlights and a lash line. Legs take less rim and
  fade out at the top, so they join the body instead of standing as outlined shapes. Seen in a
  showcase of all six elements and in a Ledger duel replay, with no console errors.
- Art version 2 and living pictures, decided on 2026-12-04 after the code-drawn fox was judged
  not pet-like: the pets' own AI pictures are the characters. The image service now paints each
  pet alone, as a baby creature, on a flat white ground (`prompt.ts`), cuts the ground away
  itself (`cutout.ts`, pure byte work; it decodes JPEG as well as PNG, because Leonardo's
  Phoenix answers with JPEG whatever is asked), and stores a transparent PNG under `art/v2/`.
  Items keep their own epoch. Clients ask under `?v=2` (`PET_ART_VERSION` in `@shared/core`,
  and the metadata's image link), because version 1 was cached as immutable under the bare
  address. On the stage, `rigs/painted.ts` is the default rig for every pet: the picture,
  cropped, with a rim of its side's neon, on a Phaser Rope that bends, so the pet sways,
  breathes, leans into a blow, rears to cast and recoils. `?rigs=off`, `?rigs=fox` and
  `?rigs=spine` remain. Seen on a team map: five cut-out baby pets rigged on their tiles, and
  one pet without version 2 art yet shown as its emoji token. Elemental effects are no longer
  painted, so the stage should add them as particles; not done yet.
- Art version 3, the same day: the baby pictures read as nursery art, so `prompt.ts` now asks
  for young animals with natural proportions, and "childish" joined the negative prompt. The
  cut-out is unchanged. Pictures live under `art/v3/` and clients ask under `?v=3`.
- A cost to know: generating test sprites used up the account's free daily Workers AI
  allowance (10,000 neurons), after which every new picture answers 429 until the next day. A
  version bump regenerates every pet on first view, so a full roster needs the paid plan or
  several days.
- Animals and facing, settled before any roster is generated, because a pet's storage key does
  not include its prompt and a later change would leave old pictures served. Each of the eight
  body archetypes (which are the eight skills) is now one of three animals, 24 in all: Bear, Ox,
  Rhino; Turtle, Crocodile, Armadillo; Fox, Horse, Rabbit; Cat, Tiger, Monkey; Bull, Pig, Ram;
  Owl, Eagle, Crane; Phoenix, Rooster, Duck; Wolf, Panther, Bat. The animal is DNA pair 6 / 8 % 3,
  which is independent of the body that pair gives a pet with no species, and unused by a pet
  that has one; it is a new `animal` trait in both trait ports and their shared vectors, and an
  "Animal" attribute in the metadata. Every pet is painted in side view facing right, and the rig
  mirrors the rival's picture so the two face each other. Not yet seen generated: the free
  allowance was spent, so how reliably the model obeys "facing right", and how each animal
  comes out, is the first thing to check when it returns. The nine test pictures stored locally
  under the earlier prompt were removed so they are not served as the final art.
- Art version 4, decided on seeing versions 2 and 3: both lost the collection's look, and the
  user asked for version 1's prompt back with everything added since. So version 4 is version
  1's style (bold outlines, glowing eyes by the spark gene, the element's mood, a finish by
  rarity), with the 120 animals, each told as "a <animal>-like creature" in its archetype's
  version 1 character, facing right, on the flat ground that is cut away. What version 1 painted
  around the pet (embers, mist, an aura) is told as light and marks on the pet, because a
  cut-out cannot keep what floats loose. Clients ask under `?v=4`. Not yet seen generated: the
  account ran out of free allowance again, and the user means to generate on a new Cloudflare
  account. First check when it can run: the look against version 1, how often pets face right,
  and how cleanly glowing pets cut out of white.
- Art version 5, after an audit of version 4: version 4 had changed "facing right" to "facing
  left" and the cut-out's thresholds without a new number, so its pictures were a mix. Version 5
  faces left and the service makes sure of it: the facing clause leads the prompt, Phoenix is sent
  a guidance of 6 (it was never sent, so it ran at 2), and the cut-out measures which way the
  silhouette faces and mirrors a picture that confidently faces right before storing it (the
  manifest records `facing` and `mirrored`). On the 17 version 4 pictures the measure mirrored
  none wrongly but caught neither of the two right-facers (the peacock's fan and the dove's
  raised wings outweigh the head), so it is a safety net, not a guarantee. The stage still
  assumes every picture faces left and mirrors the player's own pet. The cut-out was rebuilt so
  white and pale pets, white bellies and detached flames or wisps survive, with no pale fringe
  on dark scenes. Prompt phrases the safety filter keys on were reworded, and a refused prompt
  is retried on plainer rungs (without the archetype, then without the element, then only the
  animal and the style); if every rung is refused the pet is noted and answered at once for
  twelve hours, so the game shows its emoji. A 429 pauses all generation until midnight UTC (or
  the Retry-After sent) instead of being retried on every view, and a retired model or rejected
  token stops generation and fails `/ready`. A painting the cut-out cannot read is painted once
  more with the next seed, then kept apart and served for minutes with `x-art-cutout: false`
  until it is painted again. Clients ask under `?v=5`, plus `&d=` and a digest of the DNA when
  they have it, so a token id that names a different pet after a local chain restart gets a new
  address. A test in each package holds the two version numbers together, and one in the
  service fails when the prompt, the generation parameters or the cut-out change without a bump.
  The details are in `services/image-generator/README.md`. Seen generated since: every one of
  the first 16 pets faced left.
- Art version 6: the model paints most pets standing on a flat oval of floor tinted like the pet,
  joined to the feet, so the cut-out kept it and it read as a plate under the pet in battle and
  on cards. Version 6 takes it away (`floor.ts`), along with white ground left shut in between
  the legs, and changes nothing about what is painted, so pets already painted at version 5 are
  carried forward, cleaned again, without painting them (`CARRIED_FROM_VERSION`). On the 16
  version 5 pictures it took 12 of the 13 floors and the moose's white patch, and nothing of any
  pet; the walrus's faint dark floor stays. Clients ask under `?v=6`.
- Art version 7: every pet was the same sweet collectible in one of 120 animal costumes, and the
  user found none of them felt like anyone's own. Each pet now has a persona (Adorable, Mighty,
  Eerie, Regal, Feral, Mechanical, Mischievous, Ancient) and a signature feature (one of sixteen,
  from crystal horns to a lantern tail), both from DNA pair 5 mixed with others, spread evenly
  and in every pairing with every element. The persona leads the prompt and sets proportions,
  expression, mood and the kind of art; the shared "cute chibi" line is gone. Both traits are in
  `@shared/core` (`PET_PERSONAS`, `PET_FEATURES`) and the metadata ("Persona", "Signature"),
  held together by the trait vectors. Every pet is painted anew (nothing carried), and while
  painting is paused (the free allowance is some thirty pictures a day) a pet's newest earlier
  picture stands in, served for minutes with `x-art-stale-from`, so a roster keeps its art during
  the days a new look takes to reach it. Clients ask under `?v=7`. Not yet seen generated: the
  day's allowance was spent when it landed.
- Art version 8: twenty-one look-alike animals replaced by sea creatures and insects, each in
  the slot of the one it replaced (`ANIMALS_REPLACED_AT` in the service's `traits.ts`), so the
  pets in those slots are now the new animal and are painted anew. Every other pet is painted as
  at version 7, so its version 7 picture is carried forward as it is, with nothing painted, and
  no picture from before stands in for a pet whose animal changed. Clients ask under `?v=8`.
- Islands rigs, development only: on the Sky Islands every walking pet whose species has a pose
  sheet with legs is drawn by a Spine rig built in code from that sheet (`shore/rig-data.ts`),
  not in the editor. The species' idle picture is laid over a 48 by 48 mesh, and each leg is
  found in the picture itself (`findLegs`, below the hip line and across the span `legs` in the
  sheet gives): traced up from where it stands until it joins the body, with a bird's toes joined
  into its foot. Each leg gets a bone of its own, fading into the body over its top quarter, and
  the front pair and the back pair (the feet's left half and right half) swing opposite ways, so
  a walk bends the picture where each leg meets the body and never cuts a leg. This replaced a
  first try that cut the picture at the hip and slanted the legs, which read as legs cut off, and
  a second that blended a bone at each pair of hips across a band around a line between the
  pairs: the pose sheets draw a three-quarter view whose legs interleave, so that band always
  crossed a leg and tore it in two. A species with no leg of each pair to be told apart walks on
  its picture. `shore/rigs.ts` draws the rigs on their own Phaser canvas over the pets and
  follows each pet's element (its place, its gait's step, its facing); the element keeps its tap,
  its name and its other moods, its picture hidden while the rig stands in. Off with `?rigs=off`.
  A test reads every species' rig with Spine's own `SkeletonJson`. Not shipped: `ShoreScene`
  loads it only behind `import.meta.env.DEV`, and a production build was checked to contain no
  Spine code and none of the islands rig code. The live game shows the pets gliding, legs still,
  until a licence is bought; meshes and weights are Spine Professional features in the editor,
  which an artist would need to refine these rigs there.
