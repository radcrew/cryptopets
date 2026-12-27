// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts-upgradeable/token/ERC1155/ERC1155Upgradeable.sol";
import "@openzeppelin/contracts-upgradeable/token/ERC1155/utils/ERC1155HolderUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/token/ERC721/IERC721Upgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

import "./SafeOwnableUpgradeable.sol";

/**
 * @title ItemCore
 * @dev UUPS-upgradeable ERC-1155 holding every inventory item (roadmap §4).
 *
 *      Semi-fungible on purpose: a pet is a one-of-one ERC-721 in PetCore, but many
 *      players own the same XP potion, so the token id here is the *item type* and the
 *      balance is how many of it a wallet holds. That is what keeps a catalog of 20 items
 *      and a catalog of 2,000 the same cost on chain: only the numeric type id is stored
 *      here, while names, art and effects live in the backend catalog.
 *
 *      What is deliberately NOT here: item effects. An XP potion's grant, a sword's stat
 *      modifier, the rarity tier, all of it is backend-managed content, versioned by the
 *      battle protocol's `itemCatalogHash` rather than by this contract. Putting effects on
 *      chain would make every rebalance a transaction, and §4's open decision came down on
 *      the side of the existing GameConfig pattern: balance knobs stay owner-tunable off the
 *      asset contract.
 *
 *      Storage layout is append-only, with new variables taking a slot off `__gap` rather
 *      than being appended after it.
 */
