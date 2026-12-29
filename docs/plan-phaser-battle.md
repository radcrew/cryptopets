# Phaser battle stage

The Moonlit Isle (`docs/plan-moonlit-isle.md`) stages every battle from its combat log, but
the pets are page elements moved with browser animations, and PixiJS draws only what flies
off them. This plan tries Phaser 4, a game engine, for the battle scenes, so the pets
themselves become game objects: they breathe while they wait, squash and stretch as they
strike, are knocked back and wobble back into place, and the camera and particles answer
every blow. Work happens on `feat/frontend-phaser-battle`.

## Decisions

Made on 2026-12-04, before any work started.

- **Phaser draws the scenes; React keeps everything else.** Wallets, signatures, fees,
  forms, the pets tray, the Ledger, chat and the Lodge stay React. A canvas has no text
  fields, keyboard focus or screen reader support, and those screens need all three.
- **Not Unity.** A Unity client would have to rebuild every wallet, reproduce the battle
  protocol's signed byte layouts in C#, and give up the code the web and mobile apps share.
  Unity Spark makes new games from a description and cannot import an existing app.
- **A pilot first: the duel.** The team battle follows if the duel passes. PixiJS is removed
  once nothing uses it; until then both libraries exist, each loaded only by the battle that
  uses it.
- **Phaser 4.2.1, the full build.** It is 345 kB gzipped against PixiJS's 126 kB, and it is
  one prebuilt file, so the bundler cannot drop the parts we do not use. It is imported only
  dynamically, from `game/battle-stage/stage.ts`, so no page but a running battle pays for
  it. A custom build is phase 3's question.

## How the duel stage works

- **The choreography does not change.** `choreography.ts` still turns each combat-log strike
  into a show (how hard it lands, how long the frame holds, the camera, the sparks), and the
  show never claims more than the log says. Phaser only plays it.
- **The page keeps the layout.** Names, damage numbers, the clash badge and the HP plates stay
  HTML. The pets' pictures stay in the page as placeholders, so CSS still decides the arena's
  size and where each pet stands at every window size. The stage measures the placeholders and
  draws the pets on a canvas over them.
- **Pets are round tokens:** the pet's painting in a disc, ringed and glowing in its side's
  colour, or its emoji on the dark ground when it has no painting.
- **Timing.** A blow still lands `IMPACT_MS` after its strike begins, timed by the hook rather
  than by Phaser, so damage numbers and sounds stay in step whichever way the strike is drawn.
- **Fallbacks.** Without WebGL, or if Phaser fails to start, the page's own pictures and
  motion play the fight as before, without sparks. Under reduced motion no stage is started and
  each blow lands at once.

## Pet art in a canvas

A canvas may only draw a picture from another site if that site allows it (CORS). The image
generator now sends `Access-Control-Allow-Origin: *` on its images, which are public anyway.
In production a pet's image can redirect to stored files on R2, and that bucket needs a CORS
rule allowing `GET` too. Until both are deployed, the stage draws each pet's emoji token
instead of its painting.

The stage asks for a painting under `?canvas=1`, which the art service ignores. The page's own
pictures fetch the same art without asking for that permission, and the art is cached for a
year because it never changes, so a canvas asking at the same address is answered from the
cached copy and refused. This was not theoretical: with the header deployed, every pet still
fell back to its emoji until the query was added. A browser that cached an R2 copy can hit the
same refusal at the bucket's address, which a query on the service's address does not reach;
check that once R2's CORS rule is in place.

## Phases

Each phase is verified with `pnpm --filter frontend lint:check`, `test` and `build`, plus a
look in a browser at 390 by 740, 1366 by 657 and 1920 by 945.

| Phase | Scope | Also verified by |
|---|---|---|
| 1. Duel stage | The duel's pets drawn by Phaser: idle breathing, wind-up, lunge, hit flash, knockback, recovery, dust, sparks, shockwaves, heals, Fury, Rebirth and the camera | Hook tests; frame rate on a mid-range phone; the user's call on the feel |
| 2. Team stage | The 6 by 3 map's pets drawn the same way; PixiJS, `fx.ts` and `useStrikeShow` removed | Team battle tests |
| 3. Size | Measure the battle chunk; a custom Phaser build if it is worth it | Bundle size against phase 1 |
| 4. More scenes | The Shore or the result screen, if the battles earn it | Decided after phase 3 |

## Status

