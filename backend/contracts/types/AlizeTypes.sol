// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

// =============================================================================
// Protocol Constants (AlizeTypes.sol — Solidity 0.8.34)
// =============================================================================

// Total fixed supply of ALZE tokens (50,000,000 * 10^18).
uint256 constant ALZE_TOTAL_SUPPLY = 50_000_000 ether;

// Basis points denominator (100% = 10,000 BPS).
uint16 constant BPS_DENOMINATOR = 10_000;

// Default initial IRC / ICE score in basis points (50% = 5,000 BPS).
uint256 constant INITIAL_RESILIENCE_SCORE_BPS = 5_000;

// Default IRC multiplier in basis points (1.0x = 10,000 BPS).
uint256 constant BASE_MULTIPLIER_BPS = 10_000;

// Engagement signal kind: own stake deposit.
uint8 constant ENGAGEMENT_STAKE = 1;

// Engagement signal kind: own stake withdrawal.
uint8 constant ENGAGEMENT_UNSTAKE = 2;

// Engagement signal kind: free delegated support (`soutenir`).
uint8 constant ENGAGEMENT_SOUTIEN = 3;

// Engagement signal kind: membership `collectivelyBoost`.
uint8 constant ENGAGEMENT_COLLECTIVELY_BOOST = 4;

// Engagement signal kind: coupon delegated boost (`couponBoost`).
uint8 constant ENGAGEMENT_COUPON_BOOST = 5;

// Engagement signal kind: patron reclamation of delegated principal.
uint8 constant ENGAGEMENT_RECLAIM_SOUTIEN = 6;

// Engagement signal kind: collective campaign stability reserve staking (321d lock).
uint8 constant ENGAGEMENT_CAMPAIGN_RESERVE = 7;

// Contribution signal kind: support coupon purchase.
uint8 constant CONTRIBUTION_COUPON_PURCHASE = 1;

// Contribution signal kind: direct treasury contribution.
uint8 constant CONTRIBUTION_TREASURY = 2;

// Contribution signal kind: non-financial ecosystem contribution.
uint8 constant CONTRIBUTION_NON_FINANCIAL = 3;

// Budget key for membership registration fiat-to-ALZE conversions.
bytes32 constant REGISTRATION_BUDGET_KEY = keccak256("REGISTRATION_BUDGET");

// Budget key for fixed parrainage bonuses (sponsor + new member).
bytes32 constant PARRAINAGE_BUDGET_KEY = keccak256("PARRAINAGE_BUDGET");

// Budget key for support coupon fiat-to-ALZE conversions (10% staking share).
bytes32 constant COUPON_BUDGET_KEY = keccak256("COUPON_BUDGET");

// Budget key for campaign ALZE usage trickling envelopes (workshops, educational game, grants).
bytes32 constant CAMPAIGN_BUDGET_KEY = keccak256("CAMPAIGN_BUDGET");

// Role identifier for moderation actions.
bytes32 constant MODERATOR_ROLE = keccak256("MODERATOR_ROLE");

// Role identifier for issuing soulbound membership cards.
bytes32 constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

// Role identifier for contracts authorized to record IRC/ICE signals in ResilienceIndex.
bytes32 constant RECORDER_ROLE = keccak256("RECORDER_ROLE");

// Role identifier for MembershipRegistry interactions.
bytes32 constant REGISTRY_ROLE = keccak256("REGISTRY_ROLE");

// Role identifier for SupportCoupon interactions.
bytes32 constant COUPON_ROLE = keccak256("COUPON_ROLE");

// Role identifier exclusively reserved for the Phase 2 DAO Timelock.
bytes32 constant DAO_ROLE = keccak256("DAO_ROLE");

// Role identifier for CampaignManager interactions with Treasury and ResilienceIndex.
bytes32 constant CAMPAIGN_ROLE = keccak256("CAMPAIGN_ROLE");

/**
 * @notice Official taxonomy of Alize Chain ecosystem actors.
 * @dev Values 0..11 are immutable; new types may only be appended at the end.
 */
enum MemberType {
    NONE,
    ARTIST,
    CULTURAL_MEDIATOR,
    CURATOR,
    INSTITUTIONAL_OPERATOR,
    JOURNALIST,
    MEMBER,
    EXHIBITION_VENUE,
    PRIVATE_OPERATOR,
    RESEARCHER,
    ARTIST_RUN_SPACE,
    CONTEMPORARY_ART_NETWORK
}

