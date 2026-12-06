/**
 * The floor under a pet's feet. However plainly the prompt asks for nothing but the pet, the model
 * paints most pets standing on a flat oval of ground, tinted like the pet (lavender under a white
 * bird, teal under a water goat). It is joined to the feet, so the cut-out keeps it as part of the
 * pet, and in a battle or on a card it reads as a strange plate the pet stands on.
 *
 * This finds it on a picture already cut out (its ground transparent) and takes it away. It works
 * on the cut-out rather than on the painting so that pictures already stored can be cleaned the
 * same way without painting them again.
 *
 * A floor is told from the pet by where, what and what shape it is:
 *
 * - Its colour is read at its tips, the two ends of the picture's lowest rows. Feet stand in the
 *   middle of a floor, so its tips are floor alone, where the middle of its lowest rows may be
 *   mostly claws. When the two tips differ (a tail lying on the ground at one end), or read together
 *   they find no floor, each is tried on its own.
 * - A first flood from a tip, through that colour by smooth steps, finds the floor's shape. Below
 *   its widest row, where nothing stands in front of it, that shape must be a level oval, centred,
 *   and much wider than deep. A tail, a foot or a body the flood ran into is none of those.
 * - A second flood takes the floor, held inside that oval, so it cannot climb into a leg or a tail
 *   of the same colour. Scraps left inside the oval and joined to nothing above it (a patch shut in
 *   by claws) go too; feet are joined to their legs, so they stay.
 */

export const FLOOR_TUNING = {
    /** A pixel counts as part of the picture when its alpha is at least this. */
    solid: 128,
    /** The floor's colour is read from the lowest rows, at least this many and at least this share
     *  of the pet's height... */
    seedRows: 4,
    seedBand: 0.03,
    /** ...this many pixels in from either end of each... */
    tipPixels: 4,
    /** ...and the two tips are one colour when within this distance of each other (summed over the
     *  three channels). Otherwise each is tried on its own. */
    tipsAgree: 90,
    /** At least this share of a tip's pixels lie within `seedFar` of its colour. */
    seedAgree: 0.35,
    seedFar: 100,
    /** The floor is at least this share of the pet's width... */
    seedWide: 0.3,
    /** The flood takes a pixel within this distance of the floor's colour, wide enough for a floor
     *  that shades from dark under the feet to light at its rim... */
    floodFar: 170,
    /** ...reached by a step no larger than this in any channel. */
    floodStep: 18,
    /** The first flood, which finds the floor's shape, climbs no higher than this share of the
     *  pet's height. */
    tallest: 0.1,
    /** The floor's half width is at least this many times its depth below its widest row. */
    wide: 4,
    /** Below its widest row, its outline strays from a level oval by no more than this share of
     *  its half width (the median over its rows)... */
    ovalFit: 0.2,
    /** ...and its rows' middles from the oval's by no more than this share of it. */
    ovalCentre: 0.1,
    /** Its lowest rows, this share of its depth below its widest row, are no wider than this share
     *  of its widest: an oval narrows to a tip there, where a square-bottomed body does not. */
    tipDepth: 0.25,
    tipNarrow: 0.75,
    /** What is taken may be no more than this share of the pet. */
    most: 0.2,
} as const;

const T = FLOOR_TUNING;

export interface FloorResult {
    /** How many pixels were taken. 0 when the picture had no floor to take. */
    removed: number;
    /** Why nothing was taken, for the logs. */
    reason?: string;
}

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;

/**
 * Takes the floor out of an RGBA picture whose ground is already transparent, in place: its pixels
 * become transparent, and the pet's pixels beside it get a softened edge. Returns how many pixels
 * went; a picture with no floor is left as it was.
 */
