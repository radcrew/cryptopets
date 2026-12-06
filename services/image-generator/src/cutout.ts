/**
 * Cuts a pet out of the flat ground it is painted on, so its art is the pet alone on a
 * transparent picture: it can stand in a battle scene, sit on any card, and be rigged
 * (docs/plan-pet-rigs.md).
 *
 * The image model cannot paint transparency, so the prompt asks for a flat white ground with
 * nothing around the pet (prompt.ts), and this removes it. The model paints that ground as a light
 * studio backdrop rather than true white, often darker at the corners than behind the pet, so the
 * ground is measured rather than assumed:
 *
 * 1. Its colour is read from the picture's border, which has to agree with itself, or there is no
 *    flat ground to remove.
 * 2. A flood from the border takes everything near that colour, step by small step.
 * 3. The ground is then fitted as a smooth surface over what the flood took, so the backdrop's
 *    falloff is known at every point, and the flood carries on against that surface. It may also
 *    cross the grey shadow the model likes to lay under the feet, but only colourless pixels
 *    darker than the ground at that point and within a set distance of it, so it cannot walk
 *    into a grey pet; the outline round a pale pet keeps it out of that.
 * 4. A patch the flood could not reach, such as the ground between the legs, goes only when it is
 *    the ground's colour where it stands, flat and smooth as painted ground is (a painted body is
 *    shaded and detailed), and small beside the pet. A white belly, a panda's face or a whole
 *    white dove is none of those. A shadow shut in under the feet goes too.
 * 5. The largest piece left is the pet, and any other piece of some size close to it, coloured or
 *    dark, is kept too: a flame, a wisp or a wing tip the prompt asks for, painted apart from the
 *    body.
 * 6. The edge is softened, and the ground's colour is taken back out of the edge pixels it was
 *    blended into, so the pet has no pale rim on a dark scene.
 * 7. Last, the pet's facing is read from its silhouette (facing.ts), and a pet that plainly faces
 *    right is mirrored, because the battle stage expects every picture to face left.
 *
 * Pure byte work on a decoded PNG or JPEG, so the same painting always gives the same cut-out.
 * Every number it uses is in CUTOUT_TUNING, which a test hashes: changing one changes every new
 * pet's picture, and that is an ART_VERSION bump (store.ts), not a tweak.
 */

import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

import { FACING_TUNING, measureFacing, type Facing } from './facing.js';
import { cleanUnderneath, FLOOR_TUNING, STRANDED_TUNING } from './floor.js';

export { measureFacing, type Facing } from './facing.js';

/** Bytes that are not a whole PNG or JPEG: empty, an error page, or a picture cut short. The
 *  upstream answered with something that is not art, so nothing may be stored from it. */
export class PictureDecodeError extends Error {}

/** The picture decoded, but it has no flat ground to remove, or removing it leaves nothing
 *  sensible. The painting itself is still a picture of the pet. */
export class CutoutError extends Error {}

export interface CutOut {
    /** The pet alone, as an RGBA PNG. */
    png: Buffer;
    /** Which way the pet faced as it was painted. */
    facing: Facing;
    /** True when the picture was mirrored because the pet faced right, so it now faces left. */
    mirrored: boolean;
    /** Pixels of the floor under its feet that were taken away, 0 when it had none (floor.ts). */
    floor: number;
    /** Pixels of white ground left between its legs that were taken away. */
    ground: number;
}

