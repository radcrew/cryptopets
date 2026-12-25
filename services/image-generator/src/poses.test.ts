import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { CachingPoseSource, createPoseSource, DirectoryPoseSource, UrlPoseSource } from './poses.js';

describe('DirectoryPoseSource', () => {
    const root = mkdtempSync(join(tmpdir(), 'poses-'));
    mkdirSync(join(root, 'fox'));
    writeFileSync(join(root, 'fox', 'idle.webp'), 'fox idle');

    it('reads <species>/<pose>.webp, and answers null for one it does not have', async () => {
        const source = new DirectoryPoseSource(root);
        expect((await source.read('fox', 'idle'))?.toString()).toBe('fox idle');
        expect(await source.read('fox', 'love')).toBeNull();
        expect(await source.read('owl', 'idle')).toBeNull();
    });

    it('refuses a name that could leave its folder', async () => {
        const source = new DirectoryPoseSource(root);
        await expect(source.read('../fox', 'idle')).rejects.toThrow(/Not a pose name/);
        await expect(source.read('fox', 'idle/../../x')).rejects.toThrow(/Not a pose name/);
    });
});

describe('UrlPoseSource', () => {
    const response = (status: number, body = ''): Response => new Response(body, { status });

    it('fetches <base>/<species>/<pose>.webp', async () => {
        const fetchImpl = vi.fn(async (_url: string) => response(200, 'bytes'));
        const source = new UrlPoseSource('https://cdn.example.com/pets/', fetchImpl as unknown as typeof fetch);
        expect((await source.read('polar-bear', 'front'))?.toString()).toBe('bytes');
        expect(fetchImpl.mock.calls[0]![0]).toBe('https://cdn.example.com/pets/polar-bear/front.webp');
    });

    it('answers null for a 404 and throws for a failing host', async () => {
        const missing = new UrlPoseSource('https://cdn.example.com', (async () => response(404)) as unknown as typeof fetch);
        expect(await missing.read('fox', 'idle')).toBeNull();
        const down = new UrlPoseSource('https://cdn.example.com', (async () => response(503)) as unknown as typeof fetch);
        await expect(down.read('fox', 'idle')).rejects.toThrow(/503/);
    });
});

describe('CachingPoseSource', () => {
    it('reads each pose once and keeps the most recent ones', async () => {
        const inner = { read: vi.fn(async (species: string) => Buffer.from(species)), describe: () => 'inner' };
        const source = new CachingPoseSource(inner, 2);
        await source.read('fox', 'idle');
        await source.read('fox', 'idle');
        expect(inner.read).toHaveBeenCalledTimes(1);
        await source.read('owl', 'idle');
        await source.read('cat', 'idle');
        await source.read('fox', 'idle');
        expect(inner.read).toHaveBeenCalledTimes(4);
    });

    it('does not remember a missing pose', async () => {
        const inner = { read: vi.fn(async () => null), describe: () => 'inner' };
        const source = new CachingPoseSource(inner);
        await source.read('fox', 'idle');
        await source.read('fox', 'idle');
        expect(inner.read).toHaveBeenCalledTimes(2);
    });
});

describe('createPoseSource', () => {
    it('prefers a URL, then a directory', () => {
        expect(createPoseSource({ url: 'https://cdn.example.com', dir: '/x' })?.describe()).toBe('url https://cdn.example.com');
        expect(createPoseSource({ dir: '/x' })?.describe()).toBe('directory /x');
    });
});
