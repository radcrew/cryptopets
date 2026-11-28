import { useEffect, useLayoutEffect, type RefObject } from 'react';

const FOCUSABLE = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(', ');

const focusablesIn = (root: HTMLElement) =>
    [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => !el.closest('[hidden], [inert], [aria-hidden="true"]'),
    );

/**
 * Keeps keyboard focus inside an open dialog, and gives it back when the dialog closes.
 *
 * Tab and Shift+Tab cycle through the dialog's own controls instead of walking out into the
 * page behind it, and on close focus returns to whatever had it when the dialog opened, so
 * a keyboard player is back on the pet or key they started from rather than at the top of
 * the page. The opener is only refocused if it is still on screen: a dialog that navigated
 * away has nothing to return to.
 *
 * The opener is captured, and given focus back, in a layout effect. That runs before any
 * ordinary effect, so it sees the opener before the dialog moves focus to its own first
 * control, and when one dialog replaces another (the party giving way to a pet's sheet)
 * the outgoing one hands focus back before the incoming one records it.
 *
 * `active` turns the trap off while something is open over the dialog, such as a preview
 * over a pet's sheet, which then keeps focus itself.
 */
export const useDialogFocus = (ref: RefObject<HTMLElement | null>, active = true): void => {
    useLayoutEffect(() => {
        const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        return () => {
            if (opener && opener !== document.body && opener.isConnected) opener.focus();
        };
    }, []);

    useEffect(() => {
        if (!active) return undefined;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Tab') return;
            const root = ref.current;
            if (!root) return;
            const items = focusablesIn(root);
            if (items.length === 0) {
                e.preventDefault();
                return;
            }
            const first = items[0];
            const last = items[items.length - 1];
            const current = document.activeElement;
            const inside = current instanceof Node && root.contains(current);
            if (e.shiftKey && (current === first || !inside)) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && (current === last || !inside)) {
                e.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [active, ref]);
};
