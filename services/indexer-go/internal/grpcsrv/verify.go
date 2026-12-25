package grpcsrv

import (
	"context"
	"fmt"
	"strconv"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/radcrew/do-not-stop/services/indexer-go/internal/combat"
	"github.com/radcrew/do-not-stop/services/indexer-go/pb"
)

// VerifyBattle independently recomputes a backend-authoritative battle result
// (docs/battle-protocol.md §F). Unlike GetPetState/
// EstimateWin, it reads nothing from the roster cache and
// needs no warm-up: every input arrives in the request, which is what makes
// this a genuine second implementation of the computation rather than a
// second call into the first.
func (s *Server) VerifyBattle(_ context.Context, req *pb.VerifyBattleRequest) (*pb.VerifyBattleResponse, error) {
	attacker, err := petInputsFromProto(req.GetAttacker())
	if err != nil {
		return nil, status.Errorf(codes.InvalidArgument, "attacker: %v", err)
	}
	defender, err := petInputsFromProto(req.GetDefender())
	if err != nil {
		return nil, status.Errorf(codes.InvalidArgument, "defender: %v", err)
	}

	seed := req.GetSeed()
	if len(seed) != 32 {
		return nil, status.Errorf(codes.InvalidArgument, "seed must be 32 bytes, got %d", len(seed))
	}
	var seedBytes [32]byte
	copy(seedBytes[:], seed)

	sc := skillConfigFromProto(req.GetSkillConfig())
	maxLevel := req.GetMaxLevel()
	if maxLevel == 0 || maxLevel > 0xFFFF {
		return nil, status.Errorf(codes.InvalidArgument, "max_level must be 1-65535, got %d", maxLevel)
	}
	rules, err := statRulesFromProto(req.GetStatRules())
	if err != nil {
		return nil, status.Errorf(codes.InvalidArgument, "stat_rules: %v", err)
	}

	result, err := combat.Verify(combat.VerifyRequest{
		Attacker:    attacker,
		Defender:    defender,
		Seed:        seedBytes,
		SkillConfig: sc,
		MaxLevel:    uint16(maxLevel),
		Rules:       rules,
	})
	if err != nil {
		// A layout 4 pet the rules forbid: no honest snapshot holds one.
		return nil, status.Errorf(codes.InvalidArgument, "%v", err)
	}

	return verifyResultToProto(result), nil
}

// statRulesFromProto reads the ruleset's layout 4 block. Absent, or a layout below 4, is
// today's rules, so a caller that predates Attributes 2.0 is unaffected. A layout 4 block
// is taken as sent, after the same range checks as every other field: a value past its
// width is refused rather than wrapped into a rule nobody published.
func statRulesFromProto(p *pb.VerifyStatRules) (combat.StatRules, error) {
	if p == nil || p.GetLayout() < 4 {
		return combat.StatRules{}, nil
	}
	if p.GetLayout() != 4 {
		return combat.StatRules{}, fmt.Errorf("unknown ruleset layout %d", p.GetLayout())
	}
	if n := len(p.GetTierCuts()); n != 6 {
		return combat.StatRules{}, fmt.Errorf("tier_cuts must hold 6 values, got %d", n)
	}
	rules := combat.StatRules{Layout: 4}
	for i, cut := range p.GetTierCuts() {
		if cut > 0xFFFF {
			return combat.StatRules{}, fmt.Errorf("tier_cuts[%d] out of range: %d", i, cut)
		}
		rules.TierCuts[i] = uint16(cut)
	}
	bytes := []struct {
		name  string
		value uint32
		dst   *uint8
	}{
		{"gene_points_per_level", p.GetGenePointsPerLevel(), &rules.GenePointsPerLevel},
		{"gene_max", p.GetGeneMax(), &rules.GeneMax},
		{"bond_step", p.GetBondStep(), &rules.BondStep},
		{"bond_loyal_step", p.GetBondLoyalStep(), &rules.BondLoyalStep},
		{"potential_min", p.GetPotentialMin(), &rules.PotentialMin},
		{"potential_span", p.GetPotentialSpan(), &rules.PotentialSpan},
		{"reach_min", p.GetReachMin(), &rules.ReachMin},
		{"ranged_min", p.GetRangedMin(), &rules.RangedMin},
	}
	for _, f := range bytes {
		if f.value > 0xFF {
			return combat.StatRules{}, fmt.Errorf("%s out of range: %d", f.name, f.value)
		}
		*f.dst = uint8(f.value)
	}
	if p.GetBondMax() > 0xFFFF || p.GetBondMaxPermille() > 0xFFFF {
		return combat.StatRules{}, fmt.Errorf("bond_max and bond_max_permille must fit 16 bits, got %d and %d", p.GetBondMax(), p.GetBondMaxPermille())
	}
	rules.BondMax = uint16(p.GetBondMax())
	rules.BondMaxPermille = uint16(p.GetBondMaxPermille())
	if err := rules.Validate(); err != nil {
		return combat.StatRules{}, err
	}
	return rules, nil
}

