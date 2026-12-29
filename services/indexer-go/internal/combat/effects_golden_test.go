package combat

// contracts/test-vectors/effects.json, ruleset layout 5's item effects (docs/battle-protocol.md
// §F, "Item effects: ruleset layout 5"), which protocol/tests/combat/effectsVectors.test.ts reads
// too. A failure here means this port drifted from the specification, or the TypeScript one did:
// read the spec and fix the port that is wrong. Never edit the vector file by hand.

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
)

const effectsVectorsPath = "../../../../contracts/test-vectors/effects.json"

type effectJSON struct {
	Kind      uint8  `json:"kind"`
	A         uint16 `json:"a"`
	B         uint16 `json:"b"`
	C         uint16 `json:"c"`
	BonusKind uint8  `json:"bonusKind"`
	Bonus     uint16 `json:"bonus"`
}

type effectPetJSON struct {
	DNA     string       `json:"dna"`
	Rarity  uint8        `json:"rarity"`
	Level   uint16       `json:"level"`
	Skill   uint8        `json:"skill"`
	Trained trainedJSON  `json:"trained"`
	Bond    uint16       `json:"bond"`
	Col     uint8        `json:"col"`
	Row     uint8        `json:"row"`
	Tactic  string       `json:"tactic"`
	Effects []effectJSON `json:"effects"`
}

type effectsVectors struct {
	Attributes   attributesJSON    `json:"attributes"`
	SkillConfig  vectorSkillConfig `json:"skillConfig"`
	TeamConfig   teamConfigJSON    `json:"teamConfig"`
	EffectConfig map[string]uint16 `json:"effectConfig"`
	EventColumns []string          `json:"eventColumns"`
	Cases        []struct {
		Name         string            `json:"name"`
		Mode         string            `json:"mode"`
		Seed         string            `json:"seed"`
		EffectConfig map[string]uint16 `json:"effectConfig"`
		Attackers    []effectPetJSON   `json:"attackers"`
		Defenders    []effectPetJSON   `json:"defenders"`
		Expected     struct {
			AttackerWins      bool       `json:"attackerWins"`
			Rounds            uint8      `json:"rounds"`
			WinnerHpRemaining uint16     `json:"winnerHpRemaining"`
			StartHp           [][]uint32 `json:"startHp"`
			FinalHp           [][]uint32 `json:"finalHp"`
			Log               [][]int64  `json:"log"`
		} `json:"expected"`
	} `json:"cases"`
}

func loadEffectsVectors(t *testing.T) effectsVectors {
	t.Helper()
	raw, err := os.ReadFile(effectsVectorsPath)
	if err != nil {
		t.Fatalf("read %s: %v", effectsVectorsPath, err)
	}
	var v effectsVectors
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatalf("parse %s: %v", effectsVectorsPath, err)
	}
	return v
}

// effectConfigFrom reads the configuration by its specification names, with a case's overrides.
func effectConfigFrom(t *testing.T, base, overrides map[string]uint16) EffectConfig {
	t.Helper()
	merged := map[string]uint16{}
	for k, v := range base {
		merged[k] = v
	}
	for k, v := range overrides {
		merged[k] = v
	}
	fields := map[string]*uint16{}
	var c EffectConfig
	for name, p := range map[string]*uint16{
		"healCap": &c.HealCap, "outsideCap": &c.OutsideCap, "cutCap": &c.CutCap, "cutItemCap": &c.CutItemCap,
		"dodgeCap": &c.DodgeCap, "stunCap": &c.StunCap, "silenceCap": &c.SilenceCap, "lifestealCap": &c.LifestealCap,
		"pierceCap": &c.PierceCap, "breakCap": &c.BreakCap, "thornsCap": &c.ThornsCap, "mirrorCap": &c.MirrorCap,
		"hasteCap": &c.HasteCap, "slowCap": &c.SlowCap, "blockShareCap": &c.BlockShareCap, "burnRounds": &c.BurnRounds,
		"healCutRounds": &c.HealCutRounds, "stunGapRounds": &c.StunGapRounds, "slowRounds": &c.SlowRounds,
		"breakRounds": &c.BreakRounds,
	} {
		fields[name] = p
	}
	for name, v := range merged {
		p, ok := fields[name]
		if !ok {
			t.Fatalf("effectConfig has an unknown field %q", name)
		}
		*p = v
	}
	if len(merged) != len(fields) {
		t.Fatalf("effectConfig lists %d fields, the specification %d", len(merged), len(fields))
	}
	return c
}

