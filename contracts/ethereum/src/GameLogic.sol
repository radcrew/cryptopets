// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/security/PausableUpgradeable.sol";
import {IEntropyV2} from "@pythnetwork/entropy-sdk-solidity/IEntropyV2.sol";
import {IEntropyConsumer} from "@pythnetwork/entropy-sdk-solidity/IEntropyConsumer.sol";

import "./PetCore.sol";
import "./GameConfig.sol";
import "./DnaLib.sol";
import "./SafeOwnableUpgradeable.sol";

/**
 * @title GameLogic
 * @dev UUPS-upgradeable contract holding the on-chain game mechanics: breeding, starter
 *      minting, training, and randomness handling.
 *
 *      Breed, mint and the starter pack use the store-then-settle pattern (plan §3.5):
 *        requestCreateFromDNA / requestMintStarter / requestStarterPack
 *                                → Pyth Entropy request, store pending record
 *        entropyCallback         → store randomness only (provider's default callback gas)
 *        settleBreed / settleMint / settleStarterPack
 *                                → build DNA, apply results
 *      This makes a failed settle retryable.
 *
 *      3.0.0 is a fresh deployment, not an upgrade of 2.x. DNA has 24 digits, a pet's tier
 *      comes from its six stat genes against GameConfig's cut points, starters draw their
 *      species from GameConfig's roster and children inherit one, the breed fee is held
 *      until the breed settles, each owner may set their pet's stud fee, and training costs
 *      one flat price.
 *
 *      **Battles are no longer settled here** (§L Phase 6). They run through the
 *      backend-authoritative path — signed intent, committed drand round, signed receipt,
 *      Merkle batch anchored by `BattleBatchRegistry` — so this contract no longer runs the
 *      combat simulator or mutates pet battle state. The Solidity simulator is deleted
 *      outright: it had no on-chain caller left, and the live engines are
 *      `protocol/src/combat/` and `services/indexer-go/internal/combat/`.
 */
