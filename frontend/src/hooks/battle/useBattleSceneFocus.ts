import { useEffect, useRef } from 'react';

const FOCUSABLE = 'button:not([disabled]), [href], select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * What a full-screen battle scene owes the keyboard, as a modal dialog: focus moves into the scene
 * when it opens and again whenever `rootKey` changes (the result replacing the fight renders a new
 * root, and the focused button may have gone), Tab and Shift+Tab stay inside it, Escape does what
 * closing means in that phase, and focus goes back where it was afterwards.
 *
 * The listener sits on the scene's own element rather than the document, so a dialog opened over
 * the scene in a portal (the Ledger Stone on a duel's result) keeps its own keys: neither its Tab
 * nor its Escape reach the scene behind it.
 */
export function useBattleSceneFocus(onEscape: (() => void) | undefined, rootKey: unknown) {
    const ref = useRef<HTMLDivElement>(null);
    const escapeRef = useRef(onEscape);
    escapeRef.current = onEscape;

    useEffect(() => {
        const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        return () => previous?.focus();
    }, []);

    // Each phase can render a different root, so both the focus and the listener move with it.
    useEffect(() => {
        const root = ref.current;
        if (!root) return undefined;
        root.focus();
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && escapeRef.current) {
                e.preventDefault();
                escapeRef.current();
                return;
            }
            if (e.key !== 'Tab') return;
            const focusable = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (!first || !last) {
                e.preventDefault();
                return;
            }
            const active = document.activeElement;
            if (e.shiftKey && (active === first || active === root)) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && active === last) {
                e.preventDefault();
                first.focus();
            }
        };
        root.addEventListener('keydown', onKeyDown);
        return () => root.removeEventListener('keydown', onKeyDown);
    }, [rootKey]);

    return { ref };
}