- Phase 1, duel stage: built, awaiting the phone frame-rate check and the user's call on
  the feel. The duel (`battle-arena.tsx`, live and replayed from the Ledger) is drawn by
  `stage.ts` through `useBattleStage` (named `duel-stage.ts` and `useDuelStage` until phase 2
  made them general). Each pet is a token that breathes and bobs out of step with its rival. A strike is a crouch, a lunge stretched along the line, a squash against
  the blow and a spring home; the victim is knocked back, squashed and brightened, then wobbles
  back into place. Dust kicks up at both pets' feet, and the camera nudges on every landed blow
  and shakes and pushes in on a hard one. Sparks, shards, shockwaves, heals, Fury and Rebirth
  are Phaser particles in the colours `choreography.ts` already chose. The canvas reaches 48
  pixels above the arena and 24 below, so a pet that rears up on a short window is not cut off.
  Measured on a desktop at 1366 by 657: 60 frames a second through the strikes, no frame over
  17 ms, no long tasks. Checked at 390 by 740, 1366 by 657 and 1920 by 889: the tokens stand on
  their placeholders and nothing scrolls. The chunk is 371 kB gzipped and loads only when a
  duel's arena opens; the first download does not change. Two Phaser 4 details cost time:
  camera effects take an easing function, not a name (a name throws inside the game loop and
  stops it), and stopping a pet's tweens to re-place it also stopped its fade-in, so the fade
  lives on a container of its own.
- Phase 2, team stage: built. The stage and its hook are general now: `stage.ts` draws any
  number of pets addressed by key, and `useBattleStage` takes a cast, the strike between two
  keys, and who is out of the fight. The team battle (`team-battle-scene.tsx`, live and
  replayed) keys its six pets by tile, as the map's `data-fighter` names them, and starts the
  stage once the verified result reveals both teams. A pet knocked out is squashed flat where it
  stood, tipped back a little, greyed and dimmed, and lands with a bounce and a puff once the
  blow that put it there has landed; on a replay it springs back up. Tipping a round token right
  over was tried first and looked much like standing. PixiJS, `fx.ts` and `useStrikeShow` are
  gone, and `pixi.js` left the lockfile by hand with the ten packages only it used
  (`eventemitter3`, which Phaser shares, stays). Checked in a Ledger replay at 1920 by 889 and
  390 by 740: every token stands on its tile when paused, the knocked-out ones lie flat, and
  "Watch again" draws on the new map. That last one was a real bug: the hook took refs, the
  scene remounts its map for the result and again on a replay, and the old stage went on
  drawing into a detached canvas while the page hid its own pictures, so the map showed no
  pets at all. The hook now takes the elements, and a test replaces the host. Six pets hold
  60 frames a second on a desktop with no long tasks. The battle chunk is 372 kB gzipped.
- Phase 3, size: measured, and no custom build for now. Phaser as shipped is 347 kB gzipped.
  Built from its source in a scratch bundle, with the canvas renderer, sound and the plugins
  switched off and only what the stage uses (Phaser's core set plus containers, particles and
  the easing curves), it is 232 kB, against 377 kB for the whole source built the same way, so
  about 215 kB with Phaser's own minifier: some 130 kB saved, on battle pages only. Getting it
  means tooling of our own: Phaser switches parts off with `if (typeof CANVAS_RENDERER)`,
  which neither esbuild's nor Vite's `define` can replace, its package exports block
  importing its source, and the dev server would need the CommonJS source prepared separately.
  That would break quietly on a Phaser update. What a player feels is the wait when a fight
  opens, so instead the pages a fight starts from (the arena, team battles, the Ledger) fetch
  the stage while the browser is idle (`usePrefetchBattleStage`), and a battle opens with it
  ready: in a Ledger replay the stage was drawing 219 ms after the click. The fetch is skipped
  under reduced motion, without WebGL and when the browser asks to save data, and pages that do
  not lead to a fight (the Shore) fetch nothing. Revisit the custom build if battle pages'
  data use becomes a complaint.
- After phase 3, endings: a duel's ending is drawn too. The pet the log leaves at 0 HP lies flat
  like a team battle's knocked-out pets, and once it has fallen the other hops for joy on the
  spot with a wiggle and a burst of confetti, until the fight is replayed (`StageMoods` on
  `useBattleStage`, `setCheer` on the stage). A Rebirth that holds a killing blow at 1 HP is
  not an ending, so nobody falls. It shows in Ledger replays, where the arena stays up under
  the result stamp; a live duel moves on to its result screen. Team battles do not cheer,
  because their map gives way to the result screen as the last blow lands.
- WebGL contexts: a stage now closes its WebGL context when it ends. Phaser 4 lets go of the
  context without closing it, and a browser keeps only about sixteen open, force-closing the
  oldest when another opens; until an ended stage's canvas is garbage collected it still counts.
  A team battle starts a new stage on every replay, so a long session could cost a live fight
  its context and leave its map empty. Measured before the fix: twenty stages started and ended
  beside a live one, and the live one lost its context. After it: thirty ended stages each
  closed theirs, and the live one kept its own and went on playing.
