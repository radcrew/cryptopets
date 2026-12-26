# Pulse Armory, phase 1

Battle gear with effects: items that change how a fight plays, not only its numbers. The full
proposal (123 items, pictures, balance audit) is the Pulse Armory page; this plan is what phase 1
builds, and the rules both live combat engines implement.

## Decisions (2026-12-26)

- The effects are built into both live combat engines (`protocol/src/combat` and
  `services/indexer-go/internal/combat`) before any item goes on sale. No stat-only stand-ins.
- The audit's fixes hold: no effect is a flat amount that fades with level; per fight, item
  healing restores at most 20% of a pet's max HP and item damage outside strikes takes at most
  15%; the dead mechanics are repaired; every ambiguous rule is written below before any engine
  code.
- Each item rarity has a power budget: its duel win-rate swing at level 60 against an equal
  ungeared pet is 3, 5, 8, 11 or 14 points (Common to Legendary).
- Phase 1 is 12 effects and 44 items. Team auras, area damage and the rest of the 123 follow.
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
4. **Order in a strike.** Type roll; dodge (physical only, skipped by true strike); base damage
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
11. **No death saves, no execute and no area** in phase 1; a pet at 0 HP is out, as now.
12. **Team battles** apply the same rules per strike and per target. Thorns hit the striker;
    burn and heal cut sit on the struck pet.

## Phase 1 items

Swing is percentage points of win rate added against an equal ungeared pet, from the harness at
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

## Build steps

Each step ends on a check that must pass before the next starts.

1. **Rules.** Write the section above into `docs/battle-protocol.md` §F with ruleset layout 5.
   Check: every rule has a vector case planned, including the edges (a stun at the cap, a burn on
   a pet at 1 HP, thorns on a killing blow, heal cut against a full heal, the 20% and 15% caps).
2. **TypeScript engine.** Layout 5 in `protocol/src/combat` (duel and team), the ruleset v3
   catalog with effects, and `effects.json` generated by a script. Check: every `battle.json`,
   `equipment.json`, `team.json` and `attributes.json` case still passes unchanged, which
   proves layout 5 costs an ungeared fight nothing.
3. **Go engine.** Written from the spec, not from the TypeScript. Check: `effects.json` and every
   older vector file pass in `go test ./internal/combat`.
4. **Verifier.** The equipment check covers effects. Check: a receipt whose snapshot claims an
   effect the catalog does not declare is rejected.
5. **Rebalance on the engine.** Rerun the budget against the TypeScript engine itself, with
   skills, and against team battles. Check: every item within 2 points of its rarity's average
   at each level, and each counter (heal cut against lifesteal and regeneration, true strike
   against dodge) cuts its target's swing at least in half.
6. **Backend.** Catalog entries in a new id range (1000 to 1999) with their effects, layout 5
   served for EVM, `ItemCore.registerItemSlot` for every new id, and shop prices. Check: the
   backend suite, and a duel and a team battle between geared pets on a local stack whose
   receipts pass the verifier.
7. **Frontend.** Effect text in the Bag, the shop and the Equipment tab; one stage visual per
   effect; the item pictures from `.claude/armory/items`. Check: frontend suite, and each screen
   at the usual window sizes.
8. **Ship.** Restart the backend on the new ruleset; defenders see their consent needs signing
   again. Check: a defender's old authorization is refused and a new one accepted.
