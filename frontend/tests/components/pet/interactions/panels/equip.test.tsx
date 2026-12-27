import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const useChainCapabilities = vi.fn();
const useEquipItem = vi.fn();
const useInventory = vi.fn();
const usePetEquipment = vi.fn();
const usePetList = vi.fn();

vi.mock('@shared/core', async () => ({
    useChainCapabilities: () => useChainCapabilities(),
    useEquipItem: (opts: unknown) => useEquipItem(opts),
    useInventory: (opts: unknown) => useInventory(opts),
    usePetEquipment: (opts: unknown) => usePetEquipment(opts),
    usePetList: () => usePetList(),
    petKindName: () => 'Ember',
    getRarityColor: () => '#FFD700',
    getItemRarityColor: () => '#FFD700',
    getItemRarityName: () => 'Rare',
    // The real slot indices: the panel draws one row per slot and the mapping to
    // weapon/armor/trinket is what ItemCore enforces.
    SLOT: { weapon: 0, armor: 1, trinket: 2 },
    describeItemEffect: (effect: { atk?: number } | null) => (effect ? `+${effect.atk} ATK` : null),
    getPetAvatar: () => '🐾',
    petArtUrl: () => null,
    // The worn item's picture in its slot; no image service in tests.
    itemArtUrl: () => null,
    itemFallbackArtUrl: () => null,
    // The real rule, from its own module: which held item would wear a second of one effect.
    sameEffectWorn: (await import('../../../../../../shared/src/types/item')).sameEffectWorn,
}));

vi.mock('@hooks/useErrorAlert', () => ({ useErrorAlert: vi.fn() }));

import EquipPanel from '@components/pet/interactions/panels/equip';

const BLADE = {
    itemType: '1',
    key: 'iron_fang',
    category: 'equipment',
    slot: 0,
    rarity: 3,
    effect: { atk: 4 },
    name: 'Iron Fang',
    description: '',
};

const PLATE = { ...BLADE, itemType: '11', key: 'scale_mail', slot: 1, name: 'Scale Mail' };
const POTION = { ...BLADE, itemType: '100', category: 'consumable', slot: null, name: 'Lesser Tonic' };

const idle = { phase: 'idle' as const, error: null, reset: vi.fn() };
const setLoadout = vi.fn();

/** The equip hook as the panel reads it, with the loadout transaction in `phase`. */
const equipHook = (over: Record<string, unknown> = {}) => ({
    canEquip: true,
    equip: vi.fn(),
    unequip: vi.fn(),
    setLoadout,
    equipLifecycle: idle,
    unequipLifecycle: idle,
    loadoutLifecycle: idle,
    isPending: false,
    ...over,
});

const bag = (...items: (typeof BLADE)[]) => ({
    entries: items.map((item) => ({ item, quantity: '1' })),
    isLoading: false,
    error: null,
    refetch: vi.fn(),
});
const wearing = (...worn: [number, typeof BLADE][]) => ({
    equipped: worn.map(([slot, item]) => ({ slot, item })),
    bySlot: new Map(worn.map(([slot, item]) => [slot, { slot, item }])),
    isLoading: false,
    error: null,
    refetch: vi.fn(),
});

beforeEach(() => {
    vi.clearAllMocks();
    useChainCapabilities.mockReturnValue({ activeKind: 'evm', isConnected: true });
    usePetList.mockReturnValue({ pets: [{ id: '7', name: 'Rex', dna: '1234567890123456', level: 10 }] });
    useInventory.mockReturnValue(bag());
    usePetEquipment.mockReturnValue(wearing());
    useEquipItem.mockReturnValue(equipHook());
});

/** Renders the panel with Rex chosen from the tray of portraits, which the slot rows require. */
async function renderWithPet() {
    render(<EquipPanel />);
    await userEvent.click(screen.getByRole('radio', { name: /Rex/ }));
}

/** A slot's row, by its label. */
const row = (label: string) => within(screen.getByText(label, { selector: 'span' }).closest('li')!);

/** Opens a slot's chooser; returns the dialog of item tiles. */
async function openChooser(label: string, key = `Choose a ${label.toLowerCase()}`) {
    await userEvent.click(row(label).getByRole('button', { name: key }));
    return within(screen.getByRole('dialog', { name: `Choose a ${label.toLowerCase()}` }));
}

/** Plans an item for a slot from its tiles, as a player does. */
async function plan(label: string, itemName: string, key?: string) {
    const dialog = await openChooser(label, key);
    await userEvent.click(dialog.getByRole('button', { name: new RegExp(`^${itemName},`) }));
}

