/**
 * Request routing, as a pure function from (method, path) to a response
 * descriptor. Kept free of node:http so every route is testable without opening
 * a socket; server.ts does the socket wiring and nothing else.
 *
 * Routes:
 *   GET /health                        liveness: process is up, touches nothing
 *   GET /ready                         readiness: store and RPC actually work
 *   GET /image/:chain/:tokenId.png     the pet's art (generated once, then cached)
 *   GET /metadata/:chain/:tokenId      ERC-721 metadata, what tokenURI points at
 *   GET /items/:id.png                 catalog item art (generated once, then cached)
 *   GET /items/:id.svg                 deterministic fallback art, never generates
 *   GET /items/:id.json                ERC-1155 metadata, what ItemCore.uri() points at
 *
 * The item routes take no chain. An item's token id is its *type*, and the catalog is one
 * document shared by every deployment, so unlike a pet there is nothing chain-specific to
 * read and none of them touches the RPC.
 *
 * Two art routes, on purpose. The PNG is the painted art and is what metadata points at, so
 * it is what a marketplace caches; the SVG is drawn from the catalog entry alone and is what
 * answers before an item has been warmed, or on a deployment with no Workers AI credentials
 * at all. Only the PNG costs an inference, and only on a miss.
 *
 * Error bodies are fixed sentences. An error's own message is written for the
 * operator and can carry what a caller must not see: viem's names the full RPC URL,
 * which for a hosted provider holds its API key, and a Workers AI failure quotes up
 * to 400 characters of upstream text. Those go to the server's log, never the body.
 */

import type { PetReader } from './chain.js';
import { UnknownPetError, UnsupportedChainError } from './chain.js';
import { GenerationPausedError, GenerationUnavailableError } from './generationGate.js';
import { renderItemSvg } from './itemArt.js';
import { bundledItemArt, getOrCreateItemImage } from './itemPipeline.js';
import { findItem, type ItemDefinition } from './items.js';
import { buildItemMetadata } from './itemMetadata.js';
import { buildComposedPetMetadata, buildPetMetadata } from './metadata.js';
import { ArtRefusedError, getOrCreatePetImage, type PetImageResult, type PipelineDeps } from './pipeline.js';
import { ArtUnavailableError, composedPetFor, getOrCreateComposedImage, type CompositionDeps } from './composedPipeline.js';
import { readProgress } from './progress.js';
import { ART_VERSION, composedImageKey, itemImageKey, petImageKey } from './store.js';
import { checkReadiness } from './readiness.js';
import type { RateLimiter } from './rateLimit.js';
import { DeadlineExceeded, QueueFullError, withDeadline } from './retry.js';
import { ChainNotConfiguredError } from './readerRouter.js';
import { ConfigError } from './config.js';
import { WorkersAiError } from './workersAi.js';

export interface RouteDeps extends PipelineDeps {
    reader: PetReader;
    /** The reader /ready probes through. `reader` remembers successful reads for a minute
     *  (cachingReader.ts), which would let a dead RPC pass readiness for that long. */
    probeReader?: PetReader;
    /** Per-client bound on the routes that can start a generation. */
    rateLimiter?: RateLimiter;
    /** Absolute base URL this service is reachable at, for metadata image links. */
    publicBaseUrl: string;
    /** Optional per-pet game URL template, `{chain}` and `{tokenId}` substituted. */
    externalUrlTemplate?: string;
    /** Optional per-item game URL template, `{id}` substituted. */
    itemExternalUrlTemplate?: string;
    /** How long an image request waits for generation before giving up on the
     *  response. Generation itself is never cancelled. */
    responseTimeoutMs?: number;
    /** Chains this deployment serves, all probed by /ready. */
    probeChains?: string[];
    /**
     * The 3.0 contracts' composed pictures (compose.ts). When set, which buildDeps always does,
     * EVM pets are composed rather than painted and never cost an inference; Solana pets are
     * painted as before.
     */
    composition?: CompositionDeps;
}