const CUT_CONSTANTS = {
    /** The longest edge a picture may have. Models answer at 512 to 1024 pixels; anything far
     *  larger is not one of their pictures and would cost a great deal to decode. */
    maxEdge: 4096,
    /** A JPEG's end marker may be followed by at most this many bytes of padding. */
    jpegEndSlack: 64,
    /** The ground's luminance must be at least this: the prompt asks for a white ground. */
    groundLightest: 170,
    /** A border pixel agrees with the ground within this distance of the border's median colour
     *  (summed over the three channels). */
    borderAgree: 60,
    /** The share of the border that must agree, or the ground is not flat. */
    borderShare: 0.6,
    /** The flood starts from border pixels within this distance of the ground. */
    seedFar: 70,
    /** The flood takes a pixel within this distance of the ground... */
    floodFar: 80,
    /** ...reached by a step no larger than this in any channel. */
    floodStep: 14,
    /** A shadow pixel is nearly colourless: its channels differ by less than this. */
    shadowGrey: 40,
    /** The flood crosses a shadow by steps no larger than this in any channel. */
    shadowStep: 12,
    /** A shadow pixel lies within this distance of the ground where it stands, or within the
     *  larger one in the lowest band of the pet (`shadowBand`), where shadows fall. */
    shadowFar: 180,
    shadowFarUnderFeet: 300,
    /** Pixels further than this from the first fitted ground are left out of the second fit. */
    modelOutlier: 24,
    /** A patch of ground the flood could not reach is made of pixels within this distance of the
     *  fitted ground... */
    patchFar: 60,
    /** ...and goes only when its mean colour is within this distance of the ground where it
     *  lies... */
    patchMeanFar: 30,
    /** ...when its pixels stray from a plane fitted through them by no more than this on average
     *  (painted ground is flat but for a gentle gradient, a painted body is rounded by shading)... */
    patchFlat: 18,
    /** ...when neighbouring pixels differ by no more than this on average (painted detail is
     *  sharper than the noise on a flat ground)... */
    patchRough: 3.2,
    /** ...when it is no smaller than this share of the picture, below which it is an eye's
     *  highlight or a tooth... */
    patchSmallest: 0.00034,
    /** ...and when it is no larger than this share of the pet. */
    patchLargest: 0.06,
    /** The ground beside a patch is read in its own rows, widened until there are this many. */
    groundNearPixels: 64,
    /** The lowest share of the pet's height, where its shadow falls. A shadow patch lies there... */
    shadowBand: 0.15,
    /** ...is at least this many times wider than it is tall... */
    shadowWide: 2.5,
    /** ...and is smooth, its neighbouring pixels differing by no more than this on average. A
     *  shadow's rim fades quickly, so this is looser than for ground. */
    shadowRough: 6,
    /** A piece apart from the pet is kept when it is at least this share of the picture, its
     *  bounds come within `pieceReach` of the pet's (a share of the picture's longer edge), it
     *  does not lie wholly below the pet, and it has colour (`pieceGrey`) or is clearly darker
     *  than the ground (`pieceDarker`): a pale, colourless piece is a fleck of white fur or of the
     *  ground that the flood cut loose. */
    pieceSmallest: 0.0006,
    pieceReach: 0.05,
    pieceGrey: 30,
    pieceDarker: 60,
    /** What is kept must be at least this share of the picture, and at most the next. */
    keptLeast: 0.04,
    keptMost: 0.85,
    /** An edge pixel is un-mixed only when the pet's colour beside it and the ground's differ by
     *  at least this much; nearer than that, the mix cannot be told apart. */
    unmixContrast: 60,
} as const;

/** Every number the cut-out and the facing measure use. */
export const CUTOUT_TUNING: Readonly<Record<string, number>> = Object.freeze({
    ...CUT_CONSTANTS,
    ...FACING_TUNING,
    // Prefixed: several of the floor's names are the ground flood's too.
    ...Object.fromEntries(Object.entries(FLOOR_TUNING).map(([key, value]) => [`floor.${key}`, value])),
    ...Object.fromEntries(Object.entries(STRANDED_TUNING).map(([key, value]) => [`stranded.${key}`, value])),
});

const T = CUT_CONSTANTS;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_END = Buffer.from([0xff, 0xd9]);

/**
 * The picture as RGBA bytes. Image models answer in either format whatever the request says
 * (Leonardo's Phoenix sends JPEG, SDXL sends PNG), so the bytes decide, not the name. Throws
 * `PictureDecodeError` for anything that is not a whole picture of a sane size.
 */
