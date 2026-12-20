import React from 'react';
import InteractionStandalone from '@components/pet/interactions/standalone';
import TeamPanel from '@components/pet/interactions/panels/team';
import NeonButton from '@components/ui/neon-button';
import ArenaModes from '@components/game/arena-modes';
import GateScene from '@components/game/gate-scene';
import { AuthActionButton } from '@components/common';
import { BATTLE_PATH } from '@constants/routes';
import { useAuth, useBattleConfig } from '@shared/core';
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
 *
 * Everything on it needs a signed-in session (the open teams, the defence plan and the challenge
 * are all JWT-gated), so a signed-out player meets the same sign-in gate every such page shows,
 * rather than a failed read dressed as a server problem.
 */
const TeamBattlePage: React.FC = () => {
    const navigate = useIsleNavigate();
    usePrefetchBattleStage();
    const { isAuthenticated } = useAuth();
    const { data: config, isLoading, isError, refetch } = useBattleConfig();

    if (!isAuthenticated) {
        return (
            <InteractionStandalone action="teambattle" showWhileLoading>
                <ArenaModes />
                <GateScene
                    kind="lock"
                    title="Sign in"
                    text="Sign in to build a squad and challenge other players' teams."
                    hint="Signing in proves this wallet is yours. It is a free signature, not a transaction."
                >
                    <AuthActionButton tone="amber" signInLabel="Sign in" />
                </GateScene>
            </InteractionStandalone>
        );
    }

    return (
        <InteractionStandalone action="teambattle" showWhileLoading>
            {/* The panel draws the mode row itself, with its own tabs on it. */}
            {config?.team?.enabled ? <TeamPanel /> : <ArenaModes />}
            {config?.team?.enabled ? null : isLoading ? (
                <p className="pending-hint">Loading team battles…</p>
            ) : isError ? (
                // Not "switched off": a failed read says nothing about whether team battles are open.
                <div className="interface">
                    <p>Could not reach the game server to load team battles.</p>
                    <NeonButton tone="amber" onClick={() => void refetch()}>
                        Try again
                    </NeonButton>
                </div>
            ) : (
                <div className="interface">
                    <p>Team battles are not open on this server yet.</p>
                    <NeonButton tone="amber" onClick={() => navigate(BATTLE_PATH)}>
                        Go to the Battle Arena
                    </NeonButton>
                </div>
            )}
        </InteractionStandalone>
    );
};

export default TeamBattlePage;
