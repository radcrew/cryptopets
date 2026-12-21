import type { PlaceId } from '@constants/places';

/**
 * Where everything on the Sky Islands stands (docs/plan-sky-islands.md, Scene architecture). The
 * home screen is one painting of the islands, and the layout is what was measured off it: where
 * each place's island is, where its sign hangs, the paths its pets walk on, where the painted
 * waterfalls pour and where the Pulse crystal floats. There is one painting for a wide scene and
 * one for a tall one (a phone, a tablet held upright), so there are two layouts. A painting made
 * again (a season, a repaint) must keep its layout, or the layout has to be measured again.
 *
 * Every number is in the painting's frame: its width and height, in its own units.
 */

/** A box in the frame: its middle, its width and its height. */
export type Box = { x: number; y: number; w: number; h: number };

/** A place on the painting: its island (the button that opens it; its hover glow fills it) and
 *  the middle of its sign. */
export type Spot = {
    island: Box;
    sign: readonly [number, number];
};

/** A point on the painting, in the frame. */
export type Point = readonly [number, number];

/**
 * The paths pets walk on: points on the painting and the lines between them, traced along each
 * island's grass and over its painted bridges, so a pet only ever walks where there is ground and
 * never steps off into the sky. `homes` names the points on each place's island where a pet may
 * stop and rest; the others are on a bridge or at its end, walked over but never stood on.
 */
export type Paths = {
    points: Readonly<Record<string, Point>>;
    links: readonly (readonly [string, string])[];
    homes: Readonly<Partial<Record<PlaceId, readonly string[]>>>;
};

/** A painted waterfall: the middle of the lip it pours from, its width, and how far it falls. */
export type Fall = { x: number; y: number; w: number; h: number };

export type Layout = {
    name: 'wide' | 'tall';
    frame: { width: number; height: number };
    places: Readonly<Record<PlaceId, Spot>>;
    /** The painted Pulse crystal: its middle and its height. */
    pulse: Box;
    falls: readonly Fall[];
    /** The part of the painting that must stay clear of the HUD and the dock: the islands below
     *  their roofs, and their signs. Above it, `sky` is the highest point that must still be on
     *  screen, though it may pass under the HUD, whose middle is open: the tip of the Pulse's
     *  crystal, or the Tower's roof. The rest is sky and cloud, and may be cut. */
    keep: { left: number; top: number; right: number; bottom: number; sky: number };
    paths: Paths;
    /** Where a notice hangs on the painting (its middle), where the HUD leaves no room for one
     *  above the islands; without it, a notice hangs under the HUD's left end. */
    notice?: readonly [number, number];
};

/** The islands as the approved mockup has them: the Arena in the middle with the Pulse far above it,
 *  the Training ground and the Hall of Champions to its left, the Ledger Stones and the Nest below
 *  it, the Market to its right, and the Tower apart in the sky. */
