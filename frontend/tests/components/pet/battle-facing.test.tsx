import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

import { BattleBoard, ZoneGrid } from '@components/pet/interactions/panels/team/team-board';
import { teamPetArt } from '@components/pet/interactions/panels/team/art';

/**
 * Pets are painted facing left, so on every battle screen the pet on the left is turned round to
 * face its rival, from the first frame: before the Phaser stage takes over, and for good where it
 * cannot start. These pin which pets are turned on the team boards; the duel's are pinned beside
 * the setup screen and the arena.
 */
vi.mock('@components/pet/pet-art', () => ({
    default: ({ pet, mirror }: { pet: { name: string }; mirror?: boolean }) => (
        <i data-art={pet.name} data-mirror={String(Boolean(mirror))} />
    ),
}));

const mirrorOf = (container: HTMLElement, name: string) =>
    container.querySelector(`[data-art="${name}"]`)?.getAttribute('data-mirror');

describe('which way pets face on the team boards', () => {
    it('turns the attackers on the battle map to face the defenders, and leaves the defenders', () => {
        const fighter = (side: 0 | 1, x: number, name: string) => ({
            side,
            slot: 0,
            x,
            row: 1,
            art: teamPetArt('evm', name, 1n, name),
            name,
            hp: 10,
            startHp: 10,
        });
        const { container } = render(<BattleBoard fighters={[fighter(0, 2, 'Ours'), fighter(1, 3, 'Theirs')]} />);
        expect(mirrorOf(container, 'Ours')).toBe('true');
        expect(mirrorOf(container, 'Theirs')).toBe('false');
    });

    it('turns the pets in the attackers\' zone to face right, and not those in the defenders\'', () => {
        const member = (name: string) => ({ petId: name, col: 0, row: 0, art: teamPetArt('evm', name, 1n, name), label: name });
        const left = render(<ZoneGrid members={[member('Left')]} side={0} label="Your squad" />);
        expect(mirrorOf(left.container, 'Left')).toBe('true');
        const right = render(<ZoneGrid members={[member('Right')]} side={1} label="Their squad" />);
        expect(mirrorOf(right.container, 'Right')).toBe('false');
    });
});
