// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IResilienceLifecycleModule} from "../interfaces/IResilienceLifecycleModule.sol";
import {
    BPS_DENOMINATOR,
    INITIAL_RESILIENCE_SCORE_BPS,
    DAO_ROLE,
    MODERATOR_ROLE,
    RECORDER_ROLE,
    UnauthorizedCaller,
    ZeroAddressNotAllowed
} from "../types/AlizeTypes.sol";

interface IResilienceLifecycleSource {
    function getIrcScore(address account) external view returns (uint256);

    function getCurrentPeriodId() external view returns (uint256);

    function getMemberLifecycleInputs(
        address member
    )
        external
        view
        returns (
            bool registered,
            uint64 registeredAt,
            bytes32 geoKey,
            bytes32 regionKey,
            bytes32 countryKey,
            uint256[6] memory ircPillars,
            uint256 deptCounted,
            uint256 regionCounted
        );

    function applyPillarSignal(
        address member,
        bool isIrc,
        bool isAdd,
        uint256 pillar,
        uint256 delta,
        bytes32 geoKey,
        bytes32 regionKey,
        bytes32 countryKey
    ) external;
}

/**
 * @title ResilienceLifecycleModule
 * @author Alize Chain
 * @notice Isolated DAO-governable v2 IRC lifecycle, 70/30 EMA dynamics, Cultural Memory archive,
 *         10 progressive maintained tiers (65% -> 99%), Territorial Pioneer equity, and 3-destination reporting.
 */
