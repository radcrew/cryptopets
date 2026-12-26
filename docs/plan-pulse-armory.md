# Pulse Armory

Battle gear with effects: items that change how a fight plays, not only its numbers. The full
proposal (123 items, pictures, balance audit) is the Pulse Armory page. This plan builds all 123
into both live combat engines as ruleset layout 5, switched on once, and holds the rules those
engines implement.

## Decisions (2026-12-26)

- The effects are built into both live combat engines (`protocol/src/combat` and
  `services/indexer-go/internal/combat`) before any item goes on sale. No stat-only stand-ins.
- The audit's fixes hold: no effect is a flat amount that fades with level; per fight, item
  healing restores at most 20% of a pet's max HP and item damage outside strikes takes at most
  15%; the dead mechanics are repaired; every ambiguous rule is written below before any engine
  code.
- Each item rarity has a power budget: its duel win-rate swing at level 60 against an equal
  ungeared pet is 3, 5, 8, 11 or 14 points (Common to Legendary).
- All 123 items ship together in layout 5, so every defender signs consent once (decided later
  the same day, replacing a first phase of 44). They are built in steps, family by family, and
  nothing is sold until the whole set is in both engines.
- An item that needs a teammate or a second enemy (area damage and the auras that act on
  neighbours) carries a small duel bonus, so no item is dead weight in a duel (rule 29).
- The shop sells all five rarities, Legendary priced high.
- Three slots stay (weapon, armour, trinket); no relic slot.
- The 8 stat-only items already sold (Iron Fang to Focus Sigil) stay plain stat gear.
- Effects ship as ruleset layout 5. Every defender signs consent again once.

## What the balance model found

The harness (`.claude/armory/audit/phase1.mjs`, git-ignored with the rest of the armory) now
models layout 4 stats: birth genes plus three trained points a level, the tier multiplier and
Potential. Under them, two pets of one level grow alike as they climb (by level 100 most genes
sit near 99), so any lasting edge decides more fights at high level. Every proportional effect
follows one curve: about half its level-60 swing at level 5 and nearly double at level 100.

A flat effect follows a different curve. A shield of a fixed number of hit points, or a flat
+ATK, is worth most at level 5 and fades by level 100, so beside proportional items of its
rarity it is too strong early and too weak late. So every phase 1 effect is proportional (a share
of a hit, of the damage taken or of max HP), and the budget is met at level 60. What that buys is
parity: at every level from 5 to 100, each item's swing is within about 2 points of the average
of its rarity. The audit's warning about max HP was about flat and proportional effects side by
side; with none flat, a shield sized from max HP keeps pace with lifesteal rather than outgrowing
it.

Five top items reach an effect's cap before their budget (Heartdrinker, Thornqueen Bark, Phantom
Silk, Starpierce Glaive, Worldstopper Mace). The caps stay; each carries a small second bonus
that fills the rest.

## The rules

These go into `docs/battle-protocol.md` §F as "Item effects: ruleset layout 5", with a vector
case for each, before either engine is written.

1. **Effects are catalog data.** An equipment item in the ruleset's catalog carries its stat
   modifiers (as now) and, under layout 5, at most one effect and one second bonus, each a kind
   and a whole number. The snapshot freezes each pet's item types; the effect numbers come from
   the ruleset, so the verifier's equipment check covers them.
2. **One item per effect kind per pet.** A pet cannot wear two items of one kind. Second bonuses
   (strike damage, damage cut) add up with each other and with the effect of the same name.
3. **Rolls.** The strike keeps its two rolls (type, then crit). A dodge and a stun each take a
   roll of their own from slots after every strike slot of the round, so a fight with no effect
   items rolls exactly as it does under layout 4.
