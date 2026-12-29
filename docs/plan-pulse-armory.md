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
- Balancing on the engine (step 5), the same day: Last Breath Bell and Muffle Bell move up to
  Epic, since cancelling or surviving one blow is worth more than a Rare's budget; Starglass
  Mantle loses its whole reflection; Guardian Link halves the share of damage it takes over
  (rule 28), and Taunt Horn's bonus is a damage cut that works in team battles too; each family's
  level curve is accepted as its character, with the level 60 budget the rule. No item carries a
  crit chance bonus: INT already holds every pet at the 30% cap from about level 20.
- The shop sells all five rarities, Legendary priced high.
- Three slots stay (weapon, armour, trinket); no relic slot.
- The 8 stat-only items already sold (Iron Fang to Focus Sigil) stay plain stat gear. Changed
  later the same day: they are retired in favour of the Pulse Armory (`retired` in the catalog).
  They are off sale (price 0), out of the airdrop list and left out of a wallet's Bag; their
  definitions stay, since copies exist on chain and signed receipts name them, and their modifiers
  stay in the layout 4 ruleset, so no consent moves. A pet already wearing one keeps it. Then
  the consumables, collectibles and materials too, the two shop tonics among them: every item
  before the armory is retired, battles drop armory gear at the old odds (25% a win, 5% a loss,
  weighted toward Common), and the 123 armory items are on sale at their rarity's price.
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
    thorns do for physical damage. A mirror with its second number set also sends the first magic
    strike it takes back whole: the caster takes that strike's damage and the wearer none. Both
    engines keep the rule, but no item uses it since step 5 (Starglass Mantle dropped it). Both count toward the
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
    would take, after that neighbour's cuts, and takes it cut by its own second number (half, for
    the Legendary) into its shield and HP, with none of its other cuts.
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

## The 123 items

Tuned on the real layout 5 engine in step 5. Swing is win-rate points added against an equal
ungeared pet, measured at levels 5, 30, 60 and 100: random pets (birth genes 30 to 70, trained
three points a level spread evenly, random skill, Potential and element), each fight run twice
with the same pets and seed, once with the item and once without, 2,400 fights a cell in duels
and 1,200 in team battles (about one point of noise). Each item is held to its rarity's budget at
level 60. Items marked "team" act on the team map and are measured in three-a-side battles, with
their duel bonus measured in duels. A share in the table is rounded; the rows step 6 enters into
the catalog keep the tuned whole numbers, in `.claude/armory/audit/engine-tuned.json`.

