// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {MemberType, GeoLocation} from "../types/AlizeTypes.sol";

/**
 * @title IResilience
 * @author Alize Chain
 * @notice Interface for ResilienceIndex maintaining distinct IRC (6 pillars) and ICE (4 pillars)
 *         scores, multi-country territorial accumulators, generosity bonus, and O(1) snapshots.
 */
interface IResilience {
    /**
     * @notice Emitted when a newly registered member enters the index in pending state.
     * @param member Member address.
     * @param memberType MemberType assigned.
     * @param sponsor Sponsor address (address(0) if none).
     * @param geoKey Canonical territorial key.
     */
    event MemberActivatedInIndex(
        address indexed member,
        MemberType indexed memberType,
        address indexed sponsor,
        bytes32 geoKey
    );

    /**
     * @notice Emitted when a member's territorial stock counters move atomically to a new location.
     * @param member Member address.
     * @param oldGeoKey Previous canonical territorial key.
     * @param newGeoKey New canonical territorial key.
     */
    event MemberLocationChangedInIndex(address indexed member, bytes32 indexed oldGeoKey, bytes32 indexed newGeoKey);

    /**
     * @notice Emitted when a validated activity is recorded for a member.
     * @param member Member address.
     * @param serviceId Service category identifier.
     * @param geoKey Territorial key of the activity.
     * @param firstActivity True if this transitioned the member from pending to counted.
     */
    event ActivityRecorded(
        address indexed member,
        uint256 indexed serviceId,
        bytes32 indexed geoKey,
        bool firstActivity
    );

    /**
     * @notice Emitted when a unique realization is recorded on-chain.
     * @param member Member address.
     * @param realizationId Unique realization identifier.
     * @param geoKey Territorial key of the realization.
     */
    event RealizationRecorded(address indexed member, bytes32 indexed realizationId, bytes32 indexed geoKey);

    /**
     * @notice Emitted when a staking or delegation engagement signal is recorded.
     * @param member Member address.
     * @param amount Engaged ALZE amount.
     * @param kind Engagement kind constant.
     * @param geoKey Accounting territorial key of the member.
     */
    event EngagementRecorded(address indexed member, uint256 amount, uint8 kind, bytes32 indexed geoKey);

    /**
     * @notice Emitted when a delegation donation commitment is recorded for generosity accounting.
     * @param patron Supporting patron address.
     * @param beneficiary Supported beneficiary address.
     * @param donatedAmount Donated portion in ALZE.
     * @param totalAmount Total delegation amount in ALZE.
     * @param patronGeoKey Patron territorial key.
     * @param beneficiaryGeoKey Beneficiary territorial key.
     */
    event DonationRecorded(
        address indexed patron,
        address indexed beneficiary,
        uint256 donatedAmount,
        uint256 totalAmount,
        bytes32 patronGeoKey,
        bytes32 beneficiaryGeoKey
    );

    /**
     * @notice Emitted when a support coupon IRC signal is recorded for a target or project.
     * @param target Member or project owner address.
     * @param couponId Unique coupon identifier.
     * @param amount Direct + boost ALZE amount.
     * @param targetKind Target kind (0 = member, 1 = project).
     * @param geoKey Captured IRC territorial key.
     */
    event CouponSupportRecorded(
        address indexed target,
        bytes32 indexed couponId,
        uint256 amount,
        uint8 targetKind,
        bytes32 indexed geoKey
    );

    /**
     * @notice Emitted when an ecosystem contribution ICE signal is recorded.
     * @param contributor Contributor address.
     * @param contributionRef Reference hash (e.g. couponId).
     * @param amount Contribution ALZE amount.
     * @param kind Contribution kind constant.
     * @param geoKey Captured ICE territorial key.
     */
    event ContributionRecorded(
        address indexed contributor,
        bytes32 indexed contributionRef,
        uint256 amount,
        uint8 kind,
        bytes32 indexed geoKey
    );

    /**
     * @notice Emitted when a coupon's IRC or ICE territorial impact is reversed/corrected.
     * @param account Target or contributor address.
     * @param couponId Coupon identifier.
     * @param isIrc True if IRC adjustment, false if ICE adjustment.
     * @param geoKey Original territorial key captured at allocation.
     */
    event CouponImpactCorrected(
        address indexed account,
        bytes32 indexed couponId,
        bool isIrc,
        bytes32 indexed geoKey
    );