contract GameLogic is UUPSUpgradeable, SafeOwnableUpgradeable, PausableUpgradeable, IEntropyConsumer {

    string public constant VERSION = "3.0.0";

    /// @notice How many pets a starter pack mints.
    uint256 public constant STARTER_PACK_SIZE = 3;

    /// @dev Bit i set for every i that is a multiple of 8. Shifted left by a skill (0 to 7),
    ///      it selects every species id with that skill, since a species' skill is its id
    ///      modulo 8.
    uint256 private constant EVERY_EIGHTH_BIT = type(uint256).max / 0xff;

    /// @notice How long a player waits after a request before they may cancel it (2.2.0).
    /// @dev Without a wait, a player could watch for Pyth's reveal transaction, see a result
    ///      they dislike before it lands, and cancel ahead of it to try again for the price of
    ///      the entropy fee. A reveal normally lands within seconds, so an hour only matters to
    ///      a request whose randomness is genuinely stuck. The contract owner is not held to it.
    uint256 public constant CANCEL_DELAY = 1 hours;

    // ─── events ───────────────────────────────────────────────────────────────

    event BreedRandomnessRequested(
        address indexed owner,
        uint256 indexed requestId,
        uint256 petId1,
        uint256 petId2
    );
    event BreedSettled(
        address indexed owner,
        uint256 indexed childId,
        uint256 indexed requestId,
        address studFeePaidTo // zero for same-owner breeds (plan §4.4)
    );


    event Trained(uint256 indexed petId, uint32 xpGained, uint32 newXp, uint32 newLevel);

    event MintRequested(address indexed owner, uint256 indexed requestId);
    event MintSettled(address indexed owner, uint256 indexed petId, uint256 indexed requestId);

    event BreedCancelled(uint256 indexed requestId, address indexed cancelledBy);
    /// @dev A settle that found the child over a generation cap lowered after the request:
    ///      the parents were freed and the breed and stud fees credited back to the requester.
    event BreedAbandoned(uint256 indexed requestId, address indexed owner);
    event MintCancelled(uint256 indexed requestId, address indexed cancelledBy);

    event StarterPackRequested(address indexed owner, uint256 indexed requestId);
    event StarterPackSettled(address indexed owner, uint256 indexed requestId, uint256[3] petIds);
    event StarterPackCancelled(uint256 indexed requestId, address indexed cancelledBy);

    /// @dev An owner set the stud fee for breeding with their pet across owners.
    event StudFeeSet(uint256 indexed petId, address indexed owner, uint256 fee);
    /// @dev A refund the recipient's wallet refused, credited to pendingStudFees instead.
    event RefundCredited(address indexed to, uint256 amount);
    event RevenueWithdrawn(address indexed to, uint256 amount);
    event StudFeesWithdrawn(address indexed to, uint256 amount);

    event GameConfigUpdated(address config);

    // ─── structs ──────────────────────────────────────────────────────────────

    struct MintRequest {
        address owner;
        string  name;
        uint256 mintFee;    // escrowed mint fee; refunded on cancel, kept as revenue on settle
        uint256 randomness;
        bool    fulfilled;
        // Counted in pendingMintCount (2.1.0). A request made before 2.1.0 was not, so its
        // settle or cancel must not take one off.
        bool    countedInPrice;
        // When it was requested (2.2.0), for CANCEL_DELAY. Zero for an older request, which
        // may therefore be cancelled at once.
        uint64  requestedAt;
    }

    struct BreedRequest {
        address owner;
        uint256 petId1;
        uint256 petId2;
        string  name;
        uint256 randomness;
        bool    fulfilled;
        uint256 studFee;    // escrowed at request time; 0 for same-owner breeds (plan §4.4)
        address otherOwner; // recipient of studFee at settle; address(0) for same-owner breeds
        uint64  requestedAt; // as on MintRequest (2.2.0)
        uint256 breedFee;   // escrowed at request time; the game's at settle, refunded otherwise
    }

    /// @dev A pending starter pack: three pets from one randomness request.
    struct PackRequest {
        address   owner;
        string[3] names;
        uint256   fee;      // escrowed pack fee; refunded on cancel, kept as revenue on settle
        uint256   randomness;
        bool      fulfilled;
        uint64    requestedAt;
    }

    /// @dev A stud fee an owner chose. It applies only while `setBy` still owns the pet, so
    ///      a buyer starts from GameConfig's default rather than the seller's price.
    struct StudFeeChoice {
        address setBy;
        uint256 fee;
    }

    enum RequestType { None, Breed, Mint, Pack }

    // ─── storage ─────────────────────────────────────────────────────────────
    //
    // Append-only from 3.0.0 on. 3.0.0 adds a member to BreedRequest, which re-lays out
    // every pending breed, so it is a fresh deployment rather than an upgrade target.

    PetCore                public petCore;
    GameConfig               public gameConfig;
    IEntropyV2               public entropy;

    mapping(uint256 => BreedRequest)   private _breedRequests;
    mapping(uint256 => uint256)        public  petBreedRequestId;

    mapping(uint256 => RequestType)    private _requestTypes;

    // Stud fees owed to the non-initiating owner of a cross-owner breed (plan §4.4),
    // released as a pull payment via withdrawStudFees().
    mapping(address => uint256)        public  pendingStudFees;

    // Pending starter mints (plan §4.3): DNA is fixed by the Entropy reveal, not at request.
    mapping(uint256 => MintRequest)    private _mintRequests;

    // What the owner may withdraw (2.1.0). Only money that has become the game's is added:
    // breed and training fees, a mint fee once its mint settles, and anything paid above a
    // price. Escrowed mint and stud fees, and stud fees credited to other owners, are never
    // added, so withdraw() cannot reach money owed to players, and a payment this misses
    // stays in the contract rather than going to the owner. Revenue from before 2.1.0 is
    // not counted.
    uint256                            public  withdrawableRevenue;

    // Starter mints each wallet has requested and not yet settled or cancelled (2.1.0).
    // They count in the rising mint price, or a wallet could queue any number of mints at
    // its first price before one of them settled.
    mapping(address => uint256)        public  pendingMintCount;

    // The Pyth provider that will answer each pending request (2.2.0). A sequence number is
    // only unique per provider, so the callback checks it against this. Zero for a request
    // made before 2.2.0, whose callback is accepted from any provider as it was then.
    mapping(uint256 => address)        private _requestProvider;

    // Pending starter packs (3.0.0).
    mapping(uint256 => PackRequest)    private _packRequests;

    // Stud fees owners chose for their pets (3.0.0). See studFeeFor.
    mapping(uint256 => StudFeeChoice)  private _studFees;

    // Reserve 37 slots: 13 declared above (through _studFees) + 37 gap = 50 total.
    uint256[37] private __gap;

    // ─── modifiers ────────────────────────────────────────────────────────────

    modifier onlyPetOwner(uint256 petId) {
        require(petCore.ownerOf(petId) == msg.sender, "Not the owner of this pet");
        _;
    }

    // ─── constructor / initializer ────────────────────────────────────────────

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers(); // implementation must never be initialized directly
    }

    function initialize(
        address entropy_,
        address petCore_,
        address gameConfig_,
        address initialOwner
    ) public initializer {
        __UUPSUpgradeable_init();
        __Ownable_init();
        __Pausable_init();
        _transferOwnership(initialOwner);

        petCore    = PetCore(petCore_);
        gameConfig = GameConfig(gameConfig_);
        entropy    = IEntropyV2(entropy_);
    }

    function _authorizeUpgrade(address) internal override onlyOwner {}

    /// @notice Repoint at a newly deployed GameConfig (GameConfig itself isn't a proxy —
    ///         adding a tunable means deploying a fresh instance and calling this).
    /// @dev The new instance starts from GameConfig's constructor defaults; the caller is
    ///      responsible for replaying any prior on-chain tuning (setBreedFee, etc.) onto it
    ///      before or after pointing this proxy at it.
    function setGameConfig(address gameConfig_) external onlyOwner {
        require(gameConfig_ != address(0), "Zero address");
        gameConfig = GameConfig(gameConfig_);
        emit GameConfigUpdated(gameConfig_);
    }

    // ─── breeding ─────────────────────────────────────────────────────────────

    /// @notice Request to breed two pets into a named child, paying breed (+ stud) + Entropy fees.
    /// @dev Same-owner pays breedFee; cross-owner requires a valid marriage and escrows the
    ///      other pet's stud fee (studFeeFor). Both fees are held until the breed settles.
    /// @param petId1 First parent.
    /// @param petId2 Second parent.
    /// @param name_ Child name (1..maxNameLength bytes).
    /// @param maxStudFee The most the caller agrees to pay as a stud fee. The other owner sets
    ///        their pet's fee and could raise it just before this request lands, so a fee
    ///        above this refuses the request instead of taking more than the caller expected.
    ///        Ignored for a breed of two pets the caller owns.
    /// @return requestId The Entropy sequence number identifying this pending breed.
    function requestCreateFromDNA(
        uint256 petId1,
        uint256 petId2,
        string calldata name_,
        uint256 maxStudFee
    ) external payable whenNotPaused returns (uint256 requestId) {
        uint256 nameLen = bytes(name_).length;
        require(nameLen > 0 && nameLen <= gameConfig.maxNameLength(), "Invalid name length");

        address owner1 = petCore.ownerOf(petId1);
        address owner2 = petCore.ownerOf(petId2);

        uint256 entropyFee = entropy.getFeeV2();
        uint256 breedFee   = gameConfig.breedFee();
        uint256 studFeeAmount;
        address otherOwner;

        if (owner1 == owner2) {
            require(owner1 == msg.sender, "Not owner of both pets");
            require(msg.value >= breedFee + entropyFee, "Insufficient breed/entropy fee");
        } else {
            // Cross-owner breeding requires an active marriage (plan §4.4).
            require(owner1 == msg.sender || owner2 == msg.sender, "Caller must own one of the pets");
            require(petCore.isMarriageValid(petId1, petId2), "Pets are not married");
            studFeeAmount = studFeeFor(owner1 == msg.sender ? petId2 : petId1);
            require(studFeeAmount <= maxStudFee, "Stud fee above your limit");
            otherOwner    = (owner1 == msg.sender) ? owner2 : owner1;
            require(msg.value >= breedFee + studFeeAmount + entropyFee, "Insufficient breed/stud/entropy fee");
        }

        _validateBreedPair(petId1, petId2);
        require(
            petBreedRequestId[petId1] == 0 && petBreedRequestId[petId2] == 0,
            "Breed pending for parent"
        );

        requestId = _requestRandomness(entropyFee);
        // Only an overpayment is the game's now. The breed and stud fees are held until the
        // breed settles, and go back to the requester if it is cancelled or abandoned.
        withdrawableRevenue += msg.value - entropyFee - studFeeAmount - breedFee;

        _requestTypes[requestId]  = RequestType.Breed;
        petBreedRequestId[petId1]  = requestId;
        petBreedRequestId[petId2]  = requestId;
        _breedRequests[requestId] = BreedRequest({
            owner:      msg.sender,
            petId1:     petId1,
            petId2:     petId2,
            name:       name_,
            randomness: 0,
            fulfilled:  false,
            studFee:    studFeeAmount,
            otherOwner: otherOwner,
            requestedAt: uint64(block.timestamp),
            breedFee:   breedFee
        });

        emit BreedRandomnessRequested(msg.sender, requestId, petId1, petId2);
    }

    /// @notice Set the stud fee another owner pays to breed with your pet across owners.
    /// @dev The choice lasts while you own the pet. After a sale the new owner pays and
    ///      charges GameConfig's default until they set their own.
    function setStudFee(uint256 petId, uint256 fee) external onlyPetOwner(petId) {
        _studFees[petId] = StudFeeChoice({ setBy: msg.sender, fee: fee });
        emit StudFeeSet(petId, msg.sender, fee);
    }

    /// @notice The stud fee for breeding with `petId` across owners: the fee its current
    ///         owner set, or GameConfig's default when they have not set one.
    function studFeeFor(uint256 petId) public view returns (uint256) {
        StudFeeChoice memory choice = _studFees[petId];
        if (choice.setBy != address(0) && choice.setBy == petCore.ownerOf(petId)) {
            return choice.fee;
        }
        return gameConfig.studFee();
    }

    /// @notice Mint the child for a fulfilled breed request and apply cooldowns/stud fee.
    /// @dev Permissionless once entropy is fulfilled. The generation cap is checked when the
    ///      breed is requested; if the owner has lowered it since, the breed is dropped rather
    ///      than reverting, because a settle that can never succeed would hold both parents
    ///      (one of them possibly another player's) for good. The parents are freed and the
    ///      breed and stud fees are credited back to the requester, as a cancel would.
    ///
    ///      The child's tier comes from its own six stat genes, never from its parents' tiers.
    ///      Its species is parent 1's 45% of the time, parent 2's 45%, and otherwise a cousin:
    ///      another roster species with one parent's skill.
    /// @param requestId The pending breed's Entropy sequence number.
    function settleBreed(uint256 requestId) external whenNotPaused {
        BreedRequest memory p = _breedRequests[requestId];
        require(p.owner != address(0), "No pending breed");
        require(p.fulfilled, "Entropy not yet fulfilled");

        _clearBreed(requestId, p);

        PetCore.Pet memory p1 = petCore.getPet(p.petId1);
        PetCore.Pet memory p2 = petCore.getPet(p.petId2);

        uint256 gen = _childGeneration(p1.generation, p2.generation);
        if (gen > gameConfig.generationCap()) {
            // Credited, not sent: settle is usually sent by the keeper, and a requester whose
            // wallet refused the payment would otherwise make the breed unsettleable again.
            uint256 owed = p.breedFee + p.studFee;
            if (owed > 0) pendingStudFees[p.owner] += owed;
            emit BreedAbandoned(requestId, p.owner);
            return;
        }

        // The breed went ahead, so its fee is the game's now.
        withdrawableRevenue += p.breedFee;

        uint256 childDna = _mixDna(p1.dna, p2.dna, p.randomness);
        uint8   rarity   = _tierOf(childDna);
        uint16  species  = _inheritSpecies(p1.speciesId, p2.speciesId, p.randomness);

        // gen is at most generationCap, a uint8, so the cast cannot truncate.
        uint256 childId = petCore.createPet(p.name, childDna, rarity, uint8(gen), species, p.petId1, p.petId2);
        petCore.mintTo(p.owner, childId);
        // Override the default battle cooldown with the newborn lockout (plan §4.2).
        petCore.setCooldown(childId, gameConfig.newbornCooldown());

        uint256 cd1 = _breedCooldownFor(p1.breedCount);
        uint256 cd2 = _breedCooldownFor(p2.breedCount);
        petCore.triggerBreedCooldown(p.petId1, cd1);
        petCore.triggerBreedCooldown(p.petId2, cd2);

        petCore.incrementBreedCount(p.petId1);
        petCore.incrementBreedCount(p.petId2);

        // Stud fee was escrowed at request time; release it as a pull payment now (plan §4.4).
        if (p.studFee > 0) {
            pendingStudFees[p.otherOwner] += p.studFee;
        }

        emit BreedSettled(p.owner, childId, requestId, p.otherOwner);
    }

    /// @notice Cancel a breed request, freeing the parents and refunding the escrowed breed and
    ///         stud fees to the requester. Only the Entropy fee, already paid to Pyth, is lost.
    /// @dev Either parent's owner may cancel once CANCEL_DELAY has passed without randomness,
    ///      so a player whose pet is in another player's request is never left waiting on
    ///      them. Once the randomness has arrived only settleBreed is open to players, or the
    ///      DNA could be read and re-rolled. The contract owner may cancel at any time,
    ///      fulfilled or not, as the way out for a breed that cannot settle for a reason this
    ///      contract does not foresee.
    /// @param requestId The pending breed's Entropy sequence number.
    function cancelBreed(uint256 requestId) external {
        BreedRequest memory p = _breedRequests[requestId];
        require(p.owner != address(0), "No pending breed");
        if (msg.sender != owner()) {
            require(msg.sender == p.owner || msg.sender == p.otherOwner, "Not owner or admin");
            require(!p.fulfilled, "Already fulfilled - call settleBreed");
            require(block.timestamp >= uint256(p.requestedAt) + CANCEL_DELAY, "Too early to cancel");
        }

        _clearBreed(requestId, p);
        delete _requestTypes[requestId];
        delete _requestProvider[requestId];
        emit BreedCancelled(requestId, msg.sender);

        // No breed, no fees: refund what was escrowed (plan §4.4).
        uint256 owed = p.breedFee + p.studFee;
        if (owed > 0) _refund(p.owner, owed);
    }

    /// @notice Withdraw stud fees credited to the caller by cross-owner breed settlements
    ///         (plan §4.4), and any refund their wallet refused when it was sent.
    function withdrawStudFees() external {
        uint256 amount = pendingStudFees[msg.sender];
        require(amount > 0, "No stud fees to withdraw");
        pendingStudFees[msg.sender] = 0;
        emit StudFeesWithdrawn(msg.sender, amount);
        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        require(ok, "Withdraw failed");
    }

    // ─── entropy callback ─────────────────────────────────────────────────────

    function getEntropy() internal view override returns (address) {
        return address(entropy);
    }

    function entropyCallback(
        uint64 sequenceNumber,
        address provider,
        bytes32 randomNumber
    ) internal override {
        uint256 requestId = uint256(sequenceNumber);
        address expected = _requestProvider[requestId];
        // Another provider's request with the same number (zero is a pre-2.2.0 request).
        if (expected != address(0) && expected != provider) return;
        _fulfill(requestId, uint256(randomNumber));
    }

    function _fulfill(uint256 requestId, uint256 word) internal {
        RequestType type_ = _requestTypes[requestId];
        delete _requestTypes[requestId];
        delete _requestProvider[requestId];
        if (type_ == RequestType.Breed) {
            _breedRequests[requestId].randomness  = word;
            _breedRequests[requestId].fulfilled   = true;
        } else if (type_ == RequestType.Mint) {
            _mintRequests[requestId].randomness   = word;
            _mintRequests[requestId].fulfilled    = true;
        } else if (type_ == RequestType.Pack) {
            _packRequests[requestId].randomness   = word;
            _packRequests[requestId].fulfilled    = true;
        }
        // Unknown requestId → ignore (defensive; should not happen for entropy-issued sequence numbers)
    }

    // ─── starter minting (plan §4.3) ──────────────────────────────────────────

    /// @notice Request a starter (gen-0) pet; DNA is derived from a future Entropy reveal so the
    ///         rarity outcome can't be ground out by retrying or reverting on a bad result.
    /// @dev Escalating mint fee (mintFeeFor) plus the Entropy fee. The pet is minted by
    ///      settleMint once randomness is fulfilled; the wallet's mint count is bumped then.
    /// @param name_ The pet's name (1..maxNameLength bytes).
    /// @return requestId The Entropy sequence number identifying this pending mint.
    function requestMintStarter(
        string calldata name_
    ) external payable whenNotPaused returns (uint256 requestId) {
        uint256 nameLen = bytes(name_).length;
        require(nameLen > 0 && nameLen <= gameConfig.maxNameLength(), "Invalid name length");

        uint256 mintFee    = mintFeeFor(msg.sender);
        uint256 entropyFee = entropy.getFeeV2();
        require(msg.value >= mintFee + entropyFee, "Insufficient mint/entropy fee");

        requestId = _requestRandomness(entropyFee);
        pendingMintCount[msg.sender] += 1;
        // Only an overpayment is the game's now; the mint fee is escrowed until settle.
        withdrawableRevenue += msg.value - mintFee - entropyFee;

        _requestTypes[requestId] = RequestType.Mint;
        _mintRequests[requestId] = MintRequest({
            owner:          msg.sender,
            name:           name_,
            mintFee:        mintFee,
            randomness:     0,
            fulfilled:      false,
            countedInPrice: true,
            requestedAt:    uint64(block.timestamp)
        });

        emit MintRequested(msg.sender, requestId);
    }

    /// @notice The mint fee `wallet` pays for its next starter pet, before the Entropy fee:
    ///         baseMintFee × (1 + its settled mints + its pending mints).
    function mintFeeFor(address wallet) public view returns (uint256) {
        return gameConfig.baseMintFee() * (1 + petCore.walletMintCount(wallet) + pendingMintCount[wallet]);
    }

    /// @notice Mint the starter pet for a fulfilled mint request using the revealed randomness.
    /// @dev Permissionless once entropy is fulfilled (retryable); bumps the owner's lifetime mint count.
    /// @param requestId The pending mint's Entropy sequence number.
    function settleMint(uint256 requestId) external whenNotPaused {
        MintRequest memory m = _mintRequests[requestId];
        require(m.owner != address(0), "No pending mint");
        require(m.fulfilled, "Entropy not yet fulfilled");

        delete _mintRequests[requestId];
        // The mint now counts through walletMintCount instead, and its fee is the game's.
        if (m.countedInPrice) pendingMintCount[m.owner] -= 1;
        withdrawableRevenue += m.mintFee;

        // DNA fixed by the reveal: a domain-separated hash cut to 24 digits.
        uint256 dna     = uint256(keccak256(abi.encodePacked(m.randomness, "starter"))) % DnaLib.DNA_MODULUS;
        uint16  species = _rosterPick(gameConfig.speciesRoster(), uint256(keccak256(abi.encodePacked(m.randomness, "species"))));

        petCore.incrementWalletMintCount(m.owner);
        uint256 petId = petCore.createPet(m.name, dna, _tierOf(dna), 0, species, 0, 0);
        petCore.mintTo(m.owner, petId);

        emit MintSettled(m.owner, petId, requestId);
    }

    /// @notice Cancel a mint request, refunding the escrowed mint fee.
    /// @dev The requester may cancel once CANCEL_DELAY has passed without randomness; once it
    ///      has arrived, commit-reveal means the DNA can't be previewed and re-rolled, so only
    ///      settleMint is open to them. The contract owner may cancel at any time, as the way
    ///      out for a mint that cannot settle. The Entropy fee is non-refundable (already paid
    ///      to the provider).
    /// @param requestId The pending mint's Entropy sequence number.
    function cancelMint(uint256 requestId) external {
        MintRequest memory m = _mintRequests[requestId];
        require(m.owner != address(0), "No pending mint");
        if (msg.sender != owner()) {
            require(msg.sender == m.owner, "Not requester or owner");
            require(!m.fulfilled, "Already fulfilled - call settleMint");
            require(block.timestamp >= uint256(m.requestedAt) + CANCEL_DELAY, "Too early to cancel");
        }

        delete _requestTypes[requestId];
        delete _requestProvider[requestId];
        delete _mintRequests[requestId];
        if (m.countedInPrice) pendingMintCount[m.owner] -= 1;
        emit MintCancelled(requestId, msg.sender);

        if (m.mintFee > 0) _refund(m.owner, m.mintFee);
    }

    // ─── starter pack ─────────────────────────────────────────────────────────

    /// @notice Request three starter pets from one Entropy request, for new players.
    /// @dev Only a wallet that has never minted and has no mint pending may buy it, once:
    ///      it is a welcome offer, not a cheaper way to mint in bulk. It counts as three
    ///      mints toward the rising mint price, so the wallet's next single mint is priced as
    ///      its fourth. The pack fee is held until the pack settles.
    /// @param names The three pets' names (each 1..maxNameLength bytes).
    /// @return requestId The Entropy sequence number identifying this pending pack.
    function requestStarterPack(
        string[3] calldata names
    ) external payable whenNotPaused returns (uint256 requestId) {
        uint256 maxLen = gameConfig.maxNameLength();
        for (uint256 i = 0; i < STARTER_PACK_SIZE; i++) {
            uint256 nameLen = bytes(names[i]).length;
            require(nameLen > 0 && nameLen <= maxLen, "Invalid name length");
        }
        require(
            petCore.walletMintCount(msg.sender) == 0 && pendingMintCount[msg.sender] == 0,
            "Starter pack is for new wallets"
        );

        uint256 packFee    = gameConfig.starterPackFee();
        uint256 entropyFee = entropy.getFeeV2();
        require(msg.value >= packFee + entropyFee, "Insufficient pack/entropy fee");

        requestId = _requestRandomness(entropyFee);
        pendingMintCount[msg.sender] += STARTER_PACK_SIZE;
        // Only an overpayment is the game's now; the pack fee is escrowed until settle.
        withdrawableRevenue += msg.value - packFee - entropyFee;

        _requestTypes[requestId] = RequestType.Pack;
        _packRequests[requestId] = PackRequest({
            owner:       msg.sender,
            names:       names,
            fee:         packFee,
            randomness:  0,
            fulfilled:   false,
            requestedAt: uint64(block.timestamp)
        });

        emit StarterPackRequested(msg.sender, requestId);
    }

    /// @notice Mint the three pets of a fulfilled starter pack.
    /// @dev Permissionless once entropy is fulfilled, like settleMint. Each pet's DNA and
    ///      species come from the one revealed number and the pet's place in the pack.
    /// @param requestId The pending pack's Entropy sequence number.
    function settleStarterPack(uint256 requestId) external whenNotPaused {
        PackRequest memory k = _packRequests[requestId];
        require(k.owner != address(0), "No pending starter pack");
        require(k.fulfilled, "Entropy not yet fulfilled");

        delete _packRequests[requestId];
        // The three mints now count through walletMintCount, and the fee is the game's.
        pendingMintCount[k.owner] -= STARTER_PACK_SIZE;
        withdrawableRevenue += k.fee;

        uint256 roster = gameConfig.speciesRoster();
        uint256[3] memory petIds;
        for (uint256 i = 0; i < STARTER_PACK_SIZE; i++) {
            uint256 dna     = uint256(keccak256(abi.encodePacked(k.randomness, "starter", i))) % DnaLib.DNA_MODULUS;
            uint16  species = _rosterPick(roster, uint256(keccak256(abi.encodePacked(k.randomness, "species", i))));
            petCore.incrementWalletMintCount(k.owner);
            petIds[i] = petCore.createPet(k.names[i], dna, _tierOf(dna), 0, species, 0, 0);
            petCore.mintTo(k.owner, petIds[i]);
        }

        emit StarterPackSettled(k.owner, requestId, petIds);
    }

    /// @notice Cancel a starter pack request, refunding the escrowed pack fee.
    /// @dev The same rules as cancelMint: the requester may cancel once CANCEL_DELAY has
    ///      passed without randomness, and the contract owner may cancel at any time.
    /// @param requestId The pending pack's Entropy sequence number.
    function cancelStarterPack(uint256 requestId) external {
        PackRequest memory k = _packRequests[requestId];
        require(k.owner != address(0), "No pending starter pack");
        if (msg.sender != owner()) {
            require(msg.sender == k.owner, "Not requester or owner");
            require(!k.fulfilled, "Already fulfilled - call settleStarterPack");
            require(block.timestamp >= uint256(k.requestedAt) + CANCEL_DELAY, "Too early to cancel");
        }

        delete _requestTypes[requestId];
        delete _requestProvider[requestId];
        delete _packRequests[requestId];
        pendingMintCount[k.owner] -= STARTER_PACK_SIZE;
        emit StarterPackCancelled(requestId, msg.sender);

        if (k.fee > 0) _refund(k.owner, k.fee);
    }

    // ─── training ─────────────────────────────────────────────────────────────

    /// @notice Pay the flat training fee for a flat XP grant; once per trainCooldown (plan §3.4).
    /// @dev One price whatever the pet's level: the contract cannot see the battle level the
    ///      backend keeps, so it cannot fairly price by it. The backend reads the Trained
    ///      event to add the XP to the battle level.
    /// @param petId The caller's pet to train.
    function train(uint256 petId) external payable whenNotPaused onlyPetOwner(petId) {
        require(petCore.isTrainReady(petId), "Train cooldown active");
        require(msg.value >= gameConfig.trainFee(), "Insufficient train fee");

        withdrawableRevenue += msg.value;

        uint32 trainXp = gameConfig.trainXp();
        petCore.triggerTrainCooldown(petId);
        petCore.addXp(petId, trainXp);

        // Re-read to get updated xp and level after addXp auto-levels.
        PetCore.Pet memory after_ = petCore.getPet(petId);
        emit Trained(petId, trainXp, after_.xp, after_.level);
    }

    // ─── admin ────────────────────────────────────────────────────────────────

    function pause()   external onlyOwner { _pause(); }
    function unpause() external onlyOwner { _unpause(); }

    /// @notice Send the owner what the game has earned (withdrawableRevenue), never the
    ///         escrowed or credited fees that belong to players.
    function withdraw() external onlyOwner {
        uint256 amount = withdrawableRevenue;
        withdrawableRevenue = 0;
        emit RevenueWithdrawn(owner(), amount);
        (bool ok, ) = payable(owner()).call{value: amount}("");
        require(ok, "Withdraw failed");
    }

    // ─── internal helpers ─────────────────────────────────────────────────────

    function _requestRandomness(uint256 fee) internal returns (uint256 requestId) {
        address provider = entropy.getDefaultProvider();
        requestId = uint256(entropy.requestV2{value: fee}());
        // Requests are keyed by sequence number, which is only unique per provider. Should
        // Pyth change its default provider, a new number could match a request still pending
        // here, and writing over it would lose that player's escrowed fee. Reverting undoes
        // this request too, so the caller pays nothing and can retry once the number moves on.
        require(
            _requestTypes[requestId] == RequestType.None &&
            _breedRequests[requestId].owner == address(0) &&
            _mintRequests[requestId].owner == address(0) &&
            _packRequests[requestId].owner == address(0),
            "Request id in use"
        );
        _requestProvider[requestId] = provider;
    }

    /// @dev Frees both parents of a breed and drops its record.
    function _clearBreed(uint256 requestId, BreedRequest memory p) private {
        petBreedRequestId[p.petId1] = 0;
        petBreedRequestId[p.petId2] = 0;
        delete _breedRequests[requestId];
    }

    /// @dev Sends a refund, or credits it to pendingStudFees when the wallet refuses it. A
    ///      refund that could revert would let a wallet that refuses payments block the cancel
    ///      that frees another player's pet, so it never reverts. Called after all state
    ///      changes, so a wallet that re-enters finds the request already gone.
    function _refund(address to, uint256 amount) private {
        (bool ok, ) = payable(to).call{value: amount}("");
        if (!ok) {
            pendingStudFees[to] += amount;
            emit RefundCredited(to, amount);
        }
    }

    /// @dev The child's generation, one above its older parent. uint256 so a parent at the
    ///      uint8 maximum cannot make the addition revert.
    function _childGeneration(uint8 gen1, uint8 gen2) private pure returns (uint256) {
        return uint256(gen1 > gen2 ? gen1 : gen2) + 1;
    }

    function _validateBreedPair(uint256 petId1, uint256 petId2) internal view {
        require(petId1 != petId2, "Can't breed with self");
        require(petCore.isBreedReady(petId1), "First parent not breed-ready");
        require(petCore.isBreedReady(petId2), "Second parent not breed-ready");

        (uint8 gen1, , uint256 p1Parent1, uint256 p1Parent2) = petCore.getBreedInfo(petId1);
        (uint8 gen2, , uint256 p2Parent1, uint256 p2Parent2) = petCore.getBreedInfo(petId2);

        // Checked here, before any fee is taken, rather than only at settle (2.2.0). A child
        // over the cap used to be found only after the randomness arrived, when settle
        // reverted and nothing could cancel, so both parents stayed locked for good.
        require(_childGeneration(gen1, gen2) <= gameConfig.generationCap(), "Generation cap reached");

        // One-level incest guard (plan §4.1): neither pet may be a parent of the other.
        require(
            p1Parent1 != petId2 && p1Parent2 != petId2 &&
            p2Parent1 != petId1 && p2Parent2 != petId1,
            "Incest: parent-child breeding rejected"
        );
    }

    // Per-pair DNA mixing (plan §4.2): 45% parent-1, 45% parent-2, 10% mutation, over all
    // 12 digit pairs, so the Speed, Range, Potential and Temperament genes are inherited too.
    function _mixDna(
        uint256 dna1,
        uint256 dna2,
        uint256 seed
    ) internal pure returns (uint256 child) {
        for (uint256 i = 0; i < 12; i++) {
            uint256 pairRand = uint256(keccak256(abi.encodePacked(seed, i)));
            uint256 pick = pairRand % 100;
            uint256 pair;
            if (pick < 10) {
                pair = pairRand % 100; // 10% mutation
            } else if (pick < 55) {
                pair = DnaLib.digitPair(dna1, i); // 45% parent 1
            } else {
                pair = DnaLib.digitPair(dna2, i); // 45% parent 2
            }
            child += pair * (10 ** (i * 2));
        }
    }

    /// @dev A pet's tier at birth, from its six stat genes against GameConfig's cut points.
    ///      There is no bonus tier from the parents: a tier always matches the genes.
    function _tierOf(uint256 dna) private view returns (uint8) {
        return DnaLib.tierFor(DnaLib.geneTotal(dna), gameConfig.tierCuts());
    }

    /// @dev A child's species: parent 1's 45% of the time, parent 2's 45%, and otherwise a
    ///      cousin. A cousin is a roster species with the skill of one parent, chosen at
    ///      random, and other than that parent's own species when the roster has another.
    ///      Because a cousin shares a parent's skill, the child's skill is always a parent's.
    ///      If the roster has no species with that skill, the child takes that parent's.
    function _inheritSpecies(uint16 s1, uint16 s2, uint256 seed) private view returns (uint16) {
        uint256 roll = uint256(keccak256(abi.encodePacked(seed, "species")));
        uint256 pick = roll % 100;
        if (pick < 45) return s1;
        if (pick < 90) return s2;

        uint16 parentSpecies = ((roll >> 128) % 2 == 0) ? s1 : s2;
        uint256 cousins = gameConfig.speciesRoster() & (EVERY_EIGHTH_BIT << (parentSpecies % 8));
        uint256 others  = cousins & ~(uint256(1) << parentSpecies);
        if (others != 0) cousins = others;
        if (cousins == 0) return parentSpecies;
        return _rosterPick(cousins, uint256(keccak256(abi.encodePacked(seed, "cousin"))));
    }

    /// @dev One set bit of `roster`, chosen uniformly by `seed`, as a species id. GameConfig
    ///      refuses an empty roster, and the cousin path never passes one.
    function _rosterPick(uint256 roster, uint256 seed) private pure returns (uint16) {
        uint256 count;
        for (uint256 bits = roster; bits != 0; bits &= bits - 1) count++;
        require(count > 0, "Empty species roster");

        uint256 target = seed % count;
        for (uint256 id = 0; id < 256; id++) {
            if (roster & (uint256(1) << id) != 0) {
                if (target == 0) return uint16(id);
                target--;
            }
        }
        revert("Empty species roster"); // unreachable: target < count
    }

    // Breed cooldown: breedCooldownBase * 2^breedCount, capped at 30 days (plan §4.1).
    function _breedCooldownFor(uint8 breedCount_) internal view returns (uint256) {
        uint256 base = gameConfig.breedCooldownBase();
        uint256 cap  = 30 days;
        if (base == 0) return 0;
        // A left shift drops the high bits rather than reverting, so a large count or base
        // would wrap to a short or zero cooldown. Any nonzero base shifted by 32 or more, or a
        // base already over the cap, is over the cap, so those return it without shifting.
        if (breedCount_ >= 32 || base > cap) return cap;
        uint256 cd = base << breedCount_;
        return cd > cap ? cap : cd;
    }

    // XP formula (plan §3.4): baseXp × clamp(100 + 10*(oppLvl − myLvl), 0, 200) / 100.
    function _calcXp(uint32 baseXp, uint32 myLevel, uint32 oppLevel) internal pure returns (uint32) {
        int256 diff = int256(uint256(oppLevel)) - int256(uint256(myLevel));
        int256 mult = 100 + 10 * diff;
        if (mult <= 0) return 0;
        if (mult > 200) mult = 200;
        return uint32(uint256(baseXp) * uint256(mult) / 100);
    }
}
