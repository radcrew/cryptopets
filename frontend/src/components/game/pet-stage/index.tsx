import React from 'react';
import clsx from 'clsx';
import { petKindName, getRarityColor, type Pet } from '@shared/core';

import PetArt from '@components/pet/pet-art';
import { FOOTLINE, type Pose } from '@components/game/pose-sheets';
import styles from './index.module.css';

export type StageTone = 'cyan' | 'violet' | 'amber' | 'magenta' | 'sea' | 'flame';

type PetStageProps = {
    pet: Pet | null;
    /** The page's accent: tints the spotlight and the pedestal's glow. */
    tone: StageTone;
    /** Said on the empty pedestal before a pet is chosen. */
    emptyHint: string;
    /** What the action will do, drawn beside the pet: an XP bar, a level jump, a name plaque. */
    children?: React.ReactNode;
    /** Stands beside another stage (two fighters, two parents, a pet and its partner), so on a
     *  phone it gets half the width and shrinks to fit it. */
    paired?: boolean;
    /** Turns the pet's painting to face right, toward a stage beside it (see PetArt). */
    mirror?: boolean;
    /** The mood it stands in, when its species has a pose sheet (see PetArt): cheering once its
     *  action succeeds, in love at the altar. */
    pose?: Pose;
    /** Shows its name and level on a plate under the pedestal; a page that names the pet
     *  elsewhere (the arena's signs) turns it off. */
    plate?: boolean;
    /** The pedestal the page paints for its pets, when it has one of its own: the breeding lab's
     *  stone drum. The arena's two sides take theirs from their tones. */
    ground?: 'lab';
    className?: string;
};

/**
 * A pet standing on a lit pedestal: the centre of every page that acts on one pet. It stands
 * whole, feet on the pedestal, as the page mockups paint their pets in the scene, rather than in
 * a portrait's window; the arena's two sides stand on its painted rune pedestals.
 *
 * Before a pet is chosen the pedestal holds a ghostly "?" and says what to do, so choosing
 * one swaps a figure onto a stage that is already there and nothing below it moves.
 */
const PetStage: React.FC<PetStageProps> = ({ pet, tone, emptyHint, children, paired, mirror, pose, plate = true, ground, className }) => (
    <div className={clsx(styles.stage, styles[tone], ground && styles[ground], paired && styles.paired, className)}>
        <div className={styles.spot}>
            <span className={styles.beam} aria-hidden />
            <div
                className={clsx(styles.figure, !pet && styles.empty)}
                style={pet ? ({ '--rc': getRarityColor(pet.rarity, pet.chain) } as React.CSSProperties) : undefined}
                data-pose={pose}
                // Where its feet stand, for a scene that lays its painting's floor under them
                // (usePaintedFloor).
                data-ground={FOOTLINE}
            >
                {pet ? (
                    // Keyed by the pet, so choosing another starts its picture afresh rather than
                    // carrying over whether the last one loaded or failed.
                    <PetArt
                        key={`${pet.chain}-${pet.id}`}
                        pet={pet}
                        fill
                        whole
                        emojiClassName={styles.emoji}
                        mirror={mirror}
                        pose={pose}
                    />
                ) : (
                    <span className={styles.ghost}>?</span>
                )}
            </div>
            <span className={styles.pedestal} aria-hidden />
            {!plate ? null : pet ? (
                <div className={styles.plate}>
                    <b title={pet.name}>{pet.name}</b>
                    <small>
                        Lv {pet.level} · {petKindName(pet)}
                    </small>
                </div>
            ) : (
                <p className={styles.hint}>{emptyHint}</p>
            )}
        </div>
        {children && <div className={styles.effect}>{children}</div>}
    </div>
);

/** A labelled bar for a stage's effect card, such as the XP a pet has toward its next level. */
export const StageBar: React.FC<{ label: string; value: string; percent: number }> = ({ label, value, percent }) => (
    <div className={styles.bar}>
        <span className={styles.barHead}>
            <b>{label}</b>
            <span>{value}</span>
        </span>
        <span className={styles.barTrack}>
            <span className={styles.barFill} style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
        </span>
    </div>
);

/** The small heading at the top of a stage's effect card. */
export const StageKicker: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <span className={styles.kicker}>{children}</span>
);

export default PetStage;