export const decodePicture = (bytes: Buffer): { width: number; height: number; data: Uint8Array } => {
    let picture: { width: number; height: number; data: Uint8Array };
    try {
        if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
            // The decoder is tolerant and can fill in what a truncated file lacks, so a JPEG has to
            // end with its end marker before it is believed.
            if (bytes.lastIndexOf(JPEG_END) < bytes.length - JPEG_END.length - T.jpegEndSlack) {
                throw new PictureDecodeError('the JPEG has no end marker, so it was cut short');
            }
            picture = jpeg.decode(bytes, {
                useTArray: true,
                formatAsRGBA: true,
                maxResolutionInMP: Math.ceil((T.maxEdge * T.maxEdge) / 1_000_000),
            });
        } else if (bytes.length > PNG_SIGNATURE.length && bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
            picture = PNG.sync.read(bytes);
        } else {
            throw new PictureDecodeError('the bytes are neither a PNG nor a JPEG');
        }
    } catch (error) {
        if (error instanceof PictureDecodeError) throw error;
        throw new PictureDecodeError(`the picture could not be decoded: ${error instanceof Error ? error.message : String(error)}`);
    }
    const { width, height, data } = picture;
    if (!(width > 0 && height > 0) || width > T.maxEdge || height > T.maxEdge || data.length !== width * height * 4) {
        throw new PictureDecodeError(`the picture is ${width} by ${height}, which no image model paints`);
    }
    return { width, height, data };
};

/** Sum of the absolute channel differences between pixel `i` and a reference colour. */
type Distance = (i: number) => number;

/**
 * Least-squares fit of a quadratic surface to each colour channel over the pixels `use` marks:
 * the ground's colour at every point, with the backdrop's falloff included. Returns the fitted
 * colour per pixel, three numbers each, or null when the fit cannot be made.
 */
const fitGround = (d: Uint8Array, w: number, h: number, use: (i: number) => boolean): Float32Array | null => {
    const terms = 6;
    const normal = new Float64Array(terms * terms);
    const right = new Float64Array(terms * 3);
    const t = new Float64Array(terms);
    const fill = (x: number, y: number): void => {
        const u = w > 1 ? (x / (w - 1)) * 2 - 1 : 0;
        const v = h > 1 ? (y / (h - 1)) * 2 - 1 : 0;
        t[0] = 1;
        t[1] = u;
        t[2] = v;
        t[3] = u * u;
        t[4] = u * v;
        t[5] = v * v;
    };
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * w + x;
            if (!use(i)) continue;
            fill(x, y);
            for (let r = 0; r < terms; r++) {
                for (let c = 0; c < terms; c++) normal[r * terms + c]! += t[r]! * t[c]!;
                for (let k = 0; k < 3; k++) right[r * 3 + k]! += t[r]! * d[i * 4 + k]!;
            }
        }
    }
    // Gauss-Jordan elimination with partial pivoting, all three channels at once.
    const width = terms + 3;
    const m = new Float64Array(terms * width);
    for (let r = 0; r < terms; r++) {
        for (let c = 0; c < terms; c++) m[r * width + c] = normal[r * terms + c]!;
        for (let k = 0; k < 3; k++) m[r * width + terms + k] = right[r * 3 + k]!;
    }
    for (let c = 0; c < terms; c++) {
        let pivot = c;
        for (let r = c + 1; r < terms; r++) if (Math.abs(m[r * width + c]!) > Math.abs(m[pivot * width + c]!)) pivot = r;
        if (Math.abs(m[pivot * width + c]!) < 1e-9) return null;
        if (pivot !== c) {
            for (let k = 0; k < width; k++) {
                const swap = m[c * width + k]!;
                m[c * width + k] = m[pivot * width + k]!;
                m[pivot * width + k] = swap;
            }
        }
        for (let r = 0; r < terms; r++) {
            if (r === c) continue;
            const factor = m[r * width + c]! / m[c * width + c]!;
            if (factor === 0) continue;
            for (let k = c; k < width; k++) m[r * width + k]! -= factor * m[c * width + k]!;
        }
    }
    const coefficients = new Float64Array(terms * 3);
    for (let r = 0; r < terms; r++) {
        for (let k = 0; k < 3; k++) coefficients[r * 3 + k] = m[r * width + terms + k]! / m[r * width + r]!;
    }
    if (!coefficients.every(Number.isFinite)) return null;

    const ground = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            fill(x, y);
            const i = y * w + x;
            for (let k = 0; k < 3; k++) {
                let value = 0;
                for (let r = 0; r < terms; r++) value += coefficients[r * 3 + k]! * t[r]!;
                ground[i * 3 + k] = value;
            }
        }
    }
    return ground;
};

