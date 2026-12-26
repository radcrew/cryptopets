// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';

const wallet = vi.hoisted(() => ({ address: undefined as string | undefined, isConnected: false, solana: null as string | null }));
vi.mock('wagmi', () => ({
    useAccount: () => ({ address: wallet.address, isConnected: wallet.isConnected, chainId: 84532 }),
    useSignMessage: () => ({ signMessage: vi.fn(), isPending: false, data: undefined, error: null }),
}));
vi.mock('../../src/hooks/chains/ethereum', () => ({
    useNonce: () => ({ refetch: vi.fn(), isLoading: false }),
    useVerifySignature: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, data: undefined, error: null }),
}));
vi.mock('../../src/auth/solanaAuthStore', () => ({
    getSolanaAuthSigner: () => null,
    subscribeSolanaAuth: () => () => undefined,
    getSolanaAuthAddress: () => wallet.solana,
}));

// AuthContext.tsx writes JSX without importing React, which the apps' automatic JSX runtime
// allows; this package's tests compile JSX the classic way, so React has to be in scope.
(globalThis as { React?: typeof React }).React = React;

import { setStorageAdapter } from '../../src/api';
import { AuthProvider, useAuth } from '../../src/contexts/AuthContext';

/** A JWT as the backend issues it: the wallet in its \`address\` claim, a day to run. */
const jwtFor = (address: string) => {
    const part = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    return `${part({ alg: 'HS256' })}.${part({ address, exp: Math.floor(Date.now() / 1000) + 86_400 })}.sig`;
};

const store = { token: null as string | null };
setStorageAdapter({
    getToken: () => store.token,
    setToken: (t) => {
        store.token = t;
    },
    removeToken: () => {
        store.token = null;
    },
});

const Status = () => <p>{useAuth().isAuthenticated ? 'signed in' : 'signed out'}</p>;
const app = () => (
    <AuthProvider>
        <Status />
    </AuthProvider>
);

const A = '0x2C3233CC2f99cbfE18443b626cec4467775Db41f';
const B = '0x86f88bd62a77ab39A50e1855D35B437B1eE3cEF5';

beforeEach(() => {
    wallet.address = A;
    wallet.isConnected = true;
    wallet.solana = null;
    store.token = jwtFor(A.toLowerCase());
});

/**
 * A session belongs to the wallet that signed in. Kept across a switch to another account, it
 * had the backend act for one wallet while the wallet signed as the other, and every signed
 * request was refused as a wallet mismatch ("Your session has ended").
 */
describe('AuthProvider and the connected wallet', () => {
    it("keeps a session for the wallet that is connected, whatever the address's case", async () => {
        render(app());
        expect(await screen.findByText('signed in')).toBeTruthy();
        expect(store.token).not.toBeNull();
    });

    it('drops the session when the wallet switches to another account', async () => {
        const { rerender } = render(app());
        expect(await screen.findByText('signed in')).toBeTruthy();

        wallet.address = B;
        rerender(app());
        await waitFor(() => expect(screen.getByText('signed out')).toBeTruthy());
        expect(store.token).toBeNull();
    });

    it("keeps a Solana wallet's session while that wallet is connected", async () => {
        wallet.address = undefined;
        wallet.isConnected = false;
        wallet.solana = 'So1anaWa11etAddre55xxxxxxxxxxxxxxxxxxxxxxx';
        store.token = jwtFor(wallet.solana);
        render(app());
        expect(await screen.findByText('signed in')).toBeTruthy();
        expect(store.token).not.toBeNull();
    });
});
