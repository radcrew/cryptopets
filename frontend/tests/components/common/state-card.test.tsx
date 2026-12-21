import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import StateCard from '@components/common/state-card';

describe('StateCard', () => {
    it('composes the pet-interactions panel with a heading', () => {
        const { container } = render(<StateCard title="No pets yet" />);

        const heading = screen.getByRole('heading', { name: 'No pets yet' });
        expect(heading).toHaveAttribute('id', 'pet-interactions-heading');
        expect(container.querySelector('.dashboard-panel')).toHaveClass('pet-interactions');
    });

    it('renders the line under the title and the children in the body', () => {
        const { container } = render(
            <StateCard title="T" sub="sub line" containerClassName="interaction-standalone">
                <button>action</button>
            </StateCard>,
        );

        expect(container.querySelector('.dashboard-panel')).toHaveClass('pet-interactions', 'interaction-standalone');
        expect(container.querySelector('.panel-body .sub')).toHaveTextContent('sub line');
        expect(screen.getByRole('button', { name: 'action' })).toBeInTheDocument();
    });
});