func petInputsFromProto(p *pb.VerifyPetInputs) (combat.PetInputs, error) {
	if p == nil {
		return combat.PetInputs{}, fmt.Errorf("missing pet inputs")
	}
	petID, err := strconv.ParseUint(p.GetPetId(), 10, 64)
	if err != nil {
		return combat.PetInputs{}, fmt.Errorf("invalid pet_id %q: %w", p.GetPetId(), err)
	}
	// Up to 24 digits: PetCore 3.0 DNA does not fit a uint64.
	dna, err := combat.ParseDNA(p.GetDna())
	if err != nil {
		return combat.PetInputs{}, err
	}
	// proto3's zero value for an unset string field is "", not "0" — and "" is
	// exactly what a fresh pet with no prior opponent sends. Treat it as 0
	// rather than a parse error, matching every other port's "no history" value.
	lastOpponentIDStr := p.GetLastOpponentId()
	if lastOpponentIDStr == "" {
		lastOpponentIDStr = "0"
	}
	lastOpponentID, err := strconv.ParseUint(lastOpponentIDStr, 10, 64)
	if err != nil {
		return combat.PetInputs{}, fmt.Errorf("invalid last_opponent_id %q: %w", p.GetLastOpponentId(), err)
	}
	if p.GetRarity() == 0 || p.GetRarity() > 255 {
		return combat.PetInputs{}, fmt.Errorf("rarity out of range: %d", p.GetRarity())
	}
	if p.GetLevel() > 0xFFFF {
		return combat.PetInputs{}, fmt.Errorf("level out of range: %d", p.GetLevel())
	}
	if p.GetSkill() > 255 {
		return combat.PetInputs{}, fmt.Errorf("skill out of range: %d", p.GetSkill())
	}
	// Equipment bonuses (roadmap §4). Range-checked rather than truncated: a value past
	// 16 bits means the caller resolved something this port cannot represent, and silently
	// wrapping it would make the two engines disagree on a battle instead of refusing it.
	bonus, err := bonusFromProto(p)
	if err != nil {
		return combat.PetInputs{}, err
	}
	trained, bond, err := growthFromProto(p)
	if err != nil {
		return combat.PetInputs{}, err
	}
	return combat.PetInputs{
		Trained:        trained,
		Bond:           bond,
		PetID:          petID,
		DNA:            dna,
		Rarity:         uint8(p.GetRarity()),
		Level:          uint16(p.GetLevel()),
		Skill:          uint8(p.GetSkill()),
		XP:             p.GetXp(),
		LastOpponentID: lastOpponentID,
		Streak:         p.GetStreak(),
		Bonus:          bonus,
	}, nil
}

// bonusFromProto narrows the wire's uint32 bonus fields to the uint16 the engine uses.
//
// An unset field is 0, which is exactly "ungeared", so a client that predates equipment
// verifies as it always did.
func bonusFromProto(p *pb.VerifyPetInputs) (combat.AttrBonus, error) {
	fields := []struct {
		name  string
		value uint32
	}{
		{"bonus_hp", p.GetBonusHp()},
		{"bonus_atk", p.GetBonusAtk()},
		{"bonus_def", p.GetBonusDef()},
		{"bonus_int", p.GetBonusInt()},
		{"bonus_mdef", p.GetBonusMdef()},
	}
	for _, f := range fields {
		if f.value > 0xFFFF {
			return combat.AttrBonus{}, fmt.Errorf("%s out of range: %d", f.name, f.value)
		}
	}
	return combat.AttrBonus{
		HP:   uint16(p.GetBonusHp()),
		ATK:  uint16(p.GetBonusAtk()),
		DEF:  uint16(p.GetBonusDef()),
		INT:  uint16(p.GetBonusInt()),
		MDEF: uint16(p.GetBonusMdef()),
	}, nil
}