export const WIDE: Layout = {
    name: 'wide',
    frame: { width: 1600, height: 900 },
    places: {
        tower: { island: { x: 1230, y: 238, w: 336, h: 305 }, sign: [1242, 367] },
        training: {
            island: { x: 482, y: 316, w: 301, h: 180 },
            sign: [469, 414],
        },
        arena: {
            island: { x: 813, y: 340, w: 484, h: 320 },
            sign: [922, 508],
        },
        hall: {
            island: { x: 199, y: 457, w: 352, h: 227 },
            sign: [164, 547],
        },
        market: {
            island: { x: 1412, y: 465, w: 348, h: 211 },
            sign: [1366, 600],
        },
        stones: {
            island: { x: 564, y: 598, w: 355, h: 148 },
            sign: [566, 688],
        },
        nest: {
            island: { x: 1076, y: 574, w: 441, h: 258 },
            sign: [1094, 699],
        },
    },
    pulse: { x: 810, y: 71, w: 40, h: 88 },
    falls: [
        { x: 488, y: 391, w: 35, h: 141 },
        { x: 617, y: 414, w: 31, h: 102 },
        { x: 168, y: 562, w: 47, h: 125 },
        { x: 688, y: 664, w: 39, h: 109 },
        { x: 887, y: 750, w: 31, h: 55 },
        { x: 1207, y: 680, w: 35, h: 148 },
        { x: 1469, y: 555, w: 43, h: 133 },
        { x: 1221, y: 344, w: 20, h: 78 },
    ],
    keep: { left: 20, top: 110, right: 1585, bottom: 715, sky: 25 },
    paths: {
        points: {
            tr1: [380, 345], tr2: [455, 362], tr3: [540, 356], tr4: [595, 340], trB: [408, 380],
            b1: [340, 404], hl1: [280, 432], hl2: [302, 476], hl3: [245, 522], hl4: [160, 535],
            hl5: [85, 520], hlB: [292, 548], b2: [345, 576], st1: [408, 606], st2: [455, 640],
            st3: [560, 662], st4: [675, 645], st5: [700, 592], b3: [760, 532], ar1: [725, 445],
            ar2: [825, 474], ar3: [920, 452], ar4: [1000, 425], ne1: [965, 650], ne2: [1005, 678],
            ne3: [1110, 670], ne4: [1210, 650], ne5: [1262, 612], b4: [1315, 585], bg1: [1362, 560],
            bg2: [1300, 522], bg3: [1420, 536], bg4: [1540, 515],
        },
        links: [
            ['tr1', 'tr2'], ['tr2', 'tr3'], ['tr3', 'tr4'], ['tr1', 'trB'], ['trB', 'b1'],
            ['b1', 'hl1'], ['hl1', 'hl2'], ['hl2', 'hl3'], ['hl3', 'hl4'], ['hl4', 'hl5'],
            ['hl3', 'hlB'], ['hlB', 'b2'], ['b2', 'st1'], ['st1', 'st2'], ['st2', 'st3'],
            ['st3', 'st4'], ['st4', 'st5'], ['st5', 'b3'], ['b3', 'ar2'], ['ar1', 'ar2'],
            ['ar2', 'ar3'], ['ar3', 'ar4'], ['ne1', 'ne2'], ['ne2', 'ne3'], ['ne3', 'ne4'],
            ['ne4', 'ne5'], ['ne5', 'b4'], ['b4', 'bg1'], ['bg1', 'bg2'], ['bg1', 'bg3'],
            ['bg3', 'bg4'],
        ],
        homes: {
            training: ['tr1', 'tr2', 'tr3', 'tr4'],
            hall: ['hl2', 'hl3', 'hl4', 'hl5'],
            stones: ['st2', 'st3', 'st4'],
            arena: ['ar1', 'ar2', 'ar3', 'ar4'],
            nest: ['ne1', 'ne2', 'ne3', 'ne4'],
            market: ['bg2', 'bg3', 'bg4'],
        },
    },
};

/** The same islands as a path up the sky, for a scene taller than it is wide: the Tower at the
 *  top with the Pulse far off in the sky beside it, the Hall of Champions and the Training ground
 *  below it, the Ledger Stones, the Arena in the middle, and the Market and the Nest at the bottom.
 *  Its `keep` starts at the crystal's tip, so the crystal stays clear of the HUD on a phone. */
export const TALL: Layout = {
    name: 'tall',
    frame: { width: 900, height: 1600 },
    places: {
        tower: { island: { x: 440, y: 215, w: 400, h: 300 }, sign: [300, 300] },
        hall: {
            island: { x: 481, y: 400, w: 288, h: 175 },
            sign: [575, 455],
        },
        training: {
            island: { x: 312, y: 500, w: 240, h: 200 },
            sign: [288, 552],
        },
        stones: {
            island: { x: 612, y: 660, w: 250, h: 220 },
            sign: [612, 737],
        },
        arena: {
            island: { x: 400, y: 940, w: 560, h: 300 },
            sign: [587, 1075],
        },
        market: {
            island: { x: 285, y: 1250, w: 320, h: 230 },
            sign: [290, 1385],
        },
        nest: {
            island: { x: 678, y: 1235, w: 380, h: 280 },
            sign: [762, 1375],
        },
    },
    pulse: { x: 697, y: 128, w: 62, h: 104 },
    falls: [
        { x: 331, y: 300, w: 25, h: 100 },
        { x: 541, y: 469, w: 19, h: 44 },
        { x: 322, y: 562, w: 19, h: 56 },
        { x: 431, y: 525, w: 12, h: 50 },
        { x: 240, y: 1000, w: 44, h: 112 },
        { x: 190, y: 1006, w: 19, h: 87 },
        { x: 685, y: 962, w: 19, h: 87 },
        { x: 169, y: 1331, w: 25, h: 87 },
        { x: 394, y: 1319, w: 37, h: 137 },
        { x: 512, y: 1387, w: 37, h: 106 },
    ],
    keep: { left: 100, top: 77, right: 880, bottom: 1400, sky: 56 },
    notice: [245, 690],
    paths: {
        points: {
            ha1: [365, 405], ha2: [440, 420], ha3: [560, 428], js: [418, 456], tn1: [245, 500],
            tn2: [320, 512], tn3: [392, 484], tb: [452, 497], b1: [495, 540], sn1: [540, 592],
            sn2: [528, 650], sn3: [600, 690], sn4: [690, 668], an1: [170, 900], an2: [260, 975],
            an3: [330, 1025], an4: [445, 1048], an5: [560, 1022], an6: [640, 1000], b2: [375, 1110],
            bg0: [310, 1165], bg1: [385, 1205], bg2: [415, 1280], bg3: [360, 1320],
            bg4: [290, 1330], bg5: [215, 1318], nt0: [560, 1250], nt1: [705, 1300],
            nt2: [775, 1305], nt3: [840, 1280],
        },
        links: [
            ['ha1', 'ha2'], ['ha2', 'ha3'], ['ha2', 'js'], ['js', 'tn3'], ['tn1', 'tn2'],
            ['tn2', 'tn3'], ['tn3', 'tb'], ['js', 'tb'], ['tb', 'b1'], ['b1', 'sn1'],
            ['sn1', 'sn2'], ['sn2', 'sn3'], ['sn3', 'sn4'], ['an1', 'an2'], ['an2', 'an3'],
            ['an3', 'an4'], ['an4', 'an5'], ['an5', 'an6'], ['an4', 'b2'], ['b2', 'bg0'],
            ['bg0', 'bg1'], ['bg1', 'bg2'], ['bg2', 'bg3'], ['bg3', 'bg4'], ['bg4', 'bg5'],
            ['nt0', 'nt1'], ['nt1', 'nt2'], ['nt2', 'nt3'],
        ],
        homes: {
            hall: ['ha1', 'ha2', 'ha3'],
            training: ['tn1', 'tn2', 'tn3'],
            stones: ['sn2', 'sn3', 'sn4'],
            arena: ['an1', 'an2', 'an3', 'an5', 'an6'],
            market: ['bg2', 'bg3', 'bg4', 'bg5'],
            nest: ['nt0', 'nt1', 'nt2', 'nt3'],
        },
    },
};

