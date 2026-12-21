// Makes the Sky Islands pictures listed in assets.json and pets.json (docs/plan-sky-islands.md,
// Making the art). assets.json lists the paintings, pages and icons one by one; pets.json lists
// the preset pets by species, each with its look and its poses, and every pet picture's entry is
// built from it here (see `petAssets`).
//
//   node scripts/sky-art/make.mjs list
//   node scripts/sky-art/make.mjs draft <id> [--seeds 1,2,3]   paint candidates to choose from
//   node scripts/sky-art/make.mjs build <id...> | --all       make the shipped pictures
//
// A draft paints each seed into .sky-art/<id>/ (git-ignored) and lays them out in
// .sky-art/<id>/sheet.png, keyed, on a checkerboard and on a dark ground, to choose from. The
// chosen seed goes in the asset's "seed". An asset made by editing an edit can name an earlier
// step in "regrade", whose colours its chosen painting then takes (regrade.mjs), both when it is
// built and when another asset is painted from it. A pet's pose whose coat drifted from its
// species' idle picture can name that picture in "match", whose tint it then takes (match.mjs).
// A build keys that painting, trims it, fits it
// to the asset's size and exports it as WebP at the best quality within its byte budget, down to
// quality 66; below that it shrinks the picture instead, a tenth at a time, rather than let the
// art go muddy. A painting already drafted is reused, so
// a build repaints nothing it does not have to.
//
// Painting needs ComfyUI running (comfy.mjs). sharp comes with the workspace's install.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import sharp from 'sharp';

import { paint } from './comfy.mjs';
import { keyScreen, opaqueBox } from './key.mjs';
import { matchTint } from './match.mjs';
import { regradeFiles } from './regrade.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const DRAFTS = path.join(REPO, '.sky-art');
const art = JSON.parse(fs.readFileSync(path.join(HERE, 'assets.json'), 'utf8'));
const pets = JSON.parse(fs.readFileSync(path.join(HERE, 'pets.json'), 'utf8'));

/**
 * Every pet picture's entry, from pets.json: `pet-<species>-<pose>`, shipped at
 * `assets/pets/<species>/<pose>.webp`. The idle pose is painted from the style reference with the
 * species' look; every other pose is painted from the idle one, the front view by its own
 * template. Each takes the shared `build` settings and the species' screen, and a pose's own
 * fields (its pose text, its seed, any setting of its own) come last. A species with
 * `"match": "idle"` has every other pose take its idle picture's tint (match.mjs).
 */
const petAssets = Object.entries(pets.species).flatMap(([species, sp]) =>
    Object.entries(sp.poses).map(([pose, own]) => ({
        id: `pet-${species}-${pose}`,
        out: `frontend/src/assets/pets/${species}/${pose}.webp`,
        reference: pose === 'idle' ? { file: 'references/pet-style.webp' } : { asset: `pet-${species}-idle` },
        template: pose === 'idle' ? 'pet-idle' : pose === 'front' ? 'pet-front' : 'pet-pose',
        animal: sp.animal ?? species.replaceAll('-', ' '),
        screen: sp.screen,
        ...pets.build,
        ...(pose === 'idle' ? { look: sp.look } : {}),
        ...(sp.match && pose !== sp.match ? { match: `pet-${species}-${sp.match}` } : {}),
        ...own,
    })),
);

const templates = { ...art.templates, ...pets.templates };
const { screens } = art;
const assets = [...art.assets, ...petAssets];
const byId = new Map(assets.map((a) => [a.id, a]));
const rel = (file) => path.relative(REPO, file).replaceAll('\\', '/');

/** The asset's full prompt: its own, or its template's filled in, and its screen's sentence. */
const promptOf = (asset) => {
    const base = asset.template ? templates[asset.template].replace(/\{(\w+)\}/g, (_, k) => asset[k] ?? '') : asset.prompt;
    return base + (asset.screen ? screens[asset.screen] : '');
};

/** The reference picture as PNG bytes: a region of a file in references/, or another asset's
 *  chosen painting (so a night island is painted from its day island), or none. */
