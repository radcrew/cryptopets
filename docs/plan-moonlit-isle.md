# Moonlit Isle

The gamified UI (`docs/plan-gamified-ui.md`) gave every page a game screen. This plan gives
them one world: a small island at night, where each feature is a place with its own look,
pets behave like characters, and the player's progress is something to collect. Every
feature, chain flow and receipt check keeps working. Work happens on `feat/moonlit-isle`.

## Decisions

Made on 2026-11-28, before any work started.

- **Art direction: Moonlit Isle.** Chosen over a neon arcade and a daylight storybook,
  because the Quiet Shore, the cove, the Night Market, the Ledger Stones and the torches
  already belong to it.
- **Illustrated images: yes.** Scenes become illustrations rather than shapes drawn in CSS.
- **Animation libraries: yes.** This replaces the earlier plan's "no new runtime
  dependencies" principle, under the rules in "Animation libraries" below.
- **Progression features: yes.** A trainer card, a bestiary and achievements.

## Art direction

A cozy island under a large moon. Light comes from the moon, lanterns, braziers and things
that glow (runes, the sea, fireflies). Neon stops being interface chrome and becomes magic:
a glow belongs to an object that would plausibly give off light.

**Palette.** Night indigo for the sky and shadows, moonlight for text and highlights,
lantern amber for warmth and rewards, sea teal for magic, rose for affection, and arcane
violet for the protocol (drand, receipts, the Ledger). Each place keeps the accent its pages
use today, retuned to these. Colours stay tokens in `frontend/src/styles/variables.css`.

**Materials.** Each place has one, and its panels, keys and frames take it on:

| Place | Pages | Material |
|---|---|---|
| The Shore | Home, pet sheets | Driftwood and sand |
| The Arena | Battle, team battle | Old stone and iron |
| The Nest | Breed, marriage | Woven straw and warm cloth |
| The Hall | Ranks, Ledger | Marble and gold |
| The Market | Bag, market | Lantern cloth and stitched leather |
| The Lodge | Trainer card, bestiary, achievements | Timber and brass |

**Type.** Fredoka stays for body text. The display face is replaced in phase 2 by one with
a carved or painted feel, chosen on the style tile. Numbers use one style with tabular
figures, so columns of digits line up.

**Icons.** The existing `Icon` component (`frontend/src/components/ui/icon`) over Game Icons
(`react-icons/gi`) is the set: one consistent, game-styled family, already used in 22 files.
Every emoji used as an icon (109 uses in 30 components today) becomes one of those. Emoji can
stay inside text a player wrote, such as chat. Game Icons is licensed CC BY 3.0, which
requires credit, and the app does not credit it yet; phase 2 adds that.

**A text budget.** At most one sentence of explanation per screen; everything else is shown
as state.

## Illustration pipeline

- **One painting per place, in the repository.** Each place is
  `frontend/src/assets/isle/<place>/scene.webp`, a 16:9 painting. The places began as layered
  SVG (`sky`, `far`, `mid` and `near`), which is in git history; each painting was made from a
  render of those layers, so it keeps their composition.
