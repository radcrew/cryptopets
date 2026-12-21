// Whether a scene may move or draw here: the reduced-motion preference, and whether a Phaser scene
// may start, for the scenes that load Phaser on demand: the battle stage
// (battle-stage/useBattleStage.ts) and the Sky Islands hub (sky-hub/useSkyHub.ts).

let webgl: boolean | null = null;

/**
 * Whether this browser could draw a WebGL scene at all. A browser with WebGL switched off or
 * blocked still has `WebGLRenderingContext`, so the first time this is asked a context is
 * requested, and closed again at once; the answer holds for the life of the page.
 */
export const canDraw = () => {
    if (typeof globalThis.WebGLRenderingContext === 'undefined' || typeof document === 'undefined') return false;
    if (webgl === null) {
        try {
            const probe = document.createElement('canvas');
            const gl = (probe.getContext('webgl') ?? probe.getContext('experimental-webgl')) as WebGLRenderingContext | null;
            webgl = Boolean(gl);
            gl?.getExtension('WEBGL_lose_context')?.loseContext();
        } catch {
            webgl = false;
        }
    }
    return webgl;
};

/** Whether the browser asks pages to save data, where it says. */
export const savingData = () =>
    Boolean((globalThis.navigator as (Navigator & { connection?: { saveData?: boolean } }) | undefined)?.connection?.saveData);

/** Whether the viewer asked for reduced motion: then nothing moves and each blow lands at once. */
export const prefersStill = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