    /**
     * @notice Emitted when a publishing structure's global IRC receives a verified-usage boost
     *         modulated by its DAO-governed latent editorial multiplier.
     */
    event EditorialImpactRecorded(
        address indexed structure,
        uint256 weightedPrimaryDelta,
        uint16 multiplierBps,
        bytes32 indexed geoKey
    );

    /**
     * @notice Emitted when any domain-agnostic deferred anti-farming impact module unlocks
     *         modulated global IRC or ICE credit on verified usage.
     */
    event DeferredImpactRecorded(
        bytes32 indexed domainId,
        address indexed beneficiary,
        bool isIrc,
        uint8 primaryPillar,
        uint256 weightedPrimaryDelta,
        uint16 multiplierBps,
        bytes32 indexed geoKey
    );

    /**
     * @notice Emitted when a period snapshot closes and seals IRC/ICE aggregates.
     * @param snapshotId Closed snapshot identifier.
     * @param timestamp Block timestamp of snapshot creation.
     * @param formulaVersion Active scoring formula version.
     */
    event SnapshotCreated(uint256 indexed snapshotId, uint64 timestamp, uint32 formulaVersion);

    /**
     * @notice Emitted when IRC pillar weights are updated.
     * @param weights New 6-pillar weights in BPS.
     */
    event IrcWeightsUpdated(uint16[6] weights);

    /**
     * @notice Emitted when ICE pillar weights are updated.
     * @param weights New 4-pillar weights in BPS.
     */
    event IceWeightsUpdated(uint16[4] weights);

    /**
     * @notice Emitted when generosity bonus parameters are updated.
     * @param factorK Convex scaling factor K (in BPS).
     * @param bonusCapBps Maximum generosity bonus cap (in BPS).
     * @param maxBeneficiaryShareBps Maximum single-beneficiary share counted toward net donations (in BPS).
     */
    event GenerosityParamsUpdated(uint256 factorK, uint16 bonusCapBps, uint16 maxBeneficiaryShareBps);

    /**
     * @notice Emitted when a campaign workshop/conference/Web3 game hosting action is recorded (ICE pillar 1).
     */
    event CampaignHostingRecorded(
        address indexed host,
        uint256 indexed campaignId,
        bytes32 indexed actionId,
        bytes32 geoKey
    );

    /**
     * @notice Emitted when a target structure reaches the Phase 2 DAO staking threshold during a campaign.
     */
    event CampaignDaoThresholdRecorded(
        address indexed structure,
        uint256 indexed campaignId,
        bytes32 indexed geoKey
    );

    /**
     * @notice Emitted when a campaign support coupon records IRC and ICE signals.
     */
    event CampaignCouponRecorded(
        uint256 indexed campaignId,
        address indexed buyer,
        address indexed boostTarget,
        bytes32 couponId,
        bytes32 ircGeoKey,
        bytes32 iceGeoKey
    );

    /**
     * @notice Emitted when a campaign support coupon's IRC and ICE impact is reversed.
     */
    event CampaignCouponCorrected(
        uint256 indexed campaignId,
        address indexed buyer,
        address indexed boostTarget,
        bytes32 couponId
    );

    /**
     * @notice Registers a newly activated member as pending with initial score 5,000 BPS. Restricted to RECORDER_ROLE.
     * @param member Member address.
     * @param mType MemberType of the member.
     * @param sponsor Sponsor address (address(0) if none).
     * @param location Initial declared administrative location.
     */
    function onMemberActivated(
        address member,
        MemberType mType,
        address sponsor,
        GeoLocation calldata location
    ) external;

    /**
     * @notice Updates a member's active state tracking inside ResilienceIndex. Restricted to RECORDER_ROLE.
     * @param member Member address.
     * @param active New active status.
     */
    function onMemberActiveStateChanged(address member, bool active) external;

    /**
     * @notice Atomically transfers territorial stock counters on member relocation. Restricted to RECORDER_ROLE.
     * @param member Member address.
     * @param oldLocation Previous administrative location.
     * @param newLocation New administrative location.
     */
    function onMemberLocationChanged(
        address member,
        GeoLocation calldata oldLocation,
        GeoLocation calldata newLocation
    ) external;

