import clsx from 'clsx';
import React, { useEffect, useState } from 'react';

import { AuthActionButton } from '@components/common';
import InfoTooltip from '@components/ui/info-tooltip';
import NeonButton from '@components/ui/neon-button';
import SideSwitch from '@components/ui/side-switch';
import TabSwitch from '@components/ui/tab-switch';
import {
    firstFreeTile,
    type PlanRosterEntry,
    SQUAD_SIZE,
    type Tactic,
    useAuth,
    useChainCapabilities,
    useDefensePlan,
    usePetCooldowns,
    usePetEquipmentForPets,
    usePetList,
} from '@shared/core';

import PetTray, { TrayList } from '@components/layout/pet-tray';
import { useParty } from '@contexts/party';
import { useErrorAlert } from '@hooks/useErrorAlert';

import duel from '../battle/index.module.css';

import { type ArtPet, teamPetArt } from './art';
import { tacticShort } from './tactics';
import { ZoneGrid } from './team-board';
import TeamLineup, { type LineupPet } from './team-lineup';
import TeamFormationCheck from './team-formation-check';
import TeamPetDetails, { type PetSelection } from './team-pet-details';
import TeamPetGrid from './team-pet-grid';
import TeamPlanRules, {
    DEFAULT_PLAN_RULES,
    type PlanRules,
    planRulesError,
    rulesFromPlan,
} from './team-plan-rules';
import styles from './index.module.css';

const PLAN_VIEWS = [
    { id: 'team', label: 'Team' },
    { id: 'field', label: 'Field' },
    { id: 'rules', label: 'Rules' },
    { id: 'formation', label: 'Formation' },
] as const;

/** The right-hand sign's two faces, one at a time on a short window. */
const SIDE_VIEWS = [
    { id: 'rules', label: 'Rules' },
    { id: 'formation', label: 'Formation' },
] as const;

/**
 * The defence plan editor: the three pets that defend, each with a home tile and a tactic, laid out
 * as the team challenge is, in the arena: your team's plank sign with each pet's tactic (and the
 * chosen pet's details under it), the battlefield with your zone standing where challengers meet
 * it, and the rules and the formation check on signs across from it.
 *
 * A form over one action, so it keeps its own state rather than having a controller hook,
 * like the other single-action panels. Saving signs the plan and replaces the previous one.
 */
