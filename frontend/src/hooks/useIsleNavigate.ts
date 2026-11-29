import { useCallback } from 'react';
import { flushSync } from 'react-dom';
import { type NavigateOptions, type To, useNavigate } from 'react-router-dom';

/** How long a move between places waits for the next page before showing it anyway. */
const PAGE_WAIT_MS = 2500;

const prefersReducedMotion = (): boolean =>
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/**
 * Resolves once the stage shows `path` (AppShell marks it with `data-page`), or after a bounded
 * wait. Pages load lazily inside a React transition, so the old page stays up until the new one
 * is ready; the view transition has to wait for that, or it would capture the old page twice.
 * Polled with timers rather than animation frames, which a browser holds back while it waits.
 */
const pageShown = (path: string): Promise<void> =>
    new Promise((resolve) => {
        const until = Date.now() + PAGE_WAIT_MS;
        const check = () => {
            const shown = document.querySelector('main[data-page]')?.getAttribute('data-page');
            if (shown === path || Date.now() > until) resolve();
            else setTimeout(check, 16);
        };
        check();
    });

/**
 * `navigate`, as a move between places on the Moonlit Isle (docs/plan-moonlit-isle.md). Where
 * the browser has view transitions, the old screen morphs into the new one: a building on the
 * Shore and the page it opens share a transition name (`constants/places`), so the page grows
 * out of the building and shrinks back into it. Without the browser feature, or when the player
 * prefers reduced motion, it is plain navigation.
 */
export const useIsleNavigate = () => {
    const navigate = useNavigate();

    return useCallback(
        (to: To, options?: NavigateOptions) => {
            const go = () => {
                if (options) navigate(to, options);
                else navigate(to);
            };
            if (typeof document === 'undefined' || !document.startViewTransition || prefersReducedMotion()) {
                go();
                return;
            }
            const path = typeof to === 'string' ? to.split(/[?#]/)[0] : (to.pathname ?? '');
            document.startViewTransition(async () => {
                flushSync(go);
                await pageShown(path);
            });
        },
        [navigate],
    );
};
