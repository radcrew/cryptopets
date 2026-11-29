import type { IconType } from 'react-icons';
import {
    BloodySwordIcon,
    BullseyeIcon,
    CrystalBallIcon,
    ElephantIcon,
    FlameIcon,
    TurtleShellIcon,
    WingfootIcon,
    WingsIcon,
} from '@components/ui/icon';

/** Each skill archetype's icon, by its name (`getPetSkill`): the battle overlay and the bestiary. */
export const SKILL_ICONS: Record<string, IconType> = {
    Tank: ElephantIcon,
    Shell: TurtleShellIcon,
    Swift: WingfootIcon,
    Cunning: BullseyeIcon,
    Fury: FlameIcon,
    Sage: CrystalBallIcon,
    Rebirth: WingsIcon,
    Bloodlust: BloodySwordIcon,
};
