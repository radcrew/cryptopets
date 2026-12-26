import { act, fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BattleBoard, FightTags, ZoneGrid, type BoardFighter } from '@components/pet/interactions/panels/team/team-board';
import { teamPetArt } from '@components/pet/interactions/panels/team/art';

vi.mock('@components/pet/pet-art', () => ({
    default: ({ pet }: { pet: { name: string } }) => <i data-art={pet.name} />,
}));

/**
 * The team challenge's field is a floor tilted in CSS 3D with each pet turned back upright on it.
 * A pet moved inside that floor moved straight up and down the screen rather than along the floor,
 * so a carried pet floated off the tile under the pointer and sank through the tiles in front.
 * These pin the carry that replaced it, and the names and health that stand over the stage.
 */

const member = (petId: string, col: number, row: number) => ({ petId, col, row, art: teamPetArt('evm', petId, 1n, petId), label: petId });

/** A pointer event at a point on the screen, as the browser sends one. */
const pointer = (type: string, x: number, y: number) => new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });

const tileOf = (container: HTMLElement, col: number, row: number) => container.querySelector<HTMLElement>(`[data-col="${col}"][data-row="${row}"]`)!;

/** What the screen has under the pointer: the test browser lays nothing out, so it is said here. */
const under = (element: Element | null) => {
    document.elementsFromPoint = () => (element ? [element] : []);
};

const ghost = () => document.body.querySelector<HTMLElement>('.dragGhost');

describe('carrying a pet over the tilted field', () => {
    const setup = () => {
        const onDropPet = vi.fn();
        const onPetClick = vi.fn();
        const { container } = render(
            <ZoneGrid
                members={[member('Ada', 0, 0), member('Bo', 1, 1)]}
                side={0}
                label="Your squad"
                standing
                onDropPet={onDropPet}
                onPetClick={onPetClick}
                onEmptyClick={vi.fn()}
            />,
        );
        const token = tileOf(container, 0, 0).querySelector<HTMLElement>('[data-token]')!;
        return { container, token, onDropPet, onPetClick };
    };

    beforeEach(() => under(null));

    it('lifts a copy over the page with its feet on the pointer, lights the tile below and drops the pet there', () => {
        const { container, token, onDropPet } = setup();
        act(() => {
            token.dispatchEvent(pointer('pointerdown', 100, 100));
        });
        // A few pixels is still a tap.
        act(() => {
            window.dispatchEvent(pointer('pointermove', 103, 102));
        });
        expect(ghost()).toBeNull();

        under(tileOf(container, 2, 1));
        act(() => {
            window.dispatchEvent(pointer('pointermove', 160, 140));
        });
        // The copy stands over the page, not inside the tilted floor, so nothing in the floor moves.
        expect(container.contains(ghost())).toBe(false);
        expect(ghost()!.style.transform).toBe('translate(160px, 140px)');
        expect(token).toHaveClass('carriedAway');
        expect(token.style.transform).toBe('');
        expect(tileOf(container, 2, 1)).toHaveClass('dropTarget');

        act(() => {
            window.dispatchEvent(pointer('pointerup', 160, 140));
        });
        expect(onDropPet).toHaveBeenCalledWith('Ada', 2, 1);
        expect(ghost()).toBeNull();
    });

    it('still selects a pet that is tapped, and moves nothing', () => {
        const { container, token, onDropPet, onPetClick } = setup();
        act(() => {
            token.dispatchEvent(pointer('pointerdown', 100, 100));
            window.dispatchEvent(pointer('pointerup', 100, 100));
        });
        fireEvent.click(tileOf(container, 0, 0));
        expect(onPetClick).toHaveBeenCalledWith('Ada');
        expect(onDropPet).not.toHaveBeenCalled();
        expect(ghost()).toBeNull();
    });

    it('puts a pet let go off the zone, or back on its own tile, where it was, without selecting it', () => {
        const { container, token, onDropPet, onPetClick } = setup();
        act(() => {
            token.dispatchEvent(pointer('pointerdown', 100, 100));
            window.dispatchEvent(pointer('pointermove', 400, 400));
            window.dispatchEvent(pointer('pointerup', 400, 400));
        });
        expect(onDropPet).not.toHaveBeenCalled();

        under(tileOf(container, 0, 0));
        act(() => {
            token.dispatchEvent(pointer('pointerdown', 100, 100));
            window.dispatchEvent(pointer('pointermove', 130, 120));
            window.dispatchEvent(pointer('pointerup', 130, 120));
        });
        // The browser's click after a drag lands on the tile it started from.
        fireEvent.click(tileOf(container, 0, 0));
        expect(onDropPet).not.toHaveBeenCalled();
        expect(onPetClick).not.toHaveBeenCalled();
        expect(ghost()).toBeNull();
    });
});

