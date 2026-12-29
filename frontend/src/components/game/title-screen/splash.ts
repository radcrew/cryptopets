/**
 * The splash written into index.html, on screen from the first paint while the game's code loads:
 * the game's name and a bar that starts filling at once, so the screen is never blank. It leaves
 * once a page is on the stage, fading into whatever that page shows; the title screen carries its
 * bar on from where the splash's stood (`splashProgress`).
 */
const SPLASH_ID = 'boot';
/** Matches the fade in index.html's `.boot-leaving`. */
const LEAVE_MS = 450;
/** A page that never draws must not leave the splash up for good. */
const GIVE_UP_MS = 20_000;
/** The splash's bar crawls toward this share while the code loads; the rest is the islands'. */
const SPLASH_MAX = 0.6;

/** How far the splash's bar has filled, 0 to 1, or 0 when there is no splash. */
export function splashProgress(): number {
    const fill = document.querySelector<HTMLElement>(`#${SPLASH_ID} .boot-fill`);
    const track = fill?.parentElement;
    if (!fill || !track) return 0;
    const width = track.getBoundingClientRect().width;
    if (width <= 0) return 0;
    return Math.min(SPLASH_MAX, Math.max(0, fill.getBoundingClientRect().width / width));
}

/** Fades the splash out once a page is on the stage (`data-page`), or after GIVE_UP_MS. */
export function dismissSplashWhenReady(): void {
    const splash = document.getElementById(SPLASH_ID);
    if (!splash) return;
    let gone = false;
    const leave = () => {
        if (gone) return;
        gone = true;
        observer.disconnect();
        clearTimeout(timer);
        splash.classList.add('boot-leaving');
        setTimeout(() => splash.remove(), LEAVE_MS);
    };
    const observer = new MutationObserver(() => {
        if (document.querySelector('[data-page]')) leave();
    });
    const timer = setTimeout(leave, GIVE_UP_MS);
    observer.observe(document.body, { childList: true, subtree: true });
    if (document.querySelector('[data-page]')) leave();
}
