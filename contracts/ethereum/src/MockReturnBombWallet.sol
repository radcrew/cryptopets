// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./MockRefusingWallet.sol";

/// @dev Test-only contract wallet that answers every payment with a huge revert payload, as a
///      hostile smart wallet would. A caller that copies return data pays to expand its own
///      memory to the payload's size, which is how a refund to this wallet used to make even
///      the owner's cancel run out of gas. Never deployed anywhere real.
contract MockReturnBombWallet {
    function requestMint(IStarterMint gameLogic, string calldata name_) external payable returns (uint256) {
        return gameLogic.requestMintStarter{value: msg.value}(name_);
    }

    function cancelMint(IStarterMint gameLogic, uint256 requestId) external {
        gameLogic.cancelMint(requestId);
    }

    /// @dev Spends about half the gas it is given growing a revert payload, sized so that
    ///      copying it would cost the caller about as much again. Deliberately not simple: the
    ///      point of this test wallet is a receive function that does real work.
    // solhint-disable-next-line no-complex-fallback
    receive() external payable {
        uint256 words = _sqrt(gasleft() * 256);
        // solhint-disable-next-line no-inline-assembly
        assembly {
            revert(0, mul(words, 32))
        }
    }

    function _sqrt(uint256 x) private pure returns (uint256 y) {
        y = x;
        uint256 z = (x + 1) / 2;
        while (z < y) {
            y = z;
            z = (x / z + z) / 2;
        }
    }
}