contract ResilienceLifecycleModule is AccessControl, IResilienceLifecycleModule {
    uint8 public constant TIER_COUNT = 10;
    uint16 public constant MAX_SINGLE_PENALTY_BPS = 5_000;

    // Pedagogical missing-criteria bitmask constants for next-tier guidance
    uint8 public constant MASK_LONGEVITY = 1 << 0;
    uint8 public constant MASK_EDITORIAL_QUALITY = 1 << 1;
    uint8 public constant MASK_DISTINCT_SUPPORTERS = 1 << 2;
    uint8 public constant MASK_LOCAL_SUPPORT = 1 << 3;
    uint8 public constant MASK_ACTIVE_PILLARS = 1 << 4;
    uint8 public constant MASK_DAO_PARTICIPATION = 1 << 5;
    uint8 public constant MASK_CLEAN_RECORD = 1 << 6;

    error MemberNotRegistered();
    error InvalidEmaWeights();
    error InvalidTierIndex();
    error InvalidTierCeiling();
    error InvalidPauseDuration();
    error InvalidLifecycleTransition();
    error InvalidPenaltyParams();
    error PenaltyNotFound();
    error PenaltyAlreadyRevoked();
    error PeriodAlreadySettled();

    struct MemberLifecycleData {
        MemberLifecycleState state;
        bool initialized;
        uint16 rawEmaIrcBps;
        uint16 lastActiveIrcBps;
        uint16 frozenIrcBps;
        uint64 pausedUntil;
        uint256 lastSettledPeriodId;
        uint256 lastActivePeriodId;
        uint256 archivedAtPeriod;
        bytes32 archiveReasonHash;
        // Latest verified qualitative inputs (maintained across periods)
        uint16 avgEditorialQualityBps;
        uint16 distinctSupporters;
        uint16 localSupportCount;
        bool daoParticipationMet;
        // Trajectory tracking
        uint16 settledCount;
        int16 prevDelta;
        int16 lastDelta;
        uint8 positiveStreak;
        uint8 negativeStreak;
        bool hadInterruption;
        // Abuse penalty tracking
        uint16 activeAbusePenalties;
        uint8 highestMaintainedTier;
    }

    IResilienceLifecycleSource public immutable resilienceIndex;

    EmaConfig private _emaConfig;
    TierRule[10] private _tiers;

    mapping(address member => MemberLifecycleData) private _memberData;
    mapping(address member => AbusePenaltyRecord[]) private _penalties;

    constructor(address resilienceIndex_, address admin, address daoGovernor) {
        if (resilienceIndex_ == address(0) || admin == address(0) || daoGovernor == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        resilienceIndex = IResilienceLifecycleSource(resilienceIndex_);

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MODERATOR_ROLE, admin);
        _grantRole(RECORDER_ROLE, admin);
        _grantRole(DAO_ROLE, daoGovernor);

        _emaConfig = EmaConfig({
            historyWeightBps: 7_000,
            activityWeightBps: 3_000,
            maxPauseDuration: 180 days,
            pioneerDeptMaxCounted: 3,
            configVersion: 1
        });

        // Default 10 progressive tiers (65% -> 99%), fully DAO-configurable after partner workshops
        _tiers[0] = TierRule(6_500, 0, 0, 0, 0, 1, false, false, false);
        _tiers[1] = TierRule(7_500, 180, 5_000, 3, 1, 2, false, false, false);
        _tiers[2] = TierRule(8_500, 365, 6_500, 6, 2, 3, false, true, false);
        _tiers[3] = TierRule(9_000, 730, 7_000, 10, 3, 4, false, true, true);
        _tiers[4] = TierRule(9_200, 1_095, 7_500, 15, 4, 4, true, true, true);
        _tiers[5] = TierRule(9_400, 1_460, 7_800, 20, 5, 5, true, true, true);
        _tiers[6] = TierRule(9_600, 1_825, 8_000, 28, 6, 5, true, true, true);
        _tiers[7] = TierRule(9_700, 2_190, 8_300, 35, 8, 6, true, true, true);
        _tiers[8] = TierRule(9_800, 2_555, 8_600, 45, 10, 6, true, true, true);
        _tiers[9] = TierRule(9_900, 2_920, 9_000, 60, 12, 6, true, true, true);
    }

    // =========================================================================
    // Period Settlement: EMA 70/30 + Qualitative Criteria + Trajectory
    // =========================================================================

    /**
     * @inheritdoc IResilienceLifecycleModule
     */
    function settleMemberPeriod(address member, PeriodSettlementInput calldata input) external {
        if (!hasRole(RECORDER_ROLE, msg.sender) && !hasRole(MODERATOR_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        (bool registered, , , , , , , ) = resilienceIndex.getMemberLifecycleInputs(member);
        if (!registered) {
            revert MemberNotRegistered();
        }

        MemberLifecycleData storage d = _memberData[member];
        if (d.state == MemberLifecycleState.ARCHIVED_MEMORY) {
            // Cultural Memory is permanently frozen — never altered
            return;
        }

        uint256 periodId = resilienceIndex.getCurrentPeriodId();
        if (d.initialized && d.lastSettledPeriodId == periodId) {
            revert PeriodAlreadySettled();
        }

        // Respect active temporary pause (0 decay while within bounded pause window)
        if (d.state == MemberLifecycleState.TEMPORARY_PAUSE) {
            if (block.timestamp <= d.pausedUntil) {
                d.lastSettledPeriodId = periodId;
                return;
            }
            d.state = MemberLifecycleState.ACTIVE;
            d.pausedUntil = 0;
        }

        uint16 clampedActivity = input.periodActivityBps > BPS_DENOMINATOR
            ? uint16(BPS_DENOMINATOR)
            : input.periodActivityBps;

        uint16 prevEma = d.initialized ? d.rawEmaIrcBps : _initialBaseIrc(member);
        uint16 nextEma = uint16(
            (uint256(prevEma) * _emaConfig.historyWeightBps + uint256(clampedActivity) * _emaConfig.activityWeightBps) /
                BPS_DENOMINATOR
        );

        // Preserve last active consolidated IRC before any zero-activity period for retroactive Cultural Memory
        if (clampedActivity > 0) {
            uint16 prevConsolidated = _computeConsolidatedFromData(member, d, prevEma);
            if (prevConsolidated > 0) {
                d.lastActiveIrcBps = prevConsolidated;
                d.lastActivePeriodId = periodId;
            }
        } else if (d.initialized && d.lastActiveIrcBps == 0) {
            d.lastActiveIrcBps = _computeConsolidatedFromData(member, d, prevEma);
            d.lastActivePeriodId = d.lastSettledPeriodId;
        }

        // Update trajectory deltas
        int16 delta = int16(int256(uint256(nextEma)) - int256(uint256(prevEma)));
        d.prevDelta = d.lastDelta;
        d.lastDelta = delta;
        if (delta > 0) {
            d.positiveStreak = d.positiveStreak < 255 ? d.positiveStreak + 1 : 255;
            d.negativeStreak = 0;
        } else if (delta < 0) {
            d.negativeStreak = d.negativeStreak < 255 ? d.negativeStreak + 1 : 255;
            d.positiveStreak = 0;
        }

        d.initialized = true;
        d.rawEmaIrcBps = nextEma;
        d.lastSettledPeriodId = periodId;
        d.settledCount += 1;
        d.avgEditorialQualityBps = input.avgEditorialQualityBps;
        d.distinctSupporters = input.distinctSupporters;
        d.localSupportCount = input.localSupportCount;
        d.daoParticipationMet = input.daoParticipationMet;

        (uint8 tierIdx, uint16 ceilingBps, , , ) = _evaluateTiers(member, d);
        if (tierIdx > d.highestMaintainedTier) {
            d.highestMaintainedTier = tierIdx;
        }
        uint16 consolidated = nextEma > ceilingBps ? ceilingBps : nextEma;
        if (clampedActivity > 0) {
            d.lastActiveIrcBps = consolidated;
            d.lastActivePeriodId = periodId;
        }

        TrajectoryStatus traj = _computeTrajectory(d);
        emit MemberPeriodSettled(member, periodId, nextEma, consolidated, tierIdx, traj);
    }

    // =========================================================================
    // Lifecycle Transitions: Pause, Cultural Memory Archive, Abuse & Rehab
    // =========================================================================

    /**
     * @inheritdoc IResilienceLifecycleModule
     */
    function requestTemporaryPause(address member, uint64 durationSeconds, bytes32 reasonHash) external {
        if (msg.sender != member && !hasRole(MODERATOR_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (durationSeconds == 0 || durationSeconds > _emaConfig.maxPauseDuration) {
            revert InvalidPauseDuration();
        }
        (bool registered, , , , , , , ) = resilienceIndex.getMemberLifecycleInputs(member);
        if (!registered) {
            revert MemberNotRegistered();
        }

        MemberLifecycleData storage d = _memberData[member];
        if (d.state == MemberLifecycleState.ARCHIVED_MEMORY || d.state == MemberLifecycleState.SUSPENDED_ABUSE) {
            revert InvalidLifecycleTransition();
        }

        d.state = MemberLifecycleState.TEMPORARY_PAUSE;
        d.pausedUntil = uint64(block.timestamp) + durationSeconds;
        d.hadInterruption = true;

        emit MemberPaused(member, d.pausedUntil, reasonHash);
    }

    /**
     * @inheritdoc IResilienceLifecycleModule
     */
    function resumeFromPause(address member) external {
        if (msg.sender != member && !hasRole(MODERATOR_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        MemberLifecycleData storage d = _memberData[member];
        if (d.state != MemberLifecycleState.TEMPORARY_PAUSE) {
            revert InvalidLifecycleTransition();
        }
        d.state = MemberLifecycleState.ACTIVE;
        d.pausedUntil = 0;
        emit MemberResumed(member, msg.sender);
    }

    /**
     * @inheritdoc IResilienceLifecycleModule
     */
    function archiveCulturalMemory(address member, bool useLastActiveScore, bytes32 reasonHash) external {
        if (msg.sender != member && !hasRole(MODERATOR_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        (bool registered, , , , , , , ) = resilienceIndex.getMemberLifecycleInputs(member);
        if (!registered) {
            revert MemberNotRegistered();
        }

        MemberLifecycleData storage d = _memberData[member];
        if (d.state == MemberLifecycleState.SUSPENDED_ABUSE || d.state == MemberLifecycleState.ARCHIVED_MEMORY) {
            revert InvalidLifecycleTransition();
        }

        uint16 currentScore = _computeConsolidatedFromData(
            member,
            d,
            d.initialized ? d.rawEmaIrcBps : _initialBaseIrc(member)
        );
        bool retro = useLastActiveScore && d.lastActiveIrcBps > currentScore;
        uint16 frozen = retro ? d.lastActiveIrcBps : currentScore;

        uint256 periodId = resilienceIndex.getCurrentPeriodId();
        d.state = MemberLifecycleState.ARCHIVED_MEMORY;
        d.frozenIrcBps = frozen;
        d.archivedAtPeriod = retro && d.lastActivePeriodId > 0 ? d.lastActivePeriodId : periodId;
        d.archiveReasonHash = reasonHash;
        d.pausedUntil = 0;

        emit CulturalMemoryArchived(member, frozen, d.archivedAtPeriod, retro, reasonHash);
    }

    /**
     * @inheritdoc IResilienceLifecycleModule
     */
    function applyAbusePenalty(
        address member,
        uint8 targetPillar,
        uint16 penaltyBps,
        bytes32 reasonHash
    ) external returns (uint256 penaltyId) {
        if (!hasRole(MODERATOR_ROLE, msg.sender) && !hasRole(DAO_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (targetPillar > 5 || penaltyBps == 0 || penaltyBps > MAX_SINGLE_PENALTY_BPS || reasonHash == bytes32(0)) {
            revert InvalidPenaltyParams();
        }

        (bool registered, , bytes32 geoKey, bytes32 regionKey, bytes32 countryKey, , , ) = resilienceIndex
            .getMemberLifecycleInputs(member);
        if (!registered) {
            revert MemberNotRegistered();
        }

        MemberLifecycleData storage d = _memberData[member];
        if (!d.initialized) {
            d.rawEmaIrcBps = _initialBaseIrc(member);
            d.initialized = true;
        }
        d.state = MemberLifecycleState.SUSPENDED_ABUSE;
        d.rawEmaIrcBps = d.rawEmaIrcBps > penaltyBps ? d.rawEmaIrcBps - penaltyBps : 0;
        d.activeAbusePenalties += 1;
        d.positiveStreak = 0;
        d.negativeStreak = d.negativeStreak < 255 ? d.negativeStreak + 1 : 255;

        penaltyId = _penalties[member].length;
        _penalties[member].push(
            AbusePenaltyRecord({
                targetPillar: targetPillar,
                penaltyBps: penaltyBps,
                appliedAt: uint64(block.timestamp),
                reasonHash: reasonHash,
                revoked: false
            })
        );

        resilienceIndex.applyPillarSignal(member, true, false, targetPillar, penaltyBps, geoKey, regionKey, countryKey);

        emit AbusePenaltyApplied(member, penaltyId, targetPillar, penaltyBps, reasonHash);
    }

    /**
     * @inheritdoc IResilienceLifecycleModule
     */
    function rehabilitateMember(
        address member,
        uint256 penaltyId,
        bool restorePillarPoints,
        bytes32 reasonHash
    ) external {
        if (!hasRole(MODERATOR_ROLE, msg.sender) && !hasRole(DAO_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (penaltyId >= _penalties[member].length) {
            revert PenaltyNotFound();
        }
        AbusePenaltyRecord storage rec = _penalties[member][penaltyId];
        if (rec.revoked) {
            revert PenaltyAlreadyRevoked();
        }
        rec.revoked = true;

        MemberLifecycleData storage d = _memberData[member];
        if (d.activeAbusePenalties > 0) {
            d.activeAbusePenalties -= 1;
        }
        if (d.activeAbusePenalties == 0 && d.state == MemberLifecycleState.SUSPENDED_ABUSE) {
            d.state = MemberLifecycleState.ACTIVE;
        }

        if (restorePillarPoints) {
            uint256 restored = uint256(d.rawEmaIrcBps) + rec.penaltyBps;
            d.rawEmaIrcBps = restored > BPS_DENOMINATOR ? uint16(BPS_DENOMINATOR) : uint16(restored);
            (, , bytes32 geoKey, bytes32 regionKey, bytes32 countryKey, , , ) = resilienceIndex
                .getMemberLifecycleInputs(member);
            resilienceIndex.applyPillarSignal(
                member,
                true,
                true,
                rec.targetPillar,
                rec.penaltyBps,
                geoKey,
                regionKey,
                countryKey
            );
        }

        emit MemberRehabilitated(member, penaltyId, restorePillarPoints, reasonHash);
    }

    // =========================================================================
    // DAO Governance Parameter Updates (DAO_ROLE)
    // =========================================================================

    /**
     * @inheritdoc IResilienceLifecycleModule
     */
    function updateEmaConfig(
        uint16 historyWeightBps,
        uint16 activityWeightBps,
        uint64 maxPauseDuration,
        uint16 pioneerDeptMaxCounted
    ) external onlyRole(DAO_ROLE) {
        if (uint256(historyWeightBps) + uint256(activityWeightBps) != BPS_DENOMINATOR) {
            revert InvalidEmaWeights();
        }
        if (maxPauseDuration == 0) {
            revert InvalidPauseDuration();
        }
        uint32 nextVer = _emaConfig.configVersion + 1;
        _emaConfig = EmaConfig({
            historyWeightBps: historyWeightBps,
            activityWeightBps: activityWeightBps,
            maxPauseDuration: maxPauseDuration,
            pioneerDeptMaxCounted: pioneerDeptMaxCounted,
            configVersion: nextVer
        });
        emit EmaConfigUpdated(nextVer, historyWeightBps, activityWeightBps, maxPauseDuration, pioneerDeptMaxCounted);
    }

    /**
     * @inheritdoc IResilienceLifecycleModule
     */
    function updateTierRule(uint8 tierIndex, TierRule calldata rule) external onlyRole(DAO_ROLE) {
        if (tierIndex >= TIER_COUNT) {
            revert InvalidTierIndex();
        }
        if (rule.ceilingBps == 0 || rule.ceilingBps > BPS_DENOMINATOR) {
            revert InvalidTierCeiling();
        }
        if (tierIndex > 0 && rule.ceilingBps <= _tiers[tierIndex - 1].ceilingBps) {
            revert InvalidTierCeiling();
        }
        if (tierIndex + 1 < TIER_COUNT && rule.ceilingBps >= _tiers[tierIndex + 1].ceilingBps) {
            revert InvalidTierCeiling();
        }
        _tiers[tierIndex] = rule;
        emit TierRuleUpdated(tierIndex, rule.ceilingBps, rule.minLongevityDays, rule.mustMaintain);
    }

    // =========================================================================
    // Views: 3 Destinations (Public, Institutions, Visibility/Sorting)
    // =========================================================================

    function getEmaConfig() external view returns (EmaConfig memory) {
        return _emaConfig;
    }

    function getTierRule(uint8 tierIndex) external view returns (TierRule memory) {
        if (tierIndex >= TIER_COUNT) {
            revert InvalidTierIndex();
        }
        return _tiers[tierIndex];
    }

    function getAbusePenalty(address member, uint256 penaltyId) external view returns (AbusePenaltyRecord memory) {
        if (penaltyId >= _penalties[member].length) {
            revert PenaltyNotFound();
        }
        return _penalties[member][penaltyId];
    }

    function getAbusePenaltyCount(address member) external view returns (uint256) {
        return _penalties[member].length;
    }

    /**
     * @inheritdoc IResilienceLifecycleModule
     */
    function getInstitutionalReport(address member) external view returns (InstitutionalIrcReport memory report) {
        MemberLifecycleData storage d = _memberData[member];
        uint16 rawEma = d.initialized ? d.rawEmaIrcBps : _initialBaseIrc(member);
        (
            uint8 tierIdx,
            uint16 ceilingBps,
            uint16 nextCeilingBps,
            uint8 nextMissingMask,
            bool isPioneer,
            uint32 longevityDays
        ) = _evaluateTiersFull(member, d);

        bool isMemory = d.state == MemberLifecycleState.ARCHIVED_MEMORY;
        uint16 consolidated = isMemory ? d.frozenIrcBps : (rawEma > ceilingBps ? ceilingBps : rawEma);
        TrajectoryStatus traj = _computeTrajectory(d);
        uint16 visibility = _computeVisibilityScore(consolidated, traj, isPioneer, d.state);

        return
            InstitutionalIrcReport({
                consolidatedIrcBps: consolidated,
                rawEmaIrcBps: rawEma,
                currentTierIndex: tierIdx,
                tierCeilingBps: ceilingBps,
                nextTierCeilingBps: nextCeilingBps,
                nextTierMissingMask: nextMissingMask,
                lifecycleState: d.state,
                trajectory: traj,
                isTerritorialPioneer: isPioneer,
                isCulturalMemory: isMemory,
                visibilityScoreBps: visibility,
                longevityDays: longevityDays,
                activeAbusePenalties: d.activeAbusePenalties
            });
    }

    // =========================================================================
    // Internal Helpers
    // =========================================================================

    function _initialBaseIrc(address member) private view returns (uint16) {
        uint256 score = resilienceIndex.getIrcScore(member);
        return score > BPS_DENOMINATOR ? uint16(BPS_DENOMINATOR) : uint16(score);
    }

    function _computeConsolidatedFromData(
        address member,
        MemberLifecycleData storage d,
        uint16 rawEma
    ) private view returns (uint16) {
        if (d.state == MemberLifecycleState.ARCHIVED_MEMORY) {
            return d.frozenIrcBps;
        }
        (, uint16 ceilingBps, , , ) = _evaluateTiers(member, d);
        return rawEma > ceilingBps ? ceilingBps : rawEma;
    }

    function _evaluateTiers(
        address member,
        MemberLifecycleData storage d
    )
        private
        view
        returns (
            uint8 tierIdx,
            uint16 ceilingBps,
            uint16 nextCeilingBps,
            uint8 nextMissingMask,
            bool isPioneer
        )
    {
        (tierIdx, ceilingBps, nextCeilingBps, nextMissingMask, isPioneer, ) = _evaluateTiersFull(member, d);
    }

    function _evaluateTiersFull(
        address member,
        MemberLifecycleData storage d
    )
        private
        view
        returns (
            uint8 tierIdx,
            uint16 ceilingBps,
            uint16 nextCeilingBps,
            uint8 nextMissingMask,
            bool isPioneer,
            uint32 longevityDays
        )
    {
        (bool registered, uint64 registeredAt, , , , uint256[6] memory pillars, uint256 deptCounted, ) = resilienceIndex
            .getMemberLifecycleInputs(member);

        if (!registered) {
            return (0, _tiers[0].ceilingBps, _tiers[1].ceilingBps, MASK_ACTIVE_PILLARS, false, 0);
        }

        longevityDays = block.timestamp > registeredAt ? uint32((block.timestamp - registeredAt) / 1 days) : 0;
        isPioneer = deptCounted <= _emaConfig.pioneerDeptMaxCounted;

        uint8 activePillars = 0;
        for (uint256 p = 0; p < 6; ++p) {
            if (pillars[p] > INITIAL_RESILIENCE_SCORE_BPS) {
                activePillars += 1;
            }
        }

        // Tier 0 (65%) is always the baseline ceiling for registered members
        tierIdx = 0;
        ceilingBps = _tiers[0].ceilingBps;

        // Evaluate tiers 1..9 strictly cumulatively: every previous AND current criterion must hold
        for (uint8 i = 1; i < TIER_COUNT; ++i) {
            uint8 mask = _checkTierCriteria(_tiers[i], d, longevityDays, activePillars, isPioneer);
            if (mask == 0) {
                tierIdx = i;
                ceilingBps = _tiers[i].ceilingBps;
            } else {
                nextCeilingBps = _tiers[i].ceilingBps;
                nextMissingMask = mask;
                return (tierIdx, ceilingBps, nextCeilingBps, nextMissingMask, isPioneer, longevityDays);
            }
        }

        // All tiers unlocked (99%)
        return (tierIdx, ceilingBps, ceilingBps, 0, isPioneer, longevityDays);
    }

    function _checkTierCriteria(
        TierRule storage rule,
        MemberLifecycleData storage d,
        uint32 longevityDays,
        uint8 activePillars,
        bool isPioneer
    ) private view returns (uint8 mask) {
        if (longevityDays < rule.minLongevityDays) {
            mask |= MASK_LONGEVITY;
        }
        if (d.avgEditorialQualityBps < rule.minEditorialQualityBps) {
            mask |= MASK_EDITORIAL_QUALITY;
        }
        if (d.distinctSupporters < rule.minDistinctSupporters) {
            mask |= MASK_DISTINCT_SUPPORTERS;
        }
        // Territorial equity: isolated rural Pioneers are never blocked by local density
        if (!isPioneer && d.localSupportCount < rule.minLocalSupport) {
            mask |= MASK_LOCAL_SUPPORT;
        }
        if (activePillars < rule.minActivePillars) {
            mask |= MASK_ACTIVE_PILLARS;
        }
        if (rule.requireDaoParticipation && !d.daoParticipationMet) {
            mask |= MASK_DAO_PARTICIPATION;
        }
        if (rule.requireCleanRecord && (d.activeAbusePenalties > 0 || d.state == MemberLifecycleState.SUSPENDED_ABUSE)) {
            mask |= MASK_CLEAN_RECORD;
        }
    }

    function _computeTrajectory(MemberLifecycleData storage d) private view returns (TrajectoryStatus) {
        if (d.state == MemberLifecycleState.ARCHIVED_MEMORY) {
            return TrajectoryStatus.ARCHIVED_MEMORY;
        }
        if (d.state == MemberLifecycleState.TEMPORARY_PAUSE) {
            return TrajectoryStatus.INTERRUPTED;
        }
        if (d.settledCount < 2) {
            return TrajectoryStatus.NEW;
        }
        if (d.positiveStreak >= 2) {
            if (d.lastDelta > d.prevDelta) {
                return TrajectoryStatus.ACCELERATING;
            }
            return TrajectoryStatus.STEADY_GROWTH;
        }
        if (d.lastDelta == 0 && d.prevDelta == 0) {
            return TrajectoryStatus.STABLE;
        }
        if ((d.lastDelta > 0 && d.prevDelta < 0) || (d.lastDelta < 0 && d.prevDelta > 0)) {
            return TrajectoryStatus.IRREGULAR;
        }
        if (d.hadInterruption || d.negativeStreak >= 2) {
            return TrajectoryStatus.INTERRUPTED;
        }
        return TrajectoryStatus.STABLE;
    }

    function _computeVisibilityScore(
        uint16 consolidatedIrcBps,
        TrajectoryStatus traj,
        bool isPioneer,
        MemberLifecycleState state
    ) private pure returns (uint16) {
        if (state == MemberLifecycleState.SUSPENDED_ABUSE) {
            return consolidatedIrcBps / 2;
        }
        uint256 score = consolidatedIrcBps;
        if (traj == TrajectoryStatus.ACCELERATING) {
            score += 800;
        } else if (traj == TrajectoryStatus.STEADY_GROWTH) {
            score += 400;
        }
        if (isPioneer && state == MemberLifecycleState.ACTIVE) {
            score += 250;
        }
        return score > BPS_DENOMINATOR ? uint16(BPS_DENOMINATOR) : uint16(score);
    }
}
