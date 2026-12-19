// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {GeoLocation} from "../types/AlizeTypes.sol";

/**
 * @title ICampaignImpactModule
 * @author Alize Chain
 * @notice Isolated module managing campaign-scoped IRC/ICE impact accounting:
 *         education hosting, DAO threshold crossing, campaign coupon delta/reversal,
 *         converted referral credits, and campaign orientation bonuses.
 */
interface ICampaignImpactModule {
    function recordCampaignHosting(
        address host,
        uint256 campaignId,
        bytes32 actionId,
        GeoLocation calldata location
    ) external returns (bytes32 geoKey);

    function recordDaoThresholdReached(
        address structure,
        GeoLocation calldata location
    ) external returns (bool recorded, uint256 campaignId, bytes32 geoKey);

    function recordCampaignCoupon(
        uint256 campaignId,
        address buyer,
        address boostTarget,
        bytes32 couponId,
        uint256 fiatAmountEur,
        GeoLocation calldata buyerLoc,
        GeoLocation calldata targetLoc
    ) external returns (bytes32 ircGeoKey, bytes32 iceGeoKey);

    function correctCampaignCoupon(
        uint256 campaignId,
        address buyer,
        address boostTarget,
        bytes32 couponId,
        GeoLocation calldata buyerLoc,
        GeoLocation calldata targetLoc
    ) external returns (bool corrected);

    function onActivityRecorded(
        address member,
        uint256 serviceId,
        bool firstActivity,
        bytes32 geoKey,
        bytes32 regionKey,
        bytes32 countryKey
    ) external;

    function onDonationRecorded(
        address patron,
        address beneficiary,
        GeoLocation calldata patronLocation,
        bytes32 benGeoKey,
        bytes32 benRegionKey,
        bytes32 benCountryKey
    ) external;
}