4. **Order in a strike** (phase 1's families; rule 20 gives the full order). Type roll; dodge (physical only, skipped by true strike); base damage
   with pierce on DEF; element and skill multipliers as now; crit, at 150% plus crit power; the
   strike's damage bonus; the target's damage cut (all cuts together at most 60%); the target's
   shield; HP. Then, on the target, in this order: lifesteal, stun, burn, heal cut, thorns.
5. **Lifesteal** heals a share of the damage the strike dealt, shield included. **Regeneration**
   heals, at the start of each round, a share of the damage taken the round before.
   Both are item healing.
6. **Item healing** at most 20% of max HP per fight per pet, through heal cut. Heal cut lowers
   all healing by 75% (skills' included) for 3 rounds; a new cut renews the 3 rounds.
7. **Shields** are set at the start of the fight as a share of the wearer's max HP and absorb
   strike damage before HP. Burn and thorns pass them by.
8. **Burn** deals each round, at round start, a share of the hit that lit it, for 3 rounds. A new
   burn replaces the old one. **Thorns** return a share of the physical strike damage taken,
   with no reduction. Both are item damage outside strikes: at most 15% of the victim's max HP
   per fight. Neither can be dodged, cut, shielded or reflected, so nothing bounces back and
   forth.
9. **Stun.** A stunned pet skips its next action. A pet can be stunned at most once every two
   rounds, counted from the stun.
10. **Caps** per item: lifesteal 35%, dodge 25%, stun 20%, pierce 30%, thorns 30%, damage cut
    30% (60% all told).
11. **A pet at 0 HP is out**, as now, unless its skill's second chance or an item's second life
    saves it (rule 24).
12. **Team battles** apply the same rules per strike and per target. Thorns hit the striker;
    burn and heal cut sit on the struck pet.

### The other fourteen families

13. **Every effect is a share, never a flat amount.** The cards that still give a number of
    points become shares, for the reason the balance model found: a shield as a share of the
    wearer's max HP, regeneration as a share of the damage taken, block as a share of the
    wearer's own DEF, armour break as a share of the target's DEF, haste and slow as a share of
    Speed, and every second bonus such as "+3 ATK" as a share of that stat. Step 5 sets each share.
14. **More rolls, the same layout 4 fight.** Silence, Riveted Tower's double block, and an extra
    strike's own type, crit, dodge and stun each take a roll from a fixed slot after every strike
    slot of the round, one block of slots per striker. A fight with no effect items still rolls
    exactly as it does under layout 4.
15. **Speed.** Haste raises the wearer's SPD by a share, and Formation Drum every teammate's,
    the wearer's included. Slow lowers a struck target's SPD by a share for 2 rounds, stacking
    to the item's limit. Tar Flask lowers every enemy's SPD for the first 2 rounds, and Winter
    Crown for the whole fight. All raises together are at most +30%, all lowers at most −30%.
    The turn order is worked out from these at the start of each round and holds for the round.
16. **Round start, in this order:** burns and Plague Lantern's decay deal their damage; Tremor
    Totem strikes at the start of the second round and Starfall Orb at the start of the third;
    regeneration and Medic's Satchel heal; Purifying Bead clears, every third round. A pet
    knocked out here does not act in that round.
17. **Extra strikes.** Quicksilver Band and Storm Heart of the Pulse give the wearer an extra
    strike every 4th round, and Storm Runner's Heart every 3rd (rounds 3, 6, 9 and so on), straight
    after its own strike, with its own rolls and every rule of a strike. A pet that loses its
    action to a stun loses the extra strike too. At most one extra strike a round.
18. **Silence.** A silenced pet's next strike (two, for Void Choker) is physical whatever its
    type roll says. Muffle Bell makes the first magic strike any enemy makes in the fight deal
    nothing and set off nothing. Worldstopper Mace's stun also silences the target's next action
    after it. Hexproof Talisman's wearer cannot be silenced.
19. **Taunt.** For the first 2 rounds, an enemy that can reach Taunt Horn's wearer must target
    it, whatever its tactic. With two taunting enemies in reach, the lower slot.
20. **The whole strike, in order:** silence; the type roll; the target (taunt first, then the
    tactic); dodge (physical only, skipped by true strike); base damage, with the attacker's ATK
    raised by Rally Banner neighbours and the target's DEF or MDEF lowered by armour break and
    then pierce; the element factor, with sigils and Prism of Balance; skill multipliers as now;
    the crit at 150% plus crit power (Final Verse: always a crit on a target below its
    threshold); the strike's bonuses and penalties added together (an item's damage bonus,
    execute, Skybreaker Hammer on a stunned target, Cloudstep Sash after a dodge, Unbroken Seal's
    penalty, a duel bonus); the target's cuts added together, at most 60% (damage cut, magic ward
    against magic, Shield Wall Standard neighbours, Undying Coin after it saves); block; Guardian
    Link's share; the Tank's guard; the victim's shield; HP. Then: second chance and second life;
    lifesteal; stun; silence; slow; armour break; burn; heal cut (Ashen Thorn also strips a share
    of the target's shield); thorns; spell mirror; and last, area damage to the other enemies.
21. **Execute** reads the target's HP share before the strike, and its bonus or Final Verse's
    sure crit applies below the item's threshold.
22. **Block** takes a share of the wearer's own DEF off every hit, after the cuts, and never more
    than half the hit. Riveted Tower doubles it on a roll.
23. **Armour break** lowers the target's DEF by a share for each stack (Ruinbringer its MDEF
    too). Each hit adds a stack, up to the item's limit, and keeps every stack for 3 more rounds.
    All stacks together are at most 30%. Pierce then ignores a share of what is left, for that
    strike only, also at most 30%.
