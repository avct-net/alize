// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ICampaignImpactModule} from "../interfaces/ICampaignImpactModule.sol";
import {ICampaign} from "../interfaces/ICampaign.sol";
import {
    MemberType,
    GeoLocation,
    Campaign,
    RECORDER_ROLE,
    UnauthorizedCaller,
    ZeroAddressNotAllowed,
    CouponAlreadyCorrected,
    CampaignActionAlreadyRecorded
} from "../types/AlizeTypes.sol";

interface IResilienceCore {
    function campaignManager() external view returns (ICampaign);

    function ircCouponSignalCap() external view returns (uint256);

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
        );

    function accrueCappedIceFinancial(address account, uint256 amount) external returns (uint256);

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
 * @title CampaignImpactModule
 * @author Alize Chain
 * @notice Isolated campaign IRC/ICE impact adapter extracted from ResilienceIndex.
 * @dev Handles campaign education hosting, DAO threshold crossing, campaign coupon delta/reversal,
 *      converted referral signals (Objective 2.1), and campaign orientation bonuses, writing member
 *      and period pillar deltas back to ResilienceIndex via `applyPillarSignal`.
 */
contract CampaignImpactModule is AccessControl, ICampaignImpactModule {
    struct CampaignCouponDeltaRecord {
        bool recorded;
        bool corrected;
        uint256 buyerFinancialDelta;
        uint256 buyerReliabilityDelta;
        uint256 buyerOrientationDelta;
        uint256 ircSupportDelta;
        uint256 targetOrientationDelta;
    }

    IResilienceCore public immutable resilienceIndex;

    mapping(bytes32 actionId => bool) private _recordedHostingActions;
    mapping(bytes32 couponId => CampaignCouponDeltaRecord) private _campaignCouponDeltas;

    modifier onlyRecorder() {
        _checkRecorder();
        _;
    }

    function _checkRecorder() private view {
        if (!hasRole(RECORDER_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
    }

    constructor(address resilienceIndex_, address admin) {
        if (resilienceIndex_ == address(0) || admin == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        resilienceIndex = IResilienceCore(resilienceIndex_);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(RECORDER_ROLE, resilienceIndex_);
    }

    /**
     * @inheritdoc ICampaignImpactModule
     */
    function recordCampaignHosting(
        address host,
        uint256 campaignId,
        bytes32 actionId,
        GeoLocation calldata location
    ) external onlyRecorder returns (bytes32 geoKey) {
        if (host == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (_recordedHostingActions[actionId]) {
            revert CampaignActionAlreadyRecorded(actionId);
        }
        _recordedHostingActions[actionId] = true;

        bytes32 regionKey;
        bytes32 countryKey;
        (geoKey, regionKey, countryKey) = _unpackGeo(location);

        _emitSignal(host, campaignId, false, true, geoKey, regionKey, countryKey, 1, 250);
        _emitSignal(host, campaignId, false, true, geoKey, regionKey, countryKey, 3, 75);
        _emitSignal(host, campaignId, true, true, geoKey, regionKey, countryKey, 2, 150);
        _emitSignal(host, campaignId, true, true, geoKey, regionKey, countryKey, 3, 250);

        ICampaign cm = resilienceIndex.campaignManager();
        if (campaignId > 0 && address(cm) != address(0)) {
            try cm.onEducationHosting(campaignId) {} catch {}
        }
    }

    /**
     * @inheritdoc ICampaignImpactModule
     */
    function recordDaoThresholdReached(
        address structure,
        GeoLocation calldata location
    ) external onlyRecorder returns (bool recorded, uint256 campaignId, bytes32 geoKey) {
        ICampaign cm = resilienceIndex.campaignManager();
        if (address(cm) == address(0)) {
            return (false, 0, bytes32(0));
        }
        campaignId = cm.activeCampaignId();
        if (campaignId == 0) {
            return (false, 0, bytes32(0));
        }

        (bool registered, MemberType mType, , , , ) = resilienceIndex.getMemberMeta(structure);
        if (!registered || !_isDaoTargetType(mType)) {
            return (false, 0, bytes32(0));
        }
        if (!cm.onDaoThresholdReached(campaignId, structure)) {
            return (false, 0, bytes32(0));
        }

        bytes32 regionKey;
        bytes32 countryKey;
        (geoKey, regionKey, countryKey) = _unpackGeo(location);

        _emitSignal(structure, campaignId, true, true, geoKey, regionKey, countryKey, 1, 200);
        _emitSignal(structure, campaignId, true, true, geoKey, regionKey, countryKey, 5, 200);

        return (true, campaignId, geoKey);
    }

    /**
     * @inheritdoc ICampaignImpactModule
     */
    function recordCampaignCoupon(
        uint256 campaignId,
        address buyer,
        address boostTarget,
        bytes32 couponId,
        uint256 fiatAmountEur,
        GeoLocation calldata buyerLoc,
        GeoLocation calldata targetLoc
    ) external onlyRecorder returns (bytes32 ircGeoKey, bytes32 iceGeoKey) {
        CampaignCouponDeltaRecord storage rec = _campaignCouponDeltas[couponId];

        {
            uint256 financialDelta = resilienceIndex.accrueCappedIceFinancial(buyer, fiatAmountEur);
            uint256 orientationDelta = (boostTarget != address(0) &&
                _isOrientationBonusEligible(campaignId, boostTarget))
                ? 100
                : 0;

            rec.recorded = true;
            rec.corrected = false;
            rec.buyerFinancialDelta = financialDelta;
            rec.buyerReliabilityDelta = 75;
            rec.buyerOrientationDelta = orientationDelta;
            rec.ircSupportDelta = _computeCappedDelta(fiatAmountEur, resilienceIndex.ircCouponSignalCap());
            rec.targetOrientationDelta = orientationDelta;
        }

        iceGeoKey = _syncCampaignCouponIce(campaignId, buyer, rec, buyerLoc, true);
        ircGeoKey = _syncCampaignCouponIrc(campaignId, boostTarget, rec, targetLoc, true);
    }

    /**
     * @inheritdoc ICampaignImpactModule
     */
    function correctCampaignCoupon(
        uint256 campaignId,
        address buyer,
        address boostTarget,
        bytes32 couponId,
        GeoLocation calldata buyerLoc,
        GeoLocation calldata targetLoc
    ) external onlyRecorder returns (bool corrected) {
        CampaignCouponDeltaRecord storage rec = _campaignCouponDeltas[couponId];
        if (!rec.recorded) {
            return false;
        }
        if (rec.corrected) {
            revert CouponAlreadyCorrected(couponId);
        }
        rec.corrected = true;

        _syncCampaignCouponIce(campaignId, buyer, rec, buyerLoc, false);
        _syncCampaignCouponIrc(campaignId, boostTarget, rec, targetLoc, false);
        return true;
    }

    /**
     * @inheritdoc ICampaignImpactModule
     */
    function onActivityRecorded(
        address member,
        uint256 serviceId,
        bool firstActivity,
        bytes32 geoKey,
        bytes32 regionKey,
        bytes32 countryKey
    ) external onlyRecorder {
        ICampaign cm = resilienceIndex.campaignManager();
        if (address(cm) == address(0)) {
            return;
        }
        uint256 cId = cm.activeCampaignId();
        if (cId == 0) {
            return;
        }

        if (firstActivity) {
            (, , address sponsor, , , ) = resilienceIndex.getMemberMeta(member);
            bool convertedReferral = false;
            bytes32 sGeo;
            bytes32 sReg;
            bytes32 sCountry;
            if (sponsor != address(0)) {
                (convertedReferral, , , sGeo, sReg, sCountry) = resilienceIndex.getMemberMeta(sponsor);
            }
            try cm.onMemberFirstActivity(cId, convertedReferral) {} catch {}
            if (convertedReferral && cm.getCampaign(cId).tracksCommunityGoal) {
                _emitSignal(sponsor, cId, false, true, sGeo, sReg, sCountry, 1, 150);
                _emitSignal(sponsor, cId, false, true, sGeo, sReg, sCountry, 2, 100);
            }
        }

        if (cm.isCampaignService(cId, serviceId)) {
            _emitSignal(member, cId, true, true, geoKey, regionKey, countryKey, 0, 100);
            _emitSignal(member, cId, false, true, geoKey, regionKey, countryKey, 2, 100);
            try cm.onEducationAction(cId) {} catch {}
        }
    }

    /**
     * @inheritdoc ICampaignImpactModule
     */
    function onDonationRecorded(
        address patron,
        address beneficiary,
        GeoLocation calldata patronLocation,
        bytes32 benGeoKey,
        bytes32 benRegionKey,
        bytes32 benCountryKey
    ) external onlyRecorder {
        ICampaign cm = resilienceIndex.campaignManager();
        if (address(cm) == address(0)) {
            return;
        }
        uint256 cId = cm.activeCampaignId();
        if (!_isOrientationBonusEligible(cId, beneficiary)) {
            return;
        }

        (bytes32 pGeoKey, bytes32 pRegionKey, bytes32 pCountryKey) = _unpackGeo(patronLocation);
        _emitSignal(patron, cId, false, true, pGeoKey, pRegionKey, pCountryKey, 2, 100);
        _emitSignal(patron, cId, false, true, pGeoKey, pRegionKey, pCountryKey, 3, 75);
        _emitSignal(beneficiary, cId, true, true, benGeoKey, benRegionKey, benCountryKey, 4, 100);
    }

    function _syncCampaignCouponIce(
        uint256 campaignId,
        address buyer,
        CampaignCouponDeltaRecord storage rec,
        GeoLocation calldata buyerLoc,
        bool isAdd
    ) private returns (bytes32 geoKey) {
        bytes32 regionKey;
        bytes32 countryKey;
        (geoKey, regionKey, countryKey) = _unpackGeo(buyerLoc);

        _emitSignal(buyer, campaignId, false, isAdd, geoKey, regionKey, countryKey, 0, rec.buyerFinancialDelta);
        _emitSignal(buyer, campaignId, false, isAdd, geoKey, regionKey, countryKey, 3, rec.buyerReliabilityDelta);
        if (rec.buyerOrientationDelta > 0) {
            _emitSignal(buyer, campaignId, false, isAdd, geoKey, regionKey, countryKey, 2, rec.buyerOrientationDelta);
        }
    }

    function _syncCampaignCouponIrc(
        uint256 campaignId,
        address boostTarget,
        CampaignCouponDeltaRecord storage rec,
        GeoLocation calldata targetLoc,
        bool isAdd
    ) private returns (bytes32 geoKey) {
        bytes32 regionKey;
        bytes32 countryKey;
        (geoKey, regionKey, countryKey) = _unpackGeo(targetLoc);

        uint256 totalSupport = rec.ircSupportDelta + rec.targetOrientationDelta;
        _emitSignal(boostTarget, campaignId, true, isAdd, geoKey, regionKey, countryKey, 4, totalSupport);
    }

    function _emitSignal(
        address member,
        uint256 campaignId,
        bool isIrc,
        bool isAdd,
        bytes32 g,
        bytes32 r,
        bytes32 c,
        uint256 p,
        uint256 d
    ) private {
        resilienceIndex.applyPillarSignal(member, isIrc, isAdd, p, d, g, r, c);
        ICampaign cm = resilienceIndex.campaignManager();
        if (campaignId == 0 || d == 0 || address(cm) == address(0)) return;
        try cm.recordCampaignPillarDelta(campaignId, isIrc, isAdd, g, r, c, p, d) {} catch {}
    }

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
        ICampaign cm = resilienceIndex.campaignManager();
        if (campaignId == 0 || address(cm) == address(0)) {
            return false;
        }
        (bool registered, MemberType mType, , , , ) = resilienceIndex.getMemberMeta(beneficiary);
        if (!registered || !_isBoostableDaoTargetType(mType)) {
            return false;
        }
        Campaign memory c = cm.getCampaign(campaignId);
        if (!c.tracksDaoThresholdGoal) {
            return false;
        }
        return !cm.hasReachedDaoThreshold(campaignId, beneficiary);
    }

    function _computeCappedDelta(uint256 amount, uint256 cap) private pure returns (uint256) {
        if (amount == 0 || cap == 0) {
            return 0;
        }
        uint256 scaled = 50 + (amount / 1 ether) * 5;
        return scaled > cap ? cap : scaled;
    }

    function _unpackGeo(GeoLocation calldata loc) private pure returns (bytes32 g, bytes32 r, bytes32 c) {
        g = keccak256(abi.encode(loc.countryCode, loc.regionCode, loc.subdivisionCode));
        r = loc.regionCode != bytes3(0) ? keccak256(abi.encode(loc.countryCode, loc.regionCode)) : bytes32(0);
        c = keccak256(abi.encode(loc.countryCode));
    }
}
