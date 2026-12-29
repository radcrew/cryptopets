package grpcsrv

import (
	"context"
	"encoding/json"
	"fmt"
	"math/big"
	"reflect"
	"strings"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	"github.com/radcrew/do-not-stop/services/indexer-go/pb"
)

// The effects.json vectors as the wire carries them. The configs are read with protojson, which
// takes the bundle's camelCase names and refuses a key its message does not have, so a field
// renamed on one side fails here rather than arriving as zero.
type effectsWireVectors struct {
	Attributes   json.RawMessage   `json:"attributes"`
	SkillConfig  json.RawMessage   `json:"skillConfig"`
	TeamConfig   json.RawMessage   `json:"teamConfig"`
	EffectConfig map[string]uint32 `json:"effectConfig"`
	Cases        []struct {
		Name         string            `json:"name"`
		Mode         string            `json:"mode"`
		Seed         string            `json:"seed"`
		EffectConfig map[string]uint32 `json:"effectConfig"`
		Attackers    []effectsWirePet  `json:"attackers"`
		Defenders    []effectsWirePet  `json:"defenders"`
		Expected     struct {
			AttackerWins      bool       `json:"attackerWins"`
			Rounds            uint32     `json:"rounds"`
			WinnerHpRemaining uint32     `json:"winnerHpRemaining"`
			StartHp           [][]uint32 `json:"startHp"`
			Log               [][]int64  `json:"log"`
		} `json:"expected"`
	} `json:"cases"`
}

type effectsWirePet struct {
	DNA     string `json:"dna"`
	Rarity  uint32 `json:"rarity"`
	Level   uint32 `json:"level"`
	Skill   uint32 `json:"skill"`
	Trained struct {
		HP, ATK, DEF, INT, MDEF, SPD uint32
	} `json:"trained"`
	Bond    uint32                 `json:"bond"`
	Col     uint32                 `json:"col"`
	Row     uint32                 `json:"row"`
	Tactic  string                 `json:"tactic"`
	Effects []*pb.VerifyItemEffect `json:"-"`
	RawFx   []json.RawMessage      `json:"effects"`
}

func (p effectsWirePet) toProto(t *testing.T, id string) *pb.VerifyEffectsPet {
	t.Helper()
	effects := make([]*pb.VerifyItemEffect, len(p.RawFx))
	for i, raw := range p.RawFx {
		effects[i] = &pb.VerifyItemEffect{}
		if err := protojson.Unmarshal(raw, effects[i]); err != nil {
			t.Fatalf("effect %d: %v", i, err)
		}
	}
	return &pb.VerifyEffectsPet{
		Placed: &pb.VerifyTeamPet{
			Pet: &pb.VerifyPetInputs{
				PetId: id, Dna: p.DNA, Rarity: p.Rarity, Level: p.Level, Skill: p.Skill,
				TrainedHp: p.Trained.HP, TrainedAtk: p.Trained.ATK, TrainedDef: p.Trained.DEF,
				TrainedInt: p.Trained.INT, TrainedMdef: p.Trained.MDEF, TrainedSpd: p.Trained.SPD, Bond: p.Bond,
			},
			Col: p.Col, Row: p.Row, Tactic: p.Tactic,
		},
		Effects: effects,
	}
}