const referenceOf = async (asset) => {
    const ref = asset.reference;
    if (!ref) return null;
    if (ref.asset) {
        const other = byId.get(ref.asset);
        if (!other) throw new Error(`${asset.id}: no asset "${ref.asset}" to take as its reference`);
        return fs.readFileSync(await finished(other));
    }
    let image = sharp(path.join(HERE, ref.file));
    if (ref.crop) {
        const [left, top, width, height] = ref.crop;
        image = image.extract({ left, top, width, height });
    }
    return image.png().toBuffer();
};

/** The asset's painting at a seed, painted only if it is not drafted yet. */
const painting = async (asset, seed) => {
    const file = path.join(DRAFTS, asset.id, `s${seed}.png`);
    if (!fs.existsSync(file)) {
        const [width, height] = asset.size;
        const started = Date.now();
        const png = await paint({ prompt: promptOf(asset), reference: await referenceOf(asset), width, height, seed, name: `sky-art-${asset.id}` });
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, png);
        console.log(`painted ${rel(file)} in ${Math.round((Date.now() - started) / 1000)}s`);
    }
    return file;
};

/** The asset's chosen painting, given its "regrade" source's colours if it names one. */
const finished = async (asset) => {
    const file = await painting(asset, asset.seed);
    const spec = asset.regrade;
    if (!spec) return file;
    const out = path.join(DRAFTS, asset.id, `s${asset.seed}-regraded.png`);
    const source = byId.get(spec.asset);
    if (!source) throw new Error(`${asset.id}: no asset "${spec.asset}" to regrade from`);
    const from = await finished(source);
    const stale = !fs.existsSync(out) || [file, from, path.join(HERE, 'assets.json'), path.join(HERE, 'regrade.mjs')].some((f) => fs.statSync(f).mtimeMs > fs.statSync(out).mtimeMs);
    if (stale) {
        await (await regradeFiles(file, from, { other: spec.other ?? [], own: spec.own ?? [] })).png().toFile(out);
        console.log(`regraded ${rel(out)} to ${spec.asset}'s colours`);
    }
    return out;
};

/** The painting keyed off its screen, as raw RGBA, or the painting as it is when it has none.
 *  It is trimmed to the subject, unless the asset says `"trim": false`: a pet's poses keep the
 *  whole frame, so every pose of a species stays at one scale with its feet on one line. */
const keyed = async (asset, file) => {
    const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    if (!asset.screen) return { image: sharp(file), width: info.width, height: info.height };
    const { rgba, pieces, kept } = keyScreen(data, info.width, info.height, { screen: asset.screen, keep: asset.keep ?? 0.2 });
    const raw = { width: info.width, height: info.height, channels: 4 };
    if (asset.trim === false) return { image: sharp(Buffer.from(rgba.buffer), { raw }), width: info.width, height: info.height, pieces, kept };
    const box = opaqueBox(rgba, info.width, info.height, 6);
    if (!box) throw new Error(`${asset.id}: nothing is left once the screen is keyed out`);
    const [left, top, width, height] = box;
    return { image: sharp(Buffer.from(rgba.buffer), { raw }).extract({ left, top, width, height }), width, height, pieces, kept };
};

const checker = (w, h) =>
    Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><pattern id="c" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" fill="#fff"/><rect width="12" height="12" fill="#ccc"/><rect x="12" y="12" width="12" height="12" fill="#ccc"/></pattern></defs><rect width="${w}" height="${h}" fill="url(#c)"/></svg>`,
    );

