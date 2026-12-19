// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {IDeferredImpactModule} from "./IDeferredImpactModule.sol";

/**
 * @title IEditorialImpactIndex
 * @author Alize Chain
 * @notice Isolated on-chain registry for news editorial quality (latent multiplier),
 *         usage-driven News Sub-IRC, DAO-governable BPS parameters, and moderation revocability.
 */
interface IEditorialImpactIndex is IDeferredImpactModule {
    enum NewsLifecycleStatus {
        NONE,
        PUBLISHED,
        ON_HOLD,
        DISABLED
    }

    struct QualityWeightsBps {
        uint16 hasImageBps;
        uint16 hasCarouselBps;
        uint16 hasCalibratedSummaryBps;
        uint16 hasLongContentBps;
        uint16 hasDateRangeBps;
        uint16 hasPracticalInfoBps;
        uint16 moderatorValidatedBps;
    }

    struct SubIrcWeightsBps {
        uint16 pointsPerScanBps;
        uint16 maxScanPointsBps;
        uint16 pointsPerShareBps;
        uint16 maxSharePointsBps;
    }

    struct VisibilityWeightsBps {
        uint16 editorialWeightBps;
        uint16 freshnessWeightBps;
        uint16 dynamicsWeightBps;
        uint16 proximityWeightBps;
        uint16 discoveryWindowDays;
    }

    struct EditorialScoringConfigData {
        uint32 configVersion;
        uint16 baseMultiplierBps;
        uint16 maxBonusMultiplierBps;
        QualityWeightsBps qualityWeights;
        SubIrcWeightsBps subIrcWeights;
        VisibilityWeightsBps visibilityWeights;
    }

    struct NewsImpactRecord {
        address author;
        uint64 anchoredAt;
        uint8 qualityFlags;
        NewsLifecycleStatus status;
        uint16 cachedMultiplierBps;
        bytes32 contentHash;
        uint32 uniqueScanCount;
        uint32 uniqueShareCount;
        uint32 configVersionAtAnchor;
        uint64 updatedAt;
        uint16 cachedSubIrcBps;
    }

    event NewsAnchored(
        bytes32 indexed newsId,
        address indexed author,
        bytes32 contentHash,
        uint8 qualityFlags,
        uint16 multiplierBps,
        uint32 configVersion
    );

    event NewsEditorialUpdated(
        bytes32 indexed newsId,
        bytes32 contentHash,
        uint8 qualityFlags,
        uint16 multiplierBps,
        uint16 subIrcBps
    );

    event VerifiedScanRecorded(
        bytes32 indexed newsId,
        address indexed member,
        bytes32 proofRef,
        uint32 totalUniqueScans,
        uint16 newSubIrcBps
    );

    event VerifiedShareRecorded(
        bytes32 indexed newsId,
        address indexed member,
        uint32 totalUniqueShares,
        uint16 newSubIrcBps
    );

    event NewsValidated(
        bytes32 indexed newsId,
        address indexed moderator,
        uint16 newMultiplierBps,
        uint16 newSubIrcBps
    );

    event NewsStatusChanged(
        bytes32 indexed newsId,
        NewsLifecycleStatus previousStatus,
        NewsLifecycleStatus newStatus,
        address indexed moderator,
        bytes32 reasonHash,
        uint16 newMultiplierBps,
        uint16 newSubIrcBps
    );

    event MultiplierBoundsUpdated(
        uint32 indexed configVersion,
        uint16 baseMultiplierBps,
        uint16 maxBonusMultiplierBps
    );

    event QualityWeightsUpdated(
        uint32 indexed configVersion,
        QualityWeightsBps weights
    );

    event SubIrcWeightsUpdated(
        uint32 indexed configVersion,
        SubIrcWeightsBps weights
    );

    event VisibilityWeightsUpdated(
        uint32 indexed configVersion,
        VisibilityWeightsBps weights
    );

    function anchorNews(
        bytes32 newsId,
        address author,
        bytes32 contentHash,
        uint8 qualityFlags,
        bool preValidated
    ) external;

    function updateNewsEditorial(
        bytes32 newsId,
        bytes32 newContentHash,
        uint8 newQualityFlags,
        bool resetValidation
    ) external;

    function recordVerifiedScan(
        bytes32 newsId,
        address member,
        bytes32 proofRef
    ) external returns (address author, uint16 multiplierBps, uint16 newSubIrcBps);

    function recordVerifiedShare(
        bytes32 newsId,
        address member
    ) external returns (address author, uint16 multiplierBps, uint16 newSubIrcBps);

    function validateNews(bytes32 newsId) external;

    function setNewsStatus(
        bytes32 newsId,
        NewsLifecycleStatus newStatus,
        bytes32 reasonHash
    ) external;

    function getConfig() external view returns (EditorialScoringConfigData memory);

    function getNewsRecord(
        bytes32 newsId
    ) external view returns (NewsImpactRecord memory);

    function getLiveNewsMetrics(
        bytes32 newsId
    )
        external
        view
        returns (
            uint16 qualityBps,
            uint16 multiplierBps,
            uint16 subIrcBps,
            uint16 scanPointsBps,
            uint16 sharePointsBps
        );
}