contract ItemCore is ERC1155Upgradeable, ERC1155HolderUpgradeable, UUPSUpgradeable, SafeOwnableUpgradeable {
    string public constant VERSION = "1.3.1";

    event ItemsMinted(address indexed to, uint256 indexed itemType, uint256 quantity);
    event ItemsBurned(address indexed from, uint256 indexed itemType, uint256 quantity);
    event ItemEquipped(uint256 indexed petId, uint8 indexed slot, uint256 indexed itemType, address owner);
    event ItemUnequipped(uint256 indexed petId, uint8 indexed slot, uint256 indexed itemType, address owner);
    event ItemSlotRegistered(uint256 indexed itemType, uint8 slot);
    event ItemSlotCleared(uint256 indexed itemType);
    event CallerAuthorized(address indexed caller);
    event CallerRevoked(address indexed caller);
    event BurnerSet(address indexed burner, bool allowed);
    event CatalogManagerSet(address indexed manager);
    event ConsumableSet(uint256 indexed itemType, bool consumable);
    event ItemUriUpdated(string uri);
    event PetCoreUpdated(address indexed petCore);
    /// @dev ERC-4906 style: the metadata of every item type changed (sent on setUri).
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);

    /// @dev Used by uri() until an owner calls setUri. ERC-1155 clients substitute the
    ///      lowercase hex item type for `{id}` themselves; the contract never does.
    string public constant DEFAULT_ITEM_URI = "https://api.cryptopets.io/items/{id}.json";

    /// @dev Equip slots. Three gear slots and no cosmetic one: cosmetics are out of the v1
    ///      catalog, and a slot nothing can go in is a layout decision made for a feature
    ///      whose shape is undecided. Adding a fourth later costs nothing here, since the
    ///      slot is a mapping key rather than a struct field.
    uint8 public constant SLOT_WEAPON = 0;
    uint8 public constant SLOT_ARMOR = 1;
    uint8 public constant SLOT_TRINKET = 2;
    uint8 public constant SLOT_COUNT = 3;

    /// @dev Who may mint: the backend's item wallet and the shop.
    mapping(address => bool) public authorizedCallers;

    /// @dev PetCore proxy, read when equipping to check who owns the pet being geared.
    ///      Set at initialize so the deployment wiring never has to change; see equip().
    address public petCore;

    /// @dev Which slot an item type may occupy, stored as slot + 1 so that the zero value
    ///      means "not equippable" rather than "weapon". Read `slotOf` instead of this.
    ///
    ///      The one piece of catalog data that has to be on chain: without it the contract
    ///      cannot tell a sword from an XP potion, and escrowing a consumable into a weapon
    ///      slot would lock it where nothing will ever read it. Effects stay off chain.
    mapping(uint256 => uint8) private _itemSlotPlusOne;

    /// @dev petId => slot => equipped item type, 0 for an empty slot. Item type 0 is
    ///      therefore not equippable, which `registerItemSlot` enforces.
    mapping(uint256 => mapping(uint8 => uint256)) private _equipped;

    /// @dev Who may burn consumables (1.2.0), a separate role from minting so a contract
    ///      authorized only to sell, like the shop, cannot burn anyone's items.
    mapping(address => bool) public isBurner;

    /// @dev Item types that are consumables (1.2.0). Only these can be burned, and a
    ///      consumable can never be registered as equipment, so gear a player owns can never
    ///      be burned from them.
    mapping(uint256 => bool) public isConsumable;

    /// @dev Who may edit the on-chain catalog (slots and consumables) besides the owner
    ///      (1.2.0), so seeding the catalog does not need the key that can upgrade this contract.
    address public catalogManager;

    /// @dev True only while equip moves an item into escrow (1.2.0). The receiver hook
    ///      accepts a transfer to this contract only then, so nothing else sent here sticks.
    bool private _escrowing;

    // Reserve 42 slots: 8 declared above + 42 gap = 50 for ItemCore's scope.
    uint256[42] private __gap;

    // ─── modifiers ────────────────────────────────────────────────────────────

    /// @dev Listed minters only, in practice the backend's item wallet and the shop. The owner
    ///      is not implied, so every minter shows up in the CallerAuthorized events.
    modifier onlyAuthorized() {
        require(authorizedCallers[msg.sender], "Not authorized");
        _;
    }

    modifier onlyCatalog() {
        require(msg.sender == owner() || msg.sender == catalogManager, "Not the catalog manager");
        _;
    }

    // ─── constructor / initializer ────────────────────────────────────────────

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers(); // implementation must never be initialized directly
    }

    function initialize(address petCore_, address initialOwner) public initializer {
        require(petCore_ != address(0) && initialOwner != address(0), "Zero address");
        __ERC1155_init(DEFAULT_ITEM_URI);
        __ERC1155Holder_init();
        __UUPSUpgradeable_init();
        __Ownable_init();
        _transferOwnership(initialOwner);
        petCore = petCore_;
    }

    function _authorizeUpgrade(address) internal override onlyOwner {}

    /// @dev Both bases declare it: ERC-1155 for the token interface, the holder for the
    ///      receiver interface. This contract is genuinely both, so neither is dropped.
    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC1155Upgradeable, ERC1155ReceiverUpgradeable)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }

    /// @dev Accepts only equip's own escrow transfer. Nothing else that arrives here could
    ///      ever leave: another contract's tokens have no path out, and an item of ours sent
    ///      directly has no `_equipped` record for unequip to return. Refusing them makes the
    ///      sender's transfer revert, so the tokens stay where they were. Escrow is recognised
    ///      by a flag only equip sets (1.2.0), not by data a sender could copy.
    function onERC1155Received(
        address operator,
        address from,
        uint256 id,
        uint256 value,
        bytes memory data
    ) public virtual override returns (bytes4) {
        require(msg.sender == address(this) && _escrowing, "ItemCore only escrows equipped items");
        return super.onERC1155Received(operator, from, id, value, data);
    }

    /// @dev Equip escrows one item at a time, so no batch is ever expected.
    function onERC1155BatchReceived(
        address,
        address,
        uint256[] memory,
        uint256[] memory,
        bytes memory
    ) public pure override returns (bytes4) {
        revert("ItemCore only escrows equipped items");
    }

    // ─── owner configuration ──────────────────────────────────────────────────

    /// @notice Point item metadata at a service. The `{id}` placeholder is substituted by
    ///         the client, per ERC-1155, so the value must contain it to be useful. Not
    ///         validated here: a wrong value is visible in the next uri() read and fixed by
    ///         calling this again.
    function setUri(string calldata newUri) external onlyOwner {
        _setURI(newUri);
        emit ItemUriUpdated(newUri);
        // Every item type's metadata address changed. ERC-1155's URI event names one id at a
        // time, so the all-ids ERC-4906 event tells marketplaces instead.
        emit BatchMetadataUpdate(0, type(uint256).max);
    }

    /// @notice Tell marketplaces these item types' metadata changed, for example after a
    ///         rebalance changed their effects in the backend catalog.
    function announceItemChange(uint256[] calldata itemTypes) external {
        require(authorizedCallers[msg.sender] || msg.sender == catalogManager, "Not authorized");
        for (uint256 i = 0; i < itemTypes.length; i++) {
            emit URI(uri(itemTypes[i]), itemTypes[i]);
        }
    }

    /// @notice Repoint at a newly deployed PetCore.
    ///
    /// @dev    **Not** future-only, despite the obvious reading. `unequip` resolves the
    ///         recipient through `ownerOf` at call time, so repointing changes who already
    ///         escrowed gear returns to: a pet id absent from the new contract makes
    ///         `unequip` revert and locks that item forever, and a pet id belonging to
    ///         someone else there hands them the item. There is no rescue path, and adding
    ///         one would mean giving the owner a way to move players' escrowed assets,
    ///         which is worse than the hazard it fixes.
    ///
    ///         So this is a migration tool, not a configuration knob: it is only safe while
    ///         no gear is escrowed, or onto a PetCore where every geared pet id resolves to
    ///         the same holder. `equipmentOf` over the geared pets is how that gets checked
    ///         beforehand.
    function setPetCore(address petCore_) external onlyOwner {
        require(petCore_ != address(0), "Zero address");
        petCore = petCore_;
        emit PetCoreUpdated(petCore_);
    }

    // ─── caller authorization ─────────────────────────────────────────────────

    function authorizeCaller(address caller) external onlyOwner {
        authorizedCallers[caller] = true;
        emit CallerAuthorized(caller);
    }

    function revokeCaller(address caller) external onlyOwner {
        authorizedCallers[caller] = false;
        emit CallerRevoked(caller);
    }

    /// @notice Allow or stop `burner` burning consumables.
    function setBurner(address burner, bool allowed) external onlyOwner {
        isBurner[burner] = allowed;
        emit BurnerSet(burner, allowed);
    }

    /// @notice Choose who may edit the on-chain catalog besides the owner. Zero leaves it to
    ///         the owner alone.
    function setCatalogManager(address manager) external onlyOwner {
        catalogManager = manager;
        emit CatalogManagerSet(manager);
    }

    // ─── catalog: equip slots and consumables ─────────────────────────────────

    /// @notice Declare that `itemType` is equipment for `slot`.
    /// @dev    Owner- or catalog-manager-gated: this is catalog shape, not gameplay, and it is
    ///         one of the two item properties the contract itself enforces. A consumable cannot
    ///         become equipment, so equipment can never be burnable. Re-registering an item type
    ///         to a different slot is allowed and does not disturb anything already equipped,
    ///         which stays where it was put until unequipped.
    function registerItemSlot(uint256 itemType, uint8 slot) external onlyCatalog {
        require(itemType != 0, "Item type 0 reserved");
        require(slot < SLOT_COUNT, "Unknown slot");
        require(!isConsumable[itemType], "Item is a consumable");
        _itemSlotPlusOne[itemType] = slot + 1;
        emit ItemSlotRegistered(itemType, slot);
    }

    /// @notice Stop treating `itemType` as equipment. Already-equipped copies are not
    ///         disturbed; they simply cannot be re-equipped after being removed.
    function clearItemSlot(uint256 itemType) external onlyCatalog {
        delete _itemSlotPlusOne[itemType];
        emit ItemSlotCleared(itemType);
    }

    /// @notice Mark `itemType` as a consumable, which the burners may burn, or not.
    /// @dev    Registered equipment cannot be made consumable, so gear players own (bought or
    ///         earned) can never be burned from their wallets.
    function setConsumable(uint256 itemType, bool consumable) external onlyCatalog {
        (bool isEquipment, ) = slotOf(itemType);
        require(!consumable || !isEquipment, "Item is equipment");
        isConsumable[itemType] = consumable;
        emit ConsumableSet(itemType, consumable);
    }

    /// @notice The slot `itemType` occupies, and whether it is equipment at all.
    function slotOf(uint256 itemType) public view returns (bool isEquipment, uint8 slot) {
        uint8 stored = _itemSlotPlusOne[itemType];
        return stored == 0 ? (false, 0) : (true, stored - 1);
    }

    // ─── equipment ────────────────────────────────────────────────────────────

    /// @notice Equip one `itemType` onto `petId`, escrowing it in this contract.
    ///
    /// @dev    Escrow, not a transfer lock. The item leaves the player's balance, which
    ///         costs some wallet-UI visibility, and buys two things worth more. First, the
    ///         equip mapping is itself the ownership proof, so "was this gear really on this
    ///         pet at snapshot time" is answered by chain state at a recorded version rather
    ///         than by a backend row nobody else can check (roadmap §4). Second, one copy of
    ///         an item cannot buff two pets, without needing a locked-balance invariant that
    ///         breaks the moment a geared pet changes hands.
    ///
    ///         `unequip` pays out to whoever owns the pet at the time, not to whoever equipped
    ///         it. On its own that would mean gear silently changes hands with the pet, so
    ///         `PetCore._beforeTokenTransfer` refuses to move a pet with any slot filled —
    ///         pets and items are separate assets, and the stripping has to happen first.
    ///         Paying the current owner is still the right rule for what remains: it is what
    ///         stops an item being stranded behind a pet its equipper can no longer reach.
    ///
    ///         That check reads `hasEquipment` here, so this contract is on the path of every
    ///         pet transfer once PetCore points at it. Nothing on this side may assume it:
    ///         PetCore treats an unset address as "no check", and a deployment can run the
    ///         two in either order.
    ///
    ///         One item type can be worn in only one slot of a pet at a time, even if it was
    ///         re-registered to another slot, so no pet gets the same item's bonus twice.
    ///
    ///         The event is emitted before the transfer, so the log order always matches the
    ///         final state even if a receiver hook runs in between.
    function equip(uint256 petId, uint8 slot, uint256 itemType) external {
        require(msg.sender == _petOwner(petId), "Not the owner of this pet");
        (bool isEquipment, uint8 itemSlot) = slotOf(itemType);
        require(isEquipment, "Item is not equipment");
        require(itemSlot == slot, "Wrong slot for this item");
        require(_equipped[petId][slot] == 0, "Slot already filled");
        for (uint8 s = 0; s < SLOT_COUNT; s++) {
            require(_equipped[petId][s] != itemType, "Item already worn by this pet");
        }

        _equipped[petId][slot] = itemType;
        emit ItemEquipped(petId, slot, itemType, msg.sender);
        // Reverts on an insufficient balance, so holding the item is checked here rather
        // than by a separate require that could disagree with the transfer. The only hook
        // this transfer calls is this contract's own, so no outside code runs while the flag
        // is set.
        _escrowing = true;
        _safeTransferFrom(msg.sender, address(this), itemType, 1, "");
        _escrowing = false;
    }

    /// @notice Return the item in `petId`'s `slot` to the pet's current owner.
    function unequip(uint256 petId, uint8 slot) external {
        _unequip(petId, slot, msg.sender);
    }

    /// @notice Return the item in `petId`'s `slot` to an address the pet's owner chooses (1.1.0).
    /// @dev    For an owner whose own wallet can no longer take ERC-1155 tokens, such as a
    ///         smart wallet whose code has changed since it equipped. unequip's delivery check
    ///         would revert for that wallet, and since a geared pet cannot be transferred, the
    ///         pet would be stuck until the wallet changed back.
    function unequipTo(uint256 petId, uint8 slot, address to) external {
        require(to != address(0), "Zero address");
        _unequip(petId, slot, to);
    }

    /// @notice Set every slot of `petId` in one transaction (1.3.0): `itemTypes[slot]` is the
    ///         item to wear there, or 0 for none. A slot already holding its item is left alone;
    ///         any other is emptied, its item returned to the pet's owner, and then filled. So a
    ///         whole loadout, swaps and removals included, costs the owner one signature, where
    ///         equip and unequip cost one per slot and equip refuses a filled slot.
    /// @dev    Every check runs before any token moves, so a bad slot reverts the lot. Every
    ///         changed slot is emptied before any is filled, so the events replay in the order
    ///         the state changed (each ItemUnequipped, then each ItemEquipped) and the indexer
    ///         ends on the chain's state. A return transfer calls the owner's receiver hook,
    ///         which could re-enter and empty or fill a slot mid-way. Emptying therefore reads
    ///         each slot as it stands, never as it stood, so an item is returned at most once;
    ///         and filling requires the slot to be empty at that moment, so such a hook can only
    ///         revert its own owner's call, never strand an item by overwriting it.
    function setLoadout(uint256 petId, uint256[SLOT_COUNT] calldata itemTypes) external {
        address petOwner = _petOwner(petId);
        require(msg.sender == petOwner, "Not the owner of this pet");

        uint256[SLOT_COUNT] memory before;
        for (uint8 slot = 0; slot < SLOT_COUNT; slot++) {
            before[slot] = _equipped[petId][slot];
            uint256 want = itemTypes[slot];
            if (want == 0) continue;
            // One item type in one slot of a pet at a time, as equip requires.
            for (uint8 other = 0; other < slot; other++) {
                require(itemTypes[other] != want, "Item already worn by this pet");
            }
            if (want == before[slot]) continue;
            (bool isEquipment, uint8 itemSlot) = slotOf(want);
            require(isEquipment, "Item is not equipment");
            require(itemSlot == slot, "Wrong slot for this item");
        }

        for (uint8 slot = 0; slot < SLOT_COUNT; slot++) {
            // Read live, not from `before`: a return transfer's receiver hook may already have
            // emptied or refilled a later slot, and sending its cached item again would hand out
            // a token held in escrow for another pet (1.3.1).
            uint256 current = _equipped[petId][slot];
            if (current == 0 || current == itemTypes[slot]) continue;
            delete _equipped[petId][slot];
            emit ItemUnequipped(petId, slot, current, petOwner);
            _safeTransferFrom(address(this), petOwner, current, 1, "");
        }

        for (uint8 slot = 0; slot < SLOT_COUNT; slot++) {
            uint256 want = itemTypes[slot];
            if (want == 0 || want == before[slot]) continue;
            require(_equipped[petId][slot] == 0, "Slot already filled");
            _equipped[petId][slot] = want;
            emit ItemEquipped(petId, slot, want, petOwner);
            // Reverts on an insufficient balance, as equip does.
            _escrowing = true;
            _safeTransferFrom(petOwner, address(this), want, 1, "");
            _escrowing = false;
        }
    }

    function _unequip(uint256 petId, uint8 slot, address to) private {
        address petOwner = _petOwner(petId);
        require(msg.sender == petOwner, "Not the owner of this pet");
        uint256 itemType = _equipped[petId][slot];
        require(itemType != 0, "Slot is empty");

        delete _equipped[petId][slot];
        // Emitted before the transfer, whose receiver hook may re-equip, so the indexer
        // replaying events in order ends on the same state as the chain.
        emit ItemUnequipped(petId, slot, itemType, petOwner);
        _safeTransferFrom(address(this), to, itemType, 1, "");
    }

    /// @notice Everything equipped on `petId`, indexed by slot. 0 means an empty slot.
    /// @dev    The read the indexer projects into `pet_equipment` and the battle snapshot
    ///         resolves modifiers from.
    function equipmentOf(uint256 petId) external view returns (uint256[SLOT_COUNT] memory items) {
        for (uint8 slot = 0; slot < SLOT_COUNT; slot++) {
            items[slot] = _equipped[petId][slot];
        }
    }

    /// @notice The item equipped in one slot, or 0.
    function equippedItem(uint256 petId, uint8 slot) external view returns (uint256) {
        return _equipped[petId][slot];
    }

    /// @notice Whether `petId` wears anything in any slot. PetCore reads this on every pet
    ///         transfer, so a slot added later is counted without PetCore changing.
    function hasEquipment(uint256 petId) external view returns (bool) {
        for (uint8 slot = 0; slot < SLOT_COUNT; slot++) {
            if (_equipped[petId][slot] != 0) return true;
        }
        return false;
    }

    function _petOwner(uint256 petId) private view returns (address) {
        require(petCore != address(0), "PetCore not set");
        return IERC721Upgradeable(petCore).ownerOf(petId);
    }

    // ─── authorized mutators (called by the backend item wallet and the shop) ──

    /// @notice Mint `quantity` of `itemType` to `to`.
    /// @dev    The single acquisition path: an admin grant, a claimed battle drop and a shop
    ///         purchase all land here.
    function mintTo(address to, uint256 itemType, uint256 quantity) external onlyAuthorized {
        require(to != address(0), "Zero address");
        require(quantity > 0, "Zero quantity");
        _mint(to, itemType, quantity, "");
        emit ItemsMinted(to, itemType, quantity);
    }

    /// @notice Burn `quantity` of `itemType` from `from`.
    /// @dev    Consumables are burned here after the backend has applied their effect, so
    ///         the burn is the record that the effect was spent. Reverts on an insufficient
    ///         balance, which is what keeps a double-spend of one potion from settling
    ///         twice even if the backend asked for it.
    ///
    ///         This contract cannot be the source. Its own balance is escrowed equipment,
    ///         and burning from it would leave `_equipped` naming an item that no longer
    ///         exists: `unequip` would revert forever, stranding the slot, while every
    ///         battle snapshot kept resolving that item's modifier for a token nobody
    ///         holds. The receipt would still verify, because the catalog still declares
    ///         the item — so the damage would be a phantom combat bonus that passes every
    ///         check. A burner has no reason to pass this address, which is exactly why it
    ///         costs nothing to forbid.
    ///
    ///         Only burners may call it (1.2.0), and only for consumable item types. A burner
    ///         still needs no approval from the holder, which is what lets the backend settle a
    ///         consumable in one call, but it can no longer touch anyone's gear.
    function burnFrom(address from, uint256 itemType, uint256 quantity) external {
        require(isBurner[msg.sender], "Not a burner");
        require(isConsumable[itemType], "Only consumables can be burned");
        require(from != address(this), "Cannot burn escrowed equipment");
        require(quantity > 0, "Zero quantity");
        _burn(from, itemType, quantity);
        emit ItemsBurned(from, itemType, quantity);
    }
}
