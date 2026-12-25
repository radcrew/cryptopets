package combat

import "fmt"

// Ruleset layout 4, Attributes 2.0 (docs/battle-protocol.md §F, "Attributes 2.0: ruleset
// layout 4"), implemented from that text rather than from protocol/'s TypeScript, so the
// two disagree if either drifts. Layouts 1 to 3 keep Extract and today's initiative
// untouched, because every battle signed under them has to replay exactly as it was.
//
// All values are unsigned integers and every division rounds down.

// StatRules is the layout 4 block of a ruleset. The zero value means "not layout 4": a
// pet's stats come from Extract and its rarity, as every battle before 3.0 was fought.
type StatRules struct {
	// Layout is the ruleset's layout number. Only 4 switches these rules on; 0 to 3 are
	// today's rules, which carry no Attributes 2.0 data.
	Layout             uint8
	TierCuts           [6]uint16
	GenePointsPerLevel uint8
	GeneMax            uint8
	BondMax            uint16
	BondStep           uint8
	BondLoyalStep      uint8
	BondMaxPermille    uint16
	PotentialMin       uint8
	PotentialSpan      uint8
	ReachMin           uint8
	RangedMin          uint8
}

// Layout4 reports whether these are the Attributes 2.0 rules.
func (r StatRules) Layout4() bool { return r.Layout == 4 }

// DefaultLayout4Rules is the layout 4 block with the specification's default values.
func DefaultLayout4Rules() StatRules {
	return StatRules{
		Layout:             4,
		TierCuts:           [6]uint16{298, 347, 390, 430, 459, 492},
		GenePointsPerLevel: 3,
		GeneMax:            99,
		BondMax:            1000,
		BondStep:           1,
		BondLoyalStep:      2,
		BondMaxPermille:    50,
		PotentialMin:       90,
		PotentialSpan:      20,
		ReachMin:           60,
		RangedMin:          90,
	}
}

// Validate refuses a layout 4 block the arithmetic cannot run on. BondMax divides, and a
// Range band that starts below the one before it would make Reach unreachable in a way no
// published ruleset intends.
func (r StatRules) Validate() error {
	if !r.Layout4() {
		if r.Layout > 4 {
			return fmt.Errorf("unknown ruleset layout %d", r.Layout)
		}
		return nil
	}
	if r.BondMax == 0 {
		return fmt.Errorf("bondMax must be above 0")
	}
	if r.ReachMin > r.RangedMin || r.RangedMin > 100 {
		return fmt.Errorf("range bands must satisfy reachMin <= rangedMin <= 100, got %d and %d", r.ReachMin, r.RangedMin)
	}
	return nil
}

// Trained is a pet's trained gene points, one value per stat.
type Trained struct {
	HP, ATK, DEF, INT, MDEF, SPD uint8
}

// Total is the points spent across the six stats.
func (t Trained) Total() uint64 {
	return uint64(t.HP) + uint64(t.ATK) + uint64(t.DEF) + uint64(t.INT) + uint64(t.MDEF) + uint64(t.SPD)
}

// The digit pairs layout 4 reads, beside pair 0 for the element.
const (
	pairHP          = 1
	pairATK         = 2
	pairDEF         = 3
	pairINT         = 4
	pairMDEF        = 5
	pairSPD         = 8
	pairRange       = 9
	pairPotential   = 10
	pairTemperament = 11
)

// statGenes is a pet's six genes in the order HP, ATK, DEF, INT, MDEF, SPD: its birth
// gene from the DNA plus the points it has trained into that stat.
func statGenes(dna DNA, t Trained) [6]uint64 {
	return [6]uint64{
		dna.Pair(pairHP) + uint64(t.HP),
		dna.Pair(pairATK) + uint64(t.ATK),
		dna.Pair(pairDEF) + uint64(t.DEF),
		dna.Pair(pairINT) + uint64(t.INT),
		dna.Pair(pairMDEF) + uint64(t.MDEF),
		dna.Pair(pairSPD) + uint64(t.SPD),
	}
}

// TierFor is the tier a gene total falls in: 1, raised to i + 2 for every i with
// total >= cuts[i].
func TierFor(total uint64, cuts [6]uint16) uint8 {
	tier := uint8(1)
	for i, cut := range cuts {
		if total >= uint64(cut) {
			tier = uint8(i + 2)
		}
	}
	return tier
}

// CurrentTier is a pet's tier from its birth genes and trained points.
func CurrentTier(dna DNA, t Trained, rules StatRules) uint8 {
	var total uint64
	for _, g := range statGenes(dna, t) {
		total += g
	}
	return TierFor(total, rules.TierCuts)
}