export const removeFloor = (d: Uint8Array | Uint8ClampedArray, w: number, h: number): FloorResult => {
    const n = w * h;
    const solid = (i: number) => d[i * 4 + 3]! >= T.solid;
    const none = (reason: string): FloorResult => ({ removed: 0, reason });

    // The pet's bounds.
    let top = h;
    let bottom = -1;
    let left = w;
    let right = -1;
    let count = 0;
    for (let i = 0; i < n; i++) {
        if (!solid(i)) continue;
        const x = i % w;
        const y = (i - x) / w;
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        left = Math.min(left, x);
        right = Math.max(right, x);
        count++;
    }
    if (bottom < 0) return none('empty');
    const tall = bottom - top + 1;
    const width = right - left + 1;

    // The tips: a few pixels in from either end of each of the lowest rows.
    const tipLeft: number[] = [];
    const tipRight: number[] = [];
    const lowRows = Math.max(T.seedRows, Math.ceil(tall * T.seedBand));
    for (let y = bottom; y > bottom - lowRows && y >= top; y--) {
        let first = -1;
        let last = -1;
        for (let x = left; x <= right; x++) {
            if (!solid(y * w + x)) continue;
            if (first < 0) first = x;
            last = x;
        }
        if (first < 0 || last - first < T.tipPixels * 4) continue;
        for (let k = 0; k < T.tipPixels; k++) {
            tipLeft.push(y * w + first + k);
            tipRight.push(y * w + last - k);
        }
    }
    if (tipLeft.length === 0) return none('no tips');
    const colourOf = (pixels: number[]) => [0, 1, 2].map((k) => median(pixels.map((i) => d[i * 4 + k]!)));
    const apart = (a: number[], b: number[]) => Math.abs(a[0]! - b[0]!) + Math.abs(a[1]! - b[1]!) + Math.abs(a[2]! - b[2]!);
    const tipsAgree = apart(colourOf(tipLeft), colourOf(tipRight)) <= T.tipsAgree;
    // Both tips together when they agree; each on its own otherwise, or when together they fail.
    const tries = tipsAgree ? [[...tipLeft, ...tipRight], tipRight, tipLeft] : [tipRight, tipLeft];

    const step = (a: number, b: number) =>
        Math.max(Math.abs(d[a * 4]! - d[b * 4]!), Math.abs(d[a * 4 + 1]! - d[b * 4 + 1]!), Math.abs(d[a * 4 + 2]! - d[b * 4 + 2]!));
    const taken = new Uint8Array(n);
    const queue = new Int32Array(n);

    /** Finds and takes the floor whose colour `tips` show; null with a reason when it is none. */
    const attempt = (tips: number[]): { found: number; inOval: (x: number, y: number) => boolean; top: number; centre: number; half: number } | string => {
        const colour = colourOf(tips);
        const far = (i: number) => apart([d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!], colour);
        const seeds = tips.filter((i) => far(i) <= T.seedFar);
        if (seeds.length < tips.length * T.seedAgree) return `not one tint (${seeds.length} of ${tips.length})`;

        // A flood from those pixels, by smooth steps through the floor's colours (a floor shades
        // from dark under the feet to light at its rim), up to `ceiling` and inside `within`.
        const flood = (ceiling: number, within: (x: number, y: number) => boolean): number => {
            taken.fill(0);
            let head = 0;
            let tail = 0;
            for (const i of seeds) {
                const x = i % w;
                if (!within(x, (i - x) / w)) continue;
                taken[i] = 1;
                queue[tail++] = i;
            }
            while (head < tail) {
                const i = queue[head++]!;
                const x = i % w;
                const y = (i - x) / w;
                const near = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > ceiling ? i - w : -1, y < h - 1 ? i + w : -1];
                for (const j of near) {
                    if (j < 0 || taken[j] || !solid(j) || far(j) > T.floodFar || step(i, j) > T.floodStep) continue;
                    const jx = j % w;
                    if (!within(jx, (j - jx) / w)) continue;
                    taken[j] = 1;
                    queue[tail++] = j;
                }
            }
            return tail;
        };

        // The first flood finds the floor's shape, read below its widest row.
        let found = flood(bottom - Math.ceil(tall * T.tallest), () => true);
        const rowLeft = new Int32Array(h).fill(w);
        const rowRight = new Int32Array(h).fill(-1);
        for (let k = 0; k < found; k++) {
            const i = queue[k]!;
            const x = i % w;
            const y = (i - x) / w;
            rowLeft[y] = Math.min(rowLeft[y]!, x);
            rowRight[y] = Math.max(rowRight[y]!, x);
        }
        let lowest = -1;
        let widest = -1;
        let widestRow = -1;
        for (let y = 0; y < h; y++) {
            if (rowRight[y]! < 0) continue;
            lowest = Math.max(lowest, y);
            const span = rowRight[y]! - rowLeft[y]! + 1;
            if (span > widest) {
                widest = span;
                widestRow = y;
            }
        }
        if (widest < width * T.seedWide) return `no wide floor (${widest} of ${width})`;
        const half = widest / 2;
        const depth = lowest - widestRow + 0.5;
        if (half < depth * T.wide) return `not flat (${widest} by ${Math.round(depth * 2)})`;
        // By medians, row by row, so that a few rows a tail runs into do not decide it.
        const mids: number[] = [];
        for (let y = widestRow; y <= lowest; y++) if (rowRight[y]! >= 0) mids.push((rowLeft[y]! + rowRight[y]!) / 2);
        const centre = median([...mids]);
        const strays: number[] = [];
        const drifts: number[] = [];
        for (let y = widestRow; y <= lowest; y++) {
            if (rowRight[y]! < 0) continue;
            const reach = (y - widestRow) / depth;
            const expected = half * Math.sqrt(Math.max(0, 1 - reach * reach));
            strays.push(Math.abs((rowRight[y]! - rowLeft[y]! + 1) / 2 - expected));
            drifts.push(Math.abs((rowLeft[y]! + rowRight[y]!) / 2 - centre));
        }
        const stray = median(strays) / half;
        const drift = median(drifts) / half;
        if (stray > T.ovalFit || drift > T.ovalCentre) return `not an oval (stray ${stray.toFixed(2)}, drift ${drift.toFixed(2)})`;
        // An oval narrows to a tip at its lowest rows, where a flat-bottomed body stays its full
        // width: the widest of the lowest rows must be well short of the oval's widest.
        const tipRows = Math.max(1, Math.ceil(depth * T.tipDepth));
        let tipWidest = 0;
        for (let y = lowest; y > lowest - tipRows; y--) {
            if (rowRight[y]! >= 0) tipWidest = Math.max(tipWidest, rowRight[y]! - rowLeft[y]! + 1);
        }
        if (tipWidest > widest * T.tipNarrow) return `no narrow tip (${tipWidest} of ${widest})`;

        // The second flood takes the floor, held inside the oval, as deep above its widest row as
        // below it.
        const across = half + 1.5;
        const down = depth + 1;
        const inOval = (x: number, y: number) => ((x - centre) / across) ** 2 + ((y - widestRow) / down) ** 2 <= 1;
        const ovalTop = Math.floor(widestRow - down);
        found = flood(ovalTop, inOval);
        if (found > count * T.most) return `too much (${found} of ${count})`;
        return { found, inOval, top: ovalTop, centre, half: across };
    };

    let floor: Exclude<ReturnType<typeof attempt>, string> | null = null;
    const reasons: string[] = [];
    for (const tips of tries) {
        const result = attempt(tips);
        if (typeof result === 'string') {
            reasons.push(result);
            continue;
        }
        floor = result;
        break;
    }
    if (!floor) return none(reasons.join('; '));
    const { inOval } = floor;

    // Scraps the flood could not reach, shut in by claws or a darker shade under the feet:
    // whatever is left inside the oval and joined to nothing of the pet above it.
    const held = new Uint8Array(n);
    let head = 0;
    let tail = 0;
    for (let i = 0; i < n; i++) {
        if (!solid(i) || taken[i]) continue;
        const x = i % w;
        const y = (i - x) / w;
        if (y < floor.top || !inOval(x, y)) {
            held[i] = 1;
            queue[tail++] = i;
        }
    }
    while (head < tail) {
        const i = queue[head++]!;
        const x = i % w;
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
            if (j < 0 || j >= n || held[j] || taken[j] || !solid(j)) continue;
            held[j] = 1;
            queue[tail++] = j;
        }
    }
    for (let i = 0; i < n; i++) if (solid(i) && !taken[i] && !held[i]) taken[i] = 1;

    // The floor's faint rim too: semi-transparent pixels beside it, inside the oval.
    for (let i = 0; i < n; i++) {
        if (!taken[i] || !solid(i)) continue;
        const x = i % w;
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
            if (j < 0 || j >= n || taken[j] || solid(j) || d[j * 4 + 3] === 0) continue;
            const jx = j % w;
            if (inOval(jx, (j - jx) / w)) taken[j] = 2;
        }
    }

    let removed = 0;
    for (let i = 0; i < n; i++) {
        if (!taken[i]) continue;
        d[i * 4 + 3] = 0;
        removed++;
    }

    // The pet's pixels the floor touched now stand at an edge: soften them as the cut-out softens
    // every edge, by how much of their neighbourhood is left.
    const x0 = Math.max(0, Math.floor(floor.centre - floor.half) - 1);
    const x1 = Math.min(w - 1, Math.ceil(floor.centre + floor.half) + 1);
    const soften: number[] = [];
    for (let y = Math.max(0, floor.top - 1); y <= Math.min(h - 1, bottom + 1); y++) {
        for (let x = x0; x <= x1; x++) {
            const i = y * w + x;
            if (d[i * 4 + 3] === 0) continue;
            let left = 0;
            let cells = 0;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = x + dx;
                    const yy = y + dy;
                    if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
                    cells++;
                    if (!taken[yy * w + xx]) left++;
                }
            }
            if (left < cells) soften.push(i, Math.round(d[i * 4 + 3]! * (left / cells) ** 2));
        }
    }
    for (let k = 0; k < soften.length; k += 2) d[soften[k]! * 4 + 3] = soften[k + 1]!;
    return { removed };
};

