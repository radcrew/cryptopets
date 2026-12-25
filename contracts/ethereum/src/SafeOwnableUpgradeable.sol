// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/StorageSlotUpgradeable.sol";

/**
 * @title SafeOwnableUpgradeable
 * @dev OwnableUpgradeable with a two-step handover and no way to renounce, for the UUPS
 *      proxies (PetCore, GameLogic, ItemCore).
 *
 *      The owner of these proxies is the only account that can replace their code, so losing
 *      it loses every future fix. With plain Ownable a transfer to a mistyped address, or a
 *      single call to renounceOwnership, does that for good. Here a transfer only names a
 *      pending owner, nothing changes until that address accepts from itself, and renouncing
 *      is refused outright.
 *
 *      OpenZeppelin added Ownable2StepUpgradeable in 4.8, and this repository pins the
 *      upgradeable package at 4.7.3. The pending owner is kept in a hashed storage slot of its
 *      own rather than in a state variable, so adding this base to a deployed proxy moves
 *      nothing in its storage layout and uses none of its `__gap`.
 *
 *      This base must never declare a state variable. It sits between OwnableUpgradeable and
 *      each proxy's own storage in PetCore, GameLogic and ItemCore, and takes up no slots, so a
 *      variable added here would shift every slot after it in all three. Anything new goes in
 *      its own hashed slot, as PENDING_OWNER_SLOT does. For the same reason, do not swap it for
 *      OpenZeppelin's Ownable2StepUpgradeable on a deployed proxy: that adds 50 slots here, and
 *      allows renouncing again.
 */
abstract contract SafeOwnableUpgradeable is OwnableUpgradeable {
    bytes32 private constant PENDING_OWNER_SLOT =
        bytes32(uint256(keccak256("cryptopets.SafeOwnableUpgradeable.pendingOwner")) - 1);

    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);

    /// @notice The address a transfer has named and that has not accepted yet, or zero.
    function pendingOwner() public view returns (address) {
        return StorageSlotUpgradeable.getAddressSlot(PENDING_OWNER_SLOT).value;
    }

    /// @notice Name `newOwner` as the next owner. Ownership moves when it calls acceptOwnership.
    /// @dev Naming zero cancels a pending transfer.
    function transferOwnership(address newOwner) public virtual override onlyOwner {
        StorageSlotUpgradeable.getAddressSlot(PENDING_OWNER_SLOT).value = newOwner;
        emit OwnershipTransferStarted(owner(), newOwner);
    }

    /// @notice Take ownership after the current owner has named the caller.
    function acceptOwnership() external {
        require(msg.sender == pendingOwner(), "Caller is not the pending owner");
        _transferOwnership(msg.sender);
    }

    /// @notice Always reverts. An ownerless proxy could never be upgraded or reconfigured again.
    function renounceOwnership() public pure override {
        revert("Renouncing ownership is disabled");
    }

    function _transferOwnership(address newOwner) internal virtual override {
        delete StorageSlotUpgradeable.getAddressSlot(PENDING_OWNER_SLOT).value;
        super._transferOwnership(newOwner);
    }
}
