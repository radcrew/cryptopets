import type { Pet } from '../../types/pet';

/** The fields the image service needs to address a pet, and its DNA when the caller has it. */
export type PetArtIdentity = Pick<Pet, 'id' | 'chain' | 'assetKey'> & Partial<Pick<Pet, 'dna'>>;

/**
 * URL of a pet's generated art on the image service, or `null` when the pet
 * cannot be addressed there.
 *
 * `serviceUrl` is passed in rather than read from the environment, because the
 * two callers read it differently: the web app gets `VITE_IMAGE_SERVICE_URL`
 * from `import.meta.env`, the mobile app gets `IMAGE_SERVICE_URL` from `@env`.
 * Keeping the environment read at the edge leaves this a pure function that
 * both platforms share, so the route shape is written down once.
 *
 * Pets are addressed differently per chain, matching the service's routes: a
 * numeric id on EVM, the Metaplex Core asset pubkey on Solana. A Solana pet
 * without an `assetKey` has nothing to look up, so it gets no URL.
 */
/**
 * The image service's art version, sent as a query the service itself ignores. Art is served as
 * immutable for a year, so when the service starts painting pets differently (its ART_VERSION),
 * a browser that cached a pet's old picture would never ask again; a new query is a new address,
 * and so a fresh fetch. Bump it together with the service's ART_VERSION; a test reads that
 * constant and fails when the two disagree. Version 2 is each pet painted alone and cut out of
 * its ground, on a transparent picture (docs/plan-pet-rigs.md). Version 3 paints the same cut-out
 * pictures as young animals rather than babies. Version 4 is version 1's style again, kept cut
 * out, as one of 120 animals. Version 5 is the same look with every pet facing left, which the
 * service guarantees by mirroring a picture painted the other way. Version 6 takes away the floor
 * the model paints under a pet's feet and white ground left between its legs. Version 7 gives every
 * pet a persona and a signature feature, so pets are no longer one cute look in many costumes.
 * Version 8 replaces twenty-one look-alike animals with sea creatures and insects, each in the slot
 * of the one it replaced, so only the pets in those slots are painted anew. Version 9 composes every
 * EVM (3.0 contracts) pet's picture from its species' pose sheet and its current tier's frame
 * instead of painting it; Solana pets keep their version 8 paintings.
 */
export const PET_ART_VERSION = 9;

/**
 * A short digest of a pet's DNA, sent as a second query the service ignores. The service paints
 * by DNA but is addressed by token id, and a token id can name a different pet tomorrow: a local
 * chain restarted, a test deployment redeployed. The address is cached for a year, so without
 * the DNA in it a browser keeps showing whichever pet first had that id. FNV-1a over the decimal
 * DNA: a cache key, not a secret, so a fast hash both platforms share is enough.
 */
const petDnaDigest = (dna: bigint): string => {
    let hash = 0x811c9dc5;
    for (const char of String(dna)) {
        hash ^= char.charCodeAt(0);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(36);
};

export const petArtUrl = (pet: PetArtIdentity, serviceUrl: string | undefined): string | null => {
    if (!serviceUrl) return null;

    const identifier = pet.chain === 'solana' ? pet.assetKey : pet.id;
    if (!identifier) return null;

    // Absent when the caller only knows the id, as for a pet minted a moment ago.
    const dna = pet.dna === undefined ? '' : `&d=${petDnaDigest(pet.dna)}`;
    return `${serviceUrl.replace(/\/+$/, '')}/image/${pet.chain}/${identifier}.png?v=${PET_ART_VERSION}${dna}`;
};