| Item | Slot | Rarity | Effect | Swing at level 5 / 30 / 60 / 100 |
|---|---|---|---|---|
| Harvest Scythe | Weapon | Uncommon | Physical hits deal 25.8% to the rest of the target's column; in a duel, its strikes deal 4.8% more. | 3.7 / 4.8 / 5 / 7.3 (team); duel 3.3 / 4 / 5 / 5.6 |
| Ripple Hammer | Weapon | Uncommon | Physical hits deal 17.5% to the enemies next to the target; in a duel, its strikes deal 4.8% more. | 4.1 / 4.9 / 4.9 / 8.2 (team); duel 3.3 / 4 / 5 / 5.6 |
| Chainspark Rod | Weapon | Rare | Magic strikes jump to the nearest other enemy at 52.7%; in a duel, its strikes deal 8.4% more. | 5.8 / 7.3 / 8 / 11.8 (team); duel 6.4 / 7.1 / 8 / 10.8 |
| Railspear | Weapon | Rare | Hits go on through the target's row at 67.2%, then 39.2%; in a duel, its strikes deal 8.4% more. | 5.3 / 6.3 / 8 / 10.3 (team); duel 6.4 / 7.1 / 8 / 10.8 |
| Tremor Totem | Trinket | Rare | In round 2, the front column loses 5.0% of its max HP. | 5.7 / 6.7 / 7.9 / 11.5 (team); duel 4.5 / 4.8 / 5.8 / 7.5 |
| Shockwave Maul | Weapon | Epic | Physical hits deal 33.6% to the enemies next to the target; in a duel, its strikes deal 11.9% more. | 8.3 / 9.8 / 11 / 14.7 (team); duel 8.9 / 10.8 / 11 / 15.5 |
| Tidewall Scythe | Weapon | Epic | Physical hits deal 56.3% to the rest of the target's column; in a duel, its strikes deal 11.9% more. | 9.7 / 10.9 / 11 / 15.3 (team); duel 8.9 / 10.8 / 11 / 15.5 |
| Volley Bow | Weapon | Epic | Every 3rd round its strike hits every enemy at 121.6%; in a duel, its strikes deal 13.2% more. | 10.6 / 9.8 / 11.1 / 14.3 (team); duel 9 / 10.1 / 11 / 13.9 |
| Starfall Orb | Trinket | Legendary | In round 3, every enemy loses 8.0% of its max HP. | 11.2 / 11.2 / 14.1 / 18.3 (team); duel 7.7 / 7.9 / 8.7 / 11.6 |
| Stormweave Staff | Weapon | Legendary | Magic strikes jump to the nearest other enemy at 80.1%, then 40.0%; in a duel, its strikes deal 15.2% more. | 12.1 / 11.6 / 14 / 18.9 (team); duel 11.5 / 13.8 / 14 / 18.7 |
| Chisel Dagger | Weapon | Common | Hits lower DEF by 2.8% a stack, up to 3 stacks. | 1.5 / 2 / 3 / 4 |
| Rust Axe | Weapon | Uncommon | Hits lower DEF by 4.4% a stack, up to 3 stacks. | 2.2 / 3.2 / 5 / 8 |
| Crushing Pick | Weapon | Rare | Hits lower DEF by 7.4% a stack, up to 3 stacks. | 3.6 / 6.1 / 8 / 12.7 |
| Shatterfang | Weapon | Epic | Hits lower DEF by 7.4% a stack, up to 4 stacks. | 4.8 / 7.8 / 11 / 17 |
| Ruinbringer | Weapon | Legendary | Hits lower DEF by 7.0% a stack, up to 4 stacks, and MDEF by 3.5%. | 6.1 / 10.7 / 14 / 21.2 |
| Bubble Locket | Trinket | Common | Starts behind a shield of 2.7% of its max HP. | 2.5 / 2.5 / 3 / 4 |
| Cloud Buckler | Armour | Uncommon | Starts behind a shield of 3.6% of its max HP; +2% DEF. | 3.3 / 3.9 / 5 / 6.5 |
| Prism Shell | Armour | Rare | Starts behind a shield of 7.7% of its max HP. | 6.7 / 7 / 8 / 10.7 |
| Skyglass Plate | Armour | Epic | Starts behind a shield of 5.6% of its max HP, renewed once below 50% HP. | 9.6 / 10.1 / 11 / 14.6 |
| Pulsewall Mantle | Armour | Legendary | Starts behind a shield of 12.1% of its max HP; +6% DEF. | 11.4 / 12.7 / 14 / 18.5 |
| Oak Guard | Armour | Common | Blocks 0.9% of its DEF from every hit. | 0.1 / 1.4 / 3 / 5.3 |
| Bronze Bulwark | Armour | Uncommon | Blocks 1.6% of its DEF from every hit. | 1.5 / 2.9 / 5 / 10 |
| Riveted Tower | Armour | Rare | Blocks 2.0% of its DEF from every hit, double on a 25% roll. | 2.7 / 4.8 / 8 / 15.2 |
| Gate of Clouds | Armour | Epic | Blocks 3.2% of its DEF from every hit. | 4 / 6.4 / 11.2 / 19.3 |
| Ember Knife | Weapon | Common | A hit burns for 2.8% of itself each round, for 3 rounds. | 2.6 / 2.4 / 3 / 3.5 |
| Viper Tooth | Weapon | Uncommon | A hit burns for 4.5% of itself each round, for 3 rounds. | 3.5 / 3.7 / 5 / 5.9 |
| Cinder Staff | Weapon | Rare | A hit burns for 8.0% of itself each round, for 3 rounds. | 6.5 / 7.3 / 8 / 10.8 |
| Plague Lantern | Trinket | Epic | Every enemy loses 0.8% of its max HP each round. | 5.8 / 7.5 / 11 / 18.1 |
| Sunfire Brand | Weapon | Legendary | A hit burns for 14.5% of itself each round, for 3 rounds. | 10.8 / 13.3 / 13.9 / 18.3 |
| Jagged Knife | Weapon | Common | Critical hits deal 10.6% more. | 1.6 / 2.6 / 3 / 3.4 |
| Hunter’s Fang | Weapon | Uncommon | Critical hits deal 18.0% more. | 2.8 / 4.4 / 5.1 / 5.9 |
| Duelist Saber | Weapon | Rare | Critical hits deal 28.9% more. | 4.8 / 7.3 / 8 / 10 |
| Skyfall Blade | Weapon | Epic | Critical hits deal 44.5% more. | 7.5 / 11 / 11 / 15.2 |
| Comet Edge | Weapon | Legendary | Critical hits deal 56.6% more. | 9.3 / 13.4 / 14 / 17.7 |
| Padded Jerkin | Armour | Common | Takes 1.9% less damage. | 2.7 / 2.9 / 3 / 3.8 |
| Ironbark Vest | Armour | Uncommon | Takes 3.3% less damage. | 4.1 / 3.9 / 5 / 6 |
| Stonehide Cuirass | Armour | Rare | Takes 6.3% less damage. | 7.1 / 7.1 / 8 / 10.7 |
| Titan Shell | Armour | Epic | Takes 9.2% less damage. | 10 / 10.2 / 11 / 14.8 |
| Mountain Heart Plate | Armour | Legendary | Takes 7.1% less damage; +5% HP. | 12.3 / 12.7 / 14 / 17.3 |
| Astral Sigil | Trinket | Uncommon | For cosmic pets: its advantage hits at 165%, its disadvantage at 102%. | 5.5 / 5.5 / 5 / 4.9 |
| Ember Sigil | Trinket | Uncommon | For fire pets: its advantage hits at 153%, its disadvantage at 98%. | 4.5 / 5 / 5.1 / 4 |
| Grove Sigil | Trinket | Uncommon | For nature pets: its advantage hits at 167%, its disadvantage at 102%. | 4.8 / 5.7 / 5 / 5.3 |
| Spark Sigil | Trinket | Uncommon | For electric pets: its advantage hits at 169%, its disadvantage at 103%. | 5.9 / 6 / 5.1 / 5.3 |
| Tide Sigil | Trinket | Uncommon | For water pets: its advantage hits at 151%, its disadvantage at 97%. | 4.2 / 5.2 / 5 / 3.5 |
| Umbra Sigil | Trinket | Uncommon | For shadow pets: its advantage hits at 164%, its disadvantage at 101%. | 5.3 / 5.5 / 4.9 / 4.2 |
| Prism of Balance | Trinket | Epic | Its strikes never suffer an element disadvantage; it takes 5.9% less damage. | 8.9 / 10.1 / 10.9 / 13.6 |
| Wisp Feather | Trinket | Common | Dodges 5.1% of physical strikes. | 2.5 / 2.3 / 3 / 4 |
| Mistweave Cloak | Armour | Uncommon | Dodges 9.1% of physical strikes. | 4.3 / 5 / 5 / 7.2 |
| Fox Tail Charm | Trinket | Rare | Dodges 15% of physical strikes. | 7.2 / 8.3 / 8 / 11.5 |
| Phantom Silk | Armour | Epic | Dodges 20.2% of physical strikes. | 9.2 / 11.7 / 11 / 15.8 |
| Cloudstep Sash | Trinket | Legendary | Dodges 21.2% of physical strikes; after a dodge its next strike deals 20% more. | 10.8 / 14 / 14 / 18.5 |
| Mercy Pin | Weapon | Uncommon | 19.5% more damage to targets below 30% HP. | 3.2 / 3.9 / 5 / 6.5 |
| Reaper’s Sickle | Weapon | Rare | 52.4% more damage to targets below 25% HP. | 6.2 / 6.6 / 8 / 11.3 |
| Final Verse | Weapon | Legendary | Strikes on targets below 56.3% HP are always critical. | 12.2 / 12.6 / 14 / 18.4 |
| Swallow Charm | Trinket | Common | +10.3% Speed. | 1.5 / 2.6 / 3 / 5.3 |
| Tailwind Ribbon | Trinket | Uncommon | +30% Speed. | 3.8 / 5.2 / 4.6 / 5.6 |
| Gale Spurs | Trinket | Rare | +30% Speed; its strikes deal 3.3% more. | 5.9 / 7.7 / 8 / 9.1 |
| Quicksilver Band | Trinket | Epic | An extra strike every 7 rounds; its strikes deal 1.7% more. | 9.5 / 13.8 / 11 / 20.1 |
| Storm Runner’s Heart | Trinket | Legendary | An extra strike every 7 rounds; +10% Speed. | 11.5 / 15.1 / 13.7 / 24.2 |
| Bitter Herb Pouch | Trinket | Uncommon | Cuts the target's healing by 75% for 3 rounds; its strikes deal 4.8% more. | 3.3 / 4 / 5 / 5.7 |
| Wound Hook | Weapon | Rare | Cuts the target's healing by 75% for 3 rounds; its strikes deal 8.4% more. | 6.4 / 7.1 / 8 / 10.8 |
| Ashen Thorn | Weapon | Epic | Cuts the target's healing by 75% for 3 rounds and strips 20% of its shield; its strikes deal 11.8% more. | 8.9 / 10.7 / 11 / 15.5 |
| Leech Fang | Weapon | Common | Heals 4.6% of the physical damage its strikes deal; +2% ATK. | 2.3 / 2.8 / 3 / 4.1 |
| Thirsting Hook | Weapon | Uncommon | Heals 7.2% of the physical damage its strikes deal; +3% ATK. | 3.9 / 4.7 / 5 / 6.8 |
| Crimson Tooth | Weapon | Rare | Heals 10.4% of the physical damage its strikes deal; +5% ATK. | 5.8 / 7 / 8 / 10.5 |
| Vampire Moth Charm | Trinket | Rare | Heals 11.8% of the magic damage its strikes deal; +4% INT. | 6.6 / 6.8 / 8 / 11.2 |
| Bloodmoon Scythe | Weapon | Epic | Heals 15.9% of the physical damage its strikes deal; +6% ATK. | 8.8 / 10.3 / 11 / 14.6 |
| Heartdrinker | Weapon | Legendary | Heals 10.9% of the damage its strikes deal; +8% ATK. | 11.1 / 13.1 / 14 / 18.9 |
| Rune Scarf | Trinket | Common | Takes 4.2% less magic damage. | 2.6 / 2.7 / 3 / 3.2 |
| Warding Hood | Armour | Uncommon | Takes 5.9% less magic damage; +3% MDEF. | 3.9 / 4.1 / 5 / 6.4 |
| Sigil Cloak | Armour | Rare | Takes 13.3% less magic damage. | 7.3 / 6.7 / 8 / 10.8 |
| Hexproof Talisman | Trinket | Epic | Takes 18.9% less magic damage and cannot be silenced. | 10.3 / 9.9 / 11 / 14.4 |
| Needle Rapier | Weapon | Uncommon | Ignores 11.1% of DEF. | 2.4 / 3.5 / 5 / 7.5 |
| Arcane Prism | Trinket | Rare | ignores 18.1% of MDEF. | 4 / 5.4 / 8 / 12 |
| Lancehead | Weapon | Rare | Ignores 18.5% of DEF. | 4.2 / 6.3 / 8 / 12 |
| Starpierce Glaive | Weapon | Epic | Ignores 24.5% of DEF. | 5.8 / 9.1 / 11 / 16.5 |
| Unmaker’s Wand | Weapon | Legendary | ignores 24.6% of MDEF; +6% INT. | 8.5 / 11.4 / 14 / 20.6 |
| Mossknit Scarf | Trinket | Common | Each round heals 3.2% of the HP it lost the round before. | 2 / 2 / 3 / 3.6 |
| Dewdrop Pendant | Trinket | Uncommon | Each round heals 5.0% of the HP it lost the round before. | 3.3 / 3.7 / 5 / 6.8 |
| Spring Bark Mail | Armour | Rare | Each round heals 7.1% of the HP it lost the round before; +3% DEF. | 5.5 / 6.4 / 8 / 10.9 |
| Lifebloom Robe | Armour | Epic | Each round heals 7.6% of the HP it lost the round before; +4% HP. | 9 / 10 / 11 / 15.5 |
| Evergreen Heart | Trinket | Legendary | Each round heals 10.7% of the HP it lost the round before, twice that below 30% HP. | 10.9 / 12.3 / 14 / 18.1 |
| Ember Quill | Trinket | Epic | Once a fight, survives a lethal hit with 7.3% of its HP. | 12.8 / 11.2 / 11 / 15.2 |
| Last Breath Bell | Trinket | Epic | Once a fight, survives a lethal hit with 7.3% of its HP. | 12.8 / 11.2 / 11 / 15.2 |
| Undying Coin | Trinket | Legendary | Once a fight, survives a lethal hit with 5.9% of its HP, then takes 30% less damage for 2 rounds. | 12.9 / 11.5 / 14 / 16.7 |
| Twin Fang Blades | Weapon | Epic | Strikes twice at 51.5% each, each hit healing 10%. | 7.8 / 9.9 / 11 / 15 |
| Kindled Mail | Armour | Legendary | Below 30% HP, a shield of 10.0% of its max HP, and physical strikers burn for 10% of their hit. | 11.2 / 13 / 14 / 18.2 |
| Sky Whale Bell | Trinket | Legendary | Every teammate starts behind a shield of 6.9% of its max HP. | 9.3 / 11 / 14 / 17.1 (team); duel 6.1 / 6.3 / 7.2 / 9.9 |
| Storm Heart of the Pulse | Trinket | Legendary | An extra strike every 6 rounds, stunning on 6% of them. | 12.5 / 12.7 / 14.8 / 20 |
| Hush Dart | Weapon | Uncommon | Silences on 15% of hits, for 1 action; its strikes deal 4.8% more. | 3.7 / 4 / 5 / 5.6 |
| Muffle Bell | Trinket | Epic | The first enemy spell of the fight fizzles; it takes 1.6% less damage. | 14.1 / 12.8 / 11 / 11.7 |
| Void Choker | Trinket | Epic | Silences on 15% of hits, for 2 actions; its strikes deal 11.7% more. | 9.5 / 10.5 / 10.9 / 15.1 |
| Frost Needle | Weapon | Uncommon | Hits slow the target by 30%, for 2 rounds. | 5.3 / 5.7 / 4.7 / 5.9 |
| Tar Flask | Trinket | Rare | Every enemy is 30% slower for the first 2 rounds; its strikes deal 8.3% more. | 6.4 / 6.1 / 8 / 10.8 |
| Glacier Edge | Weapon | Epic | Hits slow the target by 15%, stacking 2 times, for 2 rounds; its strikes deal 6.5% more. | 9.8 / 11.6 / 11 / 14.3 |
| Winter Crown | Trinket | Legendary | Every enemy is 30% slower; its strikes deal 9.2% more. | 11.5 / 13.6 / 14 / 17.9 |
| Mirror Shard | Trinket | Uncommon | Returns 8.4% of the magic damage it takes. | 4 / 3.8 / 5 / 5.5 |
| Glimmer Veil | Armour | Rare | Returns 11.4% of the magic damage it takes; +4% MDEF. | 6.3 / 6.3 / 8 / 10 |
| Moon Mirror | Trinket | Epic | Returns 19.5% of the magic damage it takes. | 8.9 / 9.4 / 11 / 14.2 |
| Starglass Mantle | Armour | Legendary | Returns 28.8% of the magic damage it takes. | 11.2 / 12.8 / 14 / 19 |
| Pebble Sling | Weapon | Common | Stuns on 3.3% of hits. | 2.5 / 2.7 / 3 / 4.3 |
| Thunder Club | Weapon | Uncommon | Stuns on 4.2% of hits; +2% ATK. | 4 / 4.3 / 5 / 6.3 |
| Quake Maul | Weapon | Rare | Stuns on 6.8% of hits; +3% ATK. | 6.5 / 6.7 / 8 / 10.3 |
| Skybreaker Hammer | Weapon | Epic | Stuns on 12.3% of hits; a stunned target takes 10% more from it. | 9.9 / 10 / 11 / 14.3 |
| Worldstopper Mace | Weapon | Legendary | Stuns on 16.2% of hits; the stun also silences. | 12.4 / 12.7 / 14 / 18.4 |
| Medic’s Satchel | Trinket | Uncommon | Each round heals the lowest-HP ally by 0.4% of its max HP. | 0.5 / 0.7 / 2.4 / 5.4 (team); duel 1.9 / 2.7 / 4.9 / 8.9 |
| Rally Banner | Trinket | Rare | Neighbouring allies gain 16.9% ATK; in a duel, its strikes deal 8.4% more. | 5.8 / 6.6 / 8 / 11.3 (team); duel 6.4 / 7.1 / 8 / 10.8 |
| Shield Wall Standard | Trinket | Rare | Neighbouring allies take 6.2% less damage; in a duel, it takes 6.3% less damage. | 4.5 / 5.7 / 8 / 10.4 (team); duel 7.1 / 7 / 8 / 10.6 |
| Taunt Horn | Armour | Rare | Enemies in reach must target it for the first 2 rounds; it takes 5.3% less damage. | 6.1 / 6.8 / 8 / 10.2 (team); duel 6.1 / 6 / 7 / 9.3 |
| Cleave Halberd | Weapon | Epic | Physical hits deal 100% to the enemy behind the target; in a duel, its strikes deal 11.9% more. | 7.5 / 9.4 / 11 / 13.3 (team); duel 8.9 / 10.8 / 11 / 15.5 |
| Formation Drum | Trinket | Epic | The whole team gains 20.6% Speed. | 9.5 / 11.3 / 11 / 14.4 (team); duel 2.9 / 4.4 / 4.2 / 5.6 |
| Guardian Link | Trinket | Legendary | Takes 18.5% of the damage aimed at its neighbours, halved; in a duel, it takes 11.6% less damage. | 10.8 / 10.2 / 14 / 19.1 (team); duel 12.4 / 12.8 / 14 / 17.6 |
| Bramble Vest | Armour | Common | Returns 5.2% of the physical damage it takes. | 2.3 / 2.2 / 3 / 3.1 |
| Spikeshell Coat | Armour | Uncommon | Returns 8.6% of the physical damage it takes. | 3.9 / 4.4 / 5 / 6.1 |
| Urchin Plate | Armour | Rare | Returns 12.3% of the physical damage it takes; +3% DEF. | 5.7 / 7.2 / 8 / 10.5 |
| Thornqueen Bark | Armour | Epic | Returns 20.9% of the physical damage it takes. | 9 / 10.9 / 11 / 14.7 |
| Hedgehog Fortress | Armour | Legendary | Returns 29.9% of the physical damage it takes. | 10.8 / 13.5 / 14 / 18.7 |
| Hawkeye Spear | Weapon | Uncommon | Its strikes cannot be dodged; +9.2% ATK. | 4.1 / 4.6 / 5 / 6.8 |
| Truesight Bow | Weapon | Rare | Its strikes cannot be dodged; +14.8% ATK. | 6.6 / 7.4 / 8 / 10.9 |
| Oracle Lens | Trinket | Epic | Its strikes cannot be dodged; its strikes deal 11.8% more. | 8.9 / 10.7 / 11 / 15.4 |
| Anchor Charm | Trinket | Uncommon | Cannot be stunned in the first 3 rounds; it takes 3.3% less damage. | 4.1 / 3.9 / 5 / 6 |
| Purifying Bead | Trinket | Rare | Clears one stun, slow or burn every 3 rounds; it takes 6.3% less damage. | 7.1 / 7.1 / 8 / 10.7 |
| Unbroken Seal | Trinket | Epic | Immune to stun and slow; deals 10% less damage; it takes 18.8% less damage. | 9.5 / 9.9 / 11 / 15.1 |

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
5. **Balance on the engine.** Done (2026-12-26), on the real layout 5 engine. The harness in
   `.claude/armory/audit/` (`engine-items.ts` holds the 123 items, `balance.ts` tunes them,
   `run-all.sh` runs 31 slices in parallel, `report.ts` and `counters.ts` check them) wrote
   `engine-tuned.json` and the table above. All 123 land within 1 point of their budget at level
   60: in duels, or for the 18 team items in team battles, with each duel bonus at the duel
   budget, and a team item that also acts in duels (the medic heals its own wearer there) held by
   the larger of its two swings. Each counter at least halves its target: heal cut leaves
   lifesteal and regeneration 19% to 47% of their swing, true strike leaves dodge none. 33 of 492
   item-and-level cells lie more than 2 points from their rarity's average; the families' level
   curves were accepted (see the decisions), so this is a report, not a gate.
