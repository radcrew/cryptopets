import { useLayoutEffect, useState, type RefObject } from 'react';

export type PageFit<T> = {
    /** The items on the page showing. */
    visible: T[];
    /** That page, from 0. */
    page: number;
    pages: number;
    setPage: (page: number) => void;
};

/**
 * Splits a list into pages that fit a box without scrolling, the way a game's backpack
 * shows a page of slots at a time.
 *
 * The box is a CSS grid that fills the space it is given (`flex: 1; min-height: 0`), and
 * the page size is read off it rather than guessed: the number of columns its own
 * `grid-template-columns` resolved to, times as many rows as its height holds at the
 * height its first item really renders at. It is measured again whenever the box changes
 * size, so a wider window shows more per page and a shorter one fewer. Until it has been
 * measured (and in a test environment with no layout) every item shows on one page.
 */
export const usePageFit = <T>(ref: RefObject<HTMLElement | null>, items: readonly T[]): PageFit<T> => {
    const [perPage, setPerPage] = useState(0);
    const [page, setPage] = useState(0);

    useLayoutEffect(() => {
        const box = ref.current;
        if (!box || typeof ResizeObserver === 'undefined') return undefined;
        const measure = () => {
            const style = getComputedStyle(box);
            const first = box.firstElementChild as HTMLElement | null;
            if (!first || box.clientHeight === 0) return;
            const columns = Math.max(1, style.gridTemplateColumns.split(' ').filter(Boolean).length);
            const gap = parseFloat(style.rowGap) || 0;
            const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
            const itemHeight = first.getBoundingClientRect().height;
            if (itemHeight === 0) return;
            const rows = Math.max(1, Math.floor((box.clientHeight - padding + gap) / (itemHeight + gap)));
            setPerPage(columns * rows);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(box);
        return () => observer.disconnect();
    }, [ref, items.length]);

    const size = perPage > 0 ? perPage : Math.max(1, items.length);
    const pages = Math.max(1, Math.ceil(items.length / size));
    const current = Math.min(page, pages - 1);
    return {
        visible: items.slice(current * size, (current + 1) * size),
        page: current,
        pages,
        setPage,
    };
};
