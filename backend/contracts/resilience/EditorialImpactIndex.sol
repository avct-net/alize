// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IEditorialImpactIndex} from "../interfaces/IEditorialImpactIndex.sol";
import {
    BPS_DENOMINATOR,
    BASE_MULTIPLIER_BPS,
    DAO_ROLE,
    MODERATOR_ROLE,
    RECORDER_ROLE,
    ZeroAddressNotAllowed
} from "../types/AlizeTypes.sol";

/**
 * @title EditorialImpactIndex
 * @author Alize Chain
 * @notice Isolated, DAO-governable module for news editorial quality (latent multiplier),
 *         strictly usage-driven News IRC, content-hash anchoring, and moderation revocability.
 * @dev Deliberately isolated from `ResilienceIndex` (near EIP-170 limit) to keep core IRC/ICE
 *      accounting lean while allowing Phase 2 DAO governance over editorial scoring weights.
 *      Anti-editorial-farming invariant: anchoring a publication credits strictly 0 IRC; the
 *      latent editorial multiplier (default 1.00x .. 1.25x) activates exclusively when unique
 *      verified QR scans or shares are recorded.
 */
contract EditorialImpactIndex is AccessControl, IEditorialImpactIndex {
    // Bitmask flags matching `frontend/src/lib/editorialScoring.ts` bit-for-bit
    uint8 public constant FLAG_HAS_IMAGE = 1 << 0;
    uint8 public constant FLAG_HAS_CAROUSEL = 1 << 1;
    uint8 public constant FLAG_CALIBRATED_SUMMARY = 1 << 2;
    uint8 public constant FLAG_LONG_CONTENT = 1 << 3;
    uint8 public constant FLAG_DATE_RANGE = 1 << 4;
    uint8 public constant FLAG_PRACTICAL_INFO = 1 << 5;
    uint8 public constant FLAG_MODERATOR_VALIDATED = 1 << 6;
    uint8 public constant VALID_FLAGS_MASK = 0x7F; // bits 0..6

    uint16 public constant MAX_BONUS_MULTIPLIER_CAP_BPS = 10_000; // <= 2.00x max ceiling
    uint16 public constant MAX_DISCOVERY_WINDOW_DAYS = 90;

    error InvalidNewsId();
    error InvalidContentHash();
    error InvalidQualityFlags();
    error NewsAlreadyAnchored();
    error NewsNotFound();
    error NewsNotPublished();
    error InvalidNewsStatus();
    error AlreadyRecorded();
    error InvalidWeightsSum();
    error InvalidMultiplierBounds();
    error InvalidSubIrcWeights();
    error InvalidDiscoveryWindow();

    /// @notice Active DAO configuration version (incremented on every parameter update).
    uint32 public configVersion = 1;

    /// @notice Base latent multiplier in BPS (default 10_000 = 1.00x).
    uint16 public baseMultiplierBps = uint16(BASE_MULTIPLIER_BPS);

    /// @notice Maximum editorial bonus added to base multiplier in BPS (default 2_500 = +0.25x).
    uint16 public maxBonusMultiplierBps = 2_500;

    /// @notice Total number of anchored news items.
    uint256 public totalAnchoredNews;

    QualityWeightsBps private _qualityWeights;
    SubIrcWeightsBps private _subIrcWeights;
    VisibilityWeightsBps private _visibilityWeights;

    mapping(bytes32 => NewsImpactRecord) private _records;
    mapping(bytes32 => mapping(address => bool)) public hasScanned;
    mapping(bytes32 => mapping(address => bool)) public hasShared;

    /**
     * @param adminMultisig Phase 1 Foundation admin multisig (receives DEFAULT_ADMIN_ROLE).
     * @param daoGovernor   Phase 1 governance multisig or Phase 2 DAO Timelock (receives DAO_ROLE).
     * @param initialOperator Optional initial backend/relayer signer granted RECORDER_ROLE & MODERATOR_ROLE.
     */
    constructor(
        address adminMultisig,
        address daoGovernor,
        address initialOperator
    ) {
        if (adminMultisig == address(0) || daoGovernor == address(0)) {
            revert ZeroAddressNotAllowed();
        }

        _grantRole(DEFAULT_ADMIN_ROLE, adminMultisig);
        _grantRole(DAO_ROLE, daoGovernor);
        _grantRole(MODERATOR_ROLE, adminMultisig);

        if (initialOperator != address(0)) {
            _grantRole(RECORDER_ROLE, initialOperator);
            _grantRole(MODERATOR_ROLE, initialOperator);
        }

        // Default v1 DAO-governable scoring weights (10_000 BPS = 100%)
        _qualityWeights = QualityWeightsBps({
            hasImageBps: 2_000,
            hasCarouselBps: 1_500,
            hasCalibratedSummaryBps: 1_500,
            hasLongContentBps: 2_500,
            hasDateRangeBps: 1_000,
            hasPracticalInfoBps: 500,
            moderatorValidatedBps: 1_000
        });

        _subIrcWeights = SubIrcWeightsBps({
            pointsPerScanBps: 700,
            maxScanPointsBps: 7_000,
            pointsPerShareBps: 350,
            maxSharePointsBps: 3_000
        });

        _visibilityWeights = VisibilityWeightsBps({
            editorialWeightBps: 3_500,
            freshnessWeightBps: 3_000,
            dynamicsWeightBps: 2_500,
            proximityWeightBps: 1_000,
            discoveryWindowDays: 14
        });
    }

    // =========================================================================
    // Anchoring & Editorial Revision (RECORDER_ROLE)
    // =========================================================================

    /**
     * @notice Anchors a newly published news item on-chain with its canonical contentHash and
     *         latent editorial quality flags. Credits strictly 0 News IRC on publication.
     */
    function anchorNews(
        bytes32 newsId,
        address author,
        bytes32 contentHash,
        uint8 qualityFlags,
        bool preValidated
    ) external override onlyRole(RECORDER_ROLE) {
        if (newsId == bytes32(0)) revert InvalidNewsId();
        if (author == address(0)) revert ZeroAddressNotAllowed();
        if (contentHash == bytes32(0)) revert InvalidContentHash();
        if ((qualityFlags & ~VALID_FLAGS_MASK) != 0) revert InvalidQualityFlags();
        if (_records[newsId].status != NewsLifecycleStatus.NONE) {
            revert NewsAlreadyAnchored();
        }

        uint8 effectiveFlags = preValidated
            ? (qualityFlags | FLAG_MODERATOR_VALIDATED)
            : (qualityFlags & ~FLAG_MODERATOR_VALIDATED);

        (, uint16 multBps) = _computeQualityAndMultiplier(
            effectiveFlags,
            NewsLifecycleStatus.PUBLISHED
        );

        uint64 nowTs = uint64(block.timestamp);
        uint32 ver = configVersion;

        _records[newsId] = NewsImpactRecord({
            author: author,
            anchoredAt: nowTs,
            qualityFlags: effectiveFlags,
            status: NewsLifecycleStatus.PUBLISHED,
            cachedMultiplierBps: multBps,
            contentHash: contentHash,
            uniqueScanCount: 0,
            uniqueShareCount: 0,
            configVersionAtAnchor: ver,
            updatedAt: nowTs,
            cachedSubIrcBps: 0 // Anti-farming invariant: strictly 0 on publication
        });

        unchecked {
            totalAnchoredNews += 1;
        }

        emit NewsAnchored(
            newsId,
            author,
            contentHash,
            effectiveFlags,
            multBps,
            ver
        );
    }

    /**
     * @notice Updates anchored contentHash and editorial quality flags after an author revision.
     */
    function updateNewsEditorial(
        bytes32 newsId,
        bytes32 newContentHash,
        uint8 newQualityFlags,
        bool resetValidation
    ) external override onlyRole(RECORDER_ROLE) {
        NewsImpactRecord storage rec = _records[newsId];
        if (rec.status == NewsLifecycleStatus.NONE) revert NewsNotFound();
        if (newContentHash == bytes32(0)) revert InvalidContentHash();
        if ((newQualityFlags & ~VALID_FLAGS_MASK) != 0) {
            revert InvalidQualityFlags();
        }

        bool keepValidated = !resetValidation &&
            ((rec.qualityFlags & FLAG_MODERATOR_VALIDATED) != 0);
        uint8 effectiveFlags = keepValidated
            ? (newQualityFlags | FLAG_MODERATOR_VALIDATED)
            : (newQualityFlags & ~FLAG_MODERATOR_VALIDATED);

        rec.contentHash = newContentHash;
        rec.qualityFlags = effectiveFlags;
        rec.updatedAt = uint64(block.timestamp);

        (uint16 multBps, uint16 subIrcBps) = _recomputeAndCache(rec);

        emit NewsEditorialUpdated(
            newsId,
            newContentHash,
            effectiveFlags,
            multBps,
            subIrcBps
        );
    }

    // =========================================================================
    // Verified Usage Activation (RECORDER_ROLE)
    // =========================================================================

    /// @notice Default base structure IRC signal units credited on verified QR scan before multiplier.
    uint256 public constant SCAN_BASE_SIGNAL = 120;

    /// @notice Default base structure IRC signal units credited on verified share before multiplier.
    uint256 public constant SHARE_BASE_SIGNAL = 60;

    /// @notice ActionValidator serviceId reserved for verified news shares.
    uint256 public constant NEWS_SHARE_SERVICE_ID = 2;

    /**
     * @notice Plug-and-play deferred impact entry point invoked by ActionValidator.validateDeferredAction / validateNewsAction.
     */
    function recordVerifiedUsage(
        bytes32 targetId,
        address actor,
        uint256 serviceId,
        bytes32 proofRef
    )
        external
        override
        onlyRole(RECORDER_ROLE)
        returns (address beneficiary, uint256 baseSignal, uint16 multiplierBps, uint16 subScoreBps)
    {
        if (serviceId == NEWS_SHARE_SERVICE_ID) {
            (beneficiary, multiplierBps, subScoreBps) = _recordVerifiedShare(targetId, actor);
            baseSignal = SHARE_BASE_SIGNAL;
        } else {
            (beneficiary, multiplierBps, subScoreBps) = _recordVerifiedScan(targetId, actor, proofRef);
            baseSignal = SCAN_BASE_SIGNAL;
        }
    }

    /**
     * @notice Records a unique verified on-site QR scan for a published news item,
     *         activating the latent editorial multiplier.
     */
    function recordVerifiedScan(
        bytes32 newsId,
        address member,
        bytes32 proofRef
    )
        external
        override
        onlyRole(RECORDER_ROLE)
        returns (address author, uint16 multiplierBps, uint16 newSubIrcBps)
    {
        return _recordVerifiedScan(newsId, member, proofRef);
    }

    /**
     * @notice Records a unique verified share for a published news item,
     *         activating the latent editorial multiplier.
     */
    function recordVerifiedShare(
        bytes32 newsId,
        address member
    )
        external
        override
        onlyRole(RECORDER_ROLE)
        returns (address author, uint16 multiplierBps, uint16 newSubIrcBps)
    {
        return _recordVerifiedShare(newsId, member);
    }

    function _recordVerifiedScan(
        bytes32 newsId,
        address member,
        bytes32 proofRef
    ) private returns (address author, uint16 multiplierBps, uint16 newSubIrcBps) {
        if (member == address(0)) revert ZeroAddressNotAllowed();
        NewsImpactRecord storage rec = _records[newsId];
        if (rec.status == NewsLifecycleStatus.NONE) revert NewsNotFound();
        if (rec.status != NewsLifecycleStatus.PUBLISHED) {
            revert NewsNotPublished();
        }
        if (hasScanned[newsId][member]) revert AlreadyRecorded();

        hasScanned[newsId][member] = true;
        unchecked {
            rec.uniqueScanCount += 1;
        }
        rec.updatedAt = uint64(block.timestamp);

        author = rec.author;
        (multiplierBps, newSubIrcBps) = _recomputeAndCache(rec);

        emit VerifiedScanRecorded(
            newsId,
            member,
            proofRef,
            rec.uniqueScanCount,
            newSubIrcBps
        );
    }

    function _recordVerifiedShare(
        bytes32 newsId,
        address member
    ) private returns (address author, uint16 multiplierBps, uint16 newSubIrcBps) {
        if (member == address(0)) revert ZeroAddressNotAllowed();
        NewsImpactRecord storage rec = _records[newsId];
        if (rec.status == NewsLifecycleStatus.NONE) revert NewsNotFound();
        if (rec.status != NewsLifecycleStatus.PUBLISHED) {
            revert NewsNotPublished();
        }
        if (hasShared[newsId][member]) revert AlreadyRecorded();

        hasShared[newsId][member] = true;
        unchecked {
            rec.uniqueShareCount += 1;
        }
        rec.updatedAt = uint64(block.timestamp);

        author = rec.author;
        (multiplierBps, newSubIrcBps) = _recomputeAndCache(rec);

        emit VerifiedShareRecorded(
            newsId,
            member,
            rec.uniqueShareCount,
            newSubIrcBps
        );
    }

    // =========================================================================
    // Moderation & Revocability (MODERATOR_ROLE)
    // =========================================================================

    /**
     * @notice Marks an anchored news item as validated by a Foundation moderator,
     *         granting the `FLAG_MODERATOR_VALIDATED` quality criterion.
     */
    function validateNews(
        bytes32 newsId
    ) external override onlyRole(MODERATOR_ROLE) {
        NewsImpactRecord storage rec = _records[newsId];
        if (rec.status == NewsLifecycleStatus.NONE) revert NewsNotFound();

        rec.qualityFlags = rec.qualityFlags | FLAG_MODERATOR_VALIDATED;
        rec.updatedAt = uint64(block.timestamp);

        (uint16 multBps, uint16 subIrcBps) = _recomputeAndCache(rec);

        emit NewsValidated(newsId, msg.sender, multBps, subIrcBps);
    }

    /**
     * @notice Transitions news status (`PUBLISHED`, `ON_HOLD`, `DISABLED`).
     * @dev Setting `ON_HOLD` or `DISABLED` immediately revokes the latent multiplier
     *      and zeroes News IRC (`0`). Setting back to `PUBLISHED` cleanly restores both
     *      from the preserved unique usage counters.
     */
    function setNewsStatus(
        bytes32 newsId,
        NewsLifecycleStatus newStatus,
        bytes32 reasonHash
    ) external override onlyRole(MODERATOR_ROLE) {
        if (newStatus == NewsLifecycleStatus.NONE) revert InvalidNewsStatus();
        NewsImpactRecord storage rec = _records[newsId];
        NewsLifecycleStatus prev = rec.status;
        if (prev == NewsLifecycleStatus.NONE) revert NewsNotFound();

        rec.status = newStatus;
        rec.updatedAt = uint64(block.timestamp);

        (uint16 multBps, uint16 subIrcBps) = _recomputeAndCache(rec);

        emit NewsStatusChanged(
            newsId,
            prev,
            newStatus,
            msg.sender,
            reasonHash,
            multBps,
            subIrcBps
        );
    }

    // =========================================================================
    // DAO Governance Parameter Updates (DAO_ROLE)
    // =========================================================================

    function updateMultiplierBounds(
        uint16 newBaseMultiplierBps,
        uint16 newMaxBonusMultiplierBps
    ) external onlyRole(DAO_ROLE) {
        if (
            newBaseMultiplierBps < BPS_DENOMINATOR ||
            newBaseMultiplierBps > 20_000 ||
            newMaxBonusMultiplierBps > MAX_BONUS_MULTIPLIER_CAP_BPS
        ) {
            revert InvalidMultiplierBounds();
        }

        baseMultiplierBps = newBaseMultiplierBps;
        maxBonusMultiplierBps = newMaxBonusMultiplierBps;
        unchecked {
            configVersion += 1;
        }

        emit MultiplierBoundsUpdated(
            configVersion,
            newBaseMultiplierBps,
            newMaxBonusMultiplierBps
        );
    }

    function updateQualityWeights(
        QualityWeightsBps calldata weights
    ) external onlyRole(DAO_ROLE) {
        uint256 sum = uint256(weights.hasImageBps) +
            uint256(weights.hasCarouselBps) +
            uint256(weights.hasCalibratedSummaryBps) +
            uint256(weights.hasLongContentBps) +
            uint256(weights.hasDateRangeBps) +
            uint256(weights.hasPracticalInfoBps) +
            uint256(weights.moderatorValidatedBps);

        if (sum != BPS_DENOMINATOR) revert InvalidWeightsSum();

        _qualityWeights = weights;
        unchecked {
            configVersion += 1;
        }

        emit QualityWeightsUpdated(configVersion, weights);
    }

    function updateSubIrcWeights(
        SubIrcWeightsBps calldata weights
    ) external onlyRole(DAO_ROLE) {
        if (
            weights.pointsPerScanBps == 0 ||
            weights.pointsPerShareBps == 0 ||
            uint256(weights.maxScanPointsBps) +
                uint256(weights.maxSharePointsBps) !=
            BPS_DENOMINATOR
        ) {
            revert InvalidSubIrcWeights();
        }

        _subIrcWeights = weights;
        unchecked {
            configVersion += 1;
        }

        emit SubIrcWeightsUpdated(configVersion, weights);
    }

    function updateVisibilityWeights(
        VisibilityWeightsBps calldata weights
    ) external onlyRole(DAO_ROLE) {
        uint256 sum = uint256(weights.editorialWeightBps) +
            uint256(weights.freshnessWeightBps) +
            uint256(weights.dynamicsWeightBps) +
            uint256(weights.proximityWeightBps);

        if (sum != BPS_DENOMINATOR) revert InvalidWeightsSum();
        if (
            weights.discoveryWindowDays == 0 ||
            weights.discoveryWindowDays > MAX_DISCOVERY_WINDOW_DAYS
        ) {
            revert InvalidDiscoveryWindow();
        }

        _visibilityWeights = weights;
        unchecked {
            configVersion += 1;
        }

        emit VisibilityWeightsUpdated(configVersion, weights);
    }

    // =========================================================================
    // Views (1-to-1 with Backend / Frontend)
    // =========================================================================

    function getConfig()
        external
        view
        override
        returns (EditorialScoringConfigData memory)
    {
        return
            EditorialScoringConfigData({
                configVersion: configVersion,
                baseMultiplierBps: baseMultiplierBps,
                maxBonusMultiplierBps: maxBonusMultiplierBps,
                qualityWeights: _qualityWeights,
                subIrcWeights: _subIrcWeights,
                visibilityWeights: _visibilityWeights
            });
    }

    function getNewsRecord(
        bytes32 newsId
    ) external view override returns (NewsImpactRecord memory) {
        return _records[newsId];
    }

    function getLiveNewsMetrics(
        bytes32 newsId
    )
        external
        view
        override
        returns (
            uint16 qualityBps,
            uint16 multiplierBps,
            uint16 subIrcBps,
            uint16 scanPointsBps,
            uint16 sharePointsBps
        )
    {
        NewsImpactRecord storage rec = _records[newsId];
        if (rec.status != NewsLifecycleStatus.PUBLISHED) {
            return (0, 0, 0, 0, 0);
        }

        (qualityBps, multiplierBps) = _computeQualityAndMultiplier(
            rec.qualityFlags,
            rec.status
        );
        (subIrcBps, scanPointsBps, sharePointsBps) = _computeSubIrcBps(
            rec.uniqueScanCount,
            rec.uniqueShareCount,
            multiplierBps
        );
    }

    // =========================================================================
    // Internal Pure / View Scoring Math
    // =========================================================================

    function _recomputeAndCache(
        NewsImpactRecord storage rec
    ) internal returns (uint16 multBps, uint16 subIrcBps) {
        if (rec.status != NewsLifecycleStatus.PUBLISHED) {
            rec.cachedMultiplierBps = 0;
            rec.cachedSubIrcBps = 0;
            return (0, 0);
        }

        (, multBps) = _computeQualityAndMultiplier(rec.qualityFlags, rec.status);
        (subIrcBps, , ) = _computeSubIrcBps(
            rec.uniqueScanCount,
            rec.uniqueShareCount,
            multBps
        );

        rec.cachedMultiplierBps = multBps;
        rec.cachedSubIrcBps = subIrcBps;
    }

    function _computeQualityAndMultiplier(
        uint8 flags,
        NewsLifecycleStatus status
    ) internal view returns (uint16 qualityBps, uint16 multiplierBps) {
        if (status != NewsLifecycleStatus.PUBLISHED) {
            return (0, 0);
        }

        QualityWeightsBps memory w = _qualityWeights;
        uint256 q;
        if ((flags & FLAG_HAS_IMAGE) != 0) q += w.hasImageBps;
        if ((flags & FLAG_HAS_CAROUSEL) != 0) q += w.hasCarouselBps;
        if ((flags & FLAG_CALIBRATED_SUMMARY) != 0) q += w.hasCalibratedSummaryBps;
        if ((flags & FLAG_LONG_CONTENT) != 0) q += w.hasLongContentBps;
        if ((flags & FLAG_DATE_RANGE) != 0) q += w.hasDateRangeBps;
        if ((flags & FLAG_PRACTICAL_INFO) != 0) q += w.hasPracticalInfoBps;
        if ((flags & FLAG_MODERATOR_VALIDATED) != 0) q += w.moderatorValidatedBps;

        if (q > BPS_DENOMINATOR) q = BPS_DENOMINATOR;
        qualityBps = uint16(q);

        uint256 bonus = (q * uint256(maxBonusMultiplierBps) + (BPS_DENOMINATOR / 2)) /
            BPS_DENOMINATOR;
        multiplierBps = uint16(uint256(baseMultiplierBps) + bonus);
    }

    function _computeConcavePoints(
        uint32 count,
        uint16 perEventBps,
        uint16 maxCapBps
    ) internal pure returns (uint16) {
        if (count == 0 || perEventBps == 0 || maxCapBps == 0) return 0;
        uint256 raw = uint256(count) * uint256(perEventBps);
        uint256 cap = uint256(maxCapBps);
        // Rounded integer concave curve: raw / (1 + raw / cap) = (raw * cap) / (cap + raw)
        uint256 pts = (raw * cap + ((cap + raw) / 2)) / (cap + raw);
        return pts > cap ? maxCapBps : uint16(pts);
    }

    function _computeSubIrcBps(
        uint32 scanCount,
        uint32 shareCount,
        uint16 multiplierBps
    )
        internal
        view
        returns (uint16 subIrcBps, uint16 scanPointsBps, uint16 sharePointsBps)
    {
        if (multiplierBps == 0 || (scanCount == 0 && shareCount == 0)) {
            return (0, 0, 0);
        }

        SubIrcWeightsBps memory sw = _subIrcWeights;
        scanPointsBps = _computeConcavePoints(
            scanCount,
            sw.pointsPerScanBps,
            sw.maxScanPointsBps
        );
        sharePointsBps = _computeConcavePoints(
            shareCount,
            sw.pointsPerShareBps,
            sw.maxSharePointsBps
        );

        uint256 rawUsage = uint256(scanPointsBps) + uint256(sharePointsBps);
        if (rawUsage > BPS_DENOMINATOR) rawUsage = BPS_DENOMINATOR;

        uint256 boosted = (rawUsage * uint256(multiplierBps) +
            (BPS_DENOMINATOR / 2)) / BPS_DENOMINATOR;
        subIrcBps = boosted > BPS_DENOMINATOR
            ? BPS_DENOMINATOR
            : uint16(boosted);
    }
}