// growthFromProto narrows the trained points to 8 bits and Bond to 16, refusing anything
// wider. Unset fields are 0, a pet that has trained nothing and bonded with nobody, which
// is what every pet before ruleset layout 4 is.
func growthFromProto(p *pb.VerifyPetInputs) (combat.Trained, uint16, error) {
	fields := []struct {
		name  string
		value uint32
	}{
		{"trained_hp", p.GetTrainedHp()},
		{"trained_atk", p.GetTrainedAtk()},
		{"trained_def", p.GetTrainedDef()},
		{"trained_int", p.GetTrainedInt()},
		{"trained_mdef", p.GetTrainedMdef()},
		{"trained_spd", p.GetTrainedSpd()},
	}
	for _, f := range fields {
		if f.value > 0xFF {
			return combat.Trained{}, 0, fmt.Errorf("%s out of range: %d", f.name, f.value)
		}
	}
	if p.GetBond() > 0xFFFF {
		return combat.Trained{}, 0, fmt.Errorf("bond out of range: %d", p.GetBond())
	}
	return combat.Trained{
		HP:   uint8(p.GetTrainedHp()),
		ATK:  uint8(p.GetTrainedAtk()),
		DEF:  uint8(p.GetTrainedDef()),
		INT:  uint8(p.GetTrainedInt()),
		MDEF: uint8(p.GetTrainedMdef()),
		SPD:  uint8(p.GetTrainedSpd()),
	}, uint16(p.GetBond()), nil
}

func skillConfigFromProto(p *pb.VerifySkillConfig) combat.SkillConfig {
	if p == nil {
		return combat.DefaultSkillConfig()
	}
	return combat.SkillConfig{
		TankHPMult:      uint16(p.GetTankHpMult()),
		ShellDefMult:    uint16(p.GetShellDefMult()),
		SwiftCritBonus:  uint16(p.GetSwiftCritBonus()),
		CunningCritCap:  uint16(p.GetCunningCritCap()),
		FuryDmgMult:     uint16(p.GetFuryDmgMult()),
		FuryHPThreshold: uint16(p.GetFuryHpThreshold()),
		SageMdefMult:    uint16(p.GetSageMdefMult()),
		BloodlustBps:    uint16(p.GetBloodlustBps()),
	}
}

func verifyResultToProto(r combat.VerifyResult) *pb.VerifyBattleResponse {
	log := make([]*pb.VerifyStrikeLogEntry, 0, len(r.Log))
	for _, entry := range r.Log {
		log = append(log, &pb.VerifyStrikeLogEntry{
			Round:            entry.Round,
			Attacker:         uint32(entry.Attacker),
			IsMagic:          entry.IsMagic,
			Crit:             entry.Crit,
			Damage:           entry.Damage,
			Heal:             entry.Heal,
			ElementMult:      uint32(entry.ElementMult),
			FuryTriggered:    entry.FuryTriggered,
			RebirthTriggered: entry.RebirthTriggered,
			Hp1After:         entry.Hp1After,
			Hp2After:         entry.Hp2After,
		})
	}
	return &pb.VerifyBattleResponse{
		FirstWins:         r.Result.FirstWins,
		Rounds:            uint32(r.Result.Rounds),
		WinnerHpRemaining: uint32(r.Result.WinnerHpRemaining),
		StartHp1:          r.StartHp1,
		StartHp2:          r.StartHp2,
		Log:               log,
		Attacker:          petProgressionToProto(r.Attacker),
		Defender:          petProgressionToProto(r.Defender),
	}
}

func petProgressionToProto(p combat.PetProgression) *pb.VerifyPetProgression {
	return &pb.VerifyPetProgression{
		PetId:          strconv.FormatUint(p.PetID, 10),
		Won:            p.Won,
		DecayShift:     p.DecayShift,
		XpAwarded:      p.XPAwarded,
		LastOpponentId: strconv.FormatUint(p.LastOpponentID, 10),
		Streak:         p.Streak,
		Level:          uint32(p.Level),
		Xp:             p.XP,
		LeveledUp:      p.LeveledUp,
		Bond:           uint32(p.Bond),
	}
}