func (p effectPetJSON) toEffectFighter(t *testing.T, rules StatRules, duel bool) EffectFighter {
	dna := parseDNA(t, p.DNA)
	trained := p.Trained.toTrained()
	f := TeamFighter{
		DNA: dna, Rarity: p.Rarity, Level: p.Level, Skill: p.Skill, Col: p.Col, Row: p.Row,
		Tactic: lookup(t, tactics, p.Tactic), Range: RangeFromDNA(dna, rules), Temperament: TemperamentFromDNA(dna),
		Speed: ResolveLayout4(dna, trained, p.Bond, p.Level, rules).SPD, Trained: trained, Bond: p.Bond,
	}
	if duel {
		f.Col, f.Row, f.Tactic, f.Temperament = 2, 1, TacticFocus, TemperamentNone
	}
	effects := make([]ItemEffect, len(p.Effects))
	for i, e := range p.Effects {
		effects[i] = ItemEffect{Kind: e.Kind, A: e.A, B: e.B, C: e.C, BonusKind: e.BonusKind, Bonus: e.Bonus}
	}
	return EffectFighter{TeamFighter: f, Effects: effects}
}

func effectRow(e EffectEvent) []int64 {
	return []int64{
		int64(e.Round), int64(e.Kind), int64(e.Side), int64(e.Actor), int64(e.VictimSide), int64(e.Target),
		int64(e.Victim), int64(e.Flags), int64(e.Damage), int64(e.Absorbed), int64(e.ElementMult), int64(e.Combo),
		int64(e.Heal), int64(e.Healed), int64(e.VictimHPAfter),
	}
}

func effectsTeamConfig(t *testing.T, tc teamConfigJSON, rules StatRules) TeamConfig {
	c := tc.toTeamConfig(t)
	c.Stats = rules
	return c
}

func TestEffectsGoldenVectors(t *testing.T) {
	v := loadEffectsVectors(t)
	rules := v.Attributes.toRules()
	sc := v.SkillConfig.toSkillConfig()
	tc := effectsTeamConfig(t, v.TeamConfig, rules)
	want := []string{"round", "kind", "side", "actor", "victimSide", "target", "victim", "flags", "damage", "absorbed", "elementMult", "combo", "heal", "healed", "victimHpAfter"}
	if !reflect.DeepEqual(v.EventColumns, want) {
		t.Fatalf("eventColumns = %v, this test writes %v", v.EventColumns, want)
	}
	if len(v.Cases) == 0 {
		t.Fatal("effects.json has no cases")
	}
	for _, c := range v.Cases {
		t.Run(c.Name, func(t *testing.T) {
			duel := c.Mode == "duel"
			side := func(list []effectPetJSON) []EffectFighter {
				out := make([]EffectFighter, len(list))
				for i, p := range list {
					out[i] = p.toEffectFighter(t, rules, duel)
				}
				return out
			}
			res, err := SimulateEffects(side(c.Attackers), side(c.Defenders), seedBytes(t, c.Seed), sc, tc, effectConfigFrom(t, v.EffectConfig, c.EffectConfig))
			if err != nil {
				t.Fatalf("SimulateEffects: %v", err)
			}
			if res.AttackerWins != c.Expected.AttackerWins || res.Rounds != c.Expected.Rounds || res.WinnerHpRemaining != c.Expected.WinnerHpRemaining {
				t.Fatalf("result = (%v, %d, %d), want (%v, %d, %d)", res.AttackerWins, res.Rounds, res.WinnerHpRemaining,
					c.Expected.AttackerWins, c.Expected.Rounds, c.Expected.WinnerHpRemaining)
			}
			for s := 0; s < 2; s++ {
				if !reflect.DeepEqual(res.StartHP[s], c.Expected.StartHp[s]) || !reflect.DeepEqual(res.FinalHP[s], c.Expected.FinalHp[s]) {
					t.Fatalf("side %d HP = %v -> %v, want %v -> %v", s, res.StartHP[s], res.FinalHP[s], c.Expected.StartHp[s], c.Expected.FinalHp[s])
				}
			}
			if len(res.Log) != len(c.Expected.Log) {
				t.Fatalf("log has %d events, want %d", len(res.Log), len(c.Expected.Log))
			}
			for i, e := range res.Log {
				if got := effectRow(e); !reflect.DeepEqual(got, c.Expected.Log[i]) {
					t.Fatalf("event %d = %v, want %v", i, got, c.Expected.Log[i])
				}
			}
		})
	}
}

