import { describe, expect, it } from 'vitest';

import { friendlyError } from '@components/ui/toast/friendly-error';

const http = (status: number, data?: unknown) => ({ message: `Request failed with status code ${status}`, response: { status, data } });

describe('friendlyError', () => {
    it('reads a declined wallet request as news, not a failure', () => {
        expect(friendlyError(new Error('User rejected the request.'))).toMatchObject({ tone: 'info', title: 'Request declined' });
        expect(friendlyError('Transaction cancelled by user').tone).toBe('info');
    });

    it('names an ended session, too many tries, and a server that stumbled', () => {
        expect(friendlyError(http(401)).title).toBe('Sign in again');
        expect(friendlyError(http(429)).title).toBe('Too many tries');
        expect(friendlyError(http(503)).title).toBe('The server stumbled');
    });

    it('says when the server cannot be reached at all', () => {
        expect(friendlyError({ message: 'Network Error', code: 'ERR_NETWORK' }).title).toBe("Can't reach the island");
        expect(friendlyError(new TypeError('Failed to fetch')).title).toBe("Can't reach the island");
    });

    it("passes on what the server said, when a player can read it", () => {
        expect(friendlyError(http(400, { error: 'That pet is resting.' })).message).toBe('That pet is resting.');
    });

    it('falls back rather than show a stack trace or a dump of data', () => {
        const dump = new Error('{"code":-32603,"data":{"originalError":{}}}');
        expect(friendlyError(dump, 'Try again.').message).toBe('Try again.');
        expect(friendlyError(new Error('x'.repeat(300)), 'Try again.').message).toBe('Try again.');
    });
});