export interface RouteResponse {
    status: number;
    headers: Record<string, string>;
    body: Buffer;
}

/** Art is immutable once written, so it can be cached forever by every layer.
 *  Metadata carries level and win/loss, which change, so it gets a short TTL. */
const IMMUTABLE = 'public, max-age=31536000, immutable';

/** The item catalog changes with a deploy, and the fallback art and item metadata are drawn
 *  from it, so they are cached for minutes rather than a year: an immutable year would keep a
 *  renamed or rebalanced item's old card in every cache that had seen it. */
const CATALOG_LIFETIME = 'public, max-age=300';

/** An uncut painting is served only until the pet is painted again (pipeline.ts). */
const UNCUT_LIFETIME = 'public, max-age=300';

/** A composed pet's address answers with its current tier's picture, which changes when the pet
 *  trains up a tier, so the answer is cached for minutes. The stored picture behind it never
 *  changes (composedImageKey). */
const COMPOSED_LIFETIME = 'public, max-age=300';

/**
 * A cold gallery asks for every pet at once, and each miss is a generation
 * queued behind the concurrency limit, so the last caller can wait minutes with a
 * connection open. Browsers and proxies give up long before that. Bounding the
 * response is free because the generation continues regardless and lands in the
 * store, making the next request a hit.
 */
const DEFAULT_RESPONSE_TIMEOUT_MS = 25_000;
const SHORT_LIVED = 'public, max-age=60';

/** Art is public, so any page may draw it into a canvas, which a browser allows only when the
 *  response says so. The web app's battle stage draws pets this way. A redirect to a public
 *  bucket carries it too, and the bucket needs a CORS rule of its own for the final response. */
const OPEN_TO_CANVAS = { 'access-control-allow-origin': '*' } as const;
const NO_STORE = 'no-store';

/** Open to every origin, like the art: metadata is public, and a page on another origin (a
 *  marketplace, the web app in development) reads it with fetch, which needs the header. */
const json = (
    status: number,
    value: unknown,
    cacheControl = NO_STORE,
    extra: Record<string, string> = {},
): RouteResponse => ({
    status,
    headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': cacheControl,
        ...OPEN_TO_CANVAS,
        ...extra,
    },
    body: Buffer.from(JSON.stringify(value, null, 2)),
});

const picture = (bytes: Buffer, contentType: string, cached: boolean, cacheControl = IMMUTABLE): RouteResponse => ({
    status: 200,
    headers: {
        'content-type': contentType,
        'cache-control': cacheControl,
        ...OPEN_TO_CANVAS,
        'content-length': String(bytes.length),
        // Lets a deploy be checked for cache effectiveness without extra tooling.
        'x-art-cache': cached ? 'hit' : 'miss',
    },
    body: bytes,
});

const png = (bytes: Buffer, cached: boolean, contentType = 'image/png'): RouteResponse =>
    picture(bytes, contentType, cached);

/** A pet's art, or the uncut painting that stands in for it for a while. The uncut one is
 *  served short-lived, through the service rather than the bucket, and says what it is, so a
 *  client (or someone checking a deploy) can tell it apart from the cut-out. */
const petPicture = (result: PetImageResult): RouteResponse => {
    // An earlier version's picture standing in while this version's cannot be painted: short-lived
    // like the uncut one, so the new picture replaces it once painting resumes.
    if (result.staleFrom !== undefined) {
        const response = picture(result.bytes, result.contentType, result.cached, UNCUT_LIFETIME);
        return { ...response, headers: { ...response.headers, 'x-art-stale-from': String(result.staleFrom) } };
    }
    if (!result.cutOut) {
        const response = picture(result.bytes, result.contentType, result.cached, UNCUT_LIFETIME);
        return { ...response, headers: { ...response.headers, 'x-art-cutout': 'false' } };
    }
    // With a public bucket the bytes never need to pass through this service.
    if (result.url) {
        return {
            status: 302,
            headers: { location: result.url, 'cache-control': IMMUTABLE, ...OPEN_TO_CANVAS },
            body: Buffer.alloc(0),
        };
    }
    return picture(result.bytes, result.contentType, result.cached);
};