// TestEffectsReduceToLayout4 replays every attributes.json duel, reduction and team case through
// the layout 5 engine with no items: it must come out exactly as layout 4 wrote it.
func TestEffectsReduceToLayout4(t *testing.T) {
	v := loadAttributesVectors(t)
	rules := v.Attributes.toRules()
	sc := v.SkillConfig.toSkillConfig()
	tc := effectsTeamConfig(t, v.TeamConfig, rules)
	ec := DefaultEffectConfig()

	// A duel's fighters stand at col 2, row 1 as Focus with no temperament; layout 4's duel
	// pets carry no tactic, so they are built here rather than through toFighter.
	duelFighter := func(t *testing.T, p attributesPetJSON) []EffectFighter {
		dna := parseDNA(t, p.DNA)
		trained := p.Trained.toTrained()
		f := TeamFighter{
			DNA: dna, Rarity: p.Rarity, Level: p.Level, Skill: p.Skill, Bonus: p.Bonus.toAttrBonus(),
			Col: 2, Row: 1, Tactic: TacticFocus, Range: RangeFromDNA(dna, rules), Temperament: TemperamentNone,
			Speed: ResolveLayout4(dna, trained, p.Bond, p.Level, rules).SPD, Trained: trained, Bond: p.Bond,
		}
		return []EffectFighter{{TeamFighter: f}}
	}
	for _, c := range append(append([]attributesDuelJSON{}, v.Duels...), v.Reductions...) {
		t.Run("duel/"+c.Name, func(t *testing.T) {
			res, err := SimulateEffects(duelFighter(t, c.Attacker), duelFighter(t, c.Defender), seedBytes(t, c.Seed), sc, tc, ec)
			if err != nil {
				t.Fatalf("SimulateEffects: %v", err)
			}
			if res.AttackerWins != c.Expected.FirstWins || res.Rounds != c.Expected.Rounds || res.WinnerHpRemaining != c.Expected.WinnerHpRemaining {
				t.Fatalf("result = (%v, %d, %d), want (%v, %d, %d)", res.AttackerWins, res.Rounds, res.WinnerHpRemaining,
					c.Expected.FirstWins, c.Expected.Rounds, c.Expected.WinnerHpRemaining)
			}
			hp := [2]uint64{uint64(res.StartHP[0][0]), uint64(res.StartHP[1][0])}
			start := hp
			if len(res.Log) != len(c.Expected.Log) {
				t.Fatalf("log has %d strikes, want %d", len(res.Log), len(c.Expected.Log))
			}
			for i, e := range res.Log {
				if e.Kind != EventStrike {
					t.Fatalf("event %d is kind %d, want a strike", i, e.Kind)
				}
				hp[e.VictimSide] = e.VictimHPAfter
				if e.Heal > 0 {
					hp[e.Side] = minU(hp[e.Side]+e.Heal, start[e.Side])
				}
				row := []int64{
					int64(e.Round), int64(e.Side) + 1, flagBit(e.Flags, FlagMagic), flagBit(e.Flags, FlagCrit), int64(e.Damage),
					int64(e.Heal), int64(e.ElementMult), flagBit(e.Flags, FlagFury), flagBit(e.Flags, FlagSecondChance),
					int64(hp[0]), int64(hp[1]),
				}
				if !reflect.DeepEqual(row, c.Expected.Log[i]) {
					t.Fatalf("strike %d = %v, want %v", i, row, c.Expected.Log[i])
				}
			}
		})
	}

	for _, c := range v.Teams {
		t.Run("team/"+c.Name, func(t *testing.T) {
			side := func(list []attributesPetJSON) []EffectFighter {
				out := make([]EffectFighter, len(list))
				for i, p := range list {
					out[i] = EffectFighter{TeamFighter: p.toFighter(t, rules)}
				}
				return out
			}
			res, err := SimulateEffects(side(c.Attackers), side(c.Defenders), seedBytes(t, c.Seed), sc, tc, ec)
			if err != nil {
				t.Fatalf("SimulateEffects: %v", err)
			}
			if res.AttackerWins != c.Expected.AttackerWins || res.Rounds != c.Expected.Rounds || res.WinnerHpRemaining != c.Expected.WinnerHpRemaining {
				t.Fatalf("result = (%v, %d, %d), want (%v, %d, %d)", res.AttackerWins, res.Rounds, res.WinnerHpRemaining,
					c.Expected.AttackerWins, c.Expected.Rounds, c.Expected.WinnerHpRemaining)
			}
			if len(res.Log) != len(c.Expected.Log) {
				t.Fatalf("log has %d strikes, want %d", len(res.Log), len(c.Expected.Log))
			}
			for i, e := range res.Log {
				row := []int64{
					int64(e.Round), int64(e.Side), int64(e.Actor), int64(e.Target), int64(e.Victim), flagBit(e.Flags, FlagMagic),
					flagBit(e.Flags, FlagCrit), int64(e.Damage), int64(e.ElementMult), int64(e.Combo), flagBit(e.Flags, FlagLongShot),
					flagBit(e.Flags, FlagFury), flagBit(e.Flags, FlagTemperament), flagBit(e.Flags, FlagExposed),
					flagBit(e.Flags, FlagGuarded), flagBit(e.Flags, FlagSecondChance), flagBit(e.Flags, FlagKnockedOut),
					int64(e.Heal), int64(e.Healed), int64(e.VictimHPAfter),
				}
				if !reflect.DeepEqual(row, c.Expected.Log[i]) {
					t.Fatalf("strike %d = %v, want %v", i, row, c.Expected.Log[i])
				}
			}
		})
	}
}

func flagBit(flags, bit uint32) int64 {
	if flags&bit != 0 {
		return 1
	}
	return 0
}
