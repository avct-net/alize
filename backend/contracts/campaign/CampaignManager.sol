// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ICampaign} from "../interfaces/ICampaign.sol";
import {IAlizeTreasury} from "../interfaces/IAlizeTreasury.sol";
import {IMembershipRegistry} from "../interfaces/IMembershipRegistry.sol";
import {IResilience} from "../interfaces/IResilience.sol";
import {
    Campaign,
    CampaignCadence,
    CampaignMetrics,
    CampaignReportData,
    CampaignStatus,
    CreateCampaignParams,
    BPS_DENOMINATOR,
    COUPON_ROLE,
    DAO_ROLE,
    RECORDER_ROLE,
    UnauthorizedCaller,
    ZeroAddressNotAllowed,
    ZeroAmountNotAllowed,
    MemberNotActive,
    CampaignNotFound,
    InvalidCampaignState,
    InvalidCampaignSchedule,
    ActiveCampaignAlreadyExists,
    DaoTimelockAlreadyConfigured,
    CampaignBudgetInsufficient
} from "../types/AlizeTypes.sol";

/**
 * @title CampaignManager
 * @author Alize Chain
 * @notice Manages annual and semi-annual coordinated awareness and behavior-change campaigns.
 * @dev Campaign #1 (GENESIS) is injected in the constructor and remains open-ended (`endAt == 0`)
 *      until the Phase 2 DAO (`DAO_ROLE`) closes it and votes Campaign #2+.
 *      `createCampaign` is strictly gated by `DAO_ROLE`; `ADMIN_MULTISIG` never holds `DAO_ROLE`.
 *      Implements Model B accounting: 80% EUR campaign envelope tracked on-chain + isolated ALZE usage
 *      envelope for workshops, Web3 educational game rewards, and member/project grants.
 */