func effectsWireRequests(t *testing.T) (effectsWireVectors, []*pb.VerifyEffectsBattleRequest) {
	t.Helper()
	var v effectsWireVectors
	loadJSONFixture(t, "../../../../contracts/test-vectors/effects.json", &v)
	rules := &pb.VerifyStatRules{}
	if err := protojson.Unmarshal(v.Attributes, rules); err != nil {
		t.Fatalf("attributes: %v", err)
	}
	rules.Layout = 4
	sc := &pb.VerifySkillConfig{}
	if err := protojson.Unmarshal(v.SkillConfig, sc); err != nil {
		t.Fatalf("skillConfig: %v", err)
	}
	tc := &pb.VerifyTeamConfig{}
	if err := protojson.Unmarshal(v.TeamConfig, tc); err != nil {
		t.Fatalf("teamConfig: %v", err)
	}
	requests := make([]*pb.VerifyEffectsBattleRequest, len(v.Cases))
	for i, c := range v.Cases {
		merged := map[string]uint32{}
		for k, x := range v.EffectConfig {
			merged[k] = x
		}
		for k, x := range c.EffectConfig {
			merged[k] = x
		}
		raw, _ := json.Marshal(merged)
		ec := &pb.VerifyEffectConfig{}
		if err := protojson.Unmarshal(raw, ec); err != nil {
			t.Fatalf("%s: effectConfig: %v", c.Name, err)
		}
		req := &pb.VerifyEffectsBattleRequest{
			Duel: c.Mode == "duel", Seed: seedFromDecimal(t, c.Seed), SkillConfig: sc, TeamConfig: tc,
			EffectConfig: ec, MaxLevel: 100, StatRules: rules,
		}
		for slot, p := range c.Attackers {
			req.Attackers = append(req.Attackers, p.toProto(t, fmt.Sprint(11+slot)))
		}
		for slot, p := range c.Defenders {
			req.Roster = append(req.Roster, p.toProto(t, fmt.Sprint(21+slot)))
		}
		requests[i] = req
	}
	return v, requests
}

// seedFromDecimal reads a vector's seed, a decimal string, as 32 big-endian bytes.
func seedFromDecimal(t *testing.T, s string) []byte {
	t.Helper()
	n, ok := new(big.Int).SetString(s, 10)
	if !ok || n.Sign() < 0 || n.BitLen() > 256 {
		t.Fatalf("bad seed %q", s)
	}
	seed := make([]byte, 32)
	n.FillBytes(seed)
	return seed
}

// Every effects.json case over the wire: the result, the start HP and every event, as the
// vectors record them. The golden test covers the engine; this covers the conversions either
// side of it, which a dropped or narrowed field would break without the engine noticing.
func TestVerifyEffectsBattleMatchesTheVectors(t *testing.T) {
	client := verifyClient(t)
	v, requests := effectsWireRequests(t)
	for i, c := range v.Cases {
		t.Run(c.Name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			resp, err := client.VerifyEffectsBattle(ctx, requests[i])
			if err != nil {
				t.Fatalf("VerifyEffectsBattle: %v", err)
			}
			if resp.GetAttackerWins() != c.Expected.AttackerWins || resp.GetRounds() != c.Expected.Rounds ||
				resp.GetWinnerHpRemaining() != c.Expected.WinnerHpRemaining {
				t.Fatalf("result = (%v, %d, %d), want (%v, %d, %d)", resp.GetAttackerWins(), resp.GetRounds(),
					resp.GetWinnerHpRemaining(), c.Expected.AttackerWins, c.Expected.Rounds, c.Expected.WinnerHpRemaining)
			}
			if !reflect.DeepEqual(resp.GetAttackerStartHp(), c.Expected.StartHp[0]) || !reflect.DeepEqual(resp.GetDefenderStartHp(), c.Expected.StartHp[1]) {
				t.Fatalf("start HP = %v / %v, want %v", resp.GetAttackerStartHp(), resp.GetDefenderStartHp(), c.Expected.StartHp)
			}
			if len(resp.GetLog()) != len(c.Expected.Log) {
				t.Fatalf("log has %d events, want %d", len(resp.GetLog()), len(c.Expected.Log))
			}
			for j, e := range resp.GetLog() {
				got := []int64{
					int64(e.GetRound()), int64(e.GetKind()), int64(e.GetSide()), int64(e.GetActor()), int64(e.GetVictimSide()),
					int64(e.GetTarget()), int64(e.GetVictim()), int64(e.GetFlags()), int64(e.GetDamage()), int64(e.GetAbsorbed()),
					int64(e.GetElementMult()), int64(e.GetCombo()), int64(e.GetHeal()), int64(e.GetHealed()), int64(e.GetVictimHpAfter()),
				}
				if !reflect.DeepEqual(got, c.Expected.Log[j]) {
					t.Fatalf("event %d = %v, want %v", j, got, c.Expected.Log[j])
				}
			}
			// A duel reports its two fighters, a team battle its six, attackers first.
			want := []string{"11", "21"}
			if c.Mode == "team" {
				want = []string{"11", "12", "13", "21", "22", "23"}
			}
			got := make([]string, len(resp.GetProgression()))
			for j, p := range resp.GetProgression() {
				got[j] = p.GetPetId()
				if p.GetWon() != (c.Expected.AttackerWins == (j < len(c.Attackers))) {
					t.Errorf("progression %d: won = %v", j, p.GetWon())
				}
			}
			if !reflect.DeepEqual(got, want) {
				t.Errorf("progression pet ids = %v, want %v", got, want)
			}
		})
	}
}

