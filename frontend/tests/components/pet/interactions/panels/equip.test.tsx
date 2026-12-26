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
const equip = vi.fn();
const unequip = vi.fn();

beforeEach(() => {
    vi.clearAllMocks();
    useChainCapabilities.mockReturnValue({ activeKind: 'evm', isConnected: true });
    usePetList.mockReturnValue({ pets: [{ id: '7', name: 'Rex', dna: '1234567890123456', level: 10 }] });
    useInventory.mockReturnValue({ entries: [], isLoading: false, error: null, refetch: vi.fn() });
    usePetEquipment.mockReturnValue({ equipped: [], bySlot: new Map(), isLoading: false, error: null, refetch: vi.fn() });
    useEquipItem.mockReturnValue({
        canEquip: true,
        equip,
        unequip,
        equipLifecycle: idle,
        unequipLifecycle: idle,
        isPending: false,
    });
});

/** Renders the panel with Rex chosen from the tray of portraits, which the slot rows require. */
async function renderWithPet() {
    render(<EquipPanel />);
    await userEvent.click(screen.getByRole('radio', { name: /Rex/ }));
}

/** A slot's row, by its label. */
const row = (label: string) => within(screen.getByText(label, { selector: 'span' }).closest('li')!);

/** Opens a slot's chooser; returns the dialog of item tiles. */
async function openChooser(label: string) {
    await userEvent.click(row(label).getByRole('button', { name: `Choose a ${label.toLowerCase()}` }));
    return within(screen.getByRole('dialog', { name: `Choose a ${label.toLowerCase()}` }));
}

/** Chooses an item for a slot from its tiles, then confirms it, as a player does. */
async function chooseAndConfirm(label: string, itemName: string) {
    const dialog = await openChooser(label);
    await userEvent.click(dialog.getByRole('button', { name: new RegExp(`^${itemName},`) }));
    await userEvent.click(row(label).getByRole('button', { name: 'Confirm' }));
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
        useInventory.mockReturnValue({
            entries: [
                { item: BLADE, quantity: '1' },
                { item: PLATE, quantity: '1' },
                { item: POTION, quantity: '5' },
            ],
            isLoading: false,
            error: null,
            refetch: vi.fn(),
        });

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
        expect(screen.getAllByText('Nothing for this slot').length).toBeGreaterThan(0);
    });

    it('equips the chosen item into its slot', async () => {
        useInventory.mockReturnValue({
            entries: [{ item: BLADE, quantity: '1' }],
            isLoading: false,
            error: null,
            refetch: vi.fn(),
        });

        await renderWithPet();
        // Chosen, the item is only staged: nothing is asked of the wallet until Confirm.
        const weapons = await openChooser('Weapon');
        await userEvent.click(weapons.getByRole('button', { name: /^Iron Fang,/ }));
        expect(row('Weapon').getByText('Confirm to put it on.')).toBeInTheDocument();
        expect(equip).not.toHaveBeenCalled();

        await userEvent.click(row('Weapon').getByRole('button', { name: 'Confirm' }));
        expect(equip).toHaveBeenCalledWith(0, '1');
    });

    it('shows what is worn and offers to take it off', async () => {
        usePetEquipment.mockReturnValue({
            equipped: [{ slot: 0, item: BLADE }],
            bySlot: new Map([[0, { slot: 0, item: BLADE }]]),
            isLoading: false,
            error: null,
            refetch: vi.fn(),
        });

        await renderWithPet();

        expect(screen.getByText('Iron Fang')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Unequip' }));
        expect(unequip).toHaveBeenCalledWith(0);
    });
});

