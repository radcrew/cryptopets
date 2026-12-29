/**
 * A 3.0 pet's progress, which lives off chain: its level, record, Bond, the gene points it has
 * trained and the tier they give it. The backend serves it on a public route
 * (`GET /api/progression/:chain/:petId`), and a composed picture's frame follows the current tier.
 *
 * The chain stays the source of what a pet *is* (its DNA and species, read in chain.ts). Only
 * what a pet has *become* comes from here, and when the backend cannot say (no backend
 * configured, a pet that has never fought or trained, or a backend that is down), the picture
 * falls back to the tier its birth genes give, which is what an untrained pet's tier is.
 */

export interface TrainedGenes {
    hp: number;
    atk: number;
    def: number;
    int: number;
    mdef: number;
    spd: number;
}

export interface PetProgress {
    level: number;
    winCount: number;
    lossCount: number;
    /** Null when the backend has no growth for the pet (not indexed yet). */
    tier: number | null;
    bond: number | null;
    trainedGenes: TrainedGenes | null;
}

export interface ProgressReader {
    /** The pet's progress, or null when the backend holds none for it. Throws when the backend
     *  cannot be asked; `readProgress` turns that into a fallback. */
    read(chain: string, petId: string): Promise<PetProgress | null>;
}

interface ProgressRow extends PetProgress {
    id: string;
}

/**
 * Reads the backend's public progress route, `GET /api/progression/:chain/:petId`. Not GraphQL's
 * `battleProgress`, which serves the same fields: `/graphql` takes only signed-in requests, so
 * every read here was refused and every picture kept its birth tier.
 */
export class BackendProgressReader implements ProgressReader {
    private readonly base: string;

    constructor(
        backendUrl: string,
        private readonly fetchImpl: typeof fetch = fetch,
        private readonly timeoutMs = 3_000,
    ) {
        this.base = `${backendUrl.replace(/\/+$/, '')}/api/progression`;
    }

    async read(chain: string, petId: string): Promise<PetProgress | null> {
        const url = `${this.base}/${encodeURIComponent(chain)}/${encodeURIComponent(petId)}`;
        const response = await this.fetchImpl(url, { signal: AbortSignal.timeout(this.timeoutMs) });
        if (!response.ok) throw new Error(`Backend answered ${response.status} for the progress of ${chain} pet ${petId}`);
        const body = (await response.json()) as { progress?: ProgressRow | null };
        const row = body.progress;
        if (!row) return null;
        return {
            level: row.level,
            winCount: row.winCount,
            lossCount: row.lossCount,
            tier: row.tier ?? null,
            bond: row.bond ?? null,
            trainedGenes: row.trainedGenes ?? null,
        };
    }
}

/** The pet's progress, or null when there is none or the backend cannot be asked; a failure is
 *  logged and never fails the picture, which falls back to the birth tier. */
export const readProgress = async (reader: ProgressReader | undefined, chain: string, petId: string): Promise<PetProgress | null> => {
    if (!reader) return null;
    try {
        return await reader.read(chain, petId);
    } catch (error) {
        console.warn(`could not read the progress of ${chain} pet ${petId}; using its birth tier:`, error instanceof Error ? error.message : error);
        return null;
    }
};
