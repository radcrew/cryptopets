/**
 * Process entry point. Separate from server.ts so that module stays importable
 * by tests without starting a listener as a side effect.
 */

import { ConfigError } from './config.js';
import { start } from './server.js';

// A promise rejected with no handler ends a Node process by default, with one line on
// stderr and no request to tie it to. Every request path is meant to catch its own errors
// (server.ts); this is for the bug that slips past that, so it is logged and the service
// keeps answering instead of exiting.
process.on('unhandledRejection', (reason: unknown) => {
    console.error('unhandled rejection (a bug: every request should catch its own errors):', reason);
});

start().catch((error: unknown) => {
    console.error(error instanceof ConfigError ? error.message : error);
    process.exitCode = 1;
});
