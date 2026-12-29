import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";

import { dnaForTier, everySpecies, geneTotal, TIER_COUNT, tierFor } from "../scripts/airdrop-pets.js";

/** GameConfig's default cut points, and a stricter set, to hold the DNA to either. */
const CUTS = [
    [298, 347, 390, 430, 459, 492],
    [100, 200, 300, 400, 500, 590],
];

/** A seeded random, so a failure names the DNA it failed on again. */
const seeded = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed / 2 ** 31;
};

/**
 * An airdropped pet is created with the tier it is told, so its DNA must earn that tier under
 * DnaLib itself, or the pet would show a tier its genes contradict.
 */
describe("Airdrop pets", function () {
    it("makes DNA whose genes earn each tier, under DnaLib's own rules", async function () {
        const { viem } = await network.connect();
        const harness = await viem.deployContract("DnaLibHarness");
        const random = seeded(7);
        for (const cuts of CUTS) {
            for (let tier = 1; tier <= TIER_COUNT; tier++) {
                for (let n = 0; n < 6; n++) {
                    const dna = dnaForTier(tier, cuts, random);
                    assert.ok(dna < 10n ** 24n, `${dna} has more than 24 digits`);
                    const total = await harness.read.geneTotal([dna]);
                    assert.equal(Number(total), geneTotal(dna));
                    assert.equal(await harness.read.tierFor([total, cuts as never]), tier, `${dna} under ${cuts}`);
                    assert.equal(tierFor(Number(total), cuts), tier);
                }
            }
        }
    });

    it("lists one pet of every species, named for its animal, with every tier about as often", function () {
        const pets = everySpecies();
        assert.equal(pets.length, 120);
        assert.deepEqual(new Set(pets.map((p) => p.speciesId)).size, 120);
        // A 3.0 species id is body speciesId % 8 and animal speciesId >> 3.
        assert.equal(pets[0]!.name, "Bear");
        assert.equal(pets[8]!.name, "Ox");
        assert.equal(pets[2]!.name, "Fox");
        for (let tier = 1; tier <= TIER_COUNT; tier++) {
            const count = pets.filter((p) => p.tier === tier).length;
            assert.ok(count === 17 || count === 18, `${count} pets of tier ${tier}`);
        }
    });
});
