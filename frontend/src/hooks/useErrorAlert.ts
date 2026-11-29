import { useEffect, useRef } from 'react';

import { useToastIfAny } from '@components/ui/toast';
import { friendlyError } from '@components/ui/toast/friendly-error';

/**
 * Raises an alert when `error` appears: an error a hook holds in its state, such as a failed
 * signature or request. Once per error, in plain words (`friendlyError`); the technical details
 * go to the console for whoever is debugging. Pass null while there is nothing to report.
 * Outside the alerts' provider (a component rendered on its own) it only logs.
 */
export function useErrorAlert(error: unknown, context: string, fallback?: string) {
    const toast = useToastIfAny();
    const shown = useRef<unknown>(null);

    useEffect(() => {
        if (!error) {
            shown.current = null;
            return;
        }
        if (error === shown.current) return;
        shown.current = error;
        console.error(`[${context}]`, error);
        const { title, message, tone } = friendlyError(error, fallback);
        toast?.show({ title, message, tone });
    }, [error, context, fallback, toast]);
}