// The identifier is chain-specific (decimal on EVM, a base58 Core asset pubkey on
// Solana), so the route accepts alphanumerics and the reader rejects what it cannot
// parse. Deliberately NOT the base58 alphabet, which excludes "0" and would 404
// every EVM pet whose id contains one. Bounded at 88 characters, the longest a
// base58 pubkey gets, so nothing absurd reaches a reader.
const IMAGE_ROUTE = /^\/image\/([a-z0-9-]+)\/([0-9A-Za-z]{1,88})\.png$/;
const METADATA_ROUTE = /^\/metadata\/([a-z0-9-]+)\/([0-9A-Za-z]{1,88})$/;

// Items are addressed by token id alone: the id *is* the item type, and the catalog is the
// same on every chain, so there is no chain segment to carry.
const ITEM_ROUTE = /^\/items\/([0-9a-fA-F]{1,64})\.(svg|png|json)$/;

/**
 * Resolves the `{id}` an ERC-1155 client substitutes into `uri()`.
 *
 * The standard says `{id}` becomes the token id as **lowercase hex, zero-padded to 64
 * characters** — so ItemCore's `.../items/{id}.json` asks this service for
 * `/items/0000...0001.json`, not `/items/1.json`. Getting this wrong is a 404 for every
 * item in every wallet, and it is not visible from our own frontend, which naturally uses
 * decimal.
 *
 * Both spellings are accepted, because both callers are real. The 64-character form is
 * unambiguously the padded hex a wallet sends; anything shorter is read as decimal, which
 * is what the catalog, the database and our own UI use. That split is exact rather than a
 * guess: no decimal id the catalog contains is 64 characters long.
 */
const resolveItemType = (raw: string): string | null => {
    if (raw.length === 64) {
        try {
            return BigInt(`0x${raw}`).toString(10);
        } catch {
            return null;
        }
    }
    return /^[0-9]+$/.test(raw) ? String(BigInt(raw)) : null;
};

const svg = (body: string): RouteResponse => {
    const bytes = Buffer.from(body, 'utf8');
    return {
        status: 200,
        headers: {
            'content-type': 'image/svg+xml; charset=utf-8',
            ...OPEN_TO_CANVAS,
            // A pure function of the catalog entry, which a deploy can change.
            'cache-control': CATALOG_LIFETIME,
            'content-length': String(bytes.length),
        },
        body: bytes,
    };
};

/** Resolves an item route's id, or null for one nothing defines. Shared so the padded-hex
 *  rule above is applied once rather than re-checked in three handlers. */
const resolveItem = (rawId: string): ItemDefinition | null => {
    const itemType = resolveItemType(rawId);
    return (itemType === null ? undefined : findItem(itemType)) ?? null;
};

const serveItemArt = (item: ItemDefinition): RouteResponse => svg(renderItemSvg(item));

/**
 * Generated item art: painted once, then served from the store forever.
 *
 * The `.svg` route above is the deterministic fallback and is what answers before an item has
 * been warmed, or on a deployment with no Workers AI credentials at all. Both exist on
 * purpose — the SVG can never fail and never costs anything, and the PNG is the art worth
 * looking at — but only the PNG is what `uri()` metadata points at, so a marketplace caches
 * the painted one.
 */
