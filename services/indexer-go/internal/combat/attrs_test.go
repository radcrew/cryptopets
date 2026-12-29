package combat

import (
	"math/rand/v2"
	"strings"
	"testing"
)

// The worked example in docs/battle-protocol.md §F, "Attributes 2.0: ruleset layout 4",
// asserted number for number. The TypeScript port asserts the same numbers.
func TestLayout4WorkedExample(t *testing.T) {
	rules := DefaultLayout4Rules()
	dna, err := ParseDNA("398173550000187130456207")
	if err != nil {
		t.Fatal(err)
	}
	trained := Trained{HP: 3, ATK: 12, DEF: 0, INT: 6, MDEF: 0, SPD: 9}

	birth := TierFor(dna.Pair(1)+dna.Pair(2)+dna.Pair(3)+dna.Pair(4)+dna.Pair(5)+dna.Pair(8), rules.TierCuts)
	if birth != 1 {
		t.Errorf("birth tier = %d, want 1 (total 281)", birth)
	}
	if got := statGenes(dna, trained); got != [6]uint64{65, 57, 30, 77, 18, 64} {
		t.Errorf("genes = %v", got)
	}
	if got := CurrentTier(dna, trained, rules); got != 2 {
		t.Errorf("current tier = %d, want 2 (total 311)", got)
	}
	got := ResolveLayout4(dna, trained, 430, 21, rules)
	want := Attrs{HP: 528, ATK: 118, DEF: 89, INT: 140, MDEF: 77, SPD: 126, Element: 1}
	if got != want {
		t.Errorf("stats = %+v, want %+v", got, want)
	}
	if r := RangeFromDNA(dna, rules); r != RangeReach {
		t.Errorf("range = %d, want Reach", r)
	}
	if tm := TemperamentFromDNA(dna); tm != TemperamentLoyal {
		t.Errorf("temperament = %d, want Loyal", tm)
	}
	if b := BondAfter(dna, 430, rules); b != 432 {
		t.Errorf("bond after = %d, want 432", b)
	}
	pet := PetInputs{DNA: dna, Rarity: 1, Level: 21, Trained: trained, Bond: 430}
	if err := ValidateLayout4Pet(pet, rules); err != nil {
		t.Errorf("the worked example is a valid pet: %v", err)
	}
}

func TestPotentialSpansNinetyToOneHundredTen(t *testing.T) {
	rules := DefaultLayout4Rules()
	for _, c := range []struct{ potential, level, wantATK uint64 }{
		// ATK gene 50, tier 1 (m = 1000), so ATK = 10 + 50 + 2 · level · g / 100.
		{0, 100, 10 + 50 + 180},  // g = 90
		{49, 100, 10 + 50 + 198}, // g = 99
		{50, 100, 10 + 50 + 200}, // g = 100, today's growth
		{99, 100, 10 + 50 + 220}, // g = 110
		{99, 1, 10 + 50 + 2},     // 2 · 1 · 110 / 100 = 2
	} {
		dna := dnaFromPairs([12]uint64{0, 0, 50, 0, 0, 0, 0, 0, 0, 0, c.potential, 0})
		if got := ResolveLayout4(dna, Trained{}, 0, uint16(c.level), rules).ATK; uint64(got) != c.wantATK {
			t.Errorf("potential %d level %d: ATK %d, want %d", c.potential, c.level, got, c.wantATK)
		}
	}
}

func TestBondBonusIsSmooth(t *testing.T) {
	rules := DefaultLayout4Rules()
	// ATK gene 90 at level 0, tier 1: 100 · m / 1000, so ATK reads m / 10.
	dna := dnaFromPairs([12]uint64{0, 0, 90, 0, 0, 0, 0, 0, 0, 0, 0, 0})
	for _, c := range []struct {
		bond    uint16
		wantATK uint16
	}{{0, 100}, {19, 100}, {20, 100}, {200, 101}, {999, 104}, {1000, 105}} {
		if got := ResolveLayout4(dna, Trained{}, c.bond, 0, rules).ATK; got != c.wantATK {
			t.Errorf("bond %d: ATK %d, want %d", c.bond, got, c.wantATK)
		}
	}
	// One per-mille per 20 Bond: 20 Bond moves a 1000-point stat by exactly 1.
	big := dnaFromPairs([12]uint64{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 50, 0})
	at := func(bond uint16) uint16 { return ResolveLayout4(big, Trained{}, bond, 495, rules).ATK }
	if at(19) != at(0) || at(20) != at(0)+1 || at(40) != at(0)+2 {
		t.Errorf("ATK at bond 0, 19, 20, 40 = %d, %d, %d, %d", at(0), at(19), at(20), at(40))
	}
}