// A duel's placement is the specification's whatever the request says, so a caller cannot
// move a duel's fighters onto a tile or a tactic that changes the fight.
func TestVerifyEffectsBattlePlacesADuelItself(t *testing.T) {
	client := verifyClient(t)
	v, requests := effectsWireRequests(t)
	i := 0
	for v.Cases[i].Mode != "duel" {
		i++
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	want, err := client.VerifyEffectsBattle(ctx, requests[i])
	if err != nil {
		t.Fatal(err)
	}
	moved := proto.Clone(requests[i]).(*pb.VerifyEffectsBattleRequest)
	moved.Attackers[0].Placed.Col, moved.Attackers[0].Placed.Row, moved.Attackers[0].Placed.Tactic = 0, 2, "hunter"
	got, err := client.VerifyEffectsBattle(ctx, moved)
	if err != nil {
		t.Fatal(err)
	}
	if !proto.Equal(got, want) {
		t.Error("moving a duel's fighter changed the result")
	}
}

func TestVerifyEffectsBattleRejectsMalformedInput(t *testing.T) {
	client := verifyClient(t)
	_, requests := effectsWireRequests(t)
	base := requests[0]
	cases := []struct {
		name   string
		mutate func(r *pb.VerifyEffectsBattleRequest)
		want   string
	}{
		{"no effect config", func(r *pb.VerifyEffectsBattleRequest) { r.EffectConfig = nil }, "effect_config"},
		{"a config value over u16", func(r *pb.VerifyEffectsBattleRequest) { r.EffectConfig.HealCap = 70000 }, "effect_config"},
		{"rules below layout 4", func(r *pb.VerifyEffectsBattleRequest) { r.StatRules = nil }, "layout 4"},
		{"int turn order", func(r *pb.VerifyEffectsBattleRequest) { r.TeamConfig.TurnOrder = "int" }, "turn_order"},
		{"three pets in a duel", func(r *pb.VerifyEffectsBattleRequest) {
			r.Attackers = append(r.Attackers, r.Attackers[0], r.Attackers[0])
		}, "attackers"},
		{"an effect value over u16", func(r *pb.VerifyEffectsBattleRequest) { r.Attackers[0].Effects[0].A = 70000 }, "out of range"},
		{"a kind over u8", func(r *pb.VerifyEffectsBattleRequest) { r.Attackers[0].Effects[0].Kind = 300 }, "kind"},
		{"two items of one kind", func(r *pb.VerifyEffectsBattleRequest) {
			r.Attackers[0].Effects = append(r.Attackers[0].Effects, proto.Clone(r.Attackers[0].Effects[0]).(*pb.VerifyItemEffect))
		}, "kind"},
		{"a short seed", func(r *pb.VerifyEffectsBattleRequest) { r.Seed = []byte{1} }, "seed"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			req := proto.Clone(base).(*pb.VerifyEffectsBattleRequest)
			if len(req.GetAttackers()) != 1 || len(req.GetAttackers()[0].GetEffects()) == 0 {
				t.Fatal("the first effects.json case is expected to be a duel whose attacker wears an item")
			}
			c.mutate(req)
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			_, err := client.VerifyEffectsBattle(ctx, req)
			if status.Code(err) != codes.InvalidArgument {
				t.Fatalf("code = %v (%v), want InvalidArgument", status.Code(err), err)
			}
			if !strings.Contains(err.Error(), c.want) {
				t.Errorf("error %q does not mention %q", err, c.want)
			}
		})
	}
}
