/**
 * Gearing a pet (roadmap section 4).
 *
 * Three slots are always drawn, filled or not: an empty slot is information, and
 * rendering only what is equipped makes a bare pet look like a pet with no slots.
 *
 * The choices per slot come from the bag rather than a second query, and the filter is
 * the part worth pinning: a consumable, a slotless item and a spent stack all have to
 * stay out, or the player is offered something the contract will reject.
 *
 * `@shared/core` is stubbed — its barrel drags the Solana runtime into jest.
 */

import React from 'react';
import { TouchableOpacity } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

const gear = (over: Record<string, unknown> = {}) => ({
    itemType: '10',
    key: 'rusty_dagger',
    category: 'equipment',
    slot: 0,
    rarity: 1,
    effect: { kind: 'stat_bonus', hp: 0, atk: 4, def: 0, int: 0, mdef: 0 },
    name: 'Rusty Dagger',
    description: 'A dagger.',
    ...over,
});

/** A Pulse Armory item: what the same-effect rule is about. */
const armory = (itemType: string, name: string, slot: number, effect: string) =>
    gear({
        itemType,
        key: name.toLowerCase().replace(/ /g, '_'),
        slot,
        rarity: 3,
        name,
        effect: { kind: 'armory', effect, a: 1000, b: 0, c: 0, bonus: 'none', amount: 0 },
    });

const mockState = {
    entries: [] as { item: ReturnType<typeof gear>; quantity: string }[],
    bySlot: new Map<number, { slot: number; item: ReturnType<typeof gear> }>(),
    slotsLoading: false,
    canEquip: true,
    isConnected: true,
    /** The equip transaction's phase, moved by a case to play its receipt arriving. */
    equipPhase: 'idle',
};

const mockEquip = jest.fn();
const mockUnequip = jest.fn();
const mockNotify = jest.fn();
/** Which pet the slots are read for; the whole point of following the route param. */
const mockEquipmentPetId = jest.fn();

/**
 * A marker rather than null, so the bag can be asserted to draw item art. Nulling it
 * would let the art vanish again unnoticed, which is how the gallery shipped without
 * pet avatars for the whole project.
 */
jest.mock('../src/components/ItemArt', () => {
    const { Text: RNText } = jest.requireActual('react-native');
    const React_ = jest.requireActual('react');
    return ({ item }: { item: { itemType: string } }) =>
        React_.createElement(RNText, null, `[item-art:${item.itemType}]`);
});

jest.mock('../src/components/PetArt', () => () => null);

/**
 * Pass-through here: these suites are about what the screen draws once the session
 * exists. The gate has its own suite, so re-exercising it five times would only make
 * every fixture carry auth state it does not use.
 */
jest.mock('../src/components/SessionGate', () => {
    const React_ = jest.requireActual('react');
    return ({ children }: { children: React.ReactNode }) =>
        React_.createElement(React_.Fragment, null, children);
});

jest.mock('@shared/core', () => ({
    // `PetPicker` shows the selected pet's stats inline now, so anything rendering a picker
    // reaches these. Real rather than stubbed: they are pure and dependency-free, and what a
    // pet reads here has to be what it reads on the card and on the web app.
    ...jest.requireActual('../../shared/src/utils/ethereum/petCard'),
    ...jest.requireActual('../../shared/src/utils/pets/kindName'),
    ...jest.requireActual('../../shared/src/utils/pets/skills'),
    ...jest.requireActual('../../shared/src/utils/pets/cosmetics'),
    // Real: the rule is what is under test, and it must be the one the web and the backend use.
    sameEffectWorn: jest.requireActual('../../shared/src/types/item').sameEffectWorn,
    SLOT: { weapon: 0, armor: 1, trinket: 2 },
    useChainCapabilities: () => ({
        activeKind: 'ethereum',
        isConnected: mockState.isConnected,
    }),
    usePetList: () => ({
        // `dna` and `rarity` are not decoration: the picker now renders the selected pet's
        // stats, and those are derived from `dna`. Without it the real helper is handed
        // `undefined % 10000n`, which throws rather than returning a wrong number.
        pets: [{ id: '1', name: 'Rex', level: 2, dna: 0n, rarity: 1 }],
    }),
    useInventory: () => ({ entries: mockState.entries, refetch: jest.fn() }),
    usePetEquipment: (opts: { petId: string | null }) => {
        mockEquipmentPetId(opts.petId);
        return {
            equipped: [...mockState.bySlot.values()],
            bySlot: mockState.bySlot,
            isLoading: mockState.slotsLoading,
            isSuccess: true,
            error: null,
            refetch: jest.fn(),
        };
    },
    useEquipItem: () => ({
        canEquip: mockState.canEquip,
        equip: mockEquip,
        unequip: mockUnequip,
        equipLifecycle: { error: null, phase: mockState.equipPhase, reset: jest.fn() },
        unequipLifecycle: { error: null, phase: 'idle', reset: jest.fn() },
        isPending: false,
    }),
    getRarityColor: () => '#ffffff',
    getItemRarityColor: () => '#ffffff',
    describeItemEffect: () => '+4 ATK',
}));