func TestTierCutsAreInclusive(t *testing.T) {
	cuts := DefaultLayout4Rules().TierCuts
	for _, c := range []struct {
		total uint64
		want  uint8
	}{{0, 1}, {297, 1}, {298, 2}, {346, 2}, {347, 3}, {429, 4}, {430, 5}, {459, 6}, {491, 6}, {492, 7}, {594, 7}} {
		if got := TierFor(c.total, cuts); got != c.want {
			t.Errorf("TierFor(%d) = %d, want %d", c.total, got, c.want)
		}
	}
}

func TestLayout4SnapshotRules(t *testing.T) {
	rules := DefaultLayout4Rules()
	dna := dnaFromPairs([12]uint64{0, 95, 10, 10, 10, 10, 0, 0, 10, 0, 0, 0})
	ok := PetInputs{DNA: dna, Rarity: 1, Level: 21}
	cases := []struct {
		name string
		edit func(*PetInputs)
		want string // "" when valid
	}{
		{"untrained", func(*PetInputs) {}, ""},
		{"a gene at 99", func(p *PetInputs) { p.Trained.HP = 4 }, ""},
		{"a gene above 99", func(p *PetInputs) { p.Trained.HP = 5 }, "HP gene 100"},
		{"every point earned", func(p *PetInputs) { p.Trained = Trained{ATK: 30, DEF: 30} }, ""},
		{"one point too many", func(p *PetInputs) { p.Trained = Trained{ATK: 30, DEF: 31} }, "61 trained points"},
		{"level 1 has no points", func(p *PetInputs) { p.Level, p.Trained.SPD = 1, 1 }, "1 trained points"},
		{"bond at the cap", func(p *PetInputs) { p.Bond = 1000 }, ""},
		{"bond above the cap", func(p *PetInputs) { p.Bond = 1001 }, "bond 1001"},
		{"rarity 7", func(p *PetInputs) { p.Rarity = 7 }, ""},
		{"rarity 8", func(p *PetInputs) { p.Rarity = 8 }, "rarity"},
		{"rarity 0", func(p *PetInputs) { p.Rarity = 0 }, "rarity"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			p := ok
			c.edit(&p)
			err := ValidateLayout4Pet(p, rules)
			switch {
			case c.want == "" && err != nil:
				t.Fatalf("refused a valid pet: %v", err)
			case c.want != "" && err == nil:
				t.Fatal("accepted an invalid pet")
			case c.want != "" && !strings.Contains(err.Error(), c.want):
				t.Fatalf("error %q does not mention %q", err, c.want)
			}
		})
	}
}

func TestRangeAndTemperamentFromDNA(t *testing.T) {
	rules := DefaultLayout4Rules()
	for gene, want := range map[uint64]Range{0: RangeMelee, 59: RangeMelee, 60: RangeReach, 89: RangeReach, 90: RangeRanged, 99: RangeRanged} {
		dna := dnaFromPairs([12]uint64{9: gene})
		if got := RangeFromDNA(dna, rules); got != want {
			t.Errorf("range gene %d: %d, want %d", gene, got, want)
		}
	}
	for gene, want := range map[uint64]Temperament{0: TemperamentBrave, 1: TemperamentClever, 2: TemperamentWild, 3: TemperamentSteady, 4: TemperamentLoyal, 39: TemperamentLoyal, 95: TemperamentBrave} {
		dna := dnaFromPairs([12]uint64{11: gene})
		if got := TemperamentFromDNA(dna); got != want {
			t.Errorf("temperament gene %d: %d, want %d", gene, got, want)
		}
	}
}

