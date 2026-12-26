import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const session = { activeKind: 'evm' as string | null, isConnected: true };
const auth = { isAuthenticated: true, isRestoring: false };
const shop = vi.hoisted(() => ({
    stock: [] as unknown[],
    isOpen: true,
    isLoading: false,
    error: null as Error | null,
    buy: vi.fn(async () => undefined),
}));
vi.mock('@shared/core', () => ({
    getRarityColor: () => '#ffd700',
    getRarityName: () => 'Rare',
    getItemRarityColor: () => '#ffd700',
    getItemRarityName: () => 'Rare',
    describeItemEffect: (effect: { kind: string; amount?: number } | null) => (effect?.kind === 'grant_xp' ? `Grants ${effect.amount} XP` : null),
    // The stall's "?" explains each ware in full, as the Bag does.
    explainItem: (item: { name: string }) => `What ${item.name} does.`,
    useChainCapabilities: () => session,
    useAuth: () => auth,
    useFees:() => ({ formatAmount: (wei: bigint) => `${Number(wei) / 1e18} ETH` }),
    useShopStock: () => ({ stock: shop.stock, isOpen: shop.isOpen, isLoading: shop.isLoading, error: shop.error, refetch: vi.fn() }),
    useBuyItem: () => ({ buy: shop.buy, buying: null, error: null, reset: vi.fn() }),
}));
// The art reads an image service; these cases are about the stall, the preview's frame and wording.
vi.mock('@components/item/item-art', () => ({ default: () => <span>art</span> }));
// The sign-in key talks to the wallet; here it only has to be there.
vi.mock('@components/common/auth-action-button', () => ({ default: () => <button type="button">Sign in</button> }));

import Market from '@components/market';

const renderMarket = () =>
    render(
        <MemoryRouter>
            <Market />
        </MemoryRouter>,
    );

const tonic = {
    item: { itemType: '102', key: 'sky_tonic', category: 'consumable', slot: null, rarity: 2, effect: { kind: 'grant_xp', amount: 100 }, name: 'Sky Tonic', description: '' },
    shopTonic: true,
    price: 1_000_000_000_000_000n,
};

describe('Market', () => {
    it("opens on the game's stall, listing what the shop sells with its price and a Buy key", async () => {
        shop.stock = [tonic];
        renderMarket();
        expect(screen.getByText('Sky Tonic')).toBeInTheDocument();
        expect(screen.getByText('Grants 100 XP')).toBeInTheDocument();
        expect(screen.getByText('Three a day per pet')).toBeInTheDocument();
        expect(screen.getByText('0.001 ETH')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Buy Sky Tonic for 0.001 ETH' }));
        expect(shop.buy).toHaveBeenCalledWith(tonic);
    });

    it('says the stall is closed when the deployment has no shop', () => {
        shop.isOpen = false;
        renderMarket();
        expect(screen.getByText('The stall is closed on this deployment.')).toBeInTheDocument();
        shop.isOpen = true;
    });

    it('asks a connected wallet to sign in rather than saying the wares could not be read', () => {
        // The catalog sits behind /graphql, which needs a session; without one the read fails.
        auth.isAuthenticated = false;
        shop.error = new Error('No token provided');
        renderMarket();
        expect(screen.getByText("Sign in to see the stall's wares.")).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
        expect(screen.queryByText(/could not be read/)).toBeNull();
        auth.isAuthenticated = true;
        shop.error = null;
    });

    it('asks for a wallet before anything else', () => {
        session.isConnected = false;
        renderMarket();
        expect(screen.getByText("Connect your wallet to see the stall's wares.")).toBeInTheDocument();
        session.isConnected = true;
    });

    it('keeps trading between trainers as a labelled preview whose listings cannot be bought', async () => {
        renderMarket();
        await userEvent.click(screen.getByRole('tab', { name: 'Trainers' }));
        expect(screen.getByRole('region', { name: /^Coming soon: You will list your pets and items/ })).toHaveTextContent('Coming soon');
        // Inside an inert container: browsers make it unclickable and skip it for the keyboard and
        // screen readers. jsdom does not implement inert, so the attribute is what is checked.
        expect(screen.getAllByText('Buy')[0]!.closest('[inert]')).not.toBeNull();
    });

    it("prices the trainers' sample in the active chain's coin", async () => {
        session.activeKind = 'solana';
        renderMarket();
        await userEvent.click(screen.getByRole('tab', { name: 'Trainers' }));
        expect(screen.getByText('0.04 SOL')).toBeInTheDocument();
        session.activeKind = 'evm';
    });
});