// ResolveLayout4 derives a layout 4 pet's stats, before equipment and skills, exactly as
// the specification lists them. Each stat is truncated to 16 bits, as Extract does.
func ResolveLayout4(dna DNA, t Trained, bond uint16, level uint16, rules StatRules) Attrs {
	genes := statGenes(dna, t)
	tier := uint64(CurrentTier(dna, t, rules))
	bondPm := uint64(bond) * uint64(rules.BondMaxPermille) / uint64(rules.BondMax)
	m := 1000 + 50*(tier-1) + bondPm
	g := uint64(rules.PotentialMin) + uint64(rules.PotentialSpan)*dna.Pair(pairPotential)/99
	lv := uint64(level)
	lvHP := 6 * lv * g / 100
	lvStat := 2 * lv * g / 100
	stat := func(gene uint64) uint16 { return uint16((10 + gene + lvStat) * m / 1000) }
	return Attrs{
		HP:      uint16((100 + 4*genes[0] + lvHP) * m / 1000),
		ATK:     stat(genes[1]),
		DEF:     stat(genes[2]),
		INT:     stat(genes[3]),
		MDEF:    stat(genes[4]),
		SPD:     stat(genes[5]),
		Element: uint8(dna.Pair(0) % 6),
	}
}

// ValidateLayout4Pet applies the specification's snapshot rules to one pet: every gene,
// birth plus trained, at most geneMax; the trained points within genePointsPerLevel for
// each level after the first; Bond at most bondMax. It also holds the birth tier to 1 to
// 7, the range the specification gives the snapshot's rarity.
func ValidateLayout4Pet(p PetInputs, rules StatRules) error {
	if p.Rarity < 1 || p.Rarity > 7 {
		return fmt.Errorf("rarity must be 1 to 7, got %d", p.Rarity)
	}
	names := [6]string{"HP", "ATK", "DEF", "INT", "MDEF", "SPD"}
	for i, g := range statGenes(p.DNA, p.Trained) {
		if g > uint64(rules.GeneMax) {
			return fmt.Errorf("%s gene %d is above geneMax %d", names[i], g, rules.GeneMax)
		}
	}
	var earned uint64
	if p.Level > 0 {
		earned = uint64(rules.GenePointsPerLevel) * (uint64(p.Level) - 1)
	}
	if spent := p.Trained.Total(); spent > earned {
		return fmt.Errorf("%d trained points are more than the %d earned by level %d", spent, earned, p.Level)
	}
	if p.Bond > rules.BondMax {
		return fmt.Errorf("bond %d is above bondMax %d", p.Bond, rules.BondMax)
	}
	return nil
}

// RangeFromDNA is a layout 4 fighter's range: Melee below reachMin, Reach from reachMin
// and below rangedMin, Ranged from rangedMin, all read from pair 9.
func RangeFromDNA(dna DNA, rules StatRules) Range {
	gene := dna.Pair(pairRange)
	switch {
	case gene >= uint64(rules.RangedMin):
		return RangeRanged
	case gene >= uint64(rules.ReachMin):
		return RangeReach
	default:
		return RangeMelee
	}
}

// TemperamentFromDNA is Brave, Clever, Wild, Steady or Loyal for pair 11 % 5 equal to
// 0, 1, 2, 3 or 4.
func TemperamentFromDNA(dna DNA) Temperament {
	return TemperamentBrave + Temperament(dna.Pair(pairTemperament)%5)
}

// BondAfter is a fighter's Bond after any layout 4 battle, won or lost: bondLoyalStep
// more for a Loyal pet, bondStep more otherwise, never above bondMax.
func BondAfter(dna DNA, bond uint16, rules StatRules) uint16 {
	step := uint64(rules.BondStep)
	if TemperamentFromDNA(dna) == TemperamentLoyal {
		step = uint64(rules.BondLoyalStep)
	}
	return uint16(min(uint64(bond)+step, uint64(rules.BondMax)))
}

// SimulateLayout4 is the logged duel under layout 4: stats from ResolveLayout4, then each
// pet's equipment, then the skill multipliers, and the higher SPD striking first each
// round. Range and temperament play no part in a duel.
func SimulateLayout4(attacker, defender PetInputs, seed [32]byte, sc SkillConfig, rules StatRules) LoggedResult {
	return simulateLogged(
		ResolveLayout4(attacker.DNA, attacker.Trained, attacker.Bond, attacker.Level, rules), attacker.Skill, attacker.Bonus,
		ResolveLayout4(defender.DNA, defender.Trained, defender.Bond, defender.Level, rules), defender.Skill, defender.Bonus,
		seed, sc, true,
	)
}
