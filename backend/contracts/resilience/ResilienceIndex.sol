// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IResilience} from "../interfaces/IResilience.sol";
import {ICampaign} from "../interfaces/ICampaign.sol";
import {IGenerosityIndex} from "../interfaces/IGenerosityIndex.sol";
import {ICampaignImpactModule} from "../interfaces/ICampaignImpactModule.sol";
import {
    MemberType,
    GeoLocation,
    BPS_DENOMINATOR,
    INITIAL_RESILIENCE_SCORE_BPS,
    ENGAGEMENT_STAKE,
    ENGAGEMENT_UNSTAKE,
    ENGAGEMENT_SOUTIEN,
    ENGAGEMENT_COLLECTIVELY_BOOST,
    ENGAGEMENT_COUPON_BOOST,
    ENGAGEMENT_RECLAIM_SOUTIEN,
    MODERATOR_ROLE,
    RECORDER_ROLE,
    CAMPAIGN_ROLE,
    DAO_ROLE,
    UnauthorizedCaller,
    ZeroAddressNotAllowed,
    RealizationAlreadyRecorded,
    InvalidSnapshotId,
    InvalidPillarWeights,
    CouponAlreadyCorrected
} from "../types/AlizeTypes.sol";

/**
 * @title ResilienceIndex
 * @author Alize Chain
 * @notice Maintains distinct Cultural Resilience Index (IRC, 6 pillars) and Ecosystem Contribution Index
 *         (ICE, 4 pillars), multi-country territorial accumulators, convex generosity bonus, and O(1) snapshots.
 * @dev IRC and ICE are never added together. All territorial aggregations and snapshot closures operate in O(1)
 *      without iterating over countries, subdivisions, or members.
 */
