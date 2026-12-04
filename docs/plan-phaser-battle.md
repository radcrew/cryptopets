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
  dynamically, from `game/battle-stage/duel-stage.ts`, so no page but a running duel pays
  for it. A custom build is phase 3's question.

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
  `duel-stage.ts` through `useDuelStage`. Each pet is a token that breathes and bobs out of
  step with its rival. A strike is a crouch, a lunge stretched along the line, a squash against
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
