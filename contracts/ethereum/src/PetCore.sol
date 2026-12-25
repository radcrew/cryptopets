// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts-upgradeable/token/ERC721/extensions/ERC721PausableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

import "./GameConfig.sol";
import "./DnaLib.sol";
import "./SafeOwnableUpgradeable.sol";

/// @dev Just the one view PetCore needs from ItemCore. Declared here rather than imported
///      so the dependency stays one-directional at compile time: ItemCore already imports
///      an ERC-721 interface to reach PetCore, and importing the real contract back would
///      make the two mutually dependent for a single `view`.
interface IItemCoreEquipment {
    function equipmentOf(uint256 petId) external view returns (uint256[3] memory);
}

/// @dev The one view PetCore needs from GameLogic, declared here for the same reason:
///      GameLogic imports PetCore, so importing it back would make the two circular.
interface IGameLogicBreeding {
    function petBreedRequestId(uint256 petId) external view returns (uint256);
}

/**
 * @title PetCore
 * @dev UUPS-upgradeable ERC-721 that owns all pet data (DNA, stats, lineage, cooldowns).
 *      Exposes mutator methods callable only by the authorized GameLogic proxy (or owner).
 *      3.0.0 is a fresh deployment, not an upgrade of 2.x: DNA grows to 24 digits, tiers run
 *      from 1 to 7 and come from the gene total, species are chosen by GameLogic, and paid
 *      level-ups are gone. Storage is append-only from 3.0.0 forward.
 *
 *      It implements ERC-4906, so marketplaces refresh a pet's picture when told it changed:
 *      on a rename here, and when the backend's metadata wallet reports that a pet's current
 *      tier or level look has moved (both are worked out off chain from battle receipts).
 */