/** A scene at least this much wider than it is tall, between the HUD and the dock, takes the wide
 *  painting. */
const WIDE_FROM = 1;

/** How far below the scene's top edge the painting's `sky` point stays, in pixels. */
const SKY_MARGIN = 8;

/** Where the painting stands on the scene, in pixels. */
export type Fit = { layout: Layout; left: number; top: number; width: number; height: number };

/** Where a span of `size` starts on one of `span`: as wanted, but pulled back so it covers the span
 *  if it can, and centred if it cannot. */
const settle = (wanted: number, size: number, span: number) =>
    size >= span ? Math.min(0, Math.max(span - size, wanted)) : (span - size) / 2;

/**
 * The painting that suits the scene, scaled to cover the scene where it can, but never so large
 * that its islands (`keep`) leave the room between the HUD (`top`) and the dock (`bottom`) or its
 * `sky` point leaves the screen, and placed with its islands centred in that room as far as those
 * allow. Where the scene is a very different shape from the painting, the painting stops short of
 * an edge and the ground round it carries on its colours (usePaintingEdges).
 */
export const fitWorld = (scene: { width: number; height: number }, space: { top: number; bottom: number }): Fit => {
    const room = { top: space.top, height: Math.max(1, scene.height - space.top - space.bottom) };
    const layout = scene.width / room.height >= WIDE_FROM ? WIDE : TALL;
    const { frame, keep } = layout;
    const floor = scene.height - space.bottom;
    const cover = Math.max(scene.width / frame.width, scene.height / frame.height);
    const fits = Math.min(
        scene.width / (keep.right - keep.left),
        room.height / (keep.bottom - keep.top),
        (floor - SKY_MARGIN) / (keep.bottom - keep.sky),
    );
    const scale = Math.min(cover, fits);
    const width = frame.width * scale;
    const height = frame.height * scale;
    const left = settle(scene.width / 2 - ((keep.left + keep.right) / 2) * scale, width, scene.width);
    const wanted = settle(room.top + room.height / 2 - ((keep.top + keep.bottom) / 2) * scale, height, scene.height);
    // The sky point on screen and the islands under the HUD, and the signs above the dock.
    const highest = Math.max(SKY_MARGIN - keep.sky * scale, space.top - keep.top * scale);
    const lowest = floor - keep.bottom * scale;
    const top = Math.min(lowest, Math.max(highest, wanted));
    return { layout, width, height, left, top };
};

/** A box as CSS, in percent of the frame. */
export const boxStyle = ({ frame }: Layout, box: Box) => ({
    left: `${((box.x - box.w / 2) / frame.width) * 100}%`,
    top: `${((box.y - box.h / 2) / frame.height) * 100}%`,
    width: `${(box.w / frame.width) * 100}%`,
    height: `${(box.h / frame.height) * 100}%`,
});
