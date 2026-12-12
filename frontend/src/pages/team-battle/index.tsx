import React from 'react';
import InteractionStandalone from '@components/pet/interactions/standalone';
import TeamPanel from '@components/pet/interactions/panels/team';
import NeonButton from '@components/ui/neon-button';
import ArenaModes from '@components/game/arena-modes';
import { BATTLE_PATH } from '@constants/interactionRoutes';
import { useBattleConfig } from '@shared/core';
import { useIsleNavigate } from '@hooks/useIsleNavigate';
import { usePrefetchBattleStage } from '@components/game/battle-stage/useBattleStage';

/**
 * Top-level `/team-battle` page: challenging another player's team of three, and setting up
 * your own (docs/plan-team-battles-3v3.md).
 *
 * Its own route rather than a tab of `/battle`, because it is its own activity: a squad to
 * build and place, and a defence team to keep, neither of which a duel has. Its doors (the
 * arena's mode switch, the Shore's camp, the More sheet) appear only while the backend accepts
 * team battles; this page says so itself when reached by address while they are switched off.
 */
const TeamBattlePage: React.FC = () => {
    const navigate = useIsleNavigate();
    usePrefetchBattleStage();
    const { data: config, isLoading, isError, refetch } = useBattleConfig();

    return (
        <InteractionStandalone action="teambattle" minPets={1} showWhileLoading>
            {/* The panel draws the mode row itself, with its own tabs on it. */}
            {config?.team?.enabled ? <TeamPanel /> : <ArenaModes />}
            {config?.team?.enabled ? null : isLoading ? (
                <p className="pending-hint">Loading team battles…</p>
            ) : isError ? (
                // Not "switched off": a failed read says nothing about whether team battles are open.
                <div className="interface">
                    <p>Could not reach the game server to load team battles.</p>
                    <NeonButton tone="magenta" onClick={() => void refetch()}>
                        Try again
                    </NeonButton>
                </div>
            ) : (
                <div className="interface">
                    <p>Team battles are not open on this server yet.</p>
                    <NeonButton tone="magenta" onClick={() => navigate(BATTLE_PATH)}>
                        Go to the Battle Arena
                    </NeonButton>
                </div>
            )}
        </InteractionStandalone>
    );
};

export default TeamBattlePage;
