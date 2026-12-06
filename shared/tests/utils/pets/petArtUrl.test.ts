import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { PET_ART_VERSION, petArtUrl } from '../../../src/utils/pets/petArtUrl';

const SERVICE = 'https://art.example.com';
const DNA = 79_34_05_61_88_13_42_07n;

describe('petArtUrl', () => {
    it('addresses an EVM pet by its numeric id', () => {
        expect(petArtUrl({ id: '42', chain: 'evm' }, SERVICE)).toBe(
            'https://art.example.com/image/evm/42.png?v=6',
        );
    });

    it('addresses a Solana pet by its Core asset pubkey, not its id', () => {
        const url = petArtUrl(
            { id: '7', chain: 'solana', assetKey: 'Bfp1ZjoYJ8pSgWbVrpxPYMRYe7x2SxQovc821gB2Yq3w' },
            SERVICE,
        );
        expect(url).toBe(
            'https://art.example.com/image/solana/Bfp1ZjoYJ8pSgWbVrpxPYMRYe7x2SxQovc821gB2Yq3w.png?v=6',
        );
    });

    it('returns null when the service is not configured', () => {
        expect(petArtUrl({ id: '42', chain: 'evm' }, undefined)).toBeNull();
        expect(petArtUrl({ id: '42', chain: 'evm' }, '')).toBeNull();
    });

    it('returns null for a Solana pet with no asset key, which is unaddressable', () => {
        expect(petArtUrl({ id: '7', chain: 'solana' }, SERVICE)).toBeNull();
    });

    it('does not double the separator on a service URL with a trailing slash', () => {
        expect(petArtUrl({ id: '42', chain: 'evm' }, `${SERVICE}/`)).toBe(
            'https://art.example.com/image/evm/42.png?v=6',
        );
    });

    // A token id can name a different pet after a local chain restart or a test redeploy, and the
    // address is cached for a year: without the DNA in it, the old pet's picture stays.
    it('puts a digest of the DNA in the address when the pet carries its DNA', () => {
        expect(petArtUrl({ id: '7', chain: 'evm', dna: DNA }, SERVICE)).toBe(
            'https://art.example.com/image/evm/7.png?v=6&d=1l3t5xz',
        );
    });

    it('gives the same token id a new address when its DNA changes', () => {
        const before = petArtUrl({ id: '7', chain: 'evm', dna: DNA }, SERVICE);
        const after = petArtUrl({ id: '7', chain: 'evm', dna: DNA + 1n }, SERVICE);
        expect(after).not.toBe(before);
        expect(petArtUrl({ id: '7', chain: 'evm', dna: 1n }, SERVICE)).toBe(
            'https://art.example.com/image/evm/7.png?v=6&d=efwnq4',
        );
    });
});

describe('PET_ART_VERSION', () => {
    // The two are bumped together or a browser keeps a pet's old picture for a year. The service
    // is not a workspace package, so its constant is read as text rather than imported.
    it("matches the image service's ART_VERSION", () => {
        const store = readFileSync(join(__dirname, '../../../../services/image-generator/src/store.ts'), 'utf8');
        const match = /export const ART_VERSION = (\d+);/.exec(store);

        expect(match, 'ART_VERSION not found in services/image-generator/src/store.ts').not.toBeNull();
        expect(PET_ART_VERSION).toBe(Number(match![1]));
    });
});
