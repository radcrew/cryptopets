/**
 * Cloudflare Workers AI text-to-image client.
 *
 *   POST https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/{model}
 *
 * Two response shapes exist across the image models and both are handled here:
 * Phoenix and the Stable Diffusion family stream raw image bytes back with an
 * image/* content type, while flux-1-schnell answers with the standard Cloudflare
 * envelope carrying base64 in `result.image`. Sniffing the content type rather
 * than branching on the model id means a model swap via CF_IMAGE_MODEL does not
 * need a code change.
 *
 * Every failure is sorted into a kind, because each one calls for a different
 * memory (generationGate.ts, pipeline.ts): a refusal is retried with a plainer
 * prompt, a 429 pauses all generation, a wrong token or a retired model stops it
 * until someone fixes the deployment, and only a wobble is worth trying again.
 *
 * NOTE: written against Cloudflare's documented REST contract and exercised
 * here against mocked responses only. The first live call is the real test of
 * the request/response shapes; run `pnpm generate` with credentials set.
 */

import type { WorkersAiConfig } from './config.js';
import type { PetPromptSpec } from './prompt.js';
import { DEFAULT_RETRY, withRetry, type RetryOptions } from './retry.js';

/** Flux ignores (and rejects) the SDXL-only knobs, so the request body is built
 *  per model family. Both families take `prompt` and `steps`. */
const isFlux = (model: string): boolean => model.includes('flux');

/**
 * - `refused`: the model's safety filter turned the prompt down. Not retried as is,
 *   since the same prompt is refused again; the pipeline tries a plainer one.
 * - `quota`: a 429. Not retried within the request: the free plan's allowance is
 *   daily, so another attempt seconds later buys the same answer.
 * - `misconfigured`: 401, 403, 404 or 410. A bad token, a missing permission, or a
 *   model that is gone; nothing but an operator fixes it.
 * - `rejected`: any other 4xx. The request itself is wrong.
 * - `upstream`: a 5xx, a transport failure, or a reply with no picture in it. Worth
 *   another attempt.
 */
export type WorkersAiFailure = 'refused' | 'quota' | 'misconfigured' | 'rejected' | 'upstream';

export class WorkersAiError extends Error {
    readonly kind: WorkersAiFailure;
    /** True when another attempt could plausibly succeed (see retry.ts). */
    readonly retryable: boolean;
    // Explicitly `| undefined` rather than optional: under
    // exactOptionalPropertyTypes an optional property cannot be assigned
    // undefined, and both of these are genuinely absent much of the time.
    readonly status: number | undefined;
    readonly retryAfterMs: number | undefined;

    constructor(
        message: string,
        options: { kind?: WorkersAiFailure; status?: number; retryable?: boolean; retryAfterMs?: number } = {},
    ) {
        super(message);
        this.name = 'WorkersAiError';
        this.kind = options.kind ?? 'upstream';
        this.status = options.status;
        this.retryable = options.retryable ?? false;
        this.retryAfterMs = options.retryAfterMs;
    }
}

/** Matched on the body's text whatever the status, because the refusal has come
 *  back as a 400 and as a 200 envelope with `success: false`. */
const REFUSAL = /nsfw/i;

const MISCONFIGURED_STATUSES = new Set([401, 403, 404, 410]);

const kindOf = (status: number, detail: string): WorkersAiFailure => {
    if (REFUSAL.test(detail)) return 'refused';
    if (status === 429) return 'quota';
    if (MISCONFIGURED_STATUSES.has(status)) return 'misconfigured';
    if (status >= 500) return 'upstream';
    return 'rejected';
};

/** Retry-After is either seconds or an HTTP date. */
const parseRetryAfter = (header: string | null): number | undefined => {
    if (!header) return undefined;
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
    const date = Date.parse(header);
    return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
};

