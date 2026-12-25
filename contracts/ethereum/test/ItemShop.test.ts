import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { encodeFunctionData, parseEventLogs } from "viem";

/** Asserts a call reverted, and that the revert carried `reason`. */
async function rejectsWith(promise: Promise<unknown>, reason: string): Promise<void> {
    await assert.rejects(promise, (error: unknown) => {
        const text = String(error);
        assert.ok(text.includes(reason), `expected a revert containing ${JSON.stringify(reason)}, got:\n${text}`);
        return true;
    });
}

/**
 * ItemShop sells ItemCore items for ETH at owner-set prices and mints them straight to the
 * buyer. What matters most: nothing is sold without a price, the buyer pays exactly the
 * price, a pause stops sales, and only the owner can price, pause or withdraw.
 */
describe("ItemShop", async function () {
    const { viem } = await network.connect();

    const TONIC = 110n;
    const SWORD = 1n;
    const PRICE = 2_000_000_000_000_000n; // 0.002 ETH

    async function deploy() {
        const [owner, alice, bob] = await viem.getWalletClients();
        const config = await viem.deployContract("GameConfig", [owner.account.address]);

        const petCoreImpl = await viem.deployContract("PetCore");
        const petCoreProxy = await viem.deployContract("ERC1967Proxy", [
            petCoreImpl.address,
            encodeFunctionData({ abi: petCoreImpl.abi, functionName: "initialize", args: [config.address, owner.account.address] }),
        ]);

        const itemCoreImpl = await viem.deployContract("ItemCore");
        const itemCoreProxy = await viem.deployContract("ERC1967Proxy", [
            itemCoreImpl.address,
            encodeFunctionData({ abi: itemCoreImpl.abi, functionName: "initialize", args: [petCoreProxy.address, owner.account.address] }),
        ]);
        const itemCore = await viem.getContractAt("ItemCore", itemCoreProxy.address);

        const shop = await viem.deployContract("ItemShop", [itemCore.address, owner.account.address]);
        await itemCore.write.authorizeCaller([shop.address]);
        await shop.write.setPrice([TONIC, PRICE]);

        return { itemCore, shop, owner, alice, bob };
    }

    async function eventsOf(contract: any, hash: `0x${string}`, eventName: string) {
        const publicClient = await viem.getPublicClient();
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        return parseEventLogs({ abi: contract.abi, logs: receipt.logs, eventName, strict: false }) as any[];
    }

    it("sells an item at its price and mints it to the buyer", async function () {
        const { itemCore, shop, alice } = await deploy();
        const publicClient = await viem.getPublicClient();

        const hash = await shop.write.buy([TONIC, 3n], { account: alice.account, value: PRICE * 3n });
        const bought = await eventsOf(shop, hash, "Purchased");
        assert.equal(bought[0].args.buyer.toLowerCase(), alice.account.address.toLowerCase());
        assert.equal(bought[0].args.itemType, TONIC);
        assert.equal(bought[0].args.quantity, 3n);
        assert.equal(bought[0].args.paid, PRICE * 3n);

        assert.equal(await itemCore.read.balanceOf([alice.account.address, TONIC]), 3n);
        assert.equal(await publicClient.getBalance({ address: shop.address }), PRICE * 3n);
    });

    it("requires exactly the price times the quantity", async function () {
        const { shop, alice } = await deploy();
        await rejectsWith(shop.write.buy([TONIC, 2n], { account: alice.account, value: PRICE * 2n - 1n }), "Wrong payment");
        await rejectsWith(shop.write.buy([TONIC, 2n], { account: alice.account, value: PRICE * 2n + 1n }), "Wrong payment");
    });

    it("refuses an item without a price, and quantities outside 1 to 100", async function () {
        const { shop, alice } = await deploy();
        await rejectsWith(shop.write.buy([SWORD, 1n], { account: alice.account, value: 0n }), "Item not for sale");
        await rejectsWith(shop.write.buy([TONIC, 0n], { account: alice.account, value: 0n }), "Invalid quantity");
        await rejectsWith(shop.write.buy([TONIC, 101n], { account: alice.account, value: PRICE * 101n }), "Invalid quantity");
        await shop.write.buy([TONIC, 100n], { account: alice.account, value: PRICE * 100n });
    });

    it("lets only the owner set prices, and a zero price takes an item off sale", async function () {
        const { shop, owner, alice } = await deploy();
        await rejectsWith(shop.write.setPrice([SWORD, PRICE], { account: alice.account }), "OwnableUnauthorizedAccount");

        const set = await eventsOf(shop, await shop.write.setPrice([SWORD, PRICE * 5n], { account: owner.account }), "PriceSet");
        assert.equal(set[0].args.itemType, SWORD);
        assert.equal(set[0].args.price, PRICE * 5n);
        assert.equal(await shop.read.priceOf([SWORD]), PRICE * 5n);
        await shop.write.buy([SWORD, 1n], { account: alice.account, value: PRICE * 5n });

        await shop.write.setPrice([SWORD, 0n], { account: owner.account });
        await rejectsWith(shop.write.buy([SWORD, 1n], { account: alice.account, value: PRICE * 5n }), "Item not for sale");
    });

    it("stops sales while paused", async function () {
        const { shop, owner, alice } = await deploy();
        await rejectsWith(shop.write.pause({ account: alice.account }), "OwnableUnauthorizedAccount");
        await shop.write.pause({ account: owner.account });
        await rejectsWith(shop.write.buy([TONIC, 1n], { account: alice.account, value: PRICE }), "EnforcedPause");
        await shop.write.unpause({ account: owner.account });
        await shop.write.buy([TONIC, 1n], { account: alice.account, value: PRICE });
    });

    it("cannot sell until ItemCore authorizes it", async function () {
        const { itemCore, shop, owner, alice } = await deploy();
        await itemCore.write.revokeCaller([shop.address], { account: owner.account });
        await rejectsWith(shop.write.buy([TONIC, 1n], { account: alice.account, value: PRICE }), "Not authorized");
    });

    it("sends the whole balance to the owner on withdraw", async function () {
        const { shop, owner, alice, bob } = await deploy();
        const publicClient = await viem.getPublicClient();
        await shop.write.buy([TONIC, 4n], { account: alice.account, value: PRICE * 4n });

        await rejectsWith(shop.write.withdraw({ account: bob.account }), "OwnableUnauthorizedAccount");
        const withdrawn = await eventsOf(shop, await shop.write.withdraw({ account: owner.account }), "Withdrawn");
        assert.equal(withdrawn[0].args.to.toLowerCase(), owner.account.address.toLowerCase());
        assert.equal(withdrawn[0].args.amount, PRICE * 4n);
        assert.equal(await publicClient.getBalance({ address: shop.address }), 0n);
    });

    it("hands ownership over in two steps and refuses to renounce it", async function () {
        const { shop, owner, alice, bob } = await deploy();
        await shop.write.transferOwnership([alice.account.address], { account: owner.account });
        assert.equal((await shop.read.owner()).toLowerCase(), owner.account.address.toLowerCase());
        await rejectsWith(shop.write.acceptOwnership({ account: bob.account }), "OwnableUnauthorizedAccount");
        await shop.write.acceptOwnership({ account: alice.account });
        assert.equal((await shop.read.owner()).toLowerCase(), alice.account.address.toLowerCase());
        await rejectsWith(shop.read.renounceOwnership({ account: alice.account }), "Renouncing ownership is disabled");
    });

    it("refuses a zero ItemCore address", async function () {
        const [owner] = await viem.getWalletClients();
        await rejectsWith(
            viem.deployContract("ItemShop", ["0x0000000000000000000000000000000000000000", owner.account.address]),
            "Zero address",
        );
    });
});
