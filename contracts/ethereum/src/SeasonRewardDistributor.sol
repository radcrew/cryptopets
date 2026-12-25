// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/**
 * @title SeasonRewardDistributor
 * @notice Capped, one-time reward claims against a per-season Merkle root.
 * @dev docs/battle-protocol.md §I. Separate from BattleBatchRegistry on
 *      purpose: that contract is the immutable record of what happened and must stay
 *      minimal, while this one holds funds. Keeping the ledger away from the money means a
 *      bug here cannot corrupt the history, and a pause here cannot stop battles.
 *
 *      **What a claim proves.** Membership in a season's reward tree, and nothing more.
 *      The tree is computed off chain from anchored receipts, so the per-battle reward cap
 *      §I asks for is applied there, where the battles are actually visible. What this
 *      contract enforces is the part that must not depend on the operator being honest:
 *      one claim per wallet per season, a per-wallet ceiling, and a season total that
 *      cannot be exceeded no matter what root was posted.
 *
 *      That division matters. A root is operator-supplied, so treating it as authoritative
 *      for *value* would make a bad root an unbounded loss. The caps here bound the damage
 *      to something the owner chose in advance, which is what makes posting a root a
 *      recoverable mistake rather than a fatal one.
 *
 *      Not upgradeable, and holds only what has been deposited for the seasons it knows
 *      about.
 *
 *      **A pause cannot shorten a claim window.** The owner may pause claims in an
 *      emergency, and may sweep a season once its window has closed. Together those used to
 *      let the owner pause until a window ran out and then sweep what players had not had the
 *      chance to claim. Every second spent paused now moves each open season's close later by
 *      a second, and nothing can be swept while paused. This is deliberate in both directions:
 *      a pause after a season has closed but before it is swept also reopens it for the time
 *      paused, which only ever gives players longer. The owner can lengthen a window too
 *      (extendClaimWindow), for example after a sequencer outage, but never shorten one.
 *
 *      **Every season is fully funded.** Seasons in the same token share one balance, so a
 *      season opens only if the balance already covers its cap on top of everything the other
 *      unswept seasons may still pay. Claims and sweeps lower the balance and that reservation
 *      together, so the balance never falls below what is owed, and one season can never pay
 *      out another season's tokens. Only tokens the owner has allowed may be used: plain
 *      ERC-20 tokens with one address, no transfer fee, no rebasing and no issuer pause.
 */
