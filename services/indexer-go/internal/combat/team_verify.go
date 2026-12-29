package combat

import "fmt"

// VerifyTeam is Verify for a three-on-three team battle (docs/battle-protocol.md §F, "Team
// battles"): the fight and all six fighters' progression, recomputed from the frozen inputs
// alone. The same contract as Verify: release safety, not a trust boundary, and no
// database, network or clock.

// TeamPet is one team-battle pet: its frozen inputs and its placement.
type TeamPet struct {
	Pet    PetInputs
	Col    uint8
	Row    uint8
	Tactic Tactic
}

// TeamVerifyRequest is everything needed to recompute one team battle. Roster is the
// defender's three pets, the plan's roster, in slot order.
type TeamVerifyRequest struct {
	Attackers   []TeamPet
	Roster      []TeamPet
	Seed        [32]byte
	SkillConfig SkillConfig
	TeamConfig  TeamConfig
	MaxLevel    uint16
}

// TeamVerifyResult is Go's recomputation. As with VerifyResult, the log travels back as
// structured data for the caller to hash with the one canonical encoder.
type TeamVerifyResult struct {
	Battle TeamResult
	// Progression covers the six fighters: attackers, then defenders, each by slot.
	Progression []PetProgression
}

// VerifyTeam runs the fight and the progression.
//
// Under ruleset layout 3 every pet fights neutral (Melee, no temperament, speed unused),
// because layout 3 carries no Attributes 2.0 data. The TypeScript side applies the same
// rule in one place, protocol's replayTeamBattle. Under layout 4 (TeamConfig.Stats) each
// pet's speed is its SPD and its range and temperament come from its DNA, and the battle
// runs in the speed order (docs/battle-protocol.md §F, "Attributes 2.0").
func VerifyTeam(req TeamVerifyRequest) (TeamVerifyResult, error) {
	if len(req.Attackers) != SquadSize || len(req.Roster) != SquadSize {
		return TeamVerifyResult{}, fmt.Errorf("a team battle has %d pets a side, got %d and %d", SquadSize, len(req.Attackers), len(req.Roster))
	}
	rules := req.TeamConfig.Stats
	if err := rules.Validate(); err != nil {
		return TeamVerifyResult{}, err
	}
	// The turn order follows the layout: speed exactly when the ruleset is layout 4.
	if want := rules.Layout4(); want != (req.TeamConfig.TurnOrder == TurnOrderSpeed) {
		if want {
			return TeamVerifyResult{}, fmt.Errorf("a layout 4 ruleset uses the speed turn order")
		}
		return TeamVerifyResult{}, fmt.Errorf("the speed turn order needs a layout 4 ruleset")
	}
	if rules.Layout4() {
		for side, pets := range [][]TeamPet{req.Attackers, req.Roster} {
			for slot, p := range pets {
				if err := ValidateLayout4Pet(p.Pet, rules); err != nil {
					return TeamVerifyResult{}, fmt.Errorf("side %d slot %d: %w", side, slot, err)
				}
			}
		}
	}
	attackers, attackerPets := fighters(req.Attackers, rules)
	defenders, defenderPets := fighters(req.Roster, rules)

	battle, err := SimulateTeam(attackers, defenders, req.Seed, req.SkillConfig, req.TeamConfig)
	if err != nil {
		return TeamVerifyResult{}, err
	}
	return TeamVerifyResult{
		Battle:      battle,
		Progression: ComputeTeamProgressionWithRules(attackerPets, defenderPets, battle.AttackerWins, req.MaxLevel, rules),
	}, nil
}

// fighters turns one side's pets into fighters and the inputs progression needs.
func fighters(pets []TeamPet, rules StatRules) ([]TeamFighter, []PetInputs) {
	out := make([]TeamFighter, len(pets))
	inputs := make([]PetInputs, len(pets))
	for i, p := range pets {
		if rules.Layout4() {
			out[i] = layout4Fighter(p, rules)
		} else {
			out[i] = neutralFighter(p)
		}
		inputs[i] = p.Pet
	}
	return out, inputs
}

func neutralFighter(p TeamPet) TeamFighter {
	return TeamFighter{
		DNA: p.Pet.DNA, Rarity: p.Pet.Rarity, Level: p.Pet.Level, Skill: p.Pet.Skill, Bonus: p.Pet.Bonus,
		Col: p.Col, Row: p.Row, Tactic: p.Tactic, Range: RangeMelee, Temperament: TemperamentNone,
	}
}

// layout4Fighter is a pet as layout 4 fields it: speed from its resolved SPD (which no
// equipment or skill changes), range from pair 9 and temperament from pair 11.
func layout4Fighter(p TeamPet, rules StatRules) TeamFighter {
	spd := ResolveLayout4(p.Pet.DNA, p.Pet.Trained, p.Pet.Bond, p.Pet.Level, rules).SPD
	return TeamFighter{
		DNA: p.Pet.DNA, Rarity: p.Pet.Rarity, Level: p.Pet.Level, Skill: p.Pet.Skill, Bonus: p.Pet.Bonus,
		Col: p.Col, Row: p.Row, Tactic: p.Tactic,
		Range: RangeFromDNA(p.Pet.DNA, rules), Temperament: TemperamentFromDNA(p.Pet.DNA), Speed: spd,
		Trained: p.Pet.Trained, Bond: p.Pet.Bond,
	}
}

// ComputeTeamProgression is what a team battle does to its six fighters, mirroring
// protocol's computeTeamProgression: each fighter takes its team's result and earns XP as
// if it had duelled the highest-level enemy fighter (the lower slot on a tie), under the
// duel's formula and same-opponent decay. Returned attackers first, then defenders.
func ComputeTeamProgression(attackers, defenders []PetInputs, attackerWon bool, maxLevel uint16) []PetProgression {
	return ComputeTeamProgressionWithRules(attackers, defenders, attackerWon, maxLevel, StatRules{})
}

// ComputeTeamProgressionWithRules is ComputeTeamProgression under a ruleset's stat rules:
// under layout 4 every fighter also leaves with its new Bond.
func ComputeTeamProgressionWithRules(attackers, defenders []PetInputs, attackerWon bool, maxLevel uint16, rules StatRules) []PetProgression {
	award := func(self PetInputs, enemies []PetInputs, won bool) PetProgression {
		base := uint32(BaseXPLoss)
		if won {
			base = BaseXPWin
		}
		return progressionFor(self, strongest(enemies), won, base, maxLevel, rules)
	}
	out := make([]PetProgression, 0, len(attackers)+len(defenders))
	for _, p := range attackers {
		out = append(out, award(p, defenders, attackerWon))
	}
	for _, p := range defenders {
		out = append(out, award(p, attackers, !attackerWon))
	}
	return out
}

// strongest returns the highest-level pet, keeping the earlier one on a tie.
func strongest(pets []PetInputs) PetInputs {
	best := pets[0]
	for _, p := range pets[1:] {
		if p.Level > best.Level {
			best = p
		}
	}
	return best
}
