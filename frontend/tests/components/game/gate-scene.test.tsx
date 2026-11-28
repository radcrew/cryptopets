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
    it('puts each page in its own place, and anything else on the Shore', () => {
        expect(sceneFor('/battle')).toBe('arena');
        expect(sceneFor('/battle/room-7')).toBe('arena');
        expect(sceneFor('/team-battle')).toBe('arena');
        expect(sceneFor('/breed')).toBe('nest');
        expect(sceneFor('/marriage')).toBe('nest');
        expect(sceneFor('/leaderboard')).toBe('hall');
        expect(sceneFor('/ledger')).toBe('hall');
        expect(sceneFor('/inventory')).toBe('market');
        expect(sceneFor('/market')).toBe('market');
        expect(sceneFor('/train')).toBe('shore');
        expect(sceneFor('/main')).toBe('shore');
    });
});
