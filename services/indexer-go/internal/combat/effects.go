package combat

import (
	"errors"
	"fmt"
	"sort"
)

// Ruleset layout 5: item effects, the Pulse Armory (docs/battle-protocol.md §F, "Item effects:
// ruleset layout 5"). Written from that section, not from the TypeScript engine, and held to
// contracts/test-vectors/effects.json; a disagreement between the two is the circuit breaker
// doing its job. Layouts 1 to 4 run in team.go and sim.go, which this file never changes. A
// layout 5 duel is a layout 5 team battle with one fighter a side.

// Effect kinds, as the ruleset's itemEffects rows name them.
const (
	EffectLifesteal    uint8 = 1
	EffectRegeneration uint8 = 2
	EffectBarrier      uint8 = 3
	EffectTeamBarrier  uint8 = 4
	EffectLastStand    uint8 = 5
	EffectBurn         uint8 = 6
	EffectDecay        uint8 = 7
	EffectBlast        uint8 = 8
	EffectThorns       uint8 = 9
	EffectSpellMirror  uint8 = 10
	EffectDamageCut    uint8 = 11
	EffectMagicWard    uint8 = 12
	EffectBlock        uint8 = 13
	EffectDodge        uint8 = 14
	EffectTrueStrike   uint8 = 15
	EffectStun         uint8 = 16
	EffectSilence      uint8 = 17
	EffectFizzle       uint8 = 18
	EffectPierce       uint8 = 19
	EffectArmourBreak  uint8 = 20
	EffectCritPower    uint8 = 21
	EffectExecute      uint8 = 22
	EffectHealCut      uint8 = 23
	EffectHaste        uint8 = 24
	EffectExtraStrike  uint8 = 25
	EffectSlow         uint8 = 26
	EffectSlowAll      uint8 = 27
	EffectStunGuard    uint8 = 28
	EffectCleanse      uint8 = 29
	EffectUnstoppable  uint8 = 30
	EffectSecondLife   uint8 = 31
	EffectElementTune  uint8 = 32
	EffectElementFloor uint8 = 33
	EffectSplash       uint8 = 34
	EffectSweep        uint8 = 35
	EffectRow          uint8 = 36
	EffectChain        uint8 = 37
	EffectCleave       uint8 = 38
	EffectVolley       uint8 = 39
	EffectRally        uint8 = 40
	EffectShieldWall   uint8 = 41
	EffectFormation    uint8 = 42
	EffectMedic        uint8 = 43
	EffectTaunt        uint8 = 44
	EffectGuardian     uint8 = 45
	EffectTwin         uint8 = 46

	MaxEffectKind uint8 = 46
)

// Second bonus kinds.
const (
	BonusStrike     uint8 = 1
	BonusCut        uint8 = 2
	BonusHP         uint8 = 3
	BonusATK        uint8 = 4
	BonusDEF        uint8 = 5
	BonusINT        uint8 = 6
	BonusMDEF       uint8 = 7
	BonusSPD        uint8 = 8
	BonusCritChance uint8 = 9
	BonusDuelStrike uint8 = 10
	BonusDuelCut    uint8 = 11

	MaxBonusKind uint8 = 11
)

// Combat log version 3 event kinds.
const (
	EventStrike       uint8 = 0
	EventExtraStrike  uint8 = 1
	EventArea         uint8 = 2
	EventVolley       uint8 = 3
	EventBurn         uint8 = 4
	EventDecay        uint8 = 5
	EventBlast        uint8 = 6
	EventThorns       uint8 = 7
	EventSpellMirror  uint8 = 8
	EventReflect      uint8 = 9
	EventGuardian     uint8 = 10
	EventRegeneration uint8 = 11
	EventMedic        uint8 = 12
	EventCleanse      uint8 = 13
	EventLostTurn     uint8 = 14
	EventFizzle       uint8 = 15
	EventLifesteal    uint8 = 16
)

// Combat log version 3 flag bits.
const (
	FlagMagic          uint32 = 1 << 0
	FlagCrit           uint32 = 1 << 1
	FlagDodged         uint32 = 1 << 2
	FlagLongShot       uint32 = 1 << 3
	FlagFury           uint32 = 1 << 4
	FlagTemperament    uint32 = 1 << 5
	FlagExposed        uint32 = 1 << 6
	FlagGuarded        uint32 = 1 << 7
	FlagSecondChance   uint32 = 1 << 8
	FlagSecondLife     uint32 = 1 << 9
	FlagKnockedOut     uint32 = 1 << 10
	FlagStun           uint32 = 1 << 11
	FlagSilence        uint32 = 1 << 12
	FlagSlow           uint32 = 1 << 13
	FlagArmourBreak    uint32 = 1 << 14
	FlagBurn           uint32 = 1 << 15
	FlagHealCut        uint32 = 1 << 16
	FlagBlockDoubled   uint32 = 1 << 17
	FlagExecute        uint32 = 1 << 18
	FlagDuelBonus      uint32 = 1 << 19
	FlagLastStand      uint32 = 1 << 20
	FlagBarrierRenewed uint32 = 1 << 21
	FlagTaunted        uint32 = 1 << 22
)

// NoSlot is "none" in an event's slot fields.
const NoSlot uint8 = 255

// ItemEffect is one item's effect and second bonus, as an itemEffects row carries them.
type ItemEffect struct {
	Kind      uint8
	A, B, C   uint16
	BonusKind uint8
	Bonus     uint16
}

// EffectConfig is the layout 5 effect configuration.
type EffectConfig struct {
	HealCap, OutsideCap, CutCap, CutItemCap, DodgeCap, StunCap, SilenceCap, LifestealCap uint16
	PierceCap, BreakCap, ThornsCap, MirrorCap, HasteCap, SlowCap, BlockShareCap          uint16
	BurnRounds, HealCutRounds, StunGapRounds, SlowRounds, BreakRounds                    uint16
}

// DefaultEffectConfig is the specification's default effect configuration.
func DefaultEffectConfig() EffectConfig {
	return EffectConfig{
		HealCap: 2000, OutsideCap: 1500, CutCap: 6000, CutItemCap: 3000, DodgeCap: 2500, StunCap: 2000,
		SilenceCap: 1500, LifestealCap: 3500, PierceCap: 3000, BreakCap: 3000, ThornsCap: 3000,
		MirrorCap: 3000, HasteCap: 3000, SlowCap: 3000, BlockShareCap: 5000, BurnRounds: 3,
		HealCutRounds: 3, StunGapRounds: 2, SlowRounds: 2, BreakRounds: 3,
	}
}

