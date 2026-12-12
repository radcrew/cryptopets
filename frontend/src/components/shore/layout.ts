import type { PlaceId } from '@constants/places';

/**
 * Where everything on the Sky Islands stands (docs/plan-sky-islands.md, Scene architecture). The
 * layout is fixed and the art can change: a theme puts its pictures in these slots. There are two
 * frames, one for a wide scene and one for a tall one (a phone, a tablet held upright), and the
 * scene fits whichever suits its shape whole between the HUD and the dock, so nothing pans and
 * the page never scrolls.
 */

/** An island's or the Pulse's middle, and how wide it is drawn, in the frame. Its height follows
 *  its picture. */
export type Slot = { x: number; y: number; w: number };

/** A rope bridge from one point to another in the frame, sagging by `sag` at its middle. Its ends
 *  tuck under the islands' rims. */
export type Bridge = { from: readonly [number, number]; to: readonly [number, number]; sag: number };

export type Layout = {
    name: 'wide' | 'tall';
    frame: { width: number; height: number };
    islands: Readonly<Record<PlaceId, Slot>>;
    pulse: Slot;
    bridges: readonly Bridge[];
};

/** The islands as the approved mockup has them: the Arena in the middle with the Pulse above it,
 *  the Training ground and the Hall of Champions to its left, the Ledger Stones and the Nest below
 *  it, the Shop to its right, and the Tower apart in the sky. */
export const WIDE: Layout = {
    name: 'wide',
    frame: { width: 1600, height: 900 },
    islands: {
        tower: { x: 1290, y: 215, w: 260 },
        training: { x: 445, y: 300, w: 300 },
        arena: { x: 800, y: 385, w: 480 },
        hall: { x: 190, y: 525, w: 320 },
        bag: { x: 1425, y: 520, w: 320 },
        stones: { x: 560, y: 665, w: 300 },
        nest: { x: 1080, y: 665, w: 360 },
    },
    pulse: { x: 800, y: 105, w: 58 },
    bridges: [
        { from: [300, 470], to: [370, 395], sag: 8 },
        { from: [320, 585], to: [450, 650], sag: 14 },
        { from: [590, 330], to: [640, 345], sag: 4 },
        { from: [700, 540], to: [650, 610], sag: 6 },
        { from: [930, 540], to: [990, 610], sag: 6 },
        { from: [700, 705], to: [925, 705], sag: 22 },
        { from: [1235, 650], to: [1300, 585], sag: 8 },
    ],
};

/** The same islands as a path up the sky, for a scene taller than it is wide. The frame runs on
 *  below the Nest, so a notice above the dock does not cover it. */
export const TALL: Layout = {
    name: 'tall',
    frame: { width: 900, height: 1640 },
    islands: {
        tower: { x: 680, y: 150, w: 230 },
        hall: { x: 230, y: 330, w: 300 },
        training: { x: 650, y: 445, w: 280 },
        arena: { x: 430, y: 720, w: 520 },
        stones: { x: 210, y: 1060, w: 300 },
        bag: { x: 680, y: 1030, w: 290 },
        nest: { x: 440, y: 1300, w: 380 },
    },
    pulse: { x: 430, y: 470, w: 50 },
    bridges: [
        { from: [360, 400], to: [530, 455], sag: 12 },
        { from: [590, 560], to: [570, 600], sag: 4 },
        { from: [300, 880], to: [250, 975], sag: 6 },
        { from: [620, 870], to: [650, 935], sag: 4 },
        { from: [290, 1130], to: [330, 1215], sag: 6 },
        { from: [610, 1130], to: [560, 1210], sag: 6 },
    ],
};

/** A scene at least this much wider than it is tall, between the HUD and the dock, takes the wide
 *  frame. */
const WIDE_FROM = 1;

export type Fit = { layout: Layout; left: number; top: number; width: number; height: number };

/**
 * The frame that suits the scene, scaled to fit whole in the room between the HUD (`top`) and the
 * dock (`bottom`) and centred in it.
 */
export const fitWorld = (scene: { width: number; height: number }, space: { top: number; bottom: number }): Fit => {
    const room = { width: scene.width, height: Math.max(1, scene.height - space.top - space.bottom) };
    const layout = room.width / room.height >= WIDE_FROM ? WIDE : TALL;
    const scale = Math.min(room.width / layout.frame.width, room.height / layout.frame.height);
    const width = layout.frame.width * scale;
    const height = layout.frame.height * scale;
    return { layout, width, height, left: (scene.width - width) / 2, top: space.top + (room.height - height) / 2 };
};

/** An island's box as CSS: its middle and its width, in percent of the frame. */
export const islandBox = (layout: Layout, id: PlaceId) => slotBox(layout, layout.islands[id]);

/** A slot as CSS: its middle and its width, in percent of the frame (the element centres itself). */
export const slotBox = ({ frame }: Layout, slot: Slot) => ({
    left: `${(slot.x / frame.width) * 100}%`,
    top: `${(slot.y / frame.height) * 100}%`,
    width: `${(slot.w / frame.width) * 100}%`,
});

/** Where pets may walk on an island: its lawn, given as fractions of its picture, in percent of
 *  the frame across (`reach`) and down (`lane`). */
export const lawnOn = (
    layout: Layout,
    id: PlaceId,
    { aspect, lawn }: { aspect: number; lawn: { x: readonly [number, number]; y: readonly [number, number] } },
) => {
    const slot = layout.islands[id];
    const h = slot.w * aspect;
    const left = slot.x - slot.w / 2;
    const top = slot.y - h / 2;
    const across = (f: number) => ((left + f * slot.w) / layout.frame.width) * 100;
    const down = (f: number) => ((top + f * h) / layout.frame.height) * 100;
    return { reach: { min: across(lawn.x[0]), max: across(lawn.x[1]) }, lane: { min: down(lawn.y[0]), max: down(lawn.y[1]) } };
};
