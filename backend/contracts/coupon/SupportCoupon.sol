// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ISupportCoupon} from "../interfaces/ISupportCoupon.sol";
import {IAlizeTreasury} from "../interfaces/IAlizeTreasury.sol";
import {IMembershipRegistry} from "../interfaces/IMembershipRegistry.sol";
import {IAlizeStaking} from "../interfaces/IAlizeStaking.sol";
import {IResilience} from "../interfaces/IResilience.sol";
import {IPriceOracle} from "../interfaces/IPriceOracle.sol";
import {ICampaign} from "../interfaces/ICampaign.sol";
import {
    GeoLocation,
    CouponStatus,
    CouponPaymentAttestation,
    CouponGeoAttribution,
    CampaignCouponRecord,
    CampaignCouponSeries,
    CampaignSplitConfig,
    BPS_DENOMINATOR,
    MODERATOR_ROLE,
    DAO_ROLE,
    UnauthorizedCaller,
    ZeroAddressNotAllowed,
    MemberNotActive,
    MemberTypeNotCouponTarget,
    InvalidCouponTarget,
    CouponAmountOutOfBounds,
    CouponCapReached,
    InvalidCouponDistribution,
    CouponPaymentAlreadyProcessed,
    SupportCouponsPaused,
    CouponAlreadyCorrected,
    CouponProjectNotFound,
    CouponSeriesNotFound,
    CouponSeriesNotActive,
    CouponSeriesSoldOut,
    CampaignCouponsNotOpen,
    UnsupportedCountry,
    UnsupportedSubdivision,
    InvalidOraclePrice,
    StaleOraclePrice,
    DeadlineExpired,
    NonceAlreadyUsed,
    InvalidSignature
} from "../types/AlizeTypes.sol";

/**
 * @title SupportCoupon
 * @author Alize Chain
 * @notice Campaign-exclusive fiat-backed support coupon module implementing Model B accounting:
 *         80% EUR campaign actions/com budget + 10% EUR Foundation + 10% stability EUR paired with
 *         10% ALZE time-locked staking (321d) either as 100% donation boost to a boostable structure
 *         ({EXHIBITION_VENUE, ARTIST_RUN_SPACE, CONTEMPORARY_ART_NETWORK}) or to the collective campaign
 *         stability reserve.
 * @dev Never mints tokens and never grants buyers liquid ALZE or personal financial yield (utility token frame).
 *      Pausing blocks new purchases only, never blocking corrections or withdrawals.
 */
