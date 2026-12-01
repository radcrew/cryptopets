import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { createAmbience, type AmbientPlace } from './ambience';
import { buzz } from './haptics';
import { createSynth, type SoundName } from './synth';

export type { AmbientPlace } from './ambience';
export type { SoundName } from './synth';

type SoundContextValue = {
    muted: boolean;
    toggleMuted: () => void;
    play: (name: SoundName) => void;
    /** Where the player is, for its ambient sound. */
    setPlace: (place: AmbientPlace | null) => void;
};

/** Outside the provider (tests, previews) everything is silent rather than an error:
 *  sound is decoration, and no component should fail to render for want of it. */
const SILENT: SoundContextValue = { muted: true, toggleMuted: () => {}, play: () => {}, setPlace: () => {} };

const SoundContext = createContext<SoundContextValue>(SILENT);

/** A stated preference, so it survives a reload. */
const STORAGE_KEY = 'cp.sound.muted';

const readStored = (): boolean => {
    try {
        return globalThis.localStorage?.getItem(STORAGE_KEY) === 'true';
    } catch {
        return false;
    }
};

const isHidden = () => globalThis.document?.visibilityState === 'hidden';

/**
 * Game sound for the whole app: effects, each place's ambience, and a buzz on phones.
 *
 * Every enabled button plays a tap, from one capture-phase listener here rather than from
 * each component, so the feedback is uniform and no feature has to opt in. Anything with a
 * richer cue (a toast, a battle) calls `play` through `useSound`, and the cues that land (a
 * blow, a level, a win) also buzz a phone that can (`haptics.ts`).
 *
 * The ambience follows the place the app shell reports (`setPlace`), plays only while sound is
 * on and the tab is in view, and waits for the first tap, since browsers start no audio before
 * one.
 */
export const SoundProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [muted, setMuted] = useState(readStored);
    const [synth] = useState(createSynth);
    const [ambience] = useState(() => createAmbience(() => synth.context?.() ?? null));
    const [place, setPlace] = useState<AmbientPlace | null>(null);
    const [hidden, setHidden] = useState(isHidden);
    const mutedRef = useRef(muted);

    useEffect(() => {
        mutedRef.current = muted;
        try {
            globalThis.localStorage?.setItem(STORAGE_KEY, String(muted));
        } catch {
            // A preference that cannot be saved still applies for this session.
        }
    }, [muted]);

    const play = useCallback(
        (name: SoundName) => {
            if (mutedRef.current) return;
            synth.play(name);
            buzz(name);
        },
        [synth],
    );

    useEffect(() => {
        const onClick = (event: MouseEvent) => {
            const target = event.target instanceof Element ? event.target.closest('button') : null;
            if (target && !target.disabled) play('tap');
            // A first tap is what lets audio start, so the ambience may begin now.
            ambience.wake();
        };
        document.addEventListener('click', onClick, true);
        return () => document.removeEventListener('click', onClick, true);
    }, [play, ambience]);

    // A tab out of view goes quiet, and comes back in when it returns.
    useEffect(() => {
        const onVisibility = () => setHidden(isHidden());
        document.addEventListener('visibilitychange', onVisibility);
        return () => document.removeEventListener('visibilitychange', onVisibility);
    }, []);

    useEffect(() => {
        ambience.set(muted || hidden ? null : place);
    }, [ambience, muted, hidden, place]);

    const toggleMuted = useCallback(() => setMuted((m) => !m), []);
    const value = useMemo(() => ({ muted, toggleMuted, play, setPlace }), [muted, toggleMuted, play]);

    return <SoundContext.Provider value={value}>{children}</SoundContext.Provider>;
};

export const useSound = (): SoundContextValue => useContext(SoundContext);