24. **Second life.** When a hit would knock the wearer out and its skill's second chance is
    spent or absent, it survives with a share of its max HP, at least 1, once a fight. Any damage
    can set it off: a strike, a burn, thorns or an area hit. Undying Coin then cuts the damage
    the wearer takes for 2 rounds.
25. **Spell mirror** returns a share of the magic damage the wearer takes to the caster, as
    thorns do for physical damage. Starglass Mantle also sends the first magic strike it takes
    back whole: the caster takes that strike's damage and the wearer none. Both count toward the
    15% cap on item damage outside strikes.
26. **Area damage is plain damage.** Splash (the enemies next to the target), sweep (the rest of
    the target's column), Railspear (the target's row, further back), chain (the nearest other
    enemy, then the next), Cleave Halberd (the enemy behind the target) and Volley Bow (every
    enemy, every 3rd round, each at a share instead of one at full) deal a share of the strike's
    base damage, worked out against each victim's own DEF or MDEF and then that victim's cuts,
    block and shield. Area damage never crits, is not counted against the 15% cap, and sets off
    nothing: no lifesteal, stun, burn, thorns or mirror. When a Tank guards, the area centres on
    the pet that took the hit. "Next to", "column", "row" and "behind" use the board's geometry:
    neighbours on the target's side, the same `x`, the same row, and one column further from the
    middle. Chain picks the standing enemy nearest the last one it hit, by `|Δx| + |Δrow|`, then
    the lower slot.
27. **Blasts and decay.** Tremor Totem (the front column), Starfall Orb (every enemy) and Plague
    Lantern (every enemy, each round) take a share of each victim's max HP. Like burns, they pass
    shields by, and they count toward the 15% cap.
28. **Team auras act on standing teammates.** Rally Banner raises its neighbours' ATK; Shield
    Wall Standard adds to its neighbours' damage cut, within the 60%; Formation Drum is rule 15;
    Medic's Satchel heals the standing teammate with the lowest HP share, the wearer included, by
    a share of that pet's max HP at each round start; Sky Whale Bell starts every teammate with a
    shield of a share of its own max HP; Guardian Link takes a share of the damage each neighbour
    would take, after that neighbour's cuts, into its own shield and HP, without cutting it again.
    A pet next to two banners of one kind gains once.
29. **Duel bonuses.** Splash, sweep, Railspear, chain, Cleave Halberd, Volley Bow, Taunt Horn,
    Rally Banner, Shield Wall Standard and Guardian Link each carry a duel bonus (a damage bonus,
    or a damage cut for the defensive ones), which applies only when both sides began the battle
    with one fighter. In a team battle it never applies, even after teammates fall.