/**
 * @notice Honorary member statuses with zero on-chain permissions.
 * @dev Operational permissions are governed exclusively via OpenZeppelin AccessControl.
 */
enum MemberStatus {
    NONE,
    BENEFACTOR,
    PATRON,
    GUEST,
    FOUNDER
}

/**
 * @notice Off-chain verification progression levels stored on-chain as state indicators.
 */
enum VerificationLevel {
    DECLARED,
    IDENTITY_VERIFIED,
    ACTIVITY_VERIFIED,
    SUPPORT_ELIGIBLE
}

/**
 * @notice Cadence of an awareness and behavior-change campaign.
 */
enum CampaignCadence {
    GENESIS,
    SEMI_ANNUAL,
    ANNUAL,
    PERMANENT_FUND
}

/**
 * @notice Lifecycle status of a campaign.
 */
enum CampaignStatus {
    NONE,
    FUNDING,
    ACTIVE,
    CLOSED
}

/**
 * @notice Lifecycle statuses for an on-chain allocated campaign support coupon.
 */
enum CouponStatus {
    NONE,
    ALLOCATED,
    ACTIVE,
    COMPLETED,
    REFUNDED,
    CANCELED
}

/**
 * @notice Administrative geographic implantation using ISO 3166-1 alpha-2 country,
 *         regional code (e.g. 2-digit INSEE region for FR), and ISO 3166-2 local subdivision code.
 * @dev Contains no GPS coordinates, postal address, or personal tracking data.
 */
struct GeoLocation {
    bytes2 countryCode;
    bytes3 regionCode;
    bytes3 subdivisionCode;
}

/**
 * @notice Core member profile stored in MembershipRegistry, tightly packed into exactly 3 EVM storage slots.
 * @dev Slot 0: memberType (1) + status (1) + isActive (1) + registeredAt (8) + lastRenewedAt (8)
 *      + countryCode (2, offset 19) + regionCode (3, offset 21) + subdivisionCode (3, offset 24) = 27 bytes.
 *      Slot 1: wallet (20 bytes).
 *      Slot 2: cardId (32 bytes).
 */
struct MemberProfile {
    MemberType memberType;
    MemberStatus status;
    bool isActive;
    uint64 registeredAt;
    uint64 lastRenewedAt;
    bytes2 countryCode;
    bytes3 regionCode;
    bytes3 subdivisionCode;
    address wallet;
    uint256 cardId;
}

/**
 * @notice Registration fee configuration and BPS split across Foundation, Member Wallet, and CollectivelyBoost.
 * @dev Sum of foundationShareBps + memberShareBps + collectivelyBoostShareBps must equal 10,000.
 */
struct FeeConfig {
    uint256 registrationFeeEur;
    uint16 foundationShareBps;
    uint16 memberShareBps;
    uint16 collectivelyBoostShareBps;
}

/**
 * @notice EIP-712 attestation signed off-chain by the Foundation confirming fiat membership payment.
 */
struct PaymentAttestation {
    address member;
    uint256 fiatAmountEur;
    bytes32 paymentRef;
    bytes32 locationHash;
    uint256 deadline;
    uint256 nonce;
}

/**
 * @notice Periodic budget envelope managed by AlizeTreasury.
 */
struct Budget {
    uint256 allocated;
    uint256 spent;
    uint64 periodStart;
    uint64 periodEnd;
}

/**
 * @notice EIP-712 QR code validation request signed by a member for a service action.
 */
struct AccessRequest {
    address member;
    uint256 cardId;
    uint256 serviceId;
    address venue;
    GeoLocation location;
    uint256 nonce;
    uint256 deadline;
}

/**
 * @notice Geographic validation rule associated with a service identifier.
 */
struct ServiceLocationRule {
    bool configured;
    bool venueMatchRequired;
    bool offSiteAllowed;
}

/**
 * @notice Reward distribution configuration for a validated service action.
 */
struct ServiceRewardConfig {
    uint256 memberReward;
    uint256 venueReward;
    uint256 foundationReward;
}

/**
 * @notice Parameters submitted by the Phase 2 DAO to create a new annual or semi-annual campaign.
 */
struct CreateCampaignParams {
    CampaignCadence cadence;
    uint64 fundingStartAt;
    uint64 startAt;
    uint64 endAt;
    address disbursementAuthority;
    bool couponsAllowedWhileActive;
    bool tracksCommunityGoal;
    bool tracksDaoThresholdGoal;
    uint256 eurTarget;
    string metadataURI;
}

