import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { useNavigate } from 'react-router-dom';
import {
    battleStats,
    getGeneration,
    petKindName,
    getPetSkill,
    getRarityColor,
    getRarityName,
    getXpNumbers,
    getXpPercent,
    SLOT_NAMES,
    useChainCapabilities,
    usePetCooldowns,
    usePetEquipmentForPets,
    usePetGrowth,
    usePetList,
    type EquippedItem,
    type Pet,
    type PetCooldownStatus,
    type PetGrowth,
} from '@shared/core';

import ItemArt from '@components/item/item-art';
import TierFrame from '@components/game/tier-frame';
import CompanionPreview from '@components/pet/companion-preview';
import PetArt from '@components/pet/pet-art';
import StoryPreview from '@components/pet/story-preview';
import SendPetModal from '@components/pet/transfer/send-pet-modal';
import {
    BATTLE_PATH,
    BREED_PATH,
    INVENTORY_PATH,
    RENAME_PATH,
    TRAIN_PATH,
} from '@constants/routes';
import RoundKey from '@components/ui/round-key';
import { useDialogFocus } from '@hooks/useDialogFocus';
import styles from './pet-sheet.module.css';
import type { IconType } from 'react-icons';
import Icon, {
    BackpackIcon,
    BattleIcon,
    BrainIcon,
    CrystalIcon,
    EggIcon,
    HeartIcon,
    MagicIcon,
    MuscleIcon,
    QuillIcon,
    SendIcon,
    ShieldIcon,
    SpellbookIcon,
    TalkIcon,
    WingfootIcon,
} from '@components/ui/icon';

const SLOT_ICONS: Record<string, IconType> = { weapon: BattleIcon, armor: ShieldIcon, trinket: CrystalIcon };

/**
 * The pet's battle stats as a fight starts from them, before gear and skill, named as the gene
 * board names them. A 3.0 EVM pet has six, Speed among them, from its birth genes plus trained
 * points, its current tier and its Bond (`battleStats`); a Solana pet has no Speed, so five.
 */
const stats = (pet: Pet, growth: PetGrowth | null) => {
    const s = battleStats({
        chain: pet.chain,
        dna: pet.dna,
        rarity: pet.rarity,
        level: pet.level,
        trained: growth?.trained,
        bond: growth?.bond,
    });
    const list = [
        { label: 'HP', title: 'Health', value: s.hp, icon: HeartIcon },
        { label: 'ATK', title: 'Attack', value: s.atk, icon: BattleIcon },
        { label: 'DEF', title: 'Defence', value: s.def, icon: ShieldIcon },
        { label: 'INT', title: 'Intelligence', value: s.int, icon: BrainIcon },
        { label: 'MDEF', title: 'Magic defence', value: s.mdef, icon: MagicIcon },
    ];
    if (s.spd !== null) list.push({ label: 'SPD', title: 'Speed, which decides who strikes first', value: s.spd, icon: WingfootIcon });
    return list;
};

type Overlay = 'send' | 'story' | 'talk' | null;

/**
 * One pet's character sheet, opened by tapping it on the Shore or in the party.
 *
 * Everything the old collection card showed, from the same reads: art, rarity, level,
 * skill, XP, record, DNA stats, gear and cooldowns. Below them, a key for every
 * action. The actions that live on their own pages open that page with this pet already
 * chosen (`navigate(path, { state: { petId } })`, read by `usePetChoice`); sending, and the
 * story and companion previews, open over the sheet.
 */
