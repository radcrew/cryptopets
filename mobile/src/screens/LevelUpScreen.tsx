import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
    chainLevelOf,
    levelUpBlockReason,
    levelUpPrice,
    useChainCapabilities,
    useFees,
    useLevelUpPet,
} from '@shared/core';

import PetPicker from '../components/PetPicker';
import { SyncMetadataButton } from '../components/SolanaExtras';
import { usePetPicker } from '../hooks/usePetPicker';
import { useNotifyError } from '../hooks/useNotifyError';
import { useTxErrorToast } from '../hooks/useTxErrorToast';
import ActionScreenLayout from './parts/ActionScreenLayout';
import { neon } from '../theme/neon';

export default function LevelUpScreen() {
    const { isConnected } = useChainCapabilities();
    const picker = usePetPicker();
    const notifyError = useNotifyError();
    const fees = useFees();
    const [success, setSuccess] = useState<string | null>(null);

    // Settlement is lifecycle-driven (EVM: receipt confirmed; Solana: resolve).
    const { mutate, isPending, error, reset } = useLevelUpPet({
        onSuccess: () => {
            setSuccess('Pet leveled up successfully!');
            picker.clear();
            picker.refetch();
        },
    });

    useTxErrorToast(error);

    const selected = picker.selectedPet;
    // Why a level-up would not help this pet (at the cap, or above its chain level from battles).
    const blocked = selected ? levelUpBlockReason(selected) : null;

    // The fee, as the transaction will send it: priced from the level the chain holds, and flat
    // on Solana, whose program charges one fee at every level.
    const levelUpCost = useMemo(() => {
        if (!selected || fees.levelUpFee == null) return null;
        return fees.formatAmount(levelUpPrice(selected.chain, fees.levelUpFee, chainLevelOf(selected)));
    }, [fees, selected]);

    const handleLevelUp = async () => {
        if (!isConnected) {
            notifyError('Please connect your wallet first', undefined, 'level-up-validation');
            return;
        }
        if (!picker.selectedId) {
            notifyError('Please select a pet to level up', undefined, 'level-up-validation');
            return;
        }

        reset();
        setSuccess(null);

        try {
            await mutate({ petId: picker.selectedId });
        } catch (err) {
            console.error('[level-up]', err);
        }
    };

    return (
        <ActionScreenLayout
            title="Level Up"
            subtitle="Pay a fee to raise your pet one level."
            success={success}
            actionLabel={
                isPending ? 'Leveling Up…' : levelUpCost && !blocked ? `Level Up (${levelUpCost})` : 'Level Up'
            }
            onAction={handleLevelUp}
            actionDisabled={isPending || !picker.selectedId || Boolean(blocked) || !isConnected}
        >
            <PetPicker
                pets={picker.selectable}
                selectedId={picker.selectedId}
                onSelect={picker.select}
                disabled={isPending}
                hasAnyPets={picker.hasAnyPets}
                emptyHint="No pets are off cooldown right now."
            />
            {picker.selectedPet ? (
                <View style={styles.detail}>
                    <Text style={styles.detailText}>
                        {picker.selectedPet.name} · Level {picker.selectedPet.level}
                        {picker.selectedPet.xp != null ? ` · ${picker.selectedPet.xp} XP` : ''}
                    </Text>
                    {blocked ? <Text style={styles.blockedText}>{blocked}</Text> : null}
                </View>
            ) : null}
            <SyncMetadataButton petId={picker.selectedId || undefined} />
        </ActionScreenLayout>
    );
}

const styles = StyleSheet.create({
    detail: {
        borderWidth: 1,
        borderColor: neon.border,
        backgroundColor: neon.bgCard,
        borderRadius: 12,
        padding: 14,
    },
    detailText: {
        color: neon.text,
        fontSize: 15,
        fontWeight: '600',
    },
    blockedText: {
        marginTop: 8,
        color: neon.textMuted,
        fontSize: 13,
        lineHeight: 18,
    },
});
