package grpcsrv

import (
	"context"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/radcrew/do-not-stop/services/indexer-go/internal/cache"
	"github.com/radcrew/do-not-stop/services/indexer-go/internal/combat"
	"github.com/radcrew/do-not-stop/services/indexer-go/internal/indexer"
	"github.com/radcrew/do-not-stop/services/indexer-go/pb"
)

// Ruleset layout 4 over the wire (docs/battle-protocol.md §F, "Attributes 2.0"): the layer
// the combat package's own tests cannot cover, since a field mis-mapped between protobuf
// and Go would pass there and fail here.

func layout4Rules() *pb.VerifyStatRules {
	r := combat.DefaultLayout4Rules()
	cuts := make([]uint32, len(r.TierCuts))
	for i, c := range r.TierCuts {
		cuts[i] = uint32(c)
	}
	return &pb.VerifyStatRules{
		Layout: 4, TierCuts: cuts, GenePointsPerLevel: 3, GeneMax: 99, BondMax: 1000, BondStep: 1, BondLoyalStep: 2,
		BondMaxPermille: 50, PotentialMin: 90, PotentialSpan: 20, ReachMin: 60, RangedMin: 90,
	}
}

// The specification's worked-example pet, and a second 24-digit pet.
func layout4Request() *pb.VerifyBattleRequest {
	return &pb.VerifyBattleRequest{
		Attacker: &pb.VerifyPetInputs{
			PetId: "1", Dna: "398173550000187130456207", Rarity: 1, Level: 21, Skill: 2, Xp: 40,
			TrainedHp: 3, TrainedAtk: 12, TrainedInt: 6, TrainedSpd: 9, Bond: 430,
		},
		Defender: &pb.VerifyPetInputs{
			PetId: "2", Dna: "125060554012304458667103", Rarity: 2, Level: 20, Skill: 1, Xp: 10,
			TrainedDef: 20, Bond: 999, BonusDef: 4,
		},
		Seed:      make([]byte, 32),
		MaxLevel:  100,
		StatRules: layout4Rules(),
	}
}

