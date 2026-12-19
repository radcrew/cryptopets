import React, { useId } from 'react';
import clsx from 'clsx';
import styles from './index.module.css';

/**
 * The Pulse's crystal, floating and glowing where a fight's mockup paints it: over the team map's
 * centre line, and between a duel's two pets. Every battle is seeded from its beat. Drawn here
 * rather than painted, so it can glow; the caller places and sizes it.
 */
const FieldCrystal: React.FC<{ className?: string }> = ({ className }) => {
    // Its gradients are named per crystal, so two on one page never borrow each other's.
    const id = useId();
    return (
        <span className={clsx(styles.crystal, className)} aria-hidden>
            <svg viewBox="0 0 40 96">
                <defs>
                    <linearGradient id={`${id}l`} x1="0" x2="1">
                        <stop offset="0" stopColor="#dff6ff" />
                        <stop offset="1" stopColor="#6fc4ff" />
                    </linearGradient>
                    <linearGradient id={`${id}r`} x1="0" x2="1">
                        <stop offset="0" stopColor="#3f8fe8" />
                        <stop offset="1" stopColor="#2a5fc0" />
                    </linearGradient>
                </defs>
                <path d="M20 2 L6 40 L20 94 Z" fill={`url(#${id}l)`} />
                <path d="M20 2 L34 40 L20 94 Z" fill={`url(#${id}r)`} />
                <path d="M20 2 L6 40 L20 46 L34 40 Z" fill="#f4fbff" opacity="0.55" />
                <path d="M20 2 L6 40 L20 94 L34 40 Z" fill="none" stroke="#eafaff" strokeWidth="1.2" strokeLinejoin="round" />
            </svg>
        </span>
    );
};

export default FieldCrystal;
