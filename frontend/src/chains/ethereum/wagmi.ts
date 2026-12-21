import { type Chain, http } from 'viem';
import { createConfig } from 'wagmi';
import { injected } from 'wagmi/connectors';
import { CHAINS } from '@constants/chains';

const allChains = CHAINS.map((chainConfig) => chainConfig.chain);

/**
 * Wagmi config for the app: every chain from `constants/chains/ethereum.ts`
 * with the injected (browser wallet) connector and an `http` transport per chain.
 *
 * Batched: the reads made in the same tick go as one JSON-RPC request. Each read hook is
 * otherwise its own request, and the Sky Islands alone ask for about thirty (the pets, the
 * fees, and three marriage reads per walking pet), which public endpoints rate-limit.
 */
export const wagmiConfig = createConfig({
    chains: allChains as [Chain, ...Chain[]],
    connectors: [injected()],
    multiInjectedProviderDiscovery: false,
    transports: Object.fromEntries(
        allChains.map((chain) => [chain.id, http(chain.rpcUrls.default.http[0], { batch: true })]),
    ),
});
