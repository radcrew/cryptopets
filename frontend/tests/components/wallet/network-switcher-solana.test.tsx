import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const wallet = { connected: false };
// Connected through wallet-adapter or Dynamic alike, as the hook reports it.
vi.mock('@chains/solana/useSolanaPublicKey', () => ({
    useSolanaPublicKey: () => (wallet.connected ? { toString: () => 'So1ana' } : null),
}));

vi.mock('@constants/chains/solana', () => ({
    solanaNetworkNameFromCluster: () => 'Solana Devnet',
}));

import { SolanaNetworkSwitcher } from '@components/wallet/network-switcher';

beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    wallet.connected = false;
});
afterEach(() => {
    document.body.innerHTML = '';
});

describe('SolanaNetworkSwitcher', () => {
    it('renders nothing when the wallet is not connected', () => {
        const { container } = render(<SolanaNetworkSwitcher />);
        expect(container).toBeEmptyDOMElement();
    });

    // The connection's RPC is fixed at start-up, so a picker only ever changed its own label.
    it('names the network the build runs on, and offers no picker', () => {
        wallet.connected = true;
        render(<SolanaNetworkSwitcher />);
        expect(screen.getByText('Solana Devnet')).toBeInTheDocument();
        expect(screen.queryByRole('button')).toBeNull();
    });
});
