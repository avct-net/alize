// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {
    Campaign,
    CampaignCadence,
    CampaignMetrics,
    CampaignReportData,
    CampaignStatus,
    CreateCampaignParams
} from "../types/AlizeTypes.sol";

/**
 * @title ICampaign
 * @author Alize Chain
 * @notice Interface for CampaignManager managing annual/semi-annual awareness and behavior-change campaigns,
 *         Genesis Phase 1 campaign injection, DAO-gated creation, Model B EUR/ALZE accounting, and O(1) metrics.
 */
interface ICampaign {
    /**
     * @notice Emitted once when the Phase 2 DAO Timelock is granted `DAO_ROLE`.
     * @param timelock Phase 2 Timelock controller address.
     */
    event DaoTimelockConfigured(address indexed timelock);

    /**
     * @notice Emitted when a campaign is created (Genesis #1 at deployment, or #2+ by `DAO_ROLE`).
     * @param campaignId Unique campaign identifier.
     * @param cadence Campaign cadence (GENESIS, SEMI_ANNUAL, ANNUAL).
     * @param status Initial status (FUNDING or ACTIVE).
     * @param fundingStartAt Funding start timestamp.
     * @param startAt Execution start timestamp.
     * @param endAt Execution end timestamp (0 for open-ended GENESIS).
     * @param disbursementAuthority Address authorized to execute disbursements for this campaign.
     * @param metadataURI Off-chain JSON/IPFS URI describing theme, messages, audience, and actions.
     */
    event CampaignCreated(
        uint256 indexed campaignId,
        CampaignCadence cadence,
        CampaignStatus status,
        uint64 fundingStartAt,
        uint64 startAt,
        uint64 endAt,
        address indexed disbursementAuthority,
        string metadataURI
    );

    /**
     * @notice Emitted when a funded campaign transitions from FUNDING to ACTIVE.
     * @param campaignId Campaign identifier.
     * @param startSnapshotId Active ResilienceIndex period identifier at launch.
     */
    event CampaignActivated(uint256 indexed campaignId, uint256 startSnapshotId);

    /**
     * @notice Emitted when an active campaign is closed and its dedicated IRC/ICE report is sealed.
     * @param campaignId Campaign identifier.
     * @param endSnapshotId Sealed ResilienceIndex snapshot identifier at closure.
     */
    event CampaignClosed(uint256 indexed campaignId, uint256 endSnapshotId);

    /**
     * @notice Emitted when a serviceId is enabled or disabled as a labeled educational/awareness action for a campaign.
     * @param campaignId Campaign identifier.
     * @param serviceId ActionValidator service category identifier.
     * @param enabled Whether the serviceId belongs to the campaign.
     */
    event CampaignServiceUpdated(uint256 indexed campaignId, uint256 indexed serviceId, bool enabled);

    /**
     * @notice Emitted when a campaign coupon purchase updates EUR analytical accounting and 10% ALZE staking totals.
     * @param campaignId Campaign identifier.
     * @param buyer Active member buyer address.
     * @param fiatAmountEur Total attested EUR amount.
     * @param eurCampaignShare 80% campaign EUR budget share.
     * @param eurFoundationShare 10% Foundation EUR share.
     * @param eurStabilityShare 10% Foundation stability reserve EUR share.
     * @param stakingAlzeAmount 10% ALZE staked (boost target or collective reserve).
     */
    event CampaignCouponAccounted(
        uint256 indexed campaignId,
        address indexed buyer,
        uint256 fiatAmountEur,
        uint256 eurCampaignShare,
        uint256 eurFoundationShare,
        uint256 eurStabilityShare,
        uint256 stakingAlzeAmount
    );