func TestBondAccrualInProgression(t *testing.T) {
	rules := DefaultLayout4Rules()
	loyal := dnaFromPairs([12]uint64{11: 4})
	brave := dnaFromPairs([12]uint64{11: 5})
	a := PetInputs{PetID: 1, DNA: loyal, Rarity: 1, Level: 10, Bond: 999}
	b := PetInputs{PetID: 2, DNA: brave, Rarity: 1, Level: 10, Bond: 41}

	for _, attackerWon := range []bool{true, false} {
		got := ComputeProgressionWithRules(a, b, attackerWon, 100, rules)
		if got.Attacker.Bond != 1000 || got.Defender.Bond != 42 {
			t.Errorf("attackerWon=%v: bonds %d and %d, want 1000 (Loyal, capped) and 42", attackerWon, got.Attacker.Bond, got.Defender.Bond)
		}
		legacy := ComputeProgression(a, b, attackerWon, 100)
		if legacy.Attacker.Bond != 0 || legacy.Defender.Bond != 0 {
			t.Errorf("layouts 1 to 3 have no Bond, got %d and %d", legacy.Attacker.Bond, legacy.Defender.Bond)
		}
		// Bond changes nothing else about progression.
		legacy.Attacker.Bond, legacy.Defender.Bond = got.Attacker.Bond, got.Defender.Bond
		if legacy != got {
			t.Errorf("layout 4 progression differs beyond Bond: %+v vs %+v", got, legacy)
		}
	}
	team := ComputeTeamProgressionWithRules([]PetInputs{a}, []PetInputs{b}, true, 100, rules)
	if team[0].Bond != 1000 || team[1].Bond != 42 {
		t.Errorf("team bonds %d and %d, want 1000 and 42", team[0].Bond, team[1].Bond)
	}
}

// randomPet is a layout 4 pet with no training, no Bond and Potential 50 (g = 100), the
// pet the specification says reduces to layout 2's extract.
func randomNeutralPet(r *rand.Rand, spdGene uint64) [12]uint64 {
	var p [12]uint64
	for i := range p {
		p[i] = r.Uint64N(100)
	}
	p[8], p[10] = spdGene, 50
	return p
}

// With no trained points, no Bond, Potential 50 and rarity set to the birth-gene tier,
// layout 4's HP to MDEF equal Extract's.
func TestLayout4ReducesToExtract(t *testing.T) {
	rules := DefaultLayout4Rules()
	r := rand.New(rand.NewPCG(3, 4))
	for range 3000 {
		dna := dnaFromPairs(randomNeutralPet(r, r.Uint64N(100)))
		level := uint16(r.Uint64N(101))
		tier := CurrentTier(dna, Trained{}, rules)
		got := ResolveLayout4(dna, Trained{}, 0, level, rules)
		want := Extract(dna, tier, level)
		got.SPD = 0
		if got != want {
			t.Fatalf("dna %s level %d tier %d: layout 4 %+v, extract %+v", dna, level, tier, got, want)
		}
	}
}

// With equal SPD, a layout 4 duel is today's duel strike for strike: same stats, and the
// SPD tie falls through to today's initiative unchanged.
func TestLayout4DuelWithEqualSpeedIsTodaysDuel(t *testing.T) {
	rules := DefaultLayout4Rules()
	sc := DefaultSkillConfig()
	skills := []uint8{SkillTank, SkillShell, SkillSwift, SkillCunning, SkillFury, SkillSage, SkillRebirth, SkillBloodlust, NoSkill}
	r := rand.New(rand.NewPCG(5, 6))
	checked := 0
	for i := 0; checked < 400; i++ {
		spd := r.Uint64N(100)
		dnaA, dnaB := dnaFromPairs(randomNeutralPet(r, spd)), dnaFromPairs(randomNeutralPet(r, spd))
		level := uint16(1 + r.Uint64N(100))
		tierA, tierB := CurrentTier(dnaA, Trained{}, rules), CurrentTier(dnaB, Trained{}, rules)
		if tierA != tierB {
			continue // equal SPD needs the same multiplier on the same SPD gene and level
		}
		a := PetInputs{PetID: 1, DNA: dnaA, Rarity: tierA, Level: level, Skill: skills[r.IntN(len(skills))]}
		b := PetInputs{PetID: 2, DNA: dnaB, Rarity: tierB, Level: level, Skill: skills[r.IntN(len(skills))]}
		seed := sampleSeed(i)

		got := SimulateLayout4(a, b, seed, sc, rules)
		want := SimulateWithLogAndBonus(dnaA, tierA, level, a.Skill, dnaB, tierB, level, b.Skill, seed, sc, NoBonus, NoBonus)
		if got.Result != want.Result || got.StartHp1 != want.StartHp1 || got.StartHp2 != want.StartHp2 || len(got.Log) != len(want.Log) {
			t.Fatalf("case %d: layout 4 %+v, today %+v", i, got.Result, want.Result)
		}
		for j := range got.Log {
			if got.Log[j] != want.Log[j] {
				t.Fatalf("case %d strike %d: layout 4 %+v, today %+v", i, j, got.Log[j], want.Log[j])
			}
		}
		checked++
	}
}