contract PetCore is ERC721PausableUpgradeable, UUPSUpgradeable, SafeOwnableUpgradeable {
    string public constant VERSION = "3.0.0";

    /// @dev ERC-4906's interface id.
    bytes4 private constant ERC4906_INTERFACE_ID = 0x49064906;

    event NewPet(uint256 indexed petId, string name, uint256 dna, uint8 rarity);
    /// @dev ERC-4906: the metadata of one token changed.
    event MetadataUpdate(uint256 _tokenId);
    /// @dev ERC-4906: the metadata of a range of tokens changed.
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);
    event MetadataUpdaterUpdated(address indexed updater);
    event PetLevelUp(uint256 indexed petId, uint32 newLevel);
    event PetNameChanged(uint256 indexed petId, string newName);
    event PetTransferred(uint256 indexed tokenId, address from, address to);
    event MarriageProposed(uint256 indexed petIdA, uint256 indexed petIdB);
    event MarriageAccepted(uint256 indexed petIdA, uint256 indexed petIdB);
    event MarriageDissolved(uint256 indexed petIdA, uint256 indexed petIdB, string reason);
    event CallerAuthorized(address indexed caller);
    event CallerRevoked(address indexed caller);
    event GameConfigUpdated(address config);
    event ItemCoreUpdated(address indexed itemCore);
    event GameLogicUpdated(address indexed gameLogic);
    event BaseTokenUriUpdated(string baseUri);
    event Withdrawn(address indexed to, uint256 amount);

    /// @dev No battle record here. Win/loss counts and the same-opponent decay state
    ///      (`lastOpponentId`, `sameOpponentStreak`) lived on this struct when battles settled
    ///      on chain; they are gone as of §L Phase 6, because nothing would ever write them
    ///      again. A pet's battle record lives in the backend's `pet_battle_progress`.
    ///
    ///      `readyTime` stays. Breeding writes it (`setCooldown` applies `newbornCooldown` to
    ///      offspring) and the backend honours it through the indexed `pet_roster.ready_at`,
    ///      so a newborn is still barred from fighting. Only battles stopped setting it.
    struct Pet {
        string name;
        uint256 dna;
        uint32 level;
        uint32 readyTime;
        uint8  rarity;
        uint32 xp;           // XP toward next level; auto-levels at 100 * currentLevel
        uint8  generation;   // 0 = starter; N = N breeding events from starters
        uint8  breedCount;   // how many times this pet has been used for breeding
        uint32 breedReadyAt; // breed-specific cooldown (separate from battle, plan §4.1)
        uint32 trainReadyAt; // train-specific cooldown (plan §3.4)
        uint16 speciesId;    // skill + 8 * animal, chosen by GameLogic at birth; skill = speciesId % 8
        uint256 parent1Id;   // 0 for gen-0 pets
        uint256 parent2Id;   // 0 for gen-0 pets
    }

    // Marriage record (plan §4.4): written for both pets at accept time (mutual).
    // ownerSnapshot is that pet's owner when consent was given; a transfer makes
    // the marriage lazily stale (checked at breed time / clearStaleMarriage).
    struct MarriageRecord {
        uint256 spouseId;
        address ownerSnapshot;
    }

    // Pending proposal from petIdA → petIdB, stored keyed by petIdA.
    struct MarriageProposalData {
        uint256 petIdB;
        address proposer;
        uint256 expiry;
    }

    uint256 public constant DNA_DIGITS  = 24;
    uint256 public constant DNA_MODULUS = 10 ** DNA_DIGITS;
    uint256 public constant NAME_CHANGE_LEVEL = 2;

    /// @dev Used by tokenURI until an owner calls setBaseTokenUri. Preserves the
    ///      exact pre-upgrade return value so an upgrade alone changes nothing.
    string public constant DEFAULT_BASE_TOKEN_URI = "https://api.cryptopets.io/metadata/";

    uint256 private _petCount;
    mapping(uint256 => Pet)   private _pets;
    mapping(address => bool)  public  authorizedCallers;
    GameConfig                public  gameConfig;
    mapping(address => uint256) public walletMintCount; // total lifetime mints per wallet

    mapping(uint256 => MarriageRecord)        public marriageOf;
    mapping(uint256 => MarriageProposalData)  public marriageProposal;     // keyed by petIdA
    mapping(uint256 => uint256)               public marriageCooldownUntil; // petId => timestamp

    // Base URI tokenURI() prefixes onto the token id. Empty until an owner sets it,
    // in which case tokenURI falls back to DEFAULT_BASE_TOKEN_URI so an upgraded
    // proxy behaves exactly as it did before the setter existed.
    string private _baseTokenUri;

    /// @dev ItemCore, consulted on transfer so a geared pet cannot move. Zero disables the
    ///      check, which is both the pre-inventory default and the escape hatch: a broken
    ///      or wrongly-set ItemCore would otherwise make every pet permanently untradeable.
    address public itemCore;

    /// @dev GameLogic, consulted on transfer so a pet with a breed in progress cannot move
    ///      (2.1.0). Zero disables the check, for the same reason itemCore's zero does.
    address public gameLogic;

    /// @dev The only address allowed to report that pets' metadata changed (3.0.0), in
    ///      practice the backend's metadata wallet. It can emit ERC-4906 events and nothing
    ///      else, so granting it costs no control over pets. Zero means nobody can.
    address public metadataUpdater;

    // Reserve 38 slots: 12 declared above (through metadataUpdater) + 38 gap = 50 for PetCore's scope.
    // A new variable takes one slot off the gap rather than being appended after it,
    // which is what keeps every later contract's layout unchanged.
    uint256[38] private __gap;

    // ─── modifiers ────────────────────────────────────────────────────────────

    modifier onlyAuthorized() {
        require(msg.sender == owner() || authorizedCallers[msg.sender], "Not authorized");
        _;
    }

    modifier entryExists(uint256 petId) {
        require(petId > 0 && petId <= _petCount, "Pet doesn't exist");
        _;
    }

    modifier onlyPetOwner(uint256 tokenId) {
        require(ownerOf(tokenId) == msg.sender, "Not the owner of this pet");
        _;
    }

    modifier aboveLevel(uint256 level_, uint256 tokenId) {
        require(_pets[tokenId].level >= level_, "Pet level too low");
        _;
    }

    // ─── constructor / initializer ────────────────────────────────────────────

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers(); // implementation must never be initialized directly
    }

    function initialize(address gameConfig_, address initialOwner) public initializer {
        __ERC721_init("CryptoPets", "PETS");
        __ERC721Pausable_init(); // also runs __Pausable_init_unchained
        __UUPSUpgradeable_init();
        __Ownable_init();
        _transferOwnership(initialOwner);
        gameConfig = GameConfig(gameConfig_);
    }

    function _authorizeUpgrade(address) internal override onlyOwner {}

    /// @notice Repoint at a newly deployed GameConfig (see GameLogic.setGameConfig's doc —
    ///         must be kept in sync with GameLogic's own gameConfig pointer, since a split
    ///         between the two would make cooldowns/fees silently diverge by contract).
    function setGameConfig(address gameConfig_) external onlyOwner {
        require(gameConfig_ != address(0), "Zero address");
        gameConfig = GameConfig(gameConfig_);
        emit GameConfigUpdated(gameConfig_);
    }

    /// @notice Point at ItemCore, which makes a geared pet untransferable until it is stripped.
    ///
    /// @dev    Zero is accepted, unlike setGameConfig's address, and that is the whole safety
    ///         story here. This address gets called on every transfer, so an ItemCore that
    ///         reverts — wrong address, a bad upgrade — would freeze every pet in the
    ///         collection with no way out. Being able to unset it is that way out, and the
    ///         cost of the escape hatch is that the guarantee is only as good as the owner,
    ///         who could already replace this contract's implementation outright.
    ///
    ///         Setting it does not strand anything already equipped: gear predating this can
    ///         still be unequipped normally, it just has to happen before a transfer instead
    ///         of after one.
    function setItemCore(address itemCore_) external onlyOwner {
        itemCore = itemCore_;
        emit ItemCoreUpdated(itemCore_);
    }

    /// @notice Point at GameLogic, which makes a pet with a breed in progress untransferable.
    /// @dev    Zero is accepted and disables the check, the same escape hatch setItemCore
    ///         describes: this address is called on every transfer too.
    function setGameLogic(address gameLogic_) external onlyOwner {
        gameLogic = gameLogic_;
        emit GameLogicUpdated(gameLogic_);
    }

    /// @notice Point tokenURI at a metadata service. The token id is appended verbatim,
    ///         so baseUri must include whatever separator it needs — a trailing "/" for
    ///         "https://art.example.com/metadata/evm/", or a trailing "=" for a
    ///         query-style base. Not validated here: a wrong value is visible in the
    ///         next tokenURI read and fixed by calling this again.
    /// @dev    Setting "" restores DEFAULT_BASE_TOKEN_URI.
    function setBaseTokenUri(string calldata baseUri) external onlyOwner {
        _baseTokenUri = baseUri;
        emit BaseTokenUriUpdated(baseUri);
    }

    /// @notice The base tokenURI actually in effect, including the default fallback.
    function baseTokenUri() public view returns (string memory) {
        return bytes(_baseTokenUri).length == 0 ? DEFAULT_BASE_TOKEN_URI : _baseTokenUri;
    }

    // ─── metadata refresh (ERC-4906) ─────────────────────────────────────────

    /// @notice Choose who may report metadata changes. Zero disables reporting.
    function setMetadataUpdater(address updater) external onlyOwner {
        metadataUpdater = updater;
        emit MetadataUpdaterUpdated(updater);
    }

    /// @notice Tell marketplaces that these pets' pictures or details changed, for example
    ///         because a pet climbed a tier through trained genes.
    function refreshMetadata(uint256[] calldata ids) external {
        require(msg.sender == metadataUpdater, "Not the metadata updater");
        for (uint256 i = 0; i < ids.length; i++) {
            require(ids[i] > 0 && ids[i] <= _petCount, "Pet doesn't exist");
            emit MetadataUpdate(ids[i]);
        }
    }

    /// @notice Tell marketplaces that every pet's metadata changed, for example after the
    ///         picture style changes.
    function refreshAllMetadata() external {
        require(msg.sender == metadataUpdater, "Not the metadata updater");
        require(_petCount > 0, "No pets yet");
        emit BatchMetadataUpdate(1, _petCount);
    }

    /// @dev Adds ERC-4906 to what ERC-721 already reports.
    function supportsInterface(bytes4 interfaceId) public view override returns (bool) {
        return interfaceId == ERC4906_INTERFACE_ID || super.supportsInterface(interfaceId);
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

    // ─── authorized mutators (called by GameLogic) ─────────────────────────

    /// @dev GameLogic works out the tier from the DNA and chooses the species (from the
    ///      roster for a starter, by inheritance for a child), so both arrive here decided.
    function createPet(
        string memory name_,
        uint256 dna,
        uint8 rarity,
        uint8 generation,
        uint16 speciesId,
        uint256 parent1Id,
        uint256 parent2Id
    ) external onlyAuthorized returns (uint256) {
        require(rarity >= 1 && rarity <= DnaLib.TIER_COUNT, "Invalid rarity");
        return _createPet(name_, dna, rarity, generation, speciesId, parent1Id, parent2Id);
    }

    function mintTo(address to, uint256 tokenId) external onlyAuthorized {
        _mint(to, tokenId);
    }

    // Set the breed-specific cooldown (does NOT touch the battle readyTime).
    function triggerBreedCooldown(
        uint256 petId,
        uint256 cooldownSeconds
    ) external onlyAuthorized entryExists(petId) {
        _pets[petId].breedReadyAt = _deadline(cooldownSeconds);
    }

    // Override battle readyTime directly (used for newborn cooldown on bred pets).
    function setCooldown(uint256 petId, uint256 cooldownSeconds) external onlyAuthorized entryExists(petId) {
        _pets[petId].readyTime = _deadline(cooldownSeconds);
    }

    // Set the train-specific cooldown.
    function triggerTrainCooldown(uint256 petId) external onlyAuthorized entryExists(petId) {
        _pets[petId].trainReadyAt = _deadline(gameConfig.trainCooldown());
    }

    function addXp(uint256 petId, uint32 amount) external onlyAuthorized entryExists(petId) {
        Pet storage p = _pets[petId];
        uint32 cap = gameConfig.maxLevel();
        if (p.level >= cap) return; // already at cap — no XP accrual
        p.xp += amount;
        uint32 threshold = 100 * p.level;
        if (p.xp >= threshold) {
            p.xp -= threshold;
            p.level++;
            if (p.level > cap) p.level = cap; // clamp (defensive)
            emit PetLevelUp(petId, p.level);
        }
    }

    /// @dev Stops at 255 rather than reverting (2.1.0). A revert here would make every later
    ///      settle of a breed with this pet fail, holding both parents. The breed cooldown is
    ///      already at its 30-day cap long before the count gets there.
    function incrementBreedCount(uint256 petId) external onlyAuthorized entryExists(petId) {
        if (_pets[petId].breedCount < type(uint8).max) _pets[petId].breedCount++;
    }

    /// @dev Bump a wallet's lifetime mint count; called by GameLogic when a requested
    ///      starter mint settles, so the escalating mint fee tracks successful mints.
    function incrementWalletMintCount(address account) external onlyAuthorized {
        walletMintCount[account]++;
    }

    // ─── user-facing functions ────────────────────────────────────────────────

    // @dev Starter minting lives in GameLogic (requestMintStarter → settleMint): DNA is
    //      derived from a future Pyth Entropy reveal so rarity can't be ground out by
    //      retrying or reverting (plan §4.3). GameLogic calls createPet/mintTo here.

    // @dev Paid level-ups were removed (3.0.0). Levels come from battles, the daily
    //      training and XP tonics, never from a single payment.

    /// @notice Rename a pet the caller owns; requires the pet to be at least NAME_CHANGE_LEVEL.
    /// @param tokenId The caller's pet.
    /// @param newName_ The new name (1..maxNameLength bytes).
    function changeName(
        uint256 tokenId,
        string memory newName_
    )
        external
        whenNotPaused
        onlyPetOwner(tokenId)
        aboveLevel(NAME_CHANGE_LEVEL, tokenId)
    {
        _requireValidName(newName_);
        _pets[tokenId].name = newName_;
        emit PetNameChanged(tokenId, newName_);
        emit MetadataUpdate(tokenId);
    }

    // ─── marriage system (plan §4.4) ─────────────────────────────────────────

    /// @notice Caller (owner of petIdA) proposes a mutual marriage with petIdB (different owner).
    /// @dev A live (unexpired) proposal from the current owner blocks a new one; expired or
    ///      prior-owner (stale) proposals are overwritten. Marriages invalidated by a transfer
    ///      are auto-dissolved here so the new owner isn't locked out.
    function proposeMarriage(
        uint256 petIdA,
        uint256 petIdB
    ) external whenNotPaused onlyPetOwner(petIdA) entryExists(petIdB) {
        require(petIdA != petIdB, "Cannot marry self");
        require(ownerOf(petIdA) != ownerOf(petIdB), "Same owner doesn't need marriage");

        // Clear any marriage already invalidated by a transfer; otherwise the leftover
        // spouseId would wrongly block the current owner from marrying this pet.
        _clearStaleMarriageFor(petIdA);
        _clearStaleMarriageFor(petIdB);

        require(marriageOf[petIdA].spouseId == 0, "petIdA already married");
        require(marriageOf[petIdB].spouseId == 0, "petIdB already married");
        require(block.timestamp >= marriageCooldownUntil[petIdA], "petIdA marriage cooldown active");
        require(block.timestamp >= marriageCooldownUntil[petIdB], "petIdB marriage cooldown active");

        Pet storage a = _pets[petIdA];
        Pet storage b = _pets[petIdB];
        require(
            a.parent1Id != petIdB && a.parent2Id != petIdB &&
            b.parent1Id != petIdA && b.parent2Id != petIdA,
            "Incest: cannot marry parent/child"
        );

        // onlyPetOwner(petIdA) ⇒ msg.sender == ownerOf(petIdA); a proposal whose proposer is
        // no longer that owner is stale and may be overwritten by the current owner.
        MarriageProposalData storage existing = marriageProposal[petIdA];
        require(
            existing.proposer == address(0) ||
            block.timestamp > existing.expiry ||
            existing.proposer != ownerOf(petIdA),
            "Pending proposal exists"
        );

        marriageProposal[petIdA] = MarriageProposalData({
            petIdB:   petIdB,
            proposer: msg.sender,
            expiry:   block.timestamp + gameConfig.proposalTTL()
        });
        emit MarriageProposed(petIdA, petIdB);
    }

    /// @notice Caller (owner of petIdB) accepts a matching, unexpired proposal from petIdA.
    /// @dev Re-checks that the stored proposer still owns petIdA (propose-then-sell guard) and
    ///      that neither pet is under a marriage cooldown (defends against a propose→marry-and-
    ///      divorce-elsewhere→accept sequence that would otherwise bypass the cooldown).
    function acceptMarriage(
        uint256 petIdA,
        uint256 petIdB
    ) external whenNotPaused onlyPetOwner(petIdB) entryExists(petIdA) {
        MarriageProposalData memory prop = marriageProposal[petIdA];
        require(prop.petIdB == petIdB, "No matching proposal");
        require(block.timestamp <= prop.expiry, "Proposal expired");
        require(ownerOf(petIdA) == prop.proposer, "Proposer no longer owns petIdA");
        require(marriageOf[petIdA].spouseId == 0, "petIdA already married");
        require(marriageOf[petIdB].spouseId == 0, "petIdB already married");
        require(block.timestamp >= marriageCooldownUntil[petIdA], "petIdA marriage cooldown active");
        require(block.timestamp >= marriageCooldownUntil[petIdB], "petIdB marriage cooldown active");

        marriageOf[petIdA] = MarriageRecord({ spouseId: petIdB, ownerSnapshot: ownerOf(petIdA) });
        marriageOf[petIdB] = MarriageRecord({ spouseId: petIdA, ownerSnapshot: ownerOf(petIdB) });
        delete marriageProposal[petIdA];

        emit MarriageAccepted(petIdA, petIdB);
    }

    /// @notice Proposer withdraws a pending proposal at any time (live or expired).
    function cancelProposal(uint256 petIdA) external whenNotPaused {
        require(marriageProposal[petIdA].proposer == msg.sender, "Not the proposer");
        delete marriageProposal[petIdA];
    }

    /// @notice Either spouse's owner dissolves the marriage immediately.
    /// @dev Both pets enter marriageCooldown before either can marry again (prevents propose/divorce spam).
    ///      A marriage a transfer has already invalidated is dissolved the way
    ///      clearStaleMarriage does it, with no cooldown for either pet (2.1.0). Otherwise a
    ///      pet's new owner could put the other owner's pet on cooldown by divorcing a
    ///      marriage they never agreed to.
    function divorce(uint256 petId) external whenNotPaused entryExists(petId) {
        require(ownerOf(petId) == msg.sender, "Not the owner of this pet");
        uint256 spouseId = marriageOf[petId].spouseId;
        require(spouseId != 0, "Not married");

        _clearStaleMarriageFor(petId);
        if (marriageOf[petId].spouseId == 0) return;

        uint256 cooldownUntil = block.timestamp + gameConfig.marriageCooldown();
        marriageCooldownUntil[petId]    = cooldownUntil;
        marriageCooldownUntil[spouseId] = cooldownUntil;

        delete marriageOf[petId];
        delete marriageOf[spouseId];

        emit MarriageDissolved(petId, spouseId, "divorce");
    }

    /// @notice Permissionless cleanup of a marriage invalidated by a post-acceptance owner change.
    /// @dev No marriageCooldown penalty for stale dissolution (consent was broken by transfer, not divorce).
    function clearStaleMarriage(
        uint256 petIdA,
        uint256 petIdB
    ) external entryExists(petIdA) entryExists(petIdB) {
        MarriageRecord memory recA = marriageOf[petIdA];
        require(recA.spouseId == petIdB, "Not married to each other");
        MarriageRecord memory recB = marriageOf[petIdB];

        require(
            recA.ownerSnapshot != ownerOf(petIdA) || recB.ownerSnapshot != ownerOf(petIdB),
            "Marriage is not stale"
        );

        delete marriageOf[petIdA];
        delete marriageOf[petIdB];

        emit MarriageDissolved(petIdA, petIdB, "stale");
    }

    /// @dev Dissolve petId's marriage iff a transfer has invalidated either side's consent.
    ///      No marriageCooldown penalty (mirrors clearStaleMarriage). No-op if not married/not stale.
    function _clearStaleMarriageFor(uint256 petId) internal {
        uint256 spouseId = marriageOf[petId].spouseId;
        if (spouseId == 0) return;
        if (
            marriageOf[petId].ownerSnapshot != ownerOf(petId) ||
            marriageOf[spouseId].ownerSnapshot != ownerOf(spouseId)
        ) {
            delete marriageOf[petId];
            delete marriageOf[spouseId];
            emit MarriageDissolved(petId, spouseId, "stale");
        }
    }

    /// @notice True if petIdA and petIdB hold mutual, still-valid marriage records.
    /// @dev Valid means the owner snapshots taken at accept time still match current owners.
    function isMarriageValid(uint256 petIdA, uint256 petIdB) external view returns (bool) {
        MarriageRecord memory recA = marriageOf[petIdA];
        if (recA.spouseId != petIdB) return false;
        MarriageRecord memory recB = marriageOf[petIdB];
        if (recB.spouseId != petIdA) return false;
        return recA.ownerSnapshot == ownerOf(petIdA) && recB.ownerSnapshot == ownerOf(petIdB);
    }

    function withdraw() external onlyOwner {
        uint256 amount = address(this).balance;
        emit Withdrawn(owner(), amount);
        (bool ok, ) = payable(owner()).call{value: amount}("");
        require(ok, "Withdraw failed");
    }

    function pause()   external onlyOwner { _pause(); }
    function unpause() external onlyOwner { _unpause(); }

    // ─── views ────────────────────────────────────────────────────────────────

    function getPet(uint256 petId) external view returns (Pet memory) {
        return _pets[petId];
    }

    function totalPets() external view returns (uint256) { return _petCount; }

    function isReady(uint256 petId) external view entryExists(petId) returns (bool) {
        return block.timestamp >= _pets[petId].readyTime;
    }

    function isBreedReady(uint256 petId) external view entryExists(petId) returns (bool) {
        return block.timestamp >= _pets[petId].breedReadyAt;
    }

    function isTrainReady(uint256 petId) external view entryExists(petId) returns (bool) {
        return block.timestamp >= _pets[petId].trainReadyAt;
    }

    function getPetStats(
        uint256 petId
    ) external view entryExists(petId) returns (uint32 level, uint8 rarity) {
        Pet memory p = _pets[petId];
        return (p.level, p.rarity);
    }

    function getBreedInfo(
        uint256 petId
    ) external view entryExists(petId) returns (uint8 generation, uint8 breedCount, uint256 parent1Id, uint256 parent2Id) {
        Pet memory p = _pets[petId];
        return (p.generation, p.breedCount, p.parent1Id, p.parent2Id);
    }

    function getByOwner(address owner_) external view returns (uint256[] memory) {
        uint256[] memory result = new uint256[](balanceOf(owner_));
        uint256 counter;
        for (uint256 i = 1; i <= _petCount; i++) {
            if (_exists(i) && ownerOf(i) == owner_) { result[counter++] = i; }
        }
        return result;
    }

    // ─── ERC-721 overrides ────────────────────────────────────────────────────

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        require(_exists(tokenId), "Token does not exist");
        return string(abi.encodePacked(baseTokenUri(), _toString(tokenId)));
    }

    /// @dev The single chokepoint for every transfer path — transferFrom, safeTransferFrom
    ///      and anything built on them all route through here, which is why the equipment
    ///      rule lives at this level rather than in a wrapper function a caller can skip.
    ///
    ///      Pets and items are separate assets, and enforcing that in the UI alone enforced
    ///      nothing: a transferFrom sent straight to the contract handed over the pet's gear
    ///      with it, silently, because equipped items are escrowed in ItemCore and paid out
    ///      to whoever owns the pet at unequip time.
    ///
    ///      Blocking is deliberate, over auto-returning the gear to the sender. Returning it
    ///      means an ERC-1155 transfer *inside* an ERC-721 transfer, and its acceptance
    ///      callback would hand control to the sender mid-transfer — reentrancy on the one
    ///      operation that must not be reentrant. Blocking needs no such call, costs an
    ///      ungeared transfer three cold SLOADs, and leaves the choice with the owner.
    ///
    ///      Only real transfers are checked. `from == 0` is a mint, where no pet exists to
    ///      have gear yet; there is no burn path in this contract, so a geared pet cannot be
    ///      destroyed out from under its escrow either.
    ///
    ///      A pet with a breed in progress is held the same way (2.1.0). The pending breed
    ///      cannot be seen in the pet's own record, yet it binds whoever holds the pet: a buyer
    ///      could not cancel it, and when it settled the child went to the seller while the
    ///      buyer's pet took the cooldown and the breed count.
    function _beforeTokenTransfer(
        address from,
        address to,
        uint256 tokenId
    ) internal override {
        super._beforeTokenTransfer(from, to, tokenId);
        if (from != address(0) && to != address(0)) {
            require(!_hasEquipment(tokenId), "Unequip items before transferring");
            require(!_hasPendingBreed(tokenId), "Breed pending for this pet");
            emit PetTransferred(tokenId, from, to);
        }
    }

    /// @dev False when no GameLogic is set, as with _hasEquipment.
    function _hasPendingBreed(uint256 tokenId) private view returns (bool) {
        if (gameLogic == address(0)) {
            return false;
        }
        return IGameLogicBreeding(gameLogic).petBreedRequestId(tokenId) != 0;
    }

    /// @dev False when no ItemCore is set, which is the pre-inventory state and the escape
    ///      hatch described on setItemCore.
    function _hasEquipment(uint256 tokenId) private view returns (bool) {
        if (itemCore == address(0)) {
            return false;
        }
        uint256[3] memory items = IItemCoreEquipment(itemCore).equipmentOf(tokenId);
        return items[0] != 0 || items[1] != 0 || items[2] != 0;
    }

    // ─── internal helpers ─────────────────────────────────────────────────────

    function _createPet(
        string memory name_,
        uint256 dna,
        uint8 rarity,
        uint8 generation,
        uint16 speciesId,
        uint256 parent1Id,
        uint256 parent2Id
    ) private returns (uint256) {
        _petCount++;
        uint256 newId = _petCount;
        _pets[newId] = Pet({
            name:         name_,
            dna:          dna,
            level:        1,
            readyTime:    0,  // battle-ready immediately; only breeding sets this now
            rarity:       rarity,
            xp:           0,
            generation:   generation,
            breedCount:   0,
            breedReadyAt: 0,  // breed-ready immediately; updated by triggerBreedCooldown
            trainReadyAt: 0,  // train-ready immediately
            speciesId:    speciesId,
            parent1Id:    parent1Id,
            parent2Id:    parent2Id
        });
        emit NewPet(newId, name_, dna, rarity);
        return newId;
    }

    // Compute a cooldown deadline, reverting rather than silently wrapping the uint32 the
    // Pet struct stores (cooldown fields are uint32; safe until the unix clock itself
    // exceeds 2^32 in ~2106, after which this reverts instead of producing a bogus time).
    function _deadline(uint256 cooldownSeconds) private view returns (uint32) {
        uint256 t = block.timestamp + cooldownSeconds;
        require(t <= type(uint32).max, "Cooldown overflows uint32");
        return uint32(t);
    }

    function _requireValidName(string memory name_) private view {
        uint256 len = bytes(name_).length;
        require(len > 0 && len <= gameConfig.maxNameLength(), "Invalid name length");
    }

    function _toString(uint256 value) private pure returns (string memory) {
        if (value == 0) return "0";
        uint256 temp = value; uint256 digits;
        while (temp != 0) { digits++; temp /= 10; }
        bytes memory buf = new bytes(digits);
        while (value != 0) { digits -= 1; buf[digits] = bytes1(uint8(48 + uint256(value % 10))); value /= 10; }
        return string(buf);
    }
}
