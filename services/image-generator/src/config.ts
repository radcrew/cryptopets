/**
 * Environment configuration. Read once at startup so a missing credential fails
 * loudly at boot rather than on the first image request.
 */

export interface WorkersAiConfig {
    accountId: string;
    apiToken: string;
    /** Workers AI model id, e.g. @cf/leonardo/phoenix-1.0. */
    model: string;
    /** Account-run endpoint base. Overridable so the built server can be driven
     *  against a fake endpoint without credentials, and so a Cloudflare-compatible
     *  gateway can be put in front. */
    apiBase: string;
    /** Square output edge in pixels. */
    size: number;
    /** Diffusion steps. */
    steps: number;
    /** How closely the model follows the prompt, sent only to models that take it
     *  (Phoenix: 2 to 10). Absent means the parameter is not sent at all. */
    guidance?: number;
    timeoutMs: number;
    /** Total attempts per image, including the first. 1 disables retrying. */
    attempts: number;
    /** Simultaneous generations allowed. Bursty crawls are the normal case. */
    maxConcurrent: number;
    /** Generations allowed to wait for a slot. Past this a request is answered at
     *  once with 503 rather than queued behind work it would outlive. */
    maxQueued?: number;
}

/**
 * What each model is sent unless the environment says otherwise. Per model because
 * the right numbers differ by an order of magnitude: Phoenix wants about 25 steps
 * and makes a fine 512 px pet, while the Lightning models are tuned for 4 to 8
 * steps at 1024. A model not listed here gets the generic row and no guidance,
 * since sending a parameter a model does not take risks a 400 on every request.
 *
 * Phoenix's guidance defaults to 2 upstream, loose enough that "facing left" was
 * often ignored; about 6 holds the pose without the over-baked look of 10.
 */
export const MODEL_DEFAULTS: Readonly<Record<string, Readonly<{ size: number; steps: number; guidance?: number }>>> = {
    '@cf/leonardo/phoenix-1.0': { size: 512, steps: 25, guidance: 6 },
    '@cf/black-forest-labs/flux-1-schnell': { size: 1024, steps: 4 },
};

const GENERIC_MODEL_DEFAULTS = { size: 1024, steps: 8 } as const;

const DEFAULTS = {
    // Phoenix rather than SDXL-Lightning, which Workers AI has retired (it answers
    // 410 Gone). Phoenix takes an explicit seed, which is what lets a pet's image
    // be re-derived from its DNA instead of only recovered from cache.
    model: '@cf/leonardo/phoenix-1.0',
    apiBase: 'https://api.cloudflare.com/client/v4/accounts',
    timeoutMs: 60_000,
    attempts: 3,
    // Low on purpose: the free allocation is small, and a queue behind two
    // in-flight generations drains fast enough that no caller notices.
    maxConcurrent: 2,
    maxQueued: 50,
} as const;

class ConfigError extends Error {}

/** A positive number, fractions allowed. */
const readNumber = (name: string, fallback: number): number => {
    const raw = process.env[name];
    if (raw == null || raw === '') return fallback;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new ConfigError(`${name} must be a positive number, got "${raw}"`);
    }
    return parsed;
};

/** A positive whole number. A fraction is refused rather than rounded: "2.5"
 *  concurrent generations or "0.5" attempts is a typo, and quietly truncating it
 *  would run the service on a value nobody wrote. */
const readInteger = (name: string, fallback: number): number => {
    const value = readNumber(name, fallback);
    if (!Number.isInteger(value)) {
        throw new ConfigError(`${name} must be a whole number, got "${process.env[name]}"`);
    }
    return value;
};

const readRequired = (name: string): string => {
    const raw = process.env[name];
    if (raw == null || raw === '') {
        throw new ConfigError(`${name} is required. See services/image-generator/env.example.`);
    }
    return raw;
};