const serveItemImage = async (
    deps: RouteDeps,
    item: ItemDefinition,
    probeOnly: boolean,
): Promise<RouteResponse> => {
    // Same rule as pet art: HEAD reports readiness and never generates, so a link previewer
    // or a marketplace crawling the collection cannot bill 15 inferences for images nobody
    // has looked at yet.
    try {
        if (probeOnly) {
            // A bundled picture is always ready; anything else is ready once it is stored.
            const cached = (await bundledItemArt(item)) ?? (await deps.store.get(itemImageKey(item.itemType)));
            return cached ? png(cached.bytes, true, cached.contentType) : notReady();
        }

        const result = await withDeadline(
            getOrCreateItemImage(deps, item.itemType),
            deps.responseTimeoutMs ?? DEFAULT_RESPONSE_TIMEOUT_MS,
        );
        if (result.url) {
            return {
                status: 302,
                headers: { location: result.url, 'cache-control': IMMUTABLE, ...OPEN_TO_CANVAS },
                body: Buffer.alloc(0),
            };
        }
        return png(result.bytes, result.cached, result.contentType);
    } catch (error) {
        return errorResponse(deps, error);
    }
};

const serveItemMetadata = (deps: RouteDeps, item: ItemDefinition): RouteResponse => {
    const base = deps.publicBaseUrl.replace(/\/+$/, '');
    const metadata = buildItemMetadata(item, {
        // Decimal in the link we generate ourselves: shorter, and it is the id every other
        // surface in this project uses. The padded form only has to be *accepted*.
        imageUrl: `${base}/items/${item.itemType}.png`,
        ...(deps.itemExternalUrlTemplate
            ? { externalUrl: deps.itemExternalUrlTemplate.replace('{id}', item.itemType) }
            : {}),
    });
    // The catalog entry, which only moves on a deploy, but does move then.
    return json(200, metadata, CATALOG_LIFETIME);
};

/** Too many requests from one client. Retry-After says when the next one would be let through. */
const tooMany = (waitMs: number): RouteResponse =>
    json(429, { error: 'Too many requests; slow down' }, NO_STORE, {
        'retry-after': String(Math.max(1, Math.ceil(waitMs / 1000))),
    });

/** Takes a token for routes that can start a generation; null when the request may go on. */
const limited = (deps: RouteDeps, client: string): RouteResponse | null => {
    const wait = deps.rateLimiter?.take(client) ?? 0;
    return wait > 0 ? tooMany(wait) : null;
};

/**
 * `client` is the caller's address (server.ts), used only to rate-limit the routes that can
 * start a generation.
 */
export const handleRequest = async (
    deps: RouteDeps,
    method: string,
    path: string,
    client = 'unknown',
): Promise<RouteResponse> => {
    if (method !== 'GET' && method !== 'HEAD') {
        return json(405, { error: 'Method not allowed' });
    }

    // Liveness: deliberately touches nothing external, so a platform that
    // restarts unhealthy instances never restarts one over an upstream blip.
    if (path === '/health' || path === '/') {
        return json(200, {
            status: 'ok',
            store: deps.store.constructor?.name ?? 'unknown',
            model: deps.config.model,
        });
    }

    // Readiness: proves this instance can actually serve an image. 503 on failure
    // so a deploy with bad credentials is caught at deploy time rather than by the
    // first user.
    if (path === '/ready') {
        const report = await checkReadiness({ ...deps, reader: deps.probeReader ?? deps.reader });
        return json(report.ready ? 200 : 503, report);
    }

    const image = IMAGE_ROUTE.exec(path);
    if (image) return limited(deps, client) ?? await serveImage(deps, image[1]!, image[2]!, method === 'HEAD');

    const metadata = METADATA_ROUTE.exec(path);
    if (metadata) return await serveMetadata(deps, metadata[1]!, metadata[2]!);

    // One route, three representations. Resolved once so the id rule cannot be applied
    // three slightly different ways.
    const itemRoute = ITEM_ROUTE.exec(path);
    if (itemRoute) {
        const item = resolveItem(itemRoute[1]!);
        if (!item) return json(404, { error: 'Unknown item type' });
        if (itemRoute[2] === 'svg') return serveItemArt(item);
        if (itemRoute[2] === 'png') return limited(deps, client) ?? await serveItemImage(deps, item, method === 'HEAD');
        return serveItemMetadata(deps, item);
    }

    return json(404, { error: 'Not found' });
};

