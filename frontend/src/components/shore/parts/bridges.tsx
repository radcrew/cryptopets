import React from 'react';

import type { Bridge, Layout } from '../layout';
import styles from './bridges.module.css';

/** How far apart the planks are, and their size, in the layout's frame. */
const PLANK_GAP = 15;
const PLANK = { along: 10, across: 34 };
/** How far each rope runs from the bridge's middle line. */
const ROPE_OFFSET = 19;

type Point = { x: number; y: number };

/** A bridge's curve: a quadratic from `from` to `to`, sagging by `sag` at its middle. */
const curve = ({ from, to, sag }: Bridge) => {
    const control: Point = { x: (from[0] + to[0]) / 2, y: (from[1] + to[1]) / 2 + sag * 2 };
    const a: Point = { x: from[0], y: from[1] };
    const b: Point = { x: to[0], y: to[1] };
    const at = (t: number): Point => ({
        x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * control.x + t ** 2 * b.x,
        y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * control.y + t ** 2 * b.y,
    });
    const tangent = (t: number): Point => ({
        x: 2 * (1 - t) * (control.x - a.x) + 2 * t * (b.x - control.x),
        y: 2 * (1 - t) * (control.y - a.y) + 2 * t * (b.y - control.y),
    });
    return { a, b, control, at, tangent };
};

/** The curve moved sideways by `d` along its normal, for a rope. */
const offsetPath = (bridge: Bridge, d: number) => {
    const { a, b, control, tangent } = curve(bridge);
    const shift = (p: Point, t: number): Point => {
        const tan = tangent(t);
        const len = Math.hypot(tan.x, tan.y) || 1;
        return { x: p.x - (tan.y / len) * d, y: p.y + (tan.x / len) * d };
    };
    const p0 = shift(a, 0);
    const p1 = shift(control, 0.5);
    const p2 = shift(b, 1);
    return `M${p0.x} ${p0.y}Q${p1.x} ${p1.y} ${p2.x} ${p2.y}`;
};

const RopeBridge: React.FC<{ bridge: Bridge }> = ({ bridge }) => {
    const { at, tangent } = curve(bridge);
    const length = Math.hypot(bridge.to[0] - bridge.from[0], bridge.to[1] - bridge.from[1]);
    const count = Math.max(2, Math.floor(length / PLANK_GAP));
    const planks = Array.from({ length: count + 1 }, (_, i) => {
        const t = i / count;
        const p = at(t);
        const tan = tangent(t);
        return { ...p, angle: (Math.atan2(tan.y, tan.x) * 180) / Math.PI };
    });
    return (
        <g>
            <path className={styles.shadow} d={offsetPath(bridge, 0)} />
            {planks.map((p, i) => (
                <rect
                    key={i}
                    className={styles.plank}
                    x={-PLANK.along / 2}
                    y={-PLANK.across / 2}
                    width={PLANK.along}
                    height={PLANK.across}
                    rx={2.5}
                    transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${p.angle.toFixed(1)})`}
                />
            ))}
            <path className={styles.rope} d={offsetPath(bridge, -ROPE_OFFSET)} />
            <path className={styles.rope} d={offsetPath(bridge, ROPE_OFFSET)} />
        </g>
    );
};

/**
 * The rope bridges between the islands, drawn in code along a sagging curve rather than painted,
 * so they fit every layout (docs/plan-sky-islands.md, Scene architecture). They sit under the
 * islands, whose rims hide their ends. Pure decoration.
 */
const Bridges: React.FC<{ layout: Layout }> = ({ layout }) => (
    <svg
        className={styles.bridges}
        viewBox={`0 0 ${layout.frame.width} ${layout.frame.height}`}
        preserveAspectRatio="none"
        aria-hidden
    >
        {layout.bridges.map((bridge) => (
            <RopeBridge key={`${bridge.from.join()}-${bridge.to.join()}`} bridge={bridge} />
        ))}
    </svg>
);

export default Bridges;
