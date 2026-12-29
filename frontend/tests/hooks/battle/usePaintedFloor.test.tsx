import { render } from '@testing-library/react';
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePaintedFloor, type FloorSpan } from '@hooks/battle/usePaintedFloor';

/**
 * The fight and result scenes laid out their pets for the room they had, while their arena
 * painting covered the panel from its foot, so on a wide window the pets stood on the court's
 * front wall. The hook frames the painting so its floor lies under what the pets stand on.
 * The test browser lays nothing out, so each box is given here: the panel's from its data-w and
 * data-h, scaled on screen by data-scale as a scene growing in is, and each mark's from data-at.
 */

const sizes = new Map<string, PropertyDescriptor | undefined>();
const stub = (name: 'clientWidth' | 'clientHeight' | 'offsetHeight', read: (el: HTMLElement) => number) => {
    sizes.set(name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name));
    Object.defineProperty(HTMLElement.prototype, name, {
        configurable: true,
        get(this: HTMLElement) {
            return read(this);
        },
    });
};

beforeEach(() => {
    stub('clientWidth', (el) => Number(el.dataset.w ?? 0));
    stub('clientHeight', (el) => Number(el.dataset.h ?? 0));
    stub('offsetHeight', (el) => Number(el.dataset.h ?? 0));
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const panel = this.closest<HTMLElement>('[data-h]')!;
        const scale = Number(panel.dataset.scale ?? 1);
        const [top, height] = this.dataset.at ? this.dataset.at.split(',').map(Number) : [0, Number(this.dataset.h)];
        return { top: top! * scale, height: height! * scale, bottom: (top! + height!) * scale, left: 0, right: 100, width: 100, x: 0, y: top! * scale, toJSON() {} } as DOMRect;
    });
});

afterEach(() => {
    vi.restoreAllMocks();
    for (const [name, descriptor] of sizes) {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
    }
    sizes.clear();
});

/** A panel 1000 by 500, its painting 16:9, with marks at `[top, height]` and a share of it. */
const Scene: React.FC<{ floor: number | FloorSpan; marks: { at: [number, number]; ground?: string }[]; scale?: number }> = ({ floor, marks, scale }) => {
    const [panel, setPanel] = useState<HTMLDivElement | null>(null);
    usePaintedFloor(panel, floor);
    return (
        <div ref={setPanel} data-testid="panel" data-w={1000} data-h={500} data-scale={scale}>
            {marks.map((mark, i) => (
                <span key={i} data-at={mark.at.join(',')} data-ground={mark.ground ?? ''} />
            ))}
        </div>
    );
};

/** Where the painting stands, from what the panel was given: its height and its top. */
const framing = (panel: HTMLElement) => ({
    tall: parseFloat(panel.style.getPropertyValue('--paint-size').replace('auto', '')),
    top: parseFloat(panel.style.getPropertyValue('--paint-at').replace('50%', '')),
});

describe('usePaintedFloor', () => {
    it('lays the floor line on the line the pets stand on, and still covers the panel', () => {
        const { getByTestId } = render(<Scene floor={0.65} marks={[{ at: [200, 100] }, { at: [210, 90] }]} />);
        const { tall, top } = framing(getByTestId('panel'));
        // Both pets' feet at 300: the painting's line 0.65 lands there.
        expect(top + 0.65 * tall).toBeCloseTo(300, 0);
        expect(top).toBeLessThanOrEqual(0);
        expect(top + tall).toBeGreaterThanOrEqual(500 - 0.1);
        // Never smaller than covering the panel (1000 wide at 16:9 is 562.5 tall).
        expect(tall).toBeGreaterThanOrEqual(562.5);
    });

    it('reads a share of a mark: a pet picture puts its feet at the footline', () => {
        const { getByTestId } = render(<Scene floor={0.6} marks={[{ at: [100, 200], ground: '0.93' }]} />);
        const { tall, top } = framing(getByTestId('panel'));
        expect(top + 0.6 * tall).toBeCloseTo(100 + 200 * 0.93, 0);
    });

    it('fits a floor of its own from its back edge to its front', () => {
        const { getByTestId } = render(<Scene floor={{ back: 0.42, front: 0.72 }} marks={[{ at: [150, 200] }]} />);
        const { tall, top } = framing(getByTestId('panel'));
        expect(top + 0.42 * tall).toBeCloseTo(150, 0);
        expect(top + 0.72 * tall).toBeCloseTo(350, 0);
    });

    it('measures a scene growing in as it will stand, not as it is drawn mid-way', () => {
        const settled = render(<Scene floor={0.65} marks={[{ at: [200, 100] }]} />);
        const growing = render(<Scene floor={0.65} marks={[{ at: [200, 100] }]} scale={0.94} />);
        expect(framing(growing.getAllByTestId('panel')[1]!)).toEqual(framing(settled.getAllByTestId('panel')[0]!));
    });

    it('stops short of looming the court over the pets, and never leaves a gap', () => {
        // Feet near the top: reaching them would take the painting far past covering the panel.
        const { getByTestId } = render(<Scene floor={0.65} marks={[{ at: [0, 40] }]} />);
        const { tall, top } = framing(getByTestId('panel'));
        expect(tall).toBeCloseTo(562.5 * 1.6, 0);
        expect(top).toBeLessThanOrEqual(0);
        expect(top + tall).toBeGreaterThanOrEqual(500 - 0.1);
    });

    it('leaves the painting covering from its foot while nothing is marked', () => {
        const { getByTestId } = render(<Scene floor={0.65} marks={[]} />);
        expect(getByTestId('panel').style.getPropertyValue('--paint-size')).toBe('');
        expect(getByTestId('panel').style.getPropertyValue('--paint-at')).toBe('');
    });
});
