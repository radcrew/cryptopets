// @vitest-environment jsdom
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import RoundKey from '@components/ui/round-key';

describe('RoundKey', () => {
    it('is a labelled button that draws its icon rather than a text glyph', async () => {
        const onClick = vi.fn();
        render(<RoundKey icon="close" aria-label="Close" onClick={onClick} />);
        const key = screen.getByRole('button', { name: 'Close' });
        expect(key).toHaveAttribute('type', 'button');
        expect(key.textContent).toBe('');
        expect(key.querySelector('svg')).not.toBeNull();
        await userEvent.click(key);
        expect(onClick).toHaveBeenCalledOnce();
    });

    it('hands its button to a ref, so a dialog can focus its close key', () => {
        const ref = createRef<HTMLButtonElement>();
        render(<RoundKey ref={ref} icon="back" aria-label="Back" />);
        expect(ref.current).toBe(screen.getByRole('button', { name: 'Back' }));
    });

    it('says when a refresh is running, and cannot be pressed again meanwhile', async () => {
        const onClick = vi.fn();
        render(<RoundKey icon="refresh" aria-label="Refreshing items" aria-busy disabled onClick={onClick} />);
        const key = screen.getByRole('button', { name: 'Refreshing items' });
        expect(key).toHaveAttribute('aria-busy', 'true');
        await userEvent.click(key);
        expect(onClick).not.toHaveBeenCalled();
    });
});
