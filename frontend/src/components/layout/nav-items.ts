import { type IconTone } from '@components/ui/icon';
import {
    BATTLE_PATH,
    BREED_PATH,
    INVENTORY_PATH,
    LEADERBOARD_PATH,
    LEDGER_PATH,
    LEVELUP_PATH,
    MARKET_PATH,
    MESSAGES_PATH,
    MARRIAGE_PATH,
    TOWER_PATH,
    RENAME_PATH,
    TEAM_BATTLE_PATH,
    TRAIN_PATH,
    TRAINER_PATH,
} from '@constants/routes';
// Painted icons (scripts/sky-art/, `place-*` in assets.json): each place as it stands on the
// islands, and the dock's own icons for the places the dock also has a key for.
import battleIcon from '@assets/sky/places/arena.webp';
import teamBattleIcon from '@assets/sky/places/team.webp';
import breedIcon from '@assets/sky/dock/nest.webp';
import levelupIcon from '@assets/sky/places/levelup.webp';
import trainIcon from '@assets/sky/places/train.webp';
import itemsIcon from '@assets/sky/dock/bag.webp';
import marriageIcon from '@assets/sky/places/marriage.webp';
import renameIcon from '@assets/sky/places/rename.webp';
import messagesIcon from '@assets/sky/places/messages.webp';
import leaderboardIcon from '@assets/sky/dock/ranks.webp';
import towerIcon from '@assets/sky/places/tower.webp';
import ledgerIcon from '@assets/sky/places/ledger.webp';
import marketIcon from '@assets/sky/places/market.webp';
import lodgeIcon from '@assets/sky/places/lodge.webp';

export type NavItem = {
    id: string;
    label: string;
    /** URL of the place's painted icon, shown on its tile in the dock's More sheet. */
    iconSrc: string;
    /** The tile's accent colour in the dock's More sheet. */
    tone: IconTone;
    /** Route this item navigates to. Omitted for deferred (not-yet-built) items. */
    path?: string;
    /**
     * Renders the item disabled with a "Soon" tag.
     *
     * Nothing sets it today — Shard Forge was the last one and has been removed, and
     * Inventory now has a real route. Kept because the roadmap has more features queued
     * behind it (crates, marketplace, quests) and the More sheet already knows how to draw one.
     */
    deferred?: boolean;
    /**
     * A planned feature with a preview page: tagged "Soon" but still opens, so a player can
     * see what is coming. Unlike `deferred`, which has nothing to open.
     */
    soon?: boolean;
    /** Shown only while the backend accepts team battles, so a switched-off feature has no door. */
    requiresTeamBattles?: boolean;
};

/**
 * Every page in the game, as tiles in the dock's More sheet, so a page the dock has no key
 * for is still one tap away. Icons are painted pictures (`assets/sky/places/`, the `place-*`
 * entries in `scripts/sky-art/assets.json`) and the dock's own nest, bag and trophy. Every item is wired to a real route; see `deferred` above for
 * the disabled state, which nothing currently uses.
 */
export const NAV_ITEMS: readonly NavItem[] = [
    { id: 'battle', label: 'Battle Arena', iconSrc: battleIcon, tone: 'magenta', path: BATTLE_PATH },
    {
        id: 'team-battle',
        label: 'Team Battle',
        iconSrc: teamBattleIcon,
        tone: 'violet',
        path: TEAM_BATTLE_PATH,
        requiresTeamBattles: true,
    },
    { id: 'breed', label: 'Breeding Lab', iconSrc: breedIcon, tone: 'amber', path: BREED_PATH },
    { id: 'levelup', label: 'Level Up', iconSrc: levelupIcon, tone: 'violet', path: LEVELUP_PATH },
    { id: 'train', label: 'Training Ground', iconSrc: trainIcon, tone: 'cyan', path: TRAIN_PATH },
    { id: 'items', label: 'Inventory', iconSrc: itemsIcon, tone: 'amber', path: INVENTORY_PATH },
    { id: 'marriage', label: 'Marriage', iconSrc: marriageIcon, tone: 'magenta', path: MARRIAGE_PATH },
    { id: 'rename', label: 'Rename Pet', iconSrc: renameIcon, tone: 'cyan', path: RENAME_PATH },
    {
        id: 'messages',
        label: 'Messages',
        iconSrc: messagesIcon,
        tone: 'magenta',
        path: MESSAGES_PATH,
    },
    {
        id: 'leaderboard',
        label: 'Hall of Champions',
        iconSrc: leaderboardIcon,
        tone: 'amber',
        path: LEADERBOARD_PATH,
    },
    { id: 'ledger', label: 'Ledger Stones', iconSrc: ledgerIcon, tone: 'violet', path: LEDGER_PATH },
    { id: 'lodge', label: "Trainer's Lodge", iconSrc: lodgeIcon, tone: 'amber', path: TRAINER_PATH },
    { id: 'tower', label: 'The Tower', iconSrc: towerIcon, tone: 'cyan', path: TOWER_PATH, soon: true },
    { id: 'market', label: 'Sky Market', iconSrc: marketIcon, tone: 'amber', path: MARKET_PATH, soon: true },
];
