// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import { ToastProvider } from '@components/ui/toast';
import { useErrorAlert } from '@hooks/useErrorAlert';

const Failing: React.FC<{ error: unknown }> = ({ error }) => {
    useErrorAlert(error, 'test');
    return null;
};

describe('useErrorAlert', () => {
    it('raises one alert per error, in plain words, and logs the details', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        const error = { message: 'Network Error', code: 'ERR_NETWORK' };
        const { rerender } = render(
            <ToastProvider>
                <Failing error={error} />
            </ToastProvider>,
        );
        rerender(
            <ToastProvider>
                <Failing error={error} />
            </ToastProvider>,
        );
        expect(screen.getAllByRole('alert')).toHaveLength(1);
        expect(screen.getByRole('alert')).toHaveTextContent("Can't reach the island");
        expect(log).toHaveBeenCalledWith('[test]', error);
        log.mockRestore();
    });

    it('only logs outside the alerts, so a component renders on its own', () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        render(<Failing error={new Error('boom')} />);
        expect(screen.queryByRole('alert')).toBeNull();
        expect(log).toHaveBeenCalled();
        log.mockRestore();
    });
});