const TeamPlan: React.FC = () => {
    const { pets, isLoading } = usePetList();
    const { activeKind } = useChainCapabilities();
    // Ticks once a second while any pet rests, so the "Resting" labels clear on their own.
    usePetCooldowns(pets);
    const { isAuthenticated } = useAuth();
    const petsLoading = isLoading && pets.length === 0;
    const { plan, save, revoke, isPending, error } = useDefensePlan();
    useErrorAlert(error, 'defense-plan');
    const { openSummon } = useParty();
    const [roster, setRosterState] = useState<PlanRosterEntry[]>([]);
    const [selected, setSelected] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const [rules, setRulesState] = useState<PlanRules>(DEFAULT_PLAN_RULES);
    // Any edit makes the team on screen a different one from the team saved, so the line saying
    // it is saved goes with the first change.
    const setRoster: typeof setRosterState = (next) => {
        setMessage(null);
        setRosterState(next);
    };
    const setRules = (next: PlanRules) => {
        setMessage(null);
        setRulesState(next);
    };
    // Which of the rules and the formation check a short window shows; a taller one shows both.
    const [sideView, setSideView] = useState<(typeof SIDE_VIEWS)[number]['id']>('rules');
    const rulesError = planRulesError(rules);

    // Starts from the saved plan, so editing one is a change rather than a rebuild. Not an edit,
    // so the saved line it follows stays.
    useEffect(() => {
        if (plan) {
            setRosterState(
                plan.roster.map(({ petId, col, row, tactic }) => ({ petId, col, row, tactic })),
            );
            setRulesState(rulesFromPlan(plan));
        }
    }, [plan]);

    const name = (petId: string) => pets.find((p) => p.id === petId)?.name ?? `Pet #${petId}`;
    const art = (petId: string): ArtPet =>
        pets.find((p) => p.id === petId) ?? teamPetArt(activeKind === 'solana' ? 'solana' : 'evm', petId, 0n, name(petId));
    const rosterIds = roster.map((d) => d.petId);
    // What each defending pet wears, for its tile and its details board.
    const { byPet: gearByPet } = usePetEquipmentForPets({
        chain: activeKind === 'evm' || activeKind === 'solana' ? activeKind : null,
        petIds: rosterIds,
    });
    const gearOf = (petId: string) => gearByPet.get(petId) ?? [];

    const add = (petId: string) =>
        setRoster((current) => {
            if (current.length >= SQUAD_SIZE) return current;
            const free = firstFreeTile(current);
            return free
                ? [...current, { petId, col: free[0], row: free[1], tactic: 'focus' }]
                : current;
        });
    const remove = (petId: string) =>
        setRoster((current) => current.filter((d) => d.petId !== petId));
    const place = (petId: string, col: number, row: number) =>
        setRoster((current) => {
            const moving = current.find((d) => d.petId === petId);
            if (!moving) return current;
            return current.map((d) => {
                if (d.petId === petId) return { ...d, col, row };
                if (d.col === col && d.row === row)
                    return { ...d, col: moving.col, row: moving.row };
                return d;
            });
        });
    const setTactic = (petId: string, tactic: Tactic) =>
        setRoster((current) => current.map((d) => (d.petId === petId ? { ...d, tactic } : d)));

    const selection = ((): PetSelection | null => {
        const draft = roster.find((d) => d.petId === selected);
        const pet = pets.find((p) => p.id === selected);
        if (!draft || !pet) return null;
        return {
            petId: pet.id,
            side: 0,
            pet: {
                art: pet,
                name: pet.name,
                level: pet.level,
                rarity: pet.rarity,
                dna: pet.dna,
                speciesId: pet.speciesId,
                readyAt: pet.readyAt,
            },
            col: draft.col,
            row: draft.row,
            tactic: draft.tactic,
        };
    })();

    // Your team as it lines up on its sign, each pet with its tactic to set.
    const lineup: LineupPet[] = roster.map((d) => {
        const pet = pets.find((p) => p.id === d.petId);
        return {
            petId: d.petId,
            art: art(d.petId),
            name: name(d.petId),
            level: pet?.level ?? 1,
            rarity: pet?.rarity ?? 1,
            dna: pet?.dna ?? 0n,
            speciesId: pet?.speciesId,
            tactic: d.tactic,
        };
    });
    const toggleSelected = (petId: string) => setSelected((current) => (current === petId ? null : petId));

    const handleSave = async () => {
        setMessage(null);
        if (await save({ roster, ...rules }))
            setMessage('Your team is saved. Other players can now challenge it.');
    };
    const handleWithdraw = async () => {
        setMessage(null);
        if (await revoke()) setMessage('Your team is withdrawn from challenges.');
    };

    // Too few pets for a team at all, which no editing fixes.
    const tooFewPets = !petsLoading && pets.length < SQUAD_SIZE;
    // Why Save is greyed, said beside it: a rules mistake used to hide behind the Formation tab
    // on a short window, leaving a dead key with no reason.
    const missing = SQUAD_SIZE - roster.length;
    const saveBlocked = tooFewPets
        ? null
        : missing > 0
          ? `Pick ${missing} more pet${missing === 1 ? '' : 's'} for your team.`
          : rulesError;

    return (
        <div className={clsx('interface', duel.battleSetup, styles.teamSetup, styles.planSetup)}>
            {/* A phone shows your team, the battlefield, the rules and the formation check one at a
                time. */}
            <SideSwitch name="team-plan-view" label="Defence team" options={PLAN_VIEWS} />
            <div className={clsx(styles.teamArena, styles.planArena)}>
                {/* Your team's sign: who defends and how each picks a target, and the chosen pet's
                    details under it. */}
                <div className={styles.planTeam}>
                    <section className={clsx(duel.sign, styles.teamSign)} aria-label="Your defence team">
                        <b className={duel.signTitle}>Your Team</b>
                        <TeamLineup
                            label="Your defence team"
                            slots={SQUAD_SIZE}
                            pets={lineup}
                            selectedPetId={selection ? selected : null}
                            onSelect={toggleSelected}
                            onTacticChange={setTactic}
                        />
                    </section>
                    {selection && (
                        <div className={styles.planDetails}>
                            <TeamPetDetails
                                selection={selection}
                                gear={gearOf(selection.petId)}
                                onTacticChange={(tactic) => setTactic(selection.petId, tactic)}
                            />
                        </div>
                    )}
                </div>

                {/* The battlefield: your zone where your team stands, its front column at the line
                    challengers come from, and their half across it, unknown. */}
                <div className={styles.field}>
                    <div className={styles.fieldStage}>
                        <div className={styles.fieldPlane}>
                            <ZoneGrid
                                label="Your defence zone"
                                side={0}
                                standing
                                members={roster.map((d) => ({
                                    petId: d.petId,
                                    col: d.col,
                                    row: d.row,
                                    art: art(d.petId),
                                    label: name(d.petId),
                                    sub: tacticShort(d.tactic),
                                    gear: gearOf(d.petId).map((worn) => worn.item),
                                }))}
                                selectedPetId={selection ? selected : null}
                                onPetClick={toggleSelected}
                                onEmptyClick={selection ? (col, row) => place(selection.petId, col, row) : undefined}
                                onDropPet={place}
                            />
                            <span className={styles.fieldLine} aria-hidden />
                            <ZoneGrid label="Where challengers stand" side={1} members={[]} concealed />
                        </div>
                    </div>
                </div>

                <div className={styles.arenaKeys}>
                    <div className={styles.fieldKeys}>
                        <AuthActionButton
                            tone="emerald"
                            className={duel.startKey}
                            disabled={isPending || roster.length !== SQUAD_SIZE || rulesError !== null}
                            onClick={() => void handleSave()}
                        >
                            {isPending ? 'Signing…' : 'Save team'}
                        </AuthActionButton>
                        <NeonButton size="sm" tone="ghost" disabled={isPending || !plan} onClick={() => void handleWithdraw()}>
                            Withdraw
                        </NeonButton>
                    </div>
                    {tooFewPets && (
                        <>
                            <p className={clsx(styles.startHint, styles.startHintBlocked)}>A team needs three pets.</p>
                            <NeonButton tone="amber" size="sm" onClick={() => openSummon()}>
                                Summon a pet
                            </NeonButton>
                        </>
                    )}
                    {saveBlocked && !message && (
                        <p className={clsx(styles.startHint, styles.startHintBlocked)}>{saveBlocked}</p>
                    )}
                    {message && (
                        <p className={styles.startHint} role="status">
                            {message}
                        </p>
                    )}
                    {/* A saved team the rules have since left behind, said under the key that fixes
                        it rather than on a plank above the arena, which pushed the arena down. */}
                    {plan?.isStale && !tooFewPets && !saveBlocked && !message && (
                        <p className={clsx(styles.startHint, styles.startHintBlocked)} role="status">
                            The battle rules changed since you saved this team, so it cannot be challenged. Save it again.
                        </p>
                    )}
                </div>

                {/* Who may challenge it and how often, and how the placement works out, on signs. */}
                <div className={styles.planSigns} data-view={sideView}>
                    <div className={styles.planSignsSwitch}>
                        <TabSwitch
                            options={SIDE_VIEWS}
                            value={sideView}
                            onChange={setSideView}
                            label="Rules or formation"
                            tone="amber"
                        />
                    </div>
                    <TeamPlanRules
                        rules={rules}
                        onChange={setRules}
                        plan={plan}
                        signedIn={isAuthenticated}
                        disabled={isPending}
                    />
                    <TeamFormationCheck roster={roster} pets={pets} />
                </div>
            </div>

            {/* In the pets tray, above the dock: the same place on every screen. */}
            <PetTray label="Your pets">
                <TrayList
                    title={
                        <>
                            Your team · <strong className={styles.squadCount}>{roster.length}/{SQUAD_SIZE}</strong>
                        </>
                    }
                    actions={
                        <InfoTooltip subject="Building your team">
                            These three pets defend whenever someone challenges you. Tap a pet to add or
                            remove it. Tap a pet on the field to see its details. To move it, tap an empty
                            tile, or drag it to any tile; dropped on another pet, the two swap. Set each
                            pet&apos;s tactic on your team&apos;s sign.
                        </InfoTooltip>
                    }
                >
                    <TeamPetGrid
                        loading={petsLoading}
                        label="Your pets"
                        pets={pets}
                        selected={rosterIds}
                        max={SQUAD_SIZE}
                        onToggle={(petId) => (rosterIds.includes(petId) ? remove(petId) : add(petId))}
                    />
                </TrayList>
            </PetTray>
        </div>
    );
};

export default TeamPlan;
