/**
 * Minimal hand-written ABI fragments for the settle keeper — only the events
 * and functions it actually calls, not the full generated GameLogic/Entropy
 * artifacts. Keeping this hand-rolled avoids giving `backend` a build
 * dependency on `contracts/ethereum`'s compiled artifacts.
 *
 * Battle entries are gone (§L Phase 6): the keeper settles breeds, single starter
 * mints and three-pet starter packs (GameLogic 3.0.0), the flows that still resolve
 * on chain. The event shapes below are copied from GameLogic 3.0.0.
 */

export const GAME_LOGIC_ABI = [
    {
        type: 'event',
        name: 'BreedRandomnessRequested',
        inputs: [
            { indexed: true, name: 'owner', type: 'address' },
            { indexed: true, name: 'requestId', type: 'uint256' },
            { indexed: false, name: 'petId1', type: 'uint256' },
            { indexed: false, name: 'petId2', type: 'uint256' },
        ],
    },
    {
        type: 'event',
        name: 'MintRequested',
        inputs: [
            { indexed: true, name: 'owner', type: 'address' },
            { indexed: true, name: 'requestId', type: 'uint256' },
        ],
    },
    {
        type: 'event',
        name: 'BreedSettled',
        inputs: [
            { indexed: true, name: 'owner', type: 'address' },
            { indexed: true, name: 'childId', type: 'uint256' },
            { indexed: true, name: 'requestId', type: 'uint256' },
            { indexed: false, name: 'studFeePaidTo', type: 'address' },
        ],
    },
    {
        type: 'event',
        name: 'MintSettled',
        inputs: [
            { indexed: true, name: 'owner', type: 'address' },
            { indexed: true, name: 'petId', type: 'uint256' },
            { indexed: true, name: 'requestId', type: 'uint256' },
        ],
    },
    {
        type: 'event',
        name: 'StarterPackRequested',
        inputs: [
            { indexed: true, name: 'owner', type: 'address' },
            { indexed: true, name: 'requestId', type: 'uint256' },
        ],
    },
    {
        type: 'event',
        name: 'StarterPackSettled',
        inputs: [
            { indexed: true, name: 'owner', type: 'address' },
            { indexed: true, name: 'requestId', type: 'uint256' },
            { indexed: false, name: 'petIds', type: 'uint256[3]' },
        ],
    },
    // A request also ends when it is cancelled, or (breeds only) abandoned at settle because
    // the marriage it relied on ended. Reading these stops the keeper retrying a dead request.
    {
        type: 'event',
        name: 'BreedCancelled',
        inputs: [
            { indexed: true, name: 'requestId', type: 'uint256' },
            { indexed: true, name: 'cancelledBy', type: 'address' },
        ],
    },
    {
        type: 'event',
        name: 'BreedAbandoned',
        inputs: [
            { indexed: true, name: 'requestId', type: 'uint256' },
            { indexed: true, name: 'owner', type: 'address' },
        ],
    },
    {
        type: 'event',
        name: 'MintCancelled',
        inputs: [
            { indexed: true, name: 'requestId', type: 'uint256' },
            { indexed: true, name: 'cancelledBy', type: 'address' },
        ],
    },
    {
        type: 'event',
        name: 'StarterPackCancelled',
        inputs: [
            { indexed: true, name: 'requestId', type: 'uint256' },
            { indexed: true, name: 'cancelledBy', type: 'address' },
        ],
    },
    {
        type: 'function',
        name: 'settleBreed',
        stateMutability: 'nonpayable',
        inputs: [{ name: 'requestId', type: 'uint256' }],
        outputs: [],
    },
    {
        type: 'function',
        name: 'settleMint',
        stateMutability: 'nonpayable',
        inputs: [{ name: 'requestId', type: 'uint256' }],
        outputs: [],
    },
    {
        type: 'function',
        name: 'settleStarterPack',
        stateMutability: 'nonpayable',
        inputs: [{ name: 'requestId', type: 'uint256' }],
        outputs: [],
    },
    {
        type: 'function',
        name: 'entropy',
        stateMutability: 'view',
        inputs: [],
        outputs: [{ type: 'address' }],
    },
] as const;

/**
 * Pyth Entropy's `Revealed` event (exact shape copied from
 * shared/src/hooks/chains/ethereum/useWatchEntropyFulfillment.ts, the
 * frontend's existing watcher for the same event) plus the two read/write
 * functions the local-dev mock-reveal path needs.
 */
export const ENTROPY_ABI = [
    {
        type: 'event',
        name: 'Revealed',
        anonymous: false,
        inputs: [
            { indexed: true, internalType: 'address', name: 'provider', type: 'address' },
            { indexed: true, internalType: 'address', name: 'caller', type: 'address' },
            { indexed: true, internalType: 'uint64', name: 'sequenceNumber', type: 'uint64' },
            { indexed: false, internalType: 'bytes32', name: 'randomNumber', type: 'bytes32' },
            { indexed: false, internalType: 'bytes32', name: 'userContribution', type: 'bytes32' },
            { indexed: false, internalType: 'bytes32', name: 'providerContribution', type: 'bytes32' },
            { indexed: false, internalType: 'bool', name: 'callbackFailed', type: 'bool' },
            { indexed: false, internalType: 'bytes', name: 'callbackReturnValue', type: 'bytes' },
            { indexed: false, internalType: 'uint32', name: 'callbackGasUsed', type: 'uint32' },
            { indexed: false, internalType: 'bytes', name: 'extraArgs', type: 'bytes' },
        ],
    },
    {
        type: 'function',
        name: 'getDefaultProvider',
        stateMutability: 'view',
        inputs: [],
        outputs: [{ type: 'address' }],
    },
    {
        // Local-dev only (MockEntropy.sol): reveals a pending request the way the real
        // Pyth provider would. Never callable against the real Entropy contract on a
        // live network — this ABI entry simply won't match anything there.
        type: 'function',
        name: 'mockReveal',
        stateMutability: 'nonpayable',
        inputs: [
            { name: 'provider', type: 'address' },
            { name: 'sequenceNumber', type: 'uint64' },
            { name: 'randomNumber', type: 'bytes32' },
        ],
        outputs: [],
    },
] as const;

export type SettleFunctionName = 'settleBreed' | 'settleMint' | 'settleStarterPack';

/**
 * Gas limits for settle calls. RPC gas estimation fails on these, so they are fixed (the
 * breed and mint values mirror shared/src/hooks/chains/ethereum/gasLimits.ts).
 *
 * Measured against GameLogic 3.0.0 on the Hardhat stack, worst case (a new wallet and
 * 32-byte names, so every storage slot is written fresh). A limit must cover the gas
 * needed before storage refunds, which is the node's estimate, not the receipt's gasUsed:
 *   settleMint         estimate 393,498 (gasUsed 347,963)
 *   settleBreed        estimate 469,314 (gasUsed 399,815), cross-owner, first child
 *   settleStarterPack  estimate 820,030 (gasUsed 749,742), three pets
 */
export const SETTLE_GAS_LIMIT: Record<SettleFunctionName, bigint> = {
    settleBreed: 800_000n,
    settleMint: 500_000n,
    settleStarterPack: 1_200_000n,
};
