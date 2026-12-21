import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { PublicKey } from '@solana/web3.js';

const ADAPTER = new PublicKey('11111111111111111111111111111111');
const DYNAMIC = 'SysvarC1ock11111111111111111111111111111111';

const adapter = { publicKey: null as PublicKey | null, connected: false };
let dynamic: { address: string } | null = null;
vi.mock('@solana/wallet-adapter-react', () => ({ useWallet: () => adapter }));
vi.mock('@chains/solana/useDynamicSolanaWallet', () => ({ useDynamicSolanaWallet: () => dynamic }));

import { useSolanaPublicKey } from '@chains/solana/useSolanaPublicKey';

beforeEach(() => {
    Object.assign(adapter, { publicKey: null, connected: false });
    dynamic = null;
});

describe('useSolanaPublicKey', () => {
    it('is null with no Solana wallet either way', () => {
        expect(renderHook(() => useSolanaPublicKey()).result.current).toBeNull();
    });

    it('prefers the wallet-adapter key', () => {
        Object.assign(adapter, { publicKey: ADAPTER, connected: true });
        dynamic = { address: DYNAMIC };
        expect(renderHook(() => useSolanaPublicKey()).result.current?.toBase58()).toBe(ADAPTER.toBase58());
    });

    // A wallet opened through Dynamic's modal never reaches wallet-adapter.
    it('falls back to a wallet opened through Dynamic', () => {
        dynamic = { address: DYNAMIC };
        expect(renderHook(() => useSolanaPublicKey()).result.current?.toBase58()).toBe(DYNAMIC);
    });

    it('ignores an address that is not a Solana key', () => {
        dynamic = { address: 'not-a-key' };
        expect(renderHook(() => useSolanaPublicKey()).result.current).toBeNull();
    });
});