contract SupportCoupon is AccessControl, ReentrancyGuard, EIP712, ISupportCoupon {
    using SafeERC20 for IERC20;

    /// @dev Rolling window tracker for anti-abuse coupon limits.
    struct CapTracker {
        uint64 windowStart;
        uint256 spent;
    }

    /// @notice EIP-712 typehash for Foundation coupon fiat payment attestations.
    bytes32 public constant COUPON_PAYMENT_ATTESTATION_TYPEHASH =
        keccak256(
            "CouponPaymentAttestation(address buyer,uint256 fiatAmountEur,bytes32 paymentRef,bytes32 targetHash,uint256 deadline,uint256 nonce)"
        );

    /// @notice ALZE token contract.
    IERC20 public immutable alzeToken;

    /// @notice AlizeTreasury contract disbursing COUPON_BUDGET (10% staking share only).
    IAlizeTreasury public immutable treasury;

    /// @notice MembershipRegistry contract validating members, boost eligibility, and locations.
    IMembershipRegistry public immutable membershipRegistry;

    /// @notice AlizeStaking contract receiving 10% ALZE boost or collective campaign stability locks.
    IAlizeStaking public immutable staking;

    /// @notice ResilienceIndex contract recording separate IRC and ICE signals.
    IResilience public immutable resilienceIndex;

    /// @notice CampaignManager contract holding campaign lifecycle and Model B EUR accounting.
    ICampaign public immutable campaignManager;

    /// @notice External Chainlink-compatible ALZE/EUR price oracle.
    IPriceOracle public priceOracle;

    /// @notice Foundation signer authorizing EIP-712 coupon payment attestations.
    address public foundationPaymentSigner;

    /// @notice Whether new coupon purchases are enabled (false when paused).
    bool public override supportCouponsEnabled = true;

    /// @notice Maximum oracle staleness in seconds.
    uint64 public maxOracleStaleness = 3600;

    /// @notice Maximum allowed oracle deviation in BPS (0 disables check).
    uint16 public maxOracleDeviationBps;

    /// @notice Reference ALZE/EUR price used when `maxOracleDeviationBps > 0`.
    uint256 public referenceOraclePrice;

    /// @notice Global minimum fiat coupon amount in EUR (18 decimals).
    uint256 public minCouponEur = 5 ether;

    /// @notice Global maximum fiat coupon amount in EUR (18 decimals).
    uint256 public maxCouponEur = 5_000 ether;

    /// @notice Rolling anti-abuse window duration in seconds (default 30 days).
    uint64 public capPeriodDuration = 30 days;

    /// @notice Maximum cumulative EUR per buyer per rolling window (0 disables cap).
    uint256 public maxPerBuyerPeriod = 10_000 ether;

    /// @notice Maximum cumulative EUR per campaign per rolling window (0 disables cap).
    uint256 public maxPerCampaignPeriod = 250_000 ether;

    /// @dev Model B split (default 80% campaign EUR / 10% Foundation EUR / 10% stability EUR + ALZE staked 321d).
    CampaignSplitConfig private _splitConfig =
        CampaignSplitConfig({campaignShareBps: 8_000, foundationShareBps: 1_000, stakingShareBps: 1_000});

    /// @dev Incremental coupon series identifier starting at 1.
    uint256 private _nextSeriesId = 1;

    /// @dev Coupon series indexed by seriesId.
    mapping(uint256 seriesId => CampaignCouponSeries) private _series;

    /// @dev Allocated campaign coupon records indexed by couponId.
    mapping(bytes32 couponId => CampaignCouponRecord) private _coupons;

    /// @dev Processed payment references preventing replay.
    mapping(bytes32 paymentRef => bool) private _usedPaymentRefs;

    /// @dev Consumed EIP-712 nonces per signer.
    mapping(address signer => mapping(uint256 nonce => bool)) private _usedNonces;

    /// @dev Rolling anti-abuse cap trackers.
    mapping(address buyer => CapTracker) private _buyerCaps;
    mapping(uint256 campaignId => CapTracker) private _campaignCaps;

    /**
     * @notice Initializes campaign-exclusive SupportCoupon with immutable protocol references.
     */
    constructor(
        address alzeToken_,
        address treasury_,
        address membershipRegistry_,
        address staking_,
        address resilienceIndex_,
        address campaignManager_,
        address priceOracle_,
        address admin
    ) EIP712("AlizeSupportCoupon", "1") {
        if (
            alzeToken_ == address(0) ||
            treasury_ == address(0) ||
            membershipRegistry_ == address(0) ||
            staking_ == address(0) ||
            resilienceIndex_ == address(0) ||
            campaignManager_ == address(0) ||
            priceOracle_ == address(0) ||
            admin == address(0)
        ) {
            revert ZeroAddressNotAllowed();
        }
        alzeToken = IERC20(alzeToken_);
        treasury = IAlizeTreasury(treasury_);
        membershipRegistry = IMembershipRegistry(membershipRegistry_);
        staking = IAlizeStaking(staking_);
        resilienceIndex = IResilience(resilienceIndex_);
        campaignManager = ICampaign(campaignManager_);
        priceOracle = IPriceOracle(priceOracle_);

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MODERATOR_ROLE, admin);
    }

    /**
     * @inheritdoc ISupportCoupon
     */
    function createCouponSeries(
        uint256 campaignId,
        uint256 minEur,
        uint256 maxEur,
        uint32 maxSupply,
        string calldata metadataURI
    ) external returns (uint256 seriesId) {
        if (!campaignManager.isCampaignAuthority(campaignId, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        // Ensures campaign exists (reverts CampaignNotFound otherwise)
        campaignManager.getCampaign(campaignId);

        if (minEur == 0 || minEur > maxEur || minEur < minCouponEur || maxEur > maxCouponEur) {
            revert CouponAmountOutOfBounds(minEur, minCouponEur, maxCouponEur);
        }

        seriesId = _nextSeriesId++;
        _series[seriesId] = CampaignCouponSeries({
            seriesId: seriesId,
            campaignId: campaignId,
            active: true,
            minEur: minEur,
            maxEur: maxEur,
            maxSupply: maxSupply,
            mintedCount: 0,
            metadataURI: metadataURI
        });

        emit CouponSeriesCreated(seriesId, campaignId, minEur, maxEur, maxSupply, metadataURI);
    }

    /**
     * @inheritdoc ISupportCoupon
     */
    function setCouponSeriesActive(uint256 seriesId, bool active) external {
        CampaignCouponSeries storage s = _series[seriesId];
        if (s.seriesId == 0) {
            revert CouponSeriesNotFound(seriesId);
        }
        if (!campaignManager.isCampaignAuthority(s.campaignId, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        s.active = active;
        emit CouponSeriesStatusUpdated(seriesId, active);
    }

    /**
     * @inheritdoc ISupportCoupon
     */
    function setCampaignSplitConfig(CampaignSplitConfig calldata config) external onlyRole(DAO_ROLE) {
        if (
            uint256(config.campaignShareBps) +
                uint256(config.foundationShareBps) +
                uint256(config.stakingShareBps) !=
            BPS_DENOMINATOR
        ) {
            revert InvalidCouponDistribution();
        }
        _splitConfig = config;
        emit CampaignSplitConfigUpdated(
            config.campaignShareBps,
            config.foundationShareBps,
            config.stakingShareBps
        );
    }

    /**
     * @inheritdoc ISupportCoupon
     */
    function buyCampaignCoupon(
        uint256 seriesId,
        address optionalBoostTarget,
        CouponPaymentAttestation calldata payment,
        bytes calldata paymentSignature
    ) external nonReentrant returns (bytes32 couponId) {
        if (!supportCouponsEnabled) {
            revert SupportCouponsPaused();
        }
        if (!membershipRegistry.isActive(msg.sender) || membershipRegistry.walletOf(msg.sender) == address(0)) {
            revert MemberNotActive(msg.sender);
        }

        CampaignCouponSeries storage s = _series[seriesId];
        if (s.seriesId == 0) {
            revert CouponSeriesNotFound(seriesId);
        }
        if (!s.active) {
            revert CouponSeriesNotActive(seriesId);
        }
        if (s.maxSupply > 0 && s.mintedCount >= s.maxSupply) {
            revert CouponSeriesSoldOut(seriesId, s.maxSupply);
        }

        uint256 campaignId = s.campaignId;
        if (!campaignManager.isOpenForCoupons(campaignId)) {
            revert CampaignCouponsNotOpen(campaignId);
        }
        if (payment.fiatAmountEur < s.minEur || payment.fiatAmountEur > s.maxEur) {
            revert CouponAmountOutOfBounds(payment.fiatAmountEur, s.minEur, s.maxEur);
        }

        _verifyPaymentAttestation(msg.sender, seriesId, optionalBoostTarget, payment, paymentSignature);

        GeoLocation memory buyerLoc = membershipRegistry.memberLocationOf(msg.sender);
        _requireSupportedLocation(buyerLoc);

        GeoLocation memory targetLoc = _resolveTargetLocation(msg.sender, optionalBoostTarget, buyerLoc);

        _consumeCouponCaps(msg.sender, campaignId, payment.fiatAmountEur);

        couponId = keccak256(abi.encode(msg.sender, payment.paymentRef, payment.nonce, block.chainid));

        // Effects: anti-replay and series counter
        _usedPaymentRefs[payment.paymentRef] = true;
        _usedNonces[foundationPaymentSigner][payment.nonce] = true;
        s.mintedCount += 1;

        _allocateCampaignCoupon(
            couponId,
            campaignId,
            seriesId,
            optionalBoostTarget,
            payment.fiatAmountEur,
            buyerLoc,
            targetLoc
        );
    }

    /**
     * @inheritdoc ISupportCoupon
     */
    function correctCouponImpact(bytes32 couponId, bool markRefunded) external onlyRole(MODERATOR_ROLE) nonReentrant {
        CampaignCouponRecord storage rec = _coupons[couponId];
        if (rec.status == CouponStatus.NONE) {
            revert CouponProjectNotFound(couponId);
        }
        if (rec.impactCorrected) {
            revert CouponAlreadyCorrected(couponId);
        }

        rec.impactCorrected = true;
        rec.status = markRefunded ? CouponStatus.REFUNDED : CouponStatus.CANCELED;

        campaignManager.reverseCouponEurAllocation(
            rec.campaignId,
            rec.fiatAmountEur,
            rec.eurCampaignShare,
            rec.eurFoundationShare,
            rec.eurStabilityShare
        );

        GeoLocation memory buyerLoc = GeoLocation({
            countryCode: rec.geo.iceCountryCode,
            regionCode: rec.geo.iceRegionCode,
            subdivisionCode: rec.geo.iceSubdivisionCode
        });
        GeoLocation memory targetLoc = GeoLocation({
            countryCode: rec.geo.ircCountryCode,
            regionCode: rec.geo.ircRegionCode,
            subdivisionCode: rec.geo.ircSubdivisionCode
        });

        resilienceIndex.correctCampaignCoupon(
            rec.campaignId,
            rec.buyer,
            rec.boostTarget,
            couponId,
            buyerLoc,
            targetLoc
        );

        emit CouponRefunded(couponId, rec.campaignId, rec.buyer, rec.boostTarget, markRefunded);
    }

    /**
     * @inheritdoc ISupportCoupon
     */
    function pauseCoupons() external onlyRole(DEFAULT_ADMIN_ROLE) {
        supportCouponsEnabled = false;
        emit SupportCouponsPauseUpdated(true);
    }

    /**
     * @inheritdoc ISupportCoupon
     */
    function unpauseCoupons() external onlyRole(DEFAULT_ADMIN_ROLE) {
        supportCouponsEnabled = true;
        emit SupportCouponsPauseUpdated(false);
    }

    /**
     * @notice Configures global minimum and maximum fiat coupon bounds in EUR (18 decimals).
     */
    function setCouponAmountBounds(uint256 minEur, uint256 maxEur) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (minEur == 0 || minEur > maxEur) {
            revert CouponAmountOutOfBounds(minEur, minEur, maxEur);
        }
        minCouponEur = minEur;
        maxCouponEur = maxEur;
    }

    /**
     * @notice Configures rolling anti-abuse caps per buyer and per campaign.
     */
    function setCouponCaps(
        uint256 buyerCap,
        uint256 campaignCap,
        uint64 periodDuration
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        maxPerBuyerPeriod = buyerCap;
        maxPerCampaignPeriod = campaignCap;
        capPeriodDuration = periodDuration;
    }

    /**
     * @notice Updates the external Chainlink-compatible ALZE/EUR price oracle.
     */
    function setPriceOracle(address oracle) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (oracle == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        priceOracle = IPriceOracle(oracle);
    }

    /**
     * @notice Configures maximum allowed oracle staleness in seconds.
     */
    function setMaxOracleStaleness(uint64 maxAge) external onlyRole(DEFAULT_ADMIN_ROLE) {
        maxOracleStaleness = maxAge;
    }

    /**
     * @notice Configures maximum oracle price deviation relative to a reference price.
     */
    function setMaxOracleDeviationBps(
        uint16 maxDeviationBps,
        uint256 referencePrice
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        maxOracleDeviationBps = maxDeviationBps;
        referenceOraclePrice = referencePrice;
    }

    /**
     * @notice Sets the Foundation signer authorizing EIP-712 coupon payment attestations.
     */
    function setFoundationPaymentSigner(address signer) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (signer == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        foundationPaymentSigner = signer;
    }

    /**
     * @inheritdoc ISupportCoupon
     */
    function getCouponSeries(uint256 seriesId) external view returns (CampaignCouponSeries memory) {
        CampaignCouponSeries memory s = _series[seriesId];
        if (s.seriesId == 0) {
            revert CouponSeriesNotFound(seriesId);
        }
        return s;
    }

    /**
     * @inheritdoc ISupportCoupon
     */
    function getCoupon(bytes32 couponId) external view returns (CampaignCouponRecord memory) {
        return _coupons[couponId];
    }

    /**
     * @inheritdoc ISupportCoupon
     */
    function getCouponGeoAttribution(bytes32 couponId) external view returns (CouponGeoAttribution memory) {
        return _coupons[couponId].geo;
    }

    /**
     * @inheritdoc ISupportCoupon
     */
    function campaignSplitConfig() external view returns (CampaignSplitConfig memory) {
        return _splitConfig;
    }

    // =========================================================================
    // Internal Helpers
    // =========================================================================

    function _allocateCampaignCoupon(
        bytes32 couponId,
        uint256 campaignId,
        uint256 seriesId,
        address optionalBoostTarget,
        uint256 fiatAmountEur,
        GeoLocation memory buyerLoc,
        GeoLocation memory targetLoc
    ) private {
        uint256 eurCampaignShare = (fiatAmountEur * _splitConfig.campaignShareBps) / BPS_DENOMINATOR;
        uint256 eurFoundationShare = (fiatAmountEur * _splitConfig.foundationShareBps) / BPS_DENOMINATOR;
        uint256 eurStabilityShare = fiatAmountEur - eurCampaignShare - eurFoundationShare;

        // Model B: only the staking share (default 10%) is converted into time-locked ALZE (321d)
        uint256 stakingAlzeAmount = eurStabilityShare > 0 ? _convertEurToAlze(eurStabilityShare) : 0;

        _coupons[couponId] = CampaignCouponRecord({
            buyer: msg.sender,
            boostTarget: optionalBoostTarget,
            campaignId: campaignId,
            seriesId: seriesId,
            fiatAmountEur: fiatAmountEur,
            eurCampaignShare: eurCampaignShare,
            eurFoundationShare: eurFoundationShare,
            eurStabilityShare: eurStabilityShare,
            stakingAlzeAmount: stakingAlzeAmount,
            allocatedAt: uint64(block.timestamp),
            status: CouponStatus.ACTIVE,
            impactCorrected: false,
            geo: CouponGeoAttribution({
                ircCountryCode: targetLoc.countryCode,
                ircRegionCode: targetLoc.regionCode,
                ircSubdivisionCode: targetLoc.subdivisionCode,
                iceCountryCode: buyerLoc.countryCode,
                iceRegionCode: buyerLoc.regionCode,
                iceSubdivisionCode: buyerLoc.subdivisionCode
            })
        });

        // 1. Account Model B EUR shares in CampaignManager
        campaignManager.recordCouponEurAllocation(
            campaignId,
            msg.sender,
            fiatAmountEur,
            eurCampaignShare,
            eurFoundationShare,
            eurStabilityShare,
            stakingAlzeAmount
        );

        // 2. Pull only the 10% staking ALZE from Treasury (COUPON_BUDGET) and lock 321d
        if (stakingAlzeAmount > 0) {
            treasury.fundCoupon(address(this), stakingAlzeAmount);
            alzeToken.forceApprove(address(staking), stakingAlzeAmount);
            if (optionalBoostTarget != address(0)) {
                // Forced 100% donation (10,000 BPS) -> zero personal financial return for buyer (utility token frame)
                staking.couponBoost(msg.sender, optionalBoostTarget, stakingAlzeAmount, BPS_DENOMINATOR);
            } else {
                // Default: collective campaign stability reserve locked 321d for DAO / next campaign
                staking.stakeCampaignReserve(campaignId, stakingAlzeAmount);
            }
        }

        // 3. Emit separate IRC and ICE signals on ResilienceIndex
        resilienceIndex.recordCampaignCoupon(
            campaignId,
            msg.sender,
            optionalBoostTarget,
            couponId,
            fiatAmountEur,
            buyerLoc,
            targetLoc
        );

        bytes32 ircGeoKey = keccak256(abi.encode(targetLoc.countryCode, targetLoc.regionCode, targetLoc.subdivisionCode));
        bytes32 iceGeoKey = keccak256(abi.encode(buyerLoc.countryCode, buyerLoc.regionCode, buyerLoc.subdivisionCode));
        emit CouponGeoAttributed(couponId, ircGeoKey, iceGeoKey);
        emit CampaignCouponPurchased(
            couponId,
            campaignId,
            seriesId,
            msg.sender,
            optionalBoostTarget,
            fiatAmountEur,
            stakingAlzeAmount
        );
    }

    function _resolveTargetLocation(
        address buyer,
        address optionalBoostTarget,
        GeoLocation memory buyerLoc
    ) private view returns (GeoLocation memory) {
        if (optionalBoostTarget == address(0)) {
            return buyerLoc;
        }
        if (optionalBoostTarget == buyer) {
            revert InvalidCouponTarget(optionalBoostTarget);
        }
        if (!membershipRegistry.isActive(optionalBoostTarget)) {
            revert MemberNotActive(optionalBoostTarget);
        }
        if (!membershipRegistry.isCouponTarget(optionalBoostTarget)) {
            revert MemberTypeNotCouponTarget(membershipRegistry.memberType(optionalBoostTarget));
        }
        GeoLocation memory loc = membershipRegistry.memberLocationOf(optionalBoostTarget);
        _requireSupportedLocation(loc);
        return loc;
    }

    function _verifyPaymentAttestation(
        address buyer,
        uint256 seriesId,
        address optionalBoostTarget,
        CouponPaymentAttestation calldata payment,
        bytes calldata paymentSignature
    ) private view {
        if (foundationPaymentSigner == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (payment.buyer != buyer) {
            revert InvalidSignature();
        }
        if (payment.fiatAmountEur < minCouponEur || payment.fiatAmountEur > maxCouponEur) {
            revert CouponAmountOutOfBounds(payment.fiatAmountEur, minCouponEur, maxCouponEur);
        }
        if (block.timestamp > payment.deadline) {
            revert DeadlineExpired(payment.deadline, block.timestamp);
        }
        if (_usedPaymentRefs[payment.paymentRef]) {
            revert CouponPaymentAlreadyProcessed(payment.paymentRef);
        }
        if (_usedNonces[foundationPaymentSigner][payment.nonce]) {
            revert NonceAlreadyUsed(foundationPaymentSigner, payment.nonce);
        }

        bytes32 expectedTargetHash = keccak256(abi.encode(seriesId, optionalBoostTarget));
        if (payment.targetHash != expectedTargetHash) {
            revert InvalidSignature();
        }

        bytes32 structHash = keccak256(
            abi.encode(
                COUPON_PAYMENT_ATTESTATION_TYPEHASH,
                payment.buyer,
                payment.fiatAmountEur,
                payment.paymentRef,
                payment.targetHash,
                payment.deadline,
                payment.nonce
            )
        );
        bytes32 digest = _hashTypedDataV4(structHash);
        if (!SignatureChecker.isValidSignatureNow(foundationPaymentSigner, digest, paymentSignature)) {
            revert InvalidSignature();
        }
    }

    function _consumeCouponCaps(address buyer, uint256 campaignId, uint256 fiatAmountEur) private {
        uint64 nowTs = uint64(block.timestamp);
        if (maxPerBuyerPeriod > 0) {
            CapTracker storage bCap = _buyerCaps[buyer];
            if (bCap.windowStart == 0 || nowTs >= bCap.windowStart + capPeriodDuration) {
                bCap.windowStart = nowTs;
                bCap.spent = 0;
            }
            if (bCap.spent + fiatAmountEur > maxPerBuyerPeriod) {
                revert CouponCapReached(buyer, address(0), bCap.windowStart);
            }
            bCap.spent += fiatAmountEur;
        }
        if (maxPerCampaignPeriod > 0) {
            CapTracker storage cCap = _campaignCaps[campaignId];
            if (cCap.windowStart == 0 || nowTs >= cCap.windowStart + capPeriodDuration) {
                cCap.windowStart = nowTs;
                cCap.spent = 0;
            }
            if (cCap.spent + fiatAmountEur > maxPerCampaignPeriod) {
                revert CouponCapReached(buyer, address(campaignManager), cCap.windowStart);
            }
            cCap.spent += fiatAmountEur;
        }
    }

    function _convertEurToAlze(uint256 eurAmount) private view returns (uint256) {
        (, int256 answer, , uint256 updatedAt, ) = priceOracle.latestRoundData();
        if (answer <= 0) {
            revert InvalidOraclePrice(answer);
        }
        if (updatedAt > block.timestamp || block.timestamp - updatedAt > maxOracleStaleness) {
            revert StaleOraclePrice(uint64(updatedAt), maxOracleStaleness);
        }

        uint256 price = uint256(answer);
        if (maxOracleDeviationBps > 0 && referenceOraclePrice > 0) {
            uint256 diff = price > referenceOraclePrice ? price - referenceOraclePrice : referenceOraclePrice - price;
            if ((diff * BPS_DENOMINATOR) / referenceOraclePrice > maxOracleDeviationBps) {
                revert InvalidOraclePrice(answer);
            }
        }

        uint8 dec = priceOracle.decimals();
        return (eurAmount * (10 ** dec)) / price;
    }

    function _requireSupportedLocation(GeoLocation memory loc) private view {
        if (!membershipRegistry.isSupportedLocation(loc.countryCode, loc.regionCode, loc.subdivisionCode)) {
            if (loc.subdivisionCode == bytes3(0)) {
                revert UnsupportedCountry(loc.countryCode);
            }
            revert UnsupportedSubdivision(loc.countryCode, loc.subdivisionCode);
        }
    }
}