describe('names and health over the stage', () => {
    let observed = 0;
    beforeEach(() => {
        observed = 0;
        vi.stubGlobal(
            'ResizeObserver',
            class {
                observe() {
                    observed += 1;
                }
                disconnect() {}
            },
        );
        // Each tag stands somewhere of its own; the board is at the page's corner.
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            const key = this.hasAttribute('data-tag') ? this.closest<HTMLElement>('[data-fighter]')?.dataset.fighter : undefined;
            const [side, slot] = (key ?? '0-0').split('-').map(Number);
            const left = key ? 40 + side! * 200 + slot! * 50 : 0;
            const top = key ? 30 + slot! * 20 : 0;
            return { left, top, width: 60, height: 24, right: left + 60, bottom: top + 24, x: left, y: top, toJSON() {} } as DOMRect;
        });
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const fighter = (side: 0 | 1, slot: number, name: string, hp: number): BoardFighter => ({
        side,
        slot,
        x: side === 0 ? 2 - slot : 3 + slot,
        row: 1,
        art: teamPetArt('evm', name, 1n, name),
        name,
        hp,
        startHp: 40,
    });

    const Board: React.FC<{ fighters: BoardFighter[] }> = ({ fighters }) => {
        const [board, setBoard] = useState<HTMLDivElement | null>(null);
        return (
            <div ref={setBoard}>
                <BattleBoard fighters={fighters} />
                <FightTags board={board} fighters={fighters} />
            </div>
        );
    };

    it("stands every fighter's tag where the map's own stands, so pets in one line each show theirs", () => {
        const fighters = [fighter(0, 0, 'Ada', 40), fighter(0, 1, 'Bo', 20), fighter(1, 0, 'Cy', 0)];
        const { container } = render(<Board fighters={fighters} />);
        // In the map's order, so by name here.
        const above = new Map(
            [...container.querySelectorAll<HTMLElement>('.fightTagAbove')].map((tag) => [tag.querySelector('.fightName')!.textContent, tag]),
        );
        expect([...above.keys()].sort()).toEqual(['Ada', 'Bo', 'Cy']);
        expect(above.get('Ada')!.textContent).toBe('AdaHP40 / 40');
        expect(above.get('Cy')!.textContent).toBe('CyHPK.O.');
        expect([...above].map(([name, tag]) => [name, tag.style.left, tag.style.top]).sort()).toEqual([
            ['Ada', '40px', '30px'],
            ['Bo', '90px', '50px'],
            ['Cy', '240px', '30px'],
        ]);
        expect(above.get('Bo')!.querySelector<HTMLElement>('.hpFill')!.style.width).toBe('50%');
        expect(above.get('Cy')).toHaveAttribute('data-side', '1');
        expect(above.get('Cy')).toHaveAttribute('data-out');
        expect(above.get('Ada')).not.toHaveAttribute('data-out');
        // Measured again whenever the board, a fighter's tile or a tag is laid out anew.
        expect(observed).toBe(1 + 3 + 3);
    });

    it('follows the fight: health drops on the tags as the map has it', () => {
        const { rerender } = render(<Board fighters={[fighter(0, 0, 'Ada', 40)]} />);
        rerender(<Board fighters={[fighter(0, 0, 'Ada', 10)]} />);
        expect(screen.getAllByText('10 / 40')).toHaveLength(2);
    });
});
