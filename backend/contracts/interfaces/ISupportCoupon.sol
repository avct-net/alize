// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {
    CampaignCouponRecord,
    CampaignCouponSeries,
    CampaignSplitConfig,
    CouponGeoAttribution,
    CouponPaymentAttestation
} from "../types/AlizeTypes.sol";

/**
 * @title ISupportCoupon
 * @author Alize Chain
 * @notice Interface for SupportCoupon exclusively dedicated to campaign support coupons (Model B:
 *         80% EUR campaign budget + 10% EUR Foundation + 10% stability EUR / 10% ALZE staked 321d).
 */
interface ISupportCoupon {
    /**
     * @notice Emitted when a thematic coupon series is created for a campaign.
     */
    event CouponSeriesCreated(
        uint256 indexed seriesId,
        uint256 indexed campaignId,
        uint256 minEur,
        uint256 maxEur,
        uint32 maxSupply,
        string metadataURI
    );

    /**
     * @notice Emitted when a coupon series is activated or deactivated.
     */
    event CouponSeriesStatusUpdated(uint256 indexed seriesId, bool active);

    /**
     * @notice Emitted when a campaign coupon fiat payment attestation is verified and allocated.
     */
    event CampaignCouponPurchased(
        bytes32 indexed couponId,
        uint256 indexed campaignId,
        uint256 indexed seriesId,
        address buyer,
        address boostTarget,
        uint256 fiatAmountEur,
        uint256 stakingAlzeAmount
    );

    /**
     * @notice Emitted when immutable geographic attributions for a campaign coupon are stored.
     */
    event CouponGeoAttributed(
        bytes32 indexed couponId,
        bytes32 indexed ircGeoKey,
        bytes32 indexed iceGeoKey
    );

    /**
     * @notice Emitted when a campaign coupon's IRC/ICE and EUR accounting impact is reversed.
     */
    event CouponRefunded(
        bytes32 indexed couponId,
        uint256 indexed campaignId,
        address indexed buyer,
        address boostTarget,
        bool markRefunded
    );

    /**
     * @notice Emitted when the DAO updates the campaign coupon BPS split (sum == 10,000).
     */
    event CampaignSplitConfigUpdated(
        uint16 campaignShareBps,
        uint16 foundationShareBps,
        uint16 stakingShareBps
    );

    /**
     * @notice Emitted when support coupon purchases are paused or unpaused.
     */
    event SupportCouponsPauseUpdated(bool paused);

    /**
     * @notice Creates a coupon series attached to a campaign (Admin for Genesis #1, DAO/authority for #2+).
     */
    function createCouponSeries(
        uint256 campaignId,
        uint256 minEur,
        uint256 maxEur,
        uint32 maxSupply,
        string calldata metadataURI
    ) external returns (uint256 seriesId);

    /**
     * @notice Activates or deactivates an existing coupon series.
     */
    function setCouponSeriesActive(uint256 seriesId, bool active) external;

    /**
     * @notice Updates the Model B campaign coupon split (sum == 10,000 BPS). Strictly restricted to `DAO_ROLE`.
     */
    function setCampaignSplitConfig(CampaignSplitConfig calldata config) external;

    /**
     * @notice Verifies a Foundation EIP-712 fiat payment attestation, records 80/10/10 EUR accounting in
     *         CampaignManager, stakes 10% ALZE (100% donation boost toward {7,10,11} or collective campaign reserve),
     *         and emits separate IRC and ICE signals.
     */
    function buyCampaignCoupon(
        uint256 seriesId,
        address optionalBoostTarget,
        CouponPaymentAttestation calldata payment,
        bytes calldata paymentSignature
    ) external returns (bytes32 couponId);

    /**
     * @notice Reverses EUR accounting and IRC/ICE impact of a refunded/canceled campaign coupon. Restricted to MODERATOR_ROLE.
     */
    function correctCouponImpact(bytes32 couponId, bool markRefunded) external;

    /**
     * @notice Pauses new campaign coupon purchases without blocking withdrawals or corrections.
     */
    function pauseCoupons() external;

    /**
     * @notice Unpauses campaign coupon purchases.
     */
    function unpauseCoupons() external;

    /**
     * @notice Returns coupon series details for `seriesId`.
     */
    function getCouponSeries(uint256 seriesId) external view returns (CampaignCouponSeries memory);

    /**
     * @notice Returns full allocated record for `couponId`.
     */
    function getCoupon(bytes32 couponId) external view returns (CampaignCouponRecord memory);

    /**
     * @notice Returns immutable IRC/ICE geographic attributions captured at allocation.
     */
    function getCouponGeoAttribution(bytes32 couponId) external view returns (CouponGeoAttribution memory);

    /**
     * @notice Returns whether support coupon purchases are currently enabled (not paused).
     */
    function supportCouponsEnabled() external view returns (bool);

    /**
     * @notice Returns the active Model B campaign coupon split configuration.
     */
    function campaignSplitConfig() external view returns (CampaignSplitConfig memory);
}