export const STRANDED_TUNING = {
    /** A pixel of ground left in a picture is near white: every channel at least this. */
    white: 238,
    /** A patch of it is ground left behind when it is at least this share of the pet... */
    largest: 0.025,
    /** ...flat as a painted backdrop is, its brightness varying by no more than this (a standard
     *  deviation; a tusk or white fur is shaded, at 2 and more)... */
    flat: 1.8,
    /** ...lies low on the pet, its middle at least this share of the way down: between the legs,
     *  under a belly, inside a curled tail... */
    low: 0.5,
    /** ...and is open underneath, to where the ground or the floor was, along at least this many
     *  pixels and this share of its width. */
    openLeast: 8,
    openShare: 0.15,
    /** Looking down for that opening, it passes up to this many pale pixels (every channel at
     *  least `pale`), the edge the ground shades into, and stops at anything darker. */
    openReach: 4,
    pale: 200,
} as const;

/**
 * White ground the cut-out kept, shut in between the legs or under a belly where it could not tell
 * it from a white part of the pet. Told apart by being large, dead flat and low on the pet: a tusk,
 * an eye's highlight or white fur is small, shaded, or higher up. Taken out in place; returns how
 * many pixels went.
 */
export const removeStrandedGround = (d: Uint8Array | Uint8ClampedArray, w: number, h: number): number => {
    const S = STRANDED_TUNING;
    const n = w * h;
    const solid = (i: number) => d[i * 4 + 3]! >= T.solid;
    const white = (i: number) => solid(i) && d[i * 4]! >= S.white && d[i * 4 + 1]! >= S.white && d[i * 4 + 2]! >= S.white;
    let top = h;
    let bottom = -1;
    let pet = 0;
    for (let i = 0; i < n; i++) {
        if (!solid(i)) continue;
        const y = (i - (i % w)) / w;
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        pet++;
    }
    if (pet === 0) return 0;
    const seen = new Uint8Array(n);
    const queue = new Int32Array(n);
    const gone = new Uint8Array(n);
    let removed = 0;
    for (let start = 0; start < n; start++) {
        if (seen[start] || !white(start)) continue;
        let head = 0;
        let tail = 0;
        queue[tail++] = start;
        seen[start] = 1;
        let sum = 0;
        let squares = 0;
        let rows = 0;
        let x0 = w;
        let x1 = -1;
        let open = 0;
        while (head < tail) {
            const i = queue[head++]!;
            const x = i % w;
            const light = (d[i * 4]! + d[i * 4 + 1]! + d[i * 4 + 2]!) / 3;
            sum += light;
            squares += light * light;
            rows += (i - x) / w;
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            // Open underneath: nothing of the pet below it, past the pale pixels it shades into.
            // A dark outline stops the look, so a white body inside its outline is never open.
            for (let k = 1, j = i + w; k <= S.openReach; k++, j += w) {
                if (j >= n || !solid(j)) {
                    open++;
                    break;
                }
                if (d[j * 4]! < S.pale || d[j * 4 + 1]! < S.pale || d[j * 4 + 2]! < S.pale) break;
            }
            for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
                if (j < 0 || j >= n || seen[j] || !white(j)) continue;
                seen[j] = 1;
                queue[tail++] = j;
            }
        }
        if (tail < pet * S.largest) continue;
        const mean = sum / tail;
        if (Math.sqrt(Math.max(0, squares / tail - mean * mean)) > S.flat) continue;
        if ((rows / tail - top) / Math.max(1, bottom - top) < S.low) continue;
        // Ground between the legs is open underneath, to where the ground or the floor was; a white
        // belly or a white body is closed by the pet's own outline.
        if (open < Math.max(S.openLeast, (x1 - x0 + 1) * S.openShare)) continue;
        for (let k = 0; k < tail; k++) gone[queue[k]!] = 1;
        removed += tail;
    }
    if (removed === 0) return 0;
    // Its rim too, the pale pixels it shades into at the pet's edge, then a softened edge.
    for (let i = 0; i < n; i++) {
        if (!gone[i]) continue;
        const x = i % w;
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
            if (j < 0 || j >= n || gone[j]) continue;
            const pale = d[j * 4]! >= S.white - 30 && d[j * 4 + 1]! >= S.white - 30 && d[j * 4 + 2]! >= S.white - 30;
            if (pale) gone[j] = 2;
        }
    }
    for (let i = 0; i < n; i++) if (gone[i]) d[i * 4 + 3] = 0;
    return removed;
};

/** What `cleanUnderneath` took. */
export interface Underneath {
    /** Pixels of floor taken from under the feet, 0 when there was none. */
    floor: number;
    /** Pixels of white ground taken from between the legs or under the body. */
    ground: number;
}

/** Takes away what the model painted under and around the pet that is not the pet: the floor under
 *  its feet and white ground left between its legs. In place, on a picture already cut out. */
export const cleanUnderneath = (d: Uint8Array | Uint8ClampedArray, w: number, h: number): Underneath => {
    const floor = removeFloor(d, w, h).removed;
    const ground = removeStrandedGround(d, w, h);
    return { floor, ground };
};