contract CampaignManager is AccessControl, ReentrancyGuard, ICampaign {
    using SafeERC20 for IERC20;

    /// @notice ALZE token contract.
    IERC20 public immutable alzeToken;

    /// @notice AlizeTreasury contract supplying isolated ALZE usage budgets.
    IAlizeTreasury public immutable treasury;

    /// @notice MembershipRegistry validating active member recipients and wallet addresses.
    IMembershipRegistry public immutable membershipRegistry;

    /// @notice ResilienceIndex sealing dedicated campaign IRC/ICE reports.
    IResilience public immutable resilienceIndex;

    /// @notice ActionValidator contract eligible to receive campaign ALZE service reward top-ups.
    address public immutable actionValidator;

    /// @notice Currently active campaign identifier (1 immediately after deployment, 0 between campaigns).
    uint256 public override activeCampaignId;

    /// @notice Phase 2 DAO Timelock address granted `DAO_ROLE` via one-shot handover.
    address public override daoTimelock;

    /// @dev Incremental campaign identifier counter (starts at 2 after Genesis Campaign #1).
    uint256 private _nextCampaignId = 2;

    /// @dev Campaigns indexed by campaignId.
    mapping(uint256 campaignId => Campaign) private _campaigns;

    /// @dev O(1) impact metrics indexed by campaignId.
    mapping(uint256 campaignId => CampaignMetrics) private _metrics;

    /// @dev Labeled ActionValidator serviceIds per campaign.
    mapping(uint256 campaignId => mapping(uint256 serviceId => bool)) private _campaignServices;

    /// @dev Distinct coupon buyer tracking per campaign.
    mapping(uint256 campaignId => mapping(address buyer => bool)) private _hasBoughtCoupon;

    /// @dev One-shot DAO threshold credit guard per (campaignId, structure).
    mapping(uint256 campaignId => mapping(address structure => bool)) private _daoThresholdCredited;

    /// @dev Campaign-scoped IRC and ICE accumulators (global, geo, region, country) in O(1).
    mapping(uint256 campaignId => uint256[6]) private _campaignGlobalIrcPillars;
    mapping(uint256 campaignId => uint256[4]) private _campaignGlobalIcePillars;
    mapping(uint256 campaignId => mapping(bytes32 geoKey => uint256[6])) private _campaignGeoIrcPillars;
    mapping(uint256 campaignId => mapping(bytes32 geoKey => uint256[4])) private _campaignGeoIcePillars;
    mapping(uint256 campaignId => mapping(bytes32 regionKey => uint256[6])) private _campaignRegionIrcPillars;
    mapping(uint256 campaignId => mapping(bytes32 regionKey => uint256[4])) private _campaignRegionIcePillars;
    mapping(uint256 campaignId => mapping(bytes32 countryKey => uint256[6])) private _campaignCountryIrcPillars;
    mapping(uint256 campaignId => mapping(bytes32 countryKey => uint256[4])) private _campaignCountryIcePillars;

    /// @dev Sealed dedicated campaign IRC/ICE reports indexed by campaignId.
    mapping(uint256 campaignId => CampaignReportData) private _campaignReports;

    /**
     * @notice Deploys CampaignManager and automatically injects Genesis Campaign #1 (Phase 1).
     * @param alzeToken_ ALZE token address.
     * @param treasury_ AlizeTreasury address.
     * @param membershipRegistry_ MembershipRegistry address.
     * @param resilienceIndex_ ResilienceIndex address.
     * @param actionValidator_ ActionValidator address.
     * @param admin Interim Phase 1 multisig (`DEFAULT_ADMIN_ROLE` and Campaign #1 `disbursementAuthority`).
     * @param genesisMetadataURI Off-chain metadata URI for Genesis Campaign #1.
     */
    constructor(
        address alzeToken_,
        address treasury_,
        address membershipRegistry_,
        address resilienceIndex_,
        address actionValidator_,
        address admin,
        string memory genesisMetadataURI
    ) {
        if (
            alzeToken_ == address(0) ||
            treasury_ == address(0) ||
            membershipRegistry_ == address(0) ||
            resilienceIndex_ == address(0) ||
            actionValidator_ == address(0) ||
            admin == address(0)
        ) {
            revert ZeroAddressNotAllowed();
        }

        alzeToken = IERC20(alzeToken_);
        treasury = IAlizeTreasury(treasury_);
        membershipRegistry = IMembershipRegistry(membershipRegistry_);
        resilienceIndex = IResilience(resilienceIndex_);
        actionValidator = actionValidator_;

        _grantRole(DEFAULT_ADMIN_ROLE, admin);

        // Inject Genesis Campaign #1 directly in ACTIVE status (open-ended until Phase 2 DAO handover)
        uint64 nowTs = uint64(block.timestamp);
        _campaigns[1] = Campaign({
            id: 1,
            cadence: CampaignCadence.GENESIS,
            status: CampaignStatus.ACTIVE,
            fundingStartAt: nowTs,
            startAt: nowTs,
            endAt: 0,
            disbursementAuthority: admin,
            couponsAllowedWhileActive: true,
            tracksCommunityGoal: true,
            tracksDaoThresholdGoal: true,
            eurTarget: 0,
            eurRaised: 0,
            eurCampaignBudget: 0,
            eurFoundationShare: 0,
            eurStabilityReserve: 0,
            eurDisbursed: 0,
            alzeStakedTotal: 0,
            alzeUsageBudget: 0,
            alzeUsageDisbursed: 0,
            startSnapshotId: resilienceIndex.getCurrentPeriodId(),
            endSnapshotId: 0,
            metadataURI: genesisMetadataURI
        });
        activeCampaignId = 1;

        emit CampaignCreated(
            1,
            CampaignCadence.GENESIS,
            CampaignStatus.ACTIVE,
            nowTs,
            nowTs,
            0,
            admin,
            genesisMetadataURI
        );
        emit CampaignActivated(1, _campaigns[1].startSnapshotId);
    }

    /**
     * @inheritdoc ICampaign
     */
    function grantDaoTimelock(address timelock) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (timelock == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (daoTimelock != address(0)) {
            revert DaoTimelockAlreadyConfigured(daoTimelock);
        }
        daoTimelock = timelock;
        _grantRole(DAO_ROLE, timelock);
        emit DaoTimelockConfigured(timelock);
    }

    /**
     * @inheritdoc ICampaign
     */
    function createCampaign(
        CreateCampaignParams calldata params
    ) external onlyRole(DAO_ROLE) returns (uint256 campaignId) {
        if (params.cadence == CampaignCadence.GENESIS || params.cadence == CampaignCadence.PERMANENT_FUND) {
            revert InvalidCampaignSchedule(params.fundingStartAt, params.startAt, params.endAt);
        }
        if (params.fundingStartAt > params.startAt || params.endAt <= params.startAt) {
            revert InvalidCampaignSchedule(params.fundingStartAt, params.startAt, params.endAt);
        }

        address authority = params.disbursementAuthority == address(0) ? msg.sender : params.disbursementAuthority;
        bool startsNow = params.startAt <= block.timestamp;
        if (startsNow && activeCampaignId != 0) {
            revert ActiveCampaignAlreadyExists(activeCampaignId);
        }

        campaignId = _nextCampaignId++;
        CampaignStatus initialStatus = startsNow ? CampaignStatus.ACTIVE : CampaignStatus.FUNDING;
        uint256 startSnap = startsNow ? resilienceIndex.getCurrentPeriodId() : 0;

        _campaigns[campaignId] = Campaign({
            id: campaignId,
            cadence: params.cadence,
            status: initialStatus,
            fundingStartAt: params.fundingStartAt,
            startAt: params.startAt,
            endAt: params.endAt,
            disbursementAuthority: authority,
            couponsAllowedWhileActive: params.couponsAllowedWhileActive,
            tracksCommunityGoal: params.tracksCommunityGoal,
            tracksDaoThresholdGoal: params.tracksDaoThresholdGoal,
            eurTarget: params.eurTarget,
            eurRaised: 0,
            eurCampaignBudget: 0,
            eurFoundationShare: 0,
            eurStabilityReserve: 0,
            eurDisbursed: 0,
            alzeStakedTotal: 0,
            alzeUsageBudget: 0,
            alzeUsageDisbursed: 0,
            startSnapshotId: startSnap,
            endSnapshotId: 0,
            metadataURI: params.metadataURI
        });

        emit CampaignCreated(
            campaignId,
            params.cadence,
            initialStatus,
            params.fundingStartAt,
            params.startAt,
            params.endAt,
            authority,
            params.metadataURI
        );

        if (startsNow) {
            activeCampaignId = campaignId;
            emit CampaignActivated(campaignId, startSnap);
        }
    }

    /**
     * @inheritdoc ICampaign
     */
    function createPermanentFund(
        address disbursementAuthority,
        uint256 eurTarget,
        string calldata metadataURI
    ) external returns (uint256 fundId) {
        bool isDao = hasRole(DAO_ROLE, msg.sender);
        bool isPhase1Admin = daoTimelock == address(0) && hasRole(DEFAULT_ADMIN_ROLE, msg.sender);
        if (!isDao && !isPhase1Admin) {
            revert UnauthorizedCaller(msg.sender);
        }

        fundId = _nextCampaignId++;
        uint64 nowTs = uint64(block.timestamp);
        address authority = disbursementAuthority == address(0) ? msg.sender : disbursementAuthority;
        uint256 startSnap = resilienceIndex.getCurrentPeriodId();

        _campaigns[fundId] = Campaign({
            id: fundId,
            cadence: CampaignCadence.PERMANENT_FUND,
            status: CampaignStatus.ACTIVE,
            fundingStartAt: nowTs,
            startAt: nowTs,
            endAt: 0,
            disbursementAuthority: authority,
            couponsAllowedWhileActive: true,
            tracksCommunityGoal: false,
            tracksDaoThresholdGoal: false,
            eurTarget: eurTarget,
            eurRaised: 0,
            eurCampaignBudget: 0,
            eurFoundationShare: 0,
            eurStabilityReserve: 0,
            eurDisbursed: 0,
            alzeStakedTotal: 0,
            alzeUsageBudget: 0,
            alzeUsageDisbursed: 0,
            startSnapshotId: startSnap,
            endSnapshotId: 0,
            metadataURI: metadataURI
        });

        emit CampaignCreated(
            fundId,
            CampaignCadence.PERMANENT_FUND,
            CampaignStatus.ACTIVE,
            nowTs,
            nowTs,
            0,
            authority,
            metadataURI
        );
        emit CampaignActivated(fundId, startSnap);
    }

    /**
     * @inheritdoc ICampaign
     */
    function totalCampaigns() external view returns (uint256) {
        return _nextCampaignId - 1;
    }

    /**
     * @inheritdoc ICampaign
     */
    function activateCampaign(uint256 campaignId) external {
        Campaign storage c = _requireCampaign(campaignId);
        if (c.status != CampaignStatus.FUNDING) {
            revert InvalidCampaignState(campaignId, c.status, CampaignStatus.FUNDING);
        }
        if (block.timestamp < c.startAt && !hasRole(DAO_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (activeCampaignId != 0) {
            revert ActiveCampaignAlreadyExists(activeCampaignId);
        }

        c.status = CampaignStatus.ACTIVE;
        uint256 startSnap = resilienceIndex.getCurrentPeriodId();
        c.startSnapshotId = startSnap;
        activeCampaignId = campaignId;

        emit CampaignActivated(campaignId, startSnap);
    }

    /**
     * @inheritdoc ICampaign
     */
    function closeCampaign(uint256 campaignId) external nonReentrant {
        Campaign storage c = _requireCampaign(campaignId);
        if (c.status != CampaignStatus.ACTIVE && c.status != CampaignStatus.FUNDING) {
            revert InvalidCampaignState(campaignId, c.status, CampaignStatus.ACTIVE);
        }

        if (c.cadence == CampaignCadence.GENESIS) {
            // Genesis Campaign #1 can only be closed by the Phase 2 DAO
            if (!hasRole(DAO_ROLE, msg.sender)) {
                revert UnauthorizedCaller(msg.sender);
            }
        } else if (c.cadence == CampaignCadence.PERMANENT_FUND) {
            bool isDao = hasRole(DAO_ROLE, msg.sender);
            bool isPhase1Admin = daoTimelock == address(0) && hasRole(DEFAULT_ADMIN_ROLE, msg.sender);
            if (!isDao && !isPhase1Admin) {
                revert UnauthorizedCaller(msg.sender);
            }
        } else {
            bool expired = c.endAt > 0 && block.timestamp >= c.endAt;
            if (!expired && !hasRole(DAO_ROLE, msg.sender)) {
                revert UnauthorizedCaller(msg.sender);
            }
        }

        c.status = CampaignStatus.CLOSED;
        if (activeCampaignId == campaignId) {
            activeCampaignId = 0;
        }

        uint256 endSnap = resilienceIndex.snapshotForCampaign();
        (uint32 fVer, uint16[6] memory ircW, uint16[4] memory iceW) = resilienceIndex.getFormulaConfig();
        c.endSnapshotId = endSnap;

        _campaignReports[campaignId] = CampaignReportData({
            exists: true,
            closedAt: uint64(block.timestamp),
            formulaVersion: fVer,
            endSnapshotId: endSnap,
            ircWeights: ircW,
            iceWeights: iceW,
            globalIrcPillars: _campaignGlobalIrcPillars[campaignId],
            globalIcePillars: _campaignGlobalIcePillars[campaignId]
        });

        emit CampaignReportSealed(campaignId, endSnap, uint64(block.timestamp), fVer);
        emit CampaignClosed(campaignId, endSnap);
    }

    /**
     * @inheritdoc ICampaign
     */
    function setCampaignService(uint256 campaignId, uint256 serviceId, bool enabled) external {
        Campaign storage c = _requireCampaign(campaignId);
        if (!isCampaignAuthority(campaignId, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (c.status == CampaignStatus.CLOSED) {
            revert InvalidCampaignState(campaignId, c.status, CampaignStatus.ACTIVE);
        }
        _campaignServices[campaignId][serviceId] = enabled;
        emit CampaignServiceUpdated(campaignId, serviceId, enabled);
    }

    /**
     * @inheritdoc ICampaign
     */
    function recordCouponEurAllocation(
        uint256 campaignId,
        address buyer,
        uint256 fiatAmountEur,
        uint256 eurCampaignShare,
        uint256 eurFoundationShare,
        uint256 eurStabilityShare,
        uint256 stakingAlzeAmount
    ) external onlyRole(COUPON_ROLE) {
        Campaign storage c = _requireCampaign(campaignId);
        c.eurRaised += fiatAmountEur;
        c.eurCampaignBudget += eurCampaignShare;
        c.eurFoundationShare += eurFoundationShare;
        c.eurStabilityReserve += eurStabilityShare;
        c.alzeStakedTotal += stakingAlzeAmount;

        CampaignMetrics storage m = _metrics[campaignId];
        m.couponsSold += 1;
        if (!_hasBoughtCoupon[campaignId][buyer]) {
            _hasBoughtCoupon[campaignId][buyer] = true;
            m.distinctCouponBuyers += 1;
        }

        emit CampaignCouponAccounted(
            campaignId,
            buyer,
            fiatAmountEur,
            eurCampaignShare,
            eurFoundationShare,
            eurStabilityShare,
            stakingAlzeAmount
        );
    }

    /**
     * @inheritdoc ICampaign
     */
    function reverseCouponEurAllocation(
        uint256 campaignId,
        uint256 fiatAmountEur,
        uint256 eurCampaignShare,
        uint256 eurFoundationShare,
        uint256 eurStabilityShare
    ) external onlyRole(COUPON_ROLE) {
        Campaign storage c = _requireCampaign(campaignId);
        c.eurRaised = c.eurRaised > fiatAmountEur ? c.eurRaised - fiatAmountEur : 0;
        c.eurCampaignBudget = c.eurCampaignBudget > eurCampaignShare ? c.eurCampaignBudget - eurCampaignShare : 0;
        c.eurFoundationShare = c.eurFoundationShare > eurFoundationShare
            ? c.eurFoundationShare - eurFoundationShare
            : 0;
        c.eurStabilityReserve = c.eurStabilityReserve > eurStabilityShare
            ? c.eurStabilityReserve - eurStabilityShare
            : 0;

        CampaignMetrics storage m = _metrics[campaignId];
        if (m.couponsSold > 0) {
            m.couponsSold -= 1;
        }
    }

    /**
     * @inheritdoc ICampaign
     */
    function recordEurDisbursement(
        uint256 campaignId,
        address recipient,
        bytes32 actionRef,
        uint256 eurAmount,
        bool isExternalProvider,
        string calldata justificationURI
    ) external {
        Campaign storage c = _requireCampaign(campaignId);
        if (msg.sender != c.disbursementAuthority && !hasRole(DAO_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (c.status != CampaignStatus.FUNDING && c.status != CampaignStatus.ACTIVE) {
            revert InvalidCampaignState(campaignId, c.status, CampaignStatus.ACTIVE);
        }
        if (recipient == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (eurAmount == 0) {
            revert ZeroAmountNotAllowed();
        }
        if (!isExternalProvider && !membershipRegistry.isActive(recipient)) {
            revert MemberNotActive(recipient);
        }

        uint256 available = c.eurCampaignBudget > c.eurDisbursed ? c.eurCampaignBudget - c.eurDisbursed : 0;
        if (eurAmount > available) {
            revert CampaignBudgetInsufficient(campaignId, available, eurAmount);
        }

        c.eurDisbursed += eurAmount;
        emit CampaignEurDisbursed(campaignId, recipient, actionRef, eurAmount, isExternalProvider, justificationURI);
    }

    /**
     * @inheritdoc ICampaign
     */
    function fundCampaignAlzeUsage(uint256 campaignId, uint256 amount) external nonReentrant {
        Campaign storage c = _requireCampaign(campaignId);
        if (!isCampaignAuthority(campaignId, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (c.status == CampaignStatus.CLOSED) {
            revert InvalidCampaignState(campaignId, c.status, CampaignStatus.ACTIVE);
        }
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }

        treasury.fundCampaign(address(this), amount);
        c.alzeUsageBudget += amount;

        emit CampaignAlzeUsageFunded(campaignId, amount);
    }

    /**
     * @inheritdoc ICampaign
     */
    function disburseCampaignAlze(
        uint256 campaignId,
        address recipient,
        bytes32 actionRef,
        uint256 amount,
        bool isServiceReserve,
        string calldata justificationURI
    ) external nonReentrant {
        Campaign storage c = _requireCampaign(campaignId);
        if (msg.sender != c.disbursementAuthority && !hasRole(DAO_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (c.status != CampaignStatus.FUNDING && c.status != CampaignStatus.ACTIVE) {
            revert InvalidCampaignState(campaignId, c.status, CampaignStatus.ACTIVE);
        }
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }

        uint256 available = c.alzeUsageBudget - c.alzeUsageDisbursed;
        if (amount > available) {
            revert CampaignBudgetInsufficient(campaignId, available, amount);
        }

        address destination;
        if (isServiceReserve) {
            destination = actionValidator;
        } else {
            if (recipient == address(0)) {
                revert ZeroAddressNotAllowed();
            }
            if (!membershipRegistry.isActive(recipient)) {
                revert MemberNotActive(recipient);
            }
            address wallet = membershipRegistry.walletOf(recipient);
            destination = wallet != address(0) ? wallet : recipient;
        }

        c.alzeUsageDisbursed += amount;
        alzeToken.safeTransfer(destination, amount);

        emit CampaignAlzeDisbursed(campaignId, destination, actionRef, amount, isServiceReserve, justificationURI);
    }

    /**
     * @inheritdoc ICampaign
     */
    function handleCampaignRemainder(
        uint256 closedCampaignId,
        uint256 targetCampaignId,
        bool returnToTreasury
    ) external nonReentrant {
        Campaign storage closed = _requireCampaign(closedCampaignId);
        if (closed.status != CampaignStatus.CLOSED) {
            revert InvalidCampaignState(closedCampaignId, closed.status, CampaignStatus.CLOSED);
        }
        if (!hasRole(DAO_ROLE, msg.sender) && !(closedCampaignId == 1 && msg.sender == closed.disbursementAuthority)) {
            revert UnauthorizedCaller(msg.sender);
        }

        uint256 remainder = closed.alzeUsageBudget - closed.alzeUsageDisbursed;
        if (remainder == 0) {
            revert ZeroAmountNotAllowed();
        }
        closed.alzeUsageDisbursed = closed.alzeUsageBudget;

        if (returnToTreasury) {
            alzeToken.safeTransfer(address(treasury), remainder);
            emit CampaignRemainderSettled(closedCampaignId, 0, remainder, true);
        } else {
            Campaign storage target = _requireCampaign(targetCampaignId);
            if (target.status != CampaignStatus.FUNDING && target.status != CampaignStatus.ACTIVE) {
                revert InvalidCampaignState(targetCampaignId, target.status, CampaignStatus.FUNDING);
            }
            target.alzeUsageBudget += remainder;
            emit CampaignRemainderSettled(closedCampaignId, targetCampaignId, remainder, false);
        }
    }

    /**
     * @inheritdoc ICampaign
     */
    function onMemberFirstActivity(uint256 campaignId, bool convertedReferral) external onlyRole(RECORDER_ROLE) {
        Campaign storage c = _campaigns[campaignId];
        if (c.status != CampaignStatus.ACTIVE) {
            return;
        }
        CampaignMetrics storage m = _metrics[campaignId];
        m.activatedMembersCount += 1;
        if (convertedReferral) {
            m.convertedReferralsCount += 1;
        }
    }

    /**
     * @inheritdoc ICampaign
     */
    function onDaoThresholdReached(
        uint256 campaignId,
        address structure
    ) external onlyRole(RECORDER_ROLE) returns (bool newlyCredited) {
        Campaign storage c = _campaigns[campaignId];
        if (c.status != CampaignStatus.ACTIVE || !c.tracksDaoThresholdGoal) {
            return false;
        }
        if (_daoThresholdCredited[campaignId][structure]) {
            return false;
        }
        _daoThresholdCredited[campaignId][structure] = true;
        _metrics[campaignId].daoReadyStructuresCount += 1;
        emit CampaignDaoThresholdCredited(campaignId, structure);
        return true;
    }

    /**
     * @inheritdoc ICampaign
     */
    function onEducationAction(uint256 campaignId) external onlyRole(RECORDER_ROLE) {
        if (_campaigns[campaignId].status == CampaignStatus.ACTIVE) {
            _metrics[campaignId].educationActionsCount += 1;
        }
    }

    /**
     * @inheritdoc ICampaign
     */
    function onEducationHosting(uint256 campaignId) external onlyRole(RECORDER_ROLE) {
        if (_campaigns[campaignId].status == CampaignStatus.ACTIVE) {
            _metrics[campaignId].educationHostingCount += 1;
        }
    }

    /**
     * @inheritdoc ICampaign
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
    ) external onlyRole(RECORDER_ROLE) {
        if (delta == 0 || _campaignReports[campaignId].exists) {
            return;
        }
        if (isIrc) {
            if (isAdd) {
                _campaignGlobalIrcPillars[campaignId][pillar] += delta;
                _campaignGeoIrcPillars[campaignId][geoKey][pillar] += delta;
                if (regionKey != bytes32(0)) {
                    _campaignRegionIrcPillars[campaignId][regionKey][pillar] += delta;
                }
                _campaignCountryIrcPillars[campaignId][countryKey][pillar] += delta;
            } else {
                _campaignGlobalIrcPillars[campaignId][pillar] = _satSub(_campaignGlobalIrcPillars[campaignId][pillar], delta);
                _campaignGeoIrcPillars[campaignId][geoKey][pillar] = _satSub(_campaignGeoIrcPillars[campaignId][geoKey][pillar], delta);
                if (regionKey != bytes32(0)) {
                    _campaignRegionIrcPillars[campaignId][regionKey][pillar] = _satSub(
                        _campaignRegionIrcPillars[campaignId][regionKey][pillar],
                        delta
                    );
                }
                _campaignCountryIrcPillars[campaignId][countryKey][pillar] = _satSub(
                    _campaignCountryIrcPillars[campaignId][countryKey][pillar],
                    delta
                );
            }
        } else {
            if (isAdd) {
                _campaignGlobalIcePillars[campaignId][pillar] += delta;
                _campaignGeoIcePillars[campaignId][geoKey][pillar] += delta;
                if (regionKey != bytes32(0)) {
                    _campaignRegionIcePillars[campaignId][regionKey][pillar] += delta;
                }
                _campaignCountryIcePillars[campaignId][countryKey][pillar] += delta;
            } else {
                _campaignGlobalIcePillars[campaignId][pillar] = _satSub(_campaignGlobalIcePillars[campaignId][pillar], delta);
                _campaignGeoIcePillars[campaignId][geoKey][pillar] = _satSub(_campaignGeoIcePillars[campaignId][geoKey][pillar], delta);
                if (regionKey != bytes32(0)) {
                    _campaignRegionIcePillars[campaignId][regionKey][pillar] = _satSub(
                        _campaignRegionIcePillars[campaignId][regionKey][pillar],
                        delta
                    );
                }
                _campaignCountryIcePillars[campaignId][countryKey][pillar] = _satSub(
                    _campaignCountryIcePillars[campaignId][countryKey][pillar],
                    delta
                );
            }
        }
    }

    /**
     * @inheritdoc ICampaign
     */
    function getCampaign(uint256 campaignId) external view returns (Campaign memory) {
        return _requireCampaign(campaignId);
    }

    /**
     * @inheritdoc ICampaign
     */
    function getCampaignMetrics(uint256 campaignId) external view returns (CampaignMetrics memory) {
        _requireCampaign(campaignId);
        return _metrics[campaignId];
    }

    /**
     * @inheritdoc ICampaign
     */
    function isOpenForCoupons(uint256 campaignId) external view returns (bool) {
        Campaign storage c = _campaigns[campaignId];
        if (c.id == 0) {
            return false;
        }
        if (c.status == CampaignStatus.FUNDING) {
            return block.timestamp >= c.fundingStartAt;
        }
        if (c.status == CampaignStatus.ACTIVE) {
            if (!c.couponsAllowedWhileActive) {
                return false;
            }
            return c.endAt == 0 || block.timestamp < c.endAt;
        }
        return false;
    }

    /**
     * @inheritdoc ICampaign
     */
    function isCampaignService(uint256 campaignId, uint256 serviceId) external view returns (bool) {
        return _campaignServices[campaignId][serviceId];
    }

    /**
     * @inheritdoc ICampaign
     */
    function hasReachedDaoThreshold(uint256 campaignId, address structure) external view returns (bool) {
        return _daoThresholdCredited[campaignId][structure];
    }

    /**
     * @inheritdoc ICampaign
     */
    function isCampaignAuthority(uint256 campaignId, address caller) public view returns (bool) {
        Campaign storage c = _campaigns[campaignId];
        if (c.id == 0) {
            return false;
        }
        if (hasRole(DAO_ROLE, caller)) {
            return true;
        }
        if (caller == c.disbursementAuthority) {
            return true;
        }
        if (campaignId == 1 && hasRole(DEFAULT_ADMIN_ROLE, caller)) {
            return true;
        }
        return false;
    }

    /**
     * @inheritdoc ICampaign
     */
    function getCampaignReport(uint256 campaignId) external view returns (CampaignReportData memory) {
        CampaignReportData memory rep = _campaignReports[campaignId];
        if (!rep.exists) {
            revert CampaignNotFound(campaignId);
        }
        return rep;
    }

    /**
     * @inheritdoc ICampaign
     */
    function getCampaignIrcScore(uint256 campaignId) external view returns (uint256) {
        return _computeWeightedIrcScore(_campaignGlobalIrcPillars[campaignId], _resolveIrcWeights(campaignId));
    }

    /**
     * @inheritdoc ICampaign
     */
    function getCampaignIceScore(uint256 campaignId) external view returns (uint256) {
        return _computeWeightedIceScore(_campaignGlobalIcePillars[campaignId], _resolveIceWeights(campaignId));
    }

    /**
     * @inheritdoc ICampaign
     */
    function getCampaignIrcGeoPillars(
        uint256 campaignId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256[6] memory) {
        return _campaignGeoIrcPillars[campaignId][keccak256(abi.encode(countryCode, regionCode, subdivisionCode))];
    }

    /**
     * @inheritdoc ICampaign
     */
    function getCampaignIceGeoPillars(
        uint256 campaignId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256[4] memory) {
        return _campaignGeoIcePillars[campaignId][keccak256(abi.encode(countryCode, regionCode, subdivisionCode))];
    }

    /**
     * @inheritdoc ICampaign
     */
    function getCampaignIrcGeoScore(
        uint256 campaignId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256) {
        bytes32 geoKey = keccak256(abi.encode(countryCode, regionCode, subdivisionCode));
        return _computeWeightedIrcScore(_campaignGeoIrcPillars[campaignId][geoKey], _resolveIrcWeights(campaignId));
    }

    /**
     * @inheritdoc ICampaign
     */
    function getCampaignIceGeoScore(
        uint256 campaignId,
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (uint256) {
        bytes32 geoKey = keccak256(abi.encode(countryCode, regionCode, subdivisionCode));
        return _computeWeightedIceScore(_campaignGeoIcePillars[campaignId][geoKey], _resolveIceWeights(campaignId));
    }

    /**
     * @inheritdoc ICampaign
     */
    function getCampaignIrcRegionScore(
        uint256 campaignId,
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256) {
        bytes32 regionKey = keccak256(abi.encode(countryCode, regionCode));
        return _computeWeightedIrcScore(_campaignRegionIrcPillars[campaignId][regionKey], _resolveIrcWeights(campaignId));
    }

    /**
     * @inheritdoc ICampaign
     */
    function getCampaignIceRegionScore(
        uint256 campaignId,
        bytes2 countryCode,
        bytes3 regionCode
    ) external view returns (uint256) {
        bytes32 regionKey = keccak256(abi.encode(countryCode, regionCode));
        return _computeWeightedIceScore(_campaignRegionIcePillars[campaignId][regionKey], _resolveIceWeights(campaignId));
    }

    /**
     * @inheritdoc ICampaign
     */
    function getCampaignIrcCountryScore(uint256 campaignId, bytes2 countryCode) external view returns (uint256) {
        bytes32 countryKey = keccak256(abi.encode(countryCode));
        return _computeWeightedIrcScore(_campaignCountryIrcPillars[campaignId][countryKey], _resolveIrcWeights(campaignId));
    }

    /**
     * @inheritdoc ICampaign
     */
    function getCampaignIceCountryScore(uint256 campaignId, bytes2 countryCode) external view returns (uint256) {
        bytes32 countryKey = keccak256(abi.encode(countryCode));
        return _computeWeightedIceScore(_campaignCountryIcePillars[campaignId][countryKey], _resolveIceWeights(campaignId));
    }

    /**
     * @dev Internal lookup reverting with CampaignNotFound if `campaignId` does not exist.
     */
    function _requireCampaign(uint256 campaignId) private view returns (Campaign storage c) {
        c = _campaigns[campaignId];
        if (c.id == 0) {
            revert CampaignNotFound(campaignId);
        }
    }

    function _resolveIrcWeights(uint256 campaignId) private view returns (uint16[6] memory) {
        CampaignReportData storage rep = _campaignReports[campaignId];
        if (rep.exists) {
            return rep.ircWeights;
        }
        (, uint16[6] memory w, ) = resilienceIndex.getFormulaConfig();
        return w;
    }

    function _resolveIceWeights(uint256 campaignId) private view returns (uint16[4] memory) {
        CampaignReportData storage rep = _campaignReports[campaignId];
        if (rep.exists) {
            return rep.iceWeights;
        }
        (, , uint16[4] memory w) = resilienceIndex.getFormulaConfig();
        return w;
    }

    function _satSub(uint256 cur, uint256 delta) private pure returns (uint256) {
        return cur > delta ? cur - delta : 0;
    }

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
}
