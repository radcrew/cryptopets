// Package combat is the Go port of the on-chain round-based battle simulator
// (contracts/ethereum/src/CombatSim.sol and the matching Rust combat.rs).
// It exists so indexer-go and the UI can replay a settled battle and estimate
// pre-fight win odds without an RPC simulation, deriving the exact same result
// the chain did from the same (dna, rarity, level, skill, seed) inputs.
//
// Every function here is pure integer math, bit-identical to both contracts —
// cross-chain parity is enforced by the golden vectors in
// contracts/test-vectors/battle.json (see combat_golden_test.go). If a vector
// fails, this port is wrong; fix the Go, never the vector.
package combat

import (
	"fmt"
	"strconv"
)

// Attrs are the level-scaled, rarity-multiplied battle attributes derived from
// a pet's DNA (plan §3.1). Mirrors DnaLib.Attrs / dna::Attrs.
//
// SPD is the sixth battle stat of ruleset layout 4 (docs/battle-protocol.md §F,
// "Attributes 2.0"). Extract, the layout 1 to 3 derivation, never sets it.
type Attrs struct {
	HP      uint16
	ATK     uint16
	DEF     uint16
	INT     uint16 // magic attack + initiative + crits
	MDEF    uint16
	Element uint8 // 0-5
	SPD     uint16
}

// DNA is a pet's DNA: a decimal number of up to 24 digits, read as twelve digit pairs.
//
// PetCore 3.0 writes 24 digits, and 10^24 does not fit a uint64 (2^64 is about
// 1.8 · 10^19), so the number is held as two halves: Lo is the low twelve digits and Hi
// the high twelve. Digit pairs 0 to 5 live in Lo and pairs 6 to 11 in Hi, so reading a
// pair never needs anything wider than a uint64. A 16-digit DNA from before 3.0 is the
// same number with a shorter Hi, and reads exactly as it did when DNA was a uint64.
type DNA struct {
	Lo, Hi uint64
}

// dnaHalf is 10^12, the split between DNA.Lo and DNA.Hi.
const dnaHalf uint64 = 1_000_000_000_000

// MaxDNADigits is the longest DNA ParseDNA accepts.
const MaxDNADigits = 24

// DNAFromUint64 is a DNA that fits a uint64, as every DNA before PetCore 3.0 does.
func DNAFromUint64(v uint64) DNA {
	return DNA{Lo: v % dnaHalf, Hi: v / dnaHalf}
}

// ParseDNA reads 1 to 24 decimal digits, with no sign, no spaces and nothing else.
//
// Strict on purpose: the DNA arrives as text from a snapshot, and anything this does not
// accept is something no honest snapshot holds. Leading zeros are accepted, as
// strconv.ParseUint accepts them.
func ParseDNA(s string) (DNA, error) {
	if len(s) == 0 || len(s) > MaxDNADigits {
		return DNA{}, fmt.Errorf("dna must be 1 to %d digits, got %d", MaxDNADigits, len(s))
	}
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return DNA{}, fmt.Errorf("dna must be decimal digits only, got %q", s)
		}
	}
	split := max(len(s)-12, 0)
	lo, err := strconv.ParseUint(s[split:], 10, 64)
	if err != nil {
		return DNA{}, fmt.Errorf("invalid dna %q: %w", s, err)
	}
	var hi uint64
	if split > 0 {
		if hi, err = strconv.ParseUint(s[:split], 10, 64); err != nil {
			return DNA{}, fmt.Errorf("invalid dna %q: %w", s, err)
		}
	}
	return DNA{Lo: lo, Hi: hi}, nil
}

// String is the DNA as a decimal number, with no leading zeros.
func (d DNA) String() string {
	if d.Hi == 0 {
		return strconv.FormatUint(d.Lo, 10)
	}
	return fmt.Sprintf("%d%012d", d.Hi, d.Lo)
}

// Pair is the two-digit value at pairIdx (0-indexed from the least significant end):
// dna / 100^pairIdx % 100. Pairs past 11 are 0.
func (d DNA) Pair(pairIdx uint32) uint64 {
	half := d.Lo
	if pairIdx >= 6 {
		half, pairIdx = d.Hi, pairIdx-6
	}
	if pairIdx >= 6 {
		return 0
	}
	div := uint64(1)
	for range pairIdx {
		div *= 100
	}
	return (half / div) % 100
}

// digitPair returns the two-digit value at pairIdx (0-indexed, LSB-first):
// (dna / 100^pairIdx) % 100.
func digitPair(dna DNA, pairIdx uint32) uint64 {
	return dna.Pair(pairIdx)
}

// Extract derives level-scaled, rarity-multiplied battle attributes from dna
// (plan §3.1). All intermediate math is u64 to match the contracts before the
// final u16 truncation.
func Extract(dna DNA, rarity uint8, level uint16) Attrs {
	elem := digitPair(dna, 0) % 6
	hpGene := digitPair(dna, 1)
	atkGene := digitPair(dna, 2)
	defGene := digitPair(dna, 3)
	intGene := digitPair(dna, 4)
	mdefGene := digitPair(dna, 5)

	r := max(uint64(rarity), 1)
	mul := 100 + (r-1)*5
	lv := uint64(level)

	return Attrs{
		HP:      uint16((100 + 4*hpGene + 6*lv) * mul / 100),
		ATK:     uint16((10 + atkGene + 2*lv) * mul / 100),
		DEF:     uint16((10 + defGene + 2*lv) * mul / 100),
		INT:     uint16((10 + intGene + 2*lv) * mul / 100),
		MDEF:    uint16((10 + mdefGene + 2*lv) * mul / 100),
		Element: uint8(elem),
	}
}

// elementMod is the element advantage multiplier (out of 100) for a strike
// from attacker onto defender on the six-element wheel (plan §3.2): 115
// (advantage), 85 (disadvantage), or 100 (neutral/same).
func elementMod(attacker, defender uint8) uint64 {
	if attacker == defender {
		return 100
	}
	if defender == (attacker+1)%6 {
		return 115 // attacker hits its next → advantage
	}
	if attacker == (defender+1)%6 {
		return 85 // defender is attacker's next → disadvantage
	}
	return 100 // non-adjacent in the 6-cycle → neutral
}

// resolveSpecies resolves a pet's species id from its DNA cosmetic digit-pair
// and its rarity tier's pool size (plan §3.7), mirroring dna::resolve_species /
// PetCore._resolveSpecies. poolSizes is indexed by rarity-1 (clamped); a pool
// size of 0 means "no species" (id 0).
func resolveSpecies(dna DNA, rarity uint8, poolSizes [5]uint8) uint16 {
	idx := 0
	if rarity > 1 {
		idx = int(rarity - 1)
	}
	if idx > 4 {
		idx = 4
	}
	poolSize := poolSizes[idx]
	if poolSize == 0 {
		return 0
	}
	return uint16(digitPair(dna, 6) % uint64(poolSize))
}