    /**
     * @notice Records a validated service activity; first activity moves member into diversity counters. Restricted to RECORDER_ROLE.
     * @param member Member address.
     * @param serviceId Service identifier.
     * @param location Territorial location of the activity.
     */
    function recordActivity(address member, uint256 serviceId, GeoLocation calldata location) external;

    /**
     * @notice Records a unique completed realization at a territory. Restricted to RECORDER_ROLE.
     * @param member Member address.
     * @param realizationId Unique realization identifier.
     * @param location Territorial location of the realization.
     */
    function recordRealization(address member, bytes32 realizationId, GeoLocation calldata location) external;

    /**
     * @notice Credits a publishing structure's IRC on verified news usage (scan/share), weighted by
     *         its latent editorial multiplier from EditorialImpactIndex. Restricted to RECORDER_ROLE.
     */
    function recordEditorialImpact(
        address structure,
        uint256 baseSignal,
        uint16 multiplierBps,
        GeoLocation calldata location
    ) external;

    /**
     * @notice Generic domain-agnostic deferred impact hook for any future anti-farming module.
     *         Credits a primary pillar (and optional secondary pillar scaled by `secondaryRatioBps`)
     *         on IRC (`isIrc = true`) or ICE (`isIrc = false`). Restricted to RECORDER_ROLE.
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
    ) external;

    /**
     * @notice Records a staking or delegation engagement signal. Restricted to RECORDER_ROLE.
     * @param member Member address.
     * @param amount Engaged ALZE amount.
     * @param kind Engagement kind constant.
     * @param location Member accounting location.
     */
    function recordEngagement(address member, uint256 amount, uint8 kind, GeoLocation calldata location) external;

    /**
     * @notice Records a delegated donation commitment for net generosity accounting. Restricted to RECORDER_ROLE.
     * @param patron Supporting patron address.
     * @param beneficiary Supported beneficiary address.
     * @param donatedAmount Donated portion in ALZE.
     * @param totalAmount Total delegation amount in ALZE.
     * @param patronLocation Patron accounting location.
     * @param beneficiaryLocation Beneficiary accounting location.
     */
    function recordDonation(
        address patron,
        address beneficiary,
        uint256 donatedAmount,
        uint256 totalAmount,
        GeoLocation calldata patronLocation,
        GeoLocation calldata beneficiaryLocation
    ) external;

    /**
     * @notice Records an IRC support coupon signal for a target/project. Restricted to RECORDER_ROLE.
     * @param target Member or project owner address.
     * @param couponId Coupon identifier.
     * @param amount Supported ALZE amount.
     * @param targetKind Target kind (0 = member, 1 = project).
     * @param location Captured IRC location.
     */
    function recordCouponSupport(
        address target,
        bytes32 couponId,
        uint256 amount,
        uint8 targetKind,
        GeoLocation calldata location
    ) external;

    /**
     * @notice Records an ICE ecosystem contribution signal. Restricted to RECORDER_ROLE.
     * @param contributor Contributor address.
     * @param contributionRef Reference hash (e.g. couponId).
     * @param amount Contribution ALZE amount.
     * @param kind Contribution kind constant.
     * @param location Captured ICE location.
     */
    function recordContribution(
        address contributor,
        bytes32 contributionRef,
        uint256 amount,
        uint8 kind,
        GeoLocation calldata location
    ) external;

    /**
     * @notice Reverses an IRC coupon signal in the current period using original allocation location. Restricted to RECORDER_ROLE.
     * @param target Original target/owner address.
     * @param couponId Coupon identifier.
     * @param amount Original supported ALZE amount.
     * @param targetKind Original target kind.
     * @param location Original captured IRC location.
     */
    function correctCouponSupport(
        address target,
        bytes32 couponId,
        uint256 amount,
        uint8 targetKind,
        GeoLocation calldata location
    ) external;

    /**
     * @notice Reverses an ICE coupon contribution signal in the current period using original allocation location. Restricted to RECORDER_ROLE.
     * @param contributor Original contributor address.
     * @param contributionRef Original reference hash.
     * @param amount Original contribution ALZE amount.
     * @param kind Original contribution kind.
     * @param location Original captured ICE location.
     */
    function correctContribution(
        address contributor,
        bytes32 contributionRef,
        uint256 amount,
        uint8 kind,
        GeoLocation calldata location
    ) external;