const draft = async (asset, seeds) => {
    const T = 420;
    const tiles = [];
    for (const seed of seeds) {
        const k = await keyed(asset, await painting(asset, seed));
        const fitted = await k.image.resize(T, T, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
        const label = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${T}" height="${T}"><rect x="6" y="6" width="96" height="26" rx="6" fill="rgba(0,0,0,0.65)"/><text x="14" y="25" font-family="Arial" font-size="16" fill="#fff">seed ${seed}</text></svg>`);
        const light = await sharp(checker(T, T)).composite([{ input: fitted }, { input: label }]).png().toBuffer();
        const dark = await sharp({ create: { width: T, height: T, channels: 3, background: '#141a2e' } }).composite([{ input: fitted }]).png().toBuffer();
        tiles.push(light, dark);
    }
    const sheet = path.join(DRAFTS, asset.id, 'sheet.png');
    await sharp({ create: { width: 2 * (T + 4), height: seeds.length * (T + 4), channels: 3, background: '#000' } })
        .composite(tiles.map((input, i) => ({ input, left: (i % 2) * (T + 4), top: Math.floor(i / 2) * (T + 4) })))
        .png()
        .toFile(sheet);
    console.log(`${asset.id}: ${rel(sheet)}`);
};

const build = async (asset) => {
    // An asset with no `out` is a step on the way to another (the phone's home painting before its
    // second pass): drafted, chosen and referred to, never shipped.
    if (!asset.out) throw new Error(`${asset.id}: has no "out"; it is only drafted, as a reference for another asset`);
    const k = await keyed(asset, await finished(asset));
    let { image } = k;
    if (asset.match) {
        const source = byId.get(asset.match);
        if (!source) throw new Error(`${asset.id}: no asset "${asset.match}" to match the tint of`);
        const own = await image.raw().toBuffer({ resolveWithObject: true });
        const theirs = await (await keyed(source, await finished(source))).image.ensureAlpha().raw().toBuffer();
        const moved = matchTint(own.data, theirs);
        console.log(`${asset.id}: tint moved ${moved.toFixed(1)} toward ${asset.match}'s`);
        image = sharp(own.data, { raw: { width: own.info.width, height: own.info.height, channels: own.info.channels } });
    }
    const base = await image
        .resize({ width: asset.maxWidth, height: asset.maxHeight ?? asset.maxWidth, fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
    const { width } = await sharp(base).metadata();
    for (let scale = 1; scale >= 0.6 - 1e-9; scale -= 0.1) {
        for (let quality = 86; quality >= 66; quality -= 4) {
            const webp = await sharp(base)
                .resize({ width: Math.round(width * scale) })
                .webp({ quality, alphaQuality: 85, effort: 6, smartSubsample: true })
                .toBuffer();
            if (webp.length > asset.maxBytes) continue;
            const out = path.join(REPO, asset.out);
            fs.mkdirSync(path.dirname(out), { recursive: true });
            fs.writeFileSync(out, webp);
            const meta = await sharp(webp).metadata();
            const pieces = k.pieces === undefined ? '' : `, ${k.kept} of ${k.pieces} pieces kept`;
            console.log(`${asset.out}: ${meta.width}x${meta.height}, ${(webp.length / 1024).toFixed(1)} KB at quality ${quality}${pieces}`);
            return;
        }
    }
    throw new Error(`${asset.id}: does not fit ${asset.maxBytes} bytes even at 60% of its size`);
};

const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { seeds: { type: 'string', default: '1,2,3' }, all: { type: 'boolean', default: false } },
});
const [command, ...ids] = positionals;
const pick = (list) =>
    list.map((id) => {
        const asset = byId.get(id);
        if (!asset) throw new Error(`no asset "${id}" in assets.json or pets.json`);
        return asset;
    });

if (command === 'list') {
    for (const a of assets) console.log(`${a.id.padEnd(16)} seed ${String(a.seed).padEnd(3)} ${a.out ?? '(drafted only)'}`);
} else if (command === 'draft') {
    const seeds = values.seeds.split(',').map(Number);
    for (const asset of pick(ids)) await draft(asset, seeds);
} else if (command === 'build') {
    for (const asset of values.all ? assets.filter((a) => a.out) : pick(ids)) await build(asset);
} else {
    console.log('usage: node scripts/sky-art/make.mjs list | draft <id...> [--seeds 1,2,3] | build <id...> | build --all');
    process.exitCode = 1;
}