/**
 * @notice Campaign state combining EUR analytical accounting (Model B), ALZE usage envelope, and lifecycle bounds.
 */
struct Campaign {
    uint256 id;
    CampaignCadence cadence;
    CampaignStatus status;
    uint64 fundingStartAt;
    uint64 startAt;
    uint64 endAt;
    address disbursementAuthority;
    bool couponsAllowedWhileActive;
    bool tracksCommunityGoal;
    bool tracksDaoThresholdGoal;
    uint256 eurTarget;
    uint256 eurRaised;
    uint256 eurCampaignBudget;
    uint256 eurFoundationShare;
    uint256 eurStabilityReserve;
    uint256 eurDisbursed;
    uint256 alzeStakedTotal;
    uint256 alzeUsageBudget;
    uint256 alzeUsageDisbursed;
    uint256 startSnapshotId;
    uint256 endSnapshotId;
    string metadataURI;
}

/**
 * @notice O(1) impact metrics accumulated during a campaign.
 */
struct CampaignMetrics {
    uint256 distinctCouponBuyers;
    uint256 couponsSold;
    uint256 activatedMembersCount;
    uint256 convertedReferralsCount;
    uint256 daoReadyStructuresCount;
    uint256 educationActionsCount;
    uint256 educationHostingCount;
}

/**
 * @notice Campaign coupon series created by Admin (Phase 1) or DAO (Phase 2) as a thematic fundraising offer.
 */
struct CampaignCouponSeries {
    uint256 seriesId;
    uint256 campaignId;
    bool active;
    uint256 minEur;
    uint256 maxEur;
    uint32 maxSupply;
    uint32 mintedCount;
    string metadataURI;
}

/**
 * @notice Campaign coupon BPS split (Model B). Sum must equal 10,000 BPS.
 * @dev Default: 8,000 campaign EUR envelope / 1,000 Foundation EUR / 1,000 stability EUR + 10% ALZE staked 321d.
 */
struct CampaignSplitConfig {
    uint16 campaignShareBps;
    uint16 foundationShareBps;
    uint16 stakingShareBps;
}

/**
 * @notice EIP-712 attestation signed by the Foundation confirming fiat payment for a campaign support coupon.
 */
struct CouponPaymentAttestation {
    address buyer;
    uint256 fiatAmountEur;
    bytes32 paymentRef;
    bytes32 targetHash;
    uint256 deadline;
    uint256 nonce;
}

/**
 * @notice Snapshot of geographic attributions captured at coupon allocation for immutable corrections.
 * @dev Packed into 16 bytes inside a single EVM storage slot.
 */
struct CouponGeoAttribution {
    bytes2 ircCountryCode;
    bytes3 ircRegionCode;
    bytes3 ircSubdivisionCode;
    bytes2 iceCountryCode;
    bytes3 iceRegionCode;
    bytes3 iceSubdivisionCode;
}

/**
 * @notice Stored record for each allocated campaign support coupon enabling exact reversal/refund accounting.
 */
struct CampaignCouponRecord {
    address buyer;
    address boostTarget;
    uint256 campaignId;
    uint256 seriesId;
    uint256 fiatAmountEur;
    uint256 eurCampaignShare;
    uint256 eurFoundationShare;
    uint256 eurStabilityShare;
    uint256 stakingAlzeAmount;
    uint64 allocatedAt;
    CouponStatus status;
    bool impactCorrected;
    CouponGeoAttribution geo;
}

/**
 * @notice Time-locked collective campaign stability staking tranche held inside AlizeStaking.
 */
struct CampaignReserveLock {
    uint256 amount;
    uint64 unlockAt;
    bool released;
}

/**
 * @notice Sealed IRC/ICE report specifically attributed to a closed campaign.
 */
struct CampaignReportData {
    bool exists;
    uint64 closedAt;
    uint32 formulaVersion;
    uint256 endSnapshotId;
    uint16[6] ircWeights;
    uint16[4] iceWeights;
    uint256[6] globalIrcPillars;
    uint256[4] globalIcePillars;
}

/**
 * @notice Delegated staking position between a patron and a beneficiary.
 */
struct DelegationPosition {
    uint256 retainedAmount;
    uint256 donatedAmount;
    uint16 lastDonationShareBps;
    uint64 lockEnd;
    bool exists;
}

