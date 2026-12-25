// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";

/// @dev The one ItemCore function the shop calls. Declared here rather than importing
///      ItemCore, which is built on the 4.x upgradeable OpenZeppelin contracts, so this
///      contract can use OpenZeppelin 5 like the other non-upgradeable contracts.
interface IItemCoreMinter {
    function mintTo(address to, uint256 itemType, uint256 quantity) external;
}

/**
 * @title ItemShop
 * @dev Sells ItemCore items, such as XP tonics and battle gear, for ETH at prices the owner
 *      sets. Each purchase mints straight to the buyer through ItemCore, which must list
 *      this contract as an authorized caller.
 *
 *      Not upgradeable, and it holds no player money: every wei it receives is the price of
 *      an item already delivered, so the owner may withdraw the whole balance. A price of
 *      zero means the item is not for sale.
 *
 *      The daily limit on shop tonics is not enforced here. Tonics are used through the
 *      backend, because XP lives off chain, and the limit sits in GameConfig.
 */
contract ItemShop is Ownable2Step, Pausable {
    /// @notice The most of one item a single purchase may buy.
    uint256 public constant MAX_PER_PURCHASE = 100;

    IItemCoreMinter public immutable itemCore;

    /// @notice The price of one of each item type, in wei. Zero means not for sale.
    mapping(uint256 => uint256) public priceOf;

    event PriceSet(uint256 indexed itemType, uint256 price);
    event Purchased(address indexed buyer, uint256 indexed itemType, uint256 quantity, uint256 paid);
    event Withdrawn(address indexed to, uint256 amount);

    constructor(address itemCore_, address initialOwner) Ownable(initialOwner) {
        require(itemCore_ != address(0), "Zero address");
        itemCore = IItemCoreMinter(itemCore_);
    }

    /// @notice Always reverts. Without an owner no price could change and no sale could be
    ///         paused or withdrawn.
    function renounceOwnership() public pure override {
        revert("Renouncing ownership is disabled");
    }

    /// @notice Put an item on sale at `price` wei each, or take it off sale with zero.
    function setPrice(uint256 itemType, uint256 price) external onlyOwner {
        priceOf[itemType] = price;
        emit PriceSet(itemType, price);
    }

    /// @notice Buy `quantity` of `itemType`, paying exactly its price times the quantity.
    /// @dev Exact payment, so a price change between signing and inclusion fails the purchase
    ///      rather than charging a different amount. The event is emitted before the mint,
    ///      whose receiver check may call back into the buyer.
    function buy(uint256 itemType, uint256 quantity) external payable whenNotPaused {
        uint256 price = priceOf[itemType];
        require(price > 0, "Item not for sale");
        require(quantity > 0 && quantity <= MAX_PER_PURCHASE, "Invalid quantity");
        require(msg.value == price * quantity, "Wrong payment");

        emit Purchased(msg.sender, itemType, quantity, msg.value);
        itemCore.mintTo(msg.sender, itemType, quantity);
    }

    /// @notice Send the owner everything the shop has taken.
    function withdraw() external onlyOwner {
        uint256 amount = address(this).balance;
        emit Withdrawn(owner(), amount);
        (bool ok, ) = payable(owner()).call{value: amount}("");
        require(ok, "Withdraw failed");
    }

    function pause() external onlyOwner { _pause(); }
    function unpause() external onlyOwner { _unpause(); }
}