    /**
     * @notice Closes the current resilience period in O(1), sealing aggregates and formula version.
     * @return snapshotId Newly created immutable snapshot identifier.
     */
    function snapshot() external returns (uint256 snapshotId);

    /**
     * @notice Records a campaign hosting action (workshop, conference, Web3 game) crediting ICE pillar 1. Restricted to RECORDER_ROLE.
     */
    function recordCampaignHosting(
        address host,
        uint256 campaignId,
        bytes32 actionId,
        GeoLocation calldata location
    ) external;

    /**
     * @notice Records one-shot Phase 2 DAO staking threshold achievement for a target structure. Restricted to RECORDER_ROLE.
     */
    function recordDaoThresholdReached(address structure, GeoLocation calldata location) external;

    /**
     * @notice Records IRC and ICE signals for a campaign support coupon purchase. Restricted to RECORDER_ROLE.
     */
    function recordCampaignCoupon(
        uint256 campaignId,
        address buyer,
        address boostTarget,
        bytes32 couponId,
        uint256 fiatAmountEur,
        GeoLocation calldata buyerLoc,
        GeoLocation calldata targetLoc
    ) external;

    /**
     * @notice Reverses IRC and ICE signals of a refunded/canceled campaign support coupon. Restricted to RECORDER_ROLE.
     */
    function correctCampaignCoupon(
        uint256 campaignId,
        address buyer,
        address boostTarget,
        bytes32 couponId,
        GeoLocation calldata buyerLoc,
        GeoLocation calldata targetLoc
    ) external;

    /**
     * @notice Creates an end-of-campaign snapshot. Restricted to CAMPAIGN_ROLE.
     */
    function snapshotForCampaign() external returns (uint256 endSnapshotId);

    /**
     * @notice Returns active scoring formula version and IRC/ICE weights.
     */
    function getFormulaConfig()
        external
        view
        returns (uint32 formulaVersion, uint16[6] memory ircWeights, uint16[4] memory iceWeights);

    /**
     * @notice Returns the IRC score for `account` in basis points.
     * @param account Member address.
     * @return Score in BPS (0..10,000).
     */
    function getIrcScore(address account) external view returns (uint256);

    /**
     * @notice Returns the ICE score for `account` in basis points.
     * @param account Member address.
     * @return Score in BPS (0..10,000).
     */
    function getIceScore(address account) external view returns (uint256);

    /**
     * @notice Compatibility alias returning the IRC score for `account`.
     * @param account Member address.
     * @return IRC score in BPS.
     */
    function getScore(address account) external view returns (uint256);

    /**
     * @notice Returns the effective staking reward multiplier in BPS (base 10,000 + IRC/generosity adjustments).
     * @param account Member address.
     * @return Multiplier in BPS.
     */
    function getMultiplier(address account) external view returns (uint256);

    /**
     * @notice Returns the convex generosity bonus in BPS earned by `patron`.
     * @param patron Patron address.
     * @return Bonus in BPS.
     */
    function getGenerosityBonusBps(address patron) external view returns (uint256);

    /**
     * @notice Returns the current global IRC 6-pillar aggregates.
     * @return Array of 6 IRC pillar accumulator values.
     */
    function getGlobalIrcPillars() external view returns (uint256[6] memory);

    /**
     * @notice Returns the current global ICE 4-pillar aggregates.
     * @return Array of 4 ICE pillar accumulator values.
     */
    function getGlobalIcePillars() external view returns (uint256[4] memory);

    /**
     * @notice Returns the IRC 6-pillar values for a territory in a closed snapshot.
     * @param snapshotId Snapshot identifier.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code (e.g. 2-digit INSEE code for FR).
     * @param subdivisionCode ISO 3166-2 local subdivision code.
     * @return Array of 6 IRC pillar values.
     */
    function getIrcGeoPillars(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256[6] memory);

    /**
     * @notice Returns the ICE 4-pillar values for a territory in a closed snapshot.
     * @param snapshotId Snapshot identifier.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code (e.g. 2-digit INSEE code for FR).
     * @param subdivisionCode ISO 3166-2 local subdivision code.
     * @return Array of 4 ICE pillar values.
     */
    function getIceGeoPillars(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256[4] memory);