/**
 * @notice Impact certificate metadata linked to a treasury contribution and resilience snapshot.
 */
struct CertificateData {
    address funder;
    uint256 contributionAmount;
    uint256 snapshotId;
    uint64 issuedAt;
}

// =============================================================================
// Custom Errors — Identification & Membership Registry
// =============================================================================

/// @notice Thrown when attempting to register an address that is already registered.
/// @param account Address already present in the registry.
error AlreadyRegistered(address account);

/// @notice Thrown when querying or acting upon an unregistered address.
/// @param account Address missing from the registry.
error NotRegistered(address account);

/// @notice Thrown when an active member is required but the member is suspended.
/// @param account Suspended member address.
error MemberNotActive(address account);

/// @notice Thrown when a provided MemberType is invalid or out of range.
/// @param provided Invalid MemberType value.
error InvalidMemberType(MemberType provided);

/// @notice Thrown when a provided MemberStatus is invalid or out of range.
/// @param provided Invalid MemberStatus value.
error InvalidMemberStatus(MemberStatus provided);

/// @notice Thrown when a sponsor is self, unregistered, or inactive.
/// @param sponsor Invalid sponsor address.
error InvalidSponsor(address sponsor);

/// @notice Thrown when a sponsor has reached the maximum registrations allowed in the rolling period.
/// @param sponsor Sponsor address that reached the cap.
/// @param periodStart Timestamp of the active rolling window start.
error SponsorshipCapReached(address sponsor, uint64 periodStart);

/// @notice Thrown when fee distribution BPS do not sum to 10,000.
error InvalidFeeDistribution();

/// @notice Thrown when the attested fiat amount does not match the expected registration fee.
/// @param provided Fiat amount in the attestation.
/// @param expected Expected registration fee in EUR.
error InvalidFiatAmount(uint256 provided, uint256 expected);

/// @notice Thrown when the external oracle price is older than maxOracleStaleness.
/// @param updatedAt Timestamp when the oracle price was last updated.
/// @param maxAge Maximum allowed staleness in seconds.
error StaleOraclePrice(uint64 updatedAt, uint64 maxAge);

/// @notice Thrown when the oracle returns a non-positive price or exceeds deviation limits.
/// @param price Invalid or deviated oracle price value.
error InvalidOraclePrice(int256 price);

// =============================================================================
// Custom Errors — Native Multi-Country Geography
// =============================================================================

/// @notice Thrown when a country code is invalid, non-normalized, or not enabled.
/// @param countryCode ISO 3166-1 alpha-2 country code.
error UnsupportedCountry(bytes2 countryCode);

/// @notice Thrown when a region code is invalid, non-normalized, or not enabled for the country.
/// @param countryCode ISO 3166-1 alpha-2 country code.
/// @param regionCode Region code (e.g. 2-digit INSEE code for FR).
error UnsupportedRegion(bytes2 countryCode, bytes3 regionCode);

/// @notice Thrown when a subdivision does not match its registered parent region.
/// @param countryCode ISO 3166-1 alpha-2 country code.
/// @param regionCode Provided region code.
/// @param subdivisionCode Provided subdivision code.
error RegionSubdivisionMismatch(bytes2 countryCode, bytes3 regionCode, bytes3 subdivisionCode);

/// @notice Thrown when a subdivision code is invalid, non-normalized, or not enabled for the country.
/// @param countryCode ISO 3166-1 alpha-2 country code.
/// @param subdivisionCode ISO 3166-2 local subdivision code.
error UnsupportedSubdivision(bytes2 countryCode, bytes3 subdivisionCode);

/// @notice Thrown when an empty subdivision is provided for a country requiring subdivisions.
/// @param countryCode ISO 3166-1 alpha-2 country code.
error SubdivisionRequired(bytes2 countryCode);

/// @notice Thrown when a non-empty subdivision is provided for a country that does not accept subdivisions.
/// @param countryCode ISO 3166-1 alpha-2 country code.
/// @param subdivisionCode Unexpected subdivision code.
error UnexpectedSubdivision(bytes2 countryCode, bytes3 subdivisionCode);

/// @notice Thrown when the payment attestation locationHash does not match the declared GeoLocation.
/// @param provided Location hash inside the attestation.
/// @param expected Expected keccak256(abi.encode(countryCode, subdivisionCode)).
error InvalidLocationHash(bytes32 provided, bytes32 expected);