/**
 * Least-squares plane through each colour channel of the pixels in `members` (the first `count`),
 * in coordinates centred on their mean so the sums stay well conditioned. A patch of a single row
 * or column has no slope across it, which the zero slope it is given there says.
 */
const fitPlane = (d: Uint8Array, w: number, members: Int32Array, count: number) => {
    let cx = 0;
    let cy = 0;
    for (let k = 0; k < count; k++) {
        const i = members[k]!;
        cx += (i % w) / count;
        cy += Math.floor(i / w) / count;
    }
    let xx = 0;
    let xy = 0;
    let yy = 0;
    const sum = [0, 0, 0];
    const xv = [0, 0, 0];
    const yv = [0, 0, 0];
    for (let k = 0; k < count; k++) {
        const i = members[k]!;
        const x = (i % w) - cx;
        const y = Math.floor(i / w) - cy;
        xx += x * x;
        xy += x * y;
        yy += y * y;
        for (let c = 0; c < 3; c++) {
            const v = d[i * 4 + c]!;
            sum[c]! += v;
            xv[c]! += x * v;
            yv[c]! += y * v;
        }
    }
    const det = xx * yy - xy * xy;
    const a = sum.map((v) => v / count);
    const b = [0, 0, 0];
    const c = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
        if (Math.abs(det) > 1e-9) {
            b[k] = (xv[k]! * yy - yv[k]! * xy) / det;
            c[k] = (yv[k]! * xx - xv[k]! * xy) / det;
        } else if (xx > 0) {
            b[k] = xv[k]! / xx;
        } else if (yy > 0) {
            c[k] = yv[k]! / yy;
        }
    }
    return { cx, cy, a, b, c };
};

/**
 * Returns the pet alone, as a PNG with its ground made transparent, mirrored to face left when it
 * plainly faced right. Throws `PictureDecodeError` for bytes that are not a whole picture, and
 * `CutoutError` when the picture has no flat ground or what is left is nearly nothing or nearly
 * everything.
 */