const serveImage = async (
    deps: RouteDeps,
    chain: string,
    tokenId: string,
    probeOnly: boolean,
): Promise<RouteResponse> => {
    // The chain read is inside the deadline too: an RPC that accepts the connection and then
    // says nothing used to hold the request open however long it took.
    const work = async (): Promise<RouteResponse> => {
        const pet = await deps.reader.read(chain, tokenId);
        if (chain === 'evm' && deps.composition) return serveComposedImage(deps, deps.composition, pet, probeOnly);
        const input = {
            dna: pet.dna,
            rarity: pet.rarity,
            ...(pet.speciesId === undefined ? {} : { speciesId: pet.speciesId }),
        };

        // HEAD reports whether art is ready; it never generates. Marketplaces and
        // link previewers probe image URLs, and generating for a probe would bill
        // an inference for something nobody is looking at yet, in a burst that
        // bypasses both the client's lazy loading and the rule that metadata
        // never generates. The pet-existence read above still runs, so an
        // unminted token still answers 404.
        if (probeOnly) {
            const cached = await deps.store.get(petImageKey(input));
            return cached ? png(cached.bytes, true) : notReady();
        }

        return petPicture(await getOrCreatePetImage(deps, input));
    };

    try {
        return await withDeadline(work(), deps.responseTimeoutMs ?? DEFAULT_RESPONSE_TIMEOUT_MS);
    } catch (error) {
        return errorResponse(deps, error);
    }
};

/**
 * A 3.0 pet's composed picture. HEAD reports whether it is composed yet, as for painted art; a GET
 * composes it on a miss, which costs a second or two of image work and no inference. With a public
 * bucket the answer is a redirect to the stored picture, short-lived like the bytes would be,
 * because the next tier's picture lives at another key.
 */
const serveComposedImage = async (
    deps: RouteDeps,
    composition: CompositionDeps,
    pet: Awaited<ReturnType<RouteDeps['reader']['read']>>,
    probeOnly: boolean,
): Promise<RouteResponse> => {
    const progress = await readProgress(composition.progress, 'evm', pet.tokenId);
    const composed = composedPetFor(pet, progress);
    if (!composed) throw new ArtUnavailableError(`Species ${pet.speciesId ?? 'unset'} has no pose sheet`);

    if (probeOnly) {
        const cached = await deps.store.get(composedImageKey(composed.spec));
        return cached ? picture(cached.bytes, 'image/png', true, COMPOSED_LIFETIME) : notReady();
    }
    const result = await getOrCreateComposedImage({ store: deps.store, composition }, composed.spec);
    if (result.url) {
        return {
            status: 302,
            headers: { location: result.url, 'cache-control': COMPOSED_LIFETIME, ...OPEN_TO_CANVAS },
            body: Buffer.alloc(0),
        };
    }
    return picture(result.bytes, result.contentType, result.cached, COMPOSED_LIFETIME);
};

