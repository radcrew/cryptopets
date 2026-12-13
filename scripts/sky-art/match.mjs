// Gives a pose its species' colours (docs/plan-sky-islands.md, Making the art). A pose is painted
// from the species' idle picture, but a seed can drift its coat (a grey lynx painted tan, a
// blue-grey husky turned violet). Over the animal's own pixels, the pose's tint is moved onto the
// idle picture's: in CIELAB, the two colour axes are shifted and scaled so their mean and spread
// match the idle's, and lightness is left alone, so the pose keeps its own light, shade and detail
// and only its cast changes. Pixels the screen keyed out are left as they are.

/** sRGB (0 to 255) to CIELAB, D65. */
const toLab = (r, g, b) => {
    const lin = (c) => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const [R, G, B] = [lin(r), lin(g), lin(b)];
    const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
    const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
    const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
    const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};

/** CIELAB, D65, to sRGB (0 to 255), clamped. */
const fromLab = (L, a, b) => {
    const y = (L + 16) / 116;
    const x = a / 500 + y;
    const z = y - b / 200;
    const inv = (t) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
    const [X, Y, Z] = [inv(x) * 0.95047, inv(y), inv(z) * 1.08883];
    const R = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
    const G = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
    const B = 0.0557 * X - 0.204 * Y + 1.057 * Z;
    const gamma = (v) => {
        const c = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
        return Math.round(Math.min(1, Math.max(0, c)) * 255);
    };
    return [gamma(R), gamma(G), gamma(B)];
};

/** The mean and spread of the colour axes over the opaque pixels of an RGBA buffer. */
const chromaOf = (rgba) => {
    let n = 0;
    const sum = [0, 0];
    const sq = [0, 0];
    for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] < 200) continue;
        const [, a, b] = toLab(rgba[i], rgba[i + 1], rgba[i + 2]);
        n++;
        sum[0] += a;
        sum[1] += b;
        sq[0] += a * a;
        sq[1] += b * b;
    }
    if (n === 0) return null;
    const mean = sum.map((s) => s / n);
    const spread = sq.map((s, k) => Math.sqrt(Math.max(1e-6, s / n - mean[k] ** 2)));
    return { mean, spread };
};

/**
 * Moves the tint of `rgba` (the pose, keyed, in place) onto that of `reference` (the species'
 * idle picture, keyed): each colour axis is centred on the reference's mean with the reference's
 * spread. Returns how far the mean tint moved, in CIELAB units, for the build's log.
 */
export const matchTint = (rgba, reference) => {
    const from = chromaOf(rgba);
    const to = chromaOf(reference);
    if (!from || !to) return 0;
    const scale = from.spread.map((s, k) => to.spread[k] / s);
    for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] === 0) continue;
        const [L, a, b] = toLab(rgba[i], rgba[i + 1], rgba[i + 2]);
        const [r, g, bl] = fromLab(L, (a - from.mean[0]) * scale[0] + to.mean[0], (b - from.mean[1]) * scale[1] + to.mean[1]);
        rgba[i] = r;
        rgba[i + 1] = g;
        rgba[i + 2] = bl;
    }
    return Math.hypot(to.mean[0] - from.mean[0], to.mean[1] - from.mean[1]);
};