// Under layout 4 the faster pet strikes first, even a Shell, which today always strikes
// second.
func TestLayout4FasterShellStrikesFirst(t *testing.T) {
	rules := DefaultLayout4Rules()
	pairs := [12]uint64{0, 50, 50, 50, 50, 50, 0, 0, 0, 0, 50, 0}
	slow := dnaFromPairs(pairs)
	pairs[8] = 99
	fast := dnaFromPairs(pairs)
	shell := PetInputs{PetID: 1, DNA: fast, Rarity: 1, Level: 30, Skill: SkillShell}
	other := PetInputs{PetID: 2, DNA: slow, Rarity: 1, Level: 30, Skill: NoSkill}

	got := SimulateLayout4(shell, other, sampleSeed(7), DefaultSkillConfig(), rules)
	if len(got.Log) == 0 || got.Log[0].Attacker != 1 {
		t.Fatalf("the faster Shell should strike first, log starts %+v", got.Log)
	}
	today := SimulateWithLogAndBonus(fast, 1, 30, SkillShell, slow, 1, 30, NoSkill, sampleSeed(7), DefaultSkillConfig(), NoBonus, NoBonus)
	if today.Log[0].Attacker != 2 {
		t.Fatalf("today a Shell strikes second, log starts %+v", today.Log[0])
	}
}

// A layout 4 team battle of one fighter a side, with no temperament, is the layout 4 duel
// strike for strike: the speed order is SPD and then today's keys, as in the duel.
func TestLayout4OneOnOneTeamIsTheLayout4Duel(t *testing.T) {
	rules := DefaultLayout4Rules()
	sc := DefaultSkillConfig()
	tc := DefaultTeamConfig()
	tc.TurnOrder, tc.Stats = TurnOrderSpeed, rules
	skills := []uint8{SkillTank, SkillShell, SkillSwift, SkillCunning, SkillFury, SkillSage, SkillRebirth, SkillBloodlust, NoSkill}
	r := rand.New(rand.NewPCG(7, 8))
	for i := range 400 {
		var pairsA, pairsB [12]uint64
		for k := range pairsA {
			pairsA[k], pairsB[k] = r.Uint64N(100), r.Uint64N(100)
		}
		a := PetInputs{PetID: 1, DNA: dnaFromPairs(pairsA), Rarity: 1 + uint8(r.IntN(7)), Level: uint16(1 + r.IntN(100)), Skill: skills[r.IntN(len(skills))]}
		b := PetInputs{PetID: 2, DNA: dnaFromPairs(pairsB), Rarity: 1 + uint8(r.IntN(7)), Level: uint16(1 + r.IntN(100)), Skill: skills[r.IntN(len(skills))]}
		a.Bond, b.Bond = uint16(r.IntN(1001)), uint16(r.IntN(1001))
		seed := sampleSeed(1000 + i)

		face := func(p PetInputs) []TeamFighter {
			spd := ResolveLayout4(p.DNA, p.Trained, p.Bond, p.Level, rules).SPD
			return []TeamFighter{{DNA: p.DNA, Rarity: p.Rarity, Level: p.Level, Skill: p.Skill, Col: 2, Row: 1, Speed: spd, Bond: p.Bond}}
		}
		got, err := SimulateTeam(face(a), face(b), seed, sc, tc)
		if err != nil {
			t.Fatal(err)
		}
		want := SimulateLayout4(a, b, seed, sc, rules)
		if got.AttackerWins != want.Result.FirstWins || got.Rounds != want.Result.Rounds || len(got.Log) != len(want.Log) {
			t.Fatalf("case %d: team wins=%v rounds=%d strikes=%d, duel %+v strikes=%d", i, got.AttackerWins, got.Rounds, len(got.Log), want.Result, len(want.Log))
		}
		for j, s := range got.Log {
			w := want.Log[j]
			if s.Side+1 != w.Attacker || s.Damage != w.Damage || s.Crit != w.Crit || s.IsMagic != w.IsMagic || s.Heal != w.Heal {
				t.Fatalf("case %d strike %d: team %+v, duel %+v", i, j, s, w)
			}
		}
	}
}