const serveMetadata = async (deps: RouteDeps, chain: string, tokenId: string): Promise<RouteResponse> => {
    try {
        const pet = await withDeadline(
            deps.reader.read(chain, tokenId),
            deps.responseTimeoutMs ?? DEFAULT_RESPONSE_TIMEOUT_MS,
        );
        const base = deps.publicBaseUrl.replace(/\/+$/, '');
        const externalUrl = deps.externalUrlTemplate
            ?.replace('{chain}', chain)
            .replace('{tokenId}', tokenId);

        if (chain === 'evm' && deps.composition) {
            const progress = await readProgress(deps.composition.progress, chain, pet.tokenId);
            const composed = composedPetFor(pet, progress);
            if (composed) {
                const metadata = buildComposedPetMetadata(pet, composed, progress, {
                    // The current tier rides in the link, so a refreshed marketplace fetches the
                    // new picture rather than serving the one it cached under the old link.
                    imageUrl: `${base}/image/${chain}/${tokenId}.png?v=${ART_VERSION}&t=${composed.currentTier}`,
                    ...(externalUrl ? { externalUrl } : {}),
                });
                return json(200, metadata, SHORT_LIVED);
            }
        }

        const metadata = buildPetMetadata(pet, {
            // The art version as a query this service ignores: a marketplace that cached version
            // 1's picture under the bare address fetches the new one under a new address.
            imageUrl: `${base}/image/${chain}/${tokenId}.png?v=${ART_VERSION}`,
            ...(externalUrl ? { externalUrl } : {}),
        });

        // Metadata is served without generating the image, so a marketplace
        // indexing a whole collection does not trigger thousands of inferences at
        // once; the image is generated when it is first actually fetched.
        return json(200, metadata, SHORT_LIVED);
    } catch (error) {
        return errorResponse(deps, error);
    }
};

/** 503 with a fixed sentence and a Retry-After in whole seconds. */
const unavailable = (message: string, retryAfterMs: number): RouteResponse =>
    json(503, { error: message }, NO_STORE, { 'retry-after': String(Math.max(1, Math.ceil(retryAfterMs / 1000))) });

/** Art exists in principle but has not been generated yet. Not an error: the
 *  caller should come back, which Retry-After tells it to do. */
const notReady = (): RouteResponse => unavailable('Image is not generated yet; retry shortly', 30_000);

/** The operator's detail, for the log. The API token is never part of an error's message
 *  (it travels only in a header), but it is stripped anyway in case a future one quotes it. */
const logFailure = (deps: RouteDeps, label: string, error: unknown): void => {
    const detail = error instanceof Error ? error.message : String(error);
    const token = deps.config.apiToken;
    console.error(`${label}:`, token ? detail.split(token).join('[token]') : detail);
};

const errorResponse = (deps: RouteDeps, error: unknown): RouteResponse => {
    if (error instanceof UnknownPetError) return json(404, { error: 'No such pet' });
    if (error instanceof UnsupportedChainError) return json(400, { error: error.message });
    // A real chain this deployment just has no credentials for: an operator
    // problem, not a caller one, so 501 rather than 400.
    if (error instanceof ChainNotConfiguredError) return json(501, { error: error.message });
    // Still being generated. 503 + Retry-After rather than an error: nothing is
    // wrong, the image simply is not ready yet, and it will be shortly.
    if (error instanceof DeadlineExceeded) return notReady();
    if (error instanceof QueueFullError) {
        return unavailable('The service is busy painting other pets; retry shortly', 30_000);
    }
    // Answered at once rather than queued: the quota is spent until Retry-After.
    if (error instanceof GenerationPausedError) {
        return unavailable('Image generation is paused for now; retry later', error.retryAfterMs);
    }
    if (error instanceof GenerationUnavailableError) {
        logFailure(deps, 'image generation is unavailable', error);
        return unavailable('Image generation is unavailable', 60 * 60 * 1000);
    }
    // Answered quickly so the client falls back to its own picture of the pet.
    if (error instanceof ArtRefusedError) return unavailable('This pet has no art yet', error.retryAfterMs);
    if (error instanceof ArtUnavailableError) {
        logFailure(deps, 'composed picture unavailable', error);
        return unavailable('This pet has no art yet', 60 * 60 * 1000);
    }
    if (error instanceof WorkersAiError) {
        // Upstream generation failure. 502 keeps it distinguishable from a bad
        // request, and nothing was cached, so a retry can succeed.
        logFailure(deps, 'image generation failed', error);
        return json(502, { error: 'Image generation failed upstream; retry later' });
    }
    if (error instanceof ConfigError) {
        logFailure(deps, 'configuration error', error);
        return json(500, { error: 'The service is misconfigured' });
    }
    logFailure(deps, 'request failed', error);
    return json(500, { error: 'Internal error' });
};
