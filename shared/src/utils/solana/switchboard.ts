/**
 * Switchboard On-Demand, loaded the first time a Solana breed or mint needs it.
 *
 * With what it brings (its common library and two YAML parsers) it is about a megabyte of
 * JavaScript before compression, which every page used to download at start-up for a flow most
 * visits never run. Loading it here keeps it out of the app's first download.
 */
export const loadSwitchboard = () => import('@switchboard-xyz/on-demand');
