import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ToastProvider, useToast } from '@components/ui/toast';

/** Exposes the toast API as buttons so tests can trigger toasts via the UI. */
const Trigger = () => {
    const toast = useToast();
    return (
        <div>
            <button onClick={() => toast.error('err msg')}>error</button>
            <button onClick={() => toast.info('info msg')}>info</button>
            <button onClick={() => toast.success('ok msg')}>success</button>
            <button onClick={() => toast.show({ message: 'shown' })}>show</button>
        </div>
    );
};

const renderWithProvider = () =>
    render(
        <ToastProvider>
            <Trigger />
        </ToastProvider>,
    );

describe('ToastProvider / useToast', () => {
    it('throws when used outside a provider', () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(() => render(<Trigger />)).toThrow(/useToast must be used within ToastProvider/);
        spy.mockRestore();
    });

    it('raises an error as an alert, with its tone and a title', async () => {
        renderWithProvider();

        await userEvent.click(screen.getByText('error'));

        const toast = screen.getByRole('alert');
        expect(toast).toHaveClass('toast', 'error');
        expect(toast).toHaveTextContent('Something went wrong');
        expect(toast).toHaveTextContent('err msg');
    });

    it('announces news politely, as a status', async () => {
        renderWithProvider();
        await userEvent.click(screen.getByText('success'));
        expect(screen.getByRole('status')).toHaveTextContent('ok msg');
    });

    it('renders info and success tones', async () => {
        renderWithProvider();

        await userEvent.click(screen.getByText('info'));
        await userEvent.click(screen.getByText('success'));

        expect(screen.getByText('info msg').closest('.toast')).toHaveClass('info');
        expect(screen.getByText('ok msg').closest('.toast')).toHaveClass('success');
    });

    it('defaults show() to the error tone', async () => {
        renderWithProvider();

        await userEvent.click(screen.getByText('show'));

        expect(screen.getByText('shown').closest('.toast')).toHaveClass('error');
    });

    it('dismisses a toast when its close button is clicked', async () => {
        renderWithProvider();
        await userEvent.click(screen.getByText('error'));
        expect(screen.getByText('err msg')).toBeInTheDocument();

        await userEvent.click(screen.getByLabelText('Dismiss notification'));

        expect(screen.queryByText('err msg')).not.toBeInTheDocument();
    });

    describe('auto-dismiss', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        it('fades news after five seconds and an error after eight', () => {
            renderWithProvider();

            fireEvent.click(screen.getByText('success'));
            fireEvent.click(screen.getByText('error'));
            act(() => {
                vi.advanceTimersByTime(5200);
            });
            expect(screen.queryByText('ok msg')).not.toBeInTheDocument();
            expect(screen.getByText('err msg')).toBeInTheDocument();

            act(() => {
                vi.advanceTimersByTime(2800);
            });
            expect(screen.queryByText('err msg')).not.toBeInTheDocument();
        });

        it('holds an alert while the pointer rests on it', () => {
            renderWithProvider();
            fireEvent.click(screen.getByText('error'));
            const alert = screen.getByRole('alert');

            act(() => {
                vi.advanceTimersByTime(3000);
            });
            fireEvent.mouseEnter(alert);
            act(() => {
                vi.advanceTimersByTime(20000);
            });
            expect(screen.getByText('err msg')).toBeInTheDocument();

            // Let go, and what was left of its eight seconds burns down.
            fireEvent.mouseLeave(alert);
            act(() => {
                vi.advanceTimersByTime(5000);
            });
            expect(screen.queryByText('err msg')).not.toBeInTheDocument();
        });
    });
});