6. **Backend.** The battle workers replay layout 5 with `replayEffectsBattle`; indexer-go's verify
   path (`VerifyTeam`, `Verify` and the gRPC messages in `proto/`) gains layout 5, carrying each
   fighter's effects and the effect configuration, so the circuit breaker covers it; acceptance
   runs `findEffectConflicts` beside `findEquipmentMismatches`. Catalog entries in a new id range (1000 to 1999) with their effects, layout 5
   served for EVM, `ItemCore.registerItemSlot` for every new id, and shop prices. Check: the
   backend suite, and a duel and a team battle between geared pets on a local stack whose
   receipts pass the verifier.
   First half done (2026-12-26): indexer-go answers `VerifyEffectsBattle` (every `effects.json`
   case passes through the wire), the duel and team workers hand a layout 5 battle to
   `worker/effects.worker.ts`, which fights it with `replayEffectsBattle`, stores combat log 3
   with its start HP and checks Go's answer, and acceptance refuses a pet wearing two items of
   one effect kind (`equipment-effect-conflict`). Second half done the same day: the 123 items are
   in the catalog (`backend/src/features/inventory/armory.data.ts`, written by
   `.claude/armory/audit/gen-catalog.mjs` from `engine-tuned.json`; ids 1101 to 1148 weapons,
   1201 to 1228 armour, 1301 to 1347 trinkets), each an `armory` effect that names the protocol's
   effect and bonus kinds and is held to its bounds when the catalog is written. With
   `PULSE_ARMORY_ENABLED` on, EVM duels and team battles are served one layout 5 ruleset; off, the
   armory items reach no ruleset, so the layout 4 hash does not move. The seeder's `--with-chain`
   registers their slots on ItemCore, and their prices are in
   `contracts/ethereum/scripts/shop-prices-armory.json`, apart from `shop-prices.json`. Checked
   without a chain: 2,000 random loadouts (1,500 duels, 500 team battles, all 123 items worn) passed
   acceptance's gear checks and were fought by the TypeScript engine as the compute worker fights
   them, recomputed by the Go engine over gRPC through the worker's own request, and compared by
   its own comparison, with no disagreement. That run found one bug the unit tests had mocked
   away: the stat rules went out labelled layout 5, which Go refuses. The on-chain check (geared
   pets on a running stack, receipts through the verifier) moves to step 8, since it needs the
   items registered and on sale.