func TestVerifyBattleLayout4MatchesTheEngine(t *testing.T) {
	client := verifyClient(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	resp, err := client.VerifyBattle(ctx, layout4Request())
	if err != nil {
		t.Fatalf("VerifyBattle: %v", err)
	}

	attacker, _ := combat.ParseDNA("398173550000187130456207")
	defender, _ := combat.ParseDNA("125060554012304458667103")
	want, err := combat.Verify(combat.VerifyRequest{
		Attacker: combat.PetInputs{PetID: 1, DNA: attacker, Rarity: 1, Level: 21, Skill: 2, XP: 40,
			Trained: combat.Trained{HP: 3, ATK: 12, INT: 6, SPD: 9}, Bond: 430},
		Defender: combat.PetInputs{PetID: 2, DNA: defender, Rarity: 2, Level: 20, Skill: 1, XP: 10,
			Trained: combat.Trained{DEF: 20}, Bond: 999, Bonus: combat.AttrBonus{DEF: 4}},
		SkillConfig: combat.DefaultSkillConfig(),
		MaxLevel:    100,
		Rules:       combat.DefaultLayout4Rules(),
	})
	if err != nil {
		t.Fatal(err)
	}
	if resp.GetFirstWins() != want.Result.FirstWins || resp.GetRounds() != uint32(want.Result.Rounds) ||
		resp.GetStartHp1() != want.StartHp1 || resp.GetStartHp2() != want.StartHp2 || len(resp.GetLog()) != len(want.Log) {
		t.Fatalf("wire %+v, engine %+v", resp, want.Result)
	}
	// The worked example's HP is 528 before skills; Swift (2) leaves HP alone.
	if resp.GetStartHp1() != 528 {
		t.Errorf("attacker start HP = %d, want 528", resp.GetStartHp1())
	}
	for i, e := range resp.GetLog() {
		if e.GetDamage() != want.Log[i].Damage || e.GetAttacker() != uint32(want.Log[i].Attacker) {
			t.Fatalf("strike %d: wire %+v, engine %+v", i, e, want.Log[i])
		}
	}
	// Loyal (39 % 5 = 4) gains 2; the defender (03 % 5 = 3, Steady) gains 1 and caps at 1000.
	if resp.GetAttacker().GetBond() != 432 || resp.GetDefender().GetBond() != 1000 {
		t.Errorf("bonds %d and %d, want 432 and 1000", resp.GetAttacker().GetBond(), resp.GetDefender().GetBond())
	}
}

// A 24-digit DNA verifies under today's rules too, where it reads pairs 0 to 5 exactly as
// a 16-digit one does, and the reply carries no Bond.
func TestVerifyBattleAcceptsTwentyFourDigitDNAUnderTodaysRules(t *testing.T) {
	client := verifyClient(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	req := layout4Request()
	req.StatRules = nil
	resp, err := client.VerifyBattle(ctx, req)
	if err != nil {
		t.Fatalf("VerifyBattle: %v", err)
	}
	if resp.GetAttacker().GetBond() != 0 || resp.GetDefender().GetBond() != 0 {
		t.Errorf("today's rules carry no Bond, got %d and %d", resp.GetAttacker().GetBond(), resp.GetDefender().GetBond())
	}
	dna, _ := combat.ParseDNA("398173550000187130456207")
	if hp := uint32(combat.Extract(dna, 1, 21).HP); resp.GetStartHp1() != hp {
		t.Errorf("start HP %d, want Extract's %d", resp.GetStartHp1(), hp)
	}
}

func TestVerifyBattleRejectsMalformedLayout4Input(t *testing.T) {
	client := verifyClient(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	cases := []struct {
		name   string
		modify func(*pb.VerifyBattleRequest)
	}{
		{"25-digit dna", func(r *pb.VerifyBattleRequest) { r.Attacker.Dna = "1398173550000187130456207" }},
		{"signed dna", func(r *pb.VerifyBattleRequest) { r.Attacker.Dna = "-1" }},
		{"unknown layout", func(r *pb.VerifyBattleRequest) { r.StatRules.Layout = 5 }},
		{"five tier cuts", func(r *pb.VerifyBattleRequest) { r.StatRules.TierCuts = r.StatRules.TierCuts[:5] }},
		{"bond max zero", func(r *pb.VerifyBattleRequest) { r.StatRules.BondMax = 0 }},
		{"gene max past 8 bits", func(r *pb.VerifyBattleRequest) { r.StatRules.GeneMax = 256 }},
		{"trained past 8 bits", func(r *pb.VerifyBattleRequest) { r.Attacker.TrainedHp = 256 }},
		{"bond past 16 bits", func(r *pb.VerifyBattleRequest) { r.Attacker.Bond = 65536 }},
		{"a gene above 99", func(r *pb.VerifyBattleRequest) { r.Attacker.TrainedHp = 38 }},
		{"more points than earned", func(r *pb.VerifyBattleRequest) { r.Defender.TrainedAtk = 38 }},
		{"bond above the cap", func(r *pb.VerifyBattleRequest) { r.Attacker.Bond = 1001 }},
		{"rarity 8", func(r *pb.VerifyBattleRequest) { r.Defender.Rarity = 8 }},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			req := layout4Request()
			c.modify(req)
			_, err := client.VerifyBattle(ctx, req)
			if status.Code(err) != codes.InvalidArgument {
				t.Errorf("code = %v, want InvalidArgument", status.Code(err))
			}
		})
	}
}

func layout4TeamRequest() *pb.VerifyTeamBattleRequest {
	pet := func(id, dna string, level uint32, skill uint32) *pb.VerifyPetInputs {
		return &pb.VerifyPetInputs{PetId: id, Dna: dna, Rarity: 2, Level: level, Skill: skill}
	}
	return &pb.VerifyTeamBattleRequest{
		Attackers: []*pb.VerifyTeamPet{
			{Pet: pet("11", "394573550000187130456207", 12, 4), Col: 2, Row: 1, Tactic: "focus"},
			{Pet: pet("12", "125095554012304458667103", 13, 3), Col: 1, Row: 1, Tactic: "breaker"},
			{Pet: pet("13", "403012870000405060708012", 11, 2), Col: 1, Row: 2, Tactic: "hunter"},
		},
		Roster: []*pb.VerifyTeamPet{
			{Pet: pet("21", "126589990000604050302011", 14, 5), Col: 1, Row: 1, Tactic: "breaker"},
			{Pet: pet("22", "305010440000556677881109", 12, 1), Col: 2, Row: 1, Tactic: "hunter"},
			{Pet: pet("23", "214577120000102030405006", 10, 0), Col: 2, Row: 0, Tactic: "bodyguard"},
		},
		Seed:      make([]byte, 32),
		MaxLevel:  100,
		StatRules: layout4Rules(),
	}
}

func TestVerifyTeamBattleLayout4(t *testing.T) {
	client := verifyClient(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// No team config: the launch values, in the speed order layout 4 requires.
	resp, err := client.VerifyTeamBattle(ctx, layout4TeamRequest())
	if err != nil {
		t.Fatalf("VerifyTeamBattle: %v", err)
	}
	if len(resp.GetProgression()) != 6 {
		t.Fatalf("progression for %d fighters, want 6", len(resp.GetProgression()))
	}
	for i, p := range resp.GetProgression() {
		if p.GetBond() != 1 && p.GetBond() != 2 {
			t.Errorf("fighter %d leaves with Bond %d, want 1 or 2", i, p.GetBond())
		}
	}

	speed := &pb.VerifyTeamConfig{TurnOrder: "speed", ComboStepPct: 10, ExposePct: 120, AuraPct: 110, TailwindBps: 200, LongShotPct: 85, TemperamentPct: 105}
	req := layout4TeamRequest()
	req.TeamConfig = speed
	sent, err := client.VerifyTeamBattle(ctx, req)
	if err != nil {
		t.Fatalf("VerifyTeamBattle with the speed order sent: %v", err)
	}
	if sent.GetRounds() != resp.GetRounds() || sent.GetAttackerWins() != resp.GetAttackerWins() || len(sent.GetLog()) != len(resp.GetLog()) {
		t.Errorf("the explicit speed config differs from the defaulted one")
	}

	req = layout4TeamRequest()
	req.TeamConfig = &pb.VerifyTeamConfig{TurnOrder: "int", ComboStepPct: 10, ExposePct: 120, AuraPct: 110, TailwindBps: 200, LongShotPct: 85, TemperamentPct: 105}
	if _, err := client.VerifyTeamBattle(ctx, req); status.Code(err) != codes.InvalidArgument {
		t.Errorf("layout 4 with the int order: code = %v, want InvalidArgument", status.Code(err))
	}

	req = layout4TeamRequest()
	req.Roster[0].Pet.TrainedSpd = 40 // 40 points need level 15; this pet is level 14
	if _, err := client.VerifyTeamBattle(ctx, req); status.Code(err) != codes.InvalidArgument {
		t.Errorf("a pet with more points than its levels earned: code = %v, want InvalidArgument", status.Code(err))
	}
}

// The win estimate parses roster DNA with the same 24-digit reader, so a PetCore 3.0 pet
// no longer fails it.
func TestEstimateWinReadsTwentyFourDigitDNA(t *testing.T) {
	roster := cache.NewRoster()
	roster.WarmUp([]indexer.RosterUpdate{
		{Chain: "evm", PetID: "1", Owner: "0xa", Name: "new", Level: 80, Rarity: 6, DNA: "398173550000187130456207", Version: 1},
		{Chain: "evm", PetID: "2", Owner: "0xb", Name: "old", Level: 1, Rarity: 1, DNA: "9876543210987654", Version: 1},
	})
	client := startServer(t, roster)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	res, err := client.EstimateWin(ctx, &pb.WinRequest{Chain: "evm", PetId1: "1", PetId2: "2", Samples: 64})
	if err != nil {
		t.Fatalf("EstimateWin: %v", err)
	}
	if p := res.GetWinProbability(); p < 0.9 {
		t.Errorf("win probability = %v, want ~1.0 for a level 80 pet against a level 1 pet", p)
	}
}
