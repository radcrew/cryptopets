import React from 'react';
import clsx from 'clsx';
import Icon, { CheckIcon } from '@components/ui/icon';
import { Tones } from '@constants/tones';
import MarriageTabBar from './parts/marriage-tab-bar';
import ProposeTab from './parts/propose-tab';
import AcceptTab from './parts/accept-tab';
import ActiveMarriages from './parts/active-marriages';
import SentProposals from './parts/sent-proposals';
import AcceptConfirmDialog from './parts/accept-confirm-dialog';
import DivorceConfirmDialog from './parts/divorce-confirm-dialog';
import { useMarriagePanel } from '@hooks/marriage/useMarriagePanel';
import styles from './index.module.css';

const MarriagePanel: React.FC = () => {
    const {
        tab,
        onTabChange,
        proposalCount,
        proposeTab,
        acceptTab,
        sentProposals,
        activeMarriages,
        pendingAccept,
        onCancelAccept,
        onConfirmAccept,
        pendingDivorce,
        onCancelDivorce,
        onConfirmDivorce,
        busy,
        isAccepting,
        isDivorcing,
        targetPetName,
        success,
    } = useMarriagePanel();

    return (
        <>
            <div className={clsx('interface', styles.root)}>

                <MarriageTabBar tab={tab} onChange={onTabChange} proposalCount={proposalCount} />

                {/* One tab at a time, each sized to the window: the altar alone, the proposals
                    either way, or the marriages. Stacked on one page they needed a scroll. */}
                {tab === 'propose' && <ProposeTab {...proposeTab} />}

                {tab === 'accept' && (
                    <div className={styles.proposalsTab}>
                        <AcceptTab {...acceptTab} />
                        <SentProposals {...sentProposals} />
                    </div>
                )}

                {tab === 'married' && <ActiveMarriages {...activeMarriages} />}
            </div>

            {pendingAccept && (
                <AcceptConfirmDialog
                    pending={pendingAccept}
                    targetPetName={targetPetName}
                    busy={busy}
                    isAccepting={isAccepting}
                    onCancel={onCancelAccept}
                    onConfirm={onConfirmAccept}
                />
            )}

            {pendingDivorce && (
                <DivorceConfirmDialog
                    pending={pendingDivorce}
                    petName={targetPetName}
                    spouseName={activeMarriages.petById.get(pendingDivorce.spouseId)?.name}
                    busy={busy}
                    isDivorcing={isDivorcing}
                    onCancel={onCancelDivorce}
                    onConfirm={onConfirmDivorce}
                />
            )}

            {success && (
                <div className="success-message">
                    <Icon as={CheckIcon} tone={Tones.Emerald} />
                    {success}
                </div>
            )}
        </>
    );
};

export default MarriagePanel;