jest.mock('../src/hooks/useNotifyError', () => ({ useNotifyError: () => mockNotify }));
jest.mock('../src/hooks/useTxErrorToast', () => ({ useTxErrorToast: () => {} }));
const mockRouteParams: { petId?: string } = { petId: '1' };
jest.mock('@react-navigation/native', () => ({ useRoute: () => ({ params: mockRouteParams }) }));

import EquipScreen from '../src/screens/EquipScreen';

import { allText, type Tree } from './support/harness';

/** Every string on screen. The walk itself lives in the shared harness. */
const textOf = (tree: Tree) => allText(tree, ' | ');

const render = async () => {
    let tree!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(() => {
        tree = ReactTestRenderer.create(<EquipScreen />);
    });
    return tree;
};


const press = async (tree: ReactTestRenderer.ReactTestRenderer, label: string) => {
    const node = tree.root
        .findAllByType(TouchableOpacity)
        .find((n) => n.props.accessibilityLabel === label);
    await ReactTestRenderer.act(async () => node!.props.onPress());
};

const labels = (tree: ReactTestRenderer.ReactTestRenderer): unknown[] =>
    tree.root.findAllByType(TouchableOpacity).map((n) => n.props.accessibilityLabel);

beforeEach(() => {
    mockState.entries = [{ item: gear(), quantity: '1' }];
    mockState.bySlot = new Map();
    mockState.slotsLoading = false;
    mockState.canEquip = true;
    mockState.isConnected = true;
    mockState.equipPhase = 'idle';
    mockRouteParams.petId = '1';
    mockEquipmentPetId.mockClear();
    jest.clearAllMocks();
});

describe('slots', () => {
    it('draws all three whether filled or not', async () => {
        const tree = await render();
        const rendered = textOf(tree);
        expect(rendered).toContain('Weapon');
        expect(rendered).toContain('Armor');
        expect(rendered).toContain('Trinket');
    });

    it('offers removal for a filled slot and nothing to equip into it', async () => {
        mockState.bySlot = new Map([[0, { slot: 0, item: gear() }]]);
        const tree = await render();
        expect(labels(tree)).toContain('Unequip Weapon');
        expect(labels(tree)).not.toContain('Equip Weapon');
    });

    it('draws art for both a worn item and the choices offered', async () => {
        mockState.bySlot = new Map([[0, { slot: 0, item: gear({ itemType: '10' }) }]]);
        mockState.entries = [{ item: gear({ itemType: '11', slot: 1, name: 'Hide Vest' }), quantity: '1' }];
        const tree = await render();

        expect(textOf(tree)).toContain('[item-art:10]'); // worn
        expect(textOf(tree)).toContain('[item-art:11]'); // offered
    });

    it('says an empty slot has nothing that fits, distinct from having no slot', async () => {
        mockState.entries = [];
        const tree = await render();
        expect(textOf(tree)).toContain('nothing in the bag fits this slot');
    });
});

