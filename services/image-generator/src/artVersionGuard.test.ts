/**
 * Fails when what decides a picture's look changes without an art version bump.
 *
 * A pet's storage key holds its identity and the art version, never its prompt (store.ts), so a
 * pet already painted keeps its picture however the prompt changes. That is the point, and it is
 * also how version 4 went wrong: "facing right" became "facing left" and the cut-out's thresholds
 * moved, all under the same number, so pets painted before and after the change sat side by side
 * as one version, and clients that had cached the old pictures for a year never asked again.
 *
 * So everything that decides how a pet is painted and cut out is hashed here: the prompt tables
 * and fixed phrases, a spread of whole prompts at every rung (which catches a change in how they
 * are put together), the per-model generation parameters and the request they produce, the
 * cut-out's constants, and the cut-out's output on fixed pictures (which catches a change in its
 * code). Item art gets the same guard over its own prompt tables.
 *
 * When a change is deliberate, bump the version and pin the new hash below. The failure message
 * prints it.
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { COMPOSE_TUNING, COMPOSE_VERSION, DRAWN_LAYERS, NFT_ASSETS_DIR } from './compose.js';
import { MODEL_DEFAULTS, type WorkersAiConfig } from './config.js';
import { CUTOUT_TUNING, cutOutPet } from './cutout.js';
import { buildItemPrompt } from './itemPrompt.js';
import { PAINTED_CATALOG } from './items.js';
import { buildPetPrompt, PET_PROMPT_SOURCE, PROMPT_RUNGS } from './prompt.js';
import { ART_VERSION, ITEM_ART_VERSION } from './store.js';
import { paint, paintedPet, type Rgb } from './testing/pictures.js';
import { deriveComposedTraits, derivePetVisualTraits, PORTRAIT_POSES, TIER_NAMES } from './traits.js';
import { buildRequestBody } from './workersAi.js';

const PINNED_PET = { artVersion: 9, hash: '387deff1670885bb44fac6f479ac096bd009ef124e229dbae557a17a19e09768' };
const PINNED_COMPOSE = { artVersion: 1, hash: 'abfdb367c09f9f007c32595f508baaeb81b4394992f9d0a5e24bf85c134048e2' };
/** Each item's prompt, by token id. A new item is pinned without a bump, since nothing of it is
 *  stored yet; a change to one already pinned repaints it, and needs one. */
const PINNED_ITEMS: { artVersion: number; items: Record<string, string> } = {
    artVersion: 1,
    items: {
        '1': 'ea8419c4d6981aacf387b4195c0dbc8eeb3b68ba12943bd91c8bc7f5b83b46f6',
        '2': '0b9c2f1a97a5744ace324a2d17b58db36eb6db01ec8d078bc7ab8bc277645afe',
        '3': '7e1450ac127e8b28e30e5cbe0846cf15aa3cadc5c5f6d69cad27d7ed95971876',
        '10': 'b74a40c9c7ac5fd55f7667c73efe572e703351d9c3a2548156273cc46000800c',
        '11': 'dcb46c6b9b49ce00692eb3fadd63967706306ed58e4159d4a2b683c46790ce5c',
        '12': '3bd6b6e79cd729cf66e4229c1da0cc52537cb201d2e8bd7852ad598c266cc0f5',
        '20': '6957a47d2cfaf21c83f5f764207b876428038019cb03e95ea9859f0d9365314d',
        '21': '211c532445302174dedb4868a20e74e4091368cb7b6a13a7c747e5bba066263a',
        '100': 'cbf18336e6c2a62f749190528586f171efc3537b635ceb8b91b16ce59fc6d854',
        '101': '33d57dac124d0d40b9e7ebc2ebadb8e859a25a983d18d6b1ce665585056e9d9a',
        '102': '120c38ddb8662b04ce563fa43ad11add103416effa81fec1cb528223d9209a0d',
        '103': 'e4a3704784941a7619845dcf09aabe753147795196462ac15648bc92681ffeb5',
        '110': 'b99803d0608bf7262f20521ec569f36212b694b055beb83e7df4083a03c2c3c9',
        '200': '52ed8458ff032bc98520661d6107a338736ab9751c44356c8209a2f7729ae877',
        '201': '2f292bd883dc4e3ece23592ad22531369509aa410fecf8b9616ad96567d92b49',
        '300': '30eaa2394f35b12bd74b1d544d23a58aca48aca8b8a51147135b8fff2af1f6c7',
        '301': 'ae94e7fb561d82f8ed5fde8d5a189acfe807b0e0fe08e3b7bdd90aea3502f626',
    },
};

