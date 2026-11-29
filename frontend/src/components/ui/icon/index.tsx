import React from 'react';
import {
    GiAngelWings,
    GiAnticlockwiseRotation,
    GiBackpack,
    GiBiceps,
    GiBloodySword,
    GiBrain,
    GiBullseye,
    GiChatBubble,
    GiChest,
    GiCrossedSwords,
    GiCrystalBall,
    GiCrystalShine,
    GiDiamondRing,
    GiDna1,
    GiDragonHead,
    GiEggPod,
    GiElephant,
    GiExplosionRays,
    GiFairyWand,
    GiFlame,
    GiHearts,
    GiHouse,
    GiKey,
    GiLinkedRings,
    GiLoveLetter,
    GiMuscleUp,
    GiPadlock,
    GiPalmTree,
    GiPaperPlane,
    GiPawPrint,
    GiPerson,
    GiPowerLightning,
    GiQuillInk,
    GiRollingDices,
    GiSandsOfTime,
    GiScrollUnfurled,
    GiShield,
    GiSparkles,
    GiSpellBook,
    GiStarMedal,
    GiTalk,
    GiTrophy,
    GiTurtleShell,
    GiTwoCoins,
    GiUncertainty,
    GiUpgrade,
    GiWallet,
    GiWingfoot,
} from 'react-icons/gi';
import {
    IoCheckmarkSharp,
    IoClose,
    IoCopy,
    IoPauseSharp,
    IoPin,
    IoPinOutline,
    IoRefresh,
    IoVolumeHigh,
    IoVolumeMute,
    IoWarning,
} from 'react-icons/io5';
import clsx from 'clsx';
import { type Tone } from '@constants/tones';
import styles from './index.module.css';

export type IconTone = Exclude<Tone, 'azure'>;
export type IconGlow = 'none' | 'soft' | 'strong';
export type IconSize = number | string;

export type IconProps = {
    as: React.ComponentType<{
        size?: number | string;
        className?: string;
        'aria-hidden'?: boolean;
    }>;
    size?: IconSize;
    tone?: IconTone;
    glow?: IconGlow;
    /** Drop the trailing inline gap (icon sits flush against following content). */
    noGap?: boolean;
    className?: string;
    title?: string;
};

const TONE_CLASS: Record<IconTone, string> = {
    cyan: styles.cyan,
    violet: styles.violet,
    magenta: styles.magenta,
    emerald: styles.emerald,
    amber: styles.amber,
    inherit: '',
};

const GLOW_CLASS: Record<IconGlow, string> = {
    none: '',
    soft: styles.soft,
    strong: styles.strong,
};

const Icon: React.FC<IconProps> = ({
    as: Component,
    size = '1em',
    tone = 'inherit',
    glow = 'soft',
    noGap = false,
    className,
    title,
}) => {
    const cls = clsx(styles.icon, TONE_CLASS[tone], GLOW_CLASS[glow], noGap && styles.noGap, className);
    return (
        <span
            className={cls}
            role={title ? 'img' : undefined}
            aria-label={title}
            aria-hidden={!title}
        >
            <Component size={size} aria-hidden />
        </span>
    );
};

export default Icon;

export {
    GiAngelWings as WingsIcon,
    GiAnticlockwiseRotation as ReplayIcon,
    GiBackpack as BackpackIcon,
    GiBiceps as TrainIcon,
    GiBloodySword as BloodySwordIcon,
    GiBrain as BrainIcon,
    GiBullseye as BullseyeIcon,
    GiChatBubble as ChatIcon,
    GiChest as ChestIcon,
    GiCrossedSwords as BattleIcon,
    GiCrystalBall as CrystalBallIcon,
    GiCrystalShine as CrystalIcon,
    GiDiamondRing as RingIcon,
    GiDna1 as DnaIcon,
    GiDragonHead as DragonIcon,
    GiEggPod as EggIcon,
    GiElephant as ElephantIcon,
    GiExplosionRays as BurstIcon,
    GiFairyWand as MagicIcon,
    GiFlame as FlameIcon,
    GiHearts as HeartIcon,
    GiHouse as HomeIcon,
    GiKey as KeyIcon,
    GiLinkedRings as MarriageIcon,
    GiLoveLetter as LetterIcon,
    GiMuscleUp as MuscleIcon,
    GiPadlock as LockIcon,
    GiPalmTree as IslandIcon,
    GiPaperPlane as SendIcon,
    GiPawPrint as PawIcon,
    GiPerson as PersonIcon,
    GiPowerLightning as LightningIcon,
    GiQuillInk as QuillIcon,
    GiRollingDices as DiceIcon,
    GiSandsOfTime as HourglassIcon,
    GiScrollUnfurled as ScrollIcon,
    GiShield as ShieldIcon,
    GiSparkles as SparklesIcon,
    GiSpellBook as SpellbookIcon,
    GiStarMedal as MedalIcon,
    GiTalk as TalkIcon,
    GiTrophy as TrophyIcon,
    GiTurtleShell as TurtleShellIcon,
    GiTwoCoins as CoinsIcon,
    GiUncertainty as UnknownIcon,
    GiUpgrade as LevelUpIcon,
    GiWallet as WalletIcon,
    GiWingfoot as WingfootIcon,
    IoCheckmarkSharp as CheckIcon,
    IoClose as CloseIcon,
    IoCopy as CopyIcon,
    IoPauseSharp as PauseIcon,
    IoPin as PinFilledIcon,
    IoPinOutline as PinIcon,
    IoRefresh as RefreshIcon,
    IoVolumeHigh as SoundOnIcon,
    IoVolumeMute as SoundOffIcon,
    IoWarning as WarningIcon,
};