func TestVerifyTeamPairsTheTurnOrderWithTheLayout(t *testing.T) {
	pet := func(id uint64) TeamPet {
		return TeamPet{Pet: PetInputs{PetID: id, DNA: dnaFromPairs([12]uint64{1, 40, 40, 40, 40, 40, 0, 0, 40, 75, 50, 3}), Rarity: 1, Level: 20}, Col: 2, Row: uint8(id % 3)}
	}
	squad := func(base uint64) []TeamPet { return []TeamPet{pet(base), pet(base + 1), pet(base + 2)} }
	req := TeamVerifyRequest{Attackers: squad(1), Roster: squad(4), Seed: sampleSeed(3), SkillConfig: DefaultSkillConfig(), MaxLevel: 100}

	req.TeamConfig = DefaultTeamConfig()
	req.TeamConfig.Stats = DefaultLayout4Rules()
	if _, err := VerifyTeam(req); err == nil || !strings.Contains(err.Error(), "speed turn order") {
		t.Errorf("layout 4 with the int order: %v", err)
	}
	req.TeamConfig = DefaultTeamConfig()
	req.TeamConfig.TurnOrder = TurnOrderSpeed
	if _, err := VerifyTeam(req); err == nil || !strings.Contains(err.Error(), "layout 4") {
		t.Errorf("layout 3 with the speed order: %v", err)
	}
	req.TeamConfig.Stats = DefaultLayout4Rules()
	got, err := VerifyTeam(req)
	if err != nil {
		t.Fatal(err)
	}
	for i, p := range got.Progression {
		if p.Bond != 1 {
			t.Errorf("fighter %d leaves with Bond %d, want 1", i, p.Bond)
		}
	}

	f := layout4Fighter(pet(1), DefaultLayout4Rules())
	wantSPD := ResolveLayout4(f.DNA, Trained{}, 0, 20, DefaultLayout4Rules()).SPD
	if f.Range != RangeReach || f.Temperament != TemperamentSteady || f.Speed != wantSPD || f.Speed == 0 {
		t.Errorf("layout 4 fighter = %+v, want Reach, Steady and speed %d", f, wantSPD)
	}

	bad := squad(1)
	bad[2].Pet.Trained.SPD = 58 // 40 + 58 = 98 is a valid gene, but 58 points need level 21
	req.Attackers = bad
	if _, err := VerifyTeam(req); err == nil || !strings.Contains(err.Error(), "trained points") {
		t.Errorf("a pet with more points than its levels earned: %v", err)
	}
}

func TestVerifyRefusesAnInvalidLayout4Pet(t *testing.T) {
	rules := DefaultLayout4Rules()
	dna := dnaFromPairs([12]uint64{2, 99, 10, 10, 10, 10, 0, 0, 10, 0, 50, 0})
	ok := PetInputs{PetID: 1, DNA: dna, Rarity: 1, Level: 10}
	bad := ok
	bad.PetID, bad.Trained.HP = 2, 1 // HP gene 100

	if _, err := Verify(VerifyRequest{Attacker: ok, Defender: ok, Seed: sampleSeed(1), SkillConfig: DefaultSkillConfig(), MaxLevel: 100, Rules: rules}); err != nil {
		t.Fatalf("valid pets refused: %v", err)
	}
	if _, err := Verify(VerifyRequest{Attacker: ok, Defender: bad, Seed: sampleSeed(1), SkillConfig: DefaultSkillConfig(), MaxLevel: 100, Rules: rules}); err == nil || !strings.Contains(err.Error(), "defender") {
		t.Fatalf("an HP gene of 100 verified: %v", err)
	}
	// Today's rules never read trained points, so the same pet verifies under them.
	if _, err := Verify(VerifyRequest{Attacker: ok, Defender: bad, Seed: sampleSeed(1), SkillConfig: DefaultSkillConfig(), MaxLevel: 100}); err != nil {
		t.Fatalf("today's rules refused a pet for its trained points: %v", err)
	}
	broken := rules
	broken.BondMax = 0
	if _, err := Verify(VerifyRequest{Attacker: ok, Defender: ok, Seed: sampleSeed(1), SkillConfig: DefaultSkillConfig(), MaxLevel: 100, Rules: broken}); err == nil {
		t.Fatal("a layout 4 block with bondMax 0 verified")
	}
}
