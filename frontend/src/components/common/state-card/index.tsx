import React from 'react';
import DashboardPanel from '@components/common/dashboard-panel';

export type StateCardProps = {
    title: React.ReactNode;
    sub?: React.ReactNode;
    children?: React.ReactNode;
    /** Extra classes on the outer panel (e.g. `interaction-standalone`). */
    containerClassName?: string;
    /** Passed to DashboardPanel — renders a ← Back button in the top-left title bar. */
    back?: () => void;
};

/**
 * A page's frame for its gates (no wallet, not signed in, no pets) and for the page itself: the
 * shared `DashboardPanel` with a `pet-interactions` modifier, an optional line under the title,
 * and the body.
 */
const StateCard: React.FC<StateCardProps> = ({ title, sub, children, containerClassName, back }) => (
    <DashboardPanel
        title={title}
        className={`pet-interactions${containerClassName ? ` ${containerClassName}` : ''}`}
        headingId="pet-interactions-heading"
        back={back}
    >
        {sub ? <p className="sub">{sub}</p> : null}
        {children}
    </DashboardPanel>
);

export default StateCard;
