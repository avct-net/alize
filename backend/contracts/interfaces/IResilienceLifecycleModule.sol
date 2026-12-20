// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/**
 * @title IResilienceLifecycleModule
 * @author Alize Chain
 * @notice Isolated DAO-governable v2 module adding:
 *         1. Period EMA dynamics: IRC(t) = 70% * IRC(t-1) + 30% * Activity(t)
 *         2. 4-state member lifecycle (ACTIVE, TEMPORARY_PAUSE, ARCHIVED_MEMORY, SUSPENDED_ABUSE)
 *            respecting Cultural Memory of closed structures & reserving penalties strictly for abuse
 *         3. 10 cumulative & maintained qualitative tiers (65% -> 99%) + Territorial Pioneer equity
 *         4. Trajectory indicator & 3-destination Institutional/Public/Visibility reporting.
 */
interface IResilienceLifecycleModule {
    enum MemberLifecycleState {
        ACTIVE,
        TEMPORARY_PAUSE,
        ARCHIVED_MEMORY,
        SUSPENDED_ABUSE
    }

    enum TrajectoryStatus {
        NEW,
        ACCELERATING,
        STEADY_GROWTH,
        STABLE,
        IRREGULAR,
        INTERRUPTED,
        ARCHIVED_MEMORY
    }

    struct EmaConfig {
        uint16 historyWeightBps;
        uint16 activityWeightBps;
        uint64 maxPauseDuration;
        uint16 pioneerDeptMaxCounted;
        uint32 configVersion;
    }

    struct TierRule {
        uint16 ceilingBps;
        uint32 minLongevityDays;
        uint16 minEditorialQualityBps;
        uint16 minDistinctSupporters;
        uint16 minLocalSupport;
        uint8 minActivePillars;
        bool requireDaoParticipation;
        bool requireCleanRecord;
        bool mustMaintain;
    }

    struct PeriodSettlementInput {
        uint16 periodActivityBps;
        uint16 avgEditorialQualityBps;
        uint16 distinctSupporters;
        uint16 localSupportCount;
        bool daoParticipationMet;
    }

    struct AbusePenaltyRecord {
        uint8 targetPillar;
        uint16 penaltyBps;
        uint64 appliedAt;
        bytes32 reasonHash;
        bool revoked;
    }

    struct InstitutionalIrcReport {
        uint16 consolidatedIrcBps;
        uint16 rawEmaIrcBps;
        uint8 currentTierIndex;
        uint16 tierCeilingBps;
        uint16 nextTierCeilingBps;
        uint8 nextTierMissingMask;
        MemberLifecycleState lifecycleState;
        TrajectoryStatus trajectory;
        bool isTerritorialPioneer;
        bool isCulturalMemory;
        uint16 visibilityScoreBps;
        uint32 longevityDays;
        uint16 activeAbusePenalties;
    }

    event EmaConfigUpdated(
        uint32 indexed configVersion,
        uint16 historyWeightBps,
        uint16 activityWeightBps,
        uint64 maxPauseDuration,
        uint16 pioneerDeptMaxCounted
    );

    event TierRuleUpdated(uint8 indexed tierIndex, uint16 ceilingBps, uint32 minLongevityDays, bool mustMaintain);

    event MemberPeriodSettled(
        address indexed member,
        uint256 indexed periodId,
        uint16 rawEmaIrcBps,
        uint16 consolidatedIrcBps,
        uint8 tierIndex,
        TrajectoryStatus trajectory
    );

    event MemberPaused(address indexed member, uint64 pausedUntil, bytes32 reasonHash);

    event MemberResumed(address indexed member, address indexed actor);

    event CulturalMemoryArchived(
        address indexed member,
        uint16 frozenIrcBps,
        uint256 archivedAtPeriod,
        bool usedRetroactiveScore,
        bytes32 reasonHash
    );

    event AbusePenaltyApplied(
        address indexed member,
        uint256 indexed penaltyId,
        uint8 targetPillar,
        uint16 penaltyBps,
        bytes32 reasonHash
    );

    event MemberRehabilitated(
        address indexed member,
        uint256 indexed penaltyId,
        bool restoredPillarPoints,
        bytes32 reasonHash
    );

    function settleMemberPeriod(address member, PeriodSettlementInput calldata input) external;

    function requestTemporaryPause(address member, uint64 durationSeconds, bytes32 reasonHash) external;

    function resumeFromPause(address member) external;

    function archiveCulturalMemory(address member, bool useLastActiveScore, bytes32 reasonHash) external;

    function applyAbusePenalty(
        address member,
        uint8 targetPillar,
        uint16 penaltyBps,
        bytes32 reasonHash
    ) external returns (uint256 penaltyId);

    function rehabilitateMember(
        address member,
        uint256 penaltyId,
        bool restorePillarPoints,
        bytes32 reasonHash
    ) external;

    function updateEmaConfig(
        uint16 historyWeightBps,
        uint16 activityWeightBps,
        uint64 maxPauseDuration,
        uint16 pioneerDeptMaxCounted
    ) external;

    function updateTierRule(uint8 tierIndex, TierRule calldata rule) external;

    function getEmaConfig() external view returns (EmaConfig memory);

    function getTierRule(uint8 tierIndex) external view returns (TierRule memory);

    function getInstitutionalReport(address member) external view returns (InstitutionalIrcReport memory);
}
