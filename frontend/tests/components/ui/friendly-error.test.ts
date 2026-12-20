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

    it('reads a wallet rejection by its code, and one wrapped inside another error', () => {
        expect(friendlyError({ message: 'Something odd', code: 4001 }).title).toBe('Request declined');
        expect(friendlyError({ message: 'Write failed', cause: new Error('User denied transaction signature.') }).tone).toBe('info');
    });

    it("keeps a contract's reason for refusing, from viem, a node or Anchor", () => {
        const viem = {
            shortMessage: 'The contract function "train" reverted with the following reason:\nTrain cooldown active',
            message:
                'The contract function "train" reverted with the following reason:\nTrain cooldown active\n\nContract Call:\n  address: 0x0000000000000000000000000000000000000001',
        };
        expect(friendlyError(viem)).toMatchObject({ title: 'The transaction was refused', message: 'Train cooldown active.' });
        expect(friendlyError({ message: 'Call failed', cause: { reason: 'Pet level too low' } }).message).toBe('Pet level too low.');
        expect(friendlyError(new Error('execution reverted: Already at max level')).message).toBe('Already at max level.');
        expect(
            friendlyError(new Error('AnchorError occurred. Error Code: PetNotTrainReady. Error Number: 6012. Error Message: Pet is not ready to train.')).message,
        ).toBe('Pet is not ready to train.');
    });

    it('does not show a Solana program error number to a player', () => {
        const raw = new Error('Transaction simulation failed: Error processing Instruction 0: custom program error: 0x1770');
        expect(friendlyError(raw, 'Try again.').message).toBe('Try again.');
    });

    it('says when the wallet cannot pay', () => {
        expect(friendlyError(new Error('insufficient funds for gas * price + value')).title).toBe('Not enough funds');
    });
});