/// @notice Thrown when an action location fails to match the venue's registered location.
/// @param expected Expected location geoKey.
/// @param provided Provided location geoKey.
error LocationMismatch(bytes32 expected, bytes32 provided);

/// @notice Thrown when a realizationId is submitted more than once.
/// @param realizationId Duplicate realization identifier.
error RealizationAlreadyRecorded(bytes32 realizationId);

/// @notice Thrown when geographic attribution for a coupon is missing.
/// @param couponId Coupon identifier lacking attribution.
error CouponGeoAttributionMissing(bytes32 couponId);

/// @notice Thrown when a batch geographic configuration call has an invalid length (0 or > 100).
/// @param length Provided array length.
error InvalidBatchSize(uint256 length);

// =============================================================================
// Custom Errors — Wallet & Factory
// =============================================================================

/// @notice Thrown when a wallet operation is called by an address other than the wallet owner.
/// @param caller Actual caller address.
/// @param owner Expected wallet owner address.
error NotWalletOwner(address caller, address owner);

/// @notice Thrown when attempting to initialize an already initialized AlizeWallet clone.
error WalletAlreadyInitialized();

/// @notice Thrown when deterministic clone deployment fails or owner already has a wallet.
error WalletCreationFailed();

/// @notice Thrown when a transfer or payment exceeds the wallet's unlocked balance.
/// @param available Currently unlocked ALZE balance.
/// @param requested Requested transfer amount.
error InsufficientUnlockedBalance(uint256 available, uint256 requested);

/// @notice Thrown when funds are locked during probation and cannot be withdrawn.
/// @param locked Amount of ALZE currently locked.
/// @param unlockTimestamp Timestamp when the probation lock expires.
error FundsLocked(uint256 locked, uint64 unlockTimestamp);

/// @notice Thrown when a wallet attempts to approve a spender not whitelisted in WalletFactory.
/// @param spender Spender address denied by whitelist.
error SpenderNotWhitelisted(address spender);

// =============================================================================
// Custom Errors — Membership Card & Impact Certificate
// =============================================================================

/// @notice Thrown on any attempt to transfer a Soulbound Token between non-zero addresses.
error SoulboundTokenNonTransferable();

/// @notice Thrown when attempting to issue a second MembershipCard to an address that already holds one.
/// @param holder Member address that already owns a card.
error CardAlreadyIssued(address holder);

/// @notice Thrown when querying or validating a non-existent card tokenId.
/// @param tokenId Invalid card token identifier.
error InvalidCardId(uint256 tokenId);

/// @notice Thrown when querying an unknown or future snapshot identifier.
/// @param snapshotId Invalid snapshot identifier.
error InvalidSnapshotId(uint256 snapshotId);

/// @notice Thrown when an impact certificate's contribution amount does not match Treasury records.
/// @param funder Funder address.
/// @param declared Amount declared for minting.
/// @param recorded Cumulative contribution recorded in AlizeTreasury.
error ContributionMismatch(address funder, uint256 declared, uint256 recorded);

// =============================================================================
// Custom Errors — Staking
// =============================================================================

/// @notice Thrown when unstaking more than the caller's own staked balance.
/// @param staked Available own staked balance.
/// @param requested Requested unstake amount.
error InsufficientStakedBalance(uint256 staked, uint256 requested);

/// @notice Thrown when configured reward distributions or reserve transfers exceed available reserve.
/// @param available Available reserve balance.
/// @param requested Required or requested amount.
error InsufficientRewardReserve(uint256 available, uint256 requested);

/// @notice Thrown when an invalid reward rate or duration is supplied.
error InvalidRewardRate();

/// @notice Thrown when stakeFrom is called by an address that does not own the payer AlizeWallet.
/// @param caller Calling EOA address.
/// @param payer AlizeWallet address.
error NotWalletOwnerForStakeFrom(address caller, address payer);

// =============================================================================
// Custom Errors — Delegated Support (Soutien)
// =============================================================================

/// @notice Thrown when attempting free soutien toward a MemberType not enabled in sponsorableTypes.
/// @param provided MemberType of the target beneficiary.
error MemberTypeNotSponsorable(MemberType provided);

/// @notice Thrown when attempting membership boost toward a MemberType not enabled in boostableTypes.
/// @param provided MemberType of the boost beneficiary.
error MemberTypeNotBoostable(MemberType provided);