    /**
     * @notice Emitted when an off-chain EUR disbursement from a campaign's 80% budget is recorded on-chain.
     * @param campaignId Campaign identifier.
     * @param recipient Receiving member or external provider address.
     * @param actionRef Action or project reference hash.
     * @param eurAmount EUR amount disbursed (18 decimals).
     * @param isExternalProvider True if recipient is an external provider rather than an Alize member.
     * @param justificationURI Off-chain justification / invoice / report URI.
     */
    event CampaignEurDisbursed(
        uint256 indexed campaignId,
        address indexed recipient,
        bytes32 indexed actionRef,
        uint256 eurAmount,
        bool isExternalProvider,
        string justificationURI
    );

    /**
     * @notice Emitted when a campaign's on-chain ALZE usage envelope is funded from AlizeTreasury.
     * @param campaignId Campaign identifier.
     * @param amount ALZE amount allocated.
     */
    event CampaignAlzeUsageFunded(uint256 indexed campaignId, uint256 amount);

    /**
     * @notice Emitted when ALZE from a campaign's usage envelope trickles to a member wallet or ActionValidator reserve.
     * @param campaignId Campaign identifier.
     * @param recipient Receiving member or ActionValidator address.
     * @param actionRef Action or project reference hash.
     * @param amount ALZE amount transferred.
     * @param isServiceReserve True if routed to ActionValidator reward reserve.
     * @param justificationURI Off-chain justification URI.
     */
    event CampaignAlzeDisbursed(
        uint256 indexed campaignId,
        address indexed recipient,
        bytes32 indexed actionRef,
        uint256 amount,
        bool isServiceReserve,
        string justificationURI
    );

    /**
     * @notice Emitted when remaining ALZE usage budget of a closed campaign is returned to Treasury or rolled over.
     * @param closedCampaignId Closed source campaign identifier.
     * @param targetCampaignId Destination campaign identifier (0 if returned to Treasury).
     * @param amount ALZE amount settled.
     * @param returnedToTreasury True if sent back to AlizeTreasury.
     */
    event CampaignRemainderSettled(
        uint256 indexed closedCampaignId,
        uint256 indexed targetCampaignId,
        uint256 amount,
        bool returnedToTreasury
    );

    /**
     * @notice Emitted when a target structure ({4, 7, 10, 11}) reaches the Phase 2 DAO staking threshold during a campaign.
     * @param campaignId Campaign identifier.
     * @param structure Member structure address.
     */
    event CampaignDaoThresholdCredited(uint256 indexed campaignId, address indexed structure);

    /**
     * @notice Emitted when a dedicated IRC/ICE report is sealed for a closed campaign.
     */
    event CampaignReportSealed(
        uint256 indexed campaignId,
        uint256 indexed endSnapshotId,
        uint64 closedAt,
        uint32 formulaVersion
    );

    /**
     * @notice One-shot configuration granting `DAO_ROLE` to the Phase 2 Timelock controller.
     * @param timelock Phase 2 Timelock address.
     */
    function grantDaoTimelock(address timelock) external;

    /**
     * @notice Creates a new annual or semi-annual campaign. Strictly restricted to `DAO_ROLE`.
     * @param params Campaign definition parameters.
     * @return campaignId Newly created campaign identifier.
     */
    function createCampaign(CreateCampaignParams calldata params) external returns (uint256 campaignId);

    /**
     * @notice Creates a parallel, open-ended permanent fund (`PERMANENT_FUND`, e.g. legal aid) for standalone
     *         coupon series without altering `activeCampaignId` or primary campaign community/DAO metrics.
     * @dev Option A governance: callable by `DEFAULT_ADMIN_ROLE` only while `daoTimelock == address(0)` (Phase 1),
     *      then strictly restricted to `DAO_ROLE` once Phase 2 DAO Timelock is configured.
     * @param disbursementAuthority Address authorized to manage coupon series and EUR/ALZE disbursements (defaults to caller).
     * @param eurTarget Optional indicative EUR target (0 for open-ended).
     * @param metadataURI Off-chain JSON/IPFS URI describing the permanent fund.
     * @return fundId Newly created permanent fund identifier.
     */
    function createPermanentFund(
        address disbursementAuthority,
        uint256 eurTarget,
        string calldata metadataURI
    ) external returns (uint256 fundId);

