import type React from 'react';
import { useMemo } from 'react';
import {
    toDialoguePet,
    useBattleDialogue,
    type BattleOutcome,
    type BattlePersonas,
    type DialogueTurn,
    type OpponentPet,
    type Pet,
    type PetChain,
} from '@shared/core';

interface UseResultDialogueArgs {
    activeChainKind: PetChain | null;
    /** Stable per-battle key (tx hash); null until the battle is confirming. */
    settledBattleId: string | null;
    selectedFighter: Pet | null;
    opponent?: OpponentPet;
    /** Personas captured at battle start, used once the fighter goes on cooldown. */
    personasRef: React.MutableRefObject<BattlePersonas | null>;
    battleOutcome: BattleOutcome;
    showResult: boolean;
}

export interface UseResultDialogue {
    /** AI result-phase reactions to play on the result screen. */
    resultTurns: DialogueTurn[];
    dialogueLoading: boolean;
    attackerName: string;
    defenderName: string;
}

/**
 * Fetch the settled battle's AI dialogue for the result screen.
 * Falls back to the personas captured at battle start because the fighter drops
 * out of the ready list (→ null) once it goes on cooldown, which would otherwise
 * disable the query and the pre-generated result would never be fetched.
 *
 * Nothing waits on it: Leave works as soon as the result is known, and leaving stops the
 * lines typing. It used to hold Leave for up to six seconds with no reason given.
 */
export const useResultDialogue = ({
    activeChainKind,
    settledBattleId,
    selectedFighter,
    opponent,
    personasRef,
    battleOutcome,
    showResult,
}: UseResultDialogueArgs): UseResultDialogue => {
    const dialogueWinner =
        battleOutcome === null
            ? null
            : battleOutcome.result === 'victory'
            ? 'attacker'
            : 'defender';

    const attackerDialogueInput = useMemo(
        () =>
            selectedFighter
                ? toDialoguePet(selectedFighter)
                : personasRef.current?.attacker ?? null,
        [selectedFighter, personasRef],
    );
    const defenderDialogueInput = useMemo(
        () => (opponent ? toDialoguePet(opponent) : personasRef.current?.defender ?? null),
        [opponent, personasRef],
    );

    const { turns: dialogueTurns, isLoading: dialogueLoading } = useBattleDialogue({
        chain: activeChainKind,
        battleId: settledBattleId,
        attacker: attackerDialogueInput,
        defender: defenderDialogueInput,
        winner: dialogueWinner,
        leveledUp: battleOutcome?.leveledUp ?? false,
        enabled: showResult && battleOutcome !== null,
    });

    // Taunts already played pre-fight — only show the AI result reactions here.
    const resultTurns = useMemo(
        () => dialogueTurns.filter((t) => t.phase === 'result'),
        [dialogueTurns],
    );

    return {
        resultTurns,
        dialogueLoading,
        attackerName: attackerDialogueInput?.name ?? 'Your pet',
        defenderName: defenderDialogueInput?.name ?? 'Opponent',
    };
};
