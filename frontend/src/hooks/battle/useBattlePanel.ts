import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
    describeMechanicalLogEntry,
    getReadyPetsUnified,
    isBattleRejection,
    isConsentFailure,
    opponentKey,
    pickRandomOpponent,
    describeBattleStage,
    sortOpponentsByMatch,
    toDialoguePet,
    useAuth,
    useBattleSession,
    useChainCapabilities,
    useBattleOutcome,
    useBattlePets,
    useBattleTaunts,
    useCreateBattleRoom,
    useLiveBattleAnimation,
    useOpponents,
    usePendingItems,
    usePetCooldowns,
    usePetList,
    useWinEstimate,
    shortHash,
    type BattlePersonas,
    type OpponentPet,
    type Pet,
    type BattleResolvedResult,
    type SimOutcome,
} from '@shared/core';
import { BATTLE_ROOM_WS_URL } from '../../config';
import { BATTLE_PATH, HOME_PATH } from '@constants/routes';
import { usePetErrorToast } from '@hooks/usePetErrorToast';
import { useResultDialogue } from './useResultDialogue';
import {
    BATTLE_FAIL_MESSAGE,
    MISMATCH_NOTICE_MESSAGE,
    VALIDATION_MESSAGE,
} from '@components/pet/interactions/panels/battle/battle-utils';
import { describeBattleFailure, logBattleFailure, signingLine } from '@components/pet/interactions/panels/battle/battle-words';
import { duelTiming } from '@components/pet/interactions/panels/battle/battle-timing';
import type { BattleOverlayProps, SceneExit } from '@components/pet/interactions/panels/battle/parts/battle-overlay';
import type { BattleSetupProps } from '@components/pet/interactions/panels/battle/parts/battle-setup';
import type { RestingPet } from '@components/pet/interactions/panels/battle/parts/fighter-roster';
import type { MechanicalLogLine } from '@components/pet/interactions/panels/battle/types';
import { strikeLabel } from '@components/game/strike-pop/label';

/** How long the mismatch interstitial stays up before revealing the (corrected)
 *  result card — see MISMATCH_NOTICE_MESSAGE / the reconciliation rule below. */
const MISMATCH_NOTICE_DURATION_MS = 2_000;

export interface UseBattlePanel {
    overlay: BattleOverlayProps;
    setup: BattleSetupProps;
    hashHint: string | null;
    /** A battle is being started or fought, so nothing that would drop it may be used: the
     *  page's tabs and the arena's mode switch lock while this is true. */
    inFlight: boolean;
}

/**
 * Headless controller for the battle panel. Owns all state, refs, queries,
 * handlers, and effects, and returns a view-model wired to the presentational
 * components. The panel component is then a pure view over this hook.
 *
 * Selection and validation are deliberately kept together here rather than
 * split into more hooks: they're tightly coupled (both random-match and
 * battle-start touch validation), so a single controller is the honest seam.
 * The two genuinely isolated concerns — outcome detection and dialogue — live
 * in their own hooks (`useBattleOutcome`, `useResultDialogue`) and are
 * composed below.
 *
 * No rematch action: publishing a receipt puts both participants on a cooldown
 * (`BATTLE_COOLDOWN_SECONDS`, 900s by default) regardless of outcome, so the exact
 * pairing that just fought can never legally re-battle immediately after a result —
 * a same-opponent "Rematch" button would always be rejected. Players re-battle by
 * picking a fresh opponent from the setup screen instead ("New fight" on the result).
 */