- Audit fixes, 2026-12-06. Each has a test in `frontend/tests/components/game/`, the stage's
  against a stand-in for Phaser (`fake-phaser.ts`).
  - Placement: each placeholder is measured from the page's layout (offsets up the chain of
    offset parents), not from `getBoundingClientRect`. The page plays the first strikes itself
    while the stage loads, by moving the placeholders and the frame, and the scene grows in as it
    opens; a pet measured mid-move was stood at that spot for the rest of the battle. The stage is
    also measured again when the scene's entrance ends and once a strike the page was playing has
    settled, and each placeholder and the boxes above it are watched for size changes. Placing a
    pet where it already stands does nothing, so none of this restarts its breathing, and a pet
    whose spot moves mid-strike is stood on it once its strike ends.
  - Replays: the landed strike is forgotten when no strike plays and when the cast changes, since
    a replay numbers its strikes from 1 again and a stale landing showed the blow at once.
  - Hidden tabs: Phaser's clock stops in a hidden tab while the page's timers run on, so strikes
    there piled up and played at once on return. Strikes are skipped while hidden, and on return
    whatever was scheduled is dropped and every pet is stood as the fight now is.
  - Failures: a rig that throws leaves its pet a token rather than stopping the stage from
    starting; a game that never starts, or fails as it is made, has its canvas and context closed
    at once (Phaser only marks such a game, and never reaches a frame to destroy it on); a context
    the browser takes away tells the page, which draws the pets again. Whether WebGL works is
    asked of the browser once, since a blocked WebGL still names `WebGLRenderingContext`.
  - Input is switched off device by device: `input: false` left Phaser's keyboard and mouse
    listening. Phaser has no setting to skip its visibility handler, which adds a
    `visibilitychange` listener that is never removed and assigns `window.onblur` and
    `window.onfocus`; what it keeps alive after a stage ends is one emptied event emitter.
  - Pets: a long, low painted pet is fitted by its width too, at most 1.6 tokens wide. A picture
    is read as already cut out by the share of it that is fully transparent, not by its top and
    bottom rows, so a pet standing on the bottom edge keeps its gaps rather than having them filled
    black. Cut-outs are kept per painting and side (the last 24), not made again on every stage
    and replay. A rigged pet greys as it falls, a pet standing back up keeps its shadow's size and
    its cheer, and the struck pet's wobble ends by `SETTLE_MS` after the impact, so even a
    Rebirth's hold settles before a team battle's next strike; `showLength` now counts it.
  - The Spine runtime is a development dependency, and a test keeps every import of it, and of
    `rig-eval.ts`, behind the dynamic import under `import.meta.env.DEV`.
- Strike effects, 2026-12-06: a blow is delivered one of three ways, and looks like its attacker's
  element.
  - Delivery is the show's (`StrikeShow.delivery`, `choreography.ts`), and it is how the attacker
    fights, the same on every strike (`ARCHETYPE_DELIVERY`, `deliveryOf`): Tank, Shell, Swift, Fury
    and Bloodlust close in, Cunning strikes from a step away with a long sweep, and Sage and Rebirth
    fire from afar. A spell or a weapon changes the colours and the burst, not the delivery: first
    deciding it per strike, a spell from afar and a weapon up close, had one pet lunge one turn and
    shoot the next, which looked like a fault. A team battle passes the attacker's archetype too,
    and will pass its Range once team rules give pets one (Attributes 2.0; today every pet is
    fielded at Melee and neither the snapshot nor the playback carries one).
  - Up close, the attacker lunges and leaves claw marks across its victim. A long weapon (reach)
    lunges a little over half as far and sweeps a bright arc down onto the victim, leaving one long
    slash. From afar, the attacker never leaves its spot: it rears back, kicks back as its shot
    leaves at `FIRE_MS`, and the shot lands on `IMPACT_MS`. Timings are otherwise unchanged, so
    `showLength` stays under 650 ms. Without the stage, the page's picture recoils for a shot and the
    page draws the shot itself (`shootOnPage`), a glowing ball in the element's colour, so a ranged
    attack is never a recoil with nothing reaching the victim.
  - The element is the attacker's, read off its traits by the stage (`effects.ts`, every texture
    painted in code). Fire: a fireball trailing embers, and flame tongues and embers. Water: a
    lobbed orb dripping water, and a splash with a flat crown and falling drops. Electric: no shot,
    but a forked bolt that leaps 30 ms before the impact and is drawn three times on new paths,
    with sparks crackling round the attacker as it rears and arcs over the victim. Nature: three
    leaves spiralling round the line, and leaves and spores. Shadow: a dark orb weaving in violet
    smoke, and black smoke with tendrils lashing out. Cosmic: a meteor falling out of the sky onto
    the victim in gold fire and violet smoke, and a crater ringed with stardust, with rock thrown up
    and a gold shockwave (it replaced a comet and a constellation, which players disliked). A pet without traits strikes in its show's colours, as
    before. The burst grows with `StrikeShow.power` (an advantage, a critical hit and a knockout
    bigger, a disadvantage smaller, a miss fizzles), and every effect is sized by the pet it
    leaves or lands on, so a team map's small tiles get smaller ones. Effects still in flight are
    cleared when the stage wakes from a hidden tab.
  - Checked in Chrome with emoji tokens, slowed down to freeze shots mid-flight, in a duel at 960
    and 390 pixels wide and on a team map. The first impacts washed out white under the struck
    pet's own flash and stayed inside its token, so the bursts were made bigger and fire's flash
    orange. Phaser's tweens keep the wall clock (`Date.now()`) while the stage's `later` keeps the
    game loop's; in play both run in real time, so a shot's flight still ends on its impact.
