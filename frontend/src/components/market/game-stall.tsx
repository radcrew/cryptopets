import React from 'react';
import clsx from 'clsx';
import {
    describeItemEffect,
    explainItem,
    getItemRarityColor,
    getItemRarityName,
    useAuth,
    useBuyItem,
    useChainCapabilities,
    useFees,
    useShopStock,
    type ShopItem,
} from '@shared/core';

import AuthActionButton from '@components/common/auth-action-button';
import GateScene from '@components/game/gate-scene';
import ItemArt from '@components/item/item-art';
import InfoTooltip from '@components/ui/info-tooltip';
import NeonButton from '@components/ui/neon-button';
import { useToastIfAny } from '@components/ui/toast';
import { useErrorAlert } from '@hooks/useErrorAlert';
import styles from './index.module.css';

const HOW = [
    ['Buy', 'Pay in ETH from your wallet. The item is minted to you in the same transaction.'],
    ['Bag', 'It arrives in your Bag a few moments later, ready to equip.'],
    ['Equip', 'Put it on a pet from the Bag. A pet cannot wear two items with the same effect.'],
] as const;

/**
 * The game's own stall in the Sky Market: the items ItemShop sells for ETH, each priced on
 * chain. What is for sale is whatever the shop's owner has priced above zero, so the stall
 * lists the catalog's priced items and nothing else. Trading between trainers stays a preview
 * on the market's other tab.
 */
const GameStall: React.FC = () => {
    const { activeKind, isConnected } = useChainCapabilities();
    const { isAuthenticated, isRestoring } = useAuth();
    const fees = useFees();
    const { stock, isOpen, isLoading, error } = useShopStock();
    const { buy, buying, error: buyError } = useBuyItem();
    const toast = useToastIfAny();
    useErrorAlert(buyError, 'shop', 'The purchase did not go through. Please try again.');

    const onBuy = async (entry: ShopItem) => {
        try {
            await buy(entry);
            toast?.success(`${entry.item.name} is yours. It will be in your Bag in a moment.`, 'Bought');
        } catch {
            // The alert above says what went wrong.
        }
    };

    let body: React.ReactNode;
    if (activeKind === 'solana') {
        body = <p className={styles.empty}>The stall sells on the Ethereum side of the islands. Switch chains to shop here.</p>;
    } else if (!isOpen) {
        body = <p className={styles.empty}>The stall is closed on this deployment.</p>;
    } else if (!isConnected) {
        body = <GateScene kind="wallet" title="Connect your wallet" text="Connect your wallet to see the stall's wares." />;
    } else if (!isAuthenticated && !isRestoring) {
        // The wares come from the catalog behind /graphql, which needs a session: without one the
        // read fails, and "could not be read" would blame the stall for a step the player can take.
        body = (
            <GateScene
                kind="lock"
                title="Sign in"
                text="Sign in to see the stall's wares."
                hint="Signing in proves this wallet is yours. It is a free signature, not a transaction."
            >
                <AuthActionButton tone="amber" signInLabel="Sign in" />
            </GateScene>
        );
    } else if (isLoading || isRestoring) {
        body = <p className={styles.empty}>Setting out the wares…</p>;
    } else if (error && stock.length === 0) {
        body = <p className={styles.empty}>The stall&rsquo;s wares could not be read. Please try again shortly.</p>;
    } else if (stock.length === 0) {
        body = <p className={styles.empty}>Nothing is on sale right now.</p>;
    } else {
        body = (
            <ul className={styles.grid}>
                {stock.map((entry) => {
                    const { item } = entry;
                    const effect = describeItemEffect(item.effect);
                    return (
                        <li key={item.itemType} className={styles.listing} style={{ '--rc': getItemRarityColor(item.rarity) } as React.CSSProperties}>
                            <span className={styles.art}>
                                <ItemArt item={item} />
                                <span className={styles.rarity}>{getItemRarityName(item.rarity)}</span>
                                {/* What it does in full, as in the Bag: the line below has room for
                                    a name, and a Pulse Armory item's effect is a sentence. */}
                                <span className={styles.help}>
                                    <InfoTooltip subject={item.name}>
                                        <p>{explainItem(item)}</p>
                                    </InfoTooltip>
                                </span>
                            </span>
                            <b className={styles.name}>{item.name}</b>
                            <small className={styles.sub}>{effect ?? item.description}</small>
                            {entry.shopTonic && <span className={styles.limit}>Three a day per pet</span>}
                            <span className={styles.buyRow}>
                                <span className={styles.price}>{fees.formatAmount(entry.price)}</span>
                                <NeonButton
                                    tone="amber"
                                    size="sm"
                                    disabled={!isConnected || buying !== null}
                                    onClick={() => void onBuy(entry)}
                                    aria-label={`Buy ${item.name} for ${fees.formatAmount(entry.price)}`}
                                >
                                    {buying === item.itemType ? 'Buying…' : 'Buy'}
                                </NeonButton>
                            </span>
                        </li>
                    );
                })}
            </ul>
        );
    }

    return (
        <div className={clsx(styles.layout, styles.stall)}>
            <div className={styles.main}>{body}</div>
            <aside className={styles.side}>
                <div className={styles.card}>
                    <h3 className={styles.heading}>The game&rsquo;s stall</h3>
                    <ol className={styles.steps}>
                        {HOW.map(([title, text], i) => (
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
    );
};

export default GameStall;