30. **Element tuners.** A sigil works only for a pet of its own element: its strikes with the
    advantage use 125 instead of 115, and with the disadvantage 90 instead of 85. Prism of
    Balance raises the wearer's own strikes to at least 100, as a Sage's magic strikes are now.
31. **Unstoppable.** Anchor Charm's wearer cannot be stunned in the first 3 rounds. Purifying
    Bead clears one of the wearer's own afflictions every third round, a stun first, then a slow,
    then a burn. Unbroken Seal's wearer cannot be stunned or slowed, and its strikes deal a share
    less.
32. **Signatures.** Twin Fang Blades land each strike as two hits of a share each, with one type,
    crit and dodge roll for both, and each hit heals a share of its damage. Kindled Mail, once a
    fight, when a hit takes the wearer below 30% HP, gives it a shield of a share of its max HP,
    and from then on burns each physical striker for a share of its hit. Sky Whale Bell is rule
    28; Storm Heart of the Pulse is rule 17, with a stun chance on its extra strikes only.
33. **Caps for the new families.** Phase 1's caps stay (rule 10). Added: haste +30% and slow −30%
    (rule 15), armour break and pierce 30% each (rule 23), block at most half a hit (rule 22), and
    silence at most 15% a strike. The 60% cut total covers magic ward, Shield Wall Standard and
    Undying Coin; the 20% healing cap covers Medic's Satchel and Twin Fang Blades; the 15% cap
    on damage outside strikes covers spell mirror, decay and the blasts.

### Calls made in these rules, for review

- Every card that gives flat points becomes a share (rule 13).
- Area damage is plain damage: worked out against each victim's own defence, never a crit, and
  it sets nothing off, so one item cannot stun or burn a whole team (rule 26).
- A duel bonus applies only to a battle that began one-on-one (rule 29).
- Second life saves after the skill's second chance, and burns or thorns can set it off
  (rule 24).
- Extra strikes come on every 3rd or 4th round and are lost to a stun (rule 17).
- Taunt overrides tactics for 2 rounds (rule 19).
- Auras of one kind do not stack on a pet (rule 28).
- A sigil does nothing for a pet of another element, and Prism of Balance lifts only the
  wearer's own weak strikes (rule 30).

## Tuned items (44 of 123)

The first 44, tuned before the whole set was chosen. Step 5 retunes them on the engine with the
rest. Swing is percentage points of win rate added against an equal ungeared pet, from the harness at
6,000 paired fights per cell; it moves by about one point between runs. Rarity is the item's
five-step scale.

