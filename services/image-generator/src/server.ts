/**
 * HTTP entry point. Socket wiring only; all routing logic lives in routes.ts so
 * it can be tested without a listening port.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createCachingReader } from './cachingReader.js';
import { EvmPetReader, parsePetCoreAddress } from './chain.js';
import { loadServerConfig, loadStoreSelection, loadWorkersAiConfig } from './config.js';
import { createGenerationGate } from './generationGate.js';
import { createPoseSource } from './poses.js';
import { BackendProgressReader } from './progress.js';
import { createRateLimiter } from './rateLimit.js';
import { createReaderRouter } from './readerRouter.js';
import { createLimiter } from './retry.js';
import { handleRequest, type RouteDeps, type RouteResponse } from './routes.js';
import { createStore, describeStore } from './storeFactory.js';

export interface ListenerOptions {
    /** Header naming the caller's address behind a proxy; see RateLimitConfig. */
    clientHeader?: string;
}

/**
 * The caller's address, for the rate limit. Behind a proxy the socket's address is the
 * proxy's, so a configured header is read instead, and its last entry taken: that is the one
 * the trusted proxy added, while anything before it is whatever the caller chose to send.
 */
const clientAddress = (req: IncomingMessage, header: string | undefined): string => {
    const raw = header ? req.headers[header] : undefined;
    const value = Array.isArray(raw) ? raw[raw.length - 1] : raw;
    const last = value?.split(',').pop()?.trim();
    return last || req.socket.remoteAddress || 'unknown';
};

const failure = (status: number, error: string): RouteResponse => ({
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    body: Buffer.from(JSON.stringify({ error })),
});

export const createRequestListener = (deps: RouteDeps, options: ListenerOptions = {}) =>
    async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
        const method = req.method ?? 'GET';
        const started = Date.now();
        let path = '?';

        let response: RouteResponse | undefined;
        try {
            // Only the path is routed; query strings are ignored so a cache-busting
            // ?v=2 cannot become a second cache entry for the same pet. Parsed inside
            // the try: a request target such as "//[" makes URL throw, and thrown out of
            // this async listener it was an unhandled rejection that ended the process.
            try {
                path = new URL(req.url ?? '/', 'http://localhost').pathname;
            } catch {
                response = failure(400, 'Malformed request target');
            }
            response ??= await handleRequest(deps, method, path, clientAddress(req, options.clientHeader));
        } catch (error) {
            // handleRequest maps expected failures itself; reaching here means a
            // genuine bug, which must not take the process down.
            console.error(`unhandled error for ${method} ${path}`, error);
            response = failure(500, 'Internal error');
        }

        res.writeHead(response.status, response.headers);
        res.end(method === 'HEAD' ? undefined : response.body);

        if (path !== '/health') {
            console.log(`${method} ${path} ${response.status} ${Date.now() - started}ms`);
        }
    };

export const buildDeps = async (): Promise<{
    deps: RouteDeps;
    port: number;
    store: string;
    chains: string[];
    listener: ListenerOptions;
    warnings: string[];
}> => {
    const server = loadServerConfig();
    const config = loadWorkersAiConfig();
    const selection = loadStoreSelection();
    const store = await createStore(selection);

    const evm = new EvmPetReader({
        rpcUrl: server.evm.rpcUrl,
        petCoreAddress: parsePetCoreAddress(server.evm.petCoreAddress),
    });
    // Imported lazily so an EVM-only deployment never loads the Solana module.
    const solana = server.solana
        ? new (await import('./solana.js')).SolanaPetReader(server.solana)
        : undefined;

    const reader = createReaderRouter({ evm, ...(solana ? { solana } : {}) });
    const chains = solana ? ['evm', 'solana'] : ['evm'];

    // EVM pets are the 3.0 contracts' and are composed, never painted (compose.ts).
    const poses = createPoseSource({
        ...(server.composition.poseSheetsUrl ? { url: server.composition.poseSheetsUrl } : {}),
        ...(server.composition.poseSheetsDir ? { dir: server.composition.poseSheetsDir } : {}),
    });
    const warnings = [...server.warnings];
    if (!poses) {
        warnings.push('No pose sheets found (set POSE_SHEETS_URL or POSE_SHEETS_DIR), so EVM pets have no picture.');
    }
    if (!server.composition.backendUrl) {
        warnings.push('BACKEND_URL is not set, so EVM pictures and metadata show each pet\'s birth tier, not its current one.');
    }

    return {
        deps: {
            config,
            store,
            reader: createCachingReader(reader),
            probeReader: reader,
            probeChains: chains,
            limiter: createLimiter(config.maxConcurrent, config.maxQueued),
            // One gate for pets and items: a quota spent painting one is spent for the other.
            gate: createGenerationGate(),
            rateLimiter: createRateLimiter(server.rateLimit),
            publicBaseUrl: server.publicBaseUrl,
            responseTimeoutMs: server.responseTimeoutMs,
            ...(server.externalUrlTemplate ? { externalUrlTemplate: server.externalUrlTemplate } : {}),
            composition: {
                ...(poses ? { poses } : {}),
                ...(server.composition.backendUrl ? { progress: new BackendProgressReader(server.composition.backendUrl) } : {}),
                // Each composition is a second or two of image work; a few at once is plenty.
                limiter: createLimiter(2, 200),
            },
        },
        port: server.port,
        store: describeStore(selection),
        chains,
        listener: server.rateLimit.clientHeader ? { clientHeader: server.rateLimit.clientHeader } : {},
        warnings,
    };
};

export const start = async (): Promise<Server> => {
    const { deps, port, store, chains, listener, warnings } = await buildDeps();
    const server = createServer(createRequestListener(deps, listener));

    await new Promise<void>((resolve) => server.listen(port, resolve));
    console.log(`image-generator listening on :${port}`);
    console.log(`  store   ${store}`);
    console.log(`  model   ${deps.config.model} (${deps.config.size}px, ${deps.config.steps} steps`
        + `${deps.config.guidance === undefined ? '' : `, guidance ${deps.config.guidance}`})`);
    console.log(`  base    ${deps.publicBaseUrl}`);
    console.log(`  chains  ${chains.join(', ')}`);
    console.log(`  poses   ${deps.composition?.poses?.describe() ?? 'none'}`);
    for (const warning of warnings) console.warn(`\n  WARNING  ${warning}\n`);

    // Stop accepting connections and let the process end once in-flight requests
    // drain; a generation can take tens of seconds and cutting it off wastes an
    // inference that was already paid for. exit() is not called from inside the
    // close callback: doing that trips a libuv assertion on Windows.
    const shutdown = (): void => {
        console.log('shutting down');
        server.close();
        const forced = setTimeout(() => process.exit(0), deps.config.timeoutMs + 5_000);
        forced.unref();
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);

    return server;
};