export const loadWorkersAiConfig = (): WorkersAiConfig => {
    const model = process.env.CF_IMAGE_MODEL || DEFAULTS.model;
    const modelDefaults = MODEL_DEFAULTS[model] ?? GENERIC_MODEL_DEFAULTS;
    const guidance = process.env.CF_IMAGE_GUIDANCE
        ? readNumber('CF_IMAGE_GUIDANCE', 0)
        : 'guidance' in modelDefaults ? modelDefaults.guidance : undefined;
    if (guidance !== undefined && model === '@cf/leonardo/phoenix-1.0' && (guidance < 2 || guidance > 10)) {
        throw new ConfigError(`CF_IMAGE_GUIDANCE must be between 2 and 10 for ${model}, got "${guidance}"`);
    }

    return {
        accountId: readRequired('CF_ACCOUNT_ID'),
        apiToken: readRequired('CF_API_TOKEN'),
        model,
        apiBase: process.env.CF_API_BASE || DEFAULTS.apiBase,
        size: readInteger('CF_IMAGE_SIZE', modelDefaults.size),
        steps: readInteger('CF_IMAGE_STEPS', modelDefaults.steps),
        ...(guidance === undefined ? {} : { guidance }),
        timeoutMs: readInteger('CF_TIMEOUT_MS', DEFAULTS.timeoutMs),
        attempts: readInteger('CF_MAX_ATTEMPTS', DEFAULTS.attempts),
        maxConcurrent: readInteger('CF_MAX_CONCURRENT', DEFAULTS.maxConcurrent),
        maxQueued: readInteger('CF_MAX_QUEUED', DEFAULTS.maxQueued),
    };
};

/** Which ImageStore backs the service. `memory` never persists, so it is only
 *  correct for one-shot CLI runs and tests: a server on `memory` regenerates
 *  after every restart, which costs money and changes existing pets' art. */
export type StoreKind = 'r2' | 'filesystem' | 'memory';

export interface StoreSelection {
    kind: StoreKind;
    /** filesystem only. */
    root: string;
    /** r2 only. */
    r2?: {
        accountId: string;
        accessKeyId: string;
        secretAccessKey: string;
        bucket: string;
        publicBaseUrl?: string;
        endpoint?: string;
    };
}

const STORE_KINDS: readonly StoreKind[] = ['r2', 'filesystem', 'memory'];

const isStoreKind = (value: string): value is StoreKind => (STORE_KINDS as readonly string[]).includes(value);

export const loadStoreSelection = (fallback: StoreKind = 'r2'): StoreSelection => {
    const raw = process.env.IMAGE_STORE || fallback;
    if (!isStoreKind(raw)) {
        throw new ConfigError(`IMAGE_STORE must be one of ${STORE_KINDS.join(', ')}, got "${raw}"`);
    }

    const root = process.env.IMAGE_STORE_ROOT || './.art';
    if (raw !== 'r2') return { kind: raw, root };

    const publicBaseUrl = process.env.R2_PUBLIC_BASE_URL;
    const endpoint = process.env.R2_ENDPOINT;
    return {
        kind: raw,
        root,
        r2: {
            accountId: process.env.R2_ACCOUNT_ID || readRequired('CF_ACCOUNT_ID'),
            accessKeyId: readRequired('R2_ACCESS_KEY_ID'),
            secretAccessKey: readRequired('R2_SECRET_ACCESS_KEY'),
            bucket: readRequired('R2_BUCKET'),
            ...(publicBaseUrl ? { publicBaseUrl } : {}),
            ...(endpoint ? { endpoint } : {}),
        },
    };
};

export interface RateLimitConfig {
    /** Requests a client may make at once before it is slowed down. */
    burst: number;
    /** Requests a client may make each minute, sustained. */
    perMinute: number;
    /** Header carrying the caller's address when the service sits behind a proxy
     *  (`x-forwarded-for`, `cf-connecting-ip`). Unset means the socket's own
     *  address, which behind a proxy is the proxy's, shared by every caller. */
    clientHeader?: string;
}