/// @notice Thrown when attempting a coupon toward a MemberType not enabled in couponTargetTypes.
/// @param provided MemberType of the coupon target.
error MemberTypeNotCouponTarget(MemberType provided);

/// @notice Thrown when a soutien beneficiary is invalid (self, unregistered, or inactive).
/// @param beneficiary Invalid beneficiary address.
error InvalidSoutienBeneficiary(address beneficiary);

/// @notice Thrown when donationShareBps exceeds 10,000 BPS.
/// @param provided Provided basis points value.
error InvalidDonationShareBps(uint16 provided);

/// @notice Thrown when a free soutien deposit is strictly below minSoutienAmount.
/// @param provided Provided deposit amount.
/// @param minimum Configured minimum soutien amount.
error SoutienBelowMinimum(uint256 provided, uint256 minimum);

/// @notice Thrown when attempting to reclaim delegated soutien before lockEnd.
/// @param lockEnd Timestamp when the delegation unlocks.
/// @param currentTimestamp Current block timestamp.
error SoutienStillLocked(uint64 lockEnd, uint64 currentTimestamp);

/// @notice Thrown when reclaiming more than the patron's retained delegated balance.
/// @param available Retained balance available to reclaim.
/// @param requested Requested reclaim amount.
error InsufficientSoutienBalance(uint256 available, uint256 requested);

// =============================================================================
// Custom Errors — Support Coupons
// =============================================================================

/// @notice Thrown when a coupon target is invalid (zero address, self-support, or project owner buying own project).
/// @param target Invalid target address.
error InvalidCouponTarget(address target);

/// @notice Thrown when buying a coupon for a project that is not open or has expired.
/// @param projectId Project identifier.
error CouponProjectNotOpen(bytes32 projectId);

/// @notice Thrown when querying or acting on a non-existent coupon project or coupon record.
/// @param projectId Project or coupon identifier.
error CouponProjectNotFound(bytes32 projectId);

/// @notice Thrown when attempting to register a projectId that already exists.
/// @param projectId Duplicate project identifier.
error CouponProjectAlreadyExists(bytes32 projectId);

/// @notice Thrown when a coupon fiat amount is outside configured [min, max] bounds.
/// @param provided Provided fiat amount.
/// @param minimum Minimum allowed fiat amount.
/// @param maximum Maximum allowed fiat amount.
error CouponAmountOutOfBounds(uint256 provided, uint256 minimum, uint256 maximum);

/// @notice Thrown when a buyer or target reaches its periodic coupon cap.
/// @param account Buyer or target account that hit a cap.
/// @param target Target address associated with the cap check.
/// @param periodStart Start timestamp of the active rolling window.
error CouponCapReached(address account, address target, uint64 periodStart);

/// @notice Thrown when coupon fee distribution BPS do not sum to 10,000.
error InvalidCouponDistribution();

/// @notice Thrown when a coupon payment reference has already been processed.
/// @param paymentRef Duplicate payment reference.
error CouponPaymentAlreadyProcessed(bytes32 paymentRef);

/// @notice Thrown when attempting to release or refund project escrow in an invalid state.
/// @param projectId Project identifier.
error CouponEscrowNotReleasable(bytes32 projectId);

/// @notice Thrown when attempting to purchase a coupon while support coupons are paused or disabled.
error SupportCouponsPaused();

/// @notice Thrown when attempting to refund/cancel a coupon whose impact was already corrected.
/// @param couponId Coupon identifier.
error CouponAlreadyCorrected(bytes32 couponId);

/// @notice Thrown when attempting to refund a canceled project escrow while uncorrected coupons remain.
/// @param projectId Project identifier.
/// @param remainingUncorrected Number of active coupons not yet corrected.
error ProjectHasUncorrectedCoupons(bytes32 projectId, uint256 remainingUncorrected);

// =============================================================================
// Custom Errors — Campaigns & Campaign Support Coupons
// =============================================================================

/// @notice Thrown when querying or acting on a non-existent campaign.
/// @param campaignId Invalid campaign identifier.
error CampaignNotFound(uint256 campaignId);

/// @notice Thrown when a campaign operation is invalid for the campaign's current lifecycle status.
/// @param campaignId Campaign identifier.
/// @param current Current CampaignStatus.
/// @param expected Expected CampaignStatus.
error InvalidCampaignState(uint256 campaignId, CampaignStatus current, CampaignStatus expected);