| Item | Slot | Rarity | Effect | Swing at level 5 / 30 / 60 / 100 |
|---|---|---|---|---|
| Leech Fang | Weapon | Common | Heals 6% of the damage its strikes deal. | 1.8 / 2.5 / 3.6 / 6.1 |
| Thirsting Hook | Weapon | Uncommon | Heals 9% of the damage its strikes deal. | 2.9 / 4.0 / 5.5 / 10.1 |
| Crimson Tooth | Weapon | Rare | Heals 13% of the damage its strikes deal. | 4.3 / 5.8 / 7.9 / 14.9 |
| Bloodmoon Scythe | Weapon | Epic | Heals 18% of the damage its strikes deal. | 5.6 / 7.7 / 10.8 / 20.4 |
| Heartdrinker | Weapon | Legendary | Heals 35% of the damage its strikes deal; its strikes deal 3% more. | 8.2 / 10.5 / 14.1 / 26.5 |
| Dewdrop Pendant | Trinket | Uncommon | At the start of each round, heals 9% of the damage it took the round before. | 2.2 / 3.5 / 5.1 / 9.8 |
| Spring Bark Mail | Armour | Rare | At the start of each round, heals 14% of the damage it took the round before. | 3.8 / 5.7 / 8.3 / 16.5 |
| Lifebloom Robe | Armour | Epic | At the start of each round, heals 18% of the damage it took the round before. | 5.2 / 7.4 / 11.2 / 21.6 |
| Bubble Locket | Trinket | Common | Starts the fight behind a shield worth 5% of its max HP. | 1.9 / 2.6 / 3.5 / 5.9 |
| Prism Shell | Armour | Rare | Starts the fight behind a shield worth 12% of its max HP. | 4.5 / 5.9 / 7.8 / 14.7 |
| Skyglass Plate | Armour | Epic | Starts the fight behind a shield worth 18% of its max HP. | 6.8 / 8.5 / 11.4 / 21.4 |
| Pulsewall Mantle | Armour | Legendary | Starts the fight behind a shield worth 23% of its max HP. | 8.5 / 10.6 / 14.4 / 26.3 |
| Padded Jerkin | Armour | Common | Takes 4% less damage from strikes. | 2.0 / 2.6 / 3.3 / 5.8 |
| Ironbark Vest | Armour | Uncommon | Takes 6% less damage from strikes. | 2.9 / 3.6 / 4.7 / 8.5 |
| Stonehide Cuirass | Armour | Rare | Takes 10% less damage from strikes. | 4.6 / 5.9 / 7.8 / 14.4 |
| Titan Shell | Armour | Epic | Takes 15% less damage from strikes. | 7.2 / 8.8 / 11.7 / 21.7 |
| Spikeshell Coat | Armour | Uncommon | Returns 15% of the physical strike damage it takes to the striker. | 2.9 / 3.5 / 4.9 / 9.3 |
| Urchin Plate | Armour | Rare | Returns 24% of the physical strike damage it takes to the striker. | 3.9 / 5.3 / 7.7 / 14.6 |
| Thornqueen Bark | Armour | Epic | Returns 30% of the physical strike damage it takes to the striker; takes 3% less damage from strikes. | 6.0 / 7.9 / 11.4 / 21.8 |
| Wisp Feather | Trinket | Common | 9% chance to dodge a physical strike. | 1.9 / 2.5 / 3.4 / 5.9 |
| Mistweave Cloak | Armour | Uncommon | 15% chance to dodge a physical strike. | 3.3 / 4.1 / 5.8 / 10.1 |
| Fox Tail Charm | Trinket | Rare | 23% chance to dodge a physical strike. | 5.1 / 6.4 / 8.7 / 15.6 |
| Phantom Silk | Armour | Epic | 25% chance to dodge a physical strike; takes 3% less damage from strikes. | 7.3 / 8.8 / 11.7 / 21.1 |
| Hawkeye Spear | Weapon | Uncommon | Its strikes cannot be dodged, and deal 9% more. | 3.3 / 4.1 / 5.5 / 10.6 |
| Truesight Bow | Weapon | Rare | Its strikes cannot be dodged, and deal 14% more. | 5.1 / 6.4 / 8.6 / 16.1 |
| Pebble Sling | Weapon | Common | 5% chance that a strike stuns the target, which loses its next action. | 1.8 / 2.5 / 3.3 / 6.1 |
| Thunder Club | Weapon | Uncommon | 8% chance that a strike stuns the target, which loses its next action. | 3.0 / 4.0 / 5.1 / 9.6 |
| Quake Maul | Weapon | Rare | 13% chance that a strike stuns the target, which loses its next action. | 4.7 / 6.4 / 8.4 / 15.0 |
| Skybreaker Hammer | Weapon | Epic | 18% chance that a strike stuns the target, which loses its next action. | 6.5 / 8.6 / 11.1 / 20.0 |
| Worldstopper Mace | Weapon | Legendary | 20% chance that a strike stuns the target, which loses its next action; its strikes deal 4% more. | 8.4 / 10.9 / 14.3 / 25.7 |
| Needle Rapier | Weapon | Uncommon | Physical strikes ignore 18% of the target's DEF. | 1.7 / 3.3 / 5.0 / 10.4 |
| Lancehead | Weapon | Rare | Physical strikes ignore 27% of the target's DEF. | 2.5 / 4.9 / 7.9 / 16.5 |
| Starpierce Glaive | Weapon | Epic | Physical strikes ignore 30% of the target's DEF; its strikes deal 4% more. | 4.0 / 7.1 / 11.2 / 22.8 |
| Jagged Knife | Weapon | Common | Critical hits deal 18% more. | 1.3 / 2.3 / 3.0 / 5.8 |
| Hunter's Fang | Weapon | Uncommon | Critical hits deal 31% more. | 2.5 / 3.9 / 5.1 / 9.9 |
| Duelist Saber | Weapon | Rare | Critical hits deal 49% more. | 3.8 / 6.0 / 8.2 / 14.7 |
| Skyfall Blade | Weapon | Epic | Critical hits deal 70% more. | 5.2 / 8.0 / 11.3 / 19.8 |
| Comet Edge | Weapon | Legendary | Critical hits deal 93% more. | 6.4 / 10.2 / 14.6 / 24.9 |
| Ember Knife | Weapon | Common | A strike burns the target for 5% of the hit each round, for 3 rounds. | 1.7 / 2.2 / 3.0 / 5.4 |
| Viper Tooth | Weapon | Uncommon | A strike burns the target for 9% of the hit each round, for 3 rounds. | 3.1 / 3.9 / 5.3 / 10.4 |
| Cinder Staff | Weapon | Rare | A strike burns the target for 14% of the hit each round, for 3 rounds. | 4.7 / 6.1 / 8.3 / 15.8 |
| Sunfire Brand | Weapon | Epic | A strike burns the target for 20% of the hit each round, for 3 rounds. | 6.5 / 8.0 / 11.1 / 20.5 |
| Bitter Herb Pouch | Trinket | Uncommon | A strike cuts the target's healing by 75% for 3 rounds, and deals 9% more. | 3.3 / 4.1 / 5.5 / 10.6 |
| Wound Hook | Weapon | Rare | A strike cuts the target's healing by 75% for 3 rounds, and deals 14% more. | 5.1 / 6.4 / 8.6 / 16.1 |

