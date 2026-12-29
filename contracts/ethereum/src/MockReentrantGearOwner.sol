// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IItemCoreGear {
    function equip(uint256 petId, uint8 slot, uint256 itemType) external;
    function unequip(uint256 petId, uint8 slot) external;
    function setLoadout(uint256 petId, uint256[3] calldata itemTypes) external;
}

/// @dev Test-only contract wallet that owns a pet and, when ItemCore returns it an item during
///      setLoadout, re-enters to unequip another slot of the same pet. Used to show that a
///      receiver hook cannot make setLoadout hand out an item twice, which would take it from
///      another pet's escrow. Never deployed anywhere real.
contract MockReentrantGearOwner {
    IItemCoreGear public immutable itemCore;
    uint256 private _petId;
    uint8 private _slot;
    bool private _armed;

    constructor(IItemCoreGear itemCore_) {
        itemCore = itemCore_;
    }

    function equip(uint256 petId, uint8 slot, uint256 itemType) external {
        itemCore.equip(petId, slot, itemType);
    }

    /// @notice Calls setLoadout, and on the first item it returns, unequips `slot` from inside the hook.
    function setLoadoutReentering(uint256 petId, uint256[3] calldata itemTypes, uint8 slot) external {
        _petId = petId;
        _slot = slot;
        _armed = true;
        itemCore.setLoadout(petId, itemTypes);
        _armed = false;
    }

    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external returns (bytes4) {
        if (_armed && msg.sender == address(itemCore)) {
            _armed = false;
            itemCore.unequip(_petId, _slot);
        }
        return this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return this.onERC1155BatchReceived.selector;
    }
}