describe('slots', () => {
    // All three are drawn whether filled or not: an empty slot is information, and showing
    // only what is worn would make a bare pet look like a pet with no slots.
    it('draws every slot even when the pet wears nothing', async () => {
        await renderWithPet();

        for (const label of ['Weapon', 'Armor', 'Trinket']) {
            expect(screen.getByText(label)).toBeInTheDocument();
        }
    });

    // Options come from the bag already on screen, filtered by the slot the item declares,
    // rather than a second query the client could answer itself.
    it('offers only the items that fit each slot', async () => {
        useInventory.mockReturnValue({ ...bag(BLADE, PLATE), entries: [...bag(BLADE, PLATE).entries, { item: POTION, quantity: '5' }] });

        await renderWithPet();

        const weapons = await openChooser('Weapon');
        expect(weapons.queryByText('Iron Fang')).toBeTruthy();
        expect(weapons.queryByText('Scale Mail')).toBeFalsy();
        await userEvent.click(weapons.getByRole('button', { name: 'Close modal' }));
        // A consumable is not equipment and belongs in no slot at all.
        const armour = await openChooser('Armor');
        expect(armour.queryByText('Scale Mail')).toBeTruthy();
        expect(armour.queryByText('Lesser Tonic')).toBeFalsy();
    });

    it('says so when a slot has nothing to put in it', async () => {
        await renderWithPet();
        expect(screen.getAllByText('Nothing in your bag for this slot.').length).toBeGreaterThan(0);
    });
});

/** The whole loadout is planned first and sent as one setLoadout: one signature however many slots change. */
describe('planning a loadout', () => {
    it('asks nothing of the wallet while planning, and sends one slot\'s change with one Confirm', async () => {
        useInventory.mockReturnValue(bag(BLADE));

        await renderWithPet();
        await plan('Weapon', 'Iron Fang');
        expect(row('Weapon').getByText('Planned. Confirm below.')).toBeInTheDocument();
        expect(screen.getByRole('status', { name: '' }).textContent).toMatch(/Wear Iron Fang/);
        expect(setLoadout).not.toHaveBeenCalled();

        await userEvent.click(screen.getByRole('button', { name: 'Confirm change' }));
        expect(setLoadout).toHaveBeenCalledWith({ 0: '1' });
    });

    it('sends changes to several slots, a swap and a removal among them, as one transaction', async () => {
        const AXE = { ...BLADE, itemType: '5', key: 'axe', name: 'Woodsman Axe' };
        const RING = { ...BLADE, itemType: '21', key: 'ring', slot: 2, name: 'Focus Ring' };
        useInventory.mockReturnValue(bag(AXE, PLATE));
        usePetEquipment.mockReturnValue(wearing([0, BLADE], [2, RING]));

        await renderWithPet();
        await plan('Weapon', 'Woodsman Axe', 'Change');
        await plan('Armor', 'Scale Mail');
        await userEvent.click(row('Trinket').getByRole('button', { name: 'Take off' }));

        expect(screen.getByText(/Swap Iron Fang for Woodsman Axe\. Wear Scale Mail\. Take off Focus Ring\./)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Confirm 3 changes' }));
        expect(setLoadout).toHaveBeenCalledTimes(1);
        expect(setLoadout).toHaveBeenCalledWith({ 0: '5', 1: '11', 2: null });
    });

    it('undoes one slot\'s plan, and cancels the rest', async () => {
        useInventory.mockReturnValue(bag(BLADE, PLATE));

        await renderWithPet();
        await plan('Weapon', 'Iron Fang');
        await plan('Armor', 'Scale Mail');
        await userEvent.click(row('Weapon').getByRole('button', { name: 'Undo' }));
        expect(screen.getByRole('button', { name: 'Confirm change' })).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(screen.queryByRole('button', { name: /^Confirm/ })).toBeNull();
    });
});

describe('when the chain cannot equip', () => {
    // A sentence rather than a dead control: on Solana there is no item contract, and on
    // EVM the address may simply be unset.
    it('explains instead of offering a button that reverts', async () => {
        useEquipItem.mockReturnValue(equipHook({ canEquip: false }));

        await renderWithPet();

        expect(screen.getByText(/not available on this deployment/i)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Confirm/ })).not.toBeInTheDocument();
    });
});