## The other 79 items

Their numbers are set in step 5, on the engine, against the same budgets. What each one does:

- **Phase 1 families, with a twist:** Vampire Moth Charm (lifesteal on magic damage); Mossknit
  Scarf and Evergreen Heart (regeneration, Evergreen's doubled below 30% HP); Cloud Buckler (a
  shield and DEF); Mountain Heart Plate (damage cut and HP); Bramble Vest and Hedgehog Fortress
  (thorns); Cloudstep Sash (dodge, then a stronger next strike); Oracle Lens (true strike and crit
  chance); Arcane Prism and Unmaker's Wand (MDEF pierce, Unmaker's with INT); Plague Lantern
  (decay on every enemy); Ashen Thorn (heal cut that strips shields).
- **Area (10):** Harvest Scythe and Tidewall Scythe (sweep), Ripple Hammer and Shockwave Maul
  (splash), Chainspark Rod and Stormweave Staff (chain), Railspear (row), Volley Bow (volley),
  Tremor Totem and Starfall Orb (blasts).
- **Team auras (7):** Medic's Satchel, Taunt Horn, Rally Banner, Shield Wall Standard, Formation
  Drum, Cleave Halberd and Guardian Link.
- **Armour break (5):** Chisel Dagger, Rust Axe, Crushing Pick, Shatterfang, Ruinbringer.
- **Block (4):** Oak Guard, Bronze Bulwark, Riveted Tower, Gate of Clouds.
- **Element tuners (7):** the six sigils, one per element, and Prism of Balance.
- **Execute (3):** Mercy Pin, Reaper's Sickle, Final Verse.
- **Haste (5):** Swallow Charm, Tailwind Ribbon, Gale Spurs (Speed); Quicksilver Band and Storm
  Runner's Heart (extra strikes).
- **Magic ward (4):** Rune Scarf, Warding Hood, Sigil Cloak, Hexproof Talisman.
- **Second life (3):** Last Breath Bell, Ember Quill, Undying Coin.
- **Signature (4):** Twin Fang Blades, Kindled Mail, Sky Whale Bell, Storm Heart of the Pulse.
- **Silence (3):** Hush Dart, Muffle Bell, Void Choker.
- **Slow (4):** Frost Needle, Tar Flask, Glacier Edge, Winter Crown.
- **Spell mirror (4):** Mirror Shard, Glimmer Veil, Moon Mirror, Starglass Mantle.
- **Unstoppable (3):** Anchor Charm, Purifying Bead, Unbroken Seal.