7. **Frontend.** The Ledger's playback (`useVerifiedBattleReceipt`) replays duels with
   `replayDuelBattle`, which refuses layout 5: it needs `replayEffectsBattle` and a playback that
   reads combat log 3's events. Effect text in the Bag, the shop and the Equipment tab; one stage visual per
   effect; the item pictures from `.claude/armory/items`. Check: frontend suite, and each screen
   at the usual window sizes.
   Playback done (2026-12-26): the duel replay and the Ledger replay layout 5 with
   `replayEffectsBattle`, the team playback takes combat log 3 once it hashes to the receipt, and
   `shared/src/utils/effectsPlayback.ts` carries each event into the strike shapes the screens play,
   with how to stage it, its pop and its sentence. Only strikes animate as attacks; burns, thorns,
   heals and statuses play `still` on their pet, in colours of their own, which stand in until
   each effect has its own visual. Every `effects.json` case, played back, ends on the HP both
   engines wrote. Text, pictures and the equip rule done the same day: an armory effect has a
   short name for the Equipment tab's tag and lists (`armoryEffectName`), its sentence with the
   numbers is the description the Bag's and the shop's "?" explain, the Equipment tab offers a
   second item of one effect disabled, naming the one worn (`sameEffectWorn`), and the image
   service serves the 123 painted pictures from `assets/items` ahead of its store. Stage visuals
   done the same day: every event kind but a blow has a named look of its own on the Phaser stage
   (`StrikeEffects.event`), built from the stage's existing pieces, and a strike's item flags draw
   their marks over the struck pet as its burst fades (`StrikeEffects.marks`); a splash, volley or
   guardian hit is a `spill` rather than a second lunge, and an event that is not a blow takes a
   shorter beat. Checked on the real stage in a preview page: burns, thorns, a medic, a lost turn
   and a stunning, armour-breaking strike each read as what they are. Step 7 is done.
8. **Ship.** In order: restart indexer-go so it answers `VerifyEffectsBattle`; run
   `pnpm tsx scripts/seed-item-catalog.ts --with-chain` from `backend/` (the 123 definitions and
   their ItemCore slots); run `set-shop-prices.ts --prices=scripts/shop-prices-armory.json`; then
   set `PULSE_ARMORY_ENABLED=true` and restart the backend. Defenders see their consent needs
   signing again. Check: a defender's old authorization is refused and a new one accepted, and a
   duel and a team battle between geared pets settle with receipts that pass the verifier.