export const useBattlePanel = (): UseBattlePanel => {
    const navigate = useNavigate();
    const location = useLocation();
    // The room this battle is being watched through (§J). The URL is the source of
    // truth rather than a second piece of state: it is what handleBattle sets when
    // the room is minted, what a spectator opens, and what survives a reload — all
    // three have to agree, and duplicating it in state is how they stop agreeing.
    const { roomId = null } = useParams<{ roomId?: string }>();
    const capabilities = useChainCapabilities();
    const { isAuthenticated } = useAuth();
    // An approved battle session signs the intent without a wallet prompt, which changes what
    // the overlay should ask of the player while it is signed.
    const session = useBattleSession();
    const { pets, isLoading: petsLoading, refetch } = usePetList();
    // Ticks once a second while any pet rests, so a pet whose rest ends rejoins the fighters
    // and the resting ones' countdowns stay live.
    const cooldowns = usePetCooldowns(pets);
    // Pre-select the pet the player clicked "Battle" on from its gallery card
    // (navigate(BATTLE_PATH, { state: { petId } })) — falls back to unselected
    // for the generic nav entry, which carries no state. Only read once, on
    // mount; readyPets/selectedFighter below pick it up reactively once pets load.
    const [selectedPet1, setSelectedPet1] = useState(
        () => (location.state as { petId?: string } | null)?.petId ?? '',
    );
    const [selectedOpponent, setSelectedOpponent] = useState('');
    const [showResult, setShowResult] = useState(false);
    const [validationError, setValidationError] = useState<string | null>(null);
    // The battle overlay stays open continuously: taunts → battling → result.
    const [overlayOpen, setOverlayOpen] = useState(false);
    // The battle's id, kept in our own state so the result dialogue still has it
    // after the battle hook resets.
    const [settledBattleId, setSettledBattleId] = useState<string | null>(null);
    // The signed receipt has been verified. Result display still waits on the live
    // animation finishing (see the gating effect below), unless a mismatch was
    // found, in which case it waits on the notice.
    const [hasResolvedEvent, setHasResolvedEvent] = useState(false);
    // The client's own replay disagreed with the signed receipt (should never
    // happen). Shows a brief honest notice instead of silently correcting or
    // showing the wrong winner.
    const [mismatchNotice, setMismatchNotice] = useState(false);
    // Watching the finished fight again from the result ("Watch Again"), until it ends or is
    // skipped: the scene is titled a replay and offers a skip rather than a way back.
    const [replaying, setReplaying] = useState(false);
    // The taunts failed or came back empty, so the banter board says there is none rather than
    // waiting for a first taunt all fight.
    const [noBanter, setNoBanter] = useState(false);

    // Personas captured at battle start. The backend pre-generates the result
    // dialogue when the taunts are requested (keyed by matchup), so nothing
    // hash-triggered is needed here — these are reused for the settle read.
    const battlePersonasRef = useRef<BattlePersonas | null>(null);
    // Set when Start Battle is pressed: the wallet prompt is held until the
    // pre-fight taunts finish playing (so it doesn't pop while they're typing).
    // The ref is what the effects and callbacks read; the state mirrors it for the screen,
    // which offers Cancel rather than Back while nothing has been signed.
    const pendingBattleStartRef = useRef(false);
    const [startHeld, setStartHeld] = useState(false);
    const holdStart = useCallback((held: boolean) => {
        pendingBattleStartRef.current = held;
        setStartHeld(held);
    }, []);
    // Which Start Battle press is current. Cancel, done and unmount move it on, so a room
    // minted for an attempt the player has since left cannot pull them back to
    // `/battle/<room>`, open the overlay or start taunts behind their back.
    const attemptRef = useRef(0);
    useEffect(() => {
        const attempts = attemptRef;
        return () => {
            attempts.current += 1;
        };
    }, []);
    // Latest live-replay outcome, read by handleSuccess (defined before `battle`
    // exists) for the mismatch check. Assigned during render each time `battle`
    // updates, keeping the callback identity stable across renders. `useBattlePets`
    // calls handleSuccess from an effect, after this render has assigned it.
    const liveReplayRef = useRef<SimOutcome | null>(null);

    const activeChainKind = capabilities.activeKind;
    const {
        opponents,
        isLoading: opponentsLoading,
        isFetching: opponentsFetching,
        error: opponentsError,
        emptyReason: opponentsEmptyReason,
        refetch: refetchOpponents,
    } = useOpponents({ chain: activeChainKind });

    // Victory/defeat and level-up, both read straight off the verified receipt.
    const outcome = useBattleOutcome();

    const handleSuccess = useCallback(
        (result: BattleResolvedResult) => {
            setValidationError(null);
            // The verified receipt is authoritative — petId1 is the player's pet, so
            // firstWins is the player's verdict on either chain.
            outcome.applyResolvedOutcome(result.firstWins, result.attackerLeveledUp);
            const local = liveReplayRef.current?.result;
            if (local && local.firstWins !== result.firstWins) {
                console.error('[battle] live-replay mismatch — the signed receipt is authoritative', {
                    receipt: result,
                    local,
                });
                setMismatchNotice(true);
            }
            // Result display gates on the live animation finishing too (or the
            // mismatch notice, if one fired) — see the effect below.
            setHasResolvedEvent(true);
            void refetch();
            void refetchOpponents();
        },
        [outcome, refetch, refetchOpponents],
    );

    // The room is passed here, not just put in the URL: `accept` records it on the
    // ledger row, which is what makes the backend notify that room on every state
    // change. Without it the socket has nothing to join and this client falls back
    // to polling, while spectators holding the link are never told anything at all.
    const battle = useBattlePets({
        onSuccess: handleSuccess,
        roomId,
        roomSocketUrl: BATTLE_ROOM_WS_URL,
    });
    liveReplayRef.current = battle.liveReplay;

    // Deliberately not gated on overlayOpen: the animation must keep progressing
    // in the background while the overlay is minimized (handleBack below), so
    // showResult can still become true and auto-reopen the overlay once the
    // battle actually resolves, instead of stalling until the player returns.
    //
    // Timed to the arena: health and the log move on each blow's impact, with its damage
    // number, and the last strike is held for its fall and the winner's cheer before
    // `done`, which is what reveals the result card below.
    const replayLog = battle.liveReplay?.log ?? null;
    const timing = useMemo(() => duelTiming(replayLog), [replayLog]);
    const animation = useLiveBattleAnimation(
        replayLog,
        battle.liveReplay?.startHp1 ?? null,
        battle.liveReplay?.startHp2 ?? null,
        !showResult,
        timing,
    );

    // Reveal the result card once the authoritative event has arrived AND either
    // the live animation has finished or a mismatch cut it short (interstitial
    // instead). Never earlier — the verdict is never shown from the local sim.
    //
    // Revealing also raises the overlay, in the same commit. If the player minimized
    // it (handleBack) while the fight was in flight, the result still has to come
    // back to them: a minimized battle resolving silently in the background is the
    // thing this pairing exists to prevent. It used to be a second effect watching
    // `showResult`, which made the reveal a two-pass sequence whose order nothing in
    // the code stated, and left one render where the result was showing behind a
    // closed overlay. Both now happen together or not at all.
    useEffect(() => {
        if (!hasResolvedEvent) return;
        const reveal = () => {
            setShowResult(true);
            setOverlayOpen(true);
            setReplaying(false);
        };
        if (mismatchNotice) {
            const timer = setTimeout(() => {
                setMismatchNotice(false);
                reveal();
            }, MISMATCH_NOTICE_DURATION_MS);
            return () => clearTimeout(timer);
        }
        if (animation.done) reveal();
    }, [hasResolvedEvent, mismatchNotice, animation.done]);
    // AI pre-fight taunts — generated on Start Battle, in parallel with the wallet.
    // Requesting taunts also kicks off result pregen on the backend.
    const taunts = useBattleTaunts();
    const { reset: resetTaunts } = taunts;
    // Shareable room URL — minted alongside the taunts on Start Battle (see
    // handleBattle below), before the wallet has even signed, since no
    // on-chain identifier (tx hash / requestId) exists yet at that point.
    const { createRoom, isLoading: roomLoading } = useCreateBattleRoom();

    // Recomputed on every render rather than memoized on the list: the list does not change
    // when a rest ends, and the cooldown tick above re-renders while any pet rests, which is
    // what brings a rested pet back among the fighters.
    const readyPets = getReadyPetsUnified(pets);
    const readyIds = new Set(readyPets.map(({ id }) => id));
    const restingPets: RestingPet[] = pets
        .filter((pet) => !readyIds.has(pet.id))
        .map((pet) => ({ pet, label: cooldowns.statusFor(pet).battleLabel }));
    const selectedFighter = readyPets.find(({ id }) => id === selectedPet1)?.pet ?? null;
    const opponent = useMemo(
        () => opponents.find((o) => opponentKey(o.owner, o.id) === selectedOpponent),
        [opponents, selectedOpponent],
    );
    const fighterLevel = selectedFighter?.level ?? null;

    // The chosen pet is resting (handed over from its sheet, say): the fighter's sign says so
    // and when it is ready, rather than asking for a fighter with no reason.
    const chosenPet = selectedPet1 && !selectedFighter ? pets.find((pet) => pet.id === selectedPet1) : undefined;
    const chosenReadyIn = chosenPet ? cooldowns.statusFor(chosenPet).battleLabel : '';
    const fighterNote = chosenPet
        ? `${chosenPet.name} is resting, ready in ${chosenReadyIn === 'Ready!' ? 'a moment' : chosenReadyIn}`
        : null;

    // The two pets as they stood when the battle began. The live lists move under a running
    // battle: the rival leaves the opponent list once it is fighting or resting, and the fighter
    // leaves the ready list once its cooldown starts. Any refetch (a wallet prompt taking the
    // window's focus is enough) would otherwise blank a portrait and a name mid-fight, or fail
    // the held start's own check. The setup screen keeps reading the live lists.
    const [matchup, setMatchup] = useState<{ fighter: Pet; opponent: OpponentPet } | null>(null);
    const fighterInPlay = matchup?.fighter ?? selectedFighter;
    const opponentInPlay = matchup?.opponent ?? opponent;

    const sortedOpponents = useMemo(
        () => sortOpponentsByMatch(opponents, fighterLevel),
        [opponents, fighterLevel],
    );

    // The pets actually on the floor: a resting pet or a rival gone from the list is not
    // estimated against, since no fight with it can start.
    const winEstimate = useWinEstimate(activeChainKind, selectedFighter?.id ?? null, opponent?.id ?? null);

    // Settled-battle dialogue read.
    const dialogue = useResultDialogue({
        activeChainKind,
        settledBattleId,
        selectedFighter: fighterInPlay,
        opponent: opponentInPlay,
        personasRef: battlePersonasRef,
        battleOutcome: outcome.battleOutcome,
        showResult,
    });

    // Receipt errors are folded into `battle.error` by the chain adapter.
    //
    // A server refusal goes in through the validation slot rather than the mutation one:
    // `usePetError` returns a validation message verbatim, while a mutation error is run
    // through the chain adapter's parser, which rewrites anything it does not recognise
    // into a generic "Transaction failed" and loses the reason the server gave.
    const rejectionMessage = isBattleRejection(battle.error) ? battle.error.message : null;
    usePetErrorToast(battle.error, null, validationError ?? rejectionMessage, BATTLE_FAIL_MESSAGE);

    // The battle ended in a failed state the server recorded (rejected, expired, forfeited, or
    // a record that could not be checked or sealed). Distinct from `battle.error`, which is a
    // refusal or a receipt that failed this browser's checks and closes the scene with an
    // alert; this one keeps the scene up, says what happened, and offers Close.
    const fightStopped = battle.phase === 'error' && !battle.error && !showResult;
    // The raw reason is for whoever is debugging; the player reads `describeBattleFailure`.
    useEffect(() => {
        logBattleFailure(battle.hash, battle.state, battle.failureReason);
    }, [battle.hash, battle.state, battle.failureReason]);
    // A battle that stops while the scene is put away comes back to say so, as a result does.
    useEffect(() => {
        if (fightStopped) setOverlayOpen(true);
    }, [fightStopped]);

    // A battle is being started or fought: from Start Battle until its result is on screen,
    // unless it stopped. Nothing that would drop it is offered meanwhile, and a scene put away
    // can be brought back.
    const inFlight =
        !showResult &&
        !fightStopped &&
        (roomLoading || startHeld || battle.isPending || battle.isConfirming || hasResolvedEvent);

    const canRandomMatch = Boolean(selectedFighter) && opponents.length > 0 && !opponentsLoading;
    // The battle id, shown so a player can look their receipt up later. Falls back to the
    // retained id: `battle.hash` clears once the battle settles, the hint should not.
    const hashHint = shortHash(battle.hash ?? settledBattleId);

    // The fighter is the one frozen into the matchup, like the rival: the setup screen stays
    // live under the overlay, and reading the selection here signed for whichever pet was
    // picked after Start Battle, not the one the overlay shows fighting.
    const startBattle = useCallback(() => {
        if (!fighterInPlay || !opponentInPlay) {
            setValidationError(VALIDATION_MESSAGE);
            return false;
        }

        setValidationError(null);
        void battle.mutate({
            petId1: fighterInPlay.id,
            petId2: opponentInPlay.id,
            defenderOwner: opponentInPlay.owner,
        });
        return true;
    }, [battle, fighterInPlay, opponentInPlay]);

    // Start Battle: generate AI pre-fight taunts, then hold the wallet prompt until
    // they finish playing (handleTauntsComplete / the empty-taunts fallback effect
    // fire startBattle). The overlay shows a loader until the taunts arrive, then
    // types them out. The backend pregen still kicks off at taunt-request time, so
    // the deferred wallet doesn't cost the result read any latency.
    const handleBattle = () => {
        battle.clearErrors();
        taunts.reset();
        holdStart(false);
        setNoBanter(false);
        setShowResult(false);
        setHasResolvedEvent(false);
        setMismatchNotice(false);
        setReplaying(false);
        outcome.resetOutcome();
        setSettledBattleId(null);

        if (!selectedPet1 || !opponent || !selectedFighter || !activeChainKind) {
            setValidationError(VALIDATION_MESSAGE);
            return;
        }
        setValidationError(null);
        setMatchup({ fighter: selectedFighter, opponent });
        attemptRef.current += 1;
        const attempt = attemptRef.current;

        // Mint the shareable room URL first — the Start Battle button shows a
        // loading state (roomLoading, from useCreateBattleRoom) until this
        // resolves, then the overlay opens and taunts/wallet proceed. Best-effort:
        // a failure still lets the battle proceed, just without a room URL for
        // this attempt (see useCreateBattleRoom's header comment).
        void createRoom({
            chain: activeChainKind,
            attackerPetId: selectedFighter.id,
            defenderPetId: opponent.id,
        }).then((mintedRoomId) => {
            // The player cancelled, finished or left while the room was minted.
            if (attempt !== attemptRef.current) return;
            // Navigate either way. On failure that clears a previous battle's room from
            // the URL, which would otherwise be handed to this battle's accept call and
            // push its updates to a room full of the wrong spectators.
            navigate(mintedRoomId ? `${BATTLE_PATH}/${mintedRoomId}` : BATTLE_PATH, { replace: true });

            setOverlayOpen(true);
            const personas = {
                attacker: toDialoguePet(selectedFighter),
                defender: toDialoguePet(opponent),
            };
            battlePersonasRef.current = personas;
            holdStart(true);
            taunts.generate({ chain: activeChainKind, ...personas });
        });
    };

    // The taunts finished typing — now prompt the wallet for the held battle.
    const handleTauntsComplete = useCallback(() => {
        if (!pendingBattleStartRef.current) return;
        holdStart(false);
        startBattle();
    }, [holdStart, startBattle]);

    // Fallback: if the taunts errored / produced nothing, don't strand the battle —
    // start it once generation settles empty (onComplete never fires with no turns).
    useEffect(() => {
        if (!pendingBattleStartRef.current) return;
        if (!taunts.isLoading && taunts.turns.length === 0) {
            holdStart(false);
            setNoBanter(true);
            startBattle();
        }
    }, [taunts.isLoading, taunts.turns.length, holdStart, startBattle]);

    // Minimizes the overlay ("back") without touching any in-flight battle
    // state — the signature, the live-replay animation and the poll all keep
    // running; the auto-reopen effect above brings the overlay back once
    // the result is ready, so a minimized battle can't resolve unseen, and the
    // setup offers "Watch it" to bring it back sooner. Only offered once the
    // challenge is being signed: before that the key calls the attempt off instead.
    const handleBack = () => {
        setOverlayOpen(false);
    };

    // Calls off an attempt that has not been signed yet: the face-off is still playing and
    // nothing has gone to the server but the room. Pressing Back here used to start the battle
    // at once. The chosen pets stay chosen, ready to try again or change.
    const handleCancelAttempt = () => {
        attemptRef.current += 1;
        holdStart(false);
        resetTaunts();
        setNoBanter(false);
        setOverlayOpen(false);
        setMatchup(null);
        setValidationError(null);
        navigate(BATTLE_PATH, { replace: true });
    };

    // Closes a battle that stopped, keeping the chosen pets, so the player can try again or
    // pick another rival. Its room goes from the address with it.
    const handleCloseStopped = () => {
        attemptRef.current += 1;
        battle.reset();
        resetTaunts();
        setNoBanter(false);
        setOverlayOpen(false);
        setMatchup(null);
        setSettledBattleId(null);
        navigate(BATTLE_PATH, { replace: true });
    };

    // Clears the chosen fighter and rival. Disabled on screen while a battle is in flight; it
    // still moves the attempt on, so a room being minted cannot open a fight after it.
    const handleClear = () => {
        attemptRef.current += 1;
        setSelectedPet1('');
        setSelectedOpponent('');
        setMatchup(null);
        setValidationError(null);
    };

    // What the result's ways out share: the fight is over and the next one starts from scratch.
    const endFight = () => {
        attemptRef.current += 1;
        setShowResult(false);
        setHasResolvedEvent(false);
        setMismatchNotice(false);
        setReplaying(false);
        setOverlayOpen(false);
        taunts.reset();
        setNoBanter(false);
        setValidationError(null);
        outcome.resetOutcome();
        setSelectedPet1('');
        setSelectedOpponent('');
        setMatchup(null);
    };

    // Leave: the result is closed and the player goes home.
    const handleDone = () => {
        endFight();
        navigate(HOME_PATH);
    };

    // New fight: the result is closed and the player stays in the arena to pick again. The
    // finished battle and its room are let go, so nothing of it follows the next one.
    const handleNewFight = () => {
        endFight();
        battle.reset();
        setSettledBattleId(null);
        navigate(BATTLE_PATH, { replace: true });
    };

    const handleRefreshOpponents = () => {
        void refetchOpponents();
    };

    // Re-plays the just-finished fight from the first strike. Reuses the same
    // showResult/animation.done gate that reveals the result card in the first place:
    // flipping showResult back to false resumes the animation (active = !showResult),
    // and the effect above flips it back to true on its own once animation.done is true
    // again.
    const handleWatchReplay = useCallback(() => {
        animation.replay();
        setReplaying(true);
        setShowResult(false);
    }, [animation]);

    // Straight back to the result from a replay.
    const handleSkipReplay = () => {
        setReplaying(false);
        setShowResult(true);
    };

    const handleSelectOpponent = useCallback((key: string) => {
        setSelectedOpponent(key);
    }, []);

    const handleRandomMatch = () => {
        if (!selectedFighter) {
            setValidationError('Choose your fighter before using random match');
            return;
        }

        const pick = pickRandomOpponent(opponents, selectedFighter.level);
        if (!pick) return;

        setValidationError(null);
        handleSelectOpponent(opponentKey(pick.owner, pick.id));
    };

    // Everything a failed battle triggers, in one effect and one commit. This was two
    // effects reading the same `battle.error`, so which of them ran first was decided
    // by where they happened to sit in the file. They are ordered here because the
    // order matters: tear down the in-flight UI, then act on what the failure says
    // about the opponent.
    //
    // `taunts.reset` rather than `taunts`: depending on the object re-ran the whole
    // body on any taunt-state change while an error was still set.
    useEffect(() => {
        if (!battle.error) return;

        // Stranding the player on the taunt/underway screen is the failure mode here
        // (e.g. wallet rejected). The error toast still shows. Skipped once the result
        // is up: a late failure must not yank away a card the player is reading.
        if (!showResult) {
            setOverlayOpen(false);
            holdStart(false);
            resetTaunts();
        }

        // A consent failure means this opponent's owner has no standing authorization
        // covering the fight (§D) — they never granted one, revoked it, or scoped it to
        // other pets. Matchmaking already excludes all three server-side, so this is the
        // narrow race where the grant died between the list being built and the battle
        // being accepted. Re-reading the list drops the opponent, and clearing the
        // selection stops the player re-picking the one choice that cannot succeed.
        //
        // Deliberately not every rejection: a level-band or daily-cap refusal is about
        // this attacker or today, not the opponent's willingness, and dropping them from
        // the list over it would be wrong.
        if (isConsentFailure(battle.error)) {
            setSelectedOpponent('');
            void refetchOpponents();
        }
    }, [battle.error, showResult, holdStart, resetTaunts, refetchOpponents]);

    // Once the battle id exists, keep it as the stable id for the result read.
    // Result dialogue was already pre-generated at taunt time (matchup-keyed), so
    // there's nothing to trigger off the id beyond keeping it.
    useEffect(() => {
        const hash = battle.hash;
        if (!hash || !activeChainKind) return;
        setSettledBattleId(hash);
    }, [battle.hash, activeChainKind]);


    // Pre-result phase (overlay stays open through taunts → battling).
    const isBattling = battle.isPending || battle.isConfirming;
    const preResultTitle = replaying
        ? 'Replay'
        : fightStopped
        ? 'Fight stopped'
        : isBattling
        ? 'The battle is underway…'
        : 'Face-off!';
    // The scene's one key, at the end of its title: skip a replay, close a stopped fight, call
    // off a face-off nothing has been signed for yet, or put a running battle away.
    const exitKey: SceneExit = replaying ? 'skip' : fightStopped ? 'close' : startHeld ? 'cancel' : 'back';
    const handleExit =
        exitKey === 'skip'
            ? handleSkipReplay
            : exitKey === 'close'
            ? handleCloseStopped
            : exitKey === 'cancel'
            ? handleCancelAttempt
            : handleBack;
    // A battle waits on its committed drand round, then on the signed receipt.
    // Label each phase so the wait doesn't keep showing "Awaiting your wallet".
    // The live-replay states take priority once the receipt is verified (see the
    // gating effect above): the result card itself never appears until
    // hasResolvedEvent AND (animation.done OR the mismatch notice has run its course).
    const preResultStatus = mismatchNotice
        ? MISMATCH_NOTICE_MESSAGE
        // A battle that ended badly said nothing at all: the overlay simply stopped
        // changing. The server records why it stopped, so say what that means.
        : fightStopped
        ? describeBattleFailure(battle.state, battle.failureReason)
        // A failed poll or a receipt that would not verify used to leave the overlay
        // spinning with the reason sitting unread in `error`. The alert says why.
        : battle.error
        ? 'This battle could not be followed.'
        // A read of the battle that failed is retried by the next poll, so it is said as
        // that rather than as a battle that failed.
        : battle.reconnecting
        ? 'Lost touch with the battle server. Retrying…'
        : hasResolvedEvent && !animation.done
        ? 'Result in — playing out the fight…'
        : !hasResolvedEvent && animation.done && battle.liveReplay
        ? 'Finalizing…'
        : battle.phase === 'awaiting-vrf' || battle.phase === 'resolving'
        // The battle's own state rather than one word for six of them. A battle stalled
        // waiting on the independent verifier looked identical to one about to finish.
        ? describeBattleStage(battle.state)
        : battle.isConfirming
        ? 'Checking the record…'
        : battle.isPending
        ? signingLine(Boolean(session.key))
        : null;

    const battleButtonLabel = roomLoading
        ? 'Preparing…'
        : taunts.isLoading
        ? 'Facing off…'
        : inFlight
        ? 'Battle running…'
        : 'Start Battle';
    // Gated on the pets themselves, not the ids picked: a resting pet handed over from its
    // sheet, or a rival that left the list on a refetch, leaves an id with nothing behind it.
    const battleDisabled = inFlight || overlayOpen || showResult || !selectedFighter || !opponent;
    const randomMatchDisabled = !canRandomMatch || inFlight || showResult;

    const fighterDisplayName = fighterInPlay?.name ?? 'Your pet';
    const opponentDisplayName = opponentInPlay?.name ?? 'Opponent';
    // Mechanical (round-by-round) log for the bottom log panel — null (not just empty)
    // when there's no live-replay feature this deployment (Solana, or an EVM deployment
    // with no GameConfig wired up), same fallback rule as liveHp1Percent/liveHp2Percent below.
    const liveLog: MechanicalLogLine[] | null = useMemo(
        () =>
            battle.liveReplay
                ? animation.history.map((entry) => ({
                      text: describeMechanicalLogEntry(entry, fighterDisplayName, opponentDisplayName),
                      isFighter: entry.attacker === 1,
                  }))
                : null,
        [battle.liveReplay, animation.history, fighterDisplayName, opponentDisplayName],
    );
    // The strike playing now, for the damage pop over its victim. Keyed on the strike itself
    // (a stable element of the log) so a re-render never replays the pop or its sound. From
    // the moment it begins, not when it lands: the arena plays the wind-up and lunge itself.
    const lastStrike = battle.liveReplay ? (animation.strike ?? undefined) : undefined;
    const strikeCount = animation.strikeCount;
    const liveStrike = useMemo(
        () =>
            lastStrike
                ? {
                      id: strikeCount,
                      victim: lastStrike.attacker === 1 ? ('enemy' as const) : ('fighter' as const),
                      damage: lastStrike.damage.toString(),
                      crit: lastStrike.crit,
                      magic: lastStrike.isMagic,
                      label: strikeLabel(lastStrike),
                      entry: lastStrike,
                  }
                : null,
        [lastStrike, strikeCount],
    );

    // The checks this browser ran on the signed receipt, carved into the Ledger Stone.
    const receipt = battle.verifiedReceipt;
    const ledger = useMemo(
        () =>
            receipt && battle.checks.length > 0
                ? {
                      battleId: receipt.battleId,
                      sequence: receipt.sequence,
                      round: receipt.beacon.round,
                      rounds: receipt.result.rounds,
                      checks: battle.checks,
                  }
                : null,
        [receipt, battle.checks],
    );

    // What the fight paid, for the result: the XP the signed receipt awards your pet (you are its
    // attacker), and any item it dropped, written with the receipt and waiting in the bag. The
    // waiting items are read again once a receipt arrives, since the drop came with it.
    const pendingItems = usePendingItems(activeChainKind);
    const { refetch: refetchPending } = pendingItems;
    const receiptId = receipt?.battleId;
    useEffect(() => {
        if (receiptId) refetchPending();
        // Once per receipt: the function is a new one on every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [receiptId]);
    const drop = receiptId
        ? (pendingItems.pending.find((entry) => entry.source === 'battle_drop' && entry.sourceRef === receiptId)?.item ?? null)
        : null;

    const overlay: BattleOverlayProps = {
        open: overlayOpen,
        showResult,
        battleOutcome: outcome.battleOutcome,
        fighter: fighterInPlay,
        opponent: opponentInPlay,
        resultTurns: dialogue.resultTurns,
        dialogueLoading: dialogue.dialogueLoading,
        resultAttackerName: dialogue.attackerName,
        resultDefenderName: dialogue.defenderName,
        onDone: handleDone,
        onNewFight: handleNewFight,
        onBack: handleExit,
        exitKey,
        preResultTitle,
        preResultStatus,
        tauntsLoading: taunts.isLoading,
        tauntsTurns: taunts.turns,
        noBanter,
        onTauntsComplete: handleTauntsComplete,
        fighterName: fighterDisplayName,
        opponentName: opponentDisplayName,
        // Live-replay animation: only populated once the signed receipt is
        // verified; battle-overlay starts both at full health until then.
        liveHp1Percent: battle.liveReplay ? animation.hp1Percent : null,
        liveHp2Percent: battle.liveReplay ? animation.hp2Percent : null,
        liveLog,
        liveFlourish: animation.flourish,
        // Nothing to replay without a live-replay log (Solana, or an EVM deployment with
        // no GameConfig wired up — see the liveLog comment above for the same fallback rule).
        canReplay: Boolean(battle.liveReplay?.log?.length),
        onWatchReplay: handleWatchReplay,
        // Only while the round itself is outstanding: once `seeded`, the Pulse has spoken.
        awaitingPulse: battle.state === 'accepted' || battle.state === 'committed',
        liveStrike,
        ledger,
        xpAwarded: receipt?.progression?.attacker.xpAwarded ?? null,
        drop,
    };

    const setup: BattleSetupProps = {
        selectedFighter,
        opponent,
        fighterNote,
        randomMatchDisabled,
        onRandomMatch: handleRandomMatch,
        readyPets,
        restingPets,
        petsLoading: petsLoading && pets.length === 0,
        selectedPet1,
        onSelectFighter: setSelectedPet1,
        sortedOpponents,
        selectedOpponentKey: selectedOpponent,
        onSelectOpponent: handleSelectOpponent,
        signedIn: isAuthenticated,
        opponentsLoading,
        opponentsFetching,
        opponentsFailed: Boolean(opponentsError),
        opponentsEmptyReason,
        onRefreshOpponents: handleRefreshOpponents,
        onBattle: handleBattle,
        battleDisabled,
        battleButtonLabel,
        onClear: handleClear,
        inFlight,
        // The scene is put away while the battle runs on: the setup offers it back.
        onWatchBattle: inFlight && !overlayOpen ? () => setOverlayOpen(true) : null,
        // The fight's scene covers the screen, and the setup's pets tray would float over its
        // foot (the tray's slot stands above the page), so the rosters wait behind it.
        showRosters: !overlayOpen,
        winEstimate,
    };

    return {
        overlay,
        setup,
        hashHint,
        inFlight,
    };
};