    /**
     * @notice Returns the total number of campaigns and permanent funds created (IDs 1..totalCampaigns()).
     */
    function totalCampaigns() external view returns (uint256);

    /**
     * @notice Transitions a FUNDING campaign to ACTIVE once `startAt` is reached and no other campaign is active.
     * @param campaignId Campaign identifier.
     */
    function activateCampaign(uint256 campaignId) external;

    /**
     * @notice Closes an active campaign and seals its dedicated IRC/ICE report in ResilienceIndex.
     * @param campaignId Campaign identifier.
     */
    function closeCampaign(uint256 campaignId) external;

    /**
     * @notice Labels or unlabels an ActionValidator serviceId as part of a campaign.
     * @param campaignId Campaign identifier.
     * @param serviceId Service identifier (e.g., 10=Workshop, 11=Conference, 12=Web3 Game).
     * @param enabled Whether enabled for this campaign.
     */
    function setCampaignService(uint256 campaignId, uint256 serviceId, bool enabled) external;

    /**
     * @notice Records EUR shares and 10% ALZE staking totals from a verified coupon purchase. Restricted to COUPON_ROLE.
     */
    function recordCouponEurAllocation(
        uint256 campaignId,
        address buyer,
        uint256 fiatAmountEur,
        uint256 eurCampaignShare,
        uint256 eurFoundationShare,
        uint256 eurStabilityShare,
        uint256 stakingAlzeAmount
    ) external;

    /**
     * @notice Reverses EUR accounting for a refunded/canceled campaign coupon. Restricted to COUPON_ROLE.
     */
    function reverseCouponEurAllocation(
        uint256 campaignId,
        uint256 fiatAmountEur,
        uint256 eurCampaignShare,
        uint256 eurFoundationShare,
        uint256 eurStabilityShare
    ) external;

    /**
     * @notice Records an audited off-chain EUR disbursement from a campaign's 80% budget.
     */
    function recordEurDisbursement(
        uint256 campaignId,
        address recipient,
        bytes32 actionRef,
        uint256 eurAmount,
        bool isExternalProvider,
        string calldata justificationURI
    ) external;

    /**
     * @notice Funds a campaign's isolated ALZE usage envelope from AlizeTreasury (CAMPAIGN_BUDGET).
     */
    function fundCampaignAlzeUsage(uint256 campaignId, uint256 amount) external;

    /**
     * @notice Disburses ALZE from a campaign's isolated usage envelope to an active member wallet or ActionValidator reserve.
     */
    function disburseCampaignAlze(
        uint256 campaignId,
        address recipient,
        bytes32 actionRef,
        uint256 amount,
        bool isServiceReserve,
        string calldata justificationURI
    ) external;

    /**
     * @notice Settles unused ALZE usage budget of a closed campaign (return to Treasury or rollover to next campaign).
     */
    function handleCampaignRemainder(
        uint256 closedCampaignId,
        uint256 targetCampaignId,
        bool returnToTreasury
    ) external;

    /**
     * @notice O(1) hook called by ResilienceIndex when a member completes their first validated activity.
     */
    function onMemberFirstActivity(uint256 campaignId, bool convertedReferral) external;

    /**
     * @notice O(1) hook called by ResilienceIndex when a target structure reaches the Phase 2 DAO staking threshold.
     * @return newlyCredited True only the first time `structure` reaches the threshold in `campaignId`.
     */
    function onDaoThresholdReached(uint256 campaignId, address structure) external returns (bool newlyCredited);

    /**
     * @notice O(1) hook called by ResilienceIndex when a participant completes a labeled campaign educational action.
     */
    function onEducationAction(uint256 campaignId) external;

    /**
     * @notice O(1) hook called by ResilienceIndex when an organizer/host delivers a campaign workshop/conference/game.
     */
    function onEducationHosting(uint256 campaignId) external;

