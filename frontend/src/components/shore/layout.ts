import type { PlaceId } from '@constants/places';

/**
 * Where everything on the Sky Islands stands (docs/plan-sky-islands.md, Scene architecture). The
 * home screen is one painting of the islands, and the layout is what was measured off it: where
 * each place's island is, where its sign hangs, the lawn its pets walk on, where the painted
 * waterfalls pour and where the Pulse crystal floats. There is one painting for a wide scene and
 * one for a tall one (a phone, a tablet held upright), so there are two layouts. A painting made
 * again (a season, a repaint) must keep its layout, or the layout has to be measured again.
 *
 * Every number is in the painting's frame: its width and height, in its own units.
 */

/** A box in the frame: its middle, its width and its height. */
export type Box = { x: number; y: number; w: number; h: number };

/** A place on the painting: its island (the button that opens it; its hover glow fills it), the
 *  middle of its sign, and the open grass its pets may walk on, if any. */
export type Spot = {
    island: Box;
    sign: readonly [number, number];
    lawn?: Box;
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
    /** Where a notice hangs on the painting (its middle), where the HUD leaves no room for one
     *  above the islands; without it, a notice hangs under the HUD's left end. */
    notice?: readonly [number, number];
};

/** The islands as the approved mockup has them: the Arena in the middle with the Pulse far above it,
 *  the Training ground and the Hall of Champions to its left, the Ledger Stones and the Nest below
 *  it, the Shop to its right, and the Tower apart in the sky. */
export const WIDE: Layout = {
    name: 'wide',
    frame: { width: 1600, height: 900 },
    places: {
        tower: { island: { x: 1230, y: 238, w: 336, h: 305 }, sign: [1242, 367] },
        training: {
            island: { x: 482, y: 316, w: 301, h: 180 },
            sign: [469, 414],
            lawn: { x: 488, y: 354, w: 234, h: 34 },
        },
        arena: {
            island: { x: 813, y: 340, w: 484, h: 320 },
            sign: [922, 508],
            lawn: { x: 867, y: 445, w: 328, h: 47 },
        },
        hall: {
            island: { x: 199, y: 457, w: 352, h: 227 },
            sign: [164, 547],
            lawn: { x: 301, y: 500, w: 133, h: 47 },
        },
        bag: {
            island: { x: 1412, y: 465, w: 348, h: 211 },
            sign: [1366, 600],
            lawn: { x: 1291, y: 531, w: 149, h: 46 },
        },
        stones: {
            island: { x: 564, y: 598, w: 355, h: 148 },
            sign: [566, 688],
            lawn: { x: 570, y: 621, w: 266, h: 55 },
        },
        nest: {
            island: { x: 1076, y: 574, w: 441, h: 258 },
            sign: [1094, 699],
            lawn: { x: 1201, y: 641, w: 164, h: 47 },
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
};

/** The same islands as a path up the sky, for a scene taller than it is wide: the Tower at the
 *  top with the Pulse far off in the sky beside it, the Hall of Champions and the Training ground
 *  below it, the Ledger Stones, the Arena in the middle, and the Shop and the Nest at the bottom.
 *  Its `keep` starts at the crystal's tip, so the crystal stays clear of the HUD on a phone. */
export const TALL: Layout = {
    name: 'tall',
    frame: { width: 900, height: 1600 },
    places: {
        tower: { island: { x: 440, y: 215, w: 400, h: 300 }, sign: [300, 300] },
        hall: {
            island: { x: 481, y: 400, w: 288, h: 175 },
            sign: [575, 455],
            lawn: { x: 400, y: 418, w: 100, h: 30 },
        },
        training: {
            island: { x: 312, y: 500, w: 240, h: 200 },
            sign: [288, 552],
            lawn: { x: 297, y: 490, w: 156, h: 37 },
        },
        stones: {
            island: { x: 612, y: 660, w: 250, h: 220 },
            sign: [612, 737],
            lawn: { x: 619, y: 646, w: 212, h: 60 },
        },
        arena: {
            island: { x: 400, y: 940, w: 560, h: 300 },
            sign: [587, 1075],
            lawn: { x: 425, y: 1030, w: 450, h: 40 },
        },
        bag: {
            island: { x: 285, y: 1250, w: 320, h: 230 },
            sign: [290, 1385],
            lawn: { x: 300, y: 1320, w: 225, h: 44 },
        },
        nest: {
            island: { x: 678, y: 1235, w: 380, h: 280 },
            sign: [762, 1375],
            lawn: { x: 781, y: 1300, w: 162, h: 48 },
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

/** Where pets may walk on a lawn, in percent of the frame across (`reach`) and down (`lane`). */
export const lawnOn = ({ frame }: Layout, lawn: Box) => ({
    reach: { min: ((lawn.x - lawn.w / 2) / frame.width) * 100, max: ((lawn.x + lawn.w / 2) / frame.width) * 100 },
    lane: { min: ((lawn.y - lawn.h / 2) / frame.height) * 100, max: ((lawn.y + lawn.h / 2) / frame.height) * 100 },
});
