// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IStarterMint {
    function requestMintStarter(string calldata name_) external payable returns (uint256);
    function cancelMint(uint256 requestId) external;
}

/// @dev Test-only contract wallet with no way to receive ether, standing in for a smart
///      wallet that refuses payments. Used to show that a refund it refuses cannot make a
///      cancel revert. Never deployed anywhere real.
contract MockRefusingWallet {
    function requestMint(IStarterMint gameLogic, string calldata name_) external payable returns (uint256) {
        return gameLogic.requestMintStarter{value: msg.value}(name_);
    }

    function cancelMint(IStarterMint gameLogic, uint256 requestId) external {
        gameLogic.cancelMint(requestId);
    }
}
