package grpcsrv

import (
	"context"
	"fmt"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/radcrew/do-not-stop/services/indexer-go/internal/combat"
	"github.com/radcrew/do-not-stop/services/indexer-go/pb"
)

// VerifyEffectsBattle independently recomputes a ruleset layout 5 battle, duel or team
// (docs/battle-protocol.md §F, "Item effects: ruleset layout 5"): the fight with each pet's
// item effects, and every fighter's progression. Like VerifyBattle it reads no cache and
// needs no warm-up; every input is in the request.
func (s *Server) VerifyEffectsBattle(_ context.Context, req *pb.VerifyEffectsBattleRequest) (*pb.VerifyEffectsBattleResponse, error) {
	size := combat.SquadSize
	if req.GetDuel() {
		size = 1
	}
	if n := len(req.GetAttackers()); n != size {
		return nil, status.Errorf(codes.InvalidArgument, "attackers: want %d pets, got %d", size, n)
	}
	if n := len(req.GetRoster()); n != size {
		return nil, status.Errorf(codes.InvalidArgument, "roster: want %d pets, got %d", size, n)
	}

	verifyReq := combat.EffectsVerifyRequest{Duel: req.GetDuel(), SkillConfig: skillConfigFromProto(req.GetSkillConfig())}
	for i, p := range req.GetAttackers() {
		pet, err := effectsPetFromProto(p)
		if err != nil {
			return nil, status.Errorf(codes.InvalidArgument, "attackers[%d]: %v", i, err)
		}
		verifyReq.Attackers = append(verifyReq.Attackers, pet)
	}
	for i, p := range req.GetRoster() {
		pet, err := effectsPetFromProto(p)
		if err != nil {
			return nil, status.Errorf(codes.InvalidArgument, "roster[%d]: %v", i, err)
		}
		verifyReq.Roster = append(verifyReq.Roster, pet)
	}

	seed := req.GetSeed()
	if len(seed) != 32 {
		return nil, status.Errorf(codes.InvalidArgument, "seed must be 32 bytes, got %d", len(seed))
	}
	copy(verifyReq.Seed[:], seed)

	rules, err := statRulesFromProto(req.GetStatRules())
	if err != nil {
		return nil, status.Errorf(codes.InvalidArgument, "stat_rules: %v", err)
	}
	if !rules.Layout4() {
		return nil, status.Errorf(codes.InvalidArgument, "stat_rules: layout 5 builds on the layout 4 stat rules")
	}
	tc, err := teamConfigFromProto(req.GetTeamConfig(), true)
	if err != nil {
		return nil, status.Errorf(codes.InvalidArgument, "team_config: %v", err)
	}
	tc.Stats = rules
	verifyReq.TeamConfig = tc

	ec, err := effectConfigFromProto(req.GetEffectConfig())
	if err != nil {
		return nil, status.Errorf(codes.InvalidArgument, "effect_config: %v", err)
	}
	verifyReq.EffectConfig = ec

	maxLevel := req.GetMaxLevel()
	if maxLevel == 0 || maxLevel > 0xFFFF {
		return nil, status.Errorf(codes.InvalidArgument, "max_level must be 1-65535, got %d", maxLevel)
	}
	verifyReq.MaxLevel = uint16(maxLevel)

	result, err := combat.VerifyEffects(verifyReq)
	if err != nil {
		// Two items of one effect kind, shared tiles and the like: inputs no honest battle produces.
		return nil, status.Errorf(codes.InvalidArgument, "%v", err)
	}
	return effectsResultToProto(result), nil
}