export const buildRequestBody = (config: WorkersAiConfig, spec: PetPromptSpec): Record<string, unknown> => {
    if (isFlux(config.model)) {
        // flux-1-schnell's documented input is prompt plus steps (capped well
        // below SDXL's range), and nothing else. Seed is deliberately NOT sent:
        // it is not in that schema, and a model that rejects unknown fields
        // answers 400, which is non-retryable and would fail every request. The
        // cost is that flux output cannot be re-derived from DNA, which is
        // precisely why Phoenix is the default.
        return { prompt: spec.prompt, steps: Math.min(config.steps, 8) };
    }
    return {
        prompt: spec.prompt,
        negative_prompt: spec.negativePrompt,
        height: config.size,
        width: config.size,
        num_steps: config.steps,
        seed: spec.seed,
        // Only when configured: a model that does not take it may refuse the field.
        ...(config.guidance === undefined ? {} : { guidance: config.guidance }),
    };
};

interface CloudflareEnvelope {
    success?: boolean;
    errors?: { code?: number; message?: string }[];
    result?: { image?: string };
}

const describeErrors = (envelope: CloudflareEnvelope): string =>
    envelope.errors?.map((e) => e.message ?? String(e.code ?? 'unknown')).join('; ') || 'no error detail';

/** One attempt. generateImage wraps this in retry/backoff. */
const attemptGenerate = async (
    config: WorkersAiConfig,
    spec: PetPromptSpec,
    fetchImpl: typeof fetch,
): Promise<Buffer> => {
    const url = `${config.apiBase}/${config.accountId}/ai/run/${config.model}`;

    let response: Response;
    try {
        response = await fetchImpl(url, {
            method: 'POST',
            headers: {
                authorization: `Bearer ${config.apiToken}`,
                'content-type': 'application/json',
            },
            body: JSON.stringify(buildRequestBody(config, spec)),
            signal: AbortSignal.timeout(config.timeoutMs),
        });
    } catch (error) {
        // A transport failure or timeout never produced an image, so it is always
        // safe to try again.
        throw new WorkersAiError(
            `Workers AI request failed: ${error instanceof Error ? error.message : String(error)}`,
            { retryable: true },
        );
    }

    if (!response.ok) {
        const detail = await response.text().catch(() => '');
        const retryAfterMs = parseRetryAfter(response.headers.get('retry-after'));
        const kind = kindOf(response.status, detail);
        // The upstream text goes into the message for operators (logs, the warm
        // CLI); routes.ts never sends a message to a caller.
        throw new WorkersAiError(
            `Workers AI returned ${response.status} for ${config.model}: ${detail.slice(0, 400)}`,
            {
                kind,
                status: response.status,
                retryable: kind === 'upstream',
                ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
            },
        );
    }

    const contentType = response.headers.get('content-type') ?? '';

    if (contentType.startsWith('image/')) {
        return Buffer.from(await response.arrayBuffer());
    }

    const envelope = (await response.json()) as CloudflareEnvelope;
    if (envelope.success === false) {
        const detail = describeErrors(envelope);
        throw new WorkersAiError(`Workers AI rejected the request: ${detail}`, {
            kind: REFUSAL.test(detail) ? 'refused' : 'rejected',
        });
    }
    const base64 = envelope.result?.image;
    if (!base64) {
        throw new WorkersAiError(
            `Workers AI returned ${contentType || 'an untyped response'} with no image payload`,
        );
    }
    return Buffer.from(base64, 'base64');
};

/** Generates one picture, retrying upstream wobbles. Returns the raw bytes;
 *  storage and caching are the caller's concern. */
export const generateImage = async (
    config: WorkersAiConfig,
    spec: PetPromptSpec,
    fetchImpl: typeof fetch = fetch,
    // Defaulted from config rather than left as DEFAULT_RETRY: callers pass the
    // config anyway, and threading attempts separately is how CF_MAX_ATTEMPTS
    // ends up read, stored, and silently ignored.
    retry: RetryOptions = { ...DEFAULT_RETRY, attempts: config.attempts },
): Promise<Buffer> =>
    withRetry(() => attemptGenerate(config, spec, fetchImpl), {
        ...retry,
        onRetry: retry.onRetry
            ?? ((attempt, delayMs, error) => {
                console.warn(
                    `workers ai attempt ${attempt} failed, retrying in ${delayMs}ms:`,
                    error instanceof Error ? error.message : error,
                );
            }),
    });
