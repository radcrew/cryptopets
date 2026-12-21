import type { IncomingProposal } from '@shared/core';

/** Proposing at the altar, proposals received and sent, and the pets already married. */
export type MarriageTab = 'propose' | 'accept' | 'married';

export type PendingAccept = {
    proposal: IncomingProposal;
    myPetId: string;
};

/** A divorce waiting on the player's confirmation: their pet and the spouse it would leave. */
export type PendingDivorce = {
    petId: string;
    spouseId: string;
};