const sha = (value: unknown): string =>
    createHash('sha256')
        .update(JSON.stringify(value, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)))
        .digest('hex');

/** DNA spread over every body, element and cosmetic pair, so a change to any table row's use shows. */
const SAMPLE_DNA = Array.from({ length: 40 }, (_, i) => 1_234_567_890_123_456n + BigInt(i) * 7_919_191_919_191n);

/** A pet facing left with a pale belly, an eye highlight and a detached flame, on white. */
const detailedPet = (): Buffer => {
    const white: Rgb = [255, 255, 255];
    return paint(96, (x, y) => {
        const head = (x - 28) ** 2 + (y - 36) ** 2 < 14 ** 2;
        const body = ((x - 54) / 26) ** 2 + ((y - 56) / 16) ** 2 < 1;
        const leg = (x >= 40 && x < 46 && y >= 66 && y < 84) || (x >= 64 && x < 70 && y >= 66 && y < 84);
        const flame = (x - 86) ** 2 + (y - 30) ** 2 < 4 ** 2;
        if (head && (x - 22) ** 2 + (y - 33) ** 2 < 3) return white;
        if (body && y > 60 && Math.abs(x - 54) < 14) return [236, 232, 226];
        if (head || body || leg) return [40 + (x % 7), 90 + (y % 5), 170];
        if (flame) return [250, 120, 20];
        return white;
    });
};

const cutoutFingerprint = (): unknown =>
    [paintedPet(1), paintedPet(2, 'jpeg'), detailedPet()].map((picture) => {
        const cut = cutOutPet(picture);
        return { rgba: sha(Buffer.from(PNG.sync.read(cut.png).data).toString('base64')), facing: cut.facing, mirrored: cut.mirrored };
    });

const petFingerprint = (): string => {
    const config: WorkersAiConfig = {
        accountId: 'a',
        apiToken: 't',
        model: '@cf/leonardo/phoenix-1.0',
        apiBase: 'https://example.invalid',
        ...MODEL_DEFAULTS['@cf/leonardo/phoenix-1.0']!,
        timeoutMs: 1,
        attempts: 1,
        maxConcurrent: 1,
    };
    const prompts = SAMPLE_DNA.flatMap((dna) => {
        const traits = derivePetVisualTraits({ dna, rarity: Number(dna % 5n) + 1 });
        return Array.from({ length: PROMPT_RUNGS }, (_, rung) => buildPetPrompt(traits, dna, { rung }));
    });
    return sha({
        source: PET_PROMPT_SOURCE,
        prompts,
        secondAttempt: buildPetPrompt(derivePetVisualTraits({ dna: SAMPLE_DNA[0]!, rarity: 1 }), SAMPLE_DNA[0]!, { attempt: 1 }),
        models: MODEL_DEFAULTS,
        request: buildRequestBody(config, prompts[0]!),
        cutout: CUTOUT_TUNING,
        cutoutOutput: cutoutFingerprint(),
    });
};

/** Everything a composed picture is made of: its tuning, every layer drawn in code at every tier,
 *  the painted backgrounds and frames, and which pose, element and tier a DNA gives. */
