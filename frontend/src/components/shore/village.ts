import type { PlaceId } from '@constants/places';

/**
 * The Shore's village painting (assets/isle/shore/village.webp) and the points on it, measured
 * off the painting itself (docs/plan-moonlit-isle.md). Everything is in the painting's own frame,
 * 1600 by 900, so whatever is drawn or tapped over it stays on what it belongs to at any size.
 * A new painting must keep this layout, or these points have to be measured again.
 */
export const FRAME = { width: 1600, height: 900 } as const;

/** A box in the frame: left, top, width, height. */
export type Box = readonly [x: number, y: number, w: number, h: number];

/** Each place's building in the painting, and the area that opens it. */
export const PLACE_BOXES: Readonly<Record<PlaceId, Box>> = {
    hall: [199, 148, 141, 223],
    nest: [246, 531, 145, 106],
    training: [512, 484, 90, 118],
    stones: [699, 469, 149, 136],
    bag: [934, 426, 129, 137],
    team: [1082, 523, 195, 122],
    arena: [1227, 332, 328, 195],
    tower: [1230, 156, 59, 164],
};

/** The full moon, which is the Pulse: its centre and radius. */
export const MOON = { x: 799, y: 119, r: 69 } as const;

/** The lighthouse's lamp, where its flash is drawn on every drand round. */
export const LAMP = { x: 1010, y: 276 } as const;

/** How far down the painting stays put when a wide window crops its sky and sand: 30% of what
 *  is cut comes off the top, so the moon stays whole under the HUD and the foreground gives way
 *  first. */
export const CROP_FROM_TOP = 0.3;

/** The band of open ground the pets walk on, in percent of the painting: in front of the
 *  stones, the pier and the camp, behind the dock. */
export const WALK = { x: { min: 24, max: 76 }, y: { min: 67, max: 78 } } as const;

/** A box as percentages of the frame, for CSS. */
export const percentBox = ([x, y, w, h]: Box) => ({
    left: `${(x / FRAME.width) * 100}%`,
    top: `${(y / FRAME.height) * 100}%`,
    width: `${(w / FRAME.width) * 100}%`,
    height: `${(h / FRAME.height) * 100}%`,
});
