import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

/**
 * Generic v2 UUPS proxy-stack deployment for any EVM network with Pyth Entropy V2.
 *
 * Deploys GameConfig (a plain contract) and the PetCore / GameLogic / ItemCore
 * implementations behind ERC1967 proxies, the item shop, the battle batch registry and the
 * season reward distributor, then wires them together. The deploying account ends up as
 * `owner()` of every contract and as the UUPS upgrade authority for the proxies. That is
 * meant to be temporary: `scripts/handover-ownership.ts` starts the two-step handover of all
 * seven contracts to a Safe, and the Safe accepts.
 *
 * Day-to-day roles go to their own wallets here, never to the owner key, which now has no
 * implied operator rights on PetCore or ItemCore:
 *   batchPublisher   the backend's anchor wallet, which publishes battle batch roots
 *   itemWallet       the backend's item wallet, which mints claimed drops and burns spent
 *                    consumables on ItemCore
 *   catalogManager   whoever seeds ItemCore's slots and consumables
 *   metadataUpdater  the wallet allowed to send ERC-4906 refresh events on PetCore
 * The first three default to the deployer, which suits a local stack; `scripts/deploy.ts`
 * passes real wallets for live networks when they are set.
 *
 * `entropyAddress`, `petBaseUri` and `itemUri` have no defaults, so a network cannot come up
 * pointing its metadata at a host nobody controls. `scripts/deploy.ts` writes all of these
 * into a parameters file from per-network env vars; see `scripts/networks.ts`.
 *
 * There is no combat simulator here (§L Phase 6). Battles are settled by the backend, so
 * nothing on chain calls one and the Solidity implementation has been removed.
 */