contract SeasonRewardDistributor is Ownable2Step, Pausable {
    using SafeERC20 for IERC20;

    /// @dev `keccak256("CRYPTOPETS_MERKLE_REWARD_LEAF_V1")` — must equal the protocol's
    ///      `MERKLE_REWARD_LEAF_DOMAIN`, or no proof this contract checks will ever match a
    ///      tree the backend builds.
    bytes32 public constant REWARD_LEAF_DOMAIN = keccak256("CRYPTOPETS_MERKLE_REWARD_LEAF_V1");
    /// @dev `keccak256("CRYPTOPETS_MERKLE_NODE_V1")` — the protocol's internal-node tag.
    bytes32 public constant MERKLE_NODE_DOMAIN = keccak256("CRYPTOPETS_MERKLE_NODE_V1");
    /// @dev Schema version written into every reward leaf. Bumping it in the protocol
    ///      without bumping it here silently invalidates every proof.
    uint16 public constant REWARD_LEAF_SCHEMA_VERSION = 1;

    struct Season {
        bytes32 merkleRoot;
        IERC20 token;
        /// @dev Most any single wallet may claim. Bounds one bad leaf.
        uint256 perWalletCap;
        /// @dev Most the whole season may pay out. Bounds one bad root.
        uint256 seasonCap;
        uint256 totalClaimed;
        uint64 claimsOpenAt;
        uint64 claimsCloseAt;
    }

    mapping(uint32 => Season) private _seasons;
    /// @notice nullifier => claimed. `keccak256(seasonId, wallet)`, so one claim per wallet.
    mapping(bytes32 => bool) public claimed;
    /// @notice Per token, the most that seasons not yet swept could still pay out: each
    ///         one's cap less what it has paid. Seasons are funded by plain transfers into one
    ///         balance, so this is what a sweep must leave behind for the others.
    mapping(IERC20 => uint256) public reserved;
    /// @notice Whether a season's unclaimed tokens have been swept. A season sweeps once.
    mapping(uint32 => bool) public swept;
    /// @notice When the current pause began, or 0 while claims are not paused.
    uint64 public pausedAt;
    /// @notice Seconds spent paused across every pause that has ended.
    uint64 public totalPausedTime;
    /// @dev Paused seconds already counted when each season opened, so only later ones
    ///      move its close.
    mapping(uint32 => uint64) private _pausedTimeAtOpen;
    /// @notice Tokens a season may pay out in. Fee-on-transfer, rebasing, pausable and
    ///         two-address tokens break the reservation accounting, so only vetted plain
    ///         tokens are allowed.
    mapping(IERC20 => bool) public rewardTokenAllowed;

    event SeasonOpened(
        uint32 indexed seasonId,
        bytes32 indexed merkleRoot,
        address indexed token,
        uint256 perWalletCap,
        uint256 seasonCap,
        uint64 claimsOpenAt,
        uint64 claimsCloseAt
    );
    event RewardClaimed(uint32 indexed seasonId, address indexed wallet, uint256 amount, bytes32 nullifier);
    event UnclaimedSwept(uint32 indexed seasonId, address indexed to, uint256 amount);
    event RewardTokenSet(address indexed token, bool allowed);
    event ClaimWindowExtended(uint32 indexed seasonId, uint64 claimsCloseAt);

    error SeasonAlreadyOpen();
    error SeasonUnknown();
    error EmptyRoot();
    error ClaimsNotOpen();
    error ClaimsClosed();
    error ClaimsStillOpen();
    error AlreadyClaimed();
    error BadProof();
    error ExceedsWalletCap(uint256 cap, uint256 amount);
    error ExceedsSeasonCap(uint256 remaining, uint256 amount);
    error BadClaimWindow();
    error AlreadySwept();
    error TokenNotAllowed();
    error Underfunded(uint256 balance, uint256 reserved);

    constructor(address initialOwner) Ownable(initialOwner) {}

    /// @notice Always reverts. Without an owner no season could be opened or swept again.
    function renounceOwnership() public pure override {
        revert("Renouncing ownership is disabled");
    }

    /// @notice Allow or disallow a token for new seasons. A token with no code cannot be
    ///         allowed. Disallowing affects only seasons opened later.
    function setRewardToken(IERC20 token, bool allowed) external onlyOwner {
        if (allowed && address(token).code.length == 0) revert TokenNotAllowed();
        rewardTokenAllowed[token] = allowed;
        emit RewardTokenSet(address(token), allowed);
    }

    /**
     * @notice Opens a season with its root and its caps.
     * @dev A season can be opened exactly once. Re-posting a root would let the operator
     *      rewrite entitlements after people had already read them, which is the single
     *      most valuable thing an attacker who compromised the owner key could do — so it
     *      is not possible even for the owner. A mistaken root is corrected by opening a
     *      new season, visibly, not by editing this one.
     *
     *      Caps are per season rather than global constants because the right numbers are a
     *      product decision that depends on real battle volume, and §L defers them to what
     *      the rewardless launch shows. The mechanism is fixed here; the numbers are not.
     *
     *      The token must be allowed, and the balance must already cover this season's cap on
     *      top of what the other unswept seasons in that token may still pay, so fund the
     *      season (up to its cap) before opening it.
     */
    function openSeason(
        uint32 seasonId,
        bytes32 merkleRoot,
        IERC20 token,
        uint256 perWalletCap,
        uint256 seasonCap,
        uint64 claimsOpenAt,
        uint64 claimsCloseAt
    ) external onlyOwner {
        if (_seasons[seasonId].merkleRoot != bytes32(0)) revert SeasonAlreadyOpen();
        if (merkleRoot == bytes32(0)) revert EmptyRoot();
        if (claimsCloseAt <= claimsOpenAt) revert BadClaimWindow();
        if (!rewardTokenAllowed[token]) revert TokenNotAllowed();

        _seasons[seasonId] = Season({
            merkleRoot: merkleRoot,
            token: token,
            perWalletCap: perWalletCap,
            seasonCap: seasonCap,
            totalClaimed: 0,
            claimsOpenAt: claimsOpenAt,
            claimsCloseAt: claimsCloseAt
        });
        reserved[token] += seasonCap;
        uint256 balance = token.balanceOf(address(this));
        if (balance < reserved[token]) revert Underfunded(balance, reserved[token]);
        _pausedTimeAtOpen[seasonId] = _pausedTimeSoFar();

        emit SeasonOpened(seasonId, merkleRoot, address(token), perWalletCap, seasonCap, claimsOpenAt, claimsCloseAt);
    }

    /**
     * @notice Claims a season entitlement for `wallet`.
     * @dev Permissionless in who *sends* it but not in who is *paid*: the leaf binds the
     *      beneficiary, so anyone may pay the gas to deliver someone else's reward and
     *      nobody can redirect it. That makes sponsored claims possible without adding a
     *      way to steal one.
     *
     *      Effects before interactions, and the nullifier is set before the transfer, so a
     *      token with a callback cannot re-enter into a second claim.
     */
    function claim(
        uint32 seasonId,
        address wallet,
        uint256 amount,
        bytes32[] calldata proof
    ) external whenNotPaused {
        Season storage season = _seasons[seasonId];
        if (season.merkleRoot == bytes32(0)) revert SeasonUnknown();
        if (block.timestamp < season.claimsOpenAt) revert ClaimsNotOpen();
        // A pause after a sweep still moves the close, but the swept share is gone.
        if (swept[seasonId] || block.timestamp >= effectiveClaimsCloseAt(seasonId)) revert ClaimsClosed();

        bytes32 nullifier = claimNullifier(seasonId, wallet);
        if (claimed[nullifier]) revert AlreadyClaimed();

        if (amount > season.perWalletCap) revert ExceedsWalletCap(season.perWalletCap, amount);
        uint256 remaining = season.seasonCap - season.totalClaimed;
        if (amount > remaining) revert ExceedsSeasonCap(remaining, amount);

        bytes32 leaf = rewardLeaf(seasonId, wallet, address(season.token), amount);
        if (!_verifyProof(proof, season.merkleRoot, leaf)) revert BadProof();

        claimed[nullifier] = true;
        season.totalClaimed += amount;
        reserved[season.token] -= amount;

        emit RewardClaimed(seasonId, wallet, amount, nullifier);
        // Some tokens refuse a zero transfer; a zero leaf is still recorded as claimed.
        if (amount > 0) season.token.safeTransfer(wallet, amount);
    }

    /**
     * @notice Recovers what a closed season never paid out, once.
     * @dev Only after the window shuts, so this cannot be used to pull the funds out from
     *      under people who are still entitled to them. It sends at most the season's own
     *      unclaimed share (its cap less what it paid), and never what the balance must keep
     *      for other seasons not yet swept. Seasons share one balance per token, so before
     *      this a sweep sent all of it, including what open seasons still owed. A season
     *      funded below its cap may sweep less than its share; what it leaves stays for a
     *      later season's sweep.
     *
     *      "After the window shuts" means after effectiveClaimsCloseAt, which a pause moves
     *      later, and never while paused, so a pause can only delay a sweep.
     */
    function sweepUnclaimed(uint32 seasonId, address to) external onlyOwner whenNotPaused {
        Season storage season = _seasons[seasonId];
        if (season.merkleRoot == bytes32(0)) revert SeasonUnknown();
        if (block.timestamp < effectiveClaimsCloseAt(seasonId)) revert ClaimsStillOpen();
        if (swept[seasonId]) revert AlreadySwept();
        swept[seasonId] = true;

        // The season is closed, so nothing more is owed from its share.
        uint256 unclaimed = season.seasonCap - season.totalClaimed;
        reserved[season.token] -= unclaimed;

        uint256 balance = season.token.balanceOf(address(this));
        uint256 kept = reserved[season.token];
        uint256 free = balance > kept ? balance - kept : 0;
        uint256 amount = unclaimed < free ? unclaimed : free;

        emit UnclaimedSwept(seasonId, to, amount);
        // A fully claimed season sweeps nothing, and some tokens refuse a zero transfer.
        if (amount > 0) season.token.safeTransfer(to, amount);
    }

    /// @notice Give a season's players longer to claim: move its close later, never earlier.
    /// @dev For time players lost through no fault of their own, such as a sequencer outage
    ///      or a pause in the token itself, which the distributor's own pause accounting cannot
    ///      see. Not after the season is swept, since its unclaimed share is gone.
    function extendClaimWindow(uint32 seasonId, uint64 newCloseAt) external onlyOwner {
        Season storage season = _seasons[seasonId];
        if (season.merkleRoot == bytes32(0)) revert SeasonUnknown();
        if (swept[seasonId]) revert AlreadySwept();
        if (newCloseAt <= season.claimsCloseAt) revert BadClaimWindow();
        season.claimsCloseAt = newCloseAt;
        emit ClaimWindowExtended(seasonId, newCloseAt);
    }

    function pause() external onlyOwner {
        _pause();
        pausedAt = uint64(block.timestamp);
    }

    function unpause() external onlyOwner {
        _unpause();
        totalPausedTime += uint64(block.timestamp) - pausedAt;
        pausedAt = 0;
    }

    function getSeason(uint32 seasonId) external view returns (Season memory) {
        return _seasons[seasonId];
    }

    /// @notice When claims for a season really close: its claimsCloseAt moved later by every
    ///         second claims have been paused since it opened, the current pause included.
    /// @dev    A pause before the window opened, or after it closed, also counts. Both only
    ///         give players longer, and a season already swept stays closed regardless. So a
    ///         pause after the close but before the sweep reopens the season for the time
    ///         paused; that is intended, since it can only ever favour players.
    ///         uint256 so a season opened with a far-future close cannot overflow.
    function effectiveClaimsCloseAt(uint32 seasonId) public view returns (uint256) {
        return uint256(_seasons[seasonId].claimsCloseAt) + _pausedTimeSoFar() - _pausedTimeAtOpen[seasonId];
    }

    function _pausedTimeSoFar() private view returns (uint64) {
        return totalPausedTime + (paused() ? uint64(block.timestamp) - pausedAt : 0);
    }

    /// @notice Whether this wallet has already claimed this season.
    function hasClaimed(uint32 seasonId, address wallet) external view returns (bool) {
        return claimed[claimNullifier(seasonId, wallet)];
    }

    /// @notice The one-time claim id for a wallet in a season.
    /// @dev Derived rather than supplied, so a claimant cannot choose their own nullifier
    ///      and mint themselves a second claim.
    function claimNullifier(uint32 seasonId, address wallet) public pure returns (bytes32) {
        return keccak256(abi.encode(seasonId, wallet));
    }

    /**
     * @notice The reward leaf, byte-identical to the protocol's `rewardMerkleLeaf`.
     * @dev `abi.encodePacked` over fixed-width fields only, which is why the protocol's
     *      layout avoids length prefixes: framing it would mean reimplementing the
     *      canonical writer on chain. `block.chainid` and `address(this)` come from the
     *      chain rather than the caller, so a proof built for another deployment cannot be
     *      replayed here — it simply hashes to a leaf that is not in this root.
     */
    function rewardLeaf(
        uint32 seasonId,
        address wallet,
        address token,
        uint256 amount
    ) public view returns (bytes32) {
        return rewardLeafFor(block.chainid, address(this), seasonId, wallet, token, amount);
    }

    /**
     * @notice The same leaf for an arbitrary chain and distributor.
     * @dev Pure, so off-chain tooling can cross-check a tree it built against this exact
     *      encoding, and so the encoding is testable against a fixed vector without
     *      depending on where a test happens to deploy this contract. The security property
     *      is unaffected: `claim` always goes through `rewardLeaf`, which supplies
     *      `block.chainid` and `address(this)` itself and never takes them from a caller.
     */
    function rewardLeafFor(
        uint256 chainId,
        address distributor,
        uint32 seasonId,
        address wallet,
        address token,
        uint256 amount
    ) public pure returns (bytes32) {
        return keccak256(
            abi.encodePacked(
                REWARD_LEAF_DOMAIN,
                REWARD_LEAF_SCHEMA_VERSION,
                chainId,
                distributor,
                uint256(seasonId),
                wallet,
                token,
                amount
            )
        );
    }

    /**
     * @dev Verifies a proof using the protocol's domain-separated node hash, not
     *      OpenZeppelin's. `MerkleProof.verify` hashes a sorted pair with no tag, which
     *      lets an internal node be presented as a leaf; the tag is what makes that
     *      structurally impossible.
     */
    function _verifyProof(bytes32[] calldata proof, bytes32 root, bytes32 leaf) private pure returns (bool) {
        bytes32 computed = leaf;
        for (uint256 i = 0; i < proof.length; i++) {
            computed = _hashNode(computed, proof[i]);
        }
        return computed == root;
    }

    /// @dev `keccak256(NODE_DOMAIN || min(a,b) || max(a,b))`, matching `merkleNode`.
    function _hashNode(bytes32 a, bytes32 b) private pure returns (bytes32) {
        return a <= b
            ? keccak256(abi.encodePacked(MERKLE_NODE_DOMAIN, a, b))
            : keccak256(abi.encodePacked(MERKLE_NODE_DOMAIN, b, a));
    }
}