contract ResilienceIndex is AccessControl, IResilience {
    /// @dev Per-member resilience and contribution tracking state.
    struct MemberResilienceState {
        bool registered;
        bool active;
        bool counted;
        MemberType memberType;
        uint64 registeredAt;
        uint256[6] ircPillars;
        uint256[4] icePillars;
    }

    /// @dev Sealed snapshot record preserving aggregates, stocks, weights, and formula version.
    struct SnapshotData {
        bool exists;
        uint64 timestamp;
        uint32 formulaVersion;
        uint256 totalRegistered;
        uint256 totalCounted;
        uint256 totalActivities;
        uint256 totalRealizations;
        uint16[6] ircWeights;
        uint16[4] iceWeights;
        uint256[6] globalIrcPillars;
        uint256[4] globalIcePillars;
    }

    /// @dev Stored delta from a coupon support or contribution event for exact non-destructive reversal.
    struct DeltaRecord {
        bool recorded;
        bool corrected;
        uint256 primaryDelta;
        uint256 secondaryDelta;
    }

    /// @notice Optional CampaignManager contract coordinating annual/semi-annual campaigns.
    ICampaign public campaignManager;

    /// @notice Isolated DAO-governable convex generosity engine.
    IGenerosityIndex public generosityIndex;

    /// @notice Isolated campaign IRC/ICE impact adapter.
    ICampaignImpactModule public campaignImpactModule;

    /// @notice Active scoring formula version incremented on parameter changes.
    uint32 public formulaVersion = 1;

    /// @notice Maximum ICE financial score increment per contribution event (prevents raw amount dominance).
    uint256 public iceFinancialCapPerContribution = 500;

    /// @notice Maximum cumulative ICE financial score delta per period.
    uint256 public iceFinancialCapPerPeriod = 2_000;

    /// @notice Maximum IRC support pillar delta per coupon event (diversity over raw volume).
    uint256 public ircCouponSignalCap = 400;

    /// @dev Active period ID (next snapshotId to be sealed).
    uint256 private _currentPeriodId = 1;

    /// @dev Global registered and counted member totals.
    uint256 private _totalRegistered;
    uint256 private _totalCounted;

    /// @dev IRC 6-pillar weights in BPS (sum == 10,000).
    uint16[6] private _ircWeights = [uint16(2_500), 1_500, 1_500, 1_500, 2_000, 1_000];

    /// @dev ICE 4-pillar weights in BPS (sum == 10,000).
    uint16[4] private _iceWeights = [uint16(2_500), 2_500, 3_000, 2_000];

    /// @dev Global cumulative IRC and ICE pillar accumulators.
    uint256[6] private _globalIrcPillars;
    uint256[4] private _globalIcePillars;

    /// @dev Per-member state.
    mapping(address member => MemberResilienceState state) private _members;

    /// @dev Current member registered location keys for atomic stock transfer on relocation.
    mapping(address member => bytes32 geoKey) private _memberGeoKey;
    mapping(address member => bytes32 regionKey) private _memberRegionKey;
    mapping(address member => bytes32 countryKey) private _memberCountryKey;

    /// @dev Territorial, regional, and national member stocks (registered vs counted after first activity).
    mapping(bytes32 geoKey => uint256) private _geoRegistered;
    mapping(bytes32 geoKey => uint256) private _geoCounted;
    mapping(bytes32 regionKey => uint256) private _regionRegistered;
    mapping(bytes32 regionKey => uint256) private _regionCounted;
    mapping(bytes32 countryKey => uint256) private _countryRegistered;
    mapping(bytes32 countryKey => uint256) private _countryCounted;

    /// @dev Period-scoped territorial, regional, and national pillar accumulators.
    mapping(uint256 periodId => mapping(bytes32 geoKey => uint256[6])) private _ircGeoPillars;
    mapping(uint256 periodId => mapping(bytes32 geoKey => uint256[4])) private _iceGeoPillars;
    mapping(uint256 periodId => mapping(bytes32 regionKey => uint256[6])) private _ircRegionPillars;
    mapping(uint256 periodId => mapping(bytes32 regionKey => uint256[4])) private _iceRegionPillars;
    mapping(uint256 periodId => mapping(bytes32 countryKey => uint256[6])) private _ircCountryPillars;
    mapping(uint256 periodId => mapping(bytes32 countryKey => uint256[4])) private _iceCountryPillars;

    /// @dev Period-scoped global activity and realization counts.
    mapping(uint256 periodId => uint256) private _periodActivities;
    mapping(uint256 periodId => uint256) private _periodRealizations;

    /// @dev Sealed historical snapshots indexed by snapshotId.
    mapping(uint256 snapshotId => SnapshotData) private _snapshots;

    /// @dev Unique realization registry preventing replay.
    mapping(bytes32 realizationId => bool) private _recordedRealizations;

    /// @dev Recorded coupon IRC and ICE deltas for exact unit reversal.
    mapping(bytes32 couponId => DeltaRecord) private _couponIrcDeltas;
    mapping(bytes32 contributionRef => DeltaRecord) private _couponIceDeltas;

    /// @dev Distinct coupon supporters per target for diversity-weighted IRC tracking.
    mapping(address target => mapping(bytes32 geoKey => uint256)) private _targetGeoSupportCount;

    /// @dev Period ICE financial contribution delta per contributor for capping.
    mapping(uint256 periodId => mapping(address contributor => uint256)) private _periodIceFinancialAccrued;

    /// @dev Recorded sponsor per member for Objective 2.1 converted-referral credit upon first validated activity.
    mapping(address member => address sponsor) private _memberSponsor;

    /**
     * @notice Restricts caller to authorized `RECORDER_ROLE` contracts, reverting with `UnauthorizedCaller`.
     */
    modifier onlyRecorder() {
        _checkRecorder();
        _;
    }

    function _checkRecorder() private view {
        if (!hasRole(RECORDER_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
    }

    /**
     * @notice Initializes ResilienceIndex with the interim admin multisig.
     * @param admin Address granted `DEFAULT_ADMIN_ROLE` and `MODERATOR_ROLE`.
     */
    constructor(address admin) {
        if (admin == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MODERATOR_ROLE, admin);
    }

    /**
     * @inheritdoc IResilience
     */
    function onMemberActivated(
        address member,
        MemberType mType,
        address sponsor,
        GeoLocation calldata location
    ) external onlyRecorder {
        if (member == address(0)) {
            revert ZeroAddressNotAllowed();
        }

        (bytes32 geoKey, bytes32 regionKey, bytes32 countryKey) = _unpackGeo(location);

        MemberResilienceState storage st = _members[member];
        st.registered = true;
        st.active = true;
        st.counted = false;
        st.memberType = mType;
        st.registeredAt = uint64(block.timestamp);

        for (uint256 i = 0; i < 6; ++i) {
            st.ircPillars[i] = INITIAL_RESILIENCE_SCORE_BPS;
        }
        for (uint256 i = 0; i < 4; ++i) {
            st.icePillars[i] = INITIAL_RESILIENCE_SCORE_BPS;
        }

        _memberGeoKey[member] = geoKey;
        _memberRegionKey[member] = regionKey;
        _memberCountryKey[member] = countryKey;
        _memberSponsor[member] = sponsor;

        // Only registered stocks increment; counted stocks wait until first validated activity (anti-Sybil)
        _totalRegistered += 1;
        _geoRegistered[geoKey] += 1;
        if (regionKey != bytes32(0)) {
            _regionRegistered[regionKey] += 1;
        }
        _countryRegistered[countryKey] += 1;

        if (sponsor != address(0) && _members[sponsor].registered) {
            // Participation signal (ICE pillar 2) for sponsor
            _updateMemberPillar(sponsor, false, 2, 150, true);
            _updateMemberPillar(sponsor, false, 3, 50, true);
        }

        emit MemberActivatedInIndex(member, mType, sponsor, geoKey);
    }

    /**
     * @inheritdoc IResilience
     */
    function onMemberActiveStateChanged(address member, bool active) external onlyRecorder {
        if (_members[member].registered) {
            _members[member].active = active;
        }
    }

    /**
     * @inheritdoc IResilience
     */
    function onMemberLocationChanged(
        address member,
        GeoLocation calldata oldLocation,
        GeoLocation calldata newLocation
    ) external onlyRecorder {
        MemberResilienceState storage st = _members[member];
        if (!st.registered) {
            return;
        }

        (bytes32 oldGeoKey, bytes32 oldRegionKey, bytes32 oldCountryKey) = _unpackGeo(oldLocation);
        (bytes32 newGeoKey, bytes32 newRegionKey, bytes32 newCountryKey) = _unpackGeo(newLocation);

        _moveStock(_geoRegistered, oldGeoKey, newGeoKey, false);
        _moveStock(_regionRegistered, oldRegionKey, newRegionKey, true);
        _moveStock(_countryRegistered, oldCountryKey, newCountryKey, false);

        if (st.counted) {
            _moveStock(_geoCounted, oldGeoKey, newGeoKey, false);
            _moveStock(_regionCounted, oldRegionKey, newRegionKey, true);
            _moveStock(_countryCounted, oldCountryKey, newCountryKey, false);
        }

        _memberGeoKey[member] = newGeoKey;
        _memberRegionKey[member] = newRegionKey;
        _memberCountryKey[member] = newCountryKey;

        emit MemberLocationChangedInIndex(member, oldGeoKey, newGeoKey);
    }

    /**
     * @inheritdoc IResilience
     */
    function recordActivity(address member, uint256 serviceId, GeoLocation calldata location) external onlyRecorder {
        MemberResilienceState storage st = _members[member];
        bool firstActivity = false;

        if (st.registered && !st.counted) {
            st.counted = true;
            firstActivity = true;
            _totalCounted += 1;
            bytes32 memberGeo = _memberGeoKey[member];
            bytes32 memberRegion = _memberRegionKey[member];
            bytes32 memberCountry = _memberCountryKey[member];
            _geoCounted[memberGeo] += 1;
            if (memberRegion != bytes32(0)) {
                _regionCounted[memberRegion] += 1;
            }
            _countryCounted[memberCountry] += 1;
        }

        (bytes32 geoKey, bytes32 regionKey, bytes32 countryKey) = _unpackGeo(location);
        uint256 periodId = _currentPeriodId;

        if (st.registered) {
            _updateMemberPillar(member, true, 0, 250, true);
            _updateMemberPillar(member, true, 1, 100, true);
            _updateMemberPillar(member, true, 5, 50, true);
            _updateMemberPillar(member, false, 2, 100, true);
        }

        _updatePeriodSignal(periodId, true, true, geoKey, regionKey, countryKey, 0, 250);
        _updatePeriodSignal(periodId, true, true, geoKey, regionKey, countryKey, 1, 100);
        _updatePeriodSignal(periodId, true, true, geoKey, regionKey, countryKey, 5, 50);
        _updatePeriodSignal(periodId, false, true, geoKey, regionKey, countryKey, 2, 100);

        _periodActivities[periodId] += 1;

        if (address(campaignImpactModule) != address(0)) {
            campaignImpactModule.onActivityRecorded(member, serviceId, firstActivity, geoKey, regionKey, countryKey);
        }

        emit ActivityRecorded(member, serviceId, geoKey, firstActivity);
    }

    /**
     * @inheritdoc IResilience
     */
    function recordRealization(
        address member,
        bytes32 realizationId,
        GeoLocation calldata location
    ) external onlyRecorder {
        if (_recordedRealizations[realizationId]) {
            revert RealizationAlreadyRecorded(realizationId);
        }
        _recordedRealizations[realizationId] = true;

        (bytes32 geoKey, bytes32 regionKey, bytes32 countryKey) = _unpackGeo(location);
        uint256 periodId = _currentPeriodId;

        if (_members[member].registered) {
            _updateMemberPillar(member, true, 3, 400, true);
            _updateMemberPillar(member, true, 1, 100, true);
        }

        _updatePeriodSignal(periodId, true, true, geoKey, regionKey, countryKey, 3, 400);
        _updatePeriodSignal(periodId, true, true, geoKey, regionKey, countryKey, 1, 100);
        _periodRealizations[periodId] += 1;

        emit RealizationRecorded(member, realizationId, geoKey);
    }

    /**
     * @inheritdoc IResilience
     */
    function recordEditorialImpact(
        address structure,
        uint256 baseSignal,
        uint16 multiplierBps,
        GeoLocation calldata location
    ) external onlyRecorder {
        (uint256 weighted, bytes32 geoKey) = _recordDeferredImpact(
            keccak256("EDITORIAL"),
            structure,
            true,
            3,
            1,
            3_334,
            baseSignal,
            multiplierBps,
            location
        );
        if (weighted > 0) {
            emit EditorialImpactRecorded(structure, weighted, multiplierBps, geoKey);
        }
    }

    /**
     * @inheritdoc IResilience
     */
    function recordDeferredImpact(
        bytes32 domainId,
        address beneficiary,
        bool isIrc,
        uint8 primaryPillar,
        uint8 secondaryPillar,
        uint16 secondaryRatioBps,
        uint256 baseSignal,
        uint16 multiplierBps,
        GeoLocation calldata location
    ) external onlyRecorder {
        _recordDeferredImpact(
            domainId,
            beneficiary,
            isIrc,
            primaryPillar,
            secondaryPillar,
            secondaryRatioBps,
            baseSignal,
            multiplierBps,
            location
        );
    }

    function _recordDeferredImpact(
        bytes32 domainId,
        address beneficiary,
        bool isIrc,
        uint8 primaryPillar,
        uint8 secondaryPillar,
        uint16 secondaryRatioBps,
        uint256 baseSignal,
        uint16 multiplierBps,
        GeoLocation calldata location
    ) private returns (uint256 weighted, bytes32 geoKey) {
        if (beneficiary == address(0) || baseSignal == 0 || multiplierBps == 0) {
            return (0, bytes32(0));
        }
        {
            uint8 maxPillar = isIrc ? 5 : 3;
            if (primaryPillar > maxPillar || (secondaryRatioBps > 0 && secondaryPillar > maxPillar)) {
                return (0, bytes32(0));
            }
        }

        weighted = (baseSignal * uint256(multiplierBps)) / BPS_DENOMINATOR;
        (bytes32 g, bytes32 r, bytes32 c) = _unpackGeo(location);
        geoKey = g;
        _applySignal(beneficiary, isIrc, primaryPillar, weighted, g, r, c);
        if (secondaryRatioBps > 0) {
            _applySignal(beneficiary, isIrc, secondaryPillar, (weighted * uint256(secondaryRatioBps)) / BPS_DENOMINATOR, g, r, c);
        }

        emit DeferredImpactRecorded(domainId, beneficiary, isIrc, primaryPillar, weighted, multiplierBps, geoKey);
    }

    function _applySignal(
        address beneficiary,
        bool isIrc,
        uint8 pillar,
        uint256 delta,
        bytes32 geoKey,
        bytes32 regionKey,
        bytes32 countryKey
    ) private {
        if (delta == 0) return;
        if (_members[beneficiary].registered) {
            _updateMemberPillar(beneficiary, isIrc, pillar, delta, true);
        }
        _updatePeriodSignal(_currentPeriodId, isIrc, true, geoKey, regionKey, countryKey, pillar, delta);
    }

    /**
     * @inheritdoc IResilience
     */
    function recordEngagement(
        address member,
        uint256 amount,
        uint8 kind,
        GeoLocation calldata location
    ) external onlyRecorder {
        if (
            kind == ENGAGEMENT_STAKE ||
            kind == ENGAGEMENT_SOUTIEN ||
            kind == ENGAGEMENT_COLLECTIVELY_BOOST ||
            kind == ENGAGEMENT_COUPON_BOOST
        ) {
            if (address(generosityIndex) != address(0)) {
                generosityIndex.recordEngagedDelta(member, amount, true);
            }
            if (_members[member].registered && kind != ENGAGEMENT_COUPON_BOOST) {
                _updateMemberPillar(member, true, 1, 50, true);
                _updateMemberPillar(member, false, 2, 50, true);
            }
        } else if (kind == ENGAGEMENT_UNSTAKE || kind == ENGAGEMENT_RECLAIM_SOUTIEN) {
            if (address(generosityIndex) != address(0)) {
                generosityIndex.recordEngagedDelta(member, amount, false);
            }
        }

        bytes32 geoKey = _geoKey(location.countryCode, location.regionCode, location.subdivisionCode);
        emit EngagementRecorded(member, amount, kind, geoKey);
    }

    /**
     * @inheritdoc IResilience
     */
    function recordDonation(
        address patron,
        address beneficiary,
        uint256 donatedAmount,
        uint256 totalAmount,
        GeoLocation calldata patronLocation,
        GeoLocation calldata beneficiaryLocation
    ) external onlyRecorder {
        if (donatedAmount > 0 && address(generosityIndex) != address(0)) {
            generosityIndex.recordDonation(patron, beneficiary, donatedAmount);
        }

        // Beneficiary community support (IRC pillar 4) & network (IRC pillar 2)
        if (_members[beneficiary].registered && totalAmount > 0) {
            _updateMemberPillar(beneficiary, true, 4, 150, true);
            _updateMemberPillar(beneficiary, true, 2, 100, true);
        }

        bytes32 patronGeoKey = _geoKey(
            patronLocation.countryCode,
            patronLocation.regionCode,
            patronLocation.subdivisionCode
        );
        (bytes32 beneficiaryGeoKey, bytes32 benRegionKey, bytes32 benCountryKey) = _unpackGeo(beneficiaryLocation);

        if (totalAmount > 0) {
            uint256 periodId = _currentPeriodId;
            _updatePeriodSignal(periodId, true, true, beneficiaryGeoKey, benRegionKey, benCountryKey, 4, 150);
            _updatePeriodSignal(periodId, true, true, beneficiaryGeoKey, benRegionKey, benCountryKey, 2, 100);
            if (address(campaignImpactModule) != address(0)) {
                campaignImpactModule.onDonationRecorded(
                    patron,
                    beneficiary,
                    patronLocation,
                    beneficiaryGeoKey,
                    benRegionKey,
                    benCountryKey
                );
            }
        }

        emit DonationRecorded(patron, beneficiary, donatedAmount, totalAmount, patronGeoKey, beneficiaryGeoKey);
    }

    /**
     * @inheritdoc IResilience
     */
    function recordCouponSupport(
        address target,
        bytes32 couponId,
        uint256 amount,
        uint8 targetKind,
        GeoLocation calldata location
    ) external onlyRecorder {
        (bytes32 geoKey, bytes32 regionKey, bytes32 countryKey) = _unpackGeo(location);
        uint256 periodId = _currentPeriodId;

        // Capped non-linear delta: diversity over raw financial size
        uint256 supportDelta = _computeCappedDelta(amount, ircCouponSignalCap);
        uint256 secondaryDelta = targetKind == 1 ? 150 : 75;

        _couponIrcDeltas[couponId] = DeltaRecord({
            recorded: true,
            corrected: false,
            primaryDelta: supportDelta,
            secondaryDelta: secondaryDelta
        });

        _targetGeoSupportCount[target][geoKey] += 1;

        if (_members[target].registered) {
            _updateMemberPillar(target, true, 4, supportDelta, true);
            _updateMemberPillar(target, true, targetKind == 1 ? 3 : 2, secondaryDelta, true);
        }

        _updatePeriodSignal(periodId, true, true, geoKey, regionKey, countryKey, 4, supportDelta);
        _updatePeriodSignal(periodId, true, true, geoKey, regionKey, countryKey, targetKind == 1 ? 3 : 2, secondaryDelta);

        emit CouponSupportRecorded(target, couponId, amount, targetKind, geoKey);
    }

    /**
     * @inheritdoc IResilience
     */
    function recordContribution(
        address contributor,
        bytes32 contributionRef,
        uint256 amount,
        uint8 kind,
        GeoLocation calldata location
    ) external onlyRecorder {
        uint256 periodId = _currentPeriodId;
        // Financial ICE pillar is strictly capped per event and per period
        uint256 financialDelta = _accrueCappedIceFinancial(periodId, contributor, amount);
        uint256 reliabilityDelta = 75;

        _couponIceDeltas[contributionRef] = DeltaRecord({
            recorded: true,
            corrected: false,
            primaryDelta: financialDelta,
            secondaryDelta: reliabilityDelta
        });

        if (_members[contributor].registered) {
            _updateMemberPillar(contributor, false, 0, financialDelta, true);
            _updateMemberPillar(contributor, false, 3, reliabilityDelta, true);
        }

        (bytes32 geoKey, bytes32 regionKey, bytes32 countryKey) = _unpackGeo(location);
        _updatePeriodSignal(periodId, false, true, geoKey, regionKey, countryKey, 0, financialDelta);
        _updatePeriodSignal(periodId, false, true, geoKey, regionKey, countryKey, 3, reliabilityDelta);

        emit ContributionRecorded(contributor, contributionRef, amount, kind, geoKey);
    }

    /**
     * @inheritdoc IResilience
     */
    function correctCouponSupport(
        address target,
        bytes32 couponId,
        uint256 /* amount */,
        uint8 targetKind,
        GeoLocation calldata location
    ) external onlyRecorder {
        DeltaRecord storage rec = _couponIrcDeltas[couponId];
        if (!rec.recorded) {
            return;
        }
        if (rec.corrected) {
            revert CouponAlreadyCorrected(couponId);
        }
        rec.corrected = true;

        (bytes32 geoKey, bytes32 regionKey, bytes32 countryKey) = _unpackGeo(location);
        uint256 periodId = _currentPeriodId;

        if (_targetGeoSupportCount[target][geoKey] > 0) {
            _targetGeoSupportCount[target][geoKey] -= 1;
        }

        if (_members[target].registered) {
            _updateMemberPillar(target, true, 4, rec.primaryDelta, false);
            _updateMemberPillar(target, true, targetKind == 1 ? 3 : 2, rec.secondaryDelta, false);
        }

        // Reversal applies strictly to the current active period, leaving closed snapshots immutable
        _updatePeriodSignal(periodId, true, false, geoKey, regionKey, countryKey, 4, rec.primaryDelta);
        _updatePeriodSignal(periodId, true, false, geoKey, regionKey, countryKey, targetKind == 1 ? 3 : 2, rec.secondaryDelta);

        emit CouponImpactCorrected(target, couponId, true, geoKey);
    }

    /**
     * @inheritdoc IResilience
     */
    function correctContribution(
        address contributor,
        bytes32 contributionRef,
        uint256 /* amount */,
        uint8 /* kind */,
        GeoLocation calldata location
    ) external onlyRecorder {
        DeltaRecord storage rec = _couponIceDeltas[contributionRef];
        if (!rec.recorded) {
            return;
        }
        if (rec.corrected) {
            revert CouponAlreadyCorrected(contributionRef);
        }
        rec.corrected = true;

        (bytes32 geoKey, bytes32 regionKey, bytes32 countryKey) = _unpackGeo(location);
        uint256 periodId = _currentPeriodId;

        if (_members[contributor].registered) {
            _updateMemberPillar(contributor, false, 0, rec.primaryDelta, false);
            _updateMemberPillar(contributor, false, 3, rec.secondaryDelta, false);
        }

        _updatePeriodSignal(periodId, false, false, geoKey, regionKey, countryKey, 0, rec.primaryDelta);
        _updatePeriodSignal(periodId, false, false, geoKey, regionKey, countryKey, 3, rec.secondaryDelta);

        emit CouponImpactCorrected(contributor, contributionRef, false, geoKey);
    }

    /**
     * @inheritdoc IResilience
     */
    function snapshot() external returns (uint256 snapshotId) {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender) && !hasRole(MODERATOR_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        return _createSnapshot();
    }

    /**
     * @notice Configures the CampaignManager contract coordinating active campaigns.
     * @param campaignManager_ CampaignManager contract address.
     */
    function setCampaignManager(address campaignManager_) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender) && !hasRole(DAO_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (campaignManager_ == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        campaignManager = ICampaign(campaignManager_);
        formulaVersion += 1;
    }

    /**
     * @notice Wires the isolated GenerosityIndex module (DAO or admin).
     */
    function setGenerosityIndex(address generosityIndex_) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender) && !hasRole(DAO_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (generosityIndex_ == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        generosityIndex = IGenerosityIndex(generosityIndex_);
    }

    /**
     * @notice Wires the isolated CampaignImpactModule adapter (DAO or admin).
     */
    function setCampaignImpactModule(address campaignImpactModule_) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender) && !hasRole(DAO_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (campaignImpactModule_ == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        campaignImpactModule = ICampaignImpactModule(campaignImpactModule_);
    }

    /**
     * @notice Generic pillar signal primitive invoked by modular extensions (e.g. CampaignImpactModule).
     */
    function applyPillarSignal(
        address member,
        bool isIrc,
        bool isAdd,
        uint256 pillar,
        uint256 delta,
        bytes32 geoKey,
        bytes32 regionKey,
        bytes32 countryKey
    ) external onlyRecorder {
        if (member != address(0) && _members[member].registered) {
            _updateMemberPillar(member, isIrc, pillar, delta, isAdd);
        }
        _updatePeriodSignal(_currentPeriodId, isIrc, isAdd, geoKey, regionKey, countryKey, pillar, delta);
    }

    /**
     * @notice Accrues capped period ICE financial delta for modular extensions.
     */
    function accrueCappedIceFinancial(address account, uint256 amount) external onlyRecorder returns (uint256) {
        return _accrueCappedIceFinancial(_currentPeriodId, account, amount);
    }

    /**
     * @notice Returns core member metadata for modular extensions.
     */
    function getMemberMeta(
        address member
    )
        external
        view
        returns (
            bool registered,
            MemberType memberType,
            address sponsor,
            bytes32 geoKey,
            bytes32 regionKey,
            bytes32 countryKey
        )
    {
        MemberResilienceState storage st = _members[member];
        return (
            st.registered,
            st.memberType,
            _memberSponsor[member],
            _memberGeoKey[member],
            _memberRegionKey[member],
            _memberCountryKey[member]
        );
    }

    /**
     * @notice Returns member registration timestamp, IRC pillars, and territorial density stocks
     *         in a single read for isolated lifecycle & tier modules (e.g. ResilienceLifecycleModule).
     */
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
        )
    {
        MemberResilienceState storage st = _members[member];
        geoKey = _memberGeoKey[member];
        regionKey = _memberRegionKey[member];
        countryKey = _memberCountryKey[member];
        return (
            st.registered,
            st.registeredAt,
            geoKey,
            regionKey,
            countryKey,
            st.ircPillars,
            _geoCounted[geoKey],
            regionKey != bytes32(0) ? _regionCounted[regionKey] : 0
        );
    }

    /**
     * @inheritdoc IResilience
     */
    function recordCampaignHosting(
        address host,
        uint256 campaignId,
        bytes32 actionId,
        GeoLocation calldata location
    ) external onlyRecorder {
        if (address(campaignImpactModule) == address(0)) {
            return;
        }
        bytes32 geoKey = campaignImpactModule.recordCampaignHosting(host, campaignId, actionId, location);
        emit CampaignHostingRecorded(host, campaignId, actionId, geoKey);
    }

    /**
     * @inheritdoc IResilience
     */
    function recordDaoThresholdReached(address structure, GeoLocation calldata location) external onlyRecorder {
        if (address(campaignImpactModule) == address(0)) {
            return;
        }
        (bool recorded, uint256 cId, bytes32 geoKey) = campaignImpactModule.recordDaoThresholdReached(
            structure,
            location
        );
        if (recorded) {
            emit CampaignDaoThresholdRecorded(structure, cId, geoKey);
        }
    }

    /**
     * @inheritdoc IResilience
     */
    function recordCampaignCoupon(
        uint256 campaignId,
        address buyer,
        address boostTarget,
        bytes32 couponId,
        uint256 fiatAmountEur,
        GeoLocation calldata buyerLoc,
        GeoLocation calldata targetLoc
    ) external onlyRecorder {
        if (address(campaignImpactModule) == address(0)) {
            return;
        }
        (bytes32 ircGeoKey, bytes32 iceGeoKey) = campaignImpactModule.recordCampaignCoupon(
            campaignId,
            buyer,
            boostTarget,
            couponId,
            fiatAmountEur,
            buyerLoc,
            targetLoc
        );
        emit CampaignCouponRecorded(campaignId, buyer, boostTarget, couponId, ircGeoKey, iceGeoKey);
    }

    /**
     * @inheritdoc IResilience
     */
    function correctCampaignCoupon(
        uint256 campaignId,
        address buyer,
        address boostTarget,
        bytes32 couponId,
        GeoLocation calldata buyerLoc,
        GeoLocation calldata targetLoc
    ) external onlyRecorder {
        if (address(campaignImpactModule) == address(0)) {
            return;
        }
        if (campaignImpactModule.correctCampaignCoupon(campaignId, buyer, boostTarget, couponId, buyerLoc, targetLoc)) {
            emit CampaignCouponCorrected(campaignId, buyer, boostTarget, couponId);
        }
    }

    /**
     * @inheritdoc IResilience
     */
    function snapshotForCampaign() external onlyRole(CAMPAIGN_ROLE) returns (uint256 endSnapshotId) {
        return _createSnapshot();
    }

    /**
     * @inheritdoc IResilience
     */
    function getFormulaConfig()
        external
        view
        returns (uint32 formulaVersion_, uint16[6] memory ircWeights_, uint16[4] memory iceWeights_)
    {
        return (formulaVersion, _ircWeights, _iceWeights);
    }

    /**
     * @dev Internal O(1) snapshot creation shared between `snapshot()` and `sealCampaignReport()`.
     */
    function _createSnapshot() private returns (uint256 snapshotId) {
        snapshotId = _currentPeriodId;
        _currentPeriodId = snapshotId + 1;

        _snapshots[snapshotId] = SnapshotData({
            exists: true,
            timestamp: uint64(block.timestamp),
            formulaVersion: formulaVersion,
            totalRegistered: _totalRegistered,
            totalCounted: _totalCounted,
            totalActivities: _periodActivities[snapshotId],
            totalRealizations: _periodRealizations[snapshotId],
            ircWeights: _ircWeights,
            iceWeights: _iceWeights,
            globalIrcPillars: _globalIrcPillars,
            globalIcePillars: _globalIcePillars
        });

        emit SnapshotCreated(snapshotId, uint64(block.timestamp), formulaVersion);
    }

    /**
     * @notice Updates IRC 6-pillar weights (sum must equal 10,000 BPS) and bumps formulaVersion.
     * @param weights New 6-pillar weights in BPS.
     */
    function setIrcPillarWeights(uint16[6] calldata weights) external onlyRole(DEFAULT_ADMIN_ROLE) {
        uint256 sum = 0;
        for (uint256 i = 0; i < 6; ++i) {
            sum += weights[i];
        }
        if (sum != BPS_DENOMINATOR) {
            revert InvalidPillarWeights();
        }
        _ircWeights = weights;
        formulaVersion += 1;
        emit IrcWeightsUpdated(weights);
    }

    /**
     * @notice Updates ICE 4-pillar weights (sum must equal 10,000 BPS) and bumps formulaVersion.
     * @param weights New 4-pillar weights in BPS.
     */
    function setIcePillarWeights(uint16[4] calldata weights) external onlyRole(DEFAULT_ADMIN_ROLE) {
        uint256 sum = 0;
        for (uint256 i = 0; i < 4; ++i) {
            sum += weights[i];
        }
        if (sum != BPS_DENOMINATOR) {
            revert InvalidPillarWeights();
        }
        _iceWeights = weights;
        formulaVersion += 1;
        emit IceWeightsUpdated(weights);
    }

    /**
     * @notice Configures convex generosity bonus parameters.
     * @param factorK Scaling factor K in BPS.
     * @param bonusCapBps Maximum generosity bonus cap in BPS.
     * @param maxBeneficiaryShareBps_ Maximum single-beneficiary share of engaged capital in BPS.
     */
    function setGenerosityParams(
        uint256 factorK,
        uint16 bonusCapBps,
        uint16 maxBeneficiaryShareBps_
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (address(generosityIndex) != address(0)) {
            generosityIndex.setGenerosityParams(factorK, bonusCapBps, maxBeneficiaryShareBps_);
        }
        formulaVersion += 1;
        emit GenerosityParamsUpdated(factorK, bonusCapBps, maxBeneficiaryShareBps_);
    }

    /**
     * @notice Configures financial contribution caps for ICE and IRC coupon signal calculation.
     * @param iceEventCap Maximum ICE financial delta per contribution event.
     * @param icePeriodCap Maximum cumulative ICE financial delta per period.
     * @param ircCouponCap Maximum IRC support delta per coupon event.
     */
    function setFinancialCaps(
        uint256 iceEventCap,
        uint256 icePeriodCap,
        uint256 ircCouponCap
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        iceFinancialCapPerContribution = iceEventCap;
        iceFinancialCapPerPeriod = icePeriodCap;
        ircCouponSignalCap = ircCouponCap;
        formulaVersion += 1;
    }

    /**
     * @inheritdoc IResilience
     */
    function getIrcScore(address account) public view returns (uint256) {
        MemberResilienceState storage st = _members[account];
        if (!st.registered) {
            return INITIAL_RESILIENCE_SCORE_BPS;
        }
        return _computeWeightedIrcScore(st.ircPillars, _ircWeights);
    }

    /**
     * @inheritdoc IResilience
     */
    function getIceScore(address account) public view returns (uint256) {
        MemberResilienceState storage st = _members[account];
        if (!st.registered) {
            return INITIAL_RESILIENCE_SCORE_BPS;
        }
        return _computeWeightedIceScore(st.icePillars, _iceWeights);
    }

    /**
     * @inheritdoc IResilience
     */
    function getScore(address account) external view returns (uint256) {
        return getIrcScore(account);
    }

    /**
     * @inheritdoc IResilience
     */
    function getMultiplier(address account) external view returns (uint256) {
        uint256 irc = getIrcScore(account);
        // At baseline 5,000 BPS -> 8,000 + 2,000 = 10,000 BPS (1.0x), up to 12,000 BPS + generosity bonus
        uint256 base = 8_000 + (irc * 4_000) / BPS_DENOMINATOR;
        return base + getGenerosityBonusBps(account);
    }

    /**
     * @inheritdoc IResilience
     */
    function getGenerosityBonusBps(address patron) public view returns (uint256) {
        return address(generosityIndex) == address(0) ? 0 : generosityIndex.getGenerosityBonusBps(patron);
    }

    /**
     * @inheritdoc IResilience
     */
    function getGlobalIrcPillars() external view returns (uint256[6] memory) {
        return _globalIrcPillars;
    }

    /**
     * @inheritdoc IResilience
     */
    function getGlobalIcePillars() external view returns (uint256[4] memory) {
        return _globalIcePillars;
    }

    /**
     * @inheritdoc IResilience
     */
    function getIrcGeoPillars(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256[6] memory) {
        _requireSnapshot(snapshotId);
        return _ircGeoPillars[snapshotId][_geoKey(countryCode, regionCode, subdivisionCode)];
    }

    /**
     * @inheritdoc IResilience
     */
    function getIceGeoPillars(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256[4] memory) {
        _requireSnapshot(snapshotId);
        return _iceGeoPillars[snapshotId][_geoKey(countryCode, regionCode, subdivisionCode)];
    }

    /**
     * @inheritdoc IResilience
     */
    function getIrcGeoScore(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256) {
        SnapshotData storage snap = _requireSnapshot(snapshotId);
        return
            _computeWeightedIrcScore(
                _ircGeoPillars[snapshotId][_geoKey(countryCode, regionCode, subdivisionCode)],
                snap.ircWeights
            );
    }

    /**
     * @inheritdoc IResilience
     */
    function getIceGeoScore(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256) {
        SnapshotData storage snap = _requireSnapshot(snapshotId);
        return
            _computeWeightedIceScore(
                _iceGeoPillars[snapshotId][_geoKey(countryCode, regionCode, subdivisionCode)],
                snap.iceWeights
            );
    }

    /**
     * @inheritdoc IResilience
     */
    function getIrcRegionPillars(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256[6] memory) {
        _requireSnapshot(snapshotId);
        return _ircRegionPillars[snapshotId][_regionKey(countryCode, regionCode)];
    }

    /**
     * @inheritdoc IResilience
     */
    function getIceRegionPillars(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256[4] memory) {
        _requireSnapshot(snapshotId);
        return _iceRegionPillars[snapshotId][_regionKey(countryCode, regionCode)];
    }

    /**
     * @inheritdoc IResilience
     */
    function getIrcRegionScore(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256) {
        SnapshotData storage snap = _requireSnapshot(snapshotId);
        return _computeWeightedIrcScore(_ircRegionPillars[snapshotId][_regionKey(countryCode, regionCode)], snap.ircWeights);
    }

    /**
     * @inheritdoc IResilience
     */
    function getIceRegionScore(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256) {
        SnapshotData storage snap = _requireSnapshot(snapshotId);
        return _computeWeightedIceScore(_iceRegionPillars[snapshotId][_regionKey(countryCode, regionCode)], snap.iceWeights);
    }

    /**
     * @inheritdoc IResilience
     */
    function getIrcCountryScore(uint256 snapshotId, bytes2 countryCode) external view returns (uint256) {
        SnapshotData storage snap = _requireSnapshot(snapshotId);
        return _computeWeightedIrcScore(_ircCountryPillars[snapshotId][_countryKey(countryCode)], snap.ircWeights);
    }

    /**
     * @inheritdoc IResilience
     */
    function getIceCountryScore(uint256 snapshotId, bytes2 countryCode) external view returns (uint256) {
        SnapshotData storage snap = _requireSnapshot(snapshotId);
        return _computeWeightedIceScore(_iceCountryPillars[snapshotId][_countryKey(countryCode)], snap.iceWeights);
    }

    /**
     * @inheritdoc IResilience
     */
    function getCurrentPeriodId() external view returns (uint256) {
        return _currentPeriodId;
    }

    /**
     * @inheritdoc IResilience
     */
    function getSnapshotMeta(
        uint256 snapshotId
    )
        external
        view
        returns (
            uint64 timestamp,
            uint32 formulaVersion_,
            uint256 totalRegistered,
            uint256 totalCounted,
            uint256 totalActivities,
            uint256 totalRealizations
        )
    {
        SnapshotData storage snap = _requireSnapshot(snapshotId);
        return (
            snap.timestamp,
            snap.formulaVersion,
            snap.totalRegistered,
            snap.totalCounted,
            snap.totalActivities,
            snap.totalRealizations
        );
    }

    /**
     * @inheritdoc IResilience
     */
    function getGeoStocks(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256 registered, uint256 counted) {
        bytes32 key = _geoKey(countryCode, regionCode, subdivisionCode);
        return (_geoRegistered[key], _geoCounted[key]);
    }

    /**
     * @inheritdoc IResilience
     */
    function getRegionStocks(
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256 registered, uint256 counted) {
        bytes32 key = _regionKey(countryCode, regionCode);
        return (_regionRegistered[key], _regionCounted[key]);
    }

    /**
     * @inheritdoc IResilience
     */
    function getCountryStocks(bytes2 countryCode) external view returns (uint256 registered, uint256 counted) {
        bytes32 key = _countryKey(countryCode);
        return (_countryRegistered[key], _countryCounted[key]);
    }

    /**
     * @inheritdoc IResilience
     */
    function isCountedMember(address member) external view returns (bool) {
        return _members[member].counted;
    }

    /**
     * @inheritdoc IResilience
     */
    function getNetDonationsOf(address patron) external view returns (uint256) {
        return address(generosityIndex) == address(0) ? 0 : generosityIndex.getNetDonationsOf(patron);
    }

    /**
     * @notice Computes canonical subdivision key including region code.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code (e.g. 2-digit INSEE code for FR).
     * @param subdivisionCode ISO 3166-2 local subdivision code.
     * @return Canonical bytes32 key.
     */
    function _geoKey(bytes2 countryCode, bytes3 regionCode, bytes3 subdivisionCode) private pure returns (bytes32) {
        return keccak256(abi.encode(countryCode, regionCode, subdivisionCode));
    }

    /**
     * @notice Computes canonical region key.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code.
     * @return Canonical bytes32 key.
     */
    function _regionKey(bytes2 countryCode, bytes3 regionCode) private pure returns (bytes32) {
        return keccak256(abi.encode(countryCode, regionCode));
    }

    /**
     * @notice Computes canonical country key.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @return Canonical bytes32 key.
     */
    function _countryKey(bytes2 countryCode) private pure returns (bytes32) {
        return keccak256(abi.encode(countryCode));
    }

    function _requireSnapshot(uint256 snapshotId) private view returns (SnapshotData storage snap) {
        snap = _snapshots[snapshotId];
        if (!snap.exists) {
            revert InvalidSnapshotId(snapshotId);
        }
    }

    function _moveStock(
        mapping(bytes32 => uint256) storage stock,
        bytes32 oldKey,
        bytes32 newKey,
        bool checkZero
    ) private {
        if ((!checkZero || oldKey != bytes32(0)) && stock[oldKey] > 0) {
            stock[oldKey] -= 1;
        }
        if (!checkZero || newKey != bytes32(0)) {
            stock[newKey] += 1;
        }
    }

    function _accrueCappedIceFinancial(
        uint256 periodId,
        address account,
        uint256 amount
    ) private returns (uint256 financialDelta) {
        uint256 rawDelta = _computeCappedDelta(amount, iceFinancialCapPerContribution);
        uint256 accrued = _periodIceFinancialAccrued[periodId][account];
        uint256 remainingCap = accrued >= iceFinancialCapPerPeriod ? 0 : iceFinancialCapPerPeriod - accrued;
        financialDelta = rawDelta > remainingCap ? remainingCap : rawDelta;
        _periodIceFinancialAccrued[periodId][account] = accrued + financialDelta;
    }

    function _applySaturatedDelta(uint256 current, uint256 delta, bool isAdd, bool capBps) private pure returns (uint256) {
        if (isAdd) {
            uint256 updated = current + delta;
            return (capBps && updated > BPS_DENOMINATOR) ? BPS_DENOMINATOR : updated;
        }
        return current > delta ? current - delta : 0;
    }

    /**
     * @notice Updates a member's IRC or ICE pillar (capped at 10,000 on add, zero-saturated on sub) and global accumulator.
     */
    function _updateMemberPillar(address member, bool isIrc, uint256 pillar, uint256 delta, bool isAdd) private {
        if (isIrc) {
            _members[member].ircPillars[pillar] = _applySaturatedDelta(_members[member].ircPillars[pillar], delta, isAdd, true);
            _globalIrcPillars[pillar] = _applySaturatedDelta(_globalIrcPillars[pillar], delta, isAdd, false);
        } else {
            _members[member].icePillars[pillar] = _applySaturatedDelta(_members[member].icePillars[pillar], delta, isAdd, true);
            _globalIcePillars[pillar] = _applySaturatedDelta(_globalIcePillars[pillar], delta, isAdd, false);
        }
    }

    /**
     * @notice Adds or subtracts an IRC/ICE signal across period territorial, regional, and national accumulators in O(1).
     */
    function _updatePeriodSignal(
        uint256 periodId,
        bool isIrc,
        bool isAdd,
        bytes32 geoKey,
        bytes32 regionKey,
        bytes32 countryKey,
        uint256 pillar,
        uint256 delta
    ) private {
        if (isIrc) {
            _ircGeoPillars[periodId][geoKey][pillar] = _applySaturatedDelta(_ircGeoPillars[periodId][geoKey][pillar], delta, isAdd, false);
            if (regionKey != bytes32(0)) {
                _ircRegionPillars[periodId][regionKey][pillar] = _applySaturatedDelta(_ircRegionPillars[periodId][regionKey][pillar], delta, isAdd, false);
            }
            _ircCountryPillars[periodId][countryKey][pillar] = _applySaturatedDelta(_ircCountryPillars[periodId][countryKey][pillar], delta, isAdd, false);
        } else {
            _iceGeoPillars[periodId][geoKey][pillar] = _applySaturatedDelta(_iceGeoPillars[periodId][geoKey][pillar], delta, isAdd, false);
            if (regionKey != bytes32(0)) {
                _iceRegionPillars[periodId][regionKey][pillar] = _applySaturatedDelta(_iceRegionPillars[periodId][regionKey][pillar], delta, isAdd, false);
            }
            _iceCountryPillars[periodId][countryKey][pillar] = _applySaturatedDelta(_iceCountryPillars[periodId][countryKey][pillar], delta, isAdd, false);
        }
    }

    /**
     * @notice Computes a non-linear capped signal delta from an ALZE token amount.
     * @dev Uses diminishing concave scaling: base 50 + linear up to `cap` at 100 ALZE, strictly bounded by `cap`.
     * @param amount ALZE amount in wei.
     * @param cap Maximum allowed delta.
     * @return Bounded signal delta.
     */
    function _computeCappedDelta(uint256 amount, uint256 cap) private pure returns (uint256) {
        if (amount == 0 || cap == 0) {
            return 0;
        }
        uint256 scaled = 50 + (amount / 1 ether) * 5;
        return scaled > cap ? cap : scaled;
    }

    /**
     * @notice Computes weighted IRC score from 6 storage pillars and weights in BPS.
     */
    function _computeWeightedIrcScore(
        uint256[6] storage pillars,
        uint16[6] storage weights
    ) private view returns (uint256) {
        uint256 weightedSum = 0;
        for (uint256 i = 0; i < 6; ++i) {
            uint256 p = pillars[i];
            if (p > BPS_DENOMINATOR) p = BPS_DENOMINATOR;
            weightedSum += p * weights[i];
        }
        return weightedSum / BPS_DENOMINATOR;
    }

    /**
     * @notice Computes weighted ICE score from 4 storage pillars and weights in BPS.
     */
    function _computeWeightedIceScore(
        uint256[4] storage pillars,
        uint16[4] storage weights
    ) private view returns (uint256) {
        uint256 weightedSum = 0;
        for (uint256 i = 0; i < 4; ++i) {
            uint256 p = pillars[i];
            if (p > BPS_DENOMINATOR) p = BPS_DENOMINATOR;
            weightedSum += p * weights[i];
        }
        return weightedSum / BPS_DENOMINATOR;
    }

    function _unpackGeo(GeoLocation calldata loc) private pure returns (bytes32 g, bytes32 r, bytes32 c) {
        g = _geoKey(loc.countryCode, loc.regionCode, loc.subdivisionCode);
        r = loc.regionCode != bytes3(0) ? _regionKey(loc.countryCode, loc.regionCode) : bytes32(0);
        c = _countryKey(loc.countryCode);
    }
}
