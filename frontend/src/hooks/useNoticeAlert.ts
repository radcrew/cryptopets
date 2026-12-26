import { useEffect, useRef } from 'react';
import { useToastIfAny, type ToastTone } from '@components/ui/toast';

/**
 * Raises an alert when `message` appears: what a page's action did, or what it is waiting on.
 * Once per message; null while there is nothing to say. An alert floats over the page and fades
 * on its own, where a line in the page's own flow pushed a screen laid out to fit the window off
 * its height. Outside the alerts' provider it does nothing.
 */
function useNoticeAlert(message: string | null, title: string | undefined, tone: Exclude<ToastTone, 'error'>) {
    const toast = useToastIfAny();
    const shown = useRef<string | null>(null);
    useEffect(() => {
        if (!message) {
            shown.current = null;
            return;
        }
        if (message === shown.current) return;
        shown.current = message;
        toast?.show({ message, title, tone });
    }, [message, title, tone, toast]);
}

/** A success alert: a rename carved, a proposal sent. */
export const useSuccessAlert = (message: string | null, title?: string) => useNoticeAlert(message, title, 'success');

/** An info alert: something under way that the player waits on. */
export const useInfoAlert = (message: string | null, title?: string) => useNoticeAlert(message, title, 'info');
