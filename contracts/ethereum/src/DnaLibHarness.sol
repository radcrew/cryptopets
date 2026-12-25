// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./DnaLib.sol";

/**
 * @title DnaLibHarness
 * @dev Test-only. DnaLib's functions are internal, so tests reach them through this
 *      contract to check the gene total and the tier at every cut point. Never deployed
 *      by the deployment scripts.
 */
contract DnaLibHarness {
    function geneTotal(uint256 dna) external pure returns (uint256) {
        return DnaLib.geneTotal(dna);
    }

    function tierFor(uint256 total, uint16[6] calldata cuts) external pure returns (uint8) {
        return DnaLib.tierFor(total, cuts);
    }
}