export const cutOutPet = (bytes: Buffer): CutOut => {
    const { width: w, height: h, data: d } = decodePicture(bytes);
    const n = w * h;
    const lum = (i: number) => (d[i * 4]! * 3 + d[i * 4 + 1]! * 6 + d[i * 4 + 2]!) / 10;
    const grey = (i: number) =>
        Math.max(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!) - Math.min(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!);
    const step = (a: number, b: number) =>
        Math.max(Math.abs(d[a * 4]! - d[b * 4]!), Math.abs(d[a * 4 + 1]! - d[b * 4 + 1]!), Math.abs(d[a * 4 + 2]! - d[b * 4 + 2]!));
    const neighbours = (i: number, into: Int32Array): void => {
        const x = i % w;
        into[0] = x > 0 ? i - 1 : -1;
        into[1] = x < w - 1 ? i + 1 : -1;
        into[2] = i >= w ? i - w : -1;
        into[3] = i < n - w ? i + w : -1;
    };
    const near = new Int32Array(4);

    // 1. The ground's colour, from the border: its median, which a pet touching an edge cannot
    // drag the way it drags a mean, and a check that most of the border agrees with it.
    const border: number[] = [];
    for (let x = 0; x < w; x++) {
        border.push(x);
        if (h > 1) border.push(n - w + x);
    }
    for (let y = 1; y < h - 1; y++) {
        border.push(y * w);
        if (w > 1) border.push(y * w + w - 1);
    }
    const median = [0, 1, 2].map((k) => {
        const values = border.map((i) => d[i * 4 + k]!).sort((a, b) => a - b);
        return values[values.length >> 1]!;
    }) as [number, number, number];
    const far: Distance = (i) =>
        Math.abs(d[i * 4]! - median[0]) + Math.abs(d[i * 4 + 1]! - median[1]) + Math.abs(d[i * 4 + 2]! - median[2]);
    const agreeing = border.filter((i) => far(i) <= T.borderAgree).length;
    if ((median[0] * 3 + median[1] * 6 + median[2]) / 10 < T.groundLightest || agreeing < border.length * T.borderShare) {
        throw new CutoutError('the picture has no light, flat ground to cut away');
    }

    // 2. The first flood: from the border, through whatever is near the border's colour.
    const gone = new Uint8Array(n);
    const queue = new Int32Array(n);
    let head = 0;
    let tail = 0;
    for (const i of border) {
        if (!gone[i] && far(i) <= T.seedFar) {
            gone[i] = 1;
            queue[tail++] = i;
        }
    }
    while (head < tail) {
        const i = queue[head++]!;
        neighbours(i, near);
        for (const j of near) {
            if (j < 0 || gone[j] || far(j) > T.floodFar || step(i, j) > T.floodStep) continue;
            gone[j] = 1;
            queue[tail++] = j;
        }
    }

    // 3. The ground as a surface, fitted twice so that stray pixels the flood took do not bend
    // it, then the flood again against that surface, now able to cross shadows.
    let surface = fitGround(d, w, h, (i) => gone[i] === 1);
    const groundAt = (i: number, k: number) => (surface ? surface[i * 3 + k]! : median[k as 0 | 1 | 2]);
    const off: Distance = (i) =>
        Math.abs(d[i * 4]! - groundAt(i, 0)) + Math.abs(d[i * 4 + 1]! - groundAt(i, 1)) + Math.abs(d[i * 4 + 2]! - groundAt(i, 2));
    const refit = fitGround(d, w, h, (i) => gone[i] === 1 && off(i) <= T.modelOutlier);
    if (refit) surface = refit;
    const groundLum = (i: number) => (groundAt(i, 0) * 3 + groundAt(i, 1) * 6 + groundAt(i, 2)) / 10;

    // Shadows lie under the pet, so the flood may go further into them in the lowest band of what
    // the first flood left standing, which is the pet and its shadow.
    let standingTop = h;
    let standingBottom = -1;
    for (let i = 0; i < n; i++) {
        if (gone[i]) continue;
        const y = (i - (i % w)) / w;
        standingTop = Math.min(standingTop, y);
        standingBottom = Math.max(standingBottom, y);
    }
    const underFeet = standingBottom - (standingBottom - standingTop) * T.shadowBand;

    const shadow = new Uint8Array(n);
    head = 0;
    tail = 0;
    for (let i = 0; i < n; i++) if (gone[i]) queue[tail++] = i;
    for (const i of border) {
        if (!gone[i] && off(i) <= T.seedFar) {
            gone[i] = 1;
            queue[tail++] = i;
        }
    }
    while (head < tail) {
        const i = queue[head++]!;
        neighbours(i, near);
        for (const j of near) {
            if (j < 0 || gone[j]) continue;
            const ground = off(j) <= T.floodFar && step(i, j) <= T.floodStep;
            // The shadow under the feet: darker than the ground where it lies, nearly colourless,
            // shading smoothly, and within a set distance of the ground, a larger one under the
            // feet. The distance keeps the flood out of a grey pet; the outline round a pale pet
            // keeps it out of that, since no step across an outline is small.
            const shade = !ground
                && lum(j) < groundLum(j)
                && grey(j) < T.shadowGrey
                && step(i, j) <= T.shadowStep
                && off(j) <= (j >= underFeet * w ? T.shadowFarUnderFeet : T.shadowFar);
            if (!ground && !shade) continue;
            gone[j] = 1;
            if (shade) shadow[j] = 1;
            queue[tail++] = j;
        }
    }

    // 4. Patches the flood could not reach. Each is judged on its own pixels, gathered here with
    // the numbers the judgements need: where it lies, its mean colour, how far its pixels stray
    // from a plane through them (shading), how sharply neighbouring pixels differ (painted
    // detail), and the fitted ground's mean colour under it.
    let petTop = h;
    let petBottom = -1;
    let pet = 0;
    for (let i = 0; i < n; i++) {
        if (gone[i]) continue;
        const y = (i - (i % w)) / w;
        petTop = Math.min(petTop, y);
        petBottom = Math.max(petBottom, y);
        pet++;
    }
    const smallest = Math.max(12, Math.round(n * T.patchSmallest));
    const inPatch = new Int32Array(n);
    let patchId = 0;
    const gather = (start: number, member: (i: number) => boolean, visited: Uint8Array) => {
        patchId++;
        head = 0;
        tail = 0;
        queue[tail++] = start;
        visited[start] = 1;
        inPatch[start] = patchId;
        while (head < tail) {
            neighbours(queue[head++]!, near);
            for (const j of near) {
                if (j < 0 || visited[j] || !member(j)) continue;
                visited[j] = 1;
                inPatch[j] = patchId;
                queue[tail++] = j;
            }
        }
        let x0 = w;
        let y0 = h;
        let x1 = 0;
        let y1 = 0;
        let centreY = 0;
        const mean = [0, 0, 0];
        const under = [0, 0, 0];
        let rough = 0;
        let pairs = 0;
        for (let k = 0; k < tail; k++) {
            const i = queue[k]!;
            const x = i % w;
            const y = (i - x) / w;
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
            centreY += y / tail;
            for (let c = 0; c < 3; c++) {
                mean[c]! += d[i * 4 + c]! / tail;
                under[c]! += groundAt(i, c) / tail;
            }
            if (x < w - 1 && inPatch[i + 1] === patchId) {
                rough += step(i, i + 1);
                pairs++;
            }
            if (i < n - w && inPatch[i + w] === patchId) {
                rough += step(i, i + w);
                pairs++;
            }
        }
        // How far the pixels stray from a plane fitted through the patch, so that the gentle
        // gradient a backdrop has under a belly does not count against it, while a painted
        // body's rounded shading still does.
        const plane = fitPlane(d, w, queue, tail);
        let spread = 0;
        for (let k = 0; k < tail; k++) {
            const i = queue[k]!;
            const x = (i % w) - plane.cx;
            const y = Math.floor(i / w) - plane.cy;
            for (let c = 0; c < 3; c++) {
                spread += Math.abs(d[i * 4 + c]! - (plane.a[c]! + plane.b[c]! * x + plane.c[c]! * y)) / tail;
            }
        }
        return { size: tail, x0, y0, x1, y1, centreY, mean, under, spread, rough: pairs ? rough / pairs : 0 };
    };
    const between = (a: number[], b: number[]) => Math.abs(a[0]! - b[0]!) + Math.abs(a[1]! - b[1]!) + Math.abs(a[2]! - b[2]!);

    // The ground in a band of rows, from running sums of the flood's own pixels, shadows left
    // out: behind a pet the backdrop often falls off towards the floor, and the ground at a
    // patch's own height is what the patch should match.
    const rowSums = new Float64Array((h + 1) * 4);
    for (let y = 0; y < h; y++) {
        for (let k = 0; k < 4; k++) rowSums[(y + 1) * 4 + k] = rowSums[y * 4 + k]!;
        for (let x = 0; x < w; x++) {
            const i = y * w + x;
            if (!gone[i] || shadow[i]) continue;
            for (let k = 0; k < 3; k++) rowSums[(y + 1) * 4 + k]! += d[i * 4 + k]!;
            rowSums[(y + 1) * 4 + 3]! += 1;
        }
    }
    const groundInRows = (y0: number, y1: number): number[] | null => {
        for (let pad = 0; ; pad = Math.max(1, pad * 2)) {
            const a = Math.max(0, y0 - pad);
            const b = Math.min(h, y1 + 1 + pad);
            const count = rowSums[b * 4 + 3]! - rowSums[a * 4 + 3]!;
            if (count >= T.groundNearPixels) return [0, 1, 2].map((k) => (rowSums[b * 4 + k]! - rowSums[a * 4 + k]!) / count);
            if (a === 0 && b === h) return null;
        }
    };

    // Ground between the legs, under a tail or inside a curl: the ground's colour where it lies
    // (on the fitted surface, or beside it in the same rows), flat as painted ground is, smooth
    // pixel to pixel, and small beside the pet. A white belly, a panda's face or a white bird is
    // shaded, detailed, or large, so it stays.
    const gapLike = (i: number) => !gone[i] && off(i) <= T.patchFar;
    let visited = new Uint8Array(n);
    for (let start = 0; start < n; start++) {
        if (visited[start] || !gapLike(start)) continue;
        const patch = gather(start, gapLike, visited);
        if (patch.size < smallest || patch.size > pet * T.patchLargest) continue;
        if (patch.spread > T.patchFlat || patch.rough > T.patchRough) continue;
        const beside = groundInRows(patch.y0, patch.y1);
        const distance = Math.min(between(patch.mean, patch.under), beside ? between(patch.mean, beside) : Infinity);
        if (distance > T.patchMeanFar) continue;
        for (let k = 0; k < patch.size; k++) gone[queue[k]!] = 1;
    }

    // A shadow the flood could not cross into, because a crisp edge or the feet shut it in: a
    // smooth, colourless patch darker than the ground, lying flat in the lowest band of the pet.
    // A grey chest or belly is higher up and not a flat band.
    const shadowLike = (i: number) =>
        !gone[i] && grey(i) < T.shadowGrey && lum(i) < groundLum(i) && off(i) <= T.shadowFar;
    const feet = petBottom - (petBottom - petTop) * T.shadowBand;
    visited = new Uint8Array(n);
    for (let start = 0; start < n; start++) {
        if (visited[start] || !shadowLike(start)) continue;
        const patch = gather(start, shadowLike, visited);
        if (patch.size < smallest || patch.centreY < feet || patch.rough > T.shadowRough) continue;
        if (patch.x1 - patch.x0 + 1 < (patch.y1 - patch.y0 + 1) * T.shadowWide) continue;
        for (let k = 0; k < patch.size; k++) gone[queue[k]!] = 1;
    }

    // 5. The pieces left. The largest is the pet; another piece stays when it is of some size,
    // close to the pet, not beneath it, and coloured or dark, as a flame, a wisp or a wing tip
    // painted apart from the body is.
    const piece = new Int32Array(n);
    const pieces: { size: number; x0: number; y0: number; x1: number; y1: number; grey: number; darker: number }[] = [
        { size: 0, x0: 0, y0: 0, x1: 0, y1: 0, grey: 0, darker: 0 },
    ];
    for (let start = 0; start < n; start++) {
        if (gone[start] || piece[start]) continue;
        const label = pieces.length;
        head = 0;
        tail = 0;
        queue[tail++] = start;
        piece[start] = label;
        let x0 = w;
        let y0 = h;
        let x1 = 0;
        let y1 = 0;
        let colour = 0;
        let darker = 0;
        while (head < tail) {
            const i = queue[head++]!;
            const x = i % w;
            const y = (i - x) / w;
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
            colour += grey(i);
            darker += groundLum(i) - lum(i);
            neighbours(i, near);
            for (const j of near) {
                if (j < 0 || gone[j] || piece[j]) continue;
                piece[j] = label;
                queue[tail++] = j;
            }
        }
        pieces.push({ size: tail, x0, y0, x1, y1, grey: colour / tail, darker: darker / tail });
    }
    let main = 0;
    for (let label = 1; label < pieces.length; label++) if (pieces[label]!.size > pieces[main]!.size) main = label;
    const keep = new Uint8Array(pieces.length);
    keep[main] = 1;
    const pet0 = pieces[main]!;
    const reach = Math.max(w, h) * T.pieceReach;
    for (let label = 1; label < pieces.length; label++) {
        const other = pieces[label]!;
        if (label === main || other.size < n * T.pieceSmallest || other.y0 > pet0.y1) continue;
        const apart = Math.max(0, other.x0 - pet0.x1, pet0.x0 - other.x1, other.y0 - pet0.y1, pet0.y0 - other.y1);
        if (apart > reach) continue;
        if (other.grey >= T.pieceGrey || other.darker >= T.pieceDarker) keep[label] = 1;
    }
    const kept = new Uint8Array(n);
    let keptCount = 0;
    for (let i = 0; i < n; i++) {
        if (piece[i] && keep[piece[i]!]) {
            kept[i] = 1;
            keptCount++;
        }
    }
    if (keptCount < n * T.keptLeast || keptCount > n * T.keptMost) {
        throw new CutoutError(`the cut-out kept ${Math.round((keptCount / n) * 100)}% of the picture`);
    }

    // 6. A softened edge: each kept pixel's alpha is how much of its 3 by 3 neighbourhood is
    // kept. Then the ground is taken back out of the edge: an edge pixel is a blend of the pet's
    // colour just inside it and the ground's colour where it lies, so the share of ground is read
    // off that line, removed from the colour, and taken from the alpha too.
    const alpha = new Uint8Array(n);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * w + x;
            if (!kept[i]) continue;
            let sum = 0;
            let cells = 0;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = x + dx;
                    const yy = y + dy;
                    if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
                    sum += kept[yy * w + xx]!;
                    cells++;
                }
            }
            const a = sum / cells;
            alpha[i] = Math.round(255 * a * a);
        }
    }
    const out = new Uint8Array(d);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * w + x;
            if (!kept[i] || alpha[i] === 255) continue;
            // The pet's own colour beside this pixel: the mean of the wholly inner pixels around it.
            const inner = [0, 0, 0];
            let count = 0;
            for (let dy = -2; dy <= 2; dy++) {
                for (let dx = -2; dx <= 2; dx++) {
                    const xx = x + dx;
                    const yy = y + dy;
                    if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
                    const j = yy * w + xx;
                    if (alpha[j] !== 255) continue;
                    for (let c = 0; c < 3; c++) inner[c]! += d[j * 4 + c]!;
                    count++;
                }
            }
            if (count === 0) continue;
            const toGround = [0, 1, 2].map((c) => groundAt(i, c) - inner[c]! / count);
            const fromPet = [0, 1, 2].map((c) => d[i * 4 + c]! - inner[c]! / count);
            const contrast = Math.abs(toGround[0]!) + Math.abs(toGround[1]!) + Math.abs(toGround[2]!);
            if (contrast < T.unmixContrast) continue;
            const length = toGround[0]! ** 2 + toGround[1]! ** 2 + toGround[2]! ** 2;
            const share = Math.min(1, Math.max(0, (fromPet[0]! * toGround[0]! + fromPet[1]! * toGround[1]! + fromPet[2]! * toGround[2]!) / length));
            for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.min(255, Math.max(0, Math.round(d[i * 4 + c]! - share * toGround[c]!)));
            alpha[i] = Math.min(alpha[i]!, Math.round(255 * (1 - share)));
        }
    }
    for (let i = 0; i < n; i++) out[i * 4 + 3] = alpha[i]!;

    // 7. What the model painted under the pet that is not the pet: the oval of floor it stands on,
    // joined to its feet, and white ground shut in between its legs (floor.ts).
    const underneath = cleanUnderneath(out, w, h);

    // 8. The facing, read from the pet's body alone so that a flame or a wisp above it does not
    // lean the measure, and a mirror for a pet that plainly faces right.
    const body = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (piece[i] === main) body[i] = out[i * 4 + 3]!;
    const { facing } = measureFacing(body, w, h);
    const mirrored = facing === 'right';
    const png = new PNG({ width: w, height: h });
    if (mirrored) {
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const from = (y * w + x) * 4;
                const to = (y * w + (w - 1 - x)) * 4;
                for (let k = 0; k < 4; k++) png.data[to + k] = out[from + k]!;
            }
        }
    } else {
        png.data = Buffer.from(out.buffer, out.byteOffset, out.byteLength);
    }
    return { png: PNG.sync.write(png, { colorType: 6 }), facing, mirrored, ...underneath };
};
