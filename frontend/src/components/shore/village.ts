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
    hall: [316, 156, 266, 202],
    nest: [70, 492, 235, 246],
    training: [441, 465, 254, 176],
    bag: [828, 418, 188, 180],
    arena: [1184, 324, 359, 215],
    stones: [1301, 547, 293, 234],
    tower: [1480, 137, 55, 164],
};

/** The full moon, which is the Pulse: its centre and radius. On the right of the sky, but in from
 *  the corner, where a short wide window would crop it up under the HUD's wallet and sound keys. */
export const MOON = { x: 1102, y: 171, r: 52 } as const;

/** The lighthouse's lamp, where its flash is drawn on every drand round. */
export const LAMP = { x: 991, y: 270 } as const;

/** Where a village wider than the screen opens, across the frame: a little right of centre, so a
 *  phone sees the market, the pier, the lighthouse and the moon (the Pulse) together. */
export const OPEN_ON_X = 960;

/** How far down the painting stays put when a wide window crops its sky and sand: 30% of what
 *  is cut comes off the top, so the moon stays whole under the HUD and the foreground gives way
 *  first. */
export const CROP_FROM_TOP = 0.3;

/** The band of open ground the pets walk on, in percent of the painting: the grass and the
 *  paths in front of the training yard and the market, clear of the stones in their corner,
 *  behind the dock. */
export const WALK = { x: { min: 24, max: 76 }, y: { min: 67, max: 78 } } as const;

/** A box as percentages of the frame, for CSS. */
export const percentBox = ([x, y, w, h]: Box) => ({
    left: `${(x / FRAME.width) * 100}%`,
    top: `${(y / FRAME.height) * 100}%`,
    width: `${(w / FRAME.width) * 100}%`,
    height: `${(h / FRAME.height) * 100}%`,
});