    /**
     * @notice O(1) hook called by ResilienceIndex to accumulate or reverse campaign-specific IRC/ICE pillar deltas.
     */
    function recordCampaignPillarDelta(
        uint256 campaignId,
        bool isIrc,
        bool isAdd,
        bytes32 geoKey,
        bytes32 regionKey,
        bytes32 countryKey,
        uint256 pillar,
        uint256 delta
    ) external;

    /**
     * @notice Returns the currently active campaign identifier (0 if none).
     */
    function activeCampaignId() external view returns (uint256);

    /**
     * @notice Returns the configured Phase 2 DAO Timelock address (address(0) before Phase 2 handover).
     */
    function daoTimelock() external view returns (address);

    /**
     * @notice Returns full campaign state for `campaignId`.
     */
    function getCampaign(uint256 campaignId) external view returns (Campaign memory);

    /**
     * @notice Returns O(1) metrics for `campaignId`.
     */
    function getCampaignMetrics(uint256 campaignId) external view returns (CampaignMetrics memory);

    /**
     * @notice Returns whether `campaignId` currently accepts campaign coupon purchases.
     */
    function isOpenForCoupons(uint256 campaignId) external view returns (bool);

    /**
     * @notice Returns whether `serviceId` is labeled for `campaignId`.
     */
    function isCampaignService(uint256 campaignId, uint256 serviceId) external view returns (bool);

    /**
     * @notice Returns whether `structure` has already been credited for reaching the DAO threshold in `campaignId`.
     */
    function hasReachedDaoThreshold(uint256 campaignId, address structure) external view returns (bool);

    /**
     * @notice Returns whether `caller` is authorized to configure coupon series or services for `campaignId`.
     */
    function isCampaignAuthority(uint256 campaignId, address caller) external view returns (bool);

    /**
     * @notice Returns sealed dedicated IRC/ICE report for a closed campaign.
     */
    function getCampaignReport(uint256 campaignId) external view returns (CampaignReportData memory);

    /**
     * @notice Returns dedicated global IRC score generated during `campaignId` (in BPS).
     */
    function getCampaignIrcScore(uint256 campaignId) external view returns (uint256);

    /**
     * @notice Returns dedicated global ICE score generated during `campaignId` (in BPS).
     */
    function getCampaignIceScore(uint256 campaignId) external view returns (uint256);

    /**
     * @notice Returns dedicated territorial IRC pillars generated during `campaignId`.
     */
    function getCampaignIrcGeoPillars(
        uint256 campaignId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256[6] memory);

    /**
     * @notice Returns dedicated territorial ICE pillars generated during `campaignId`.
     */
    function getCampaignIceGeoPillars(
        uint256 campaignId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256[4] memory);

    /**
     * @notice Returns dedicated territorial IRC score for `campaignId` (in BPS).
     */
    function getCampaignIrcGeoScore(
        uint256 campaignId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256);

    /**
     * @notice Returns dedicated territorial ICE score for `campaignId` (in BPS).
     */
    function getCampaignIceGeoScore(
        uint256 campaignId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256);

    /**
     * @notice Returns dedicated regional IRC score for `campaignId` (in BPS).
     */
    function getCampaignIrcRegionScore(
        uint256 campaignId,
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256);

    /**
     * @notice Returns dedicated regional ICE score for `campaignId` (in BPS).
     */
    function getCampaignIceRegionScore(
        uint256 campaignId,
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256);

    /**
     * @notice Returns dedicated national IRC score for `campaignId` (in BPS).
     */
    function getCampaignIrcCountryScore(uint256 campaignId, bytes2 countryCode) external view returns (uint256);

    /**
     * @notice Returns dedicated national ICE score for `campaignId` (in BPS).
     */
    function getCampaignIceCountryScore(uint256 campaignId, bytes2 countryCode) external view returns (uint256);
}