// EffectFighter is a layout 5 fighter: a layout 4 team fighter and its items' effects.
type EffectFighter struct {
	TeamFighter
	Effects []ItemEffect
}

// EffectEvent is one combat log version 3 event. Healed is a slot on Side, or -1.
type EffectEvent struct {
	Round         uint8
	Kind          uint8
	Side          uint8
	Actor         uint8
	VictimSide    uint8
	Target        uint8
	Victim        uint8
	Flags         uint32
	Damage        uint64
	Absorbed      uint64
	ElementMult   uint64
	Combo         uint8
	Heal          uint64
	Healed        int8
	VictimHPAfter uint64
}

// EffectsResult is a finished layout 5 battle. StartHP and FinalHP are indexed by side, then slot.
type EffectsResult struct {
	AttackerWins      bool
	Rounds            uint8
	WinnerHpRemaining uint16
	StartHP           [2][]uint32
	FinalHP           [2][]uint32
	Log               []EffectEvent
}

type eff struct{ a, b, c uint64 }

type burnState struct {
	amount uint64
	until  int
	source *fxUnit
}

type stackState struct {
	source *fxUnit
	a, c   uint64
	most   uint64
	stacks uint64
	until  int
}

type fxUnit struct {
	side, slot     uint8
	f              EffectFighter
	st             Attrs
	x, row         int
	hp, startHP    uint64
	lastHitBy      *fxUnit
	guarded        bool
	chanceSpent    bool // the skill's second chance (Rebirth)
	rallied        bool
	mark           *fxUnit
	effects        map[uint8]eff
	bonus          [MaxBonusKind + 1]uint64
	shield         uint64
	burn           *burnState
	stunPending    bool
	lastStun       int
	silence        uint64
	slow, brk      *stackState
	healCutBps     uint64
	healCutUntil   int
	healed         uint64
	outside        uint64
	lostThis       uint64
	lostLast       uint64
	dodgeBonus     uint64
	lifeUsed       bool
	lifeCut        uint64
	lifeCutUntil   int
	barrierRenewed bool
	standUsed      bool
	standBurn      uint64
	mirrorUsed     bool
}

func (u *fxUnit) has(kind uint8) bool { _, ok := u.effects[kind]; return ok }

type fxBattle struct {
	units    []*fxUnit
	sc       SkillConfig
	tc       TeamConfig
	ec       EffectConfig
	r        int
	oneOnOne bool
	fizzle   [2]bool
	log      []EffectEvent
}

// SimulateEffects runs a layout 5 battle. tc must carry the layout 4 stat rules and the speed
// turn order, which layout 5 builds on.
func SimulateEffects(attackers, defenders []EffectFighter, seed [32]byte, sc SkillConfig, tc TeamConfig, ec EffectConfig) (EffectsResult, error) {
	if !tc.Stats.Layout4() {
		return EffectsResult{}, errors.New("layout 5 builds on the layout 4 stat rules")
	}
	if tc.TurnOrder != TurnOrderSpeed {
		return EffectsResult{}, errors.New("layout 5 runs the speed turn order")
	}
	for _, list := range []struct {
		team  []EffectFighter
		label string
	}{{attackers, "attackers"}, {defenders, "defenders"}} {
		plain := make([]TeamFighter, len(list.team))
		for i, f := range list.team {
			plain[i] = f.TeamFighter
			if err := validateEffects(f.Effects, fmt.Sprintf("%s[%d]", list.label, i)); err != nil {
				return EffectsResult{}, err
			}
		}
		if err := validateTeam(plain, list.label); err != nil {
			return EffectsResult{}, err
		}
	}

	b := &fxBattle{sc: sc, tc: tc, ec: ec, oneOnOne: len(attackers) == 1 && len(defenders) == 1}
	for i, f := range attackers {
		b.units = append(b.units, newFxUnit(f, 0, uint8(i), sc, tc.Stats))
	}
	for i, f := range defenders {
		b.units = append(b.units, newFxUnit(f, 1, uint8(i), sc, tc.Stats))
	}

	// The fight starts: shields, and each side's fizzle.
	for _, u := range b.units {
		var own, team uint64
		if e, ok := u.effects[EffectBarrier]; ok {
			own = e.a
		}
		if w, e := b.strongest(b.sideAll(u.side), EffectTeamBarrier, nil); w != nil {
			team = e.a
		}
		u.shield = u.startHP*own/10000 + u.startHP*team/10000
		if u.has(EffectFizzle) {
			b.fizzle[u.side] = true
		}
	}

	for ; b.r < MaxRounds && b.alive(0) && b.alive(1); b.r++ {
		if b.round(roundSeed(seed, uint8(b.r))) {
			b.r++
			break
		}
	}

	res := EffectsResult{Rounds: uint8(b.r), Log: b.log}
	switch {
	case b.alive(0) && !b.alive(1):
		res.AttackerWins = true
	case b.alive(1) && !b.alive(0):
		res.AttackerWins = false
	default:
		res.AttackerWins = b.sideShare(0) > b.sideShare(1)
	}
	winner := uint8(1)
	if res.AttackerWins {
		winner = 0
	}
	var winnerHP uint64
	for _, u := range b.units {
		res.StartHP[u.side] = append(res.StartHP[u.side], uint32(u.startHP))
		res.FinalHP[u.side] = append(res.FinalHP[u.side], uint32(u.hp))
		if u.side == winner {
			winnerHP += u.hp
		}
	}
	if winnerHP > 0xffff {
		winnerHP = 0xffff
	}
	res.WinnerHpRemaining = uint16(winnerHP)
	return res, nil
}

