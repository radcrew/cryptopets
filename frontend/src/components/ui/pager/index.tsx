import React from 'react';

import RoundKey from '@components/ui/round-key';
import styles from './index.module.css';

type PagerProps = {
    /** The page showing, from 0. */
    page: number;
    pages: number;
    onChange: (page: number) => void;
    /** What is being paged, for screen readers: "stones", "items". */
    label: string;
};

/**
 * Turns the pages of a list that fits the window a page at a time: round keys either side of
 * "2 / 5". Draws nothing when everything is on one page.
 */
const Pager: React.FC<PagerProps> = ({ page, pages, onChange, label }) => {
    if (pages <= 1) return null;
    return (
        <nav className={styles.pager} aria-label={`Pages of ${label}`}>
            <RoundKey
                icon="back"
                size="sm"
                aria-label="Previous page"
                disabled={page === 0}
                onClick={() => onChange(page - 1)}
            />
            <span className={styles.count} aria-live="polite">
                {page + 1} / {pages}
            </span>
            <RoundKey
                icon="next"
                size="sm"
                aria-label="Next page"
                disabled={page >= pages - 1}
                onClick={() => onChange(page + 1)}
            />
        </nav>
    );
};

export default Pager;
