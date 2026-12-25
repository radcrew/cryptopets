import assert from "node:assert/strict";
import { describe, it } from "node:test";

import hre from "hardhat";

/**
 * EIP-170 caps deployed code at 24,576 bytes on every chain this project targets. The local
 * Hardhat network allows unlimited contract size (hardhat.config.ts), so without this check a
 * contract could grow past the limit, pass every test here and then fail to deploy.
 * GameLogic is the one closest to it.
 */
const EIP_170_LIMIT = 24_576;

const PRODUCTION_CONTRACTS = [
    "PetCore",
    "GameLogic",
    "GameConfig",
    "ItemCore",
    "ItemShop",
    "BattleBatchRegistry",
    "SeasonRewardDistributor",
    "CryptoPetsToken",
];

describe("deployed bytecode size", function () {
    for (const name of PRODUCTION_CONTRACTS) {
        it(`keeps ${name} under the 24,576-byte limit`, async function () {
            const artifact = await hre.artifacts.readArtifact(name);
            const size = (artifact.deployedBytecode.length - 2) / 2;
            assert(size > 0, `${name} has no deployed bytecode`);
            assert(size <= EIP_170_LIMIT, `${name} is ${size} bytes, over the ${EIP_170_LIMIT}-byte limit`);
        });
    }
});
