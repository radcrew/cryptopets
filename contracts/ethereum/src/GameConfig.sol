// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable2Step.sol";


/**
 * @title GameConfig
 * @dev Single source of truth for all tunables. Not behind a proxy — upgrading the
 *      config means deploying a new GameConfig and calling setGameConfig
 *      on the proxy. Owned by the same Safe/timelock that owns the proxies.
 *
 *      The defaults are the production values. A test network that wants short cooldowns
 *      sets them after deploying (the Ignition module's timing parameters), so a deployment
 *      that forgets ends up with the safe values rather than the testing ones.
 */
contract GameConfig is Ownable2Step {
    /// @notice The most XP one training session may grant.
    uint32 public constant MAX_TRAIN_XP = 100_000;

    // Paid level-ups were removed (3.0.0), and with them `levelUpFee`. Levels come from
    // battles, the daily training and XP tonics.
    uint256 public breedFee            = 0.0005 ether;
    uint256 public baseMintFee         = 0.001 ether;
    // `battleFee` and `battleCooldown` were removed with the on-chain battle path (§L Phase
    // 6): the first funded settleBattle's gas and the second fed PetCore.triggerCooldown,
    // and neither exists any more. Backend battles carry no per-battle transaction, and their
    // cooldown is BATTLE_COOLDOWN_SECONDS in the backend. GameConfig is not behind a proxy,
    // so dropping the fields is a redeploy rather than a layout hazard.
    uint256 public breedCooldownBase   = 3600 seconds;  // doubles per breedCount, capped at 30 days (§4.1: 1h base)
    uint256 public newbornCooldown     = 43200 seconds; // bred pets: battle lockout after birth (§4.2: 12h)
    uint256 public maxNameLength       = 32;
    uint8   public generationCap       = 20;          // max child generation (§4.1)

    // One flat price for a training session, whatever the pet's level. The contract cannot
    // see a pet's battle level, which the backend keeps, so it cannot fairly price by it.
    uint256 public trainFee            = 0.001 ether;
    uint256 public trainCooldown       = 24 hours;    // per-pet train lockout (§5 prod: 24h, dev: 60s)
    uint32  public trainXp             = 100;         // flat XP per train (§3.4)

    uint32  public maxLevel            = 100;         // hard cap; no XP/level-up beyond this (§3.4)

    // The stud fee for a pet whose owner has not set one of their own in GameLogic.
    uint256 public studFee             = 0.001 ether; // cross-owner breed: payer → other parent's owner (§4.4)
    uint256 public marriageCooldown    = 24 hours;    // lockout after divorce (§5 prod: 24h, dev: 60s)
    uint256 public proposalTTL         = 7 days;      // marriage proposal expiry (§5 prod: 7 days, dev: 60s)

    /// @dev Where each tier above Common starts, as a gene total (the six stat genes, 0 to
    ///      594). Index 0 is where Uncommon starts and index 5 where Fable starts. The
    ///      defaults give new starter pets 50, 25, 15, 7, 2, 0.8 and 0.2 per cent. A change
    ///      applies to pets born from then on; stored tiers never change.
    uint16[6] private _tierCuts = [uint16(298), 347, 390, 430, 459, 492];

    /// @notice The species that can be born, as a bitmask: bit i set means species id i may
    ///         be born. A species id is its skill plus 8 times its animal number, so its skill
    ///         is the id modulo 8. All 120 drawn species start on the roster, and adding one
    ///         later is a single call to setSpeciesRoster.
    uint256 public speciesRoster = (uint256(1) << 120) - 1;

    /// @notice How many XP tonics bought from the shop one pet may use in a day. The backend
    ///         applies tonics, because XP lives off chain, so it enforces this; it sits here so
    ///         anyone can read it.
    uint16  public shopTonicDailyLimit = 3;

    /// @notice The price of the starter pack (three pets from one randomness request), before
    ///         the Entropy fee. Below the 0.006 ether three single mints cost at the default
    ///         base mint fee.
    uint256 public starterPackFee      = 0.004 ether;

    // Skill archetype balance values (§3.7). Owner-tunable, but nothing reads them: they
    // parameterized the on-chain simulator, and the live values now travel in the backend's
    // signed ruleset (`protocol/src/ruleset/`) so a receipt names the balance it was fought
    // under. Kept as tunables pending a decision on where balance should live.
    uint16 public tankHpMult       = 120;  // Tank: ×/100 HP
    uint16 public shellDefMult     = 125;  // Shell: ×/100 DEF
    uint16 public swiftCritBonus   = 50;   // Swift: + bps to crit base
    uint16 public cunningCritCap   = 4000; // Cunning: crit cap bps
    uint16 public furyDmgMult      = 130;  // Fury: ×/100 dmg when triggered
    uint16 public furyHpThreshold  = 3000; // Fury: trigger threshold, bps of startHP
    uint16 public sageMdefMult     = 125;  // Sage: ×/100 MDEF
    uint16 public bloodlustBps     = 150;  // Bloodlust: bps of physical dmg healed

    event BreedFeeUpdated(uint256 fee);
    event BaseMintFeeUpdated(uint256 fee);
    event BreedCooldownBaseUpdated(uint256 cooldown);
    event NewbornCooldownUpdated(uint256 cooldown);
    event GenerationCapUpdated(uint8 cap);
    event TrainFeeUpdated(uint256 fee);
    event TrainCooldownUpdated(uint256 cooldown);
    event TrainXpUpdated(uint32 xp);
    event MaxLevelUpdated(uint32 level);
    event StudFeeUpdated(uint256 fee);
    event MarriageCooldownUpdated(uint256 cooldown);
    event ProposalTTLUpdated(uint256 ttl);
    event TierCutsUpdated(uint16[6] cuts);
    event SpeciesRosterUpdated(uint256 roster);
    event ShopTonicDailyLimitUpdated(uint16 limit);
    event StarterPackFeeUpdated(uint256 fee);
    event TankHpMultUpdated(uint16 value);
    event ShellDefMultUpdated(uint16 value);
    event SwiftCritBonusUpdated(uint16 value);
    event CunningCritCapUpdated(uint16 value);
    event FuryDmgMultUpdated(uint16 value);
    event FuryHpThresholdUpdated(uint16 value);
    event SageMdefMultUpdated(uint16 value);
    event BloodlustBpsUpdated(uint16 value);

    constructor(address initialOwner) Ownable(initialOwner) {}

    /// @notice Always reverts. Without an owner no fee or cooldown could ever be changed again.
    function renounceOwnership() public pure override {
        revert("Renouncing ownership is disabled");
    }

    /// @notice The six gene totals where the tiers above Common start, Uncommon first.
    function tierCuts() external view returns (uint16[6] memory) {
        return _tierCuts;
    }

    /// @notice Set where each tier above Common starts. The totals must rise strictly, the
    ///         first must leave room for Common, and the last cannot pass the highest gene
    ///         total, or a tier would be empty or the order of tiers would break.
    function setTierCuts(uint16[6] calldata cuts) external onlyOwner {
        require(cuts[0] > 0, "Common needs room");
        for (uint256 i = 1; i < 6; i++) {
            require(cuts[i] > cuts[i - 1], "Cuts must rise");
        }
        require(cuts[5] <= 594, "Cut above the highest total");
        _tierCuts = cuts;
        emit TierCutsUpdated(cuts);
    }

    /// @notice Set which species can be born. An empty roster would leave nothing to mint.
    function setSpeciesRoster(uint256 roster) external onlyOwner {
        require(roster != 0, "Roster is empty");
        speciesRoster = roster;
        emit SpeciesRosterUpdated(roster);
    }

    function setShopTonicDailyLimit(uint16 limit) external onlyOwner {
        shopTonicDailyLimit = limit;
        emit ShopTonicDailyLimitUpdated(limit);
    }

    function setStarterPackFee(uint256 fee) external onlyOwner {
        starterPackFee = fee;
        emit StarterPackFeeUpdated(fee);
    }

    function setBreedFee(uint256 fee) external onlyOwner {
        breedFee = fee;
        emit BreedFeeUpdated(fee);
    }

    function setBaseMintFee(uint256 fee) external onlyOwner {
        baseMintFee = fee;
        emit BaseMintFeeUpdated(fee);
    }

    function setBreedCooldownBase(uint256 cooldown) external onlyOwner {
        breedCooldownBase = cooldown;
        emit BreedCooldownBaseUpdated(cooldown);
    }

    /// @dev Bounded because settleBreed applies it: a value past PetCore's uint32 clock would
    ///      make every breed's settle revert and hold its parents.
    function setNewbornCooldown(uint256 cooldown) external onlyOwner {
        require(cooldown <= 365 days, "Cooldown too long");
        newbornCooldown = cooldown;
        emit NewbornCooldownUpdated(cooldown);
    }

    function setGenerationCap(uint8 cap) external onlyOwner {
        require(cap > 0, "Cap must be > 0");
        generationCap = cap;
        emit GenerationCapUpdated(cap);
    }

    function setTrainFee(uint256 fee) external onlyOwner {
        trainFee = fee;
        emit TrainFeeUpdated(fee);
    }

    /// @dev Bounded like setNewbornCooldown: a deadline past PetCore's uint32 clock would make
    ///      every train call revert.
    function setTrainCooldown(uint256 cooldown) external onlyOwner {
        require(cooldown <= 365 days, "Cooldown too long");
        trainCooldown = cooldown;
        emit TrainCooldownUpdated(cooldown);
    }

    /// @dev Bounded so one session can never be worth more than a large slice of a level.
    function setTrainXp(uint32 xp) external onlyOwner {
        require(xp <= MAX_TRAIN_XP, "Train XP too high");
        trainXp = xp;
        emit TrainXpUpdated(xp);
    }

    function setMaxLevel(uint32 level) external onlyOwner {
        require(level > 0, "Max level must be > 0");
        maxLevel = level;
        emit MaxLevelUpdated(level);
    }


    function setStudFee(uint256 fee) external onlyOwner {
        studFee = fee;
        emit StudFeeUpdated(fee);
    }

    /// @dev Bounded so a mistaken value cannot overflow the divorce deadline sum or lock pets
    ///      out of marrying for good.
    function setMarriageCooldown(uint256 cooldown) external onlyOwner {
        require(cooldown <= 365 days, "Cooldown too long");
        marriageCooldown = cooldown;
        emit MarriageCooldownUpdated(cooldown);
    }

    /// @dev At least a second, so a proposal can be accepted at all, and at most a year.
    function setProposalTTL(uint256 ttl) external onlyOwner {
        require(ttl >= 1 && ttl <= 365 days, "Bad proposal TTL");
        proposalTTL = ttl;
        emit ProposalTTLUpdated(ttl);
    }

    function setTankHpMult(uint16 value) external onlyOwner {
        tankHpMult = value;
        emit TankHpMultUpdated(value);
    }

    function setShellDefMult(uint16 value) external onlyOwner {
        shellDefMult = value;
        emit ShellDefMultUpdated(value);
    }

    function setSwiftCritBonus(uint16 value) external onlyOwner {
        swiftCritBonus = value;
        emit SwiftCritBonusUpdated(value);
    }

    function setCunningCritCap(uint16 value) external onlyOwner {
        cunningCritCap = value;
        emit CunningCritCapUpdated(value);
    }

    function setFuryDmgMult(uint16 value) external onlyOwner {
        furyDmgMult = value;
        emit FuryDmgMultUpdated(value);
    }

    function setFuryHpThreshold(uint16 value) external onlyOwner {
        furyHpThreshold = value;
        emit FuryHpThresholdUpdated(value);
    }

    function setSageMdefMult(uint16 value) external onlyOwner {
        sageMdefMult = value;
        emit SageMdefMultUpdated(value);
    }

    function setBloodlustBps(uint16 value) external onlyOwner {
        bloodlustBps = value;
        emit BloodlustBpsUpdated(value);
    }
}