const PetSheet: React.FC<{ petId: string; onClose: () => void; onBack?: () => void }> = ({
    petId,
    onClose,
    onBack,
}) => {
    const navigate = useNavigate();
    const { activeKind } = useChainCapabilities();
    const { pets } = usePetList();
    const pet = pets.find((p) => String(p.id) === petId) ?? null;
    const { statusFor } = usePetCooldowns(pet ? [pet] : []);
    const { byPet } = usePetEquipmentForPets({ chain: activeKind, petIds: pet ? [petId] : [] });
    const [overlay, setOverlay] = useState<Overlay>(null);
    const sheet = useRef<HTMLDivElement>(null);
    const closeRef = useRef(onClose);
    closeRef.current = onClose;
    useDialogFocus(sheet, overlay === null);

    useEffect(() => {
        sheet.current?.querySelector<HTMLButtonElement>('[data-autofocus]')?.focus();
    }, []);

    // Escape closes the sheet only when nothing is open over it; those close themselves.
    useEffect(() => {
        if (overlay) return undefined;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') closeRef.current();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [overlay]);

    // Closes itself rather than waiting for the route to change: opened over the page it
    // leads to, the path stays the same and only the handed-over pet changes.
    const go = (path: string) => {
        navigate(path, { state: { petId } });
        onClose();
    };

    const body = !pet ? (
        <div className={styles.gone}>
            <p>This pet is no longer in your party.</p>
            <button type="button" className={styles.keySmall} onClick={onClose} data-autofocus>
                Close
            </button>
        </div>
    ) : (
        <SheetBody key={pet.id} pet={pet} cooldown={statusFor(pet)} equipped={byPet.get(petId)} go={go} onOverlay={setOverlay} />
    );

    return createPortal(
        <div className={styles.veil}>
            <div
                ref={sheet}
                className={styles.sheet}
                role="dialog"
                aria-modal="true"
                aria-label={pet ? `${pet.name}'s sheet` : 'Pet sheet'}
                style={pet ? ({ '--rc': getRarityColor(pet.rarity, pet.chain) } as React.CSSProperties) : undefined}
            >
                <div className={styles.topKeys}>
                    {onBack ? (
                        <RoundKey icon="back" className={styles.round} onClick={onBack} aria-label="Back to your party" />
                    ) : (
                        <span />
                    )}
                    <RoundKey icon="close" className={styles.round} onClick={onClose} aria-label="Close" data-autofocus />
                </div>
                {body}
            </div>

            {pet && overlay === 'send' && (
                <SendPetModal isOpen onClose={() => setOverlay(null)} pet={pet} petId={BigInt(pet.id)} />
            )}
            {pet && overlay === 'story' && <StoryPreview pet={pet} onClose={() => setOverlay(null)} />}
            {pet && overlay === 'talk' && <CompanionPreview pet={pet} onClose={() => setOverlay(null)} />}
        </div>,
        document.body,
    );
};

const SheetBody: React.FC<{
    pet: Pet;
    cooldown: PetCooldownStatus;
    equipped: readonly EquippedItem[] | undefined;
    go: (path: string) => void;
    onOverlay: (overlay: Overlay) => void;
}> = ({ pet, cooldown, equipped, go, onOverlay }) => {
    const skill = getPetSkill(pet.speciesId);
    const xp = getXpNumbers(pet);
    // A 3.0 pet's current tier, Bond and unspent gene points; null for a Solana pet.
    const { growth } = usePetGrowth(pet);
    const tier = growth?.tier ?? pet.rarity;
    const fought = pet.winCount + pet.lossCount;
    const winRate = fought === 0 ? null : Math.round((pet.winCount / fought) * 100);
    const gear = [0, 1, 2].map((slot) => ({ slot, name: SLOT_NAMES[slot] ?? 'gear', worn: equipped?.find((e) => e.slot === slot) }));
    // The portrait is a card: its art on the front, its stats and gear on the back.
    const [flipped, setFlipped] = useState(false);

    return (
        <div className={styles.body}>
            <div className={styles.hero}>
                <div className={styles.portrait}>
                    <div className={clsx(styles.card, flipped && styles.flipped)}>
                        {/* The face turned away is inert, so neither keys nor readers reach it. */}
                        <div
                            className={clsx(styles.face, styles.front, growth && styles.framed)}
                            data-rarity={pet.rarity}
                            inert={flipped}
                        >
                            {growth ? (
                                // Framed, the sky shows only through the frame's opening, as on the
                                // pet's NFT picture, rather than as a tile round the frame.
                                <span className={styles.window}>
                                    <PetArt pet={pet} fill emojiClassName={styles.emoji} pose="happy" />
                                </span>
                            ) : (
                                <PetArt pet={pet} fill emojiClassName={styles.emoji} pose="happy" />
                            )}
                            {/* The painted frame of its current tier, which rises as it trains; a pet
                                born Fable also carries the seal. */}
                            {growth && <TierFrame tier={tier} bornFable={growth.birthTier === 7} />}
                            <span className={styles.ribbon}>{getRarityName(tier, pet.chain)}</span>
                            <span className={styles.level}>Lv {pet.level}</span>
                        </div>
                        <div className={clsx(styles.face, styles.back)} data-rarity={pet.rarity} inert={!flipped}>
                            <ul className={styles.stats} aria-label="Stats">
                                {stats(pet, growth).map((s) => (
                                    <li key={s.label} className={styles.stat} title={s.title}>
                                        <Icon as={s.icon} glow="none" noGap />
                                        <b>{String(s.value)}</b>
                                        <small>{s.label}</small>
                                    </li>
                                ))}
                            </ul>
                            <div className={styles.gear} aria-label="Gear">
                                {gear.map(({ slot, name, worn }) => (
                                    <span
                                        key={slot}
                                        className={clsx(styles.slot, worn && styles.slotWorn)}
                                        title={worn ? worn.item.name : `No ${name}`}
                                    >
                                        {worn ? (
                                            <ItemArt item={worn.item} />
                                        ) : (
                                            SLOT_ICONS[name] && <Icon as={SLOT_ICONS[name]} glow="none" noGap />
                                        )}
                                        <small>{worn ? worn.item.name : name}</small>
                                    </span>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
                <button
                    type="button"
                    className={styles.flipKey}
                    aria-pressed={flipped}
                    onClick={() => setFlipped((f) => !f)}
                >
                    {flipped ? 'Show portrait' : 'Stats and gear'}
                </button>
                <h2 className={styles.name}>{pet.name}</h2>
                <p className={styles.kind}>
                    {petKindName(pet)} · Gen {pet.generation ?? getGeneration(pet.dna)}
                    {growth && growth.birthTier !== tier && ` · Born ${getRarityName(growth.birthTier, pet.chain)}`}
                </p>
                {skill && (
                    <span className={styles.skill} title={skill.description}>
                        {skill.name}
                    </span>
                )}
            </div>

            <div className={styles.details}>
                <div className={styles.bars}>
                    <Bar label="XP" value={`${xp.xpCurrent} / ${xp.xpMax}`} percent={getXpPercent(pet)} tone="xp" />
                </div>

                {growth && (
                    <div className={styles.bond} title="Bond grows by one with every battle (two for a Loyal pet), up to 1000.">
                        <span>
                            <b>Bond</b> {growth.bond} / 1000
                        </span>
                        <span>+{growth.bondPercent.toFixed(1)}% to every stat</span>
                        <small>Resets to zero if the pet is sold.</small>
                    </div>
                )}

                <div className={styles.record}>
                    <span className={styles.wins}>{pet.winCount}W</span>
                    <span className={styles.losses}>{pet.lossCount}L</span>
                    <span>{winRate === null ? 'No battles yet' : `${winRate}% win rate`}</span>
                </div>

                {cooldown.onCooldown && (
                    <div className={styles.cooldowns}>
                        {cooldown.battleOnCooldown && <span>
                                <Icon as={BattleIcon} glow="none" />
                                Battle in {cooldown.battleLabel}
                            </span>}
                        {cooldown.breedOnCooldown && <span>
                                <Icon as={EggIcon} glow="none" />
                                Breed in {cooldown.breedLabel}
                            </span>}
                        {cooldown.trainOnCooldown && <span>
                                <Icon as={MuscleIcon} glow="none" />
                                Train in {cooldown.trainLabel}
                            </span>}
                    </div>
                )}

                <div className={styles.actions}>
                    <button type="button" className={clsx(styles.key, styles.battle)} onClick={() => go(BATTLE_PATH)}>
                        <Icon as={BattleIcon} glow="none" />
                        Battle
                    </button>
                    <button
                        type="button"
                        className={clsx(styles.key, styles.train)}
                        onClick={() => go(TRAIN_PATH)}
                        aria-label={growth?.unspent ? `Train: ${growth.unspent} gene points to spend` : undefined}
                    >
                        <Icon as={MuscleIcon} glow="none" />
                        Train
                        {growth != null && growth.unspent > 0 && (
                            <span className={styles.badge} aria-hidden>
                                {growth.unspent}
                            </span>
                        )}
                    </button>
                    <button type="button" className={clsx(styles.key, styles.breed)} onClick={() => go(BREED_PATH)}>
                        <Icon as={EggIcon} glow="none" />
                        Breed
                    </button>
                    <button type="button" className={clsx(styles.key, styles.rename)} onClick={() => go(RENAME_PATH)}>
                        <Icon as={QuillIcon} glow="none" />
                        Rename
                    </button>
                    <button type="button" className={clsx(styles.key, styles.gearKey)} onClick={() => go(INVENTORY_PATH)}>
                        <Icon as={BackpackIcon} glow="none" />
                        Gear
                    </button>
                </div>

                <div className={styles.extras}>
                    <button type="button" className={styles.keySmall} onClick={() => onOverlay('story')} aria-label={`${pet.name}'s story, coming soon`}>
                        <Icon as={SpellbookIcon} glow="none" />
                        Story <small>soon</small>
                    </button>
                    <button type="button" className={styles.keySmall} onClick={() => onOverlay('talk')} aria-label={`Talk with ${pet.name}, coming soon`}>
                        <Icon as={TalkIcon} glow="none" />
                        Talk <small>soon</small>
                    </button>
                    <button type="button" className={styles.keySmall} onClick={() => onOverlay('send')} aria-label={`Send ${pet.name}`}>
                        <Icon as={SendIcon} glow="none" />
                        Send
                    </button>
                </div>
            </div>
        </div>
    );
};

const Bar: React.FC<{ label: string; value: string; percent: number; tone: 'xp' }> = ({ label, value, percent, tone }) => (
    <div className={styles.bar}>
        <span className={styles.barHead}>
            <b>{label}</b>
            <span>{value}</span>
        </span>
        <span className={styles.barTrack}>
            <span className={clsx(styles.barFill, styles[tone])} style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
        </span>
    </div>
);

export default PetSheet;