/// @notice Thrown when campaign cadence or timestamps (fundingStartAt, startAt, endAt) are invalid.
/// @param fundingStartAt Proposed funding start timestamp.
/// @param startAt Proposed activation timestamp.
/// @param endAt Proposed end timestamp.
error InvalidCampaignSchedule(uint64 fundingStartAt, uint64 startAt, uint64 endAt);

/// @notice Thrown when trying to activate a campaign while another campaign is still active.
/// @param activeCampaignId Currently active campaign identifier.
error ActiveCampaignAlreadyExists(uint256 activeCampaignId);

/// @notice Thrown when grantDaoTimelock is called after the Phase 2 DAO Timelock was already wired.
/// @param timelock Already configured Timelock address.
error DaoTimelockAlreadyConfigured(address timelock);

/// @notice Thrown when a campaign disbursement exceeds its isolated remaining EUR or ALZE budget.
/// @param campaignId Campaign identifier.
/// @param available Remaining available amount.
/// @param requested Requested disbursement amount.
error CampaignBudgetInsufficient(uint256 campaignId, uint256 available, uint256 requested);

/// @notice Thrown when querying or purchasing from a non-existent coupon series.
/// @param seriesId Invalid series identifier.
error CouponSeriesNotFound(uint256 seriesId);

/// @notice Thrown when purchasing from an inactive coupon series.
/// @param seriesId Inactive series identifier.
error CouponSeriesNotActive(uint256 seriesId);

/// @notice Thrown when a coupon series has reached its maximum configured supply.
/// @param seriesId Series identifier.
/// @param maxSupply Configured maximum supply.
error CouponSeriesSoldOut(uint256 seriesId, uint32 maxSupply);

/// @notice Thrown when buying a coupon for a campaign that is not currently open to coupons.
/// @param campaignId Campaign identifier.
error CampaignCouponsNotOpen(uint256 campaignId);

/// @notice Thrown when attempting to release a collective campaign staking tranche before maturity.
/// @param campaignId Campaign identifier.
/// @param unlockAt Unlock timestamp.
/// @param currentTimestamp Current block timestamp.
error CampaignReserveStillLocked(uint256 campaignId, uint64 unlockAt, uint64 currentTimestamp);

/// @notice Thrown when a campaign hosting actionId is submitted more than once.
/// @param actionId Duplicate hosting action identifier.
error CampaignActionAlreadyRecorded(bytes32 actionId);

// =============================================================================
// Custom Errors — Treasury & Budgets
// =============================================================================

/// @notice Thrown when a budget disbursement exceeds the remaining allocated budget.
/// @param budgetKey Budget envelope identifier.
/// @param requested Requested ALZE amount.
/// @param remaining Remaining ALZE amount in the budget.
error BudgetExceeded(bytes32 budgetKey, uint256 requested, uint256 remaining);

/// @notice Thrown when a budget disbursement occurs outside its active [periodStart, periodEnd] window.
/// @param budgetKey Budget envelope identifier.
/// @param periodEnd Configured end timestamp of the budget period.
error BudgetPeriodExpired(bytes32 budgetKey, uint64 periodEnd);

/// @notice Thrown when configuring a budget with periodStart >= periodEnd.
/// @param periodStart Proposed period start timestamp.
/// @param periodEnd Proposed period end timestamp.
error InvalidBudgetPeriod(uint64 periodStart, uint64 periodEnd);

// =============================================================================
// Custom Errors — Security, Access & Resilience
// =============================================================================

/// @notice Thrown when a caller lacks the required role or authorization.
/// @param caller Unauthorized caller address.
error UnauthorizedCaller(address caller);

/// @notice Thrown when a zero address is passed where a non-zero address is required.
error ZeroAddressNotAllowed();

/// @notice Thrown when a zero amount is passed where a positive amount is required.
error ZeroAmountNotAllowed();

/// @notice Thrown when a signed request or attestation is submitted after its deadline.
/// @param deadline Expiration timestamp.
/// @param currentTimestamp Current block timestamp.
error DeadlineExpired(uint256 deadline, uint256 currentTimestamp);

/// @notice Thrown when a signer's nonce has already been consumed.
/// @param signer Signer address.
/// @param nonce Already consumed nonce.
error NonceAlreadyUsed(address signer, uint256 nonce);

/// @notice Thrown when an EIP-712 or ERC-1271 signature verification fails.
error InvalidSignature();

/// @notice Thrown when IRC or ICE pillar weights do not sum to 10,000 BPS.
error InvalidPillarWeights();
