import React, { useState } from 'react';
import clsx from 'clsx';
import { getItemRarityColor, getItemRarityName, getRarityColor, getRarityName, useChainCapabilities } from '@shared/core';

import DashboardPanel from '@components/common/dashboard-panel';
import ComingSoon from '@components/game/coming-soon';
import { poseSheetNamed } from '@components/game/pose-sheets';
import ItemArt from '@components/item/item-art';
import NeonButton from '@components/ui/neon-button';
import TabSwitch from '@components/ui/tab-switch';
import GameStall from './game-stall';
import { HOME_PATH } from '@constants/routes';
import styles from './index.module.css';
import { useIsleNavigate } from '@hooks/useIsleNavigate';

type Listing = {
    name: string;
    rarity: number;
    /** What it is: a pet's level and skill, or an item's kind. */
    sub: string;
    price: number;
    seller: string;
} & ({ species: string } | { itemType: string });

/** Sample stalls. The pets are drawn from their species' pose sheets and the items are real
 *  catalog entries, so every picture is the game's own art. */
const LISTINGS: readonly Listing[] = [
    { species: 'peacock', name: 'Emberwing', rarity: 4, sub: 'Lv 9 · Fury', price: 0.04, seller: 'Juno' },
    { itemType: '3', name: 'Sunder Maul', rarity: 5, sub: 'Equipment · weapon', price: 0.06, seller: 'Kestrel' },
    { species: 'fox', name: 'Quickpaw', rarity: 2, sub: 'Lv 4 · Swift', price: 0.008, seller: 'Mira' },
    { itemType: '101', name: 'Greater Tonic', rarity: 3, sub: 'Consumable · ×3', price: 0.012, seller: 'Oren' },
    { species: 'gecko', name: 'Mossback', rarity: 3, sub: 'Lv 6 · Shell', price: 0.018, seller: 'Pip' },
    { itemType: '21', name: 'Focus Sigil', rarity: 4, sub: 'Equipment · trinket', price: 0.025, seller: 'Juno' },
    { species: 'owl', name: 'Hootwise', rarity: 3, sub: 'Lv 5 · Sage', price: 0.015, seller: 'Kestrel' },
    { species: 'husky', name: 'Frostpaw', rarity: 1, sub: 'Lv 3 · Tank', price: 0.005, seller: 'Oren' },
];

const STEPS = [
    ['List', 'Put a pet or an item up at your price.'],
    ['Buy', 'Another trainer takes it.'],
    ['Settle', 'The trade settles on chain, and it changes hands.'],
] as const;

type MarketTab = 'stall' | 'trainers';

/**
 * The Sky Market. Its game stall is open: the items ItemShop sells for ETH (game-stall.tsx).
 * Trading between trainers (roadmap §7: pets and items listed by trainers, bought by others,
 * every trade settled on chain) is still a preview on the other tab. As its mockup lays it
 * out, the stalls are cream cards on a parchment board, with wooden boards beside it.
 *
 * The trainers' tab is sample content inside a Coming soon frame; nothing there reads a
 * listing or moves an asset. Its prices show in the active chain's coin, so the sample does
 * not read as a different network's market.
 */
const Market: React.FC = () => {
    const navigate = useIsleNavigate();
    const { activeKind } = useChainCapabilities();
    const coin = activeKind === 'solana' ? 'SOL' : 'ETH';
    const [tab, setTab] = useState<MarketTab>('stall');

    return (
        <DashboardPanel
            title="Sky Market"
            description="Buy from the game's stall, and soon trade with other trainers."
            back={() => navigate(HOME_PATH)}
        >
            <TabSwitch
                className={styles.tabsTop}
                label="Market"
                tone="amber"
                value={tab}
                onChange={setTab}
                options={[
                    { id: 'stall', label: "Game's stall" },
                    { id: 'trainers', label: 'Trainers' },
                ]}
            />
            {tab === 'stall' ? (
                <GameStall />
            ) : (
            <ComingSoon
                className={styles.soon}
                note="You will list your pets and items at your own price and buy from other trainers. Every trade will settle on chain."
            >
                <div className={styles.layout}>
                    <div className={styles.main}>
                        <div className={styles.toolbar}>
                            <span className={styles.tabs}>
                                <button type="button" className={clsx(styles.tab, styles.tabOn)}>
                                    All
                                </button>
                                <button type="button" className={styles.tab}>
                                    Pets
                                </button>
                                <button type="button" className={styles.tab}>
                                    Items
                                </button>
                            </span>
                            <span className={styles.sort}>Newest first ▾</span>
                        </div>

                        <ul className={styles.grid}>
                            {LISTINGS.map((listing) => (
                                <li
                                    key={listing.name}
                                    className={styles.listing}
                                    style={
                                        {
                                            '--rc': ('species' in listing ? getRarityColor : getItemRarityColor)(listing.rarity),
                                        } as React.CSSProperties
                                    }
                                >
                                    <span className={clsx(styles.art, 'species' in listing && styles.petFrame)}>
                                        {'species' in listing ? (
                                            <img
                                                className={styles.petPicture}
                                                src={poseSheetNamed(listing.species)?.poses.happy}
                                                alt=""
                                            />
                                        ) : (
                                            <ItemArt item={{ itemType: listing.itemType, name: listing.name }} />
                                        )}
                                        <span className={styles.rarity}>
                                            {('species' in listing ? getRarityName : getItemRarityName)(listing.rarity)}
                                        </span>
                                    </span>
                                    <b className={styles.name}>{listing.name}</b>
                                    <small className={styles.sub}>{listing.sub}</small>
                                    <span className={styles.seller}>Sold by {listing.seller}</span>
                                    <span className={styles.buyRow}>
                                        <span className={styles.price}>
                                            {listing.price} {coin}
                                        </span>
                                        <NeonButton tone="amber" size="sm">
                                            Buy
                                        </NeonButton>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>

                    <aside className={styles.side}>
                        <div className={styles.card}>
                            <h3 className={styles.heading}>Your stall</h3>
                            <p className={styles.muted}>Nothing listed yet.</p>
                            <NeonButton tone="ghost" size="sm" fullWidth>
                                List a pet or item
                            </NeonButton>
                        </div>
                        <div className={styles.card}>
                            <h3 className={styles.heading}>How trading works</h3>
                            <ol className={styles.steps}>
                                {STEPS.map(([title, text], i) => (
                                    <li key={title}>
                                        <span className={styles.step}>{i + 1}</span>
                                        <span>
                                            <b>{title}</b> {text}
                                        </span>
                                    </li>
                                ))}
                            </ol>
                        </div>
                    </aside>
                </div>
            </ComingSoon>
            )}
        </DashboardPanel>
    );
};

export default Market;
