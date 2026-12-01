import clsx from 'clsx';
import React, { useEffect, useState } from 'react';

import { AuthActionButton } from '@components/common';
import InfoTooltip from '@components/ui/info-tooltip';
import NeonButton from '@components/ui/neon-button';
import SideSwitch from '@components/ui/side-switch';
import {
    firstFreeTile,
    type PlanRosterEntry,
    SQUAD_SIZE,
    type Tactic,
    useAuth,
    useDefensePlan,
    usePetCooldowns,
    usePetList,
} from '@shared/core';

import PetTray, { TrayList } from '@components/layout/pet-tray';
import { useErrorAlert } from '@hooks/useErrorAlert';

import { type ArtPet, teamPetArt } from './art';
import { tacticShort } from './tactics';
import { ZoneGrid } from './team-board';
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
    { id: 'tactic', label: 'Tactic' },
    { id: 'rules', label: 'Rules' },
    { id: 'formation', label: 'Formation' },
] as const;

/**
 * The defence plan editor: the three pets that defend, each with a home tile and a tactic.
 *
 * A form over one action, so it keeps its own state rather than having a controller hook,
 * like the other single-action panels. Saving signs the plan and replaces the previous one.
 */
const TeamPlan: React.FC = () => {
    const { pets, isLoading } = usePetList();
    // Ticks once a second while any pet rests, so the "Resting" labels clear on their own.
    usePetCooldowns(pets);
    const { isAuthenticated } = useAuth();
    const petsLoading = isLoading && pets.length === 0;
    const { plan, save, revoke, isPending, error } = useDefensePlan();
    useErrorAlert(error, 'defense-plan');
    const [roster, setRoster] = useState<PlanRosterEntry[]>([]);
    const [selected, setSelected] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const [rules, setRules] = useState<PlanRules>(DEFAULT_PLAN_RULES);
    const rulesError = planRulesError(rules);

    // Starts from the saved plan, so editing one is a change rather than a rebuild.
    useEffect(() => {
        if (plan) {
            setRoster(
                plan.roster.map(({ petId, col, row, tactic }) => ({ petId, col, row, tactic })),
            );
            setRules(rulesFromPlan(plan));
        }
    }, [plan]);

    const name = (petId: string) => pets.find((p) => p.id === petId)?.name ?? `Pet ${petId}`;
    const art = (petId: string): ArtPet =>
        pets.find((p) => p.id === petId) ?? teamPetArt(petId, 0n, name(petId));
    const rosterIds = roster.map((d) => d.petId);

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

    const handleSave = async () => {
        setMessage(null);
        if (await save({ roster, ...rules }))
            setMessage('Your team is saved. Other players can now challenge it.');
    };
    const handleWithdraw = async () => {
        setMessage(null);
        if (await revoke()) setMessage('Your team is withdrawn from challenges.');
    };

    return (
        <div className={styles.planLayout}>
            {plan?.isStale && (
                <p className={clsx(styles.stale, styles.planBanner)} role="status">
                    The battle rules changed since you saved this team, so it cannot be challenged.
                    Save it again.
                </p>
            )}
            {/* A phone shows the team, the chosen pet's tactic, the rules and the formation check
                one at a time. */}
            <SideSwitch name="team-plan-view" label="Defence team" options={PLAN_VIEWS} />
            <div className={clsx(styles.panel, styles.arena)}>
                <div className={styles.boardRow}>
                    <div className={styles.zoneColumn}>
                        <h4 className={styles.columnHeading}>Defence zone</h4>
                        <ZoneGrid
                            label="Your defence zone"
                            side={0}
                            members={roster.map((d) => ({
                                petId: d.petId,
                                col: d.col,
                                row: d.row,
                                art: art(d.petId),
                                label: name(d.petId),
                                sub: tacticShort(d.tactic),
                            }))}
                            selectedPetId={selection ? selected : null}
                            onPetClick={(petId) =>
                                setSelected((current) => (current === petId ? null : petId))
                            }
                            onEmptyClick={
                                selection
                                    ? (col, row) => place(selection.petId, col, row)
                                    : undefined
                            }
                            onDropPet={place}
                        />
                    </div>
                    <div className={styles.detailsColumn}>
                        <h4 className={styles.columnHeading}>Pet details</h4>
                        <TeamPetDetails
                            selection={selection}
                            onTacticChange={
                                selection
                                    ? (tactic) => setTactic(selection.petId, tactic)
                                    : undefined
                            }
                        />
                    </div>
                </div>

                {/* The team's count and its help are on the pets tray's title, over the pets. */}
                <div className={styles.sectionHead}>
                    <div className={styles.row}>
                        <AuthActionButton
                            size="sm"
                            tone="emerald"
                            disabled={
                                isPending || roster.length !== SQUAD_SIZE || rulesError !== null
                            }
                            onClick={() => void handleSave()}
                        >
                            {isPending ? 'Signing…' : 'Save team'}
                        </AuthActionButton>
                        <NeonButton
                            size="sm"
                            tone="magenta"
                            disabled={isPending || !plan}
                            onClick={() => void handleWithdraw()}
                        >
                            Withdraw
                        </NeonButton>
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
                                These three pets defend whenever someone challenges you. Tap a pet to add
                                or remove it. Tap a pet on the zone to see its details and set its tactic.
                                To move it, tap an empty tile, or drag it to any tile; dropped on another
                                pet, the two swap.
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
                {!petsLoading && pets.length < SQUAD_SIZE && (
                    <p className={styles.muted}>A team needs three pets.</p>
                )}
                {message && <p role="status">{message}</p>}
            </div>
            <div className={styles.planSide}>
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
    );
};

export default TeamPlan;
