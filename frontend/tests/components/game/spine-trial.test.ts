import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The Spine runtime may not ship until a Spine licence is bought (docs/plan-pet-rigs.md), so it is
 * a development dependency, and only the trial (`rig-eval.ts`) may touch it. That holds only while
 * nothing reaches the trial except through a dynamic import behind `import.meta.env.DEV`, which a
 * production build replaces with false and drops, Spine and all. This keeps that loud.
 */
const src = resolve(__dirname, '../../../src');

const sourcesIn = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return sourcesIn(path);
        return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
    });

const sources = sourcesIn(src).map((path) => ({ file: relative(src, path).replace(/\\/g, '/'), text: readFileSync(path, 'utf8') }));

describe('the Spine trial', () => {
    it('is the only module that imports the Spine runtime', () => {
        const spine = /(?:from\s+|import\s*\(\s*|import\s+)['"]@esotericsoftware\//;
        const users = sources.filter((s) => spine.test(s.text)).map((s) => s.file);
        expect(users).toEqual(['components/game/battle-stage/rig-eval.ts']);
    });

    it('is reached only by a dynamic import behind import.meta.env.DEV', () => {
        const staticImports = sources.filter((s) => /\bfrom\s+['"][^'"]*\/rig-eval(?:\.ts)?['"]/.test(s.text)).map((s) => s.file);
        expect(staticImports).toEqual([]);

        const dynamic = /import\s*\(\s*['"][^'"]*\/rig-eval(?:\.ts)?['"]\s*\)/g;
        const imports = sources.flatMap((s) => [...s.text.matchAll(dynamic)].map(() => s.file));
        expect(imports).toEqual(['components/game/battle-stage/useBattleStage.ts']);
        const hook = sources.find((s) => s.file === imports[0])!.text;
        expect(hook).toMatch(/import\.meta\.env\.DEV\s*\?\s*import\s*\(\s*['"]\.\/rig-eval['"]\s*\)/);
    });
});