- **Motion stays in code.** Flames, twinkling, lantern sway and fog are elements drawn over
  the painting, in its 1600 by 900 frame, so the painting stays a static image and can be
  swapped without touching code. Where the painting has its own fire (the arena's braziers),
  the code adds only the glow and the embers.
- **How a painting is made.** With FLUX.3 Image Klein, an AI image model by Black Forest
  Labs, run locally in ComfyUI with its image-edit workflow. The reference is a picture of the
  place as it is, and the prompt describes the whole finished picture, naming every element
  where it already stands, so the layout survives and what moves over it still lines up. The
  chosen painting goes back in as the reference at 2048 by 1152 for detail, then is exported
  as WebP. The points the overlays use (lanterns, stars, blossoms) are measured off the
  painting rather than guessed. The paintings are AI-generated: check the FLUX Kommunity
  License's terms on disclosing that before a public release.
- **Composition rules.** The painting covers the screen from the bottom centre, so a phone in
  portrait sees the middle third. Anything that must be seen on a phone (the moon, a
  building's door) sits in that middle third.
- **Budget.** At most 150 KB per place, compressed. A painting that will not fit at 1920 wide
  and WebP quality 60 is exported narrower (1760 or 1600) or very slightly softened, rather
  than at a lower quality, which shows as blocks in the dark skies.
- **Buildings live in the painting.** A building the player taps is painted into its scene,
  not laid over it: cut-outs pasted on a backdrop kept their own light and perspective and
  read as stickers. The painting is made from a sketch with each building set where it will
  stand, at the size its distance gives it, so the model repaints them all under one moon with
  shadows and spilled light; the buttons are then measured onto the painted buildings. The
  sketch's buildings decide what the painting's look like, so each is first painted alone, from
  text, as a real structure (a marble hall, a hatchery in a tree, a barracks yard), never as a
  symbol: an egg in a nest, a trophy on a temple and coloured tents read as icons even once
  painted in.

## Animation libraries

- **Motion** (`motion`, formerly Framer Motion, MIT). Springs, layout and presence
  animation, gestures and drag for React. Used for interface and character motion: page
  entrances, flip cards, the tactics board, numbers that count up, pets' reactions.
- **PixiJS** (`pixi.js`, MIT). A WebGL 2D renderer for the battle show and dense particle
  effects, where the DOM is too slow. Added in the battle phase and loaded only on battle
  pages, so no other page pays for it. Since replaced by Phaser, which draws the pets as well
  as their effects (`docs/plan-phaser-battle.md`).
- **Not adopted.** Rive and Lottie need animations authored in their own editors, which this
  repository has no pipeline for. GSAP overlaps Motion, and its licence is not open source.
- **Rules.** Both libraries respect `prefers-reduced-motion` (Motion through
  `MotionConfig reducedMotion="user"`). They live in `frontend` only, never `@shared/core`,
  which React Native also consumes. Each phase records the bundle size it adds.
- **Motion's light path.** `AppProviders` loads Motion through `LazyMotion` with the
  `domAnimation` features in `strict` mode, so components use `m.div` and friends, and the
  full `motion.div` throws. The full component would add 47.6 kB of gzipped JavaScript. The
  `domAnimation` features themselves are about 22 kB gzipped (an earlier note here put the
  light path at 2.8 kB, which left them out), and since phase 8 they load just after the app
  starts (`motion-features.ts`) rather than in the first download. Drag and layout animation (the tactics board in phase 6) need the
  larger `domMax` features, loaded only where they are used.

## Progression

Built only from data the app already reads, under the existing rule that no figure is
invented.

- **Trainer card.** Real rank, wins and losses (backend progression merged with chain
  state, as everywhere else), pets owned, battles on the Ledger, and bestiary progress.
  "On the Ledger" counts signed receipts in the public corpus, not receipts this browser has
  checked: checking each one is the Ledger page's job, one stone at a time.
- **Bestiary.** 48 entries: six kinds (from a pet's DNA: Fire Fox, Water Dragon, Electric
  Cat, Nature Beast, Shadow Hound, Cosmic Owl) by eight skills (from `speciesId`: Tank,
  Shell, Swift, Cunning, Fury, Sage, Rebirth, Bloodlust). An entry the player owns shows
  their best pet of it; the rest are silhouettes that say how a pet like it is made. Pets
  without a `speciesId` (older and Solana pets) count towards their kind only.
- **Achievements.** Each rule is computed in the browser from data already read, and names
  its source. A first set: a first victory, ten victories, a first hatch (a pet of generation
  2 or more), a wedding, a pet at level 10, ten battles on the Ledger, and five bestiary
  entries. The browser cannot know when something was earned, so no dates are
  shown. A "new" ribbon is remembered per browser.
- **Later, optional.** Storing unlock times on the backend would allow dates and rewards.
  That needs a Prisma migration, which must enable row level security on its tables
  (CLAUDE.md).
- **Where it lives.** A new place on the island, the Lodge, at `/trainer`, with Card,
  Bestiary and Achievements tabs. The HUD's trainer chip opens the card.

## Guardrails

- A fee is always shown as its exact amount, and a signature's prompt always says what is
  signed. Defence consent stays explicit, with its terms visible.
- No pressure tricks: no fake countdowns, no near-miss animations on drops, no streak guilt.
- Reduced motion, keyboard use and the no-scroll rule stay in force at every size (390 by
  740 up to 1920 by 945).

## Phases

Each phase ships on its own and keeps every feature working. Every phase is verified with
`pnpm --filter frontend lint:check`, `test` and `build`, plus a visual check in a browser at
390 by 740, 768 by 1024, 1024 by 768, 1366 by 657, 1536 by 730 and 1920 by 945.

| Phase | Scope | Also verified by |
|---|---|---|
| 1. Style tile | The Battle Arena in Moonlit Isle: palette tokens, an illustrated arena, stone and iron on the battle screen, its first icons, and Motion for the arena's entrance | Sign-off on the look before phase 2 |
| 2. Design system | Palette, materials and the display font; every emoji used as an icon replaced, and Game Icons credited; the shared components restyled (keys, tabs, HUD, dock), so every page changes at once | A script finding no emoji used as an icon |
| 3. The island | Illustrated places for every scene; the Shore as the island's map; zoom transitions between places (View Transitions); the lighthouse that blinks with each drand round; time of day | Navigation and back key checks on every route |
| 4. Progression | The Lodge: trainer card, bestiary and achievements | Unit tests for every achievement rule and bestiary entry |
| 5. Living pets | Idle and reaction animation, rarity materials, pet sheets as flip cards | Reduced motion check |
| 6. Actions as objects | Signing as sealing a scroll, fees as coins on a scale, the XP potion, the sparring dummy, the gate lever, a tactics table with drag | Every action's existing tests |
| 7. Battle show | A PixiJS stage, choreography from the combat log, impact freezes, camera moves, replays | Battle hook tests; frame rate on a mid-range phone |
| 8. Sound and polish | Ambient sound per place, vibration on phones that support it, a performance pass | Bundle size against the start of the plan |

## Status

- Phase 1, style tile: done. It has the illustrated arena (`frontend/src/assets/isle/arena`,
  four layers, 11 KB gzipped), drawn by `components/layout/scene-backdrop/arena.tsx` with
  brazier flames, embers, stars, lanterns and sea glints moving over it; the Moonlit Isle
  colour tokens (`--isle-*` in `variables.css`); stone and iron on the duel and team screens
  (carved plaques, an iron VS medallion, stone stat tiles and roster ledges, an ember key and
  an iron Cancel); the arena's accent moved from neon pink to lantern and flame, with the sea's
  glow for your side; and the arena's emoji replaced by Game Icons. Measured to fit at all six
  sizes. Motion 14 is installed and drives the arena's entrance: each side steps in from its
  own edge on a spring and the rosters rise after them, 2.8 kB gzipped.
- Phase 2, design system: done. the frame (HUD, dock, More sheet, round keys)
  in driftwood with brass rims and parchment lettering, each dock key glowing in its place's
  colour and the page you are on lit like a lantern; the shared keys (`NeonButton`) and tabs
  (`TabSwitch`, `SideSwitch`) retuned from neon to the island's palette, with the shared focus
  ring and a quieter sheen; the title and HUD logos in moonlight and lantern; the HUD's emoji
  replaced by Game Icons. Pages also fit a 360 by 740 phone now. Every emoji used as an icon
  is now a Game Icon; what remains is deliberate (check marks and arrows that read as text,
  chat, and the market preview's sample pets). Game Icons is credited at the foot of the More
  sheet and in the README. The display face is Lilita One, rounded and chunky like a painted
  sign, with Cinzel kept for carved accents; every page was measured again at seven sizes
  after the change and still fits.
- Phase 3, the island: done. moves between places are view transitions
  (`useIsleNavigate`): a building on the Shore grows into its page and the page shrinks back
  into it, everything else cross-fades, and reduced motion or a browser without the feature
  gets plain navigation. A lighthouse stands on an islet at the Shore's horizon, its lamp
  flashing on every drand round. Every place now has an illustrated scene: the Nest (a hollow
  in an ancient tree, a round window on the moon, drapes, glowing vines and a woven nest, with
  fireflies), the Hall (marble columns, champions' banners, the trophy in its apse and a
  moonbeam with drifting dust) and the Market (a harbour street, stalls and strung lanterns).
  The four places' art adds 33 kB gzipped. A layer under 4 kB is inlined as a data URL with
  quotes in it, so a layer's `url()` must be quoted; the arena's sea never showed until that
  was fixed. Time of day follows the player's clock (`useTimeOfDay`, `TimeTint`): dawn
  (5:00 to 8:59) and dusk (17:00 to 20:59) wash the scenery in their light, and every other
  hour is night, the middle of the day included, since the moonlit night is the island itself.
  The tint sits over the art and under everything the player touches, and fades between phases.
- Phase 4, progression: done. The Trainer's Lodge at `/trainer` (its scene is the nest's
  timber hollow) has the card, the bestiary and the achievements, opened from the HUD's
  trainer plate and the More sheet. The rules are pure functions in `@shared/core`
  (`bestiaryOf`, `achievementsOf`, `trainerTotals`), so the mobile app can show the same
  progress. A marriage is read per pet, as the Marriage page's cards do, because EVM keeps it
  in a contract call per pet. A source that fails says "Unavailable" rather than waiting
  forever. It has no building on the Shore yet.
- Phase 5, living pets: done. Rarity as material (`styles/rarity.css`: matte
  bronze, brushed silver, gold, rose gold, and a turning holographic ring for legendary),
  worn by the Shore's pets and both faces of the pet sheet's portrait. On the Shore, a pet on
  its battle cooldown sleeps where it lies, breathing slowly with "z"s and the time left, and
  pets at rest turn to face the pointer. The sheet's portrait is a card that flips to show the
  pet's stats and gear, which makes the sheet fit a phone without scrolling. After a battle,
  your fighter stands in front of the result art, jumping for joy or slumped. A CSS module
  that animates a legendary frame keeps its own `holo-turn` keyframes, because a module
  renames the keyframe names it uses and `:global()` does not parse inside a value.
  Two of your pets married to each other walk the Shore side by side with a heart between
  them, and while either sleeps the other waits beside it; a pet married to someone else's
  pet wears a ring. Marriages are read by `MarriageWitness`, shared with the Lodge, and only
  for the pets that would walk: a spouse further down the list is found from its partner's
  marriage, which names it. A pet that has levelled up since this browser last showed it
  glows lantern gold with its new level until it is tapped (`useLevelGlow`, which remembers
  levels in `cp.levels.seen`). Levels are only recorded once the pet list reports
  `progressSettled`: the chain's level arrives first and the backend's real one a moment
  later, so recording the first would make every load look like a level-up.
- Phase 6, actions as objects: in progress. Done: a fee is a stack of brass coins beside its
  exact amount (`FeeCoins`), on Level up, Train and the summon dialog, and the top coin lifts
  off while the payment is on its way. The stack is the same for every amount, so it never
  suggests a fee is bigger or smaller than the number says; for the same reason the plan's
  "coins on a scale" became coins alone, since a scale would need something honest to weigh the
  fee against. Level up's two levels have the elixir between them, one dose for one level,
  bubbling hard while the pet drinks it. Train has a straw sparring dummy that rocks on its
  post while the session is on its way. Both are drawn in code, sized for the action card
  beside a phone's smaller pet, and both pages still fit a 390 by 740 phone without scrolling.
  Defence's consent is written on a parchment scroll (`SealedScroll`) that says exactly what
  the signature agrees to: which pets (every pet, or the chosen ones by name), under the
  current rules, for 30 days, up to 50 battles a day, withdrawable, and ended by a rules
  change. Its wax seal is an empty ring until signed, drips while the wallet asks, and is
  pressed with the island's crescent once the signature lands, and only for the terms that
  were signed: choose different pets and the scroll is a new, unsealed document. The gate's
  sign has a lever in a stone block, thrown open, shut, or stuck upright when a rules change
  left the consent behind. The scroll's paragraphs set their own size, because the action
  panels' shared paragraph style otherwise made the terms twice as tall on a phone. On short
  windows the sign's lever and padding shrink to pay for the scroll's extra height, and the
  page still fits at 1366 by 657 and 390 by 740.
  The team zone is a tactics table: its slots are set into a wooden frame with a brass edge,
  on both the challenge's squad and the defence team. A pet is picked up and carried with
  Motion's drag, by mouse or by touch (the HTML drag it replaced never worked on a phone), the
  slot it would land in glows, and dropped on another pet the two swap. A pet glides to its new
  slot however it got there, tapped or dragged, through a shared layout id. Tapping and the
  keyboard work as before. The drop is found by looking through the pets to the slot under the
  pointer, since the carried pet is still inside the slot it came from. Motion's `domMax`
  features load in a chunk of their own (`drag-features`, 16.2 kB gzipped) the first time a
  table appears, so no other page pays for them. Both team views still fit without scrolling at
  1366 by 657, 1024 by 768 and 390 by 740.
- Phase 6 left for later: the battle and team-plan signatures still say "confirm in your
  wallet" in words, and could take the scroll.
- Phase 7, battle show: done, except the frame-rate check on a mid-range phone. The duel: Each strike from the combat log is staged by
  `choreograph` (`game/battle-stage/choreography.ts`), a pure function of the log entry, so a
  replay plays the same show and the show never claims more than the log says. The attacker
  winds up and lunges, the frame holds on a critical hit (90 ms) and longer on Rebirth, the
  victim flashes and recoils, and the camera pushes toward the victim on every blow and
  shakes on a hard one. The damage number and its sound now land on the impact rather than as
  the attacker sets off, and the old looping decorative flashes are gone. The pets stay in the
  page, moved by the browser's own animation API, so their art never has to become a WebGL
  texture (which the image service's cross-origin rules could refuse). PixiJS draws what flies
  off them on a canvas over the arena: sparks and shards with a shockwave, a spell's second
  ring, heal motes, Fury's flare and Rebirth's golden pillar. It loads when the first strike
  plays, about 126 kB gzipped with its WebGL renderer, and none of it reaches the main bundle;
  its ticker stops whenever nothing is in flight. Without WebGL the fight plays without
  effects, and under reduced motion nothing moves and the numbers pop at once. Measured on a
  desktop over six seconds of strikes: 60 frames a second, worst frame 17 ms. Not yet measured
  on a mid-range phone, which the plan asks for.
  Team battles are staged the same way, through one shared hook (`useStrikeShow`): the
  striker's pet lunges out of its tile along the line to its victim's, wherever on the map that
  is, the victim flashes, the map itself is the camera, and the damage pops on the impact. A
  team strike is read by the same rules (`choreographTeam`), plus its own: a knockout holds
  the frame and shakes the map, and a second chance plays as Rebirth. A strike settles within
  640 ms, inside the team battle's 650 ms step. Measured on a desktop: 60 frames a second, three
  frames in six seconds just over 33 ms.
  Replays from the Ledger: a stone that holds true offers "Watch the battle", and the fight
  plays again with the same show as a live one. Nothing new is trusted for it. A duel is this
  browser's own re-run of the signed receipt (`useVerifiedBattleReceipt`), which hands over
  a fight only when every check passes, and a team battle's log must hash to its signed
  receipt (`useTeamBattleResult`). A cracked stone offers no replay. The player's pet stands on
  the left in a duel even when it defended (the log is turned around), and a defended team
  battle is told from the defenders' side ("Your team won" or "fell"). Closing a replay
  returns to its stone. Checked on a real team battle from this wallet's Ledger.
- Phase 8, sound and polish: done, except the frame-rate check on a phone. Every place has its own ambient sound,
  synthesised like the effects so the app still ships no audio files (`contexts/sound/ambience.ts`).
  The Shore has the sea's slow swells; the arena a brazier's low roar and crackle; the nest a
  breeze and crickets; the Hall still air and drips echoing off the stone; the market the
  harbour and a far bell. Each is a few filtered noise beds with slow swells plus small events at
  random intervals, so nothing loops audibly, and moving between places crossfades one into the
  next. It follows the place the app shell is showing, waits for the first tap (browsers start
  no audio before one), stops with the sound switch, and fades out while the tab is hidden.
  Rendered offline and measured, every bed sits well under the effects: an average level of 0.006
  to 0.018 against a tap's peak of 0.058, with crackles, chirps and drips peaking at 0.03 to 0.1.
  The cues that land (a blow, a crit, a level, a win, a hatch) also buzz a phone that can, through
  `navigator.vibrate` (`haptics.ts`), following the same switch; a tap does not, and iPhones and
  desktops have no vibration, so nothing happens there.
  The performance pass measured the first download (the entry script and stylesheet every
  visit fetches) against a build of the commit the plan started from, 7466004c. At the start it
  was 2,077 kB gzipped; this branch had added 63 kB to it, almost all of it Motion's animation
  features (about 22 kB, loaded synchronously) and the Game Icons the HUD and dock use. Two
  changes then took it to 1,774 kB, 303 kB (15%) below where the plan started: Motion's features
  load just after the app starts, and Switchboard On-Demand, which the Solana breed and mint
  flows imported at the top of the file, loads when one of those flows runs
  (`shared/src/utils/solana/switchboard.ts`). Switchboard brought its common library and two
  YAML parsers into every page's first download, about a megabyte before compression, for flows
  most visits never run; it is now a 238 kB chunk of its own. Everything this branch added
  elsewhere loads only where it is used: PixiJS with a fight (about 126 kB), Motion's drag
  features with a tactics table (16 kB), and the scene art with its place (images went from 387
  kB to 552 kB in all). At runtime the Shore holds 60 frames a second on a desktop with no long
  tasks; its 239 running animations are opacity and transform, which the compositor runs
  without layout. Not measured on a phone.

  What still dominates the first download predates the plan: the wallet SDKs (Dynamic, MetaMask,
  Coinbase, WalletConnect), viem and Solana's web3.js and Anchor, all loaded at start-up because
  their providers wrap the whole app. Loading them only once a player connects a wallet would be
  the next large saving, and a change to how the app starts rather than to its look.
- Phase 8 left for later: the frame-rate check on a mid-range phone, which phases 7 and 8 both
  ask for and this environment cannot run.
- Painted scenes: done. The arena, the Nest, the Hall and the Market are each one painting
  (`scene.webp`, 148 to 150 KB) in place of their four SVG layers, repainted from those layers
  with FLUX.3 Image Klein (see Illustration pipeline). The arena's braziers burn in the
  painting, so the code draws only their glow and embers; every place's lanterns, stars and
  blossoms were moved onto the painting's own.
- The painted Shore: done. The home page is one painting of the island's village
  (`assets/isle/shore/village.webp`, 150 KB): the Hall of Champions, a marble hall with
  banners, bronze beasts and braziers, on a headland with a stair down to the beach; the Nest,
  a hatchery in the hollow of an old tree with eggs in baskets on its porch; a barracks training
  yard; a merchant's stall beside a pier; the Arena on a rise; the Ledger Stones, a runestone
  circle in the lower right corner of the open ground; the lighthouse out at sea and the Tower
  on a far island in fog, still to come. The moon hangs on the right of the sky, in from the
  corner, where a short wide window would crop it under the HUD's keys. Team battles have no
  place of their own: they are the Arena's second mode (`game/arena-modes`), so the war camp
  that stood for them was taken out, and their page grows out of the Arena
  (`transitionNameForPath`). A first try laid cut-out buildings over a painted beach, and they
  read as stickers; a second painted symbols in (an egg, a trophy, tents), and they read as
  icons (see Illustration pipeline). Everything over the painting is placed in its 1600 by 900
  frame (`components/shore/village.ts`), inside a box with the painting's proportions that
  covers the scene (`worldFor`): a wide window crops sky and foreground, 30% of the cut from the
  top so the moon stays whole; a narrow one makes the village wider than the screen, and it pans
  sideways by swipe or drag (`useDragScroll`), opening just right of centre (`OPEN_ON_X`) so a
  phone sees the moon, with a chevron at each edge until the player pans, so every place is
  reachable on a phone instead of four hiding in the More sheet. The wallet notice hangs under
  the HUD, or above the dock on a phone, clear of the places' signs. Each place is a
  button over its painted building, holding that piece of the painting, which brightens on hover
  or focus so the building lights up where it stands; it is also what the page grows out of. Its
  name is on a small plank sign. The Pulse is the painted moon, its halo flaring on every drand
  round with the round written faintly beneath it, in place of the orb in the sky; the
  lighthouse flashes on the same beat. Windows, braziers, torches and lanterns flicker, the
  Hall's doors, the hatchery, the market, the runes and the Arena's gate breathe their light,
  the sea glints,
  stars twinkle and fireflies drift, all at points measured on the painting. The pets walk the
  open ground in front of the village as themselves, with no frame, their rarity a glow at
  their edges and pooled at their feet. The pages with no place of their own keep the quiet
  beach (`beach.webp`) behind their panels.
