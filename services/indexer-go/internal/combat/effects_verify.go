package combat

import "fmt"

// VerifyEffects is Verify for a ruleset layout 5 battle, duel or team (docs/battle-protocol.md
// §F, "Item effects: ruleset layout 5"): the fight and every fighter's progression, recomputed
// from the frozen inputs and the effects the ruleset declares for each pet's items. The same
// contract as Verify: release safety, not a trust boundary, and no database, network or clock.

// EffectsPet is one layout 5 fighter: its frozen inputs, its placement and its items' effects.
type EffectsPet struct {
	TeamPet
	Effects []ItemEffect
}

// EffectsVerifyRequest is everything needed to recompute one layout 5 battle. A duel has one
// pet a side, and its placement is the specification's, whatever the request says.
type EffectsVerifyRequest struct {
	Duel         bool
	Attackers    []EffectsPet
	Roster       []EffectsPet
	Seed         [32]byte
	SkillConfig  SkillConfig
	TeamConfig   TeamConfig
	EffectConfig EffectConfig
	MaxLevel     uint16
}

// EffectsVerifyResult is Go's recomputation, its event log returned as structured data for the
// caller to hash with the one canonical encoder. Progression is a duel's attacker and defender,
// or a team battle's six fighters, attackers then defenders, each by slot.
type EffectsVerifyResult struct {
	Battle      EffectsResult
	Progression []PetProgression
}

// VerifyEffects runs the fight and the progression. Layout 5 builds on layout 4, so every pet
// must be a valid layout 4 pet and the battle runs in the speed order.
func VerifyEffects(req EffectsVerifyRequest) (EffectsVerifyResult, error) {
	size := SquadSize
	if req.Duel {
		size = 1
	}
	if len(req.Attackers) != size || len(req.Roster) != size {
		return EffectsVerifyResult{}, fmt.Errorf("this battle has %d pets a side, got %d and %d", size, len(req.Attackers), len(req.Roster))
	}
	rules := req.TeamConfig.Stats
	if !rules.Layout4() {
		return EffectsVerifyResult{}, fmt.Errorf("layout 5 builds on the layout 4 stat rules")
	}
	if err := rules.Validate(); err != nil {
		return EffectsVerifyResult{}, err
	}
	sides := [2][]EffectFighter{}
	pets := [2][]PetInputs{}
	for side, list := range [][]EffectsPet{req.Attackers, req.Roster} {
		for slot, p := range list {
			if err := ValidateLayout4Pet(p.Pet, rules); err != nil {
				return EffectsVerifyResult{}, fmt.Errorf("side %d slot %d: %w", side, slot, err)
			}
			fighter := layout4Fighter(p.TeamPet, rules)
			if req.Duel {
				// A duel's fighters stand at col 2, row 1 as Focus with no temperament, as the
				// specification places them, so with no items this is a layout 4 duel.
				fighter.Col, fighter.Row, fighter.Tactic, fighter.Temperament = 2, 1, TacticFocus, TemperamentNone
			}
			sides[side] = append(sides[side], EffectFighter{TeamFighter: fighter, Effects: p.Effects})
			pets[side] = append(pets[side], p.Pet)
		}
	}

	battle, err := SimulateEffects(sides[0], sides[1], req.Seed, req.SkillConfig, req.TeamConfig, req.EffectConfig)
	if err != nil {
		return EffectsVerifyResult{}, err
	}
	var progression []PetProgression
	if req.Duel {
		duel := ComputeProgressionWithRules(pets[0][0], pets[1][0], battle.AttackerWins, req.MaxLevel, rules)
		progression = []PetProgression{duel.Attacker, duel.Defender}
	} else {
		progression = ComputeTeamProgressionWithRules(pets[0], pets[1], battle.AttackerWins, req.MaxLevel, rules)
	}
	return EffectsVerifyResult{Battle: battle, Progression: progression}, nil
}
