import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { encodeAbiParameters, encodeFunctionData, keccak256, parseEventLogs, toBytes } from "viem";

/** Asserts a call reverted, and that the revert carried `reason`. */
async function rejectsWith(promise: Promise<unknown>, reason: string): Promise<void> {
    await assert.rejects(promise, (error: unknown) => {
        const text = String(error);
        assert.ok(text.includes(reason), `expected a revert containing ${JSON.stringify(reason)}, got:\n${text}`);
        return true;
    });
}

/**
 * ItemCore (roadmap §4).
 *
 * Two things carry the feature's weight and get most of the cases below. Minting and
 * burning are the whole acquisition and consumable path, so who may call them matters more
 * than what they do. Equipping is escrow, and escrow is only worth its cost if the invariants
 * it buys actually hold: one copy of an item cannot buff two pets, and gear follows the pet
 * rather than the wallet that equipped it.
 */
describe("ItemCore", async function () {
    const { viem } = await network.connect();
    const publicClient = await viem.getPublicClient();

    const SLOT_WEAPON = 0;
    const SLOT_ARMOR = 1;
    const SLOT_TRINKET = 2;

    const SWORD = 1n;
    const PLATE = 2n;
    const POTION = 3n; // never registered to a slot: a consumable, not equipment

    const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const;

    async function deploy() {
        const [owner, alice, bob, backend] = await viem.getWalletClients();

        const config = await viem.deployContract("GameConfig", [owner.account.address]);

        const petCoreImpl = await viem.deployContract("PetCore");
        const petCoreProxy = await viem.deployContract("ERC1967Proxy", [
            petCoreImpl.address,
            encodeFunctionData({
                abi: petCoreImpl.abi,
                functionName: "initialize",
                args: [config.address, owner.account.address],
            }),
        ]);
        const petCore = await viem.getContractAt("PetCore", petCoreProxy.address);

        const itemCoreImpl = await viem.deployContract("ItemCore");
        const itemCoreProxy = await viem.deployContract("ERC1967Proxy", [
            itemCoreImpl.address,
            encodeFunctionData({
                abi: itemCoreImpl.abi,
                functionName: "initialize",
                args: [petCore.address, owner.account.address],
            }),
        ]);
        const itemCore = await viem.getContractAt("ItemCore", itemCoreProxy.address);

        // Pets 1 and 2 to alice, pet 3 to bob. createPet only writes the entry; mintTo is
        // what gives it an ERC-721 owner, which is the half ItemCore reads. The owner has no
        // operator rights of its own (3.0.0), so it is authorized explicitly for the fixture.
        await petCore.write.authorizeCaller([owner.account.address]);
        for (let i = 0; i < 3; i++) {
            await petCore.write.createPet([`pet${i + 1}`, 1234567890123456n, 3, 0, 0, 0n, 0n]);
        }
        await petCore.write.mintTo([alice.account.address, 1n]);
        await petCore.write.mintTo([alice.account.address, 2n]);
        await petCore.write.mintTo([bob.account.address, 3n]);

        // The backend item wallet mints and burns; potions are the one consumable.
        await itemCore.write.authorizeCaller([backend.account.address]);
        await itemCore.write.setBurner([backend.account.address, true]);
        await itemCore.write.registerItemSlot([SWORD, SLOT_WEAPON]);
        await itemCore.write.registerItemSlot([PLATE, SLOT_ARMOR]);
        await itemCore.write.setConsumable([POTION, true]);

        // The production wiring: PetCore consults ItemCore on transfer, so a geared pet
        // cannot move. Deliberately part of the default fixture rather than opt-in per
        // test, since a deployment that skips it silently loses the guarantee.
        await petCore.write.setItemCore([itemCore.address]);

        return { itemCore, petCore, owner, alice, bob, backend };
    }

    /** Mints `quantity` of `itemType` to `to` as the authorized backend wallet. */
    async function grant(
        ctx: Awaited<ReturnType<typeof deploy>>,
        to: `0x${string}`,
        itemType: bigint,
        quantity: bigint,
    ) {
        await ctx.itemCore.write.mintTo([to, itemType, quantity], { account: ctx.backend.account });
    }

    describe("initialization", function () {
        it("comes up owned, pointed at PetCore, and serving the default item uri", async function () {
            const ctx = await deploy();
            assert.equal(
                (await ctx.itemCore.read.petCore()).toLowerCase(),
                ctx.petCore.address.toLowerCase(),
            );
            assert.equal(
                (await ctx.itemCore.read.owner()).toLowerCase(),
                ctx.owner.account.address.toLowerCase(),
            );
            assert.equal(await ctx.itemCore.read.uri([1n]), "https://api.cryptopets.io/items/{id}.json");
        });

        it("leaves the implementation itself uninitializable", async function () {
            const impl = await viem.deployContract("ItemCore");
            await rejectsWith(
                impl.write.initialize([impl.address, impl.address]),
                "Initializable: contract is already initialized",
            );
        });
    });

    describe("minting and burning", function () {
        it("credits the recipient's balance", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, POTION, 5n);
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, POTION]), 5n);
        });

        it("rejects a mint from an unauthorized caller", async function () {
            const ctx = await deploy();
            await rejectsWith(
                ctx.itemCore.write.mintTo([ctx.alice.account.address, POTION, 1n], { account: ctx.alice.account }),
                "Not authorized",
            );
        });

        it("burns from a holder without needing their approval", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, POTION, 3n);
            await ctx.itemCore.write.burnFrom([ctx.alice.account.address, POTION, 2n], {
                account: ctx.backend.account,
            });
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, POTION]), 1n);
        });

        it("rejects burning more than the holder has, so one potion cannot settle twice", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, POTION, 1n);
            await rejectsWith(
                ctx.itemCore.write.burnFrom([ctx.alice.account.address, POTION, 2n], { account: ctx.backend.account }),
                "burn amount exceeds balance",
            );
        });

        it("rejects a burn from an unauthorized caller", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, POTION, 1n);
            await rejectsWith(
                ctx.itemCore.write.burnFrom([ctx.alice.account.address, POTION, 1n], { account: ctx.bob.account }),
                "Not a burner",
            );
        });

        // M-6. Minting and burning used to share one role, and the owner passed it too, so
        // one key could burn anyone's gear. Now only burners burn, only consumables, and the
        // owner holds no operator role it was not given.
        it("keeps minting and burning as separate roles, with no implied owner rights", async function () {
            const ctx = await deploy();
            await rejectsWith(
                ctx.itemCore.write.mintTo([ctx.alice.account.address, POTION, 1n]),
                "Not authorized",
            );
            await ctx.itemCore.write.authorizeCaller([ctx.bob.account.address]);
            await ctx.itemCore.write.mintTo([ctx.alice.account.address, POTION, 1n], { account: ctx.bob.account });
            await rejectsWith(
                ctx.itemCore.write.burnFrom([ctx.alice.account.address, POTION, 1n], { account: ctx.bob.account }),
                "Not a burner",
            );
            await rejectsWith(
                ctx.itemCore.write.setBurner([ctx.bob.account.address, true], { account: ctx.bob.account }),
                "caller is not the owner",
            );
        });

        it("burns only consumable item types, so a burner cannot destroy anyone's gear", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await rejectsWith(
                ctx.itemCore.write.burnFrom([ctx.alice.account.address, SWORD, 1n], { account: ctx.backend.account }),
                "Only consumables can be burned",
            );
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, SWORD]), 1n);
        });

        it("announces a revoked burner", async function () {
            const ctx = await deploy();
            const hash = await ctx.itemCore.write.setBurner([ctx.backend.account.address, false]);
            const receipt = await publicClient.waitForTransactionReceipt({ hash });
            const events = parseEventLogs({ abi: ctx.itemCore.abi, logs: receipt.logs, eventName: "BurnerSet" });
            assert.equal(events.length, 1);
            assert.equal(events[0].args.allowed, false);
            await grant(ctx, ctx.alice.account.address, POTION, 1n);
            await rejectsWith(
                ctx.itemCore.write.burnFrom([ctx.alice.account.address, POTION, 1n], { account: ctx.backend.account }),
                "Not a burner",
            );
        });

        it("lets the owner revoke a caller it previously authorized", async function () {
            const ctx = await deploy();
            await ctx.itemCore.write.revokeCaller([ctx.backend.account.address]);
            await rejectsWith(
                ctx.itemCore.write.mintTo([ctx.alice.account.address, POTION, 1n], { account: ctx.backend.account }),
                "Not authorized",
            );
        });
    });

    describe("the slot registry", function () {
        it("reports whether an item type is equipment, and where it goes", async function () {
            const ctx = await deploy();
            assert.deepEqual(await ctx.itemCore.read.slotOf([SWORD]), [true, SLOT_WEAPON]);
            assert.deepEqual(await ctx.itemCore.read.slotOf([POTION]), [false, 0]);
        });

        it("refuses item type 0, which is the empty-slot sentinel", async function () {
            const ctx = await deploy();
            await rejectsWith(ctx.itemCore.write.registerItemSlot([0n, SLOT_WEAPON]), "Item type 0 reserved");
        });

        it("refuses a slot the contract does not have", async function () {
            const ctx = await deploy();
            await rejectsWith(ctx.itemCore.write.registerItemSlot([SWORD, 3]), "Unknown slot");
        });

        it("is owner- or catalog-manager-gated, not authorized-caller-gated", async function () {
            const ctx = await deploy();
            const RING = 4n;
            await rejectsWith(
                ctx.itemCore.write.registerItemSlot([RING, SLOT_TRINKET], { account: ctx.backend.account }),
                "Not the catalog manager",
            );
            await ctx.itemCore.write.setCatalogManager([ctx.bob.account.address]);
            await ctx.itemCore.write.registerItemSlot([RING, SLOT_TRINKET], { account: ctx.bob.account });
            await ctx.itemCore.write.setConsumable([5n, true], { account: ctx.bob.account });
            await ctx.itemCore.write.clearItemSlot([RING], { account: ctx.bob.account });
            assert.deepEqual(await ctx.itemCore.read.slotOf([RING]), [false, 0]);
            assert.equal(await ctx.itemCore.read.isConsumable([5n]), true);
            await rejectsWith(
                ctx.itemCore.write.setCatalogManager([ctx.bob.account.address], { account: ctx.bob.account }),
                "caller is not the owner",
            );
        });

        // An item is either equipment or a consumable, never both, or a burner could burn a
        // worn type's unequipped copies and the catalog would disagree with itself.
        it("keeps equipment and consumables apart", async function () {
            const ctx = await deploy();
            await rejectsWith(ctx.itemCore.write.registerItemSlot([POTION, SLOT_TRINKET]), "Item is a consumable");
            await rejectsWith(ctx.itemCore.write.setConsumable([SWORD, true]), "Item is equipment");
            // Clearing the flag is always allowed.
            await ctx.itemCore.write.setConsumable([SWORD, false]);
        });
    });

    describe("equipping", function () {
        it("escrows the item into the contract and records the slot", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);

            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });

            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, SWORD]), 0n);
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.itemCore.address, SWORD]), 1n);
            assert.equal(await ctx.itemCore.read.equippedItem([1n, SLOT_WEAPON]), SWORD);
            assert.deepEqual(await ctx.itemCore.read.equipmentOf([1n]), [SWORD, 0n, 0n]);
        });

        it("rejects an item that is not equipment", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, POTION, 1n);
            await rejectsWith(
                ctx.itemCore.write.equip([1n, SLOT_WEAPON, POTION], { account: ctx.alice.account }),
                "Item is not equipment",
            );
        });

        it("rejects equipment put in the wrong slot", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, PLATE, 1n);
            await rejectsWith(
                ctx.itemCore.write.equip([1n, SLOT_WEAPON, PLATE], { account: ctx.alice.account }),
                "Wrong slot for this item",
            );
        });

        it("rejects a second item in an occupied slot", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 2n);
            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });
            await rejectsWith(
                ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account }),
                "Slot already filled",
            );
        });

        it("rejects equipping a pet the caller does not own", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.bob.account.address, SWORD, 1n);
            await rejectsWith(
                ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.bob.account }),
                "Not the owner of this pet",
            );
        });

        it("will not let one copy buff two pets", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });
            // Alice owns pet 2 as well, and the sword is now escrowed rather than merely
            // flagged, so there is nothing left in her balance to equip onto it.
            await rejectsWith(
                ctx.itemCore.write.equip([2n, SLOT_WEAPON, SWORD], { account: ctx.alice.account }),
                "insufficient balance",
            );
        });

        // Items-6. Re-registering a worn type to another slot must not let a second copy
        // stack the same bonus on the same pet.
        it("will not let one pet wear the same item type in two slots", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 2n);
            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });
            await ctx.itemCore.write.registerItemSlot([SWORD, SLOT_TRINKET]);
            await rejectsWith(
                ctx.itemCore.write.equip([1n, SLOT_TRINKET, SWORD], { account: ctx.alice.account }),
                "Item already worn by this pet",
            );
            // Another pet may still wear the second copy.
            await ctx.itemCore.write.equip([2n, SLOT_TRINKET, SWORD], { account: ctx.alice.account });
        });

        // L-5. The indexer replays events in order, so the equip record must come before the
        // transfer whose receiver hook could act on it.
        it("logs the equip before the escrow transfer, and the unequip before the return", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            const order = async (hash: `0x${string}`) => {
                const receipt = await publicClient.waitForTransactionReceipt({ hash });
                return parseEventLogs({ abi: ctx.itemCore.abi, logs: receipt.logs }).map((l) => l.eventName);
            };
            assert.deepEqual(
                await order(await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account })),
                ["ItemEquipped", "TransferSingle"],
            );
            assert.deepEqual(
                await order(await ctx.itemCore.write.unequip([1n, SLOT_WEAPON], { account: ctx.alice.account })),
                ["ItemUnequipped", "TransferSingle"],
            );
        });

        // Items-5. PetCore asks this on every transfer instead of reading a fixed-size array.
        it("reports whether a pet wears anything", async function () {
            const ctx = await deploy();
            assert.equal(await ctx.itemCore.read.hasEquipment([1n]), false);
            await grant(ctx, ctx.alice.account.address, PLATE, 1n);
            await ctx.itemCore.write.equip([1n, SLOT_ARMOR, PLATE], { account: ctx.alice.account });
            assert.equal(await ctx.itemCore.read.hasEquipment([1n]), true);
            assert.equal(await ctx.itemCore.read.hasEquipment([2n]), false);
        });
    });

    describe("escrowed equipment", function () {
        // An audit finding, kept as a regression test. Burning the contract's own balance
        // would leave `_equipped` naming an item that no longer exists: `unequip` reverts
        // forever and the slot is stranded, while every battle snapshot keeps resolving
        // that item's modifier for a token nobody holds. The receipt would still verify,
        // because the catalog still declares the item, so the damage is a phantom combat
        // bonus that passes every check.
        it("cannot be burned out from under a pet", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });

            await rejectsWith(
                ctx.itemCore.write.burnFrom([ctx.itemCore.address, SWORD, 1n], { account: ctx.backend.account }),
                "Only consumables can be burned",
            );
            // Even a worn type later moved out of the slot registry and marked consumable
            // cannot be burned out of escrow.
            await ctx.itemCore.write.clearItemSlot([SWORD]);
            await ctx.itemCore.write.setConsumable([SWORD, true]);
            await rejectsWith(
                ctx.itemCore.write.burnFrom([ctx.itemCore.address, SWORD, 1n], { account: ctx.backend.account }),
                "Cannot burn escrowed equipment",
            );

            // Still held and still returnable, which is the property being protected.
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.itemCore.address, SWORD]), 1n);
            await ctx.itemCore.write.unequip([1n, SLOT_WEAPON], { account: ctx.alice.account });
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, SWORD]), 1n);
        });

        // The guard names the escrow address only; ordinary burns are the consumable path
        // and have to keep working.
        it("does not block burning a player's own balance", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, POTION, 2n);
            await ctx.itemCore.write.burnFrom([ctx.alice.account.address, POTION, 1n], {
                account: ctx.backend.account,
            });
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, POTION]), 1n);
        });
    });

    /**
     * setLoadout (1.3.0): a pet's whole loadout in one transaction, so the player signs once
     * for any mix of new gear, swaps and removals.
     */
    describe("setting a whole loadout", function () {
        const RING = 4n;
        const AXE = 5n;
        async function geared() {
            const ctx = await deploy();
            await ctx.itemCore.write.registerItemSlot([RING, SLOT_TRINKET]);
            await ctx.itemCore.write.registerItemSlot([AXE, SLOT_WEAPON]);
            for (const item of [SWORD, PLATE, RING, AXE]) await grant(ctx, ctx.alice.account.address, item, 1n);
            return ctx;
        }
        const events = async (ctx: Awaited<ReturnType<typeof deploy>>, hash: `0x${string}`) => {
            const receipt = await publicClient.waitForTransactionReceipt({ hash });
            return parseEventLogs({ abi: ctx.itemCore.abi, logs: receipt.logs })
                .filter((l) => l.eventName === "ItemEquipped" || l.eventName === "ItemUnequipped")
                .map((l) => `${l.eventName}:${(l.args as { slot: number }).slot}:${(l.args as { itemType: bigint }).itemType}`);
        };

        it("cannot be made to hand out one item twice by an owner's receiver hook", async function () {
            const ctx = await geared();
            // Bob's pet wears a ring: one ring in escrow is his.
            await grant(ctx, ctx.bob.account.address, RING, 1n);
            await ctx.itemCore.write.equip([3n, SLOT_TRINKET, RING], { account: ctx.bob.account });

            // A contract owns pet 4 and gears it with a sword and a ring of its own.
            const thief = await viem.deployContract("MockReentrantGearOwner", [ctx.itemCore.address]);
            await ctx.petCore.write.createPet(["pet4", 1234567890123456n, 3, 0, 0, 0n, 0n]);
            await ctx.petCore.write.mintTo([thief.address, 4n]);
            await grant(ctx, thief.address, SWORD, 1n);
            await grant(ctx, thief.address, RING, 1n);
            await thief.write.equip([4n, SLOT_WEAPON, SWORD]);
            await thief.write.equip([4n, SLOT_TRINKET, RING]);

            // Emptying both: the sword's return re-enters and unequips the ring first.
            await thief.write.setLoadoutReentering([4n, [0n, 0n, 0n], SLOT_TRINKET]);

            assert.deepEqual(await ctx.itemCore.read.equipmentOf([4n]), [0n, 0n, 0n]);
            // One ring back, not two: Bob's is still in escrow, and he can still take it off.
            assert.equal(await ctx.itemCore.read.balanceOf([thief.address, RING]), 1n);
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.itemCore.address, RING]), 1n);
            await ctx.itemCore.write.unequip([3n, SLOT_TRINKET], { account: ctx.bob.account });
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.bob.account.address, RING]), 1n);
        });

        it("fills all three slots at once, escrowing each item", async function () {
            const ctx = await geared();
            await ctx.itemCore.write.setLoadout([1n, [SWORD, PLATE, RING]], { account: ctx.alice.account });

            assert.deepEqual(await ctx.itemCore.read.equipmentOf([1n]), [SWORD, PLATE, RING]);
            for (const item of [SWORD, PLATE, RING]) {
                assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, item]), 0n);
                assert.equal(await ctx.itemCore.read.balanceOf([ctx.itemCore.address, item]), 1n);
            }
        });

        it("swaps a filled slot, empties another and leaves an unchanged one alone, in one transaction", async function () {
            const ctx = await geared();
            await ctx.itemCore.write.setLoadout([1n, [SWORD, PLATE, RING]], { account: ctx.alice.account });

            const hash = await ctx.itemCore.write.setLoadout([1n, [AXE, PLATE, 0n]], { account: ctx.alice.account });

            assert.deepEqual(await ctx.itemCore.read.equipmentOf([1n]), [AXE, PLATE, 0n]);
            // The sword and the ring came back; the plate never moved.
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, SWORD]), 1n);
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, RING]), 1n);
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, AXE]), 0n);
            // Every removal is logged before any equip, so the indexer replays to the same state.
            assert.deepEqual(await events(ctx, hash), [
                `ItemUnequipped:${SLOT_WEAPON}:${SWORD}`,
                `ItemUnequipped:${SLOT_TRINKET}:${RING}`,
                `ItemEquipped:${SLOT_WEAPON}:${AXE}`,
            ]);
        });

        it("does nothing for a loadout the pet already wears", async function () {
            const ctx = await geared();
            await ctx.itemCore.write.setLoadout([1n, [SWORD, 0n, 0n]], { account: ctx.alice.account });
            const hash = await ctx.itemCore.write.setLoadout([1n, [SWORD, 0n, 0n]], { account: ctx.alice.account });
            assert.deepEqual(await events(ctx, hash), []);
            assert.deepEqual(await ctx.itemCore.read.equipmentOf([1n]), [SWORD, 0n, 0n]);
        });

        it("refuses another wallet's pet", async function () {
            const ctx = await geared();
            await rejectsWith(
                ctx.itemCore.write.setLoadout([3n, [SWORD, 0n, 0n]], { account: ctx.alice.account }),
                "Not the owner of this pet",
            );
        });

        it("refuses an item in the wrong slot, or one that is not equipment, before anything moves", async function () {
            const ctx = await geared();
            await ctx.itemCore.write.setLoadout([1n, [SWORD, 0n, 0n]], { account: ctx.alice.account });
            await rejectsWith(
                ctx.itemCore.write.setLoadout([1n, [AXE, SWORD, 0n]], { account: ctx.alice.account }),
                "Wrong slot for this item",
            );
            await grant(ctx, ctx.alice.account.address, POTION, 1n);
            await rejectsWith(
                ctx.itemCore.write.setLoadout([1n, [AXE, 0n, POTION]], { account: ctx.alice.account }),
                "Item is not equipment",
            );
            // The refused calls changed nothing: the sword is still worn and the axe still held.
            assert.deepEqual(await ctx.itemCore.read.equipmentOf([1n]), [SWORD, 0n, 0n]);
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, AXE]), 1n);
        });

        it("refuses one item type in two slots", async function () {
            const ctx = await geared();
            // Re-registered to the trinket slot, the sword could otherwise be asked for twice.
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await rejectsWith(
                ctx.itemCore.write.setLoadout([1n, [SWORD, 0n, SWORD]], { account: ctx.alice.account }),
                "Item already worn by this pet",
            );
        });

        it("reverts the whole loadout when one item is not held, so nothing is half done", async function () {
            const ctx = await geared();
            await ctx.itemCore.write.setLoadout([1n, [SWORD, 0n, 0n]], { account: ctx.alice.account });
            // Pet 2 has no plate of its own to take: alice's only plate is about to be asked for twice.
            await ctx.itemCore.write.setLoadout([2n, [0n, PLATE, 0n]], { account: ctx.alice.account });
            await assert.rejects(ctx.itemCore.write.setLoadout([1n, [AXE, PLATE, 0n]], { account: ctx.alice.account }));
            assert.deepEqual(await ctx.itemCore.read.equipmentOf([1n]), [SWORD, 0n, 0n]);
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, AXE]), 1n);
        });

        it("still keeps a geared pet from being transferred", async function () {
            const ctx = await geared();
            await ctx.itemCore.write.setLoadout([1n, [0n, PLATE, 0n]], { account: ctx.alice.account });
            assert.equal(await ctx.itemCore.read.hasEquipment([1n]), true);
            await ctx.itemCore.write.setLoadout([1n, [0n, 0n, 0n]], { account: ctx.alice.account });
            assert.equal(await ctx.itemCore.read.hasEquipment([1n]), false);
        });
    });

    describe("unequipping", function () {
        it("returns the item to the pet's owner", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });

            await ctx.itemCore.write.unequip([1n, SLOT_WEAPON], { account: ctx.alice.account });

            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, SWORD]), 1n);
            assert.equal(await ctx.itemCore.read.equippedItem([1n, SLOT_WEAPON]), 0n);
        });

        it("rejects an empty slot", async function () {
            const ctx = await deploy();
            await rejectsWith(
                ctx.itemCore.write.unequip([1n, SLOT_ARMOR], { account: ctx.alice.account }),
                "Slot is empty",
            );
        });

        it("rejects a caller who does not own the pet", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });
            await rejectsWith(
                ctx.itemCore.write.unequip([1n, SLOT_WEAPON], { account: ctx.bob.account }),
                "Not the owner of this pet",
            );
        });

        // Only reachable with the transfer guard switched off, which is what makes it worth
        // keeping: paying the pet's current owner is what stops an item being stranded behind
        // a pet its equipper can no longer reach, and that has to hold in the one
        // configuration where a geared pet can still change hands.
        it("hands gear to the pet's new owner when the transfer guard is disabled", async function () {
            const ctx = await deploy();
            await ctx.petCore.write.setItemCore([ZERO_ADDRESS]);
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });

            await ctx.petCore.write.transferFrom([ctx.alice.account.address, ctx.bob.account.address, 1n], {
                account: ctx.alice.account,
            });

            await rejectsWith(
                ctx.itemCore.write.unequip([1n, SLOT_WEAPON], { account: ctx.alice.account }),
                "Not the owner of this pet",
            );
            await ctx.itemCore.write.unequip([1n, SLOT_WEAPON], { account: ctx.bob.account });

            assert.equal(await ctx.itemCore.read.balanceOf([ctx.bob.account.address, SWORD]), 1n);
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, SWORD]), 0n);
        });

        // For an owner whose own wallet can no longer take ERC-1155 tokens: unequip's delivery
        // check would revert, and a geared pet cannot be transferred, so the pet would be stuck.
        it("sends the item where the pet's owner names with unequipTo", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });

            await ctx.itemCore.write.unequipTo([1n, SLOT_WEAPON, ctx.bob.account.address], { account: ctx.alice.account });

            assert.equal(await ctx.itemCore.read.balanceOf([ctx.bob.account.address, SWORD]), 1n);
            assert.equal(await ctx.itemCore.read.equippedItem([1n, SLOT_WEAPON]), 0n);
        });

        it("refuses unequipTo from anyone but the pet's owner, and to the zero address", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });

            await rejectsWith(
                ctx.itemCore.write.unequipTo([1n, SLOT_WEAPON, ctx.bob.account.address], { account: ctx.bob.account }),
                "Not the owner of this pet",
            );
            await rejectsWith(
                ctx.itemCore.write.unequipTo([1n, SLOT_WEAPON, ZERO_ADDRESS], { account: ctx.alice.account }),
                "Zero address",
            );
        });
    });

    /**
     * Nothing that arrives here outside equip could ever leave: another contract's tokens have
     * no way out, and an item of ours sent directly has no slot for unequip to return it from.
     */
    describe("deposits", function () {
        it("refuses an item sent in directly rather than equipped", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await rejectsWith(
                ctx.itemCore.write.safeTransferFrom(
                    [ctx.alice.account.address, ctx.itemCore.address, SWORD, 1n, "0x"],
                    { account: ctx.alice.account },
                ),
                "ItemCore only escrows equipped items",
            );
            await rejectsWith(
                ctx.itemCore.write.safeBatchTransferFrom(
                    [ctx.alice.account.address, ctx.itemCore.address, [SWORD], [1n], "0x"],
                    { account: ctx.alice.account },
                ),
                "ItemCore only escrows equipped items",
            );
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, SWORD]), 1n);
        });

        // L-4. Escrow used to be recognised by a tag in the transfer data, which was public:
        // anyone could attach it and strand an item with no slot to come back from. Now a
        // storage flag that only equip sets decides, so the old tag means nothing.
        it("refuses a direct transfer that carries the old escrow tag", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            const tag = encodeAbiParameters([{ type: "bytes32" }], [keccak256(toBytes("CRYPTOPETS_ITEM_EQUIP_ESCROW"))]);
            await rejectsWith(
                ctx.itemCore.write.safeTransferFrom(
                    [ctx.alice.account.address, ctx.itemCore.address, SWORD, 1n, tag],
                    { account: ctx.alice.account },
                ),
                "ItemCore only escrows equipped items",
            );
        });

        it("refuses another contract's ERC-1155 tokens", async function () {
            const ctx = await deploy();
            const otherImpl = await viem.deployContract("ItemCore");
            const otherProxy = await viem.deployContract("ERC1967Proxy", [
                otherImpl.address,
                encodeFunctionData({
                    abi: otherImpl.abi,
                    functionName: "initialize",
                    args: [ctx.petCore.address, ctx.owner.account.address],
                }),
            ]);
            const other = await viem.getContractAt("ItemCore", otherProxy.address);
            await other.write.authorizeCaller([ctx.owner.account.address]);
            await other.write.mintTo([ctx.alice.account.address, SWORD, 1n]);

            await rejectsWith(
                other.write.safeTransferFrom(
                    [ctx.alice.account.address, ctx.itemCore.address, SWORD, 1n, "0x"],
                    { account: ctx.alice.account },
                ),
                "ItemCore only escrows equipped items",
            );
        });
    });

    /**
     * Pets and items are separate assets, and until this existed only the UI said so.
     * `unequip` pays whoever owns the pet, so a transferFrom sent straight to the contract
     * handed the gear over with it — no warning, no record, nothing a frontend could stop.
     */
    describe("the transfer guard", function () {
        it("refuses to move a pet with anything equipped", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });

            await rejectsWith(
                ctx.petCore.write.transferFrom(
                    [ctx.alice.account.address, ctx.bob.account.address, 1n],
                    { account: ctx.alice.account },
                ),
                "Unequip items before transferring",
            );
            assert.equal(
                (await ctx.petCore.read.ownerOf([1n])).toLowerCase(),
                ctx.alice.account.address.toLowerCase(),
            );
        });

        // safeTransferFrom is a separate entry point, and a guard that only covered
        // transferFrom would be trivially sidestepped by using the other one.
        it("refuses safeTransferFrom too, not just transferFrom", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, PLATE, 1n);
            await ctx.itemCore.write.equip([1n, SLOT_ARMOR, PLATE], { account: ctx.alice.account });

            await rejectsWith(
                ctx.petCore.write["safeTransferFrom"](
                    [ctx.alice.account.address, ctx.bob.account.address, 1n],
                    { account: ctx.alice.account },
                ),
                "Unequip items before transferring",
            );
        });

        it("lets a bare pet move", async function () {
            const ctx = await deploy();
            await ctx.petCore.write.transferFrom(
                [ctx.alice.account.address, ctx.bob.account.address, 1n],
                { account: ctx.alice.account },
            );
            assert.equal(
                (await ctx.petCore.read.ownerOf([1n])).toLowerCase(),
                ctx.bob.account.address.toLowerCase(),
            );
        });

        it("lets the pet move once it has been stripped", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });
            await ctx.itemCore.write.unequip([1n, SLOT_WEAPON], { account: ctx.alice.account });

            await ctx.petCore.write.transferFrom(
                [ctx.alice.account.address, ctx.bob.account.address, 1n],
                { account: ctx.alice.account },
            );

            // The item stayed behind, which is the whole point: separate assets.
            assert.equal(
                (await ctx.petCore.read.ownerOf([1n])).toLowerCase(),
                ctx.bob.account.address.toLowerCase(),
            );
            assert.equal(await ctx.itemCore.read.balanceOf([ctx.alice.account.address, SWORD]), 1n);
        });

        // Gear on one pet must not freeze another. The guard is keyed on the token being
        // moved, and an owner-wide check would be an easy thing to write by accident.
        it("does not block a different pet owned by the same wallet", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });

            await ctx.petCore.write.transferFrom(
                [ctx.alice.account.address, ctx.bob.account.address, 2n],
                { account: ctx.alice.account },
            );
            assert.equal(
                (await ctx.petCore.read.ownerOf([2n])).toLowerCase(),
                ctx.bob.account.address.toLowerCase(),
            );
        });

        // Minting is from the zero address, where no pet exists yet to carry gear. If the
        // guard ran there it would break every mint, since equipmentOf would be read for a
        // token that has no owner.
        it("leaves minting alone", async function () {
            const ctx = await deploy();
            await ctx.petCore.write.createPet(["pet4", 1234567890123456n, 3, 0, 0, 0n, 0n]);
            await ctx.petCore.write.mintTo([ctx.alice.account.address, 4n]);
            assert.equal(
                (await ctx.petCore.read.ownerOf([4n])).toLowerCase(),
                ctx.alice.account.address.toLowerCase(),
            );
        });

        // The escape hatch. A wrong or broken ItemCore address would otherwise freeze every
        // pet in the collection permanently, since the check is on the only transfer path.
        it("is disabled by an unset ItemCore, so a bad address cannot freeze the collection", async function () {
            const ctx = await deploy();
            await grant(ctx, ctx.alice.account.address, SWORD, 1n);
            await ctx.itemCore.write.equip([1n, SLOT_WEAPON, SWORD], { account: ctx.alice.account });

            await ctx.petCore.write.setItemCore([ZERO_ADDRESS]);

            await ctx.petCore.write.transferFrom(
                [ctx.alice.account.address, ctx.bob.account.address, 1n],
                { account: ctx.alice.account },
            );
            assert.equal(
                (await ctx.petCore.read.ownerOf([1n])).toLowerCase(),
                ctx.bob.account.address.toLowerCase(),
            );
        });

        it("is only settable by the owner", async function () {
            const ctx = await deploy();
            await rejectsWith(
                ctx.petCore.write.setItemCore([ZERO_ADDRESS], { account: ctx.alice.account }),
                "Ownable: caller is not the owner",
            );
        });
    });

    /** NFT-8 and L-10: marketplaces cache item metadata, so changes are announced. */
    describe("metadata announcements", function () {
        it("announces a new item URI for every id at once", async function () {
            const ctx = await deploy();
            const hash = await ctx.itemCore.write.setUri(["https://items.example/{id}.json"]);
            const receipt = await publicClient.waitForTransactionReceipt({ hash });
            const logs = parseEventLogs({ abi: ctx.itemCore.abi, logs: receipt.logs, eventName: "BatchMetadataUpdate" });
            assert.equal(logs.length, 1);
            assert.equal(logs[0].args._fromTokenId, 0n);
            assert.equal(logs[0].args._toTokenId, 2n ** 256n - 1n);
        });

        it("lets the item wallet or catalog manager announce changed items, and nobody else", async function () {
            const ctx = await deploy();
            const hash = await ctx.itemCore.write.announceItemChange([[SWORD, PLATE]], { account: ctx.backend.account });
            const receipt = await publicClient.waitForTransactionReceipt({ hash });
            const logs = parseEventLogs({ abi: ctx.itemCore.abi, logs: receipt.logs, eventName: "URI" });
            assert.deepEqual(logs.map((l) => l.args.id), [SWORD, PLATE]);
            assert.equal(logs[0].args.value, "https://api.cryptopets.io/items/{id}.json");

            await ctx.itemCore.write.setCatalogManager([ctx.bob.account.address]);
            await ctx.itemCore.write.announceItemChange([[SWORD]], { account: ctx.bob.account });
            await rejectsWith(
                ctx.itemCore.write.announceItemChange([[SWORD]], { account: ctx.alice.account }),
                "Not authorized",
            );
        });
    });
});
