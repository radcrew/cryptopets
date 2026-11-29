import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import Icon, { CheckIcon, PauseIcon, WarningIcon } from '@components/ui/icon';
import { useSound } from '@contexts/sound';
import RoundKey from '@components/ui/round-key';
import styles from './index.module.css';

export type ToastTone = 'error' | 'info' | 'success';

export type ToastInput = {
    message: string;
    /** A few words above the message; each tone has its own when none is given. */
    title?: string;
    tone?: ToastTone;
};

type ToastRecord = ToastInput & {
    id: string;
    /** How long it stays, in milliseconds, before it fades on its own. */
    life: number;
};

type ToastContextValue = {
    show: (input: ToastInput) => void;
    error: (message: string, title?: string) => void;
    info: (message: string, title?: string) => void;
    success: (message: string, title?: string) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

/** An error stays long enough to read twice; news that went well need not. */
const LIFE: Record<ToastTone, number> = { error: 8000, info: 5200, success: 5200 };

const TITLES: Record<ToastTone, string> = {
    error: 'Something went wrong',
    info: 'Note',
    success: 'Done',
};

/** Read when an alert is drawn rather than when the module loads. */
const toneIcon = (tone: ToastTone) => (tone === 'success' ? CheckIcon : tone === 'info' ? PauseIcon : WarningIcon);

/**
 * One alert: a stone tablet with a medallion for its tone, a title and the message, and a fuse
 * along its foot that burns down to when it fades. Hovering holds it, fuse and all, for as long
 * as the pointer stays.
 */
const Alert: React.FC<{ toast: ToastRecord; onDismiss: (id: string) => void }> = ({ toast, onDismiss }) => {
    const tone = toast.tone ?? 'error';
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const deadline = useRef(0);
    const left = useRef(toast.life);

    // Burns from mount; pauses while hovered, then burns what was left.
    const burn = useCallback(() => {
        deadline.current = Date.now() + left.current;
        timer.current = setTimeout(() => onDismiss(toast.id), left.current);
    }, [onDismiss, toast.id]);
    const hold = () => {
        clearTimeout(timer.current);
        left.current = Math.max(0, deadline.current - Date.now());
    };
    useEffect(() => {
        burn();
        return () => clearTimeout(timer.current);
    }, [burn]);

    return (
        <div
            className={clsx(styles.toast, styles[tone])}
            role={tone === 'error' ? 'alert' : 'status'}
            onMouseEnter={hold}
            onMouseLeave={burn}
            style={{ '--life': `${toast.life}ms` } as React.CSSProperties}
        >
            <span className={styles.medallion} aria-hidden>
                <Icon as={toneIcon(tone)} glow="none" noGap />
            </span>
            <div className={styles.body}>
                <b className={styles.title}>{toast.title ?? TITLES[tone]}</b>
                <p className={styles.message}>{toast.message}</p>
            </div>
            <RoundKey icon="close" size="sm" aria-label="Dismiss notification" onClick={() => onDismiss(toast.id)} />
            <span className={styles.fuse} aria-hidden />
        </div>
    );
};

/**
 * The game's alerts: errors, warnings and news, in one place under the HUD. Anything can raise
 * one through `useToast`; an error from a hook goes through `useErrorAlert`, which also puts it
 * in plain words (`friendlyError`).
 */
export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [toasts, setToasts] = useState<ToastRecord[]>([]);
    const { play } = useSound();

    const dismiss = useCallback((id: string) => {
        setToasts((current) => current.filter((toast) => toast.id !== id));
    }, []);

    const show = useCallback(
        ({ message, title, tone = 'error' }: ToastInput) => {
            const id = crypto.randomUUID();
            setToasts((current) => [...current, { id, message, title, tone, life: LIFE[tone] }]);
            // Info toasts stay quiet: they report progress, not an outcome worth a cue.
            if (tone !== 'info') play(tone);
        },
        [play],
    );

    const value = useMemo<ToastContextValue>(
        () => ({
            show,
            error: (message, title) => show({ message, title, tone: 'error' }),
            info: (message, title) => show({ message, title, tone: 'info' }),
            success: (message, title) => show({ message, title, tone: 'success' }),
        }),
        [show],
    );

    return (
        <ToastContext.Provider value={value}>
            {children}
            <div className={styles.viewport} aria-live="polite" aria-relevant="additions">
                {toasts.map((toast) => (
                    <Alert key={toast.id} toast={toast} onDismiss={dismiss} />
                ))}
            </div>
        </ToastContext.Provider>
    );
};

/** The alerts, or null outside their provider (a component rendered on its own, in a test). */
export const useToastIfAny = (): ToastContextValue | null => useContext(ToastContext);

export const useToast = (): ToastContextValue => {
    const context = useContext(ToastContext);
    if (!context) {
        throw new Error('useToast must be used within ToastProvider');
    }
    return context;
};
