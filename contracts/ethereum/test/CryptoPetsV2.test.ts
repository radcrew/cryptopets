import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { decodeAbiParameters, encodeAbiParameters, encodeFunctionData, encodePacked, keccak256, pad, parseEventLogs, toHex, zeroAddress } from "viem";

describe("CryptoPetsV2 (UUPS proxies)", async function () {
    const { viem } = await network.connect();

    // Fixed test randomness fed back via MockEntropy.mockReveal — the exact value
    // doesn't matter for the combat-sim/breed determinism checks below.
    const TEST_RANDOMNESS = `0x${"ab".repeat(32)}` as const;

    // The breed request's maxStudFee for tests that are not about it: accepts any stud fee.
    const ANY_STUD_FEE = 2n ** 256n - 1n;

    async function deployV2() {
        const [deployerWallet] = await viem.getWalletClients();

        // Step 1: deploy MockEntropy separately (keeps deployer initcode under EIP-3860 limit)
        const entropy = await viem.deployContract("MockEntropy", [deployerWallet.account.address]);

        // Step 2: deploy GameLogic's implementation separately (keeps the
        // deployer's own initcode under the EIP-3860 limit)
        const gameLogicImpl = await viem.deployContract("GameLogic");

        // Step 3: deploy the UUPS proxy stack
        const deployer = await viem.deployContract("TestDeployer", [
            entropy.address,
            gameLogicImpl.address,
        ]);
        const petCoreAddr   = await deployer.read.petCore();
        const gameLogicAddr = await deployer.read.gameLogic();

        const petCore   = await viem.getContractAt("PetCore",   petCoreAddr);
        const gameLogic = await viem.getContractAt("GameLogic", gameLogicAddr);
        const config    = await viem.getContractAt("GameConfig",  await deployer.read.config());

        // Ownership hands over in two steps, so the TestDeployer only named this wallet.
        for (const owned of [petCore, gameLogic, config] as any[]) {
            await owned.write.acceptOwnership({ account: deployerWallet.account });
        }
        // The owner has no operator rights it was not given (3.0.0). Tests drive PetCore's
        // mutators directly as this wallet, so it is granted the role explicitly here.
        await petCore.write.authorizeCaller([deployerWallet.account.address], { account: deployerWallet.account });

        return { petCore, gameLogic, entropy, config };
    }

    // Reveals the random number for a pending entropy request, triggering
    // GameLogic.entropyCallback (mirrors the off-chain Pyth keeper).
    async function revealEntropy(entropy: any, requestId: bigint, account: any) {
        const provider = await entropy.read.getDefaultProvider();
        await entropy.write.mockReveal([provider, requestId, TEST_RANDOMNESS], { account });
    }

    // A player may cancel a request only once CANCEL_DELAY has passed without randomness.
    async function passCancelDelay(gameLogic: any) {
        const testClient = await viem.getTestClient();
        await testClient.increaseTime({ seconds: Number(await gameLogic.read.CANCEL_DELAY()) });
        await testClient.mine({ blocks: 1 });
    }

    // The contract owner may cancel a fulfilled request only once OWNER_RESCUE_DELAY has passed.
    async function passRescueDelay(gameLogic: any) {
        const testClient = await viem.getTestClient();
        await testClient.increaseTime({ seconds: Number(await gameLogic.read.OWNER_RESCUE_DELAY()) });
        await testClient.mine({ blocks: 1 });
    }

    // Helper: sum of the current battleFee + entropyFee, i.e. the value requestBattle needs.
    async function battleValue(entropy: any, config: any) {
        const battleFee  = await config.read.battleFee();
        const entropyFee = await entropy.read.getFeeV2();
        return battleFee + entropyFee;
    }

    // Helper: mint a starter pet via the async Entropy flow (request → reveal → settle),
    // computing the escalating mint fee + entropy fee automatically.
    async function mintStarter(petCore: any, gameLogic: any, entropy: any, config: any, wallet: any, name: string) {
        const publicClient = await viem.getPublicClient();
        const mintCount   = await petCore.read.walletMintCount([wallet.account.address]);
        const baseMintFee = await config.read.baseMintFee();
        const entropyFee  = await entropy.read.getFeeV2();
        const fee         = baseMintFee * (1n + mintCount) + entropyFee;

        const reqHash = await gameLogic.write.requestMintStarter([name], {
            account: wallet.account, value: fee
        });
        const reqReceipt = await publicClient.waitForTransactionReceipt({ hash: reqHash });
        const reqLogs = parseEventLogs({
            abi: gameLogic.abi, logs: reqReceipt.logs, eventName: "MintRequested", strict: false
        });
        const requestId = reqLogs[0].args.requestId;

        await revealEntropy(entropy, requestId, wallet.account);
        await gameLogic.write.settleMint([requestId], { account: wallet.account });
    }

    // Hardhat sometimes can't infer a revert reason for early-require reverts (the
    // `Error(string)` selector is buried in a nested `cause.data` instead of `message`).
    // Walk the cause chain to find and decode it.
    function decodeRevertReason(error: unknown): string {
        let e: any = error;
        while (e && !(typeof e.data === "string" && e.data.startsWith("0x08c379a0"))) {
            e = e.cause;
        }
        assert(e, "Expected a revert with an Error(string) reason");
        const [reason] = decodeAbiParameters([{ type: "string" }], `0x${e.data.slice(10)}`);
        return reason as string;
    }

    it("Should set the correct name and symbol", async function () {
        const { petCore } = await deployV2();
        assert.equal(await petCore.read.name(), "CryptoPets");
        assert.equal(await petCore.read.symbol(), "PETS");
    });

    it("Should mint a starter pet with escalating fee", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1] = await viem.getWalletClients();

        // First mint (count 0 → fee = baseMintFee × 1) and second (count 1 → × 2) are
        // both routed through the async Entropy flow by the mintStarter helper.
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "First");

        assert.equal(await petCore.read.totalPets(), 1n);
        assert.equal(await petCore.read.walletMintCount([addr1.account.address]), 1n);

        const pet = await petCore.read.getPet([1n]);
        assert.equal(pet.name, "First");
        assert.equal(pet.level, 1);
        assert.equal(pet.generation, 0);
        assert.equal(pet.breedCount, 0);
        assert.equal(pet.parent1Id, 0n);
        assert.equal(pet.parent2Id, 0n);

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Second");
        assert.equal(await petCore.read.totalPets(), 2n);
        assert.equal(await petCore.read.walletMintCount([addr1.account.address]), 2n);
    });

    it("Should reject requestMintStarter with insufficient fee", async function () {
        const { gameLogic, config, entropy } = await deployV2();
        const [, addr1] = await viem.getWalletClients();

        const baseMintFee = await config.read.baseMintFee();
        const entropyFee  = await entropy.read.getFeeV2();

        try {
            await gameLogic.write.requestMintStarter(["Test"], {
                account: addr1.account,
                value: baseMintFee + entropyFee - 1n  // one wei short of mint + entropy
            });
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Insufficient mint/entropy fee"));
        }
    });

    it("Should reject pet names that are empty or too long", async function () {
        const { gameLogic, config, entropy } = await deployV2();
        const [, addr1] = await viem.getWalletClients();

        const baseMintFee = await config.read.baseMintFee();
        const entropyFee  = await entropy.read.getFeeV2();
        const fee = baseMintFee + entropyFee;

        for (const name of ["", "a".repeat(33)]) {
            try {
                await gameLogic.write.requestMintStarter([name], { account: addr1.account, value: fee });
                assert.fail(`Expected revert for name: "${name}"`);
            } catch (error: unknown) {
                assert((error as Error).message.includes("Invalid name length"));
            }
        }
    });

    it("Should refund the mint fee when an unfulfilled mint request is cancelled", async function () {
        const { gameLogic, config, entropy } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const [, addr1] = await viem.getWalletClients();

        const baseMintFee = await config.read.baseMintFee();
        const entropyFee  = await entropy.read.getFeeV2();

        const reqHash = await gameLogic.write.requestMintStarter(["Refundable"], {
            account: addr1.account, value: baseMintFee + entropyFee
        });
        const reqReceipt = await publicClient.waitForTransactionReceipt({ hash: reqHash });
        const requestId = parseEventLogs({
            abi: gameLogic.abi, logs: reqReceipt.logs, eventName: "MintRequested", strict: false
        })[0].args.requestId;

        // Only the escrowed mint fee is refundable; the entropy fee was already paid out.
        await passCancelDelay(gameLogic);
        const contractBefore = await publicClient.getBalance({ address: gameLogic.address });
        await gameLogic.write.cancelMint([requestId], { account: addr1.account });
        const contractAfter = await publicClient.getBalance({ address: gameLogic.address });
        assert.equal(contractBefore - contractAfter, baseMintFee);
    });

    it("Should reject cancelMint once the request is fulfilled (no DNA re-rolling)", async function () {
        const { petCore, gameLogic, config, entropy } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const [, addr1] = await viem.getWalletClients();

        const baseMintFee = await config.read.baseMintFee();
        const entropyFee  = await entropy.read.getFeeV2();

        const reqHash = await gameLogic.write.requestMintStarter(["Committed"], {
            account: addr1.account, value: baseMintFee + entropyFee
        });
        const reqReceipt = await publicClient.waitForTransactionReceipt({ hash: reqHash });
        const requestId = parseEventLogs({
            abi: gameLogic.abi, logs: reqReceipt.logs, eventName: "MintRequested", strict: false
        })[0].args.requestId;

        // Reveal fixes the DNA. After that the requester is committed — they cannot cancel
        // and re-roll for a better rarity; settleMint is the only way forward.
        await revealEntropy(entropy, requestId, addr1.account);

        try {
            await gameLogic.write.cancelMint([requestId], { account: addr1.account });
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Already fulfilled - settle it"));
        }

        // settleMint still succeeds with the committed randomness, minting the pet.
        await gameLogic.write.settleMint([requestId], { account: addr1.account });
        assert.equal(await petCore.read.totalPets(), 1n);
        assert.equal((await petCore.read.ownerOf([1n])).toLowerCase(), addr1.account.address.toLowerCase());
    });

    it("Should no longer sell level-ups", async function () {
        const { petCore, config } = await deployV2();
        // Paid level-ups were removed (3.0.0), together with their fee.
        assert(!petCore.abi.some((item: any) => item.name === "levelUp"));
        assert(!config.abi.some((item: any) => item.name === "levelUpFee"));
    });

    it("Should pause and block actions", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1] = await viem.getWalletClients();

        // Starter minting now lives behind GameLogic.requestMintStarter (whenNotPaused).
        await gameLogic.write.pause({ account: deployer.account });

        const baseMintFee = await config.read.baseMintFee();
        const entropyFee  = await entropy.read.getFeeV2();
        try {
            await gameLogic.write.requestMintStarter(["TestPet"], {
                account: addr1.account, value: baseMintFee + entropyFee
            });
            assert.fail("Expected revert while paused");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Pausable: paused"));
        }

        await gameLogic.write.unpause({ account: deployer.account });
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "TestPet");
        assert.equal(await petCore.read.totalPets(), 1n);
    });

    it("Pause drill (GameLogic): blocks breed/train but leaves withdrawals callable", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1, addr2] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A"); // pet 1
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "B"); // pet 2

        await gameLogic.write.pause({ account: deployer.account });

        // Gameplay entry points are gated by whenNotPaused as the first modifier,
        // so they revert with "Pausable: paused" regardless of cooldowns/fees.
        try {
            await gameLogic.write.train([1n], { account: addr1.account });
            assert.fail("Expected revert while paused");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Pausable: paused"));
        }

        try {
            await gameLogic.write.requestCreateFromDNA([1n, 2n, "X", ANY_STUD_FEE], { account: addr1.account });
            assert.fail("Expected revert while paused");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Pausable: paused"));
        }

        // Fee-exit paths must remain callable while paused (plan §4.3): neither
        // withdraw() nor withdrawStudFees() carries whenNotPaused.
        await gameLogic.write.withdraw({ account: deployer.account }); // does not revert

        try {
            await gameLogic.write.withdrawStudFees({ account: addr1.account });
            assert.fail("Expected revert (nothing owed)");
        } catch (error: unknown) {
            // Reverts for its own reason ("nothing owed"), not because of the pause.
            assert.equal(decodeRevertReason(error), "No stud fees to withdraw");
        }

        await gameLogic.write.unpause({ account: deployer.account });
    });

    it("Pause drill (PetCore): blocks mint/rename/marriage/transfers but leaves withdraw callable", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const [deployer, addr1, addr2] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A"); // pet 1
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "B"); // pet 2

        // Request + reveal a third mint, but settle it only after (un)pausing below — the
        // token mint flows through PetCore's ERC721Pausable, so settleMint must respect it.
        const baseMintFee = await config.read.baseMintFee();
        const entropyFee  = await entropy.read.getFeeV2();
        const mintCount   = await petCore.read.walletMintCount([addr1.account.address]);
        const reqHash = await gameLogic.write.requestMintStarter(["C"], {
            account: addr1.account, value: baseMintFee * (1n + mintCount) + entropyFee
        });
        const reqReceipt = await publicClient.waitForTransactionReceipt({ hash: reqHash });
        const pendingMintId = parseEventLogs({
            abi: gameLogic.abi, logs: reqReceipt.logs, eventName: "MintRequested", strict: false
        })[0].args.requestId;
        await revealEntropy(entropy, pendingMintId, addr1.account);

        await petCore.write.pause({ account: deployer.account });

        // Minting the token (settleMint → mintTo) is blocked while the core is paused.
        try {
            await gameLogic.write.settleMint([pendingMintId], { account: addr1.account });
            assert.fail("Expected revert while paused");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Pausable: token transfer while paused") ||
                   (error as Error).message.includes("paused"));
        }

        try {
            await petCore.write.changeName([1n, "Renamed"], { account: addr1.account });
            assert.fail("Expected revert while paused");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Pausable: paused"));
        }

        try {
            await petCore.write.transferFrom(
                [addr1.account.address, addr2.account.address, 1n],
                { account: addr1.account }
            );
            assert.fail("Expected revert while paused");
        } catch (error: unknown) {
            assert((error as Error).message.includes("ERC721Pausable: token transfer while paused"));
        }

        try {
            await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
            assert.fail("Expected revert while paused");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Pausable: paused"));
        }

        // Fee-exit path must remain callable while paused (plan §4.3): withdraw()
        // carries no whenNotPaused.
        await petCore.write.withdraw({ account: deployer.account }); // does not revert

        await petCore.write.unpause({ account: deployer.account });

        // Normal operation resumes: the previously-revealed mint now settles.
        await gameLogic.write.settleMint([pendingMintId], { account: addr1.account });
        assert.equal(await petCore.read.totalPets(), 3n);
    });

    it("Should reject unauthorized direct calls to petCore mutators", async function () {
        const { petCore } = await deployV2();
        const [, addr1] = await viem.getWalletClients();

        try {
            await petCore.write.createPet(["Hacked", 12345n, 5, 0, 0, 0n, 0n], { account: addr1.account });
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Not authorized"));
        }
    });

    it("Should let the owner repoint GameLogic/PetCore at a newly deployed GameConfig", async function () {
        const { petCore, gameLogic, config } = await deployV2();
        const [deployer, addr1] = await viem.getWalletClients();

        const freshConfig = await viem.deployContract("GameConfig", [deployer.account.address]);
        assert.notEqual(freshConfig.address.toLowerCase(), config.address.toLowerCase());

        await gameLogic.write.setGameConfig([freshConfig.address], { account: deployer.account });
        await petCore.write.setGameConfig([freshConfig.address], { account: deployer.account });

        assert.equal((await gameLogic.read.gameConfig()).toLowerCase(), freshConfig.address.toLowerCase());
        assert.equal((await petCore.read.gameConfig()).toLowerCase(), freshConfig.address.toLowerCase());

        try {
            await gameLogic.write.setGameConfig([freshConfig.address], { account: addr1.account });
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert.equal(decodeRevertReason(error), "Ownable: caller is not the owner");
        }

        try {
            await gameLogic.write.setGameConfig(
                ["0x0000000000000000000000000000000000000000"],
                { account: deployer.account }
            );
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert.equal(decodeRevertReason(error), "Zero address");
        }
    });

    it("Should breed using Pyth Entropy with generation and lineage tracking", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const testClient   = await viem.getTestClient();
        const [, addr1] = await viem.getWalletClients();

        // Both parents must be owned by the same caller (plan §4.1)
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "ParentA");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "ParentB");

        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });

        const breedFee = await config.read.breedFee();
        const reqHash = await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Offspring", ANY_STUD_FEE],
            { account: addr1.account, value: breedFee }
        );
        const reqReceipt = await publicClient.waitForTransactionReceipt({ hash: reqHash });
        const reqLogs = parseEventLogs({
            abi: gameLogic.abi,
            logs: reqReceipt.logs,
            eventName: "BreedRandomnessRequested",
            strict: false
        });
        const requestId = reqLogs[0].args.requestId;
        assert(requestId != null);

        // Step 2: entropy fulfills (just stores the randomness)
        await revealEntropy(entropy, requestId, addr1.account);

        // Pet is NOT yet minted — need to call settleBreed
        assert.equal(await petCore.read.totalPets(), 2n);

        // Step 3: settle breeds the offspring
        await gameLogic.write.settleBreed([requestId], { account: addr1.account });

        assert.equal(await petCore.read.totalPets(), 3n);
        assert.equal(await petCore.read.balanceOf([addr1.account.address]), 3n); // 2 parents + offspring

        // Offspring has generation 1 and correct parent IDs
        const [generation, breedCount, parent1Id, parent2Id] = await petCore.read.getBreedInfo([3n]);
        assert.equal(generation, 1);
        assert.equal(breedCount, 0);
        assert.equal(parent1Id, 1n);
        assert.equal(parent2Id, 2n);

        // Parents have their breedCount incremented and breed cooldown set
        const [, pBreed1] = await petCore.read.getBreedInfo([1n]);
        const [, pBreed2] = await petCore.read.getBreedInfo([2n]);
        assert.equal(pBreed1, 1);
        assert.equal(pBreed2, 1);

        // Parents battle cooldown (readyTime) is unaffected; breed cooldown (breedReadyAt) is set
        assert.equal(await petCore.read.isBreedReady([1n]), false);
        assert.equal(await petCore.read.isBreedReady([2n]), false);
        // Battle readiness may or may not be set depending on other calls — just check it exists
        const p1Info = await petCore.read.getPet([1n]);
        assert(p1Info.breedReadyAt > 0n, "breed cooldown should be set");
    });

    it("Should reject breeding with insufficient fee", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const testClient = await viem.getTestClient();
        const [, addr1] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "ParentA");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "ParentB");

        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });

        const breedFee = await config.read.breedFee();

        try {
            await gameLogic.write.requestCreateFromDNA(
                [1n, 2n, "Offspring", ANY_STUD_FEE],
                { account: addr1.account, value: breedFee - 1n }
            );
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Insufficient breed/entropy fee"));
        }
    });

    it("Should cancel a pending breed request before fulfillment", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const testClient   = await viem.getTestClient();
        const [, addr1] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "ParentA");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "ParentB");

        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });

        const breedFee = await config.read.breedFee();
        const reqHash = await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Offspring", ANY_STUD_FEE],
            { account: addr1.account, value: breedFee }
        );
        const reqReceipt = await publicClient.waitForTransactionReceipt({ hash: reqHash });
        const reqLogs = parseEventLogs({
            abi: gameLogic.abi,
            logs: reqReceipt.logs,
            eventName: "BreedRandomnessRequested",
            strict: false
        });
        const requestId = reqLogs[0].args.requestId;

        // Parents are locked
        assert.equal(await gameLogic.read.petBreedRequestId([1n]), requestId);

        // Cancel frees the lock
        await passCancelDelay(gameLogic);
        await gameLogic.write.cancelBreed([requestId], { account: addr1.account });
        assert.equal(await gameLogic.read.petBreedRequestId([1n]), 0n);

        // Can re-request immediately
        const reqHash2 = await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Retry", ANY_STUD_FEE],
            { account: addr1.account, value: breedFee }
        );
        const rec2 = await publicClient.waitForTransactionReceipt({ hash: reqHash2 });
        assert.equal(rec2.status, "success");
    });

    it("Should train a pet: pay the flat fee, receive XP, trigger train cooldown", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const testClient = await viem.getTestClient();
        const [deployer, addr1] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Trainee");

        // One price whatever the level, so a higher on-chain level costs no more (3.0.0).
        await petCore.write.addXp([1n, 100], { account: deployer.account });
        assert.equal((await petCore.read.getPet([1n])).level, 2);
        const trainFee = await config.read.trainFee();

        // Should be train-ready immediately
        assert.equal(await petCore.read.isTrainReady([1n]), true);

        await gameLogic.write.train([1n], { account: addr1.account, value: trainFee });

        const after = await petCore.read.getPet([1n]);
        // trainXp = 100; at level 2 the threshold is 200, so the XP is held toward level 3.
        assert.equal(after.level, 2);
        assert.equal(after.xp, 100);

        // Train cooldown must now be active
        assert.equal(await petCore.read.isTrainReady([1n]), false);

        // After cooldown passes it resets
        const trainCooldown = await config.read.trainCooldown();
        await testClient.increaseTime({ seconds: Number(trainCooldown) + 1 });
        await testClient.mine({ blocks: 1 });
        assert.equal(await petCore.read.isTrainReady([1n]), true);
    });

    it("Should reject train when fee is insufficient", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Trainee");

        try {
            await gameLogic.write.train([1n], { account: addr1.account, value: (await config.read.trainFee()) - 1n });
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Insufficient train fee"));
        }
    });

    it("Should reject train when train cooldown is active", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Trainee");

        const trainFee = await config.read.trainFee();

        await gameLogic.write.train([1n], { account: addr1.account, value: trainFee });

        try {
            await gameLogic.write.train([1n], { account: addr1.account, value: trainFee });
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Train cooldown active"));
        }
    });

    it("Should apply newborn cooldown to bred offspring (not battle cooldown)", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const testClient   = await viem.getTestClient();
        const [, addr1] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "ParentA");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "ParentB");

        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });

        const breedFee = await config.read.breedFee();
        const reqHash = await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "NewbornPet", ANY_STUD_FEE],
            { account: addr1.account, value: breedFee }
        );
        const reqReceipt = await publicClient.waitForTransactionReceipt({ hash: reqHash });
        const reqLogs = parseEventLogs({
            abi: gameLogic.abi,
            logs: reqReceipt.logs,
            eventName: "BreedRandomnessRequested",
            strict: false
        });
        const requestId = reqLogs[0].args.requestId;
        await revealEntropy(entropy, requestId, addr1.account);
        await gameLogic.write.settleBreed([requestId], { account: addr1.account });

        // Offspring is pet 3
        const newborn = await petCore.read.getPet([3n]);
        const newbornCooldown = await config.read.newbornCooldown();  // 60s

        // A starter mints with readyTime 0 (battles no longer set it, §L Phase 6), so a
        // newborn's cooldown is visible as a readyTime in the future at all.
        assert(
            newborn.readyTime > BigInt(Math.floor(Date.now() / 1000)),
            "Newborn should carry the newborn cooldown"
        );
        // Pet is not ready for battle immediately. The backend honours this through the
        // indexed pet_roster.ready_at, so newborns stay barred from backend battles too.
        assert.equal(await petCore.read.isReady([3n]), false);

        // After newborn cooldown elapses, pet becomes battle-ready
        await testClient.increaseTime({ seconds: Number(newbornCooldown) + 1 });
        await testClient.mine({ blocks: 1 });
        assert.equal(await petCore.read.isReady([3n]), true);
    });

    it("Should reject breed that would exceed the generation cap", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const testClient   = await viem.getTestClient();
        const [deployer, addr1] = await viem.getWalletClients();

        // Lower the cap to 1 so a gen-1 pet can't breed further (would produce gen-2 > cap=1)
        await config.write.setGenerationCap([1], { account: deployer.account });

        // Mint two gen-0 parents
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Alpha");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Beta");

        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });

        const breedFee = await config.read.breedFee();

        // First breed: gen-0 + gen-0 → gen-1 (ok, gen-1 == cap)
        const req1Hash = await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "GenOne", ANY_STUD_FEE],
            { account: addr1.account, value: breedFee }
        );
        const req1Receipt = await publicClient.waitForTransactionReceipt({ hash: req1Hash });
        const req1Logs = parseEventLogs({
            abi: gameLogic.abi,
            logs: req1Receipt.logs,
            eventName: "BreedRandomnessRequested",
            strict: false
        });
        const req1Id = req1Logs[0].args.requestId;
        await revealEntropy(entropy, req1Id, addr1.account);
        await gameLogic.write.settleBreed([req1Id], { account: addr1.account });
        // Pet 3 is now generation 1

        // Wait for parent breed cooldowns to pass
        await testClient.increaseTime({ seconds: 100 });
        await testClient.mine({ blocks: 1 });

        // Mint a fresh gen-0 pet for the second breed attempt
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Gamma");
        // Pet 4 is gen-0

        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });

        // Second breed: gen-1 + gen-0 → would be gen-2, exceeds cap=1. Refused when it is
        // requested, before any fee is taken or either parent is locked.
        try {
            await gameLogic.write.requestCreateFromDNA(
                [3n, 4n, "GenTwo", ANY_STUD_FEE],
                { account: addr1.account, value: breedFee }
            );
            assert.fail("Expected revert for generation cap");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Generation cap reached"));
        }
        assert.equal(await gameLogic.read.petBreedRequestId([3n]), 0n);
        assert.equal(await gameLogic.read.petBreedRequestId([4n]), 0n);
    });

    it("Should reject breeding when caller does not own the second parent and pets are not married", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const testClient = await viem.getTestClient();
        const [, addr1, addr2] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Mine");
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "Theirs"); // addr2 owns pet 2

        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });

        const breedFee = await config.read.breedFee();
        try {
            await gameLogic.write.requestCreateFromDNA(
                [1n, 2n, "Offspring", ANY_STUD_FEE],
                { account: addr1.account, value: breedFee }
            );
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Pets are not married"));
        }
    });

    it("Should reject breeding a pet with its own offspring (incest guard)", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const testClient   = await viem.getTestClient();
        const [, addr1] = await viem.getWalletClients();

        // Breed pet 1 + pet 2 → pet 3 (gen-1)
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Parent1");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Parent2");

        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });

        const breedFee = await config.read.breedFee();
        const reqHash = await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Child", ANY_STUD_FEE],
            { account: addr1.account, value: breedFee }
        );
        const reqReceipt = await publicClient.waitForTransactionReceipt({ hash: reqHash });
        const reqLogs = parseEventLogs({
            abi: gameLogic.abi,
            logs: reqReceipt.logs,
            eventName: "BreedRandomnessRequested",
            strict: false
        });
        const requestId = reqLogs[0].args.requestId;
        await revealEntropy(entropy, requestId, addr1.account);
        await gameLogic.write.settleBreed([requestId], { account: addr1.account });
        // Pet 3 is child of pet 1

        // Wait for parent breed cooldowns (breedCooldownBase << 0 = 3600s for breedCount 0)
        await testClient.increaseTime({ seconds: 3601 });
        await testClient.mine({ blocks: 1 });

        // Attempt to breed parent (pet 1) with its offspring (pet 3) — should be rejected
        try {
            await gameLogic.write.requestCreateFromDNA(
                [1n, 3n, "Incest", ANY_STUD_FEE],
                { account: addr1.account, value: breedFee }
            );
            assert.fail("Expected incest guard revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Incest"));
        }
    });

    it("Should stop granting XP once pet reaches maxLevel", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1] = await viem.getWalletClients();

        // Set maxLevel = 2 so a level-1 pet is one level-up away from cap
        await config.write.setMaxLevel([2], { account: deployer.account });

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Capped");
        // Pet starts at level 1 — grant enough XP to hit maxLevel
        await petCore.write.addXp([1n, 100n], { account: deployer.account }); // level-up threshold = 100*1
        const atCap = await petCore.read.getPet([1n]);
        assert.equal(atCap.level, 2, "Should have levelled to cap");

        // Additional XP when already at cap should be silently dropped
        await petCore.write.addXp([1n, 200n], { account: deployer.account });
        const still = await petCore.read.getPet([1n]);
        assert.equal(still.level, 2, "Level must not exceed maxLevel");
        assert.equal(still.xp, 0, "XP should not accumulate past cap");
    });

    it("Should give a starter a species from the roster", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1] = await viem.getWalletClients();

        // All 120 drawn species start on the roster.
        assert.equal(await config.read.speciesRoster(), (1n << 120n) - 1n);
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Anyone");
        assert((await petCore.read.getPet([1n])).speciesId < 120);

        // With one species left on the roster, every starter is that species.
        await config.write.setSpeciesRoster([1n << 77n], { account: deployer.account });
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Only");
        assert.equal((await petCore.read.getPet([2n])).speciesId, 77);
    });

    it("Should expose the default skill balance values", async function () {
        // getSkillConfig() went with CombatSim (it returned that contract's struct). The
        // individual tunables remain, so the defaults are still pinned here.
        const { config } = await deployV2();

        assert.equal(await config.read.tankHpMult(), 120);
        assert.equal(await config.read.shellDefMult(), 125);
        assert.equal(await config.read.swiftCritBonus(), 50);
        assert.equal(await config.read.cunningCritCap(), 4000);
        assert.equal(await config.read.furyDmgMult(), 130);
        assert.equal(await config.read.furyHpThreshold(), 3000);
        assert.equal(await config.read.sageMdefMult(), 125);
        assert.equal(await config.read.bloodlustBps(), 150);
    });

    const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

    it("Should propose and accept a marriage between cross-owner pets", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1, addr2] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Alice"); // pet 1
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "Bob");   // pet 2

        await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
        const [propPetIdB, propProposer] = await petCore.read.marriageProposal([1n]);
        assert.equal(propPetIdB, 2n);
        assert.equal(propProposer.toLowerCase(), addr1.account.address.toLowerCase());

        await petCore.write.acceptMarriage([1n, 2n], { account: addr2.account });

        const [spouseA, ownerSnapshotA] = await petCore.read.marriageOf([1n]);
        const [spouseB, ownerSnapshotB] = await petCore.read.marriageOf([2n]);
        assert.equal(spouseA, 2n);
        assert.equal(spouseB, 1n);
        assert.equal(ownerSnapshotA.toLowerCase(), addr1.account.address.toLowerCase());
        assert.equal(ownerSnapshotB.toLowerCase(), addr2.account.address.toLowerCase());
        assert.equal(await petCore.read.isMarriageValid([1n, 2n]), true);

        const [, propAfterProposer] = await petCore.read.marriageProposal([1n]);
        assert.equal(propAfterProposer, ZERO_ADDRESS, "proposal should be cleared after acceptance");
    });

    it("Should reject proposeMarriage when both pets share the same owner", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "B");

        try {
            await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Same owner doesn't need marriage"));
        }
    });

    it("Should allow the proposer to cancel a pending marriage proposal", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1, addr2] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "B");

        await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
        await petCore.write.cancelProposal([1n], { account: addr1.account });

        const [, propProposer] = await petCore.read.marriageProposal([1n]);
        assert.equal(propProposer, ZERO_ADDRESS);

        try {
            await petCore.write.acceptMarriage([1n, 2n], { account: addr2.account });
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("No matching proposal"));
        }
    });

    it("Should reject acceptMarriage if the proposer transferred away petIdA (propose-then-sell guard)", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1, addr2, addr3] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "B");

        await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });

        await petCore.write.transferFrom(
            [addr1.account.address, addr3.account.address, 1n],
            { account: addr1.account }
        );

        try {
            await petCore.write.acceptMarriage([1n, 2n], { account: addr2.account });
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Proposer no longer owns petIdA"));
        }
    });

    it("Should reject proposeMarriage between a pet and its own parent/child (incest guard)", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const testClient   = await viem.getTestClient();
        const [, addr1, addr2] = await viem.getWalletClients();

        // Breed pet 1 + pet 2 (both owned by addr1) -> pet 3 (child)
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Parent1");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Parent2");

        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });

        const breedFee = await config.read.breedFee();
        const reqHash = await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Child", ANY_STUD_FEE],
            { account: addr1.account, value: breedFee }
        );
        const reqReceipt = await publicClient.waitForTransactionReceipt({ hash: reqHash });
        const reqLogs = parseEventLogs({
            abi: gameLogic.abi,
            logs: reqReceipt.logs,
            eventName: "BreedRandomnessRequested",
            strict: false
        });
        const requestId = reqLogs[0].args.requestId;
        await revealEntropy(entropy, requestId, addr1.account);
        await gameLogic.write.settleBreed([requestId], { account: addr1.account });
        // Pet 3 is child of pet 1

        // Transfer the child to addr2 so parent (pet 1) and child (pet 3) have different owners
        await petCore.write.transferFrom(
            [addr1.account.address, addr2.account.address, 3n],
            { account: addr1.account }
        );

        try {
            await petCore.write.proposeMarriage([1n, 3n], { account: addr1.account });
            assert.fail("Expected incest guard revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Incest"));
        }
    });

    it("Should divorce a marriage and apply marriageCooldown to both pets", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1, addr2] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "B");

        await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
        await petCore.write.acceptMarriage([1n, 2n], { account: addr2.account });

        await petCore.write.divorce([1n], { account: addr1.account });

        const [spouseAAfter] = await petCore.read.marriageOf([1n]);
        const [spouseBAfter] = await petCore.read.marriageOf([2n]);
        assert.equal(spouseAAfter, 0n);
        assert.equal(spouseBAfter, 0n);

        const until1 = await petCore.read.marriageCooldownUntil([1n]);
        const until2 = await petCore.read.marriageCooldownUntil([2n]);
        assert(until1 > 0n && until2 > 0n, "marriageCooldownUntil should be set for both pets");

        // Re-proposing immediately should fail due to the active cooldown
        try {
            await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("marriage cooldown active"));
        }
    });

    it("Should clear a stale marriage after a transfer, with the cooldown only on the pet that moved", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1, addr2, addr3] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "B");

        await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
        await petCore.write.acceptMarriage([1n, 2n], { account: addr2.account });

        // addr1 transfers pet 1 away, invalidating consent for the marriage
        await petCore.write.transferFrom(
            [addr1.account.address, addr3.account.address, 1n],
            { account: addr1.account }
        );

        assert.equal(await petCore.read.isMarriageValid([1n, 2n]), false);

        await petCore.write.clearStaleMarriage([1n, 2n], { account: addr3.account }); // permissionless

        const [spouseAAfter] = await petCore.read.marriageOf([1n]);
        const [spouseBAfter] = await petCore.read.marriageOf([2n]);
        assert.equal(spouseAAfter, 0n);
        assert.equal(spouseBAfter, 0n);
        // L-7: the pet that changed hands took the cooldown a divorce would give it, so a sale
        // cannot be used to skip one. The other owner did nothing, so pet 2 takes none.
        assert(await petCore.read.marriageCooldownUntil([1n]) > 0n, "the moved pet takes the cooldown");
        assert.equal(await petCore.read.marriageCooldownUntil([2n]), 0n);
    });

    it("Should auto-clear a transfer-invalidated marriage when the new owner re-proposes", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1, addr2, addr3] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A"); // pet 1
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "B"); // pet 2

        await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
        await petCore.write.acceptMarriage([1n, 2n], { account: addr2.account });

        // addr1 sells pet 1 to addr3 — the marriage is now stale (leftover spouseId on both).
        await petCore.write.transferFrom(
            [addr1.account.address, addr3.account.address, 1n],
            { account: addr1.account }
        );

        // Pet 1 took the marriage cooldown when it changed hands (L-7), so its new owner waits.
        await rejectsWith(petCore.write.proposeMarriage([1n, 2n], { account: addr3.account }), "petIdA marriage cooldown active");
        const testClient = await viem.getTestClient();
        await testClient.increaseTime({ seconds: Number(await config.read.marriageCooldown()) + 1 });
        await testClient.mine({ blocks: 1 });

        // Then they can re-propose without first calling clearStaleMarriage: proposeMarriage
        // dissolves the stale record automatically, then records the fresh proposal.
        await petCore.write.proposeMarriage([1n, 2n], { account: addr3.account });
        await petCore.write.acceptMarriage([1n, 2n], { account: addr2.account });

        assert.equal(await petCore.read.isMarriageValid([1n, 2n]), true);
        const [spouseA, snapA] = await petCore.read.marriageOf([1n]);
        assert.equal(spouseA, 2n);
        assert.equal(snapA.toLowerCase(), addr3.account.address.toLowerCase());
    });

    it("Should let the current owner overwrite a stale pending proposal from a prior owner", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1, addr2, addr3] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A"); // pet 1
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "B"); // pet 2

        // addr1 proposes, then sells pet 1 to addr3 (proposal still keyed to pet 1).
        await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
        await petCore.write.transferFrom(
            [addr1.account.address, addr3.account.address, 1n],
            { account: addr1.account }
        );

        // The prior owner's proposal is stale; the new owner can overwrite it.
        await petCore.write.proposeMarriage([1n, 2n], { account: addr3.account });
        const [, proposer] = await petCore.read.marriageProposal([1n]);
        assert.equal(proposer.toLowerCase(), addr3.account.address.toLowerCase());
    });

    it("Should breed cross-owner via an accepted marriage, paying breedFee + studFee", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const testClient   = await viem.getTestClient();
        const [, addr1, addr2] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Alice"); // pet 1
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "Bob");   // pet 2

        await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
        await petCore.write.acceptMarriage([1n, 2n], { account: addr2.account });

        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });

        const breedFee = await config.read.breedFee();
        const studFee  = await config.read.studFee();

        const reqHash = await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Offspring", ANY_STUD_FEE],
            { account: addr1.account, value: breedFee + studFee }
        );
        const reqReceipt = await publicClient.waitForTransactionReceipt({ hash: reqHash });
        const reqLogs = parseEventLogs({
            abi: gameLogic.abi,
            logs: reqReceipt.logs,
            eventName: "BreedRandomnessRequested",
            strict: false
        });
        const requestId = reqLogs[0].args.requestId;

        await revealEntropy(entropy, requestId, addr1.account);

        const settleHash = await gameLogic.write.settleBreed([requestId], { account: addr1.account });
        const settleReceipt = await publicClient.waitForTransactionReceipt({ hash: settleHash });
        const settleLogs = parseEventLogs({
            abi: gameLogic.abi,
            logs: settleReceipt.logs,
            eventName: "BreedSettled",
            strict: false
        });
        assert.equal(settleLogs[0].args.childId, 3n);
        assert.equal(
            (settleLogs[0].args.studFeePaidTo as string).toLowerCase(),
            addr2.account.address.toLowerCase()
        );

        // Child mints to the caller (addr1), regardless of which parent it came from
        assert.equal(
            (await petCore.read.ownerOf([3n])).toLowerCase(),
            addr1.account.address.toLowerCase()
        );

        // Stud fee is credited to the other parent's owner as a pull payment
        assert.equal(await gameLogic.read.pendingStudFees([addr2.account.address]), studFee);
    });

    it("Should reject a cross-owner breed when msg.value does not cover breedFee + studFee", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const testClient = await viem.getTestClient();
        const [, addr1, addr2] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Alice");
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "Bob");

        await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
        await petCore.write.acceptMarriage([1n, 2n], { account: addr2.account });

        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });

        const breedFee = await config.read.breedFee();

        try {
            await gameLogic.write.requestCreateFromDNA(
                [1n, 2n, "Offspring", ANY_STUD_FEE],
                { account: addr1.account, value: breedFee } // missing studFee
            );
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Insufficient breed/stud/entropy fee"));
        }
    });

    it("Should refund the escrowed stud fee when a cross-owner breed request is cancelled", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const testClient   = await viem.getTestClient();
        const [, addr1, addr2] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Alice");
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "Bob");

        await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
        await petCore.write.acceptMarriage([1n, 2n], { account: addr2.account });

        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });

        const breedFee = await config.read.breedFee();
        const studFee  = await config.read.studFee();

        const reqHash = await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Offspring", ANY_STUD_FEE],
            { account: addr1.account, value: breedFee + studFee }
        );
        const reqReceipt = await publicClient.waitForTransactionReceipt({ hash: reqHash });
        const reqLogs = parseEventLogs({
            abi: gameLogic.abi,
            logs: reqReceipt.logs,
            eventName: "BreedRandomnessRequested",
            strict: false
        });
        const requestId = reqLogs[0].args.requestId;

        await passCancelDelay(gameLogic);
        const contractBalanceBefore = await publicClient.getBalance({ address: gameLogic.address });

        await gameLogic.write.cancelBreed([requestId], { account: addr1.account });

        const contractBalanceAfter = await publicClient.getBalance({ address: gameLogic.address });
        assert.equal(contractBalanceBefore - contractBalanceAfter, studFee + breedFee, "breed and stud fees both refunded");

        // No breed, no stud fee — nothing credited to the other owner
        assert.equal(await gameLogic.read.pendingStudFees([addr2.account.address]), 0n);

        // Parents are freed and can be re-requested
        assert.equal(await gameLogic.read.petBreedRequestId([1n]), 0n);
        assert.equal(await gameLogic.read.petBreedRequestId([2n]), 0n);
    });

    it("Should let an owner withdraw credited stud fees via withdrawStudFees", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const testClient   = await viem.getTestClient();
        const [, addr1, addr2] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Alice");
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "Bob");

        await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
        await petCore.write.acceptMarriage([1n, 2n], { account: addr2.account });

        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });

        const breedFee = await config.read.breedFee();
        const studFee  = await config.read.studFee();

        const reqHash = await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Offspring", ANY_STUD_FEE],
            { account: addr1.account, value: breedFee + studFee }
        );
        const reqReceipt = await publicClient.waitForTransactionReceipt({ hash: reqHash });
        const reqLogs = parseEventLogs({
            abi: gameLogic.abi,
            logs: reqReceipt.logs,
            eventName: "BreedRandomnessRequested",
            strict: false
        });
        const requestId = reqLogs[0].args.requestId;

        await revealEntropy(entropy, requestId, addr1.account);
        await gameLogic.write.settleBreed([requestId], { account: addr1.account });

        assert.equal(await gameLogic.read.pendingStudFees([addr2.account.address]), studFee);

        const contractBalanceBefore = await publicClient.getBalance({ address: gameLogic.address });

        await gameLogic.write.withdrawStudFees({ account: addr2.account });

        const contractBalanceAfter = await publicClient.getBalance({ address: gameLogic.address });
        assert.equal(contractBalanceBefore - contractBalanceAfter, studFee);
        assert.equal(await gameLogic.read.pendingStudFees([addr2.account.address]), 0n);
    });

    it("Should reject withdrawStudFees when nothing is owed", async function () {
        const { gameLogic } = await deployV2();
        const [, addr1] = await viem.getWalletClients();

        try {
            await gameLogic.write.withdrawStudFees({ account: addr1.account });
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert.equal(decodeRevertReason(error), "No stud fees to withdraw");
        }
    });

    // ─── business logic review findings (Phase 0) ─────────────────────────────

    // Two pets of different owners, married and past the marriage lockout, ready to breed.
    async function marriedPair(petCore: any, gameLogic: any, entropy: any, config: any, a: any, b: any) {
        const testClient = await viem.getTestClient();
        await mintStarter(petCore, gameLogic, entropy, config, a, "Alice"); // pet 1
        await mintStarter(petCore, gameLogic, entropy, config, b, "Bob");   // pet 2
        await petCore.write.proposeMarriage([1n, 2n], { account: a.account });
        await petCore.write.acceptMarriage([1n, 2n], { account: b.account });
        await testClient.increaseTime({ seconds: 30 });
        await testClient.mine({ blocks: 1 });
    }

    // Sends a request and returns the request id from the event it emits.
    async function requestIdOf(gameLogic: any, hash: `0x${string}`, eventName: string): Promise<bigint> {
        const publicClient = await viem.getPublicClient();
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        return parseEventLogs({ abi: gameLogic.abi, logs: receipt.logs, eventName, strict: false })[0].args.requestId;
    }

    it("Should keep escrowed stud and mint fees out of the owner's withdrawal", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const [deployer, addr1, addr2, addr3] = await viem.getWalletClients();
        await marriedPair(petCore, gameLogic, entropy, config, addr1, addr2);

        const breedFee    = await config.read.breedFee();
        const studFee     = await config.read.studFee();
        const baseMintFee = await config.read.baseMintFee();
        const entropyFee  = await entropy.read.getFeeV2();

        // A cross-owner breed holds its breed and stud fees, and a pending mint its mint fee,
        // until each settles or is cancelled.
        const breedId = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Offspring", ANY_STUD_FEE], { account: addr1.account, value: breedFee + studFee + entropyFee }
        ), "BreedRandomnessRequested");
        const mintId = await requestIdOf(gameLogic, await gameLogic.write.requestMintStarter(
            ["Waiting"], { account: addr3.account, value: baseMintFee + entropyFee }
        ), "MintRequested");

        // The game has earned the two settled mint fees and nothing else: the breed fee is held too.
        assert.equal(await gameLogic.read.withdrawableRevenue(), 2n * baseMintFee, "the breed fee is held until the breed settles");
        const before = await publicClient.getBalance({ address: gameLogic.address });
        await gameLogic.write.withdraw({ account: deployer.account });
        const after = await publicClient.getBalance({ address: gameLogic.address });
        assert.equal(before - after, 2n * baseMintFee);
        assert.equal(await gameLogic.read.withdrawableRevenue(), 0n);

        // Both players can still have their money back.
        await passCancelDelay(gameLogic);
        await gameLogic.write.cancelBreed([breedId], { account: addr1.account });
        await gameLogic.write.cancelMint([mintId], { account: addr3.account });
        assert.equal(await publicClient.getBalance({ address: gameLogic.address }), 0n);
    });

    it("Should keep stud fees credited to another owner out of the owner's withdrawal", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const [deployer, addr1, addr2] = await viem.getWalletClients();
        await marriedPair(petCore, gameLogic, entropy, config, addr1, addr2);

        const breedFee   = await config.read.breedFee();
        const studFee    = await config.read.studFee();
        const entropyFee = await entropy.read.getFeeV2();

        const breedId = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Offspring", ANY_STUD_FEE], { account: addr1.account, value: breedFee + studFee + entropyFee }
        ), "BreedRandomnessRequested");
        await revealEntropy(entropy, breedId, addr1.account);
        await gameLogic.write.settleBreed([breedId], { account: addr1.account });

        await gameLogic.write.withdraw({ account: deployer.account });

        // What remains is exactly the stud fee, and its owner can take it.
        assert.equal(await publicClient.getBalance({ address: gameLogic.address }), studFee);
        await gameLogic.write.withdrawStudFees({ account: addr2.account });
        assert.equal(await publicClient.getBalance({ address: gameLogic.address }), 0n);
    });

    it("Should count pending mints in the rising mint price", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1] = await viem.getWalletClients();
        const wallet = addr1.account.address;

        const base       = await config.read.baseMintFee();
        const entropyFee = await entropy.read.getFeeV2();
        assert.equal(await gameLogic.read.mintFeeFor([wallet]), base);

        const first = await requestIdOf(gameLogic, await gameLogic.write.requestMintStarter(
            ["First"], { account: addr1.account, value: base + entropyFee }
        ), "MintRequested");

        // The first mint is still pending, so the next one already costs twice the base.
        assert.equal(await gameLogic.read.mintFeeFor([wallet]), 2n * base);
        try {
            await gameLogic.write.requestMintStarter(["Second"], { account: addr1.account, value: base + entropyFee });
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert((error as Error).message.includes("Insufficient mint/entropy fee"));
        }
        const second = await requestIdOf(gameLogic, await gameLogic.write.requestMintStarter(
            ["Second"], { account: addr1.account, value: 2n * base + entropyFee }
        ), "MintRequested");
        assert.equal(await gameLogic.read.mintFeeFor([wallet]), 3n * base);

        // A settled mint counts the same as a pending one, so settling keeps the price.
        await revealEntropy(entropy, first, addr1.account);
        await gameLogic.write.settleMint([first], { account: addr1.account });
        assert.equal(await petCore.read.walletMintCount([wallet]), 1n);
        assert.equal(await gameLogic.read.mintFeeFor([wallet]), 3n * base);

        // A cancelled mint gives its place back.
        await passCancelDelay(gameLogic);
        await gameLogic.write.cancelMint([second], { account: addr1.account });
        assert.equal(await gameLogic.read.pendingMintCount([wallet]), 0n);
        assert.equal(await gameLogic.read.mintFeeFor([wallet]), 2n * base);
    });

    // ─── audit fixes (GameLogic 2.2.0, PetCore 2.1.0) ─────────────────────────

    async function rejectsWith(promise: Promise<unknown>, text: string) {
        try {
            await promise;
        } catch (error: unknown) {
            const message = (error as Error).message;
            assert(message.includes(text), `Expected a revert with "${text}", got: ${message}`);
            return;
        }
        assert.fail(`Expected a revert with "${text}"`);
    }

    async function eventsOf(contract: any, hash: `0x${string}`, eventName: string) {
        const publicClient = await viem.getPublicClient();
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        return parseEventLogs({ abi: contract.abi, logs: receipt.logs, eventName, strict: false }) as any[];
    }

    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

    it("Should settle a breed under the generation cap it was requested under", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1, addr2, keeper] = await viem.getWalletClients();
        const breedFee   = await config.read.breedFee();
        const studFee    = await config.read.studFee();
        const entropyFee = await entropy.read.getFeeV2();

        // Pet 3 is generation 1, so a child of it is generation 2.
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A"); // pet 1
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "B"); // pet 2
        const first = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "GenOne", ANY_STUD_FEE], { account: addr1.account, value: breedFee + entropyFee }
        ), "BreedRandomnessRequested");
        await revealEntropy(entropy, first, addr1.account);
        await gameLogic.write.settleBreed([first], { account: addr1.account }); // pet 3
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "D"); // pet 4
        await petCore.write.proposeMarriage([3n, 4n], { account: addr1.account });
        await petCore.write.acceptMarriage([3n, 4n], { account: addr2.account });

        const id = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [3n, 4n, "GenTwo", ANY_STUD_FEE], { account: addr1.account, value: breedFee + studFee + entropyFee }
        ), "BreedRandomnessRequested");

        // L-1: the cap is checked when the breed is paid for, and a later change applies to
        // later requests only. Settle used to abandon this breed.
        await config.write.setGenerationCap([1], { account: deployer.account });
        await revealEntropy(entropy, id, addr1.account);
        const settled = await eventsOf(gameLogic, await gameLogic.write.settleBreed([id], { account: keeper.account }), "BreedSettled");
        assert.equal(settled.length, 1);
        assert.equal((await petCore.read.getPet([settled[0].args.childId])).generation, 2);
        assert.equal(await gameLogic.read.pendingStudFees([addr2.account.address]), studFee);
    });

    it("Should let the contract owner cancel a fulfilled breed that a player cannot", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1] = await viem.getWalletClients();
        const breedFee   = await config.read.breedFee();
        const entropyFee = await entropy.read.getFeeV2();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "B");
        const id = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Kit", ANY_STUD_FEE], { account: addr1.account, value: breedFee + entropyFee }
        ), "BreedRandomnessRequested");
        await revealEntropy(entropy, id, addr1.account);

        // A player reading the revealed randomness must not be able to drop a bad result.
        await passCancelDelay(gameLogic);
        await rejectsWith(gameLogic.write.cancelBreed([id], { account: addr1.account }), "Already fulfilled - settle it");

        // M-5: nor may the owner, until a week has passed. Anyone can settle a fulfilled breed,
        // so the owner's cancel is only a rescue for one that cannot settle.
        await rejectsWith(
            gameLogic.write.cancelBreed([id], { account: deployer.account }),
            "Fulfilled: settle it or wait for the rescue delay",
        );
        await passRescueDelay(gameLogic);

        const cancelled = await eventsOf(gameLogic, await gameLogic.write.cancelBreed([id], { account: deployer.account }), "BreedCancelled");
        assert(same(cancelled[0].args.cancelledBy, deployer.account.address));
        assert.equal(await gameLogic.read.petBreedRequestId([1n]), 0n);
        assert.equal(await gameLogic.read.petBreedRequestId([2n]), 0n);
    });

    it("Should make a player wait CANCEL_DELAY before cancelling, but not the contract owner", async function () {
        const { gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1] = await viem.getWalletClients();
        const base       = await config.read.baseMintFee();
        const entropyFee = await entropy.read.getFeeV2();

        const id = await requestIdOf(gameLogic, await gameLogic.write.requestMintStarter(
            ["Early"], { account: addr1.account, value: base + entropyFee }
        ), "MintRequested");

        // Cancelling at once would let a player cancel ahead of a reveal they saw coming.
        await rejectsWith(gameLogic.write.cancelMint([id], { account: addr1.account }), "Too early to cancel");

        const cancelled = await eventsOf(gameLogic, await gameLogic.write.cancelMint([id], { account: deployer.account }), "MintCancelled");
        assert.equal(cancelled[0].args.requestId, id);
        assert(same(cancelled[0].args.cancelledBy, deployer.account.address));
        assert.equal(await gameLogic.read.pendingMintCount([addr1.account.address]), 0n);
    });

    it("Should let the other parent's owner cancel a stuck cross-owner breed", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const [, addr1, addr2, addr3] = await viem.getWalletClients();
        await marriedPair(petCore, gameLogic, entropy, config, addr1, addr2);
        const breedFee   = await config.read.breedFee();
        const studFee    = await config.read.studFee();
        const entropyFee = await entropy.read.getFeeV2();

        const id = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Offspring", ANY_STUD_FEE], { account: addr1.account, value: breedFee + studFee + entropyFee }
        ), "BreedRandomnessRequested");

        await rejectsWith(gameLogic.write.cancelBreed([id], { account: addr2.account }), "Too early to cancel");
        await passCancelDelay(gameLogic);
        await rejectsWith(gameLogic.write.cancelBreed([id], { account: addr3.account }), "Not a party to this request");

        const before = await publicClient.getBalance({ address: gameLogic.address });
        const cancelled = await eventsOf(gameLogic, await gameLogic.write.cancelBreed([id], { account: addr2.account }), "BreedCancelled");
        assert(same(cancelled[0].args.cancelledBy, addr2.account.address));
        // The requester's escrowed breed and stud fees go back to the requester.
        assert.equal(before - await publicClient.getBalance({ address: gameLogic.address }), studFee + breedFee);
        assert.equal(await gameLogic.read.petBreedRequestId([2n]), 0n);
    });

    it("Should refuse to transfer a pet while a breed it is in is pending", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1, addr2] = await viem.getWalletClients();
        const breedFee   = await config.read.breedFee();
        const entropyFee = await entropy.read.getFeeV2();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "B");
        const id = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Kit", ANY_STUD_FEE], { account: addr1.account, value: breedFee + entropyFee }
        ), "BreedRandomnessRequested");

        // A buyer would get a pet bound to a breed they could not cancel, whose child went
        // to the seller while their pet took the cooldown.
        for (const petId of [1n, 2n]) {
            await rejectsWith(
                petCore.write.transferFrom([addr1.account.address, addr2.account.address, petId], { account: addr1.account }),
                "Breed pending for this pet",
            );
        }

        await revealEntropy(entropy, id, addr1.account);
        await gameLogic.write.settleBreed([id], { account: addr1.account });
        await petCore.write.transferFrom([addr1.account.address, addr2.account.address, 1n], { account: addr1.account });
        assert(same(await petCore.read.ownerOf([1n]), addr2.account.address));
    });

    it("Should refuse a request number still pending under another Pyth provider", async function () {
        const { gameLogic, entropy, config } = await deployV2();
        const testClient = await viem.getTestClient();
        const [, addr1, addr2, providerB] = await viem.getWalletClients();
        const base       = await config.read.baseMintFee();
        const entropyFee = await entropy.read.getFeeV2();
        const providerA  = await entropy.read.getDefaultProvider();

        const first = await requestIdOf(gameLogic, await gameLogic.write.requestMintStarter(
            ["First"], { account: addr1.account, value: base + entropyFee }
        ), "MintRequested");

        // Pyth changes its default provider (MockEntropy keeps it in slot 0), and the new one
        // numbers its requests from 1 as well.
        await testClient.setStorageAt({ address: entropy.address, index: 0, value: pad(providerB.account.address) });
        await rejectsWith(
            gameLogic.write.requestMintStarter(["Second"], { account: addr2.account, value: base + entropyFee }),
            "Request id in use",
        );

        // The first player's request was not written over, and settles from its own reveal.
        await entropy.write.mockReveal([providerA, first, TEST_RANDOMNESS]);
        await gameLogic.write.settleMint([first], { account: addr1.account });
    });

    it("Should ignore a reveal from a provider other than the one a request went to", async function () {
        const { gameLogic, entropy, config } = await deployV2();
        const testClient = await viem.getTestClient();
        const [deployer, addr1, addr2, providerB] = await viem.getWalletClients();
        const base       = await config.read.baseMintFee();
        const entropyFee = await entropy.read.getFeeV2();
        const providerA  = await entropy.read.getDefaultProvider();

        // A request to provider A that the owner cancels is still pending on Pyth's side.
        const stale = await requestIdOf(gameLogic, await gameLogic.write.requestMintStarter(
            ["Stale"], { account: addr1.account, value: base + entropyFee }
        ), "MintRequested");
        await gameLogic.write.cancelMint([stale], { account: deployer.account });

        await testClient.setStorageAt({ address: entropy.address, index: 0, value: pad(providerB.account.address) });
        const fresh = await requestIdOf(gameLogic, await gameLogic.write.requestMintStarter(
            ["Fresh"], { account: addr2.account, value: base + entropyFee }
        ), "MintRequested");
        assert.equal(fresh, stale, "the new provider reuses the number");

        // Provider A's late answer must not become the new request's randomness.
        await entropy.write.mockReveal([providerA, stale, TEST_RANDOMNESS]);
        await rejectsWith(gameLogic.write.settleMint([fresh], { account: addr2.account }), "Entropy not yet fulfilled");

        await entropy.write.mockReveal([providerB.account.address, fresh, TEST_RANDOMNESS]);
        await gameLogic.write.settleMint([fresh], { account: addr2.account });
    });

    it("Should still settle a breed with a pet at 255 breeds, on the capped cooldown", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const [deployer, addr1] = await viem.getWalletClients();
        const breedFee   = await config.read.breedFee();
        const entropyFee = await entropy.read.getFeeV2();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Elder");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Young");
        // The owner is an authorized caller, which is the quickest way to age a pet.
        for (let i = 0; i < 255; i++) {
            await petCore.write.incrementBreedCount([1n], { account: deployer.account });
        }
        assert.equal((await petCore.read.getPet([1n])).breedCount, 255);

        const id = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Late", ANY_STUD_FEE], { account: addr1.account, value: breedFee + entropyFee }
        ), "BreedRandomnessRequested");
        await revealEntropy(entropy, id, addr1.account);
        // This used to revert on the uint8 counter, and the cooldown shift wrapped to zero.
        const hash = await gameLogic.write.settleBreed([id], { account: addr1.account });
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        const block = await publicClient.getBlock({ blockNumber: receipt.blockNumber });

        const elder = await petCore.read.getPet([1n]);
        assert.equal(elder.breedCount, 255);
        assert.equal(BigInt(elder.breedReadyAt), block.timestamp + 30n * 24n * 60n * 60n);
    });

    it("Should credit a refund the wallet refuses instead of failing the cancel", async function () {
        const { gameLogic, entropy, config } = await deployV2();
        const wallet     = await viem.deployContract("MockRefusingWallet");
        const base       = await config.read.baseMintFee();
        const entropyFee = await entropy.read.getFeeV2();

        const id = await requestIdOf(gameLogic, await wallet.write.requestMint(
            [gameLogic.address, "Stubborn"], { value: base + entropyFee }
        ), "MintRequested");
        await passCancelDelay(gameLogic);

        const credited = await eventsOf(gameLogic, await wallet.write.cancelMint([gameLogic.address, id]), "RefundCredited");
        assert(same(credited[0].args.to, wallet.address));
        assert.equal(credited[0].args.amount, base);
        assert.equal(await gameLogic.read.pendingStudFees([wallet.address]), base);
        assert.equal(await gameLogic.read.pendingMintCount([wallet.address]), 0n);
    });

    it("Should dissolve a stale marriage on divorce without a cooldown for the other owner's pet", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1, addr2, addr3] = await viem.getWalletClients();

        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "B");
        await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
        await petCore.write.acceptMarriage([1n, 2n], { account: addr2.account });
        await petCore.write.transferFrom([addr1.account.address, addr3.account.address, 1n], { account: addr1.account });

        // Pet 1's new owner never agreed to this marriage, so ending it must not put addr2's
        // pet on the marriage cooldown. Pet 1 took its own at the transfer (L-7).
        const cooldownAtSale = await petCore.read.marriageCooldownUntil([1n]);
        assert(cooldownAtSale > 0n);
        const dissolved = await eventsOf(petCore, await petCore.write.divorce([1n], { account: addr3.account }), "MarriageDissolved");
        assert.equal(dissolved[0].args.reason, "stale");
        assert.equal((await petCore.read.marriageOf([2n]))[0], 0n);
        assert.equal(await petCore.read.marriageCooldownUntil([1n]), cooldownAtSale);
        assert.equal(await petCore.read.marriageCooldownUntil([2n]), 0n);
    });

    it("Should hand ownership over in two steps and refuse to renounce it", async function () {
        const { petCore, gameLogic, config } = await deployV2();
        const [deployer, addr1, addr2] = await viem.getWalletClients();

        for (const owned of [petCore, gameLogic, config] as any[]) {
            await owned.write.transferOwnership([addr1.account.address], { account: deployer.account });
            // Nothing changes until the named address accepts, so a mistyped one costs nothing.
            assert(same(await owned.read.owner(), deployer.account.address));
            assert(same(await owned.read.pendingOwner(), addr1.account.address));
            await assert.rejects(owned.write.acceptOwnership({ account: addr2.account }));

            await owned.write.acceptOwnership({ account: addr1.account });
            assert(same(await owned.read.owner(), addr1.account.address));
            await rejectsWith(owned.read.renounceOwnership({ account: addr1.account }), "Renouncing ownership is disabled");
        }
    });

    it("Should default GameConfig to the production timings and bound the newborn cooldown", async function () {
        const [deployer] = await viem.getWalletClients();
        const fresh = await viem.deployContract("GameConfig", [deployer.account.address]);

        assert.equal(await fresh.read.trainCooldown(), 24n * 60n * 60n);
        assert.equal(await fresh.read.marriageCooldown(), 24n * 60n * 60n);
        assert.equal(await fresh.read.proposalTTL(), 7n * 24n * 60n * 60n);
        // Past PetCore's uint32 clock, every breed's settle would revert.
        await rejectsWith(fresh.write.setNewbornCooldown([366n * 24n * 60n * 60n]), "Cooldown too long");
    });

    it("Should emit an event for each withdrawal", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1] = await viem.getWalletClients();
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Paid");

        const withdrawn = await eventsOf(gameLogic, await gameLogic.write.withdraw({ account: deployer.account }), "RevenueWithdrawn");
        assert.equal(withdrawn[0].args.amount, await config.read.baseMintFee());
        const petCoreWithdrawn = await eventsOf(petCore, await petCore.write.withdraw({ account: deployer.account }), "Withdrawn");
        assert.equal(petCoreWithdrawn[0].args.amount, 0n);
    });

    // ─── tokenURI base (image-generator service) ──────────────────────────────

    it("Should default tokenURI to the pre-upgrade base until an owner sets one", async function () {
        const { petCore } = await deployV2();
        const [deployer] = await viem.getWalletClients();

        await petCore.write.createPet(["Pet", 1234567890123456n, 1, 0, 0, 0n, 0n], { account: deployer.account });
        await petCore.write.mintTo([deployer.account.address, 1n], { account: deployer.account });

        // An upgrade alone must not change what marketplaces already read.
        assert.equal(await petCore.read.baseTokenUri(), "https://api.cryptopets.io/metadata/");
        assert.equal(await petCore.read.tokenURI([1n]), "https://api.cryptopets.io/metadata/1");
    });

    it("Should let the owner point tokenURI at the metadata service", async function () {
        const { petCore } = await deployV2();
        const [deployer, addr1] = await viem.getWalletClients();

        await petCore.write.createPet(["Pet", 1234567890123456n, 1, 0, 0, 0n, 0n], { account: deployer.account });
        await petCore.write.mintTo([deployer.account.address, 1n], { account: deployer.account });

        const base = "https://art.cryptopets.io/metadata/evm/";
        const hash = await petCore.write.setBaseTokenUri([base], { account: deployer.account });

        assert.equal(await petCore.read.tokenURI([1n]), `${base}1`);

        const receipt = await (await viem.getPublicClient()).getTransactionReceipt({ hash });
        const events = parseEventLogs({ abi: petCore.abi, logs: receipt.logs, eventName: "BaseTokenUriUpdated" });
        assert.equal(events.length, 1);
        assert.equal(events[0].args.baseUri, base);

        try {
            await petCore.write.setBaseTokenUri(["https://evil.example/"], { account: addr1.account });
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert.equal(decodeRevertReason(error), "Ownable: caller is not the owner");
        }
    });

    it("Should append the token id verbatim, so a query-style base works too", async function () {
        const { petCore } = await deployV2();
        const [deployer] = await viem.getWalletClients();

        await petCore.write.createPet(["Pet", 1234567890123456n, 1, 0, 0, 0n, 0n], { account: deployer.account });
        await petCore.write.mintTo([deployer.account.address, 1n], { account: deployer.account });

        await petCore.write.setBaseTokenUri(["https://art.example/meta?id="], { account: deployer.account });
        assert.equal(await petCore.read.tokenURI([1n]), "https://art.example/meta?id=1");

        // Clearing restores the default rather than yielding a bare token id.
        await petCore.write.setBaseTokenUri([""], { account: deployer.account });
        assert.equal(await petCore.read.tokenURI([1n]), "https://api.cryptopets.io/metadata/1");
    });

    it("Should still revert tokenURI for a token that was never minted", async function () {
        const { petCore } = await deployV2();
        const [deployer] = await viem.getWalletClients();

        await petCore.write.setBaseTokenUri(["https://art.example/"], { account: deployer.account });

        try {
            await petCore.read.tokenURI([999n]);
            assert.fail("Expected revert");
        } catch (error: unknown) {
            assert.equal(decodeRevertReason(error), "Token does not exist");
        }
    });

    // _baseTokenUri took a slot off __gap rather than being appended after it. If
    // that slot had overlapped an existing variable, pet data written before the
    // write would read back corrupted — so assert both survive each other.
    it("Should not let the new base-URI slot collide with existing pet storage", async function () {
        const { petCore, gameLogic, config } = await deployV2();
        const [deployer] = await viem.getWalletClients();

        await petCore.write.createPet(["Pet", 1234567890123456n, 3, 0, 0, 0n, 0n], { account: deployer.account });
        await petCore.write.mintTo([deployer.account.address, 1n], { account: deployer.account });

        const before = await petCore.read.getPet([1n]);

        // A long string spills past its own slot into keccak-derived storage; if the
        // layout were wrong this is what would trample a neighbouring variable.
        await petCore.write.setBaseTokenUri([`https://art.example/${"x".repeat(200)}/`], {
            account: deployer.account,
        });

        const after = await petCore.read.getPet([1n]);
        assert.equal(after.dna, before.dna);
        assert.equal(after.rarity, before.rarity);
        assert.equal(after.name, before.name);
        assert.equal(after.speciesId, before.speciesId);
        assert.equal(await petCore.read.totalPets(), 1n);

        // The variables declared immediately before _baseTokenUri, which a
        // mis-sized gap would be most likely to overwrite.
        assert.equal(await petCore.read.authorizedCallers([gameLogic.address]), true);
        assert.equal((await petCore.read.gameConfig()).toLowerCase(), config.address.toLowerCase());
        assert.equal(await petCore.read.marriageCooldownUntil([1n]), 0n);
        assert.equal((await petCore.read.owner()).toLowerCase(), deployer.account.address.toLowerCase());
    });

    // ─── attributes v2 (GameLogic 3.0.0, PetCore 3.0.0) ──────────────────────

    const DNA_MODULUS = 10n ** 24n;
    const DEFAULT_CUTS = [298, 347, 390, 430, 459, 492] as const;

    const pairOf = (dna: bigint, i: number) => (dna / 100n ** BigInt(i)) % 100n;
    // The six stat genes: HP, ATK, DEF, INT and MDEF (pairs 1 to 5) and Speed (pair 8).
    const geneTotalOf = (dna: bigint) => [1, 2, 3, 4, 5, 8].reduce((sum, i) => sum + pairOf(dna, i), 0n);
    function tierOf(total: bigint, cuts: readonly number[] = DEFAULT_CUTS) {
        let tier = 1;
        for (let i = 0; i < 6; i++) {
            if (total < BigInt(cuts[i])) break;
            tier = i + 2;
        }
        return tier;
    }
    // A starter's DNA (M-3, L-14): 24 digits from one hash, with pair 0, the element, drawn
    // from 0 to 95 by a second hash so that pair 0 % 6 is uniform.
    const starterDnaOf = (dnaHash: bigint, elementHash: bigint) => {
        const dna = dnaHash % DNA_MODULUS;
        return dna - (dna % 100n) + (elementHash % 96n);
    };
    const starterHash = (randomness: bigint, tag: string) =>
        BigInt(keccak256(encodePacked(["uint256", "string"], [randomness, tag])));
    const packHash = (randomness: bigint, tag: string, i: number) =>
        BigInt(keccak256(encodePacked(["uint256", "string", "uint256"], [randomness, tag, BigInt(i)])));

    // A DNA whose 12 pairs are `pairs` (pair 0 first).
    const dnaOf = (pairs: number[]) => pairs.reduce((dna, p, i) => dna + BigInt(p) * 100n ** BigInt(i), 0n);

    // GameLogic's breeding mix, written out again so a test can predict a child exactly.
    function mixDna(dna1: bigint, dna2: bigint, seed: bigint) {
        let child = 0n;
        for (let i = 0; i < 12; i++) {
            const pairRand = BigInt(keccak256(encodePacked(["uint256", "uint256"], [seed, BigInt(i)])));
            const pick = pairRand % 100n;
            // A mutation reads bits the pick did not use, and pair 0 stays under 96 (M-3, L-14).
            const mutation = (pairRand / 100n) % (i === 0 ? 96n : 100n);
            const pair = pick < 10n ? mutation : pick < 55n ? pairOf(dna1, i) : pairOf(dna2, i);
            child += pair * 100n ** BigInt(i);
        }
        return child;
    }

    const speciesRoll = (seed: bigint) => BigInt(keccak256(encodePacked(["uint256", "string"], [seed, "species"])));

    // A randomness value whose species roll lands in [low, high) out of 100, so a test can
    // pick which branch of the inheritance rule a breed takes.
    function randomnessWithRoll(low: bigint, high: bigint): `0x${string}` {
        for (let k = 1n; ; k++) {
            const roll = speciesRoll(k) % 100n;
            if (roll >= low && roll < high) return pad(toHex(k));
        }
    }

    // Breeds pets 1 and 2 (both the caller's) with the given randomness; returns the child.
    async function breedWith(gameLogic: any, entropy: any, config: any, wallet: any, randomness: `0x${string}`) {
        const breedFee   = await config.read.breedFee();
        const entropyFee = await entropy.read.getFeeV2();
        const id = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Kit", ANY_STUD_FEE], { account: wallet.account, value: breedFee + entropyFee }
        ), "BreedRandomnessRequested");
        await entropy.write.mockReveal([await entropy.read.getDefaultProvider(), id, randomness]);
        const settled = await eventsOf(gameLogic, await gameLogic.write.settleBreed([id], { account: wallet.account }), "BreedSettled");
        return settled[0].args.childId as bigint;
    }

    // Mints a starter that is sure to be `species`, by narrowing the roster to it first.
    async function mintSpecies(petCore: any, gameLogic: any, entropy: any, config: any, wallet: any, species: number) {
        const [deployer] = await viem.getWalletClients();
        await config.write.setSpeciesRoster([1n << BigInt(species)], { account: deployer.account });
        await mintStarter(petCore, gameLogic, entropy, config, wallet, `S${species}`);
    }

    it("Should total the six stat genes and find the tier at every cut point", async function () {
        const harness = await viem.deployContract("DnaLibHarness");

        // Pairs 0, 6, 7, 9, 10 and 11 are not stat genes, so 99s there must not count.
        const dna = dnaOf([99, 10, 20, 30, 40, 50, 99, 99, 60, 99, 99, 99]);
        assert.equal(await harness.read.geneTotal([dna]), 210n);
        assert.equal(await harness.read.geneTotal([DNA_MODULUS - 1n]), 594n);
        assert.equal(await harness.read.geneTotal([0n]), 0n);

        assert.equal(await harness.read.tierFor([0n, DEFAULT_CUTS]), 1);
        for (let i = 0; i < 6; i++) {
            const cut = BigInt(DEFAULT_CUTS[i]);
            assert.equal(await harness.read.tierFor([cut - 1n, DEFAULT_CUTS]), i + 1, `just below cut ${i}`);
            assert.equal(await harness.read.tierFor([cut, DEFAULT_CUTS]), i + 2, `at cut ${i}`);
        }
        assert.equal(await harness.read.tierFor([594n, DEFAULT_CUTS]), 7);
    });

    it("Should give a starter 24-digit DNA and the tier its gene total falls in", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1] = await viem.getWalletClients();
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Starter");

        const pet = await petCore.read.getPet([1n]);
        const r = BigInt(TEST_RANDOMNESS);
        assert.equal(pet.dna, starterDnaOf(starterHash(r, "starter"), starterHash(r, "element")));
        assert(pairOf(pet.dna, 0) < 96n, "the element pair is drawn from 0 to 95");
        assert(pet.dna >= 10n ** 16n, "uses the digits past the old 16");
        assert.equal(pet.rarity, tierOf(geneTotalOf(pet.dna)));
        assert.equal(await petCore.read.DNA_DIGITS(), 24n);
    });

    it("Should take the tier from GameConfig's cut points, for pets born after a change", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1] = await viem.getWalletClients();

        // Every starter reaches a total of 6, so with these cuts every new pet is a Fable.
        await config.write.setTierCuts([[1, 2, 3, 4, 5, 6]], { account: deployer.account });
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Lucky");
        assert.equal((await petCore.read.getPet([1n])).rarity, 7);
    });

    it("Should mix all 12 pairs when breeding and give the child its own tier", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1] = await viem.getWalletClients();
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        // A different reveal for the second parent, so the two parents differ.
        const id = await requestIdOf(gameLogic, await gameLogic.write.requestMintStarter(
            ["B"], { account: addr1.account, value: await gameLogic.read.mintFeeFor([addr1.account.address]) + await entropy.read.getFeeV2() }
        ), "MintRequested");
        await entropy.write.mockReveal([await entropy.read.getDefaultProvider(), id, pad(toHex(12345n))]);
        await gameLogic.write.settleMint([id], { account: addr1.account });

        const seed = randomnessWithRoll(0n, 100n);
        const childId = await breedWith(gameLogic, entropy, config, addr1, seed);
        const [p1, p2, child] = await Promise.all([1n, 2n, childId].map((petId) => petCore.read.getPet([petId])));

        assert.notEqual(p1.dna, p2.dna);
        assert.equal(child.dna, mixDna(p1.dna, p2.dna, BigInt(seed)));
        assert.equal(child.rarity, tierOf(geneTotalOf(child.dna)));
    });

    it("Should give a child parent 1's species, parent 2's, or a cousin with a parent's skill", async function () {
        // Species ids: skill + 8 * animal. 3 and 13 are different skills (3 and 5).
        for (const [low, high, expected] of [[0n, 45n, 3], [45n, 90n, 13]] as const) {
            const { petCore, gameLogic, entropy, config } = await deployV2();
            const [, addr1] = await viem.getWalletClients();
            await mintSpecies(petCore, gameLogic, entropy, config, addr1, 3);
            await mintSpecies(petCore, gameLogic, entropy, config, addr1, 13);
            const childId = await breedWith(gameLogic, entropy, config, addr1, randomnessWithRoll(low, high));
            assert.equal((await petCore.read.getPet([childId])).speciesId, expected, `roll in [${low}, ${high})`);
        }

        // A cousin: the roster holds one other species for each skill (ids 8 to 15, animal 1).
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1] = await viem.getWalletClients();
        await mintSpecies(petCore, gameLogic, entropy, config, addr1, 3);
        await mintSpecies(petCore, gameLogic, entropy, config, addr1, 13);
        await config.write.setSpeciesRoster([0xff00n], { account: deployer.account });
        const seed = randomnessWithRoll(90n, 100n);
        const childId = await breedWith(gameLogic, entropy, config, addr1, seed);

        // Which parent's skill the cousin shares comes from the same roll.
        const parentSpecies = ((speciesRoll(BigInt(seed)) >> 128n) % 2n === 0n) ? 3 : 13;
        const child = await petCore.read.getPet([childId]);
        assert.equal(child.speciesId, 8 + (parentSpecies % 8), "the one roster species with that skill");
        assert.equal(child.speciesId % 8, parentSpecies % 8, "the child keeps a parent's skill");
    });

    it("Should fall back to the parent's species when the roster has no cousin, and avoid the parent's own species when it has one", async function () {
        const seed = randomnessWithRoll(90n, 100n);
        const parentSpecies = ((speciesRoll(BigInt(seed)) >> 128n) % 2n === 0n) ? 3 : 13;

        // No species with that skill on the roster: the child takes the parent's species.
        {
            const { petCore, gameLogic, entropy, config } = await deployV2();
            const [deployer, addr1] = await viem.getWalletClients();
            await mintSpecies(petCore, gameLogic, entropy, config, addr1, 3);
            await mintSpecies(petCore, gameLogic, entropy, config, addr1, 13);
            const otherSkills = 0xffn & ~(1n << BigInt(parentSpecies % 8));
            await config.write.setSpeciesRoster([otherSkills], { account: deployer.account });
            const childId = await breedWith(gameLogic, entropy, config, addr1, seed);
            assert.equal((await petCore.read.getPet([childId])).speciesId, parentSpecies);
        }

        // The parent's own species and one other with its skill: the other is chosen.
        {
            const { petCore, gameLogic, entropy, config } = await deployV2();
            const [deployer, addr1] = await viem.getWalletClients();
            await mintSpecies(petCore, gameLogic, entropy, config, addr1, 3);
            await mintSpecies(petCore, gameLogic, entropy, config, addr1, 13);
            const cousin = parentSpecies + 16;
            await config.write.setSpeciesRoster([(1n << BigInt(parentSpecies)) | (1n << BigInt(cousin))], { account: deployer.account });
            const childId = await breedWith(gameLogic, entropy, config, addr1, seed);
            assert.equal((await petCore.read.getPet([childId])).speciesId, cousin);
        }
    });

    it("Should refund the breed fee too when a same-owner breed is cancelled", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const [, addr1] = await viem.getWalletClients();
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "B");
        const breedFee   = await config.read.breedFee();
        const entropyFee = await entropy.read.getFeeV2();

        const revenueBefore = await gameLogic.read.withdrawableRevenue();
        const id = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Kit", ANY_STUD_FEE], { account: addr1.account, value: breedFee + entropyFee }
        ), "BreedRandomnessRequested");
        assert.equal(await gameLogic.read.withdrawableRevenue(), revenueBefore, "the breed fee is held, not earned");

        await passCancelDelay(gameLogic);
        const before = await publicClient.getBalance({ address: gameLogic.address });
        await gameLogic.write.cancelBreed([id], { account: addr1.account });
        assert.equal(before - await publicClient.getBalance({ address: gameLogic.address }), breedFee);
        assert.equal(await gameLogic.read.withdrawableRevenue(), revenueBefore);
    });

    it("Should count the breed fee as revenue once the breed settles", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1] = await viem.getWalletClients();
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "B");
        const revenueBefore = await gameLogic.read.withdrawableRevenue();
        await breedWith(gameLogic, entropy, config, addr1, TEST_RANDOMNESS);
        assert.equal(await gameLogic.read.withdrawableRevenue(), revenueBefore + await config.read.breedFee());
    });

    it("Should let an owner set their pet's stud fee, and hold a breed to the caller's limit", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1, addr2, addr3] = await viem.getWalletClients();
        await marriedPair(petCore, gameLogic, entropy, config, addr1, addr2);
        const breedFee   = await config.read.breedFee();
        const entropyFee = await entropy.read.getFeeV2();

        // Unset, a pet charges GameConfig's default.
        assert.equal(await gameLogic.read.studFeeFor([2n]), await config.read.studFee());

        await rejectsWith(gameLogic.write.setStudFee([2n, 5n], { account: addr1.account }), "Not the owner of this pet");
        const myFee = 3_000_000_000_000_000n;
        const set = await eventsOf(gameLogic, await gameLogic.write.setStudFee([2n, myFee], { account: addr2.account }), "StudFeeSet");
        assert.equal(set[0].args.petId, 2n);
        assert.equal(set[0].args.fee, myFee);
        assert.equal(await gameLogic.read.studFeeFor([2n]), myFee);

        // The fee rose above what the caller agreed to pay, so the request is refused.
        await rejectsWith(
            gameLogic.write.requestCreateFromDNA([1n, 2n, "Kit", myFee - 1n], { account: addr1.account, value: breedFee + myFee + entropyFee }),
            "Stud fee above your limit",
        );

        const id = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Kit", myFee], { account: addr1.account, value: breedFee + myFee + entropyFee }
        ), "BreedRandomnessRequested");
        await revealEntropy(entropy, id, addr1.account);
        await gameLogic.write.settleBreed([id], { account: addr1.account });
        assert.equal(await gameLogic.read.pendingStudFees([addr2.account.address]), myFee);

        // A buyer of the pet starts from the default rather than the seller's price.
        await petCore.write.transferFrom([addr2.account.address, addr3.account.address, 2n], { account: addr2.account });
        assert.equal(await gameLogic.read.studFeeFor([2n]), await config.read.studFee());
    });

    it("Should sell a starter pack of three pets to a new wallet, counting as three mints", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const [, addr1] = await viem.getWalletClients();
        const wallet     = addr1.account.address;
        const base       = await config.read.baseMintFee();
        const packFee    = await config.read.starterPackFee();
        const entropyFee = await entropy.read.getFeeV2();
        assert.equal(packFee, 4_000_000_000_000_000n);
        assert(packFee < base * 6n, "cheaper than the first three single mints");

        await rejectsWith(
            gameLogic.write.requestStarterPack([["A", "B", "C"]], { account: addr1.account, value: packFee + entropyFee - 1n }),
            "Insufficient pack/entropy fee",
        );
        await rejectsWith(
            gameLogic.write.requestStarterPack([["A", "", "C"]], { account: addr1.account, value: packFee + entropyFee }),
            "Invalid name length",
        );

        const id = await requestIdOf(gameLogic, await gameLogic.write.requestStarterPack(
            [["Ash", "Birch", "Cedar"]], { account: addr1.account, value: packFee + entropyFee }
        ), "StarterPackRequested");
        assert.equal(await gameLogic.read.pendingMintCount([wallet]), 3n);
        assert.equal(await gameLogic.read.mintFeeFor([wallet]), base * 4n);
        await rejectsWith(
            gameLogic.write.requestStarterPack([["D", "E", "F"]], { account: addr1.account, value: packFee + entropyFee }),
            "Starter pack is for new wallets",
        );

        await revealEntropy(entropy, id, addr1.account);
        const revenueBefore = await gameLogic.read.withdrawableRevenue();
        const hash = await gameLogic.write.settleStarterPack([id], { account: addr1.account });
        const settled = await eventsOf(gameLogic, hash, "StarterPackSettled");
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        assert(receipt.gasUsed < 1_500_000n, `settling a pack used ${receipt.gasUsed} gas`);

        assert.deepEqual([...settled[0].args.petIds], [1n, 2n, 3n]);
        assert.equal(await petCore.read.balanceOf([wallet]), 3n);
        assert.equal(await petCore.read.walletMintCount([wallet]), 3n);
        assert.equal(await gameLogic.read.pendingMintCount([wallet]), 0n);
        assert.equal(await gameLogic.read.mintFeeFor([wallet]), base * 4n, "the next single mint is priced as the fourth");
        assert.equal(await gameLogic.read.withdrawableRevenue(), revenueBefore + packFee);

        const names = ["Ash", "Birch", "Cedar"];
        const dnas = new Set<bigint>();
        for (let i = 0; i < 3; i++) {
            const pet = await petCore.read.getPet([BigInt(i + 1)]);
            const r = BigInt(TEST_RANDOMNESS);
            const expected = starterDnaOf(packHash(r, "starter", i), packHash(r, "element", i));
            assert.equal(pet.name, names[i]);
            assert.equal(pet.dna, expected);
            assert.equal(pet.rarity, tierOf(geneTotalOf(pet.dna)));
            assert.equal(pet.generation, 0);
            dnas.add(pet.dna);
        }
        assert.equal(dnas.size, 3);

        // Once a wallet has minted, the pack is no longer on offer to it.
        await rejectsWith(
            gameLogic.write.requestStarterPack([["D", "E", "F"]], { account: addr1.account, value: packFee + entropyFee }),
            "Starter pack is for new wallets",
        );
    });

    it("Should refuse the starter pack to a wallet that already minted a single pet", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1] = await viem.getWalletClients();
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Solo");
        await rejectsWith(
            gameLogic.write.requestStarterPack([["A", "B", "C"]], {
                account: addr1.account,
                value: await config.read.starterPackFee() + await entropy.read.getFeeV2(),
            }),
            "Starter pack is for new wallets",
        );
    });

    it("Should refund a cancelled starter pack after the cancel delay and offer it again", async function () {
        const { gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const [deployer, addr1, addr2] = await viem.getWalletClients();
        const value = await config.read.starterPackFee() + await entropy.read.getFeeV2();

        const id = await requestIdOf(gameLogic, await gameLogic.write.requestStarterPack(
            [["A", "B", "C"]], { account: addr1.account, value }
        ), "StarterPackRequested");
        await rejectsWith(gameLogic.write.cancelStarterPack([id], { account: addr1.account }), "Too early to cancel");
        await passCancelDelay(gameLogic);
        await rejectsWith(gameLogic.write.cancelStarterPack([id], { account: addr2.account }), "Not a party to this request");

        const before = await publicClient.getBalance({ address: gameLogic.address });
        const cancelled = await eventsOf(gameLogic, await gameLogic.write.cancelStarterPack([id], { account: addr1.account }), "StarterPackCancelled");
        assert.equal(cancelled[0].args.requestId, id);
        assert.equal(before - await publicClient.getBalance({ address: gameLogic.address }), await config.read.starterPackFee());
        assert.equal(await gameLogic.read.pendingMintCount([addr1.account.address]), 0n);

        // The wallet never minted, so it may buy the pack again.
        const again = await requestIdOf(gameLogic, await gameLogic.write.requestStarterPack(
            [["A", "B", "C"]], { account: addr1.account, value }
        ), "StarterPackRequested");

        // Once the randomness is in, only the contract owner may still cancel, after a week.
        await revealEntropy(entropy, again, addr1.account);
        await passCancelDelay(gameLogic);
        await rejectsWith(gameLogic.write.cancelStarterPack([again], { account: addr1.account }), "Already fulfilled - settle it");
        await passRescueDelay(gameLogic);
        await gameLogic.write.cancelStarterPack([again], { account: deployer.account });
    });

    it("Should report metadata changes through ERC-4906, from the metadata updater only", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1, updater] = await viem.getWalletClients();
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Shiny");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "Glossy");

        assert.equal(await petCore.read.supportsInterface(["0x49064906"]), true, "ERC-4906");
        assert.equal(await petCore.read.supportsInterface(["0x80ac58cd"]), true, "ERC-721");
        assert.equal(await petCore.read.supportsInterface(["0x12345678"]), false);

        // Nobody may report until the owner names an updater.
        await rejectsWith(petCore.write.refreshMetadata([[1n]], { account: updater.account }), "Not the metadata updater");
        await rejectsWith(petCore.write.setMetadataUpdater([updater.account.address], { account: addr1.account }), "Ownable: caller is not the owner");
        await petCore.write.setMetadataUpdater([updater.account.address], { account: deployer.account });
        assert(same(await petCore.read.metadataUpdater(), updater.account.address));

        const one = await eventsOf(petCore, await petCore.write.refreshMetadata([[1n, 2n]], { account: updater.account }), "MetadataUpdate");
        assert.deepEqual(one.map((e: any) => e.args._tokenId), [1n, 2n]);
        await rejectsWith(petCore.write.refreshMetadata([[3n]], { account: updater.account }), "Pet doesn't exist");
        await rejectsWith(petCore.write.refreshMetadata([[1n]], { account: addr1.account }), "Not the metadata updater");

        const all = await eventsOf(petCore, await petCore.write.refreshAllMetadata({ account: updater.account }), "BatchMetadataUpdate");
        assert.equal(all[0].args._fromTokenId, 1n);
        assert.equal(all[0].args._toTokenId, 2n);

        // A rename changes the metadata too, so it reports itself.
        await petCore.write.addXp([1n, 100], { account: deployer.account }); // level 2, enough to rename
        const renamed = await eventsOf(petCore, await petCore.write.changeName([1n, "Shinier"], { account: addr1.account }), "MetadataUpdate");
        assert.equal(renamed[0].args._tokenId, 1n);
    });

    it("Should refuse a tier outside 1 to 7 when creating a pet", async function () {
        const { petCore } = await deployV2();
        const [deployer] = await viem.getWalletClients();
        for (const rarity of [0, 8]) {
            await rejectsWith(petCore.write.createPet(["Bad", 1n, rarity, 0, 0, 0n, 0n], { account: deployer.account }), "Invalid rarity");
        }
        await petCore.write.createPet(["Fable", 1n, 7, 0, 119, 0n, 0n], { account: deployer.account });
        const pet = await petCore.read.getPet([1n]);
        assert.equal(pet.rarity, 7);
        assert.equal(pet.speciesId, 119);
    });

    it("Should default and validate GameConfig's new settings", async function () {
        const [deployer, addr1] = await viem.getWalletClients();
        const fresh = await viem.deployContract("GameConfig", [deployer.account.address]);

        assert.deepEqual([...await fresh.read.tierCuts()], [...DEFAULT_CUTS]);
        assert.equal(await fresh.read.shopTonicDailyLimit(), 3);
        assert.equal(await fresh.read.starterPackFee(), 4_000_000_000_000_000n);
        assert(!fresh.abi.some((item: any) => item.name === "poolSizes"));

        await rejectsWith(fresh.write.setTierCuts([[300, 300, 390, 430, 459, 492]]), "Cuts must rise");
        await rejectsWith(fresh.write.setTierCuts([[300, 299, 390, 430, 459, 492]]), "Cuts must rise");
        await rejectsWith(fresh.write.setTierCuts([[0, 347, 390, 430, 459, 492]]), "Common needs room");
        await rejectsWith(fresh.write.setTierCuts([[298, 347, 390, 430, 459, 595]]), "Cut above the highest total");
        await rejectsWith(fresh.write.setTierCuts([[1, 2, 3, 4, 5, 6]], { account: addr1.account }), "OwnableUnauthorizedAccount");
        const cuts = await eventsOf(fresh, await fresh.write.setTierCuts([[1, 2, 3, 4, 5, 594]]), "TierCutsUpdated");
        assert.deepEqual([...cuts[0].args.cuts], [1, 2, 3, 4, 5, 594]);

        await rejectsWith(fresh.write.setSpeciesRoster([0n]), "Roster is empty");
        const roster = await eventsOf(fresh, await fresh.write.setSpeciesRoster([5n]), "SpeciesRosterUpdated");
        assert.equal(roster[0].args.roster, 5n);

        const limit = await eventsOf(fresh, await fresh.write.setShopTonicDailyLimit([7]), "ShopTonicDailyLimitUpdated");
        assert.equal(limit[0].args.limit, 7);
        const pack = await eventsOf(fresh, await fresh.write.setStarterPackFee([1n]), "StarterPackFeeUpdated");
        assert.equal(pack[0].args.fee, 1n);
    });

    // ─── audit fixes, 2026-12-25 ──────────────────────────────────────────────

    it("Should cap a refund's gas and credit a wallet that answers with a return-data bomb", async function () {
        const { gameLogic, entropy, config } = await deployV2();
        const [deployer] = await viem.getWalletClients();
        const wallet = await viem.deployContract("MockReturnBombWallet");
        const base   = await config.read.baseMintFee();
        const value  = base + await gameLogic.read.entropyFee();

        // M-1. A refund forwarded every gas unit and copied whatever came back, so a wallet
        // answering with a huge payload made even the owner's cancel run out of gas. Now the
        // refund gets 50,000 gas and nothing is copied, so the cancel fits an ordinary limit.
        const id = await requestIdOf(gameLogic, await wallet.write.requestMint([gameLogic.address, "Bomb"], { value }), "MintRequested");
        await passCancelDelay(gameLogic);
        const credited = await eventsOf(gameLogic, await wallet.write.cancelMint([gameLogic.address, id], { gas: 400_000n }), "RefundCredited");
        assert(same(credited[0].args.to, wallet.address));
        assert.equal(await gameLogic.read.pendingStudFees([wallet.address]), base);

        const second = await requestIdOf(gameLogic, await wallet.write.requestMint([gameLogic.address, "Bomb2"], { value }), "MintRequested");
        await gameLogic.write.cancelMint([second], { account: deployer.account, gas: 400_000n });
        assert.equal(await gameLogic.read.pendingStudFees([wallet.address]), base * 2n);
    });

    it("Should draw a mutated pair from its own random bits, over the whole range", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1] = await viem.getWalletClients();
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        const id = await requestIdOf(gameLogic, await gameLogic.write.requestMintStarter(
            ["B"], { account: addr1.account, value: await gameLogic.read.mintFeeFor([addr1.account.address]) + await entropy.read.getFeeV2() }
        ), "MintRequested");
        await entropy.write.mockReveal([await entropy.read.getDefaultProvider(), id, pad(toHex(12345n))]);
        await gameLogic.write.settleMint([id], { account: addr1.account });

        // M-3: a mutation used the same low digits as the 10% pick, so it was always 0 to 9.
        // Find a seed that mutates pair 0 and at least one other pair into the upper range.
        const randOf = (seed: bigint, i: number) => BigInt(keccak256(encodePacked(["uint256", "uint256"], [seed, BigInt(i)])));
        let seed = 0n;
        for (let k = 1n; ; k++) {
            const mutated = [...Array(12).keys()].filter((i) => randOf(k, i) % 100n < 10n);
            if (mutated.includes(0) && mutated.some((i) => i > 0 && (randOf(k, i) / 100n) % 100n >= 10n)) {
                seed = k;
                break;
            }
        }
        const childId = await breedWith(gameLogic, entropy, config, addr1, pad(toHex(seed)));
        const child = await petCore.read.getPet([childId]);
        let high = false;
        for (let i = 0; i < 12; i++) {
            const pairRand = randOf(seed, i);
            if (pairRand % 100n >= 10n) continue;
            const expected = (pairRand / 100n) % (i === 0 ? 96n : 100n);
            assert.equal(pairOf(child.dna, i), expected, `mutated pair ${i}`);
            if (expected >= 10n) high = true;
        }
        assert(high, "a mutation reached past 9");
        // L-14: pair 0 is the element, read as pair 0 % 6, so it stays under 96 to keep that even.
        assert(pairOf(child.dna, 0) < 96n);
    });

    it("Should list a wallet's pets from an index kept on every transfer", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1, addr2, addr3] = await viem.getWalletClients();
        for (const name of ["A", "B", "C"]) await mintStarter(petCore, gameLogic, entropy, config, addr1, name);
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "D");

        // M-4: getByOwner used to scan every pet ever minted. The order is not meaningful.
        const petsOf = async (wallet: any) => [...await petCore.read.getByOwner([wallet.account.address])].sort();
        assert.deepEqual(await petsOf(addr1), [1n, 2n, 3n]);

        await petCore.write.transferFrom([addr1.account.address, addr2.account.address, 1n], { account: addr1.account });
        await petCore.write.transferFrom([addr1.account.address, addr3.account.address, 3n], { account: addr1.account });
        assert.deepEqual(await petsOf(addr1), [2n]);
        assert.deepEqual(await petsOf(addr2), [1n, 4n]);
        assert.deepEqual(await petsOf(addr3), [3n]);

        await petCore.write.transferFrom([addr1.account.address, addr2.account.address, 2n], { account: addr1.account });
        assert.deepEqual(await petsOf(addr1), []);
        assert.deepEqual(await petsOf(addr2), [1n, 2n, 4n]);
    });

    it("Should wait a day before a player cancel, and refuse one once Pyth has published the randomness", async function () {
        const { gameLogic, entropy, config } = await deployV2();
        const publicClient = await viem.getPublicClient();
        const testClient = await viem.getTestClient();
        const [deployer, addr1] = await viem.getWalletClients();
        assert.equal(await gameLogic.read.CANCEL_DELAY(), 24n * 60n * 60n);
        assert.equal(await gameLogic.read.OWNER_RESCUE_DELAY(), 7n * 24n * 60n * 60n);

        const id = await requestIdOf(gameLogic, await gameLogic.write.requestMintStarter(
            ["Late"], { account: addr1.account, value: await config.read.baseMintFee() + await gameLogic.read.entropyFee() }
        ), "MintRequested");
        // The request names its own callback gas limit, in Pyth's units of 10,000.
        const provider = await entropy.read.getDefaultProvider();
        assert.equal((await entropy.read.getRequestV2([provider, id])).gasLimit10k, 12);

        await passCancelDelay(gameLogic);
        // M-5: when Pyth's callback fails, Pyth publishes the number in its Revealed event, so
        // the player can see the outcome and must not be able to cancel a bad one. MockEntropy
        // never fails a callback, so the status is written into its storage directly.
        const inner = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [provider, 2n]));
        const base = BigInt(keccak256(encodeAbiParameters([{ type: "uint64" }, { type: "bytes32" }], [id, inner])));
        const slot = toHex(base + 2n, { size: 32 });
        const word = BigInt(await publicClient.getStorageAt({ address: entropy.address, slot }) ?? "0x0");
        const statusMask = 0xffn << 232n;
        await testClient.setStorageAt({ address: entropy.address, index: slot, value: toHex((word & ~statusMask) | (3n << 232n), { size: 32 }) });
        assert.equal((await entropy.read.getRequestV2([provider, id])).callbackStatus, 3);

        await rejectsWith(gameLogic.write.cancelMint([id], { account: addr1.account }), "Randomness is public - deliver it instead");
        // The owner may still cancel a request this contract never received randomness for.
        await gameLogic.write.cancelMint([id], { account: deployer.account });
    });

    it("Should settle a mint and a breed under the tier cuts and roster of their request", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1] = await viem.getWalletClients();
        // Species 5 and 13 share a skill (5 % 8 == 13 % 8), so a cousin of 5 could be 13.
        await config.write.setSpeciesRoster([1n << 5n], { account: deployer.account });
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");

        // L-1: a change between request and settle must not change what was paid for.
        const mintId = await requestIdOf(gameLogic, await gameLogic.write.requestMintStarter(
            ["B"], { account: addr1.account, value: await gameLogic.read.mintFeeFor([addr1.account.address]) + await entropy.read.getFeeV2() }
        ), "MintRequested");
        await config.write.setSpeciesRoster([1n << 13n], { account: deployer.account });
        await config.write.setTierCuts([[1, 2, 3, 4, 5, 6]], { account: deployer.account });
        await entropy.write.mockReveal([await entropy.read.getDefaultProvider(), mintId, pad(toHex(777n))]);
        await gameLogic.write.settleMint([mintId], { account: addr1.account });
        const b = await petCore.read.getPet([2n]);
        assert.equal(b.speciesId, 5);
        assert.equal(b.rarity, tierOf(geneTotalOf(b.dna)), "the request's cuts, not the new ones");

        // The breed is requested under the new settings, then they change back.
        const breedId = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Kit", ANY_STUD_FEE], { account: addr1.account, value: await config.read.breedFee() + await entropy.read.getFeeV2() }
        ), "BreedRandomnessRequested");
        await config.write.setSpeciesRoster([1n << 5n], { account: deployer.account });
        await config.write.setTierCuts([[...DEFAULT_CUTS]], { account: deployer.account });
        // A roll of 90 or more makes the child a cousin, drawn from the request's roster {13}.
        await entropy.write.mockReveal([await entropy.read.getDefaultProvider(), breedId, randomnessWithRoll(90n, 100n)]);
        const settled = await eventsOf(gameLogic, await gameLogic.write.settleBreed([breedId], { account: addr1.account }), "BreedSettled");
        const kit = await petCore.read.getPet([settled[0].args.childId]);
        assert.equal(kit.speciesId, 13);
        assert.equal(kit.rarity, 7, "every total reaches the request's cuts of 1 to 6");
    });

    it("Should refuse new requests and training while pets are paused", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1, addr2] = await viem.getWalletClients();
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "B");
        await petCore.write.pause({ account: deployer.account });

        // L-2: a request taken while pets are paused would settle into a frozen collection.
        const fee = await entropy.read.getFeeV2();
        await rejectsWith(gameLogic.write.requestMintStarter(["C"], { account: addr1.account, value: await gameLogic.read.mintFeeFor([addr1.account.address]) + fee }), "Pets are paused");
        await rejectsWith(gameLogic.write.requestCreateFromDNA([1n, 2n, "Kit", ANY_STUD_FEE], { account: addr1.account, value: await config.read.breedFee() + fee }), "Pets are paused");
        await rejectsWith(gameLogic.write.requestStarterPack([["X", "Y", "Z"]], { account: addr2.account, value: await config.read.starterPackFee() + fee }), "Pets are paused");
        await rejectsWith(gameLogic.write.train([1n], { account: addr1.account, value: await config.read.trainFee() }), "Pets are paused");

        await petCore.write.unpause({ account: deployer.account });
        await gameLogic.write.train([1n], { account: addr1.account, value: await config.read.trainFee() });
    });

    it("Should bound the training and marriage settings", async function () {
        const [deployer] = await viem.getWalletClients();
        const fresh = await viem.deployContract("GameConfig", [deployer.account.address]);
        const day = 24n * 60n * 60n;

        // L-3: an unbounded value could overflow a deadline or lock every pet out for good.
        await rejectsWith(fresh.write.setTrainCooldown([366n * day]), "Cooldown too long");
        await fresh.write.setTrainCooldown([365n * day]);
        await rejectsWith(fresh.write.setMarriageCooldown([366n * day]), "Cooldown too long");
        await fresh.write.setMarriageCooldown([365n * day]);
        await rejectsWith(fresh.write.setProposalTTL([0n]), "Bad proposal TTL");
        await rejectsWith(fresh.write.setProposalTTL([366n * day]), "Bad proposal TTL");
        await fresh.write.setProposalTTL([1n]);
        await fresh.write.setProposalTTL([365n * day]);
        assert.equal(await fresh.read.MAX_TRAIN_XP(), 100_000);
        await rejectsWith(fresh.write.setTrainXp([100_001]), "Train XP too high");
        await fresh.write.setTrainXp([100_000]);
    });

    it("Should drop both pets' proposals on a marriage, and refuse a pair that now shares an owner", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1, addr2, addr3] = await viem.getWalletClients();
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A"); // pet 1
        await mintStarter(petCore, gameLogic, entropy, config, addr2, "B"); // pet 2
        await mintStarter(petCore, gameLogic, entropy, config, addr3, "C"); // pet 3

        // L-6: pet 2's own proposal to pet 3 must not survive pet 2's marriage, or pet 3's
        // owner could marry pet 2 after a divorce without pet 2's owner agreeing again.
        await petCore.write.proposeMarriage([2n, 3n], { account: addr2.account });
        await petCore.write.proposeMarriage([1n, 2n], { account: addr1.account });
        await petCore.write.acceptMarriage([1n, 2n], { account: addr2.account });
        assert(same((await petCore.read.marriageProposal([1n]))[1], zeroAddress));
        assert(same((await petCore.read.marriageProposal([2n]))[1], zeroAddress));

        await petCore.write.divorce([2n], { account: addr2.account });
        await rejectsWith(petCore.write.acceptMarriage([2n, 3n], { account: addr3.account }), "No matching proposal");

        // A proposal whose target then moved to the proposer's wallet cannot be accepted.
        await mintStarter(petCore, gameLogic, entropy, config, addr3, "D"); // pet 4
        const testClient = await viem.getTestClient();
        await testClient.increaseTime({ seconds: Number(await config.read.marriageCooldown()) + 1 });
        await testClient.mine({ blocks: 1 });
        await petCore.write.proposeMarriage([1n, 4n], { account: addr1.account });
        await petCore.write.transferFrom([addr3.account.address, addr1.account.address, 4n], { account: addr3.account });
        await rejectsWith(petCore.write.acceptMarriage([1n, 4n], { account: addr1.account }), "Same owner doesn't need marriage");
    });

    it("Should mint only a pet that exists and has not been minted", async function () {
        const { petCore } = await deployV2();
        const [deployer, addr1] = await viem.getWalletClients();
        // L-8: mintTo used to accept any id, so an authorized caller could mint an empty pet.
        await rejectsWith(petCore.write.mintTo([addr1.account.address, 9n], { account: deployer.account }), "Pet doesn't exist");
        await petCore.write.createPet(["Pet", 1n, 1, 0, 0, 0n, 0n], { account: deployer.account });
        await petCore.write.mintTo([addr1.account.address, 1n], { account: deployer.account });
        await rejectsWith(petCore.write.mintTo([addr1.account.address, 1n], { account: deployer.account }), "token already minted");
    });

    it("Should report level-ups and a new base URI through ERC-4906", async function () {
        const { petCore } = await deployV2();
        const [deployer] = await viem.getWalletClients();

        // L-10: with no pets there is nothing to refresh.
        assert.equal((await eventsOf(petCore, await petCore.write.setBaseTokenUri(["https://a.example/"], { account: deployer.account }), "BatchMetadataUpdate")).length, 0);
        for (let i = 0; i < 2; i++) {
            await petCore.write.createPet(["Pet", 1n, 1, 0, 0, 0n, 0n], { account: deployer.account });
            await petCore.write.mintTo([deployer.account.address, BigInt(i + 1)], { account: deployer.account });
        }
        const batch = await eventsOf(petCore, await petCore.write.setBaseTokenUri(["https://b.example/"], { account: deployer.account }), "BatchMetadataUpdate");
        assert.equal(batch[0].args._fromTokenId, 1n);
        assert.equal(batch[0].args._toTokenId, 2n);

        const levelled = await eventsOf(petCore, await petCore.write.addXp([1n, 100], { account: deployer.account }), "MetadataUpdate");
        assert.deepEqual(levelled.map((e: any) => e.args._tokenId), [1n]);
        assert.equal((await eventsOf(petCore, await petCore.write.addXp([1n, 10], { account: deployer.account }), "MetadataUpdate")).length, 0);
    });

    it("Should level a pet several times from one grant of XP, up to the cap", async function () {
        const { petCore, config } = await deployV2();
        const [deployer] = await viem.getWalletClients();
        await petCore.write.createPet(["Pet", 1n, 1, 0, 0, 0n, 0n], { account: deployer.account });

        // PM-3: 100 + 200 + 300 XP takes a level-1 pet to level 4 in one call.
        const ups = await eventsOf(petCore, await petCore.write.addXp([1n, 600], { account: deployer.account }), "PetLevelUp");
        assert.deepEqual(ups.map((e: any) => e.args.newLevel), [2, 3, 4]);
        assert.equal((await petCore.read.getPet([1n])).level, 4);
        assert.equal((await petCore.read.getPet([1n])).xp, 0);

        // At the cap, the remainder is dropped and nothing more is applied.
        await config.write.setMaxLevel([5], { account: deployer.account });
        assert.equal((await petCore.simulate.addXp([1n, 1000], { account: deployer.account })).result, 1000);
        await petCore.write.addXp([1n, 1000], { account: deployer.account });
        assert.equal((await petCore.read.getPet([1n])).level, 5);
        assert.equal((await petCore.read.getPet([1n])).xp, 0);
        assert.equal((await petCore.simulate.addXp([1n, 50], { account: deployer.account })).result, 0);
    });

    it("Should report the XP training actually applied", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [deployer, addr1] = await viem.getWalletClients();
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");

        // Review item 7: a pet already at the level cap gains nothing, and the event says so,
        // since the backend adds this number to the pet's battle level.
        await config.write.setMaxLevel([1], { account: deployer.account });
        const trained = await eventsOf(gameLogic, await gameLogic.write.train([1n], { account: addr1.account, value: await config.read.trainFee() }), "Trained");
        assert.equal(trained[0].args.xpGained, 0);
    });

    it("Should name no stud fee recipient on a same-owner breed", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1] = await viem.getWalletClients();
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "A");
        await mintStarter(petCore, gameLogic, entropy, config, addr1, "B");
        const id = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Kit", ANY_STUD_FEE], { account: addr1.account, value: await config.read.breedFee() + await entropy.read.getFeeV2() }
        ), "BreedRandomnessRequested");
        await revealEntropy(entropy, id, addr1.account);
        const settled = await eventsOf(gameLogic, await gameLogic.write.settleBreed([id], { account: addr1.account }), "BreedSettled");
        assert(same(settled[0].args.studFeePaidTo, zeroAddress));
    });

    it("Should credit an overpayment to the payer instead of keeping it as revenue", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1] = await viem.getWalletClients();
        const base = await config.read.baseMintFee();

        // L-12: extra value used to be counted as protocol revenue.
        const hash = await gameLogic.write.requestMintStarter(["Generous"], { account: addr1.account, value: base + await entropy.read.getFeeV2() + 123n });
        const credited = await eventsOf(gameLogic, hash, "RefundCredited");
        assert(same(credited[0].args.to, addr1.account.address));
        assert.equal(credited[0].args.amount, 123n);
        const id = await requestIdOf(gameLogic, hash, "MintRequested");
        await revealEntropy(entropy, id, addr1.account);
        await gameLogic.write.settleMint([id], { account: addr1.account });
        assert.equal(await gameLogic.read.withdrawableRevenue(), base);

        await gameLogic.write.train([1n], { account: addr1.account, value: await config.read.trainFee() + 7n });
        assert.equal(await gameLogic.read.pendingStudFees([addr1.account.address]), 130n);
        assert.equal(await gameLogic.read.withdrawableRevenue(), base + await config.read.trainFee());
        assert.equal(await petCore.read.totalPets(), 1n);
    });

    it("Should abandon a cross-owner breed whose marriage ended before settle, crediting both fees", async function () {
        const { petCore, gameLogic, entropy, config } = await deployV2();
        const [, addr1, addr2, keeper] = await viem.getWalletClients();
        await marriedPair(petCore, gameLogic, entropy, config, addr1, addr2);
        const breedFee = await config.read.breedFee();
        const studFee  = await config.read.studFee();

        const id = await requestIdOf(gameLogic, await gameLogic.write.requestCreateFromDNA(
            [1n, 2n, "Orphan", ANY_STUD_FEE], { account: addr1.account, value: breedFee + studFee + await entropy.read.getFeeV2() }
        ), "BreedRandomnessRequested");
        // L-11: consent to the cross-owner breed rests on the marriage, so a divorce before
        // settle withdraws it.
        await petCore.write.divorce([2n], { account: addr2.account });
        await revealEntropy(entropy, id, addr1.account);

        const abandoned = await eventsOf(gameLogic, await gameLogic.write.settleBreed([id], { account: keeper.account }), "BreedAbandoned");
        assert.equal(abandoned[0].args.requestId, id);
        assert.equal(await petCore.read.totalPets(), 2n, "no child is minted");
        assert.equal(await gameLogic.read.pendingStudFees([addr1.account.address]), breedFee + studFee);
        assert.equal(await gameLogic.read.pendingStudFees([addr2.account.address]), 0n);
        assert.equal(await gameLogic.read.petBreedRequestId([1n]), 0n);
        assert.equal(await gameLogic.read.petBreedRequestId([2n]), 0n);
    });

    it("Should give the owner no operator rights on PetCore it was not granted", async function () {
        const { petCore } = await deployV2();
        const [deployer] = await viem.getWalletClients();
        // M-6: deployV2 grants the role on purpose. Revoked, the owner is refused like anyone.
        await petCore.write.revokeCaller([deployer.account.address], { account: deployer.account });
        await rejectsWith(petCore.write.createPet(["Pet", 1n, 1, 0, 0, 0n, 0n], { account: deployer.account }), "Not authorized");
    });

    it("Should refuse zero addresses when initializing", async function () {
        const [deployer] = await viem.getWalletClients();
        const owner = deployer.account.address;
        const config = await viem.deployContract("GameConfig", [owner]);
        const petCoreImpl = await viem.deployContract("PetCore");
        const gameLogicImpl = await viem.deployContract("GameLogic");
        const proxyWith = (impl: any, args: unknown[]) =>
            viem.deployContract("ERC1967Proxy", [impl.address, encodeFunctionData({ abi: impl.abi, functionName: "initialize", args } as any)]);

        // L-19: a zero address set at initialize could never be corrected on GameLogic.
        await rejectsWith(proxyWith(petCoreImpl, [zeroAddress, owner]), "Zero address");
        await rejectsWith(proxyWith(petCoreImpl, [config.address, zeroAddress]), "Zero address");
        const petCoreProxy = await proxyWith(petCoreImpl, [config.address, owner]);
        await rejectsWith(proxyWith(gameLogicImpl, [zeroAddress, petCoreProxy.address, config.address, owner]), "Zero address");
        await rejectsWith(proxyWith(gameLogicImpl, [owner, zeroAddress, config.address, owner]), "Zero address");
    });
});