func newFxUnit(f EffectFighter, side, slot uint8, sc SkillConfig, rules StatRules) *fxUnit {
	u := &fxUnit{side: side, slot: slot, f: f, effects: map[uint8]eff{}, lastStun: -1000, lifeCutUntil: -1, healCutUntil: -1}
	for _, e := range f.Effects {
		if e.Kind != 0 {
			u.effects[e.Kind] = eff{uint64(e.A), uint64(e.B), uint64(e.C)}
		}
		if e.BonusKind != 0 {
			u.bonus[e.BonusKind] += uint64(e.Bonus)
		}
	}
	// Layout 4's stats, the flat gear bonus, the share raises, then the skill multipliers.
	st := ResolveLayout4(f.DNA, f.Trained, f.Bond, f.Level, rules)
	applyBonus(&st, f.Bonus)
	raise := func(v uint16, kind uint8) uint16 {
		if u.bonus[kind] == 0 {
			return v
		}
		return uint16(uint64(v) * (10000 + u.bonus[kind]) / 10000)
	}
	st.HP = raise(st.HP, BonusHP)
	st.ATK = raise(st.ATK, BonusATK)
	st.DEF = raise(st.DEF, BonusDEF)
	st.INT = raise(st.INT, BonusINT)
	st.MDEF = raise(st.MDEF, BonusMDEF)
	switch f.Skill {
	case SkillTank:
		st.HP = uint16(uint32(st.HP) * uint32(sc.TankHPMult) / 100)
	case SkillShell:
		st.DEF = uint16(uint32(st.DEF) * uint32(sc.ShellDefMult) / 100)
	case SkillSage:
		st.MDEF = uint16(uint32(st.MDEF) * uint32(sc.SageMdefMult) / 100)
	}
	u.st = st
	u.x = int(f.Col)
	if side == 1 {
		u.x = 5 - int(f.Col)
	}
	u.row = int(f.Row)
	u.hp = uint64(st.HP)
	u.startHP = uint64(st.HP)
	return u
}

func validateEffects(list []ItemEffect, where string) error {
	seen := map[uint8]bool{}
	for _, e := range list {
		if e.Kind > MaxEffectKind {
			return fmt.Errorf("%s: unknown effect kind %d", where, e.Kind)
		}
		if e.BonusKind > MaxBonusKind {
			return fmt.Errorf("%s: unknown bonus kind %d", where, e.BonusKind)
		}
		if e.Kind == 0 && e.BonusKind == 0 {
			return fmt.Errorf("%s: an effect row needs an effect or a bonus", where)
		}
		if e.Kind == EffectHealCut && e.A > 10000 {
			return fmt.Errorf("%s: a heal cut is at most 10000", where)
		}
		if e.Kind == EffectGuardian && e.B > 10000 {
			return fmt.Errorf("%s: a guardian's cut is at most 10000", where)
		}
		if e.Kind == EffectElementTune && e.A > 5 {
			return fmt.Errorf("%s: an element is 0 to 5", where)
		}
		if e.Kind != 0 {
			if seen[e.Kind] {
				return fmt.Errorf("%s: two items of effect kind %d", where, e.Kind)
			}
			seen[e.Kind] = true
		}
	}
	return nil
}

// ─── reading the board ────────────────────────────────────────────────────────────────────

func standing(u *fxUnit) bool { return u.hp > 0 }

func (b *fxBattle) alive(side uint8) bool {
	for _, u := range b.units {
		if u.side == side && standing(u) {
			return true
		}
	}
	return false
}

func (b *fxBattle) sideAll(side uint8) []*fxUnit {
	var out []*fxUnit
	for _, u := range b.units {
		if u.side == side {
			out = append(out, u)
		}
	}
	return out
}

func (b *fxBattle) team(side uint8) []*fxUnit {
	var out []*fxUnit
	for _, u := range b.units {
		if u.side == side && standing(u) {
			out = append(out, u)
		}
	}
	return out
}

func (b *fxBattle) neighboursOf(u *fxUnit) []*fxUnit {
	var out []*fxUnit
	for _, n := range b.units {
		if standing(n) && fxNeighbours(n, u) {
			out = append(out, n)
		}
	}
	return out
}

func fxNeighbours(a, c *fxUnit) bool {
	if a == c || a.side != c.side {
		return false
	}
	return absInt(a.x-c.x)+absInt(a.row-c.row) == 1
}

func fxDistance(a, c *fxUnit) int { return absInt(a.x-c.x) + absInt(a.row-c.row) }