describe('when the chain cannot equip', () => {
    // A sentence rather than a dead control: on Solana there is no item contract, and on
    // EVM the address may simply be unset.
    it('explains instead of offering a button that reverts', async () => {
        useEquipItem.mockReturnValue({
            canEquip: false,
            equip,
            unequip,
            equipLifecycle: idle,
            unequipLifecycle: idle,
            isPending: false,
        });

        await renderWithPet();

        expect(screen.getByText(/not available on this deployment/i)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
    });
});

describe('while a transaction is in flight', () => {
    // The rows come from the indexed projection, so a confirmed transaction shows up once
    // the indexer has seen it. Saying so beats a screen that looks broken for a few seconds,
    // but only from the receipt: before it the wallet is still open and nothing is mined.
    it('shows an equip from the wallet to the receipt, then worn while the indexed gear catches up', async () => {
        const refetchGear = vi.fn();
        const refetchInventory = vi.fn();
        useInventory.mockReturnValue({ entries: [{ item: BLADE, quantity: '1' }], isLoading: false, error: null, refetch: refetchInventory });
        usePetEquipment.mockReturnValue({ equipped: [], bySlot: new Map(), isLoading: false, error: null, refetch: refetchGear });
        equip.mockResolvedValue(undefined);

        const { rerender } = render(<EquipPanel />);
        await userEvent.click(screen.getByRole('radio', { name: /Rex/ }));
        await chooseAndConfirm('Weapon', 'Iron Fang');

        // Handed to the wallet, not mined: the slot says so, and offers nothing to send twice.
        expect(screen.getByText('Equipping Iron Fang…')).toBeInTheDocument();
        expect(row('Weapon').queryByRole('button', { name: 'Confirm' })).toBeNull();

        // The receipt lands: done on chain, so the slot shows it worn at once and the panel is
        // free, while the gear is read again and the lag is named rather than waited on.
        useEquipItem.mockReturnValue({
            canEquip: true,
            equip,
            unequip,
            equipLifecycle: { phase: 'success', error: null, reset: vi.fn() },
            unequipLifecycle: idle,
            isPending: false,
        });
        rerender(<EquipPanel />);
        expect(row('Weapon').getByText('Iron Fang')).toBeInTheDocument();
        expect(row('Weapon').getByRole('button', { name: 'Unequip' })).toBeEnabled();
        expect(screen.getByText(/catches up with the chain/i)).toBeInTheDocument();
        expect(refetchGear).toHaveBeenCalled();

        // The indexer has written it: the note goes, and the bag is read again.
        refetchInventory.mockClear();
        usePetEquipment.mockReturnValue({
            equipped: [{ slot: 0, item: BLADE }],
            bySlot: new Map([[0, { slot: 0, item: BLADE }]]),
            isLoading: false,
            error: null,
            refetch: refetchGear,
        });
        rerender(<EquipPanel />);
        expect(screen.queryByText(/catches up with the chain/i)).toBeNull();
        expect(row('Weapon').getByRole('button', { name: 'Unequip' })).toBeInTheDocument();
        expect(refetchInventory).toHaveBeenCalled();
    });

    it('keeps the choice staged when the wallet request fails, ready to confirm again', async () => {
        useInventory.mockReturnValue({ entries: [{ item: BLADE, quantity: '1' }], isLoading: false, error: null, refetch: vi.fn() });
        equip.mockRejectedValue(new Error('User rejected the request.'));

        await renderWithPet();
        await chooseAndConfirm('Weapon', 'Iron Fang');

        expect(row('Weapon').getByRole('button', { name: 'Confirm' })).toBeEnabled();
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
        useInventory.mockReturnValue({
            entries: [{ item: CHARM, quantity: '1' }, { item: BELL, quantity: '1' }],
            isLoading: false,
            error: null,
            refetch: vi.fn(),
        });
        usePetEquipment.mockReturnValue({
            equipped: [{ slot: 0, item: FANG }],
            bySlot: new Map([[0, { slot: 0, item: FANG }]]),
            isLoading: false,
            error: null,
            refetch: vi.fn(),
        });

        await renderWithPet();
        const trinkets = await openChooser('Trinket');
        const charm = trinkets.getByRole('button', { name: /^Blood Charm,/ });
        expect(charm).toBeDisabled();
        expect(charm).toHaveAccessibleName(/Same effect as Leech Fang/);
        // An item of another effect is offered as usual, and equips once confirmed.
        const bell = trinkets.getByRole('button', { name: /^Thorn Bell,/ });
        expect(bell).toBeEnabled();
        await userEvent.click(bell);
        await userEvent.click(row('Trinket').getByRole('button', { name: 'Confirm' }));
        expect(equip).toHaveBeenCalledWith(2, '1311');
    });
});
