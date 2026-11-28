// @vitest-environment jsdom
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';

import { usePageFit } from '@hooks/usePageFit';

/** A grid of numbered tiles, paged by the hook, with keys to turn the page. */
const Grid = ({ count }: { count: number }) => {
    const ref = useRef<HTMLUListElement>(null);
    const items = Array.from({ length: count }, (_, i) => i + 1);
    const { visible, page, pages, setPage } = usePageFit(ref, items);
    return (
        <>
            <ul ref={ref} data-testid="grid" style={{ gridTemplateColumns: '200px 200px 200px', rowGap: '16px' }}>
                {visible.map((n) => (
                    <li key={n}>{n}</li>
                ))}
            </ul>
            <p>{`page ${page + 1} of ${pages}`}</p>
            <button type="button" onClick={() => setPage(page + 1)}>
                next
            </button>
        </>
    );
};

describe('usePageFit', () => {
    beforeEach(() => {
        // jsdom has no layout: the grid is 400px tall and each tile 100px.
        vi.stubGlobal(
            'ResizeObserver',
            class {
                observe() {}
                disconnect() {}
            },
        );
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 100 } as DOMRect);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('shows as many as the grid holds: its columns times the rows that fit', () => {
        render(<Grid count={20} />);
        // Three columns, and three 100px rows with 16px gaps fit in 400px: nine a page.
        expect(screen.getAllByRole('listitem')).toHaveLength(9);
        expect(screen.getByText('page 1 of 3')).toBeInTheDocument();
    });

    it('turns to the next page, and the last page holds what is left', () => {
        render(<Grid count={20} />);
        act(() => screen.getByRole('button', { name: 'next' }).click());
        expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(
            ['10', '11', '12', '13', '14', '15', '16', '17', '18'],
        );
        act(() => screen.getByRole('button', { name: 'next' }).click());
        expect(screen.getAllByRole('listitem')).toHaveLength(2);
        expect(screen.getByText('page 3 of 3')).toBeInTheDocument();
    });

    it('is one page when everything fits', () => {
        render(<Grid count={5} />);
        expect(screen.getAllByRole('listitem')).toHaveLength(5);
        expect(screen.getByText('page 1 of 1')).toBeInTheDocument();
    });
});
