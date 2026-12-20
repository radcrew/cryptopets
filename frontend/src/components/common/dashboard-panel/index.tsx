import React from 'react';
import './index.css';
import RoundKey from '@components/ui/round-key';

export type DashboardPanelProps = {
    title: React.ReactNode;
    /** Muted line under the title (e.g. "Connect your wallet…"). */
    description?: React.ReactNode;
    /** Controls aligned to the header corner (e.g. refresh). */
    actions?: React.ReactNode;
    /** If provided, renders a ← Back button in the top-left of the title bar. */
    back?: () => void;
    /** Renders below the title bar; intended for the main panel content. */
    children?: React.ReactNode;
    /** Extra classes on the outer `.dashboard-panel` section. */
    className?: string;
    /** Optional id for the heading element (for aria-labelledby). */
    headingId?: string;
};

/**
 * The game screen a page stands in: its title on a hanging banner, a round back key, an
 * action slot and the page body, with no box around it so the page sits on its scene.
 * Page-specific styles compose by passing `className` (e.g. `pet-interactions`).
 */
const DashboardPanel: React.FC<DashboardPanelProps> = ({
    title,
    description,
    actions,
    back,
    children,
    className,
    headingId = 'dashboard-panel-heading',
}) => {
    const rootClass = `dashboard-panel${className ? ` ${className}` : ''}`;

    return (
        <section className={rootClass} aria-labelledby={headingId}>
            <div className="surface">
                <header className="title-bar">
                    {back != null ? (
                        <RoundKey icon="back" className="panel-back" onClick={back} aria-label="Back" />
                    ) : null}
                    <div className="intro">
                        <h2 id={headingId} className="heading">
                            {title}
                        </h2>
                        {description ? <p className="caption">{description}</p> : null}
                    </div>
                    {actions != null ? <div className="actions">{actions}</div> : null}
                </header>
                {children != null ? <div className="panel-body">{children}</div> : null}
            </div>
        </section>
    );
};

export default DashboardPanel;
