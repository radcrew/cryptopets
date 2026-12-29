export type { Attrs } from './dna';
export {
    assertAttributesPet,
    type AttributesConfig,
    type AttributesPet,
    attributesTier,
    bondAfterBattle,
    DEFAULT_ATTRIBUTES_CONFIG,
    isLoyal,
    POTENTIAL_PAIR,
    RANGE_PAIR,
    rangeFromDna,
    resolveAttributes,
    type ResolvedAttributes,
    TEMPERAMENT_PAIR,
    TEMPERAMENTS,
    temperamentFromDna,
} from './attrs';
export { applyBonus, type AttrBonus, bonusFromEquipment, NO_BONUS, sumBonuses } from './equipment';
export { digitPair, elementMod, extract, toUint16 } from './dna';
export { roundSeed, strikeRoll } from './rng';
export {
    DEFAULT_SKILL_CONFIG,
    NO_SKILL,
    SKILL_BLOODLUST,
    SKILL_CUNNING,
    SKILL_FURY,
    SKILL_REBIRTH,
    SKILL_SAGE,
    SKILL_SHELL,
    SKILL_SWIFT,
    SKILL_TANK,
    type SkillConfig,
} from './skills';
export type { StrikeOutcome } from './strike';
export { addHeal, strike } from './strike';
export {
    type DuelSpeeds,
    MAX_ROUNDS,
    simulate,
    simulateAttrs,
    type SimOutcome,
    type SimResult,
    type StrikeLogEntry,
} from './sim';
export {
    DEFAULT_TEAM_CONFIG,
    MAX_TEAM_SIZE,
    type Range,
    type Side,
    simulateTeam,
    SQUAD_SIZE,
    type Tactic,
    type TeamConfig,
    type TeamFighter,
    type TeamOutcome,
    type TeamResult,
    type TeamStrikeLogEntry,
    type Temperament,
    type TurnOrder,
} from './team';
export {
    assertEffects,
    assertItemEffect,
    BONUS_KINDS,
    DEFAULT_EFFECT_CONFIG,
    EFFECT_CONFIG_FIELDS,
    EFFECT_KINDS,
    type EffectConfig,
    type EffectEvent,
    type EffectFighter,
    type EffectsOutcome,
    EFFECTS_TEAM_CONFIG,
    EVENT_FLAGS,
    EVENT_KINDS,
    type ItemEffect,
    MAX_BONUS_KIND,
    MAX_EFFECT_KIND,
    NO_SLOT,
    simulateEffects,
} from './effects';
export {
    applyDecayShift,
    applyXp,
    BASE_XP_LOSS,
    BASE_XP_WIN,
    calcXp,
    DEFAULT_MAX_LEVEL,
    type LevelState,
    type LevelStateUpdate,
    MAX_DECAY_SHIFT,
    MAX_SAME_OPPONENT_STREAK,
    type OpponentHistory,
    type OpponentHistoryUpdate,
    recordBattleOpponent,
    XP_PER_LEVEL_MULTIPLIER,
} from './xp';
export {
    encodeSimOutcome,
    decodeSimOutcome,
    type SimOutcomeWire,
    type StrikeLogEntryWire,
} from './wire';