func effectsPetFromProto(p *pb.VerifyEffectsPet) (combat.EffectsPet, error) {
	if p == nil {
		return combat.EffectsPet{}, fmt.Errorf("missing pet")
	}
	placed, err := teamPetFromProto(p.GetPlaced())
	if err != nil {
		return combat.EffectsPet{}, err
	}
	effects := make([]combat.ItemEffect, 0, len(p.GetEffects()))
	for i, e := range p.GetEffects() {
		// Range-checked before narrowing, so an out-of-range number is refused rather than
		// wrapped onto one the ruleset never declared.
		if e.GetKind() > 0xFF || e.GetBonusKind() > 0xFF {
			return combat.EffectsPet{}, fmt.Errorf("effects[%d]: kind and bonus_kind must be 0-255", i)
		}
		for _, v := range []uint32{e.GetA(), e.GetB(), e.GetC(), e.GetBonus()} {
			if v > 0xFFFF {
				return combat.EffectsPet{}, fmt.Errorf("effects[%d]: value out of range: %d", i, v)
			}
		}
		effects = append(effects, combat.ItemEffect{
			Kind: uint8(e.GetKind()), A: uint16(e.GetA()), B: uint16(e.GetB()), C: uint16(e.GetC()),
			BonusKind: uint8(e.GetBonusKind()), Bonus: uint16(e.GetBonus()),
		})
	}
	return combat.EffectsPet{TeamPet: placed, Effects: effects}, nil
}

// effectConfigFromProto takes the configuration as sent. Unlike the skill and team configs it
// has no default: layout 5 is new, so every caller sends it, and a missing one is a caller bug
// rather than an older client.
func effectConfigFromProto(p *pb.VerifyEffectConfig) (combat.EffectConfig, error) {
	if p == nil {
		return combat.EffectConfig{}, fmt.Errorf("missing")
	}
	values := []uint32{
		p.GetHealCap(), p.GetOutsideCap(), p.GetCutCap(), p.GetCutItemCap(), p.GetDodgeCap(), p.GetStunCap(),
		p.GetSilenceCap(), p.GetLifestealCap(), p.GetPierceCap(), p.GetBreakCap(), p.GetThornsCap(), p.GetMirrorCap(),
		p.GetHasteCap(), p.GetSlowCap(), p.GetBlockShareCap(), p.GetBurnRounds(), p.GetHealCutRounds(),
		p.GetStunGapRounds(), p.GetSlowRounds(), p.GetBreakRounds(),
	}
	for _, v := range values {
		if v > 0xFFFF {
			return combat.EffectConfig{}, fmt.Errorf("value out of range: %d", v)
		}
	}
	u := func(i int) uint16 { return uint16(values[i]) }
	return combat.EffectConfig{
		HealCap: u(0), OutsideCap: u(1), CutCap: u(2), CutItemCap: u(3), DodgeCap: u(4), StunCap: u(5),
		SilenceCap: u(6), LifestealCap: u(7), PierceCap: u(8), BreakCap: u(9), ThornsCap: u(10), MirrorCap: u(11),
		HasteCap: u(12), SlowCap: u(13), BlockShareCap: u(14), BurnRounds: u(15), HealCutRounds: u(16),
		StunGapRounds: u(17), SlowRounds: u(18), BreakRounds: u(19),
	}, nil
}

func effectsResultToProto(r combat.EffectsVerifyResult) *pb.VerifyEffectsBattleResponse {
	log := make([]*pb.VerifyEffectEvent, 0, len(r.Battle.Log))
	for _, e := range r.Battle.Log {
		log = append(log, &pb.VerifyEffectEvent{
			Round: uint32(e.Round), Kind: uint32(e.Kind), Side: uint32(e.Side), Actor: uint32(e.Actor),
			VictimSide: uint32(e.VictimSide), Target: uint32(e.Target), Victim: uint32(e.Victim), Flags: e.Flags,
			Damage: e.Damage, Absorbed: e.Absorbed, ElementMult: uint32(e.ElementMult), Combo: uint32(e.Combo),
			Heal: e.Heal, Healed: int32(e.Healed), VictimHpAfter: e.VictimHPAfter,
		})
	}
	progression := make([]*pb.VerifyPetProgression, 0, len(r.Progression))
	for _, p := range r.Progression {
		progression = append(progression, petProgressionToProto(p))
	}
	return &pb.VerifyEffectsBattleResponse{
		AttackerWins:      r.Battle.AttackerWins,
		Rounds:            uint32(r.Battle.Rounds),
		WinnerHpRemaining: uint32(r.Battle.WinnerHpRemaining),
		AttackerStartHp:   r.Battle.StartHP[0],
		DefenderStartHp:   r.Battle.StartHP[1],
		Log:               log,
		Progression:       progression,
	}
}