const CryptoPetsV2LiveModule = buildModule("CryptoPetsV2Live", (m) => {
    const deployer = m.getAccount(0);

    const entropyAddress = m.getParameter("entropyAddress");
    // GameConfig's own defaults are the production timings, and these default to the same
    // values. A test network that wants short ones gets them from its parameters file, which
    // `scripts/deploy.ts` writes for networks marked `devTimings` in scripts/networks.ts.
    const trainCooldown = m.getParameter("trainCooldown", 24 * 60 * 60);
    const marriageCooldown = m.getParameter("marriageCooldown", 24 * 60 * 60);
    const proposalTTL = m.getParameter("proposalTTL", 7 * 24 * 60 * 60);

    // Where pet and item metadata live. Required: the contracts' built-in defaults name a
    // host this project does not serve.
    const petBaseUri = m.getParameter("petBaseUri");
    const itemUri = m.getParameter("itemUri");

    // Operator wallets. Ignition cannot skip a call based on a parameter's value, so each
    // call always runs; the defaults keep a local stack working with one key.
    const batchPublisher = m.getParameter("batchPublisher", deployer);
    const itemWallet = m.getParameter("itemWallet", deployer);
    const catalogManager = m.getParameter("catalogManager", deployer);
    // Zero is PetCore's own "nobody may report" setting.
    const metadataUpdater = m.getParameter(
        "metadataUpdater",
        "0x0000000000000000000000000000000000000000",
    );

    // ── config (plain contract, not behind a proxy) ────────────────────────
    const config = m.contract("GameConfig", [deployer]);

    // ── PetCore proxy ─────────────────────────────────────────────────────
    const petCoreImpl = m.contract("PetCore", [], { id: "PetCoreImpl" });
    const petCoreInit = m.encodeFunctionCall(petCoreImpl, "initialize", [
        config,
        deployer,
    ]);
    const petCoreProxy = m.contract(
        "ERC1967Proxy",
        [petCoreImpl, petCoreInit],
        { id: "PetCoreProxy" }
    );
    const petCore = m.contractAt("PetCore", petCoreProxy, { id: "PetCore" });

    // ── GameLogic proxy ───────────────────────────────────────────────────
    const gameLogicImpl = m.contract("GameLogic", [], { id: "GameLogicImpl" });
    const gameLogicInit = m.encodeFunctionCall(gameLogicImpl, "initialize", [
        entropyAddress,
        petCoreProxy,
        config,
        deployer,
    ]);
    const gameLogicProxy = m.contract(
        "ERC1967Proxy",
        [gameLogicImpl, gameLogicInit],
        { id: "GameLogicProxy" }
    );
    const gameLogic = m.contractAt("GameLogic", gameLogicProxy, {
        id: "GameLogic",
    });

    // ── ItemCore proxy (roadmap §4) ───────────────────────────────────────────
    // Behind a proxy like PetCore and GameLogic, because it is a live asset ledger whose
    // rules will move: crates, marketplace hooks and further slots are all planned against
    // it. Points at the PetCore proxy, not the implementation, since equip reads ownerOf
    // and only the proxy holds the pets.
    const itemCoreImpl = m.contract("ItemCore", [], { id: "ItemCoreImpl" });
    const itemCoreInit = m.encodeFunctionCall(itemCoreImpl, "initialize", [
        petCoreProxy,
        deployer,
    ]);
    const itemCoreProxy = m.contract(
        "ERC1967Proxy",
        [itemCoreImpl, itemCoreInit],
        { id: "ItemCoreProxy" }
    );
    const itemCore = m.contractAt("ItemCore", itemCoreProxy, { id: "ItemCore" });

    // ── ItemShop ─────────────────────────────────────────────────────────────
    // Sells items for ETH at owner-set prices and mints through ItemCore, which authorizes
    // it below. Not a proxy: it holds no player money and no state worth migrating, so a
    // change is a fresh shop and a new authorization.
    const itemShop = m.contract("ItemShop", [itemCoreProxy, deployer], { id: "ItemShop" });

    // ── backend-battle contracts (§I) ────────────────────────────────────────
    // Neither is a proxy, and neither is upgradeable, on purpose: the registry records
    // history, so being able to rewrite the thing that records it would defeat the point.
    //
    // The registry is where the backend anchors Merkle roots of signed receipts, and the
    // distributor is the claim path for a season's rewards. Both are deployed here so a
    // fresh network comes up complete; anchoring still no-ops until the backend's
    // BATTLE_ANCHOR_* vars point at the registry address this writes out.
    const batchRegistry = m.contract("BattleBatchRegistry", [deployer], {
        id: "BattleBatchRegistry",
    });
    const rewardDistributor = m.contract("SeasonRewardDistributor", [deployer], {
        id: "SeasonRewardDistributor",
    });

    // ── wire up ──────────────────────────────────────────────────────────────
    m.call(config, "setTrainCooldown", [trainCooldown]);
    m.call(config, "setMarriageCooldown", [marriageCooldown]);
    m.call(config, "setProposalTTL", [proposalTTL]);

    m.call(petCore, "authorizeCaller", [gameLogicProxy]);
    // A pet with a breed in progress cannot be transferred: PetCore reads petBreedRequestId
    // here on every transfer. Unset, the check does nothing, and a buyer can be handed a pet
    // bound to someone else's breed.
    m.call(petCore, "setGameLogic", [gameLogicProxy]);
    // Pets and items are separate assets, and this is what makes that true on chain rather
    // than only in the UI: PetCore asks ItemCore on every transfer and refuses to move a
    // pet with a filled slot. Wired here so a fresh network cannot come up without it.
    m.call(petCore, "setItemCore", [itemCoreProxy]);
    m.call(petCore, "setMetadataUpdater", [metadataUpdater]);
    m.call(petCore, "setBaseTokenUri", [petBaseUri]);

    // The shop and the backend's item wallet mint; only the item wallet burns, and only
    // consumables. The catalog manager seeds slots and consumables, so that is not done with
    // the owner key either.
    m.call(itemCore, "authorizeCaller", [itemShop], { id: "authorizeShop" });
    m.call(itemCore, "authorizeCaller", [itemWallet], { id: "authorizeItemWallet" });
    m.call(itemCore, "setBurner", [itemWallet, true]);
    m.call(itemCore, "setCatalogManager", [catalogManager]);
    m.call(itemCore, "setUri", [itemUri]);

    // The backend's anchor wallet publishes batch roots. On a local stack that defaults to the
    // deployer; on a live network deploy.ts passes the anchor wallet, so the owner key is
    // never a publisher.
    m.call(batchRegistry, "setPublisher", [batchPublisher, true]);

    return { config, petCore, gameLogic, itemCore, itemShop, batchRegistry, rewardDistributor };
});

export default CryptoPetsV2LiveModule;