const composeFingerprint = (): string => {
    const layers = TIER_NAMES.map((tier) => [
        DRAWN_LAYERS.light(tier, 60, 500).toString(),
        DRAWN_LAYERS.sparkles(tier, 123_456_789, 500)?.toString() ?? null,
    ]);
    const assets = readdirSync(NFT_ASSETS_DIR).sort().map((file) => [file, sha(readFileSync(join(NFT_ASSETS_DIR, file)).toString('base64'))]);
    const traits = SAMPLE_DNA.map((dna, i) => deriveComposedTraits(dna * 100_000_000n + BigInt(i) * 1_234_567n, (i * 13) % 120));
    return sha({
        tuning: COMPOSE_TUNING,
        poses: PORTRAIT_POSES,
        layers,
        warmth: DRAWN_LAYERS.warmth(500).toString(),
        shadow: DRAWN_LAYERS.shadow(300).toString(),
        seal: DRAWN_LAYERS.seal().toString(),
        assets,
        traits,
    });
};

const itemFingerprints = (): Record<string, string> =>
    // Only the items a model paints: a picture that ships with the service has no prompt to pin.
    Object.fromEntries(PAINTED_CATALOG.map((item) => [item.itemType, sha(buildItemPrompt(item))]));

const guard = (what: string, versionName: string, version: number, pinned: { artVersion: number; hash: string }, hash: string, bump: string) => {
    if (version !== pinned.artVersion) {
        throw new Error(`${versionName} is now ${version}: pin ${what}'s hash for it in artVersionGuard.test.ts: '${hash}'`);
    }
    expect(
        hash,
        `${what} changed (hash ${hash}, pinned ${pinned.hash} for version ${version}). That changes how`
        + ` everything painted from now on looks while what is already stored keeps its old look, under one`
        + ` version number. ${bump} Then pin the new hash in artVersionGuard.test.ts.`,
    ).toBe(pinned.hash);
};

describe('art version guard', () => {
    it('demands an ART_VERSION bump when what decides a pet\'s look changes', () => {
        guard(
            'The pet prompt tables, negative prompt, generation parameters or cut-out',
            'ART_VERSION',
            ART_VERSION,
            PINNED_PET,
            petFingerprint(),
            'Bump ART_VERSION in services/image-generator/src/store.ts and PET_ART_VERSION in'
            + ' shared/src/utils/pets/petArtUrl.ts together.',
        );
    });

    it('demands a COMPOSE_VERSION bump when what decides a composed picture changes', () => {
        guard(
            'The composition tuning, its drawn layers, its assets or the composed traits',
            'COMPOSE_VERSION',
            COMPOSE_VERSION,
            PINNED_COMPOSE,
            composeFingerprint(),
            'Bump COMPOSE_VERSION in services/image-generator/src/compose.ts.',
        );
    });

    // Item by item rather than one hash over the catalog: adding an item changes no picture
    // already stored, and a bump for it would repaint every item a marketplace has cached.
    it('demands an ITEM_ART_VERSION bump when an item already pinned would be painted differently', () => {
        const now = itemFingerprints();
        if (ITEM_ART_VERSION !== PINNED_ITEMS.artVersion) {
            throw new Error(`ITEM_ART_VERSION is now ${ITEM_ART_VERSION}: pin every item's hash for it in artVersionGuard.test.ts: ${JSON.stringify(now)}`);
        }
        for (const [itemType, hash] of Object.entries(PINNED_ITEMS.items)) {
            expect(
                now[itemType],
                `Item ${itemType}'s prompt changed (hash ${now[itemType]}, pinned ${hash}). What is already stored keeps`
                + ' its old look under one version number. Bump ITEM_ART_VERSION in services/image-generator/src/store.ts,'
                + ' then pin every item again.',
            ).toBe(hash);
        }
        const unpinned = Object.fromEntries(Object.entries(now).filter(([itemType]) => !(itemType in PINNED_ITEMS.items)));
        expect(unpinned, `Pin these new items' prompts in artVersionGuard.test.ts: ${JSON.stringify(unpinned)}`).toEqual({});
    });
});