func absInt(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func fxShare(u *fxUnit) uint64 { return u.hp * 10000 / u.startHP }

func other(side uint8) uint8 { return 1 - side }

// strongest returns the wearer with the highest a among list (the earliest on a tie).
func (b *fxBattle) strongest(list []*fxUnit, kind uint8, when func(eff) bool) (*fxUnit, eff) {
	var best *fxUnit
	var bestEff eff
	for _, u := range list {
		e, ok := u.effects[kind]
		if !ok || (when != nil && !when(e)) {
			continue
		}
		if best == nil || e.a > bestEff.a {
			best, bestEff = u, e
		}
	}
	return best, bestEff
}

func fxLowestShare(list []*fxUnit) *fxUnit {
	best := list[0]
	for _, u := range list[1:] {
		if fxShare(u) < fxShare(best) {
			best = u
		}
	}
	return best
}

func (b *fxBattle) sideShare(side uint8) uint64 {
	var hp, start uint64
	for _, u := range b.units {
		if u.side == side {
			hp += u.hp
			start += u.startHP
		}
	}
	return hp * 10000 / start
}

func minU(a, c uint64) uint64 {
	if a < c {
		return a
	}
	return c
}

// ─── damage and healing ───────────────────────────────────────────────────────────────────

// takeHit lands strike or area damage: the shield first, then HP.
func (b *fxBattle) takeHit(v *fxUnit, amount uint64) (absorbed, damage uint64) {
	absorbed = minU(amount, v.shield)
	v.shield -= absorbed
	damage = amount - absorbed
	lost := minU(damage, v.hp)
	v.hp -= lost
	v.lostThis += lost
	return absorbed, damage
}

// takeOutside lands outside damage: past shields, held to outsideCap in the fight.
func (b *fxBattle) takeOutside(v *fxUnit, amount uint64) uint64 {
	limit := v.startHP * uint64(b.ec.OutsideCap) / 10000
	var room uint64
	if limit > v.outside {
		room = limit - v.outside
	}
	lost := minU(minU(amount, room), v.hp)
	v.hp -= lost
	v.outside += lost
	v.lostThis += lost
	return lost
}

func (b *fxBattle) healCut(p *fxUnit) uint64 {
	if b.r <= p.healCutUntil {
		return p.healCutBps
	}
	return 0
}

// itemHeal: heal cut first, then the fight's healCap, then the starting HP.
func (b *fxBattle) itemHeal(p *fxUnit, amount uint64) uint64 {
	if !standing(p) || amount == 0 {
		return 0
	}
	h := amount * (10000 - b.healCut(p)) / 10000
	limit := p.startHP * uint64(b.ec.HealCap) / 10000
	var room uint64
	if limit > p.healed {
		room = limit - p.healed
	}
	h = minU(minU(h, room), p.startHP-p.hp)
	p.hp += h
	p.healed += h
	return h
}

// afterDamage runs the saves and the knockout after damage to a pet that was standing.
func (b *fxBattle) afterDamage(v *fxUnit) uint32 {
	var flags uint32
	if v.hp == 0 {
		for _, x := range b.units {
			if x.side == v.side && x.f.Skill == SkillRebirth && !x.chanceSpent {
				x.chanceSpent = true
				v.hp = 1
				flags |= FlagSecondChance
				break
			}
		}
	}
	if v.hp == 0 {
		if e, ok := v.effects[EffectSecondLife]; ok && !v.lifeUsed {
			v.lifeUsed = true
			v.hp = v.startHP * e.a / 10000
			if v.hp == 0 {
				v.hp = 1
			}
			v.lifeCut = e.b
			v.lifeCutUntil = b.r + int(e.c)
			flags |= FlagSecondLife
		}
	}
	if v.hp > 0 {
		s := fxShare(v)
		if e, ok := v.effects[EffectBarrier]; ok && e.b > 0 && !v.barrierRenewed && s < e.b {
			v.barrierRenewed = true
			if renewed := v.startHP * e.a / 10000; renewed > v.shield {
				v.shield = renewed
			}
			flags |= FlagBarrierRenewed
		}
		if e, ok := v.effects[EffectLastStand]; ok && !v.standUsed && s < e.b {
			v.standUsed = true
			if raised := v.startHP * e.a / 10000; raised > v.shield {
				v.shield = raised
			}
			v.standBurn = e.c
			flags |= FlagLastStand
		}
		return flags
	}
	flags |= FlagKnockedOut
	for _, x := range b.units {
		if x.side == v.side && x.f.Skill == SkillFury {
			x.rallied = true
		}
	}
	return flags
}

// cuts on a hit to t, together at most cutCap.
func (b *fxBattle) cuts(t *fxUnit, magic bool) uint64 {
	var c uint64
	if e, ok := t.effects[EffectDamageCut]; ok {
		c += minU(e.a, uint64(b.ec.CutItemCap))
	}
	c += t.bonus[BonusCut]
	if e, ok := t.effects[EffectMagicWard]; ok && magic {
		c += e.a
	}
	if w, e := b.strongest(b.neighboursOf(t), EffectShieldWall, nil); w != nil {
		c += e.a
	}
	if t.lifeUsed && b.r <= t.lifeCutUntil {
		c += t.lifeCut
	}
	if b.oneOnOne {
		c += t.bonus[BonusDuelCut]
	}
	return minU(c, uint64(b.ec.CutCap))
}

// defence is what a strike from u meets on t: auras, then armour break, then u's pierce.
func (b *fxBattle) defence(u, t *fxUnit) (def, mdef uint64) {
	def, mdef = uint64(t.st.DEF), uint64(t.st.MDEF)
	for _, n := range b.neighboursOf(t) {
		if n.f.Skill == SkillShell {
			def = def * uint64(b.tc.AuraPct) / 100
		}
		if n.f.Skill == SkillSage {
			mdef = mdef * uint64(b.tc.AuraPct) / 100
		}
	}
	if t.brk != nil && b.r <= t.brk.until {
		def = def * (10000 - minU(t.brk.stacks*t.brk.a, uint64(b.ec.BreakCap))) / 10000
		mdef = mdef * (10000 - minU(t.brk.stacks*t.brk.c, uint64(b.ec.BreakCap))) / 10000
	}
	if e, ok := u.effects[EffectPierce]; ok {
		def = def * (10000 - minU(e.a, uint64(b.ec.PierceCap))) / 10000
		mdef = mdef * (10000 - minU(e.b, uint64(b.ec.PierceCap))) / 10000
	}
	return def, mdef
}

func (b *fxBattle) attack(u *fxUnit) uint64 {
	atk := uint64(u.st.ATK)
	if w, e := b.strongest(b.neighboursOf(u), EffectRally, nil); w != nil && e.a > 0 {
		atk = atk * (10000 + e.a) / 10000
	}
	return atk
}

func (b *fxBattle) push(e EffectEvent) *EffectEvent {
	e.Round = uint8(b.r)
	b.log = append(b.log, e)
	return &b.log[len(b.log)-1]
}

// event fills the fields every event shares.
func ev(kind, side, actor, victimSide, victim uint8) EffectEvent {
	return EffectEvent{Kind: kind, Side: side, Actor: actor, VictimSide: victimSide, Target: victim, Victim: victim, Healed: -1, ElementMult: 100}
}

// areaHit at share s on w: plain damage that sets nothing off.
func (b *fxBattle) areaHit(u, w *fxUnit, s uint64, magic bool, kind uint8) {
	if s == 0 || !standing(w) {
		return
	}
	def, mdef := b.defence(u, w)
	var base uint64
	if magic {
		base = uint64(u.st.INT) * 100 / (100 + mdef)
	} else {
		base = b.attack(u) * 100 / (100 + def)
	}
	if base == 0 {
		base = 1
	}
	h := base * s / 10000
	h = h * (10000 - b.cuts(w, magic)) / 10000
	if e, ok := w.effects[EffectBlock]; ok {
		blk := minU(uint64(w.st.DEF)*e.a/10000, h*uint64(b.ec.BlockShareCap)/10000)
		h -= blk
	}
	if h == 0 {
		h = 1
	}
	absorbed, damage := b.takeHit(w, h)
	w.lastHitBy = u
	flags := b.afterDamage(w)
	if magic {
		flags |= FlagMagic
	}
	e := ev(kind, u.side, u.slot, w.side, w.slot)
	e.Flags, e.Damage, e.Absorbed, e.VictimHPAfter = flags, damage, absorbed, w.hp
	b.push(e)
}

// areaFrom: the area effects of u's strike, centred on the victim v, in the specification's order.
func (b *fxBattle) areaFrom(u, v *fxUnit, magic bool) {
	own := b.team(v.side)
	away := -1 // one column further from the middle
	if v.side == 1 {
		away = 1
	}
	if e, ok := u.effects[EffectSplash]; ok {
		for _, w := range own {
			if fxNeighbours(w, v) {
				b.areaHit(u, w, e.a, magic, EventArea)
			}
		}
	}
	if e, ok := u.effects[EffectSweep]; ok {
		for _, w := range own {
			if w != v && w.x == v.x {
				b.areaHit(u, w, e.a, magic, EventArea)
			}
		}
	}
	if e, ok := u.effects[EffectRow]; ok {
		var line []*fxUnit
		for _, w := range own {
			if w != v && w.row == v.row && (w.x-v.x)*away > 0 {
				line = append(line, w)
			}
		}
		sort.SliceStable(line, func(i, j int) bool { return absInt(line[i].x-v.x) < absInt(line[j].x-v.x) })
		if len(line) > 0 {
			b.areaHit(u, line[0], e.a, magic, EventArea)
		}
		if len(line) > 1 {
			b.areaHit(u, line[1], e.b, magic, EventArea)
		}
	}
	if e, ok := u.effects[EffectCleave]; ok {
		for _, w := range own {
			if w.row == v.row && w.x == v.x+away {
				b.areaHit(u, w, e.a, magic, EventArea)
				break
			}
		}
	}
	if e, ok := u.effects[EffectChain]; ok && magic {
		nearest := func(from *fxUnit, skip ...*fxUnit) *fxUnit {
			var best *fxUnit
			for _, w := range own {
				if !standing(w) || containsUnit(skip, w) {
					continue
				}
				if best == nil || fxDistance(w, from) < fxDistance(best, from) {
					best = w
				}
			}
			return best
		}
		if first := nearest(v, v); first != nil {
			b.areaHit(u, first, e.a, magic, EventArea)
			if e.b > 0 {
				if second := nearest(first, v, first); second != nil {
					b.areaHit(u, second, e.b, magic, EventArea)
				}
			}
		}
	}
}

func containsUnit(list []*fxUnit, u *fxUnit) bool {
	for _, x := range list {
		if x == u {
			return true
		}
	}
	return false
}

// ─── a round ──────────────────────────────────────────────────────────────────────────────

// round plays round b.r. It reports true when a side fell at the round's start.
func (b *fxBattle) round(rs [32]byte) bool {
	R := b.r + 1
	for _, u := range b.units {
		u.lostLast, u.lostThis = u.lostThis, 0
	}

	// Round start: burns, decay and blasts; then regeneration, medics and cleanses.
	var front [2]int
	for side := uint8(0); side < 2; side++ {
		list := b.team(side)
		front[side] = list[0].x
		for _, u := range list[1:] {
			if (side == 0 && u.x > front[side]) || (side == 1 && u.x < front[side]) {
				front[side] = u.x
			}
		}
	}
	for _, u := range b.units {
		if !standing(u) {
			continue
		}
		enemy := other(u.side)
		if u.burn != nil && b.r <= u.burn.until {
			lost := b.takeOutside(u, u.burn.amount)
			flags := b.afterDamage(u)
			e := ev(EventBurn, u.burn.source.side, u.burn.source.slot, u.side, u.slot)
			e.Flags, e.Damage, e.VictimHPAfter = flags, lost, u.hp
			b.push(e)
		}
		if !standing(u) {
			continue
		}
		if w, d := b.strongest(b.team(enemy), EffectDecay, nil); w != nil {
			lost := b.takeOutside(u, u.startHP*d.a/10000)
			flags := b.afterDamage(u)
			e := ev(EventDecay, enemy, w.slot, u.side, u.slot)
			e.Flags, e.Damage, e.VictimHPAfter = flags, lost, u.hp
			b.push(e)
		}
		for reach := uint64(0); reach < 2; reach++ {
			if !standing(u) {
				break
			}
			w, d := b.strongest(b.team(enemy), EffectBlast, func(x eff) bool { return x.c == reach && x.b == uint64(R) })
			if w == nil || (reach == 0 && u.x != front[u.side]) {
				continue
			}
			lost := b.takeOutside(u, u.startHP*d.a/10000)
			flags := b.afterDamage(u)
			e := ev(EventBlast, enemy, w.slot, u.side, u.slot)
			e.Flags, e.Damage, e.VictimHPAfter = flags, lost, u.hp
			b.push(e)
		}
	}
	for _, u := range b.units {
		g, ok := u.effects[EffectRegeneration]
		if !ok || !standing(u) {
			continue
		}
		h := u.lostLast * g.a / 10000
		if g.b > 0 && fxShare(u) < g.b {
			h *= 2
		}
		if got := b.itemHeal(u, h); got > 0 {
			e := ev(EventRegeneration, u.side, u.slot, u.side, u.slot)
			e.Heal, e.Healed, e.VictimHPAfter = got, int8(u.slot), u.hp
			b.push(e)
		}
	}
	for side := uint8(0); side < 2; side++ {
		w, m := b.strongest(b.team(side), EffectMedic, nil)
		if w == nil {
			continue
		}
		p := fxLowestShare(b.team(side))
		if got := b.itemHeal(p, p.startHP*m.a/10000); got > 0 {
			e := ev(EventMedic, side, w.slot, side, p.slot)
			e.Heal, e.Healed, e.VictimHPAfter = got, int8(p.slot), p.hp
			b.push(e)
		}
	}
	for _, u := range b.units {
		c, ok := u.effects[EffectCleanse]
		if !ok || c.a == 0 || uint64(R)%c.a != 0 || !standing(u) {
			continue
		}
		var cleared uint32
		switch {
		case u.stunPending:
			u.stunPending = false
			cleared = FlagStun
		case u.slow != nil && b.r <= u.slow.until:
			u.slow = nil
			cleared = FlagSlow
		case u.burn != nil && b.r < u.burn.until:
			u.burn = nil
			cleared = FlagBurn
		}
		if cleared != 0 {
			e := ev(EventCleanse, u.side, u.slot, u.side, u.slot)
			e.Flags, e.VictimHPAfter = cleared, u.hp
			b.push(e)
		}
	}
	if !b.alive(0) || !b.alive(1) {
		return true
	}

	// The turn order, from each fighter's Speed this round.
	speeds := map[*fxUnit]uint64{}
	var order []*fxUnit
	for _, side := range []uint8{0, 1} {
		for _, u := range b.team(side) {
			up := u.bonus[BonusSPD]
			if e, ok := u.effects[EffectHaste]; ok {
				up += e.a
			}
			if w, e := b.strongest(b.team(u.side), EffectFormation, nil); w != nil {
				up += e.a
			}
			up = minU(up, uint64(b.ec.HasteCap))
			var down uint64
			if !u.has(EffectUnstoppable) {
				if u.slow != nil && b.r <= u.slow.until {
					down += u.slow.a * u.slow.stacks
				}
				if w, e := b.strongest(b.team(other(u.side)), EffectSlowAll, func(x eff) bool { return x.b == 0 || uint64(b.r) < x.b }); w != nil {
					down += e.a
				}
				down = minU(down, uint64(b.ec.SlowCap))
			}
			speeds[u] = uint64(u.f.Speed) * (10000 + up - down) / 10000
			order = append(order, u)
		}
	}
	sort.SliceStable(order, func(i, j int) bool { return compareFx(order[i], order[j], speeds) < 0 })

	var hits [2][MaxTeamSize]uint8
	for p, u := range order {
		if !standing(u) {
			continue
		}
		if !b.alive(other(u.side)) {
			break
		}
		if u.stunPending {
			u.stunPending = false
			u.lastStun = b.r
			e := ev(EventLostTurn, u.side, u.slot, u.side, u.slot)
			e.Flags, e.VictimHPAfter = FlagStun, u.hp
			b.push(e)
			continue
		}
		b.strike(u, p, 0, rs, &hits)
		if e, ok := u.effects[EffectExtraStrike]; ok && e.a > 0 && uint64(R)%e.a == 0 && standing(u) && b.alive(other(u.side)) {
			b.strike(u, p, 1, rs, &hits)
		}
	}
	return false
}

func compareFx(a, c *fxUnit, speeds map[*fxUnit]uint64) int {
	if sa, sc := speeds[a], speeds[c]; sa != sc {
		if sa > sc {
			return -1
		}
		return 1
	}
	if aShell, cShell := a.f.Skill == SkillShell, c.f.Skill == SkillShell; aShell != cShell {
		if aShell {
			return 1
		}
		return -1
	}
	if a.st.INT != c.st.INT {
		return int(c.st.INT) - int(a.st.INT)
	}
	if aSwift, cSwift := a.f.Skill == SkillSwift, c.f.Skill == SkillSwift; aSwift != cSwift {
		if aSwift {
			return -1
		}
		return 1
	}
	if a.side != c.side {
		return int(a.side) - int(c.side)
	}
	return int(a.slot) - int(c.slot)
}

// ─── a strike ─────────────────────────────────────────────────────────────────────────────

func (b *fxBattle) strike(u *fxUnit, p, k int, rs [32]byte, hits *[2][MaxTeamSize]uint8) {
	R := b.r + 1
	enemy := other(u.side)
	slot := func(j int) uint8 { return uint8(16 + 16*p + j) }
	pick := func(set0, set1 int) uint8 {
		if k == 0 {
			return slot(set0)
		}
		return slot(set1)
	}
	typeSlot, critSlot := uint8(2*p), uint8(2*p+1)
	kind := EventStrike
	if k == 1 {
		typeSlot, critSlot, kind = slot(4), slot(5), EventExtraStrike
	}

	// 1. Volley.
	if e, ok := u.effects[EffectVolley]; ok && e.b > 0 && uint64(R)%e.b == 0 {
		for _, w := range b.team(enemy) {
			b.areaHit(u, w, e.a, false, EventVolley)
		}
		return
	}

	// 2. Type, and silence.
	magic := strikeRoll(rs, typeSlot) < 10000*uint64(u.st.INT)/(uint64(u.st.ATK)+uint64(u.st.INT))
	if u.silence > 0 {
		magic = false
		u.silence--
	}

	// 3. Fizzle.
	if magic && b.fizzle[enemy] {
		b.fizzle[enemy] = false
		e := ev(EventFizzle, u.side, u.slot, enemy, NoSlot)
		e.Flags = FlagMagic
		b.push(e)
		return
	}

	// 4. The target: a taunt first, then the tactic.
	enemies := b.team(enemy)
	line := enemies[0].x
	for _, e := range enemies[1:] {
		if (u.side == 0 && e.x < line) || (u.side == 1 && e.x > line) {
			line = e.x
		}
	}
	behind := line + 1
	if u.side == 1 {
		behind = line - 1
	}
	var reachable []*fxUnit
	for _, e := range enemies {
		if magic || u.f.Range == RangeRanged || e.x == line || (u.f.Range == RangeReach && e.x == behind) {
			reachable = append(reachable, e)
		}
	}
	var t *fxUnit
	var flags uint32
	if magic {
		flags |= FlagMagic
	}
	for _, e := range reachable {
		if g, ok := e.effects[EffectTaunt]; ok && uint64(b.r) < g.a {
			t = e
			flags |= FlagTaunted
			break
		}
	}
	if t == nil {
		t = fxChooseTarget(u, reachable, b.team(u.side))
	}
	startShare := fxShare(t)

	// 5. Dodge.
	if dg, ok := t.effects[EffectDodge]; ok && !magic && !u.has(EffectTrueStrike) && strikeRoll(rs, pick(0, 6)) < minU(dg.a, uint64(b.ec.DodgeCap)) {
		t.dodgeBonus = dg.b
		e := ev(kind, u.side, u.slot, t.side, t.slot)
		e.Flags, e.VictimHPAfter = flags|FlagDodged, t.hp
		b.push(e)
		return
	}

	// 6. Damage.
	def, mdef := b.defence(u, t)
	var d uint64
	if magic {
		d = uint64(u.st.INT) * 100 / (100 + mdef)
	} else {
		d = b.attack(u) * 100 / (100 + def)
	}
	if d == 0 {
		d = 1
	}
	elem := elementMod(u.st.Element, t.st.Element)
	if e, ok := u.effects[EffectElementTune]; ok && e.a == uint64(u.st.Element) {
		if elem == 115 {
			elem = e.b
		} else if elem == 85 {
			elem = e.c
		}
	}
	if ((u.f.Skill == SkillSage && magic) || u.has(EffectElementFloor)) && elem < 100 {
		elem = 100
	}
	d = d * elem / 100
	if !magic && u.f.Range == RangeRanged && t.x != line {
		d = d * uint64(b.tc.LongShotPct) / 100
		flags |= FlagLongShot
	}
	lowHP := u.startHP > 0 && fxShare(u) < uint64(b.sc.FuryHPThreshold)
	if u.f.Skill == SkillFury && (lowHP || u.rallied) {
		d = d * uint64(b.sc.FuryDmgMult) / 100
		flags |= FlagFury
	}
	if suitsTactic(u.f.Temperament, u.f.Tactic) {
		d = d * uint64(b.tc.TemperamentPct) / 100
		flags |= FlagTemperament
	}
	combo := hits[u.side][t.slot]
	if combo > 0 {
		d = d * (100 + uint64(b.tc.ComboStepPct)*uint64(combo)) / 100
	}
	if t.mark != nil && t.mark.side == u.side && t.mark != u {
		d = d * uint64(b.tc.ExposePct) / 100
		t.mark = nil
		flags |= FlagExposed
	}

	var swiftNeighbours uint64
	for _, n := range b.neighboursOf(u) {
		if n.f.Skill == SkillSwift {
			swiftNeighbours++
		}
	}
	chance := 500 + uint64(b.tc.TailwindBps)*swiftNeighbours + 25*uint64(u.st.INT) + u.bonus[BonusCritChance]
	if u.f.Skill == SkillSwift {
		chance += uint64(b.sc.SwiftCritBonus)
	}
	critCap := uint64(3000)
	if u.f.Skill == SkillCunning {
		critCap = uint64(b.sc.CunningCritCap)
	}
	ex, executes := u.effects[EffectExecute]
	executing := executes && startShare < ex.b
	crit := strikeRoll(rs, critSlot) < minU(chance, critCap) || (executing && ex.c == 1)
	if crit {
		power := uint64(0)
		if e, ok := u.effects[EffectCritPower]; ok {
			power = e.a
		}
		d = d * (15000 + power) / 10000
		flags |= FlagCrit
	}

	// The strike bonus, a signed sum.
	bonus := int64(u.bonus[BonusStrike])
	if executing {
		flags |= FlagExecute
		if ex.c == 0 {
			bonus += int64(ex.a)
		}
	}
	stun, stuns := u.effects[EffectStun]
	if stuns && t.stunPending {
		bonus += int64(stun.b)
	}
	bonus += int64(u.dodgeBonus)
	u.dodgeBonus = 0
	if e, ok := u.effects[EffectUnstoppable]; ok {
		bonus -= int64(e.a)
	}
	if b.oneOnOne && u.bonus[BonusDuelStrike] > 0 {
		bonus += int64(u.bonus[BonusDuelStrike])
		flags |= FlagDuelBonus
	}
	if bonus != 0 {
		m := 10000 + bonus
		if m < 0 {
			m = 0
		}
		d = d * uint64(m) / 10000
	}

	// The target's cuts, then its block.
	d = d * (10000 - b.cuts(t, magic)) / 10000
	if e, ok := t.effects[EffectBlock]; ok {
		blk := uint64(t.st.DEF) * e.a / 10000
		if e.b > 0 && strikeRoll(rs, pick(3, 9)) < e.b {
			blk *= 2
			flags |= FlagBlockDoubled
		}
		d -= minU(blk, d*uint64(b.ec.BlockShareCap)/10000)
	}
	if d == 0 {
		d = 1
	}

	// 7. Bookkeeping.
	hits[u.side][t.slot] = combo + 1
	if crit && u.f.Skill == SkillCunning {
		t.mark = u
	}
	ownEv := ev(kind, u.side, u.slot, t.side, t.slot)
	ownEv.Flags, ownEv.ElementMult, ownEv.Combo = flags, elem, combo
	ownIdx := len(b.log)
	b.push(ownEv)
	own := func() *EffectEvent { return &b.log[ownIdx] }

	// 8. Twin: two hits of a share each.
	parts := []uint64{d}
	twin, twins := u.effects[EffectTwin]
	if twins {
		half := d * twin.a / 10000
		if half == 0 {
			half = 1
		}
		parts = []uint64{half, half}
	}
	var dealt uint64
	v := t
	for _, part := range parts {
		if !standing(t) {
			break
		}
		h := part
		// 9. A guardian's share, then the guard, then a whole reflection.
		var guardian *fxUnit
		for _, g := range b.units {
			if g.side == t.side && standing(g) && fxNeighbours(g, t) && g.has(EffectGuardian) {
				guardian = g
				break
			}
		}
		if guardian != nil {
			link := guardian.effects[EffectGuardian]
			if taken := h * link.a / 10000; taken > 0 {
				h -= taken
				// The guardian takes its share cut by its own b, with none of its other cuts.
				absorbed, damage := b.takeHit(guardian, taken*(10000-link.b)/10000)
				guardian.lastHitBy = u
				gFlags := b.afterDamage(guardian)
				e := ev(EventGuardian, u.side, u.slot, t.side, guardian.slot)
				e.Target, e.Flags, e.Damage, e.Absorbed, e.VictimHPAfter = t.slot, gFlags, damage, absorbed, guardian.hp
				b.push(e)
			}
		}
		v = t
		if t.hp+t.shield <= h {
			for _, g := range b.units {
				if g != t && g.side == t.side && standing(g) && g.f.Skill == SkillTank && !g.guarded && fxNeighbours(g, t) {
					g.guarded = true
					v = g
					own().Flags |= FlagGuarded
					break
				}
			}
		}
		if m, ok := v.effects[EffectSpellMirror]; ok && magic && m.b == 1 && !v.mirrorUsed {
			v.mirrorUsed = true
			own().Victim, own().VictimHPAfter = v.slot, v.hp
			lost := b.takeOutside(u, h)
			rFlags := b.afterDamage(u)
			e := ev(EventReflect, v.side, v.slot, u.side, u.slot)
			e.Flags, e.Damage, e.VictimHPAfter = rFlags, lost, u.hp
			b.push(e)
			return
		}

		// 10. The hit, and Lifelink.
		absorbed, damage := b.takeHit(v, h)
		v.lastHitBy = u
		own().Damage += damage
		own().Absorbed += absorbed
		dealt += h
		if u.f.Skill == SkillBloodlust && !magic {
			if heal := h * uint64(b.sc.BloodlustBps) / 10000; heal > 0 {
				healed := fxLowestShare(append([]*fxUnit{u}, b.neighboursOf(u)...))
				heal = heal * (10000 - b.healCut(healed)) / 10000
				healed.hp = minU(healed.hp+heal, healed.startHP)
				own().Heal += heal
				own().Healed = int8(healed.slot)
			}
		}

		// 11. Saves.
		own().Flags |= b.afterDamage(v)
		own().Victim, own().VictimHPAfter = v.slot, v.hp

		if twins {
			if got := b.itemHeal(u, h*twin.b/10000); got > 0 {
				e := ev(EventLifesteal, u.side, u.slot, u.side, u.slot)
				e.Heal, e.Healed, e.VictimHPAfter = got, int8(u.slot), u.hp
				b.push(e)
			}
		}
	}
	if dealt == 0 {
		return
	}

	// 12. On hit, in order.
	if e, ok := u.effects[EffectLifesteal]; ok && (e.b == 2 || (e.b == 1) == magic) {
		if got := b.itemHeal(u, dealt*minU(e.a, uint64(b.ec.LifestealCap))/10000); got > 0 {
			l := ev(EventLifesteal, u.side, u.slot, u.side, u.slot)
			l.Heal, l.Healed, l.VictimHPAfter = got, int8(u.slot), u.hp
			b.push(l)
		}
	}

	_, wardedSilence := v.effects[EffectMagicWard]
	wardedSilence = wardedSilence && v.effects[EffectMagicWard].b == 1
	if standing(v) {
		chanceStun := uint64(0)
		if stuns {
			chanceStun = stun.a
		}
		if k == 1 {
			if e, ok := u.effects[EffectExtraStrike]; ok && e.b > chanceStun {
				chanceStun = e.b
			}
		}
		guard, guarded := v.effects[EffectStunGuard]
		stunGuarded := (guarded && uint64(b.r) < guard.a) || v.has(EffectUnstoppable)
		if chanceStun > 0 && !v.stunPending && !stunGuarded && b.r-v.lastStun >= int(b.ec.StunGapRounds) &&
			strikeRoll(rs, pick(1, 7)) < minU(chanceStun, uint64(b.ec.StunCap)) {
			v.stunPending = true
			own().Flags |= FlagStun
			if stuns && stun.c == 1 && !wardedSilence {
				if v.silence < 1 {
					v.silence = 1
				}
				own().Flags |= FlagSilence
			}
		}
		if e, ok := u.effects[EffectSilence]; ok && !wardedSilence && strikeRoll(rs, pick(2, 8)) < minU(e.a, uint64(b.ec.SilenceCap)) {
			if v.silence < e.b {
				v.silence = e.b
			}
			own().Flags |= FlagSilence
		}
		if e, ok := u.effects[EffectSlow]; ok && e.b > 0 && !v.has(EffectUnstoppable) {
			if v.slow != nil && v.slow.source == u && b.r <= v.slow.until {
				v.slow.stacks = minU(v.slow.stacks+1, e.b)
			} else {
				v.slow = &stackState{source: u, a: e.a, most: e.b, stacks: 1}
			}
			v.slow.until = b.r + int(b.ec.SlowRounds)
			own().Flags |= FlagSlow
		}
		if e, ok := u.effects[EffectArmourBreak]; ok && e.b > 0 {
			if v.brk != nil && v.brk.source == u && b.r <= v.brk.until {
				v.brk.stacks = minU(v.brk.stacks+1, e.b)
			} else {
				v.brk = &stackState{source: u, a: e.a, c: e.c, most: e.b, stacks: 1}
			}
			v.brk.until = b.r + int(b.ec.BreakRounds)
			own().Flags |= FlagArmourBreak
		}
		if e, ok := u.effects[EffectBurn]; ok {
			if amount := dealt * e.a / 10000; amount > 0 {
				v.burn = &burnState{amount: amount, until: b.r + int(b.ec.BurnRounds), source: u}
				own().Flags |= FlagBurn
			}
		}
		if e, ok := u.effects[EffectHealCut]; ok {
			v.healCutBps, v.healCutUntil = e.a, b.r+int(b.ec.HealCutRounds)
			v.shield -= v.shield * e.b / 10000
			own().Flags |= FlagHealCut
		}
	}

	if !magic && standing(u) {
		if e, ok := v.effects[EffectThorns]; ok {
			lost := b.takeOutside(u, dealt*minU(e.a, uint64(b.ec.ThornsCap))/10000)
			tFlags := b.afterDamage(u)
			th := ev(EventThorns, v.side, v.slot, u.side, u.slot)
			th.Flags, th.Damage, th.VictimHPAfter = tFlags, lost, u.hp
			b.push(th)
		}
		if v.standBurn > 0 && standing(u) {
			if amount := dealt * v.standBurn / 10000; amount > 0 {
				u.burn = &burnState{amount: amount, until: b.r + int(b.ec.BurnRounds), source: v}
			}
		}
	}
	if magic && standing(u) {
		if e, ok := v.effects[EffectSpellMirror]; ok && e.a > 0 {
			lost := b.takeOutside(u, dealt*minU(e.a, uint64(b.ec.MirrorCap))/10000)
			mFlags := b.afterDamage(u)
			mi := ev(EventSpellMirror, v.side, v.slot, u.side, u.slot)
			mi.Flags, mi.Damage, mi.VictimHPAfter = mFlags, lost, u.hp
			b.push(mi)
		}
	}

	b.areaFrom(u, v, magic)
}

func fxChooseTarget(u *fxUnit, reach, own []*fxUnit) *fxUnit {
	switch u.f.Tactic {
	case TacticBreaker:
		best := reach[0]
		for _, e := range reach[1:] {
			if e.st.INT > best.st.INT {
				best = e
			}
		}
		return best
	case TacticHunter:
		var prey []*fxUnit
		for _, e := range reach {
			if elementMod(u.st.Element, e.st.Element) == 115 {
				prey = append(prey, e)
			}
		}
		if len(prey) > 0 {
			return fxLowestShare(prey)
		}
		return fxLowestShare(reach)
	case TacticBodyguard:
		hitter := fxLowestShare(own).lastHitBy
		for _, e := range reach {
			if e == hitter {
				return e
			}
		}
		return fxLowestShare(reach)
	default:
		return fxLowestShare(reach)
	}
}