export interface ServerConfig {
    port: number;
    /** Absolute URL this service is reachable at, used in metadata image links. */
    publicBaseUrl: string;
    /** Per-pet game URL template; `{chain}` and `{tokenId}` are substituted. */
    externalUrlTemplate?: string;
    /** How long an image request waits before answering 503 and letting the
     *  generation finish in the background. */
    responseTimeoutMs: number;
    rateLimit: RateLimitConfig;
    evm: {
        rpcUrl: string;
        petCoreAddress: string;
    };
    /** Absent when this deployment serves EVM only, which is supported. */
    solana?: {
        rpcUrl: string;
        programId: string;
    };
    /** The 3.0 pets' composed pictures (compose.ts, poses.ts, progress.ts). */
    composition: {
        /** A directory of pose sheets laid out `<species>/<pose>.webp`. */
        poseSheetsDir?: string;
        /** A public base URL serving the same layout; wins over the directory. */
        poseSheetsUrl?: string;
        /** The backend, whose progress read gives a pet's current tier. */
        backendUrl?: string;
    };
    /** Things worth shouting about at boot that are not fatal. */
    warnings: string[];
}

/** Development is a run that says so, or one on a store that only a developer's
 *  machine uses. A deployment runs on R2, the default. */
const isDevelopment = (): boolean =>
    process.env.NODE_ENV === 'development'
    || process.env.IMAGE_STORE === 'filesystem'
    || process.env.IMAGE_STORE === 'memory';

export const loadServerConfig = (): ServerConfig => {
    const port = readInteger('PORT', 8787);
    const externalUrlTemplate = process.env.EXTERNAL_URL_TEMPLATE;
    const clientHeader = process.env.CLIENT_ADDRESS_HEADER?.toLowerCase();

    // Solana is opt-in: both vars or neither. Half-configured is a typo rather
    // than an intention, so it fails at boot instead of 501-ing per request.
    const solanaRpcUrl = process.env.SOLANA_RPC_URL;
    const solanaProgramId = process.env.SOLANA_PROGRAM_ID;
    if (Boolean(solanaRpcUrl) !== Boolean(solanaProgramId)) {
        throw new ConfigError(
            'SOLANA_RPC_URL and SOLANA_PROGRAM_ID must be set together, or both left unset',
        );
    }

    // Defaults to localhost so `pnpm dev` works with no config. Anywhere else that
    // default hands marketplaces image links nobody can reach, and nothing fails:
    // the metadata looks fine from the machine it runs on. So it is said at boot.
    const warnings: string[] = [];
    if (!process.env.PUBLIC_BASE_URL && !isDevelopment()) {
        warnings.push(
            `PUBLIC_BASE_URL is not set, so metadata will link images under http://localhost:${port},`
            + ' which no marketplace or wallet can reach. Set it to this service\'s public URL.',
        );
    }

    return {
        port,
        publicBaseUrl: process.env.PUBLIC_BASE_URL || `http://localhost:${port}`,
        responseTimeoutMs: readInteger('IMAGE_RESPONSE_TIMEOUT_MS', 25_000),
        rateLimit: {
            burst: readInteger('RATE_LIMIT_BURST', 120),
            perMinute: readInteger('RATE_LIMIT_PER_MINUTE', 60),
            ...(clientHeader ? { clientHeader } : {}),
        },
        ...(externalUrlTemplate ? { externalUrlTemplate } : {}),
        evm: {
            rpcUrl: readRequired('EVM_RPC_URL'),
            petCoreAddress: readRequired('PETCORE_ADDRESS'),
        },
        ...(solanaRpcUrl && solanaProgramId
            ? { solana: { rpcUrl: solanaRpcUrl, programId: solanaProgramId } }
            : {}),
        composition: {
            ...(process.env.POSE_SHEETS_DIR ? { poseSheetsDir: process.env.POSE_SHEETS_DIR } : {}),
            ...(process.env.POSE_SHEETS_URL ? { poseSheetsUrl: process.env.POSE_SHEETS_URL } : {}),
            ...(process.env.BACKEND_URL ? { backendUrl: process.env.BACKEND_URL } : {}),
        },
        warnings,
    };
};

export { ConfigError };