## Build steps

Each step ends on a check that must pass before the next starts.

1. **Rules.** Done (2026-12-26, the calls agreed): `docs/battle-protocol.md` §F, "Item effects:
   ruleset layout 5", with the arithmetic, roll slots, catalog encoding and combat log version 3. Check: every rule
   has a vector case planned, including the edges (a stun at the cap, a burn on a pet at 1 HP,
   thorns on a killing blow, heal cut against a full heal, the 20% and 15% caps, a second life
   set off by a burn, an area hit next to a guarding Tank, a duel bonus in a team battle).
2. **TypeScript engine.** Done (2026-12-26): `protocol/src/combat/effects.ts` (`simulateEffects`,
   duels on the team engine), the layout 5 ruleset (`effectConfig`, `itemEffects`, hash and bundle),
   combat log version 3, and `effects.json` (84 cases) from `scripts/gen-effect-vectors.ts`. Check: every `battle.json`,
   `equipment.json`, `team.json` and `attributes.json` case still passes unchanged, which
   proves layout 5 costs an ungeared fight nothing.
3. **Go engine.** Done (2026-12-26): `services/indexer-go/internal/combat/effects.go`, written from
   the spec after the spec's gaps were closed (when a stun or an on-hit effect applies, what each
   event holds), and `effects_golden_test.go`, which replays `effects.json` and the layout 4
   reductions. Planting bugs in it one at a time grew the file to 106 cases, until every planted
   bug that changes a result fails one. Check: `effects.json` and every
   older vector file pass in `go test ./internal/combat`.
4. **Verifier.** Done (2026-12-26): `replayEffectsBattle` in `protocol/src/snapshot/effects.ts` is the
   one layout 5 replay (duels and team battles, effects looked up from the ruleset by item type),
   and `replayDuelBattle` and `replayTeamBattle` refuse layout 5 rather than replay it under
   layout 4's rules. `@cryptopets/verifier` replays layout 5 receipts with it and hashes combat
   log 3, its equipment check reports a pet wearing two items of one effect kind
   (`findEffectConflicts`), and `EFFECTS_SOURCE_DEFAULT_RULESET` is pinned among its built-in
   bundles. Checked: a fight run with a stronger effect than the named bundle declares fails the
   replay, and every `effects.json` case rebuilt as a snapshot and ruleset replays exactly.
5. **Balance on the engine.** Set all 123 items' numbers against the TypeScript engine itself,
   with skills, in duels and in team battles; area and aura items are budgeted by their team
   swing, and their duel bonus by the duel budget. Check: every item within 2 points of its rarity's average
   at each level, and each counter (heal cut against lifesteal and regeneration, true strike
   against dodge) cuts its target's swing at least in half.
6. **Backend.** The battle workers replay layout 5 with `replayEffectsBattle`; indexer-go's verify
   path (`VerifyTeam`, `Verify` and the gRPC messages in `proto/`) gains layout 5, carrying each
   fighter's effects and the effect configuration, so the circuit breaker covers it; acceptance
   runs `findEffectConflicts` beside `findEquipmentMismatches`. Catalog entries in a new id range (1000 to 1999) with their effects, layout 5
   served for EVM, `ItemCore.registerItemSlot` for every new id, and shop prices. Check: the
   backend suite, and a duel and a team battle between geared pets on a local stack whose
   receipts pass the verifier.
7. **Frontend.** The Ledger's playback (`useVerifiedBattleReceipt`) replays duels with
   `replayDuelBattle`, which refuses layout 5: it needs `replayEffectsBattle` and a playback that
   reads combat log 3's events. Effect text in the Bag, the shop and the Equipment tab; one stage visual per
   effect; the item pictures from `.claude/armory/items`. Check: frontend suite, and each screen
   at the usual window sizes.
8. **Ship.** Restart the backend on the new ruleset; defenders see their consent needs signing
   again. Check: a defender's old authorization is refused and a new one accepted.
