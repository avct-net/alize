// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IResilience} from "../interfaces/IResilience.sol";
import {ICampaign} from "../interfaces/ICampaign.sol";
import {
    MemberType,
    GeoLocation,
    Campaign,
    BPS_DENOMINATOR,
    INITIAL_RESILIENCE_SCORE_BPS,
    BASE_MULTIPLIER_BPS,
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
    CouponAlreadyCorrected,
    CampaignActionAlreadyRecorded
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

    /// @dev Stored delta for a campaign coupon purchase enabling exact IRC/ICE reversal.
    struct CampaignCouponDeltaRecord {
        bool recorded;
        bool corrected;
        uint256 buyerFinancialDelta;
        uint256 buyerReliabilityDelta;
        uint256 buyerOrientationDelta;
        uint256 ircSupportDelta;
        uint256 targetOrientationDelta;
    }

    /// @notice Optional CampaignManager contract coordinating annual/semi-annual campaigns.
    ICampaign public campaignManager;

    /// @notice Active scoring formula version incremented on parameter changes.
    uint32 public formulaVersion = 1;

    /// @notice Convex generosity bonus factor K in BPS (default 5,000 = +50% max before cap).
    uint256 public generosityFactorK = 5_000;

    /// @notice Maximum generosity bonus cap in BPS (default 5,000 = +50%).
    uint16 public generosityBonusCapBps = 5_000;

    /// @notice Maximum single-beneficiary share of engaged capital counted toward generosity bonus (default 5,000 = 50%).
    uint16 public maxBeneficiaryShareBps = 5_000;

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

    /// @dev Generosity accounting (O(1) with reciprocal neutralization and top-beneficiary diversity tracking).
    mapping(address patron => uint256) private _patronEngaged;
    mapping(address patron => uint256) private _totalDonatedGiven;
    mapping(address beneficiary => uint256) private _totalDonatedReceived;
    mapping(address patron => uint256) private _mutualNeutralized;
    mapping(address patron => mapping(address beneficiary => uint256)) private _donatedPair;
    mapping(address patron => address) private _topBeneficiary;

    /// @dev Recorded sponsor per member for Objective 2.1 converted-referral credit upon first validated activity.
    mapping(address member => address sponsor) private _memberSponsor;

    /// @dev Unique campaign hosting action registry preventing replay.
    mapping(bytes32 actionId => bool) private _recordedHostingActions;

    /// @dev Recorded campaign coupon deltas for exact reversal.
    mapping(bytes32 couponId => CampaignCouponDeltaRecord) private _campaignCouponDeltas;

    /**
     * @notice Restricts caller to authorized `RECORDER_ROLE` contracts, reverting with `UnauthorizedCaller`.
     */
    modifier onlyRecorder() {
        if (!hasRole(RECORDER_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        _;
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
            _incrementMemberIcePillar(sponsor, 2, 150);
            _incrementMemberIcePillar(sponsor, 3, 50);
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

        bytes32 oldGeoKey = _geoKey(oldLocation.countryCode, oldLocation.regionCode, oldLocation.subdivisionCode);
        bytes32 oldRegionKey = oldLocation.regionCode != bytes3(0)
            ? _regionKey(oldLocation.countryCode, oldLocation.regionCode)
            : bytes32(0);
        bytes32 oldCountryKey = _countryKey(oldLocation.countryCode);
        bytes32 newGeoKey = _geoKey(newLocation.countryCode, newLocation.regionCode, newLocation.subdivisionCode);
        bytes32 newRegionKey = newLocation.regionCode != bytes3(0)
            ? _regionKey(newLocation.countryCode, newLocation.regionCode)
            : bytes32(0);
        bytes32 newCountryKey = _countryKey(newLocation.countryCode);

        if (_geoRegistered[oldGeoKey] > 0) _geoRegistered[oldGeoKey] -= 1;
        _geoRegistered[newGeoKey] += 1;

        if (oldRegionKey != bytes32(0) && _regionRegistered[oldRegionKey] > 0) {
            _regionRegistered[oldRegionKey] -= 1;
        }
        if (newRegionKey != bytes32(0)) {
            _regionRegistered[newRegionKey] += 1;
        }

        if (_countryRegistered[oldCountryKey] > 0) _countryRegistered[oldCountryKey] -= 1;
        _countryRegistered[newCountryKey] += 1;

        if (st.counted) {
            if (_geoCounted[oldGeoKey] > 0) _geoCounted[oldGeoKey] -= 1;
            _geoCounted[newGeoKey] += 1;

            if (oldRegionKey != bytes32(0) && _regionCounted[oldRegionKey] > 0) {
                _regionCounted[oldRegionKey] -= 1;
            }
            if (newRegionKey != bytes32(0)) {
                _regionCounted[newRegionKey] += 1;
            }

            if (_countryCounted[oldCountryKey] > 0) _countryCounted[oldCountryKey] -= 1;
            _countryCounted[newCountryKey] += 1;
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
            _incrementMemberIrcPillar(member, 0, 250);
            _incrementMemberIrcPillar(member, 1, 100);
            _incrementMemberIrcPillar(member, 5, 50);
            _incrementMemberIcePillar(member, 2, 100);
        }

        _addIrcPeriodSignal(periodId, geoKey, regionKey, countryKey, 0, 250);
        _addIrcPeriodSignal(periodId, geoKey, regionKey, countryKey, 1, 100);
        _addIrcPeriodSignal(periodId, geoKey, regionKey, countryKey, 5, 50);
        _addIcePeriodSignal(periodId, geoKey, regionKey, countryKey, 2, 100);

        _periodActivities[periodId] += 1;

        _applyCampaignActivitySignals(member, serviceId, firstActivity, periodId, geoKey, regionKey, countryKey);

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
            _incrementMemberIrcPillar(member, 3, 400);
            _incrementMemberIrcPillar(member, 1, 100);
        }

        _addIrcPeriodSignal(periodId, geoKey, regionKey, countryKey, 3, 400);
        _addIrcPeriodSignal(periodId, geoKey, regionKey, countryKey, 1, 100);
        _periodRealizations[periodId] += 1;

        emit RealizationRecorded(member, realizationId, geoKey);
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
            _patronEngaged[member] += amount;
            if (_members[member].registered && kind != ENGAGEMENT_COUPON_BOOST) {
                _incrementMemberIrcPillar(member, 1, 50);
                _incrementMemberIcePillar(member, 2, 50);
            }
        } else if (kind == ENGAGEMENT_UNSTAKE || kind == ENGAGEMENT_RECLAIM_SOUTIEN) {
            _patronEngaged[member] = _patronEngaged[member] > amount ? _patronEngaged[member] - amount : 0;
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
        if (donatedAmount > 0) {
            _recordGenerosityDonation(patron, beneficiary, donatedAmount);
        }

        // Beneficiary community support (IRC pillar 4) & network (IRC pillar 2)
        if (_members[beneficiary].registered && totalAmount > 0) {
            _incrementMemberIrcPillar(beneficiary, 4, 150);
            _incrementMemberIrcPillar(beneficiary, 2, 100);
        }

        bytes32 patronGeoKey = _geoKey(
            patronLocation.countryCode,
            patronLocation.regionCode,
            patronLocation.subdivisionCode
        );
        bytes32 beneficiaryGeoKey = _geoKey(
            beneficiaryLocation.countryCode,
            beneficiaryLocation.regionCode,
            beneficiaryLocation.subdivisionCode
        );

        if (totalAmount > 0) {
            uint256 periodId = _currentPeriodId;
            bytes32 benRegionKey = beneficiaryLocation.regionCode != bytes3(0)
                ? _regionKey(beneficiaryLocation.countryCode, beneficiaryLocation.regionCode)
                : bytes32(0);
            bytes32 benCountryKey = _countryKey(beneficiaryLocation.countryCode);
            _addIrcPeriodSignal(periodId, beneficiaryGeoKey, benRegionKey, benCountryKey, 4, 150);
            _addIrcPeriodSignal(periodId, beneficiaryGeoKey, benRegionKey, benCountryKey, 2, 100);
            _applyCampaignDonationOrientation(
                patron,
                beneficiary,
                periodId,
                patronLocation,
                beneficiaryGeoKey,
                benRegionKey,
                benCountryKey
            );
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
            _incrementMemberIrcPillar(target, 4, supportDelta);
            _incrementMemberIrcPillar(target, targetKind == 1 ? 3 : 2, secondaryDelta);
        }

        _addIrcPeriodSignal(periodId, geoKey, regionKey, countryKey, 4, supportDelta);
        _addIrcPeriodSignal(periodId, geoKey, regionKey, countryKey, targetKind == 1 ? 3 : 2, secondaryDelta);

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
        uint256 financialDelta;
        uint256 reliabilityDelta = 75;

        // Financial ICE pillar is strictly capped per event and per period
        {
            uint256 rawDelta = _computeCappedDelta(amount, iceFinancialCapPerContribution);
            uint256 accrued = _periodIceFinancialAccrued[periodId][contributor];
            uint256 remainingPeriodCap = accrued >= iceFinancialCapPerPeriod ? 0 : iceFinancialCapPerPeriod - accrued;
            financialDelta = rawDelta > remainingPeriodCap ? remainingPeriodCap : rawDelta;
            _periodIceFinancialAccrued[periodId][contributor] = accrued + financialDelta;
        }

        _couponIceDeltas[contributionRef] = DeltaRecord({
            recorded: true,
            corrected: false,
            primaryDelta: financialDelta,
            secondaryDelta: reliabilityDelta
        });

        if (_members[contributor].registered) {
            _incrementMemberIcePillar(contributor, 0, financialDelta);
            _incrementMemberIcePillar(contributor, 3, reliabilityDelta);
        }

        bytes32 geoKey = _geoKey(location.countryCode, location.regionCode, location.subdivisionCode);
        {
            bytes32 regionKey = location.regionCode != bytes3(0)
                ? _regionKey(location.countryCode, location.regionCode)
                : bytes32(0);
            bytes32 countryKey = _countryKey(location.countryCode);
            _addIcePeriodSignal(periodId, geoKey, regionKey, countryKey, 0, financialDelta);
            _addIcePeriodSignal(periodId, geoKey, regionKey, countryKey, 3, reliabilityDelta);
        }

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
            _decrementMemberIrcPillar(target, 4, rec.primaryDelta);
            _decrementMemberIrcPillar(target, targetKind == 1 ? 3 : 2, rec.secondaryDelta);
        }

        // Reversal applies strictly to the current active period, leaving closed snapshots immutable
        _subIrcPeriodSignal(periodId, geoKey, regionKey, countryKey, 4, rec.primaryDelta);
        _subIrcPeriodSignal(periodId, geoKey, regionKey, countryKey, targetKind == 1 ? 3 : 2, rec.secondaryDelta);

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
            _decrementMemberIcePillar(contributor, 0, rec.primaryDelta);
            _decrementMemberIcePillar(contributor, 3, rec.secondaryDelta);
        }

        _subIcePeriodSignal(periodId, geoKey, regionKey, countryKey, 0, rec.primaryDelta);
        _subIcePeriodSignal(periodId, geoKey, regionKey, countryKey, 3, rec.secondaryDelta);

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
     * @inheritdoc IResilience
     */
    function recordCampaignHosting(
        address host,
        uint256 campaignId,
        bytes32 actionId,
        GeoLocation calldata location
    ) external onlyRecorder {
        if (host == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (_recordedHostingActions[actionId]) {
            revert CampaignActionAlreadyRecorded(actionId);
        }
        _recordedHostingActions[actionId] = true;

        (bytes32 geoKey, bytes32 regionKey, bytes32 countryKey) = _unpackGeo(location);
        uint256 periodId = _currentPeriodId;

        if (_members[host].registered) {
            // Activates ICE pillar 1 (Non-financial contribution: training, workshops, conferences, Web3 game)
            _incrementMemberIcePillar(host, 1, 250);
            _incrementMemberIcePillar(host, 3, 75);
            _incrementMemberIrcPillar(host, 2, 150);
            _incrementMemberIrcPillar(host, 3, 250);
        }

        _addIcePeriodAndCampaign(periodId, campaignId, geoKey, regionKey, countryKey, 1, 250);
        _addIcePeriodAndCampaign(periodId, campaignId, geoKey, regionKey, countryKey, 3, 75);
        _addIrcPeriodAndCampaign(periodId, campaignId, geoKey, regionKey, countryKey, 2, 150);
        _addIrcPeriodAndCampaign(periodId, campaignId, geoKey, regionKey, countryKey, 3, 250);

        if (campaignId > 0 && address(campaignManager) != address(0)) {
            try campaignManager.onEducationHosting(campaignId) {} catch {}
        }

        emit CampaignHostingRecorded(host, campaignId, actionId, geoKey);
    }

    /**
     * @inheritdoc IResilience
     */
    function recordDaoThresholdReached(address structure, GeoLocation calldata location) external onlyRecorder {
        if (address(campaignManager) == address(0)) {
            return;
        }
        uint256 cId = campaignManager.activeCampaignId();
        if (cId == 0) {
            return;
        }
        MemberResilienceState storage st = _members[structure];
        if (!st.registered || !_isDaoTargetType(st.memberType)) {
            return;
        }
        if (!campaignManager.onDaoThresholdReached(cId, structure)) {
            return;
        }

        (bytes32 geoKey, bytes32 regionKey, bytes32 countryKey) = _unpackGeo(location);
        uint256 periodId = _currentPeriodId;

        _incrementMemberIrcPillar(structure, 1, 200);
        _incrementMemberIrcPillar(structure, 5, 200);

        _addIrcPeriodAndCampaign(periodId, cId, geoKey, regionKey, countryKey, 1, 200);
        _addIrcPeriodAndCampaign(periodId, cId, geoKey, regionKey, countryKey, 5, 200);

        emit CampaignDaoThresholdRecorded(structure, cId, geoKey);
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
        uint256 periodId = _currentPeriodId;
        CampaignCouponDeltaRecord storage rec = _campaignCouponDeltas[couponId];

        {
            uint256 rawDelta = _computeCappedDelta(fiatAmountEur, iceFinancialCapPerContribution);
            uint256 accrued = _periodIceFinancialAccrued[periodId][buyer];
            uint256 remainingCap = accrued >= iceFinancialCapPerPeriod ? 0 : iceFinancialCapPerPeriod - accrued;
            uint256 financialDelta = rawDelta > remainingCap ? remainingCap : rawDelta;
            _periodIceFinancialAccrued[periodId][buyer] = accrued + financialDelta;

            uint256 orientationDelta = (boostTarget != address(0) &&
                _isOrientationBonusEligible(campaignId, boostTarget))
                ? 100
                : 0;

            rec.recorded = true;
            rec.corrected = false;
            rec.buyerFinancialDelta = financialDelta;
            rec.buyerReliabilityDelta = 75;
            rec.buyerOrientationDelta = orientationDelta;
            rec.ircSupportDelta = _computeCappedDelta(fiatAmountEur, ircCouponSignalCap);
            rec.targetOrientationDelta = orientationDelta;
        }

        bytes32 iceGeoKey = _applyCampaignCouponIce(campaignId, periodId, buyer, rec, buyerLoc);
        bytes32 ircGeoKey = _applyCampaignCouponIrc(campaignId, periodId, boostTarget, rec, targetLoc);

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
        CampaignCouponDeltaRecord storage rec = _campaignCouponDeltas[couponId];
        if (!rec.recorded) {
            return;
        }
        if (rec.corrected) {
            revert CouponAlreadyCorrected(couponId);
        }
        rec.corrected = true;

        uint256 periodId = _currentPeriodId;

        _reverseCampaignCouponIce(campaignId, periodId, buyer, rec, buyerLoc);
        _reverseCampaignCouponIrc(campaignId, periodId, boostTarget, rec, targetLoc);

        emit CampaignCouponCorrected(campaignId, buyer, boostTarget, couponId);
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
        generosityFactorK = factorK;
        generosityBonusCapBps = bonusCapBps;
        maxBeneficiaryShareBps = maxBeneficiaryShareBps_;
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
        uint256 engaged = _patronEngaged[patron];
        if (engaged == 0) {
            return 0;
        }

        uint256 given = _totalDonatedGiven[patron];
        uint256 received = _totalDonatedReceived[patron];
        if (given <= received) {
            return 0;
        }
        uint256 netDonations = given - received;

        // Neutralize any explicit mutual loop remainder not already cancelled
        uint256 mutual = _mutualNeutralized[patron];
        if (given > mutual) {
            uint256 nonMutualGiven = given - mutual;
            if (nonMutualGiven < netDonations) {
                netDonations = nonMutualGiven;
            }
        } else {
            return 0;
        }

        // Enforce diversity cap on the top single beneficiary
        address topBen = _topBeneficiary[patron];
        if (topBen != address(0) && maxBeneficiaryShareBps < BPS_DENOMINATOR) {
            uint256 rawPair = _donatedPair[patron][topBen];
            uint256 revPair = _donatedPair[topBen][patron];
            uint256 netPair = rawPair > revPair ? rawPair - revPair : 0;
            uint256 pairCap = (engaged * maxBeneficiaryShareBps) / BPS_DENOMINATOR;
            if (netPair > pairCap) {
                uint256 excess = netPair - pairCap;
                netDonations = netDonations > excess ? netDonations - excess : 0;
            }
        }

        if (netDonations == 0) {
            return 0;
        }
        if (netDonations > engaged) {
            netDonations = engaged;
        }

        uint256 ratioBps = (netDonations * BPS_DENOMINATOR) / engaged;
        uint256 bonus = (generosityFactorK * ratioBps * ratioBps) /
            (uint256(BPS_DENOMINATOR) * uint256(BPS_DENOMINATOR));

        if (bonus > generosityBonusCapBps) {
            return generosityBonusCapBps;
        }
        return bonus;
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
        if (!_snapshots[snapshotId].exists) {
            revert InvalidSnapshotId(snapshotId);
        }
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
        if (!_snapshots[snapshotId].exists) {
            revert InvalidSnapshotId(snapshotId);
        }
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
        SnapshotData storage snap = _snapshots[snapshotId];
        if (!snap.exists) {
            revert InvalidSnapshotId(snapshotId);
        }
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
        SnapshotData storage snap = _snapshots[snapshotId];
        if (!snap.exists) {
            revert InvalidSnapshotId(snapshotId);
        }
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
        if (!_snapshots[snapshotId].exists) {
            revert InvalidSnapshotId(snapshotId);
        }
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
        if (!_snapshots[snapshotId].exists) {
            revert InvalidSnapshotId(snapshotId);
        }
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
        SnapshotData storage snap = _snapshots[snapshotId];
        if (!snap.exists) {
            revert InvalidSnapshotId(snapshotId);
        }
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
        SnapshotData storage snap = _snapshots[snapshotId];
        if (!snap.exists) {
            revert InvalidSnapshotId(snapshotId);
        }
        return _computeWeightedIceScore(_iceRegionPillars[snapshotId][_regionKey(countryCode, regionCode)], snap.iceWeights);
    }

    /**
     * @inheritdoc IResilience
     */
    function getIrcCountryScore(uint256 snapshotId, bytes2 countryCode) external view returns (uint256) {
        SnapshotData storage snap = _snapshots[snapshotId];
        if (!snap.exists) {
            revert InvalidSnapshotId(snapshotId);
        }
        return _computeWeightedIrcScore(_ircCountryPillars[snapshotId][_countryKey(countryCode)], snap.ircWeights);
    }

    /**
     * @inheritdoc IResilience
     */
    function getIceCountryScore(uint256 snapshotId, bytes2 countryCode) external view returns (uint256) {
        SnapshotData storage snap = _snapshots[snapshotId];
        if (!snap.exists) {
            revert InvalidSnapshotId(snapshotId);
        }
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
        SnapshotData storage snap = _snapshots[snapshotId];
        if (!snap.exists) {
            revert InvalidSnapshotId(snapshotId);
        }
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
        uint256 given = _totalDonatedGiven[patron];
        uint256 received = _totalDonatedReceived[patron];
        return given > received ? given - received : 0;
    }

    /**
     * @notice Updates O(1) generosity accounting, reciprocal neutralization, and top-beneficiary tracking.
     * @param patron Supporting patron address.
     * @param beneficiary Supported beneficiary address.
     * @param donatedAmount Donated portion in ALZE.
     */
    function _recordGenerosityDonation(address patron, address beneficiary, uint256 donatedAmount) private {
        uint256 oldPatronToBen = _donatedPair[patron][beneficiary];
        uint256 benToPatron = _donatedPair[beneficiary][patron];
        uint256 newPatronToBen = oldPatronToBen + donatedAmount;

        uint256 prevMutual = oldPatronToBen < benToPatron ? oldPatronToBen : benToPatron;
        uint256 newMutual = newPatronToBen < benToPatron ? newPatronToBen : benToPatron;
        uint256 deltaMutual = newMutual - prevMutual;

        _donatedPair[patron][beneficiary] = newPatronToBen;
        _totalDonatedGiven[patron] += donatedAmount;
        _totalDonatedReceived[beneficiary] += donatedAmount;

        if (deltaMutual > 0) {
            _mutualNeutralized[patron] += deltaMutual;
            _mutualNeutralized[beneficiary] += deltaMutual;
        }

        address currentTop = _topBeneficiary[patron];
        if (currentTop == address(0) || newPatronToBen > _donatedPair[patron][currentTop]) {
            _topBeneficiary[patron] = beneficiary;
        }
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

    /**
     * @notice Increments a member's IRC pillar (capped at 10,000) and global IRC accumulator.
     * @param member Member address.
     * @param pillar Pillar index (0..5).
     * @param delta Points to add.
     */
    function _incrementMemberIrcPillar(address member, uint256 pillar, uint256 delta) private {
        uint256 updated = _members[member].ircPillars[pillar] + delta;
        _members[member].ircPillars[pillar] = updated > BPS_DENOMINATOR ? BPS_DENOMINATOR : updated;
        _globalIrcPillars[pillar] += delta;
    }

    /**
     * @notice Decrements a member's IRC pillar and global IRC accumulator with zero saturation.
     * @param member Member address.
     * @param pillar Pillar index (0..5).
     * @param delta Points to subtract.
     */
    function _decrementMemberIrcPillar(address member, uint256 pillar, uint256 delta) private {
        uint256 current = _members[member].ircPillars[pillar];
        _members[member].ircPillars[pillar] = current > delta ? current - delta : 0;
        uint256 gCurrent = _globalIrcPillars[pillar];
        _globalIrcPillars[pillar] = gCurrent > delta ? gCurrent - delta : 0;
    }

    /**
     * @notice Increments a member's ICE pillar (capped at 10,000) and global ICE accumulator.
     * @param member Member address.
     * @param pillar Pillar index (0..3).
     * @param delta Points to add.
     */
    function _incrementMemberIcePillar(address member, uint256 pillar, uint256 delta) private {
        uint256 updated = _members[member].icePillars[pillar] + delta;
        _members[member].icePillars[pillar] = updated > BPS_DENOMINATOR ? BPS_DENOMINATOR : updated;
        _globalIcePillars[pillar] += delta;
    }

    /**
     * @notice Decrements a member's ICE pillar and global ICE accumulator with zero saturation.
     * @param member Member address.
     * @param pillar Pillar index (0..3).
     * @param delta Points to subtract.
     */
    function _decrementMemberIcePillar(address member, uint256 pillar, uint256 delta) private {
        uint256 current = _members[member].icePillars[pillar];
        _members[member].icePillars[pillar] = current > delta ? current - delta : 0;
        uint256 gCurrent = _globalIcePillars[pillar];
        _globalIcePillars[pillar] = gCurrent > delta ? gCurrent - delta : 0;
    }

    /**
     * @notice Adds an IRC signal directly to period territorial, regional, and national accumulators in O(1).
     */
    function _addIrcPeriodSignal(
        uint256 periodId,
        bytes32 geoKey,
        bytes32 regionKey,
        bytes32 countryKey,
        uint256 pillar,
        uint256 delta
    ) private {
        _ircGeoPillars[periodId][geoKey][pillar] += delta;
        if (regionKey != bytes32(0)) {
            _ircRegionPillars[periodId][regionKey][pillar] += delta;
        }
        _ircCountryPillars[periodId][countryKey][pillar] += delta;
    }

    /**
     * @notice Subtracts an IRC signal from period territorial, regional, and national accumulators with zero saturation.
     */
    function _subIrcPeriodSignal(
        uint256 periodId,
        bytes32 geoKey,
        bytes32 regionKey,
        bytes32 countryKey,
        uint256 pillar,
        uint256 delta
    ) private {
        uint256 geoCur = _ircGeoPillars[periodId][geoKey][pillar];
        _ircGeoPillars[periodId][geoKey][pillar] = geoCur > delta ? geoCur - delta : 0;

        if (regionKey != bytes32(0)) {
            uint256 regCur = _ircRegionPillars[periodId][regionKey][pillar];
            _ircRegionPillars[periodId][regionKey][pillar] = regCur > delta ? regCur - delta : 0;
        }

        uint256 countryCur = _ircCountryPillars[periodId][countryKey][pillar];
        _ircCountryPillars[periodId][countryKey][pillar] = countryCur > delta ? countryCur - delta : 0;
    }

    /**
     * @notice Adds an ICE signal directly to period territorial, regional, and national accumulators in O(1).
     */
    function _addIcePeriodSignal(
        uint256 periodId,
        bytes32 geoKey,
        bytes32 regionKey,
        bytes32 countryKey,
        uint256 pillar,
        uint256 delta
    ) private {
        _iceGeoPillars[periodId][geoKey][pillar] += delta;
        if (regionKey != bytes32(0)) {
            _iceRegionPillars[periodId][regionKey][pillar] += delta;
        }
        _iceCountryPillars[periodId][countryKey][pillar] += delta;
    }

    /**
     * @notice Subtracts an ICE signal from period territorial, regional, and national accumulators with zero saturation.
     */
    function _subIcePeriodSignal(
        uint256 periodId,
        bytes32 geoKey,
        bytes32 regionKey,
        bytes32 countryKey,
        uint256 pillar,
        uint256 delta
    ) private {
        uint256 geoCur = _iceGeoPillars[periodId][geoKey][pillar];
        _iceGeoPillars[periodId][geoKey][pillar] = geoCur > delta ? geoCur - delta : 0;

        if (regionKey != bytes32(0)) {
            uint256 regCur = _iceRegionPillars[periodId][regionKey][pillar];
            _iceRegionPillars[periodId][regionKey][pillar] = regCur > delta ? regCur - delta : 0;
        }

        uint256 countryCur = _iceCountryPillars[periodId][countryKey][pillar];
        _iceCountryPillars[periodId][countryKey][pillar] = countryCur > delta ? countryCur - delta : 0;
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
     * @notice Computes weighted IRC score from 6 pillars and weights in BPS.
     * @param pillars 6-element pillar array.
     * @param weights 6-element weight array summing to 10,000.
     * @return Weighted score in BPS (0..10,000).
     */
    function _computeWeightedIrcScore(
        uint256[6] memory pillars,
        uint16[6] memory weights
    ) private pure returns (uint256) {
        uint256 weightedSum = 0;
        for (uint256 i = 0; i < 6; ++i) {
            uint256 p = pillars[i] > BPS_DENOMINATOR ? BPS_DENOMINATOR : pillars[i];
            weightedSum += p * weights[i];
        }
        return weightedSum / BPS_DENOMINATOR;
    }

    /**
     * @notice Computes weighted ICE score from 4 pillars and weights in BPS.
     * @param pillars 4-element pillar array.
     * @param weights 4-element weight array summing to 10,000.
     * @return Weighted score in BPS (0..10,000).
     */
    function _computeWeightedIceScore(
        uint256[4] memory pillars,
        uint16[4] memory weights
    ) private pure returns (uint256) {
        uint256 weightedSum = 0;
        for (uint256 i = 0; i < 4; ++i) {
            uint256 p = pillars[i] > BPS_DENOMINATOR ? BPS_DENOMINATOR : pillars[i];
            weightedSum += p * weights[i];
        }
        return weightedSum / BPS_DENOMINATOR;
    }

    // =========================================================================
    // Campaign Internal Helpers (O(1))
    // =========================================================================

    function _isDaoTargetType(MemberType mType) private pure returns (bool) {
        return
            mType == MemberType.INSTITUTIONAL_OPERATOR ||
            mType == MemberType.EXHIBITION_VENUE ||
            mType == MemberType.ARTIST_RUN_SPACE ||
            mType == MemberType.CONTEMPORARY_ART_NETWORK;
    }

    function _isBoostableDaoTargetType(MemberType mType) private pure returns (bool) {
        return
            mType == MemberType.EXHIBITION_VENUE ||
            mType == MemberType.ARTIST_RUN_SPACE ||
            mType == MemberType.CONTEMPORARY_ART_NETWORK;
    }

    function _isOrientationBonusEligible(uint256 campaignId, address beneficiary) private view returns (bool) {
        if (campaignId == 0 || address(campaignManager) == address(0)) {
            return false;
        }
        MemberResilienceState storage st = _members[beneficiary];
        if (!st.registered || !_isBoostableDaoTargetType(st.memberType)) {
            return false;
        }
        Campaign memory c = campaignManager.getCampaign(campaignId);
        if (!c.tracksDaoThresholdGoal) {
            return false;
        }
        // Bonus stops automatically once the target structure reaches its DAO staking threshold in this campaign
        return !campaignManager.hasReachedDaoThreshold(campaignId, beneficiary);
    }

    function _applyCampaignActivitySignals(
        address member,
        uint256 serviceId,
        bool firstActivity,
        uint256 periodId,
        bytes32 geoKey,
        bytes32 regionKey,
        bytes32 countryKey
    ) private {
        if (address(campaignManager) == address(0)) {
            return;
        }
        uint256 cId = campaignManager.activeCampaignId();
        if (cId == 0) {
            return;
        }

        // Objective 2.1: converted referral (sponsor credited in ICE pillar 1 + 2 upon member's first validated activity)
        if (firstActivity) {
            address sponsor = _memberSponsor[member];
            bool convertedReferral = sponsor != address(0) && _members[sponsor].registered;
            try campaignManager.onMemberFirstActivity(cId, convertedReferral) {} catch {}
            if (convertedReferral && campaignManager.getCampaign(cId).tracksCommunityGoal) {
                _incrementMemberIcePillar(sponsor, 1, 150);
                _incrementMemberIcePillar(sponsor, 2, 100);
                bytes32 sGeo = _memberGeoKey[sponsor];
                bytes32 sReg = _memberRegionKey[sponsor];
                bytes32 sCountry = _memberCountryKey[sponsor];
                _addIcePeriodAndCampaign(periodId, cId, sGeo, sReg, sCountry, 1, 150);
                _addIcePeriodAndCampaign(periodId, cId, sGeo, sReg, sCountry, 2, 100);
            }
        }

        // Labeled campaign education / awareness actions (workshops, conferences, Web3 game)
        if (campaignManager.isCampaignService(cId, serviceId)) {
            if (_members[member].registered) {
                _incrementMemberIrcPillar(member, 0, 100);
                _incrementMemberIcePillar(member, 2, 100);
            }
            _addIrcPeriodAndCampaign(periodId, cId, geoKey, regionKey, countryKey, 0, 100);
            _addIcePeriodAndCampaign(periodId, cId, geoKey, regionKey, countryKey, 2, 100);
            try campaignManager.onEducationAction(cId) {} catch {}
        }
    }

    function _applyCampaignDonationOrientation(
        address patron,
        address beneficiary,
        uint256 periodId,
        GeoLocation calldata patronLocation,
        bytes32 benGeoKey,
        bytes32 benRegionKey,
        bytes32 benCountryKey
    ) private {
        if (address(campaignManager) == address(0)) {
            return;
        }
        uint256 cId = campaignManager.activeCampaignId();
        if (!_isOrientationBonusEligible(cId, beneficiary)) {
            return;
        }

        if (_members[patron].registered) {
            _incrementMemberIcePillar(patron, 2, 100);
            _incrementMemberIcePillar(patron, 3, 75);
        }
        if (_members[beneficiary].registered) {
            _incrementMemberIrcPillar(beneficiary, 4, 100);
        }

        (bytes32 pGeoKey, bytes32 pRegionKey, bytes32 pCountryKey) = _unpackGeo(patronLocation);
        _addIcePeriodAndCampaign(periodId, cId, pGeoKey, pRegionKey, pCountryKey, 2, 100);
        _addIcePeriodAndCampaign(periodId, cId, pGeoKey, pRegionKey, pCountryKey, 3, 75);
        _addIrcPeriodAndCampaign(periodId, cId, benGeoKey, benRegionKey, benCountryKey, 4, 100);
    }

    function _applyCampaignCouponIce(
        uint256 campaignId,
        uint256 periodId,
        address buyer,
        CampaignCouponDeltaRecord storage rec,
        GeoLocation calldata buyerLoc
    ) private returns (bytes32 geoKey) {
        bytes32 regionKey;
        bytes32 countryKey;
        (geoKey, regionKey, countryKey) = _unpackGeo(buyerLoc);

        if (_members[buyer].registered) {
            _incrementMemberIcePillar(buyer, 0, rec.buyerFinancialDelta);
            _incrementMemberIcePillar(buyer, 3, rec.buyerReliabilityDelta);
            if (rec.buyerOrientationDelta > 0) {
                _incrementMemberIcePillar(buyer, 2, rec.buyerOrientationDelta);
            }
        }

        _addIcePeriodAndCampaign(periodId, campaignId, geoKey, regionKey, countryKey, 0, rec.buyerFinancialDelta);
        _addIcePeriodAndCampaign(periodId, campaignId, geoKey, regionKey, countryKey, 3, rec.buyerReliabilityDelta);
        if (rec.buyerOrientationDelta > 0) {
            _addIcePeriodAndCampaign(periodId, campaignId, geoKey, regionKey, countryKey, 2, rec.buyerOrientationDelta);
        }
    }

    function _applyCampaignCouponIrc(
        uint256 campaignId,
        uint256 periodId,
        address boostTarget,
        CampaignCouponDeltaRecord storage rec,
        GeoLocation calldata targetLoc
    ) private returns (bytes32 geoKey) {
        bytes32 regionKey;
        bytes32 countryKey;
        (geoKey, regionKey, countryKey) = _unpackGeo(targetLoc);

        uint256 totalSupport = rec.ircSupportDelta + rec.targetOrientationDelta;
        if (boostTarget != address(0) && _members[boostTarget].registered) {
            _incrementMemberIrcPillar(boostTarget, 4, totalSupport);
        }

        _addIrcPeriodAndCampaign(periodId, campaignId, geoKey, regionKey, countryKey, 4, totalSupport);
    }

    function _reverseCampaignCouponIce(
        uint256 campaignId,
        uint256 periodId,
        address buyer,
        CampaignCouponDeltaRecord storage rec,
        GeoLocation calldata buyerLoc
    ) private {
        (bytes32 geoKey, bytes32 regionKey, bytes32 countryKey) = _unpackGeo(buyerLoc);

        if (_members[buyer].registered) {
            _decrementMemberIcePillar(buyer, 0, rec.buyerFinancialDelta);
            _decrementMemberIcePillar(buyer, 3, rec.buyerReliabilityDelta);
            if (rec.buyerOrientationDelta > 0) {
                _decrementMemberIcePillar(buyer, 2, rec.buyerOrientationDelta);
            }
        }

        _subIcePeriodAndCampaign(periodId, campaignId, geoKey, regionKey, countryKey, 0, rec.buyerFinancialDelta);
        _subIcePeriodAndCampaign(periodId, campaignId, geoKey, regionKey, countryKey, 3, rec.buyerReliabilityDelta);
        if (rec.buyerOrientationDelta > 0) {
            _subIcePeriodAndCampaign(periodId, campaignId, geoKey, regionKey, countryKey, 2, rec.buyerOrientationDelta);
        }
    }

    function _reverseCampaignCouponIrc(
        uint256 campaignId,
        uint256 periodId,
        address boostTarget,
        CampaignCouponDeltaRecord storage rec,
        GeoLocation calldata targetLoc
    ) private {
        (bytes32 geoKey, bytes32 regionKey, bytes32 countryKey) = _unpackGeo(targetLoc);

        uint256 totalSupport = rec.ircSupportDelta + rec.targetOrientationDelta;
        if (boostTarget != address(0) && _members[boostTarget].registered) {
            _decrementMemberIrcPillar(boostTarget, 4, totalSupport);
        }

        _subIrcPeriodAndCampaign(periodId, campaignId, geoKey, regionKey, countryKey, 4, totalSupport);
    }

    function _unpackGeo(GeoLocation calldata loc) private pure returns (bytes32 g, bytes32 r, bytes32 c) {
        g = _geoKey(loc.countryCode, loc.regionCode, loc.subdivisionCode);
        r = loc.regionCode != bytes3(0) ? _regionKey(loc.countryCode, loc.regionCode) : bytes32(0);
        c = _countryKey(loc.countryCode);
    }

    function _addIrcPeriodAndCampaign(
        uint256 periodId,
        uint256 campaignId,
        bytes32 g,
        bytes32 r,
        bytes32 c,
        uint256 p,
        uint256 d
    ) private {
        _addIrcPeriodSignal(periodId, g, r, c, p, d);
        _notifyCampaignPillar(campaignId, true, true, g, r, c, p, d);
    }

    function _subIrcPeriodAndCampaign(
        uint256 periodId,
        uint256 campaignId,
        bytes32 g,
        bytes32 r,
        bytes32 c,
        uint256 p,
        uint256 d
    ) private {
        _subIrcPeriodSignal(periodId, g, r, c, p, d);
        _notifyCampaignPillar(campaignId, true, false, g, r, c, p, d);
    }

    function _addIcePeriodAndCampaign(
        uint256 periodId,
        uint256 campaignId,
        bytes32 g,
        bytes32 r,
        bytes32 c,
        uint256 p,
        uint256 d
    ) private {
        _addIcePeriodSignal(periodId, g, r, c, p, d);
        _notifyCampaignPillar(campaignId, false, true, g, r, c, p, d);
    }

    function _subIcePeriodAndCampaign(
        uint256 periodId,
        uint256 campaignId,
        bytes32 g,
        bytes32 r,
        bytes32 c,
        uint256 p,
        uint256 d
    ) private {
        _subIcePeriodSignal(periodId, g, r, c, p, d);
        _notifyCampaignPillar(campaignId, false, false, g, r, c, p, d);
    }

    function _notifyCampaignPillar(
        uint256 campaignId,
        bool isIrc,
        bool isAdd,
        bytes32 g,
        bytes32 r,
        bytes32 c,
        uint256 p,
        uint256 d
    ) private {
        if (campaignId == 0 || d == 0 || address(campaignManager) == address(0)) return;
        try campaignManager.recordCampaignPillarDelta(campaignId, isIrc, isAdd, g, r, c, p, d) {} catch {}
    }
}
