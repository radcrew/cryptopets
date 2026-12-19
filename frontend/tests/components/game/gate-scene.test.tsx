// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import GateScene from '@components/game/gate-scene';
import { sceneFor } from '@components/layout/scene-backdrop';

describe('GateScene', () => {
    it('names what is missing, says what is behind it, and holds the key that opens it', () => {
        render(
            <GateScene kind="lock" title="Sign in to play" text="Sign in to see the rankings." hint="A free signature.">
                <button type="button">Sign in</button>
            </GateScene>,
        );
        expect(screen.getByRole('heading', { name: 'Sign in to play' })).toBeInTheDocument();
        expect(screen.getByText('Sign in to see the rankings.')).toBeInTheDocument();
        expect(screen.getByText('A free signature.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    });

    it('draws no key row or hint when there are none', () => {
        const { container } = render(<GateScene kind="wallet" title="Connect your wallet" text="Connect first." />);
        expect(screen.queryByRole('button')).toBeNull();
        expect(container.querySelectorAll('p')).toHaveLength(1);
    });
});

describe('sceneFor', () => {
    it('puts each page on its own island, and anything else in the open sky', () => {
        expect(sceneFor('/battle')).toBe('arena');
        expect(sceneFor('/battle/room-7')).toBe('arena');
        expect(sceneFor('/team-battle')).toBe('arena');
        expect(sceneFor('/breed')).toBe('nest');
        expect(sceneFor('/leaderboard')).toBe('hall');
        expect(sceneFor('/ledger')).toBe('stones');
        expect(sceneFor('/train')).toBe('training');
        expect(sceneFor('/trainer')).toBe('lodge');
        expect(sceneFor('/levelup')).toBe('potions');
        expect(sceneFor('/marriage')).toBe('marriage');
        expect(sceneFor('/tower')).toBe('tower');
        expect(sceneFor('/market')).toBe('market');
        expect(sceneFor('/inventory')).toBe('sky');
        expect(sceneFor('/main')).toBe('sky');
    });
});
