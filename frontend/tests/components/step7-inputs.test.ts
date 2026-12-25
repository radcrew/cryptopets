import { describe, expect, it } from 'vitest';
import { parseFeeInput } from '@components/pet/interactions/panels/breed/parts/stud-fee-setter';
import { packNamesProblem } from '@components/pet/creation/create-pet-modal/parts/starter-pack';
import { tierFrameUrl } from '@components/game/tier-frame';

describe('parseFeeInput', () => {
    it('reads an ether amount as wei', () => {
        expect(parseFeeInput('0.001')).toBe(1_000_000_000_000_000n);
        expect(parseFeeInput(' 2 ')).toBe(2_000_000_000_000_000_000n);
        expect(parseFeeInput('0')).toBe(0n);
    });

    it('refuses anything that is not a plain amount', () => {
        expect(parseFeeInput('')).toBeNull();
        expect(parseFeeInput('-1')).toBeNull();
        expect(parseFeeInput('1e3')).toBeNull();
        expect(parseFeeInput('0.0000000000000000001')).toBeNull();
    });
});

describe('packNamesProblem', () => {
    it('wants all three pets named', () => {
        expect(packNamesProblem(['Ash', '', 'Moss'])).toMatch(/all three/);
        expect(packNamesProblem(['Ash', 'Fern', 'Moss'])).toBeNull();
    });
});

describe('tierFrameUrl', () => {
    it('has a painted frame for each of the seven tiers and none outside them', () => {
        for (let tier = 1; tier <= 7; tier++) expect(tierFrameUrl(tier)).toBeTruthy();
        expect(tierFrameUrl(0)).toBeUndefined();
        expect(tierFrameUrl(8)).toBeUndefined();
    });
});