describe('while a transaction is in flight', () => {
    // The rows come from the indexed projection, which can lag the chain by minutes after a
    // busy spell. Once the receipt is in the change is done, so it shows at once and the panel
    // is free, while the gear is read back in the background.
    // The overlay is the pet's: going to another pet and back before the indexer catches up still
    // shows the change, rather than the lagging index as if it had not happened.
    it('keeps a confirmed change shown after switching to another pet and back', async () => {
        usePetList.mockReturnValue({
            pets: [
                { id: '7', name: 'Rex', dna: '1234567890123456', level: 10 },
                { id: '8', name: 'Max', dna: '1234567890123456', level: 10 },
            ],
        });
        useInventory.mockReturnValue(bag(BLADE));
        setLoadout.mockResolvedValue(undefined);

        const { rerender } = render(<EquipPanel />);
        await userEvent.click(screen.getByRole('radio', { name: /Rex/ }));
        await plan('Weapon', 'Iron Fang');
        await userEvent.click(screen.getByRole('button', { name: 'Confirm change' }));
        useEquipItem.mockReturnValue(equipHook({ loadoutLifecycle: { phase: 'success', error: null, reset: vi.fn() } }));
        rerender(<EquipPanel />);
        expect(row('Weapon').getByText('Iron Fang')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('radio', { name: /Max/ }));
        expect(row('Weapon').queryByText('Iron Fang')).toBeNull();
        await userEvent.click(screen.getByRole('radio', { name: /Rex/ }));
        expect(row('Weapon').getByText('Iron Fang')).toBeInTheDocument();
    });

    it('shows a loadout from the wallet to the receipt, then worn while the indexed gear catches up', async () => {
        const refetchGear = vi.fn();
        const refetchInventory = vi.fn();
        useInventory.mockReturnValue({ ...bag(BLADE), refetch: refetchInventory });
        usePetEquipment.mockReturnValue({ ...wearing(), refetch: refetchGear });
        setLoadout.mockResolvedValue(undefined);

        const { rerender } = render(<EquipPanel />);
        await userEvent.click(screen.getByRole('radio', { name: /Rex/ }));
        await plan('Weapon', 'Iron Fang');
        await userEvent.click(screen.getByRole('button', { name: 'Confirm change' }));

        // Handed to the wallet, not mined: said on the bar, with nothing offered to send twice.
        expect(screen.getByText('Waiting for the wallet and the chain…')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Confirm change' })).toBeDisabled();

        // The receipt lands: shown worn at once, the gear read again, and the lag named.
        useEquipItem.mockReturnValue(equipHook({ loadoutLifecycle: { phase: 'success', error: null, reset: vi.fn() } }));
        rerender(<EquipPanel />);
        expect(row('Weapon').getByText('Iron Fang')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Confirm/ })).toBeNull();
        expect(screen.getByText(/catches up with the chain/i)).toBeInTheDocument();
        expect(refetchGear).toHaveBeenCalled();

        // The indexer has written it: the note goes, and the bag is read again.
        refetchInventory.mockClear();
        usePetEquipment.mockReturnValue({ ...wearing([0, BLADE]), refetch: refetchGear });
        rerender(<EquipPanel />);
        expect(screen.queryByText(/catches up with the chain/i)).toBeNull();
        expect(row('Weapon').getByRole('button', { name: 'Take off' })).toBeInTheDocument();
        expect(refetchInventory).toHaveBeenCalled();
    });

    it('keeps the plan when the wallet request fails, ready to confirm again', async () => {
        useInventory.mockReturnValue(bag(BLADE));
        setLoadout.mockRejectedValue(new Error('User rejected the request.'));

        await renderWithPet();
        await plan('Weapon', 'Iron Fang');
        await userEvent.click(screen.getByRole('button', { name: 'Confirm change' }));

        expect(screen.getByRole('button', { name: 'Confirm change' })).toBeEnabled();
    });
});

/** Ruleset layout 5: a pet may not wear two items of one Pulse Armory effect. */
describe('Pulse Armory effects', () => {
    const armory = (itemType: string, slot: number, name: string, effect: string) => ({
        ...BLADE,
        itemType,
        key: name.toLowerCase().replace(/ /g, '_'),
        slot,
        name,
        effect: { kind: 'armory', effect, a: 1500, b: 2, c: 0, bonus: 'none', amount: 0 },
    });
    const FANG = armory('1110', 0, 'Leech Fang', 'lifesteal');
    const CHARM = armory('1310', 2, 'Blood Charm', 'lifesteal');
    const BELL = armory('1311', 2, 'Thorn Bell', 'thorns');

    it('offers a second item of one effect as a disabled tile, naming the one worn', async () => {
        useInventory.mockReturnValue(bag(CHARM as typeof BLADE, BELL as typeof BLADE));
        usePetEquipment.mockReturnValue(wearing([0, FANG as typeof BLADE]));

        await renderWithPet();
        const trinkets = await openChooser('Trinket');
        const charm = trinkets.getByRole('button', { name: /^Blood Charm,/ });
        expect(charm).toBeDisabled();
        expect(charm).toHaveAccessibleName(/Same effect as Leech Fang/);
        // An item of another effect is offered as usual; only its slot is sent, the fang staying
        // as the chain has it.
        await userEvent.click(trinkets.getByRole('button', { name: /^Thorn Bell,/ }));
        await userEvent.click(screen.getByRole('button', { name: 'Confirm change' }));
        expect(setLoadout).toHaveBeenCalledWith({ 2: '1311' });
    });
});
