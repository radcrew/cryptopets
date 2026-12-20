import React, { useState } from 'react';

import ArenaModes from '@components/game/arena-modes';
import GateScene from '@components/game/gate-scene';
import { TabSwitch } from '@components/ui';
import NeonButton from '@components/ui/neon-button';
import { BATTLE_PATH } from '@constants/routes';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import { useChainCapabilities } from '@shared/core';

import TeamChallenge from './team-challenge';
import TeamPlan from './team-plan';

const TABS = [
    { id: 'challenge', label: 'Challenge' },
    { id: 'plan', label: 'Your team' },
] as const;

type TabId = (typeof TABS)[number]['id'];

/**
 * Three-on-three team battles (docs/plan-team-battles-3v3.md): challenging another player's
 * team, and setting up your own. The challenge side owns a state machine and a battle
 * subscription, so it is unmounted rather than hidden when the other tab is open.
 *
 * Team battles run on Base only for now: the backend refuses a team challenge or defence plan
 * from any other chain. A Solana wallet is told so at the door, rather than shown a squad
 * builder with no teams to fight and a save that fails.
 */
const TeamPanel: React.FC = () => {
    const [tab, setTab] = useState<TabId>('challenge');
    // A team battle is being signed or fought: the tabs and the mode switch lock, since leaving
    // the challenge would drop the battle's screen with it.
    const [busy, setBusy] = useState(false);
    const { activeKind } = useChainCapabilities();
    const navigate = useIsleNavigate();

    if (activeKind && activeKind !== 'evm') {
        return (
            <>
                <ArenaModes />
                <GateScene
                    kind="wallet"
                    title="Base only for now"
                    text="Team battles run on Base only for now. Connect a Base wallet to build a squad, or fight a duel with this one."
                >
                    <NeonButton tone="amber" onClick={() => navigate(BATTLE_PATH)}>
                        Fight a duel
                    </NeonButton>
                </GateScene>
            </>
        );
    }

    return (
        <>
            {/* On the arena's mode row, beside the duel and team switch, so the two cost one row. */}
            <ArenaModes locked={busy}>
                <TabSwitch options={TABS} value={tab} onChange={setTab} label="Team battles" tone="amber" />
            </ArenaModes>
            {tab === 'challenge' ? <TeamChallenge onBusyChange={setBusy} /> : <TeamPlan />}
        </>
    );
};

export default TeamPanel;
