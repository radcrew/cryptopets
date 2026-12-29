import { describe, expect, it } from 'vitest';

import { EFFECT_KINDS } from '@cryptopets/protocol';

import {
    armoryEffectName,
    armoryItemEffect,
    type ArmoryEffect,
    describeItemEffect,
    explainItem,
    itemStats,
    type ItemDefinition,
    parseItemEffect,
    sameEffectWorn,
} from '../../src/types/item';

const item = (over: Partial<ItemDefinition>): ItemDefinition => ({
    itemType: '1',
    key: 'iron_fang',
    category: 'equipment',
    slot: 0,
    rarity: 1,
    effect: null,
    name: 'Iron Fang',
    description: 'A blunt starter blade.',
    ...over,
});

const bonus = (over: Partial<{ hp: number; atk: number; def: number; int: number; mdef: number }>) =>
    ({ kind: 'stat_bonus', hp: 0, atk: 0, def: 0, int: 0, mdef: 0, ...over }) as const;

describe('itemStats', () => {
    it('returns one entry per non-zero stat, abbreviated', () => {
        expect(itemStats(bonus({ hp: 30, def: 10 }))).toEqual([
            { label: 'HP', value: 30 },
            { label: 'DEF', value: 10 },
        ]);
    });

    // A weapon should not advertise "+0 DEF" just because the field exists.
    it('drops zero stats', () => {
        expect(itemStats(bonus({ atk: 4 }))).toEqual([{ label: 'ATK', value: 4 }]);
    });

    it('keeps the game\'s stat order rather than the order they were set', () => {
        expect(itemStats(bonus({ mdef: 8, int: 12 })).map((s) => s.label)).toEqual(['INT', 'MDEF']);
    });

    it('treats granted XP as a stat, since it is the number that matters', () => {
        expect(itemStats({ kind: 'grant_xp', amount: 50 })).toEqual([{ label: 'XP', value: 50 }]);
    });

    // A real effect with no number. Inventing one to fill the chip row would be worse than
    // the empty row; the sentence behind the "?" is where it gets described.
    it('returns nothing for an effect with no number', () => {
        expect(itemStats({ kind: 'clear_battle_cooldown' })).toEqual([]);
        expect(itemStats(null)).toEqual([]);
    });

    // Structure and wording are separate questions, and a card that split the sentence would
    // be depending on a comma.
    it('is derived independently of the sentence form', () => {
        const effect = bonus({ hp: 12, def: 4 });
        expect(describeItemEffect(effect)).toBe('+12 HP, +4 DEF');
        expect(itemStats(effect)).toHaveLength(2);
    });
});

describe('explainItem', () => {
    it('says where gear goes and that the bonus lasts', () => {
        const text = explainItem(item({ effect: bonus({ atk: 4 }), slot: 0 }));
        expect(text).toContain('+4 ATK');
        expect(text).toContain('weapon slot');
        expect(text).toContain('unequip');
    });

    it('joins several bonuses readably', () => {
        expect(explainItem(item({ effect: bonus({ hp: 45, def: 16, mdef: 6 }) })))
            .toContain('+45 HP, +16 DEF and +6 MDEF');
    });

    // The question the chip cannot answer: does using this destroy it?
    it('says a consumable is burned', () => {
        expect(explainItem(item({ category: 'consumable', slot: null, effect: { kind: 'grant_xp', amount: 200 } })))
            .toContain('Consumed on use');
        expect(explainItem(item({ category: 'consumable', slot: null, effect: { kind: 'clear_battle_cooldown' } })))
            .toContain('Consumed on use');
    });

    // `effect: null` alone cannot tell these apart, which is why this takes the whole item.
    it('distinguishes a material from a collectible', () => {
        expect(explainItem(item({ category: 'material', slot: null }))).toContain('crafting');
        expect(explainItem(item({ category: 'collectible', slot: null }))).toContain('no effect in battle');
    });

    it('always answers, so the tooltip is never empty', () => {
        for (const category of ['equipment', 'consumable', 'collectible', 'material'] as const) {
            expect(explainItem(item({ category, slot: null })).length).toBeGreaterThan(20);
        }
    });
});

/** A Pulse Armory effect (ruleset layout 5), as the API sends it and the ruleset numbers it. */
describe('armory effects', () => {
    const THORNS: ArmoryEffect = { kind: 'armory', effect: 'thorns', a: 1500, b: 0, c: 0, bonus: 'def', amount: 300 };

    it('parses from the API and numbers like the ruleset row', () => {
        expect(parseItemEffect(JSON.stringify(THORNS))).toEqual(THORNS);
        expect(armoryItemEffect(THORNS)).toEqual({ kind: EFFECT_KINDS.thorns, a: 1500, b: 0, c: 0, bonusKind: 5, bonus: 300 });
    });

    it('reads an unknown name or an out-of-range number as no effect, rather than failing the bag', () => {
        expect(parseItemEffect(JSON.stringify({ ...THORNS, effect: 'teleport' }))).toBeNull();
        expect(parseItemEffect(JSON.stringify({ ...THORNS, amount: -1 }))).toBeNull();
        expect(parseItemEffect(JSON.stringify({ ...THORNS, effect: 'healCut', a: 20000 }))).toBeNull();
    });

    it('names the effect for a tag, leaves its numbers to the description, and explains the rule against doubling up', () => {
        const coat = item({ slot: 1, effect: THORNS, description: 'Returns 15% of the physical damage it takes.' });
        expect(itemStats(THORNS)).toEqual([]);
        expect(describeItemEffect(THORNS)).toBe('Thorns');
        expect(armoryEffectName('armourBreak')).toBe('Armour break');
        expect(armoryEffectName('twin')).toBe('Twin strike');
        expect(explainItem(coat)).toMatch(/^Equipped to a pet's armor slot. Returns 15%/);
        expect(explainItem(coat)).toMatch(/two items with the same effect/);
    });
});

describe('sameEffectWorn', () => {
    const armoryItem = (itemType: string, slot: number, effect: ArmoryEffect['effect']) =>
        item({ itemType, slot, name: `Item ${itemType}`, effect: { kind: 'armory', effect, a: 1000, b: 2, c: 0, bonus: 'none', amount: 0 } });

    it('finds an item of the same effect worn in another slot, and nothing else', () => {
        const fang = armoryItem('1110', 0, 'lifesteal');
        const charm = armoryItem('1310', 2, 'lifesteal');
        const bell = armoryItem('1311', 2, 'thorns');
        expect(sameEffectWorn(charm, [fang])).toBe(fang);
        expect(sameEffectWorn(bell, [fang])).toBeNull();
        // Plain stat gear never clashes, with anything.
        expect(sameEffectWorn(item({ effect: { kind: 'stat_bonus', hp: 0, atk: 4, def: 0, int: 0, mdef: 0 } }), [fang])).toBeNull();
    });
});
