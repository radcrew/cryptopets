import type { IncomingProposal } from '@shared/core';

/** Proposing at the altar, proposals received and sent, and the pets already married. */
export type MarriageTab = 'propose' | 'accept' | 'married';

export type PendingAccept = {
    proposal: IncomingProposal;
    myPetId: string;
};