describe('what can go in a slot', () => {
    it('keeps consumables and slotless items out', async () => {
        mockState.entries = [
            { item: gear(), quantity: '1' },
            { item: gear({ itemType: '11', name: 'Potion', category: 'consumable', slot: null }), quantity: '5' },
            { item: gear({ itemType: '12', name: 'Badge', category: 'collectible', slot: null }), quantity: '1' },
        ];
        const tree = await render();
        expect(labels(tree)).toContain('Choose Rusty Dagger');
        expect(labels(tree)).not.toContain('Choose Potion');
        expect(labels(tree)).not.toContain('Choose Badge');
    });

    it('keeps a spent stack out, since zero is written rather than deleted', async () => {
        mockState.entries = [{ item: gear(), quantity: '0' }];
        const tree = await render();
        expect(labels(tree)).not.toContain('Choose Rusty Dagger');
        expect(textOf(tree)).toContain('nothing in the bag fits this slot');
    });
});

describe('committing', () => {
    it('equips the chosen item into its slot', async () => {
        const tree = await render();
        await press(tree, 'Choose Rusty Dagger');
        await press(tree, 'Equip Weapon');
        expect(mockEquip).toHaveBeenCalledWith(0, '10');
    });

    it('unequips by slot', async () => {
        mockState.bySlot = new Map([[0, { slot: 0, item: gear() }]]);
        const tree = await render();
        await press(tree, 'Unequip Weapon');
        expect(mockUnequip).toHaveBeenCalledWith(0);
    });

    it('refuses while disconnected rather than sending a call that cannot be signed', async () => {
        mockState.isConnected = false;
        const tree = await render();
        await press(tree, 'Choose Rusty Dagger');
        await press(tree, 'Equip Weapon');
        expect(mockEquip).not.toHaveBeenCalled();
        expect(mockNotify).toHaveBeenCalledWith(
            'Connect your wallet first',
            undefined,
            'equip-validation',
        );
    });

    it('follows a second pet arriving from another card', async () => {
        // Navigating to a screen already on the stack reuses the mounted instance, so a
        // `useState` initializer never sees the new pet. Battle had the same bug with
        // worse reach, because a tab never unmounts at all.
        const tree = await render();
        mockRouteParams.petId = '2';
        await ReactTestRenderer.act(async () => {
            tree.update(<EquipScreen />);
        });

        // The slots are read for pet 2 now. Asserting the argument rather than the
        // rendering is what makes this fail when the param is ignored: the screen looks
        // identical either way, it just describes the wrong pet.
        expect(mockEquipmentPetId).toHaveBeenLastCalledWith('2');
    });

    it('says why on a chain with no item contract, rather than showing a dead button', async () => {
        mockState.canEquip = false;
        const tree = await render();
        expect(textOf(tree)).toContain('no item contract');
    });
});

describe('Pulse Armory gear', () => {
    it('offers an item whose effect another slot holds disabled, naming the item worn', async () => {
        mockState.bySlot = new Map([[1, { slot: 1, item: armory('1201', 'Leech Mail', 1, 'lifesteal') }]]);
        mockState.entries = [
            { item: armory('1101', 'Leech Fang', 0, 'lifesteal'), quantity: '1' },
            { item: armory('1103', 'Chainspark Rod', 0, 'chain'), quantity: '1' },
        ];
        const tree = await render();
        expect(textOf(tree)).toContain('Same effect as Leech Mail');
        const chip = (name: string) =>
            tree.root.findAllByType(TouchableOpacity).find((n) => n.props.accessibilityLabel === `Choose ${name}`)!;
        expect(chip('Leech Fang').props.disabled).toBe(true);
        expect(chip('Chainspark Rod').props.disabled).toBe(false);
    });

    it('shows a confirmed equip in its slot at once, before the indexer has it', async () => {
        mockEquip.mockResolvedValue(undefined);
        mockState.entries = [{ item: armory('1103', 'Chainspark Rod', 0, 'chain'), quantity: '1' }];
        const tree = await render();
        await press(tree, 'Choose Chainspark Rod');
        await press(tree, 'Equip Weapon');
        expect(mockEquip).toHaveBeenCalledWith(0, '1103');

        // The receipt arrives; the indexed gear (`bySlot`) still has nothing.
        mockState.equipPhase = 'success';
        await ReactTestRenderer.act(async () => tree.update(<EquipScreen />));
        expect(labels(tree)).toContain('Unequip Weapon');
        expect(labels(tree)).not.toContain('Equip Weapon');
        // Gone, so its poll for the indexed gear stops with the test rather than holding jest open.
        await ReactTestRenderer.act(async () => tree.unmount());
    });
});