    /**
     * @notice Returns the IRC territorial score for a closed snapshot using the snapshot's formula weights.
     * @param snapshotId Snapshot identifier.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code.
     * @param subdivisionCode ISO 3166-2 local subdivision code.
     * @return Territorial IRC score in BPS.
     */
    function getIrcGeoScore(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256);

    /**
     * @notice Returns the ICE territorial score for a closed snapshot using the snapshot's formula weights.
     * @param snapshotId Snapshot identifier.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code.
     * @param subdivisionCode ISO 3166-2 local subdivision code.
     * @return Territorial ICE score in BPS.
     */
    function getIceGeoScore(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256);

    /**
     * @notice Returns the IRC 6-pillar values for a region in a closed snapshot.
     * @param snapshotId Snapshot identifier.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code.
     * @return Array of 6 IRC pillar values.
     */
    function getIrcRegionPillars(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256[6] memory);

    /**
     * @notice Returns the ICE 4-pillar values for a region in a closed snapshot.
     * @param snapshotId Snapshot identifier.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code.
     * @return Array of 4 ICE pillar values.
     */
    function getIceRegionPillars(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256[4] memory);

    /**
     * @notice Returns the regional IRC score for a closed snapshot using the snapshot's formula weights.
     * @param snapshotId Snapshot identifier.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code.
     * @return Regional IRC score in BPS.
     */
    function getIrcRegionScore(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256);

    /**
     * @notice Returns the regional ICE score for a closed snapshot using the snapshot's formula weights.
     * @param snapshotId Snapshot identifier.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code.
     * @return Regional ICE score in BPS.
     */
    function getIceRegionScore(
        uint256 snapshotId,
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256);

    /**
     * @notice Returns the national IRC score for a country in a closed snapshot.
     * @param snapshotId Snapshot identifier.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @return National IRC score in BPS.
     */
    function getIrcCountryScore(uint256 snapshotId, bytes2 countryCode) external view returns (uint256);

    /**
     * @notice Returns the national ICE score for a country in a closed snapshot.
     * @param snapshotId Snapshot identifier.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @return National ICE score in BPS.
     */
    function getIceCountryScore(uint256 snapshotId, bytes2 countryCode) external view returns (uint256);

    /**
     * @notice Returns the current active period identifier (next snapshotId to be sealed).
     * @return Current period identifier.
     */
    function getCurrentPeriodId() external view returns (uint256);

    /**
     * @notice Returns sealed metadata for a closed snapshot.
     * @param snapshotId Snapshot identifier.
     * @return timestamp Snapshot creation timestamp.
     * @return formulaVersion Formula version active at snapshot creation.
     * @return totalRegistered Total registered members at snapshot creation.
     * @return totalCounted Total counted (active-with-activity) members at snapshot creation.
     * @return totalActivities Total activities recorded in the period.
     * @return totalRealizations Total realizations recorded in the period.
     */
    function getSnapshotMeta(
        uint256 snapshotId
    )
        external
        view
        returns (
            uint64 timestamp,
            uint32 formulaVersion,
            uint256 totalRegistered,
            uint256 totalCounted,
            uint256 totalActivities,
            uint256 totalRealizations
        );

    /**
     * @notice Returns current registered and counted member stocks for a subdivision.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code.
     * @param subdivisionCode ISO 3166-2 local subdivision code.
     * @return registered Registered members in territory.
     * @return counted Members with >= 1 activity in territory.
     */
    function getGeoStocks(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256 registered, uint256 counted);

    /**
     * @notice Returns current registered and counted member stocks for a region.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code.
     * @return registered Registered members in region.
     * @return counted Members with >= 1 activity in region.
     */
    function getRegionStocks(
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256 registered, uint256 counted);

    /**
     * @notice Returns current registered and counted member stocks for a country.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @return registered Registered members in country.
     * @return counted Members with >= 1 activity in country.
     */
    function getCountryStocks(bytes2 countryCode) external view returns (uint256 registered, uint256 counted);

    /**
     * @notice Returns whether `member` has completed at least one validated activity and entered diversity counters.
     * @param member Member address.
     * @return True if counted in diversity counters.
     */
    function isCountedMember(address member) external view returns (bool);

    /**
     * @notice Returns net cumulative donations (given minus received, floored at 0) for `patron`.
     * @param patron Patron address.
     * @return Net donated ALZE amount.
     */
    function getNetDonationsOf(address patron) external view returns (uint256);
}
