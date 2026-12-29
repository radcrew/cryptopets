// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { ToastProvider } from '@components/ui/toast';
import { useSuccessAlert } from '@hooks/useNoticeAlert';

const Done: React.FC<{ message: string | null }> = ({ message }) => {
    useSuccessAlert(message, 'Renamed');
    return null;
};

const inAlerts = (message: string | null) => (
    <ToastProvider>
        <Done message={message} />
    </ToastProvider>
);

describe('useSuccessAlert', () => {
    // Over the page rather than in its flow, so a page laid out to fit the window keeps its height.
    it('raises one alert per message, and another once a new one comes', () => {
        const { rerender } = render(inAlerts('Alpha is now called "Gamma".'));
        rerender(inAlerts('Alpha is now called "Gamma".'));
        expect(screen.getAllByText('Alpha is now called "Gamma".')).toHaveLength(1);
        expect(screen.getByText('Renamed')).toBeInTheDocument();

        rerender(inAlerts(null));
        rerender(inAlerts('Alpha is now called "Gamma".'));
        expect(screen.getAllByText('Alpha is now called "Gamma".')).toHaveLength(2);
    });

    it('does nothing outside the alerts, so a component renders on its own', () => {
        render(<Done message="Proposal sent!" />);
        expect(screen.queryByText('Proposal sent!')).toBeNull();
    });
});
