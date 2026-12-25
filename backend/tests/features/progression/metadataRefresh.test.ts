import { afterEach, describe, expect, it, vi } from 'vitest';

import { env } from '@config/env';
import { getMetadataRefresher, refreshIfTierRose, resetMetadataRefresher } from '@features/progression/metadataRefresh';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
    vi.restoreAllMocks();
    resetMetadataRefresher();
});

describe('refreshIfTierRose', () => {
    it('asks for a refresh only when the tier rose', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const refresher = vi.fn(async () => '0xabc' as const);
        refreshIfTierRose('7', 1, 2, refresher);
        refreshIfTierRose('7', 2, 2, refresher);
        refreshIfTierRose('7', 3, 2, refresher);
        refreshIfTierRose('7', null, 2, refresher);
        await settle();
        expect(refresher).toHaveBeenCalledOnce();
        expect(refresher).toHaveBeenCalledWith('7');
    });

    it('logs a failed refresh and never throws', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const refresher = vi.fn(async () => { throw new Error('reverted: Not the metadata updater'); });
        expect(() => refreshIfTierRose('7', 1, 2, refresher)).not.toThrow();
        await settle();
        expect(error).toHaveBeenCalledWith(expect.stringContaining('refreshMetadata failed'), 'reverted: Not the metadata updater');
    });

    it('does nothing without a refresher', () => {
        expect(() => refreshIfTierRose('7', 1, 2, null)).not.toThrow();
    });
});

describe('getMetadataRefresher', () => {
    it('is off unless enabled, which it is not by default', () => {
        expect(env.metadataUpdater.enabled).toBe(false);
        expect(getMetadataRefresher()).toBeNull();
    });

    it('stays off, and says why, when enabled without every setting', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        Object.assign(env.metadataUpdater, { enabled: true, rpcUrl: undefined });
        try {
            expect(getMetadataRefresher()).toBeNull();
            expect(error).toHaveBeenCalledWith(expect.stringContaining('METADATA_UPDATER_ENABLED is set'));
        } finally {
            Object.assign(env.metadataUpdater, { enabled: false });
        }
    });
});
