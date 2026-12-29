package combat

import "fmt"

// Verify: the independent recomputation §F calls the circuit breaker.
//
// This is release safety, not a trust boundary. Both this port and the
// TypeScript engine descend from the same on-chain simulator, are held in
// lockstep by the same golden vectors, and — in production — are run by the
// same operator. What this catches is implementation drift, a bad deploy, or
// a transcription bug between the two: it does not, and cannot, constrain an
// operator who controls both processes. That constraint is public replay
// (§H), not this. See the architecture doc's "what the Go verifier is for"
// section before reusing this for anything it does not claim to do.
//
// Verify takes exactly what it needs and nothing it would have to fetch:
// no database, no network, no clock. That is what makes it a genuine second
// implementation of the computation rather than a second call into the first.

// VerifyRequest is everything needed to independently recompute one battle.
type VerifyRequest struct {
	Attacker    PetInputs
	Defender    PetInputs
	Seed        [32]byte
	SkillConfig SkillConfig
	MaxLevel    uint16
	// Rules is the ruleset's layout 4 block. Its zero value is layouts 1 to 3, today's
	// rules, so a request that predates Attributes 2.0 verifies as it always did.
	Rules StatRules
}

// VerifyResult is Go's independent recomputation.
//
// The per-strike log travels back as structured data (Log), not as a hash:
// Go never reimplements the canonical byte-encoding scheme the receipt's
// `combatLogHash` is taken under (see simlog.go). The caller — the backend,
// which already has the real encoder from @cryptopets/protocol — converts
// this into the same shape the TypeScript engine produced and hashes both the
// same way, so the comparison is never "does Go's encoding match TS's
// encoding" (a question with no right answer, since only one encoding is
// canonical) but "did the two engines compute the same strikes."
type VerifyResult struct {
	Result   Result
	Log      []StrikeLogEntry
	StartHp1 uint32
	StartHp2 uint32
	Attacker PetProgression
	Defender PetProgression
}

// Verify runs the fight and the progression composition against a frozen
// snapshot and a verified seed.
//
// It refuses a layout 4 pet the specification calls invalid (a gene above geneMax, more
// trained points than its levels earned, Bond above bondMax): no honest snapshot holds
// one, and recomputing it anyway would verify a battle the rules forbid.
func Verify(req VerifyRequest) (VerifyResult, error) {
	if err := req.Rules.Validate(); err != nil {
		return VerifyResult{}, err
	}
	// The bonuses come from the request, which the caller resolved from the frozen
	// snapshot. This port never reads an item catalog: what it verifies is that the fight
	// follows from the numbers the receipt will publish, and those numbers are the
	// resolved modifiers, not the items that granted them.
	var logged LoggedResult
	if req.Rules.Layout4() {
		for _, side := range []struct {
			name string
			pet  PetInputs
		}{{"attacker", req.Attacker}, {"defender", req.Defender}} {
			if err := ValidateLayout4Pet(side.pet, req.Rules); err != nil {
				return VerifyResult{}, fmt.Errorf("%s: %w", side.name, err)
			}
		}
		logged = SimulateLayout4(req.Attacker, req.Defender, req.Seed, req.SkillConfig, req.Rules)
	} else {
		logged = SimulateWithLogAndBonus(
			req.Attacker.DNA, req.Attacker.Rarity, req.Attacker.Level, req.Attacker.Skill,
			req.Defender.DNA, req.Defender.Rarity, req.Defender.Level, req.Defender.Skill,
			req.Seed, req.SkillConfig, req.Attacker.Bonus, req.Defender.Bonus,
		)
	}
	progression := ComputeProgressionWithRules(req.Attacker, req.Defender, logged.Result.FirstWins, req.MaxLevel, req.Rules)

	return VerifyResult{
		Result:   logged.Result,
		Log:      logged.Log,
		StartHp1: logged.StartHp1,
		StartHp2: logged.StartHp2,
		Attacker: progression.Attacker,
		Defender: progression.Defender,
	}, nil
}
