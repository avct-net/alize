// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IService} from "../interfaces/IService.sol";
import {IMembershipCard} from "../interfaces/IMembershipCard.sol";
import {IMembershipRegistry} from "../interfaces/IMembershipRegistry.sol";
import {IResilience} from "../interfaces/IResilience.sol";
import {
    AccessRequest,
    GeoLocation,
    ServiceLocationRule,
    ServiceRewardConfig,
    MODERATOR_ROLE,
    ZeroAddressNotAllowed,
    ZeroAmountNotAllowed,
    MemberNotActive,
    InvalidCardId,
    UnsupportedCountry,
    UnsupportedSubdivision,
    LocationMismatch,
    InsufficientRewardReserve,
    DeadlineExpired,
    NonceAlreadyUsed,
    InvalidSignature
} from "../types/AlizeTypes.sol";

/**
 * @title ActionValidator
 * @author Alize Chain
 * @notice Validates EIP-712 dynamic QR code AccessRequests (ECDSA & ERC-1271), enforces service
 *         geographic rules, distributes pre-funded ALZE service rewards, and logs IRC activities.
 * @dev Never mints tokens; rewards strictly draw from the pre-funded ALZE balance held by this contract.
 */
contract ActionValidator is AccessControl, ReentrancyGuard, EIP712, IService {
    using SafeERC20 for IERC20;

    /// @notice EIP-712 typehash for nested GeoLocation struct.
    bytes32 public constant GEO_LOCATION_TYPEHASH =
        keccak256("GeoLocation(bytes2 countryCode,bytes3 regionCode,bytes3 subdivisionCode)");

    /// @notice EIP-712 typehash for AccessRequest referencing GeoLocation.
    bytes32 public constant ACCESS_REQUEST_TYPEHASH =
        keccak256(
            "AccessRequest(address member,uint256 cardId,uint256 serviceId,address venue,GeoLocation location,uint256 nonce,uint256 deadline)GeoLocation(bytes2 countryCode,bytes3 regionCode,bytes3 subdivisionCode)"
        );

    /// @notice ALZE token contract.
    IERC20 public immutable alzeToken;

    /// @notice MembershipCard SBT contract.
    IMembershipCard public immutable membershipCard;

    /// @notice MembershipRegistry contract validating locations and member status.
    IMembershipRegistry public immutable membershipRegistry;

    /// @notice ResilienceIndex contract recording validated activities and realizations.
    IResilience public immutable resilienceIndex;

    /// @notice Treasury address receiving foundation service reward shares.
    address public immutable treasury;

    /// @dev Consumed EIP-712 nonces per member signer.
    mapping(address member => mapping(uint256 nonce => bool)) private _usedNonces;

    /// @dev Reward configuration indexed by serviceId.
    mapping(uint256 serviceId => ServiceRewardConfig) private _serviceRewards;

    /// @dev Geographic validation rule indexed by serviceId.
    mapping(uint256 serviceId => ServiceLocationRule) private _serviceLocationRules;

    /**
     * @notice Initializes ActionValidator with immutable protocol dependencies and interim admin multisig.
     * @param alzeToken_ ALZE token contract address.
     * @param membershipCard_ MembershipCard SBT contract address.
     * @param membershipRegistry_ MembershipRegistry contract address.
     * @param resilienceIndex_ ResilienceIndex contract address.
     * @param treasury_ AlizeTreasury contract address.
     * @param admin Interim multisig address receiving `DEFAULT_ADMIN_ROLE` and `MODERATOR_ROLE`.
     */
    constructor(
        address alzeToken_,
        address membershipCard_,
        address membershipRegistry_,
        address resilienceIndex_,
        address treasury_,
        address admin
    ) EIP712("AlizeActionValidator", "1") {
        if (
            alzeToken_ == address(0) ||
            membershipCard_ == address(0) ||
            membershipRegistry_ == address(0) ||
            resilienceIndex_ == address(0) ||
            treasury_ == address(0) ||
            admin == address(0)
        ) {
            revert ZeroAddressNotAllowed();
        }
        alzeToken = IERC20(alzeToken_);
        membershipCard = IMembershipCard(membershipCard_);
        membershipRegistry = IMembershipRegistry(membershipRegistry_);
        resilienceIndex = IResilience(resilienceIndex_);
        treasury = treasury_;

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MODERATOR_ROLE, admin);
    }

    /**
     * @inheritdoc IService
     */
    function validateAction(AccessRequest calldata request, bytes calldata signature) external nonReentrant {
        if (request.member == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (block.timestamp > request.deadline) {
            revert DeadlineExpired(request.deadline, block.timestamp);
        }
        if (_usedNonces[request.member][request.nonce]) {
            revert NonceAlreadyUsed(request.member, request.nonce);
        }
        if (!membershipRegistry.isActive(request.member)) {
            revert MemberNotActive(request.member);
        }
        if (!membershipCard.isValid(request.cardId) || membershipCard.cardOf(request.member) != request.cardId) {
            revert InvalidCardId(request.cardId);
        }
        if (
            !membershipRegistry.isSupportedLocation(
                request.location.countryCode,
                request.location.regionCode,
                request.location.subdivisionCode
            )
        ) {
            if (request.location.subdivisionCode == bytes3(0)) {
                revert UnsupportedCountry(request.location.countryCode);
            }
            revert UnsupportedSubdivision(request.location.countryCode, request.location.subdivisionCode);
        }

        bytes32 providedGeoKey = keccak256(
            abi.encode(request.location.countryCode, request.location.regionCode, request.location.subdivisionCode)
        );
        _enforceServiceLocationRule(request.serviceId, request.venue, providedGeoKey);

        bytes32 locationHash = keccak256(
            abi.encode(
                GEO_LOCATION_TYPEHASH,
                request.location.countryCode,
                request.location.regionCode,
                request.location.subdivisionCode
            )
        );
        bytes32 structHash = keccak256(
            abi.encode(
                ACCESS_REQUEST_TYPEHASH,
                request.member,
                request.cardId,
                request.serviceId,
                request.venue,
                locationHash,
                request.nonce,
                request.deadline
            )
        );
        bytes32 digest = _hashTypedDataV4(structHash);
        if (!SignatureChecker.isValidSignatureNow(request.member, digest, signature)) {
            revert InvalidSignature();
        }

        ServiceRewardConfig memory cfg = _serviceRewards[request.serviceId];
        uint256 totalReward = cfg.memberReward + cfg.venueReward + cfg.foundationReward;
        uint256 reserve = alzeToken.balanceOf(address(this));
        if (reserve < totalReward) {
            revert InsufficientRewardReserve(reserve, totalReward);
        }

        // Effects
        _usedNonces[request.member][request.nonce] = true;

        // Interactions
        if (cfg.memberReward > 0) {
            alzeToken.safeTransfer(request.member, cfg.memberReward);
        }
        if (cfg.venueReward > 0 && request.venue != address(0)) {
            alzeToken.safeTransfer(request.venue, cfg.venueReward);
        } else if (cfg.venueReward > 0) {
            alzeToken.safeTransfer(treasury, cfg.venueReward);
        }
        if (cfg.foundationReward > 0) {
            alzeToken.safeTransfer(treasury, cfg.foundationReward);
        }

        resilienceIndex.recordActivity(request.member, request.serviceId, request.location);

        emit ActionValidated(request.member, request.cardId, request.serviceId, request.venue, providedGeoKey);
    }

    /**
     * @inheritdoc IService
     */
    function recordRealization(
        address member,
        bytes32 realizationId,
        GeoLocation calldata location
    ) external onlyRole(MODERATOR_ROLE) nonReentrant {
        if (member == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (!membershipRegistry.isActive(member)) {
            revert MemberNotActive(member);
        }
        if (
            !membershipRegistry.isSupportedLocation(
                location.countryCode,
                location.regionCode,
                location.subdivisionCode
            )
        ) {
            if (location.subdivisionCode == bytes3(0)) {
                revert UnsupportedCountry(location.countryCode);
            }
            revert UnsupportedSubdivision(location.countryCode, location.subdivisionCode);
        }
        resilienceIndex.recordRealization(member, realizationId, location);
    }

    /**
     * @inheritdoc IService
     */
    function recordCampaignHosting(
        address host,
        uint256 campaignId,
        bytes32 actionId,
        GeoLocation calldata location
    ) external onlyRole(MODERATOR_ROLE) nonReentrant {
        if (host == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (!membershipRegistry.isActive(host)) {
            revert MemberNotActive(host);
        }
        if (
            !membershipRegistry.isSupportedLocation(
                location.countryCode,
                location.regionCode,
                location.subdivisionCode
            )
        ) {
            if (location.subdivisionCode == bytes3(0)) {
                revert UnsupportedCountry(location.countryCode);
            }
            revert UnsupportedSubdivision(location.countryCode, location.subdivisionCode);
        }
        resilienceIndex.recordCampaignHosting(host, campaignId, actionId, location);
    }

    /**
     * @inheritdoc IService
     */
    function fundRewardReserve(uint256 amount) external nonReentrant {
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }
        alzeToken.safeTransferFrom(msg.sender, address(this), amount);
        emit ServiceReserveFunded(msg.sender, amount);
    }

    /**
     * @inheritdoc IService
     */
    function setServiceRewardConfig(
        uint256 serviceId,
        uint256 memberReward,
        uint256 venueReward,
        uint256 foundationReward
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _serviceRewards[serviceId] = ServiceRewardConfig({
            memberReward: memberReward,
            venueReward: venueReward,
            foundationReward: foundationReward
        });
        emit ServiceRewardConfigUpdated(serviceId, memberReward, venueReward, foundationReward);
    }

    /**
     * @inheritdoc IService
     */
    function setServiceLocationRule(
        uint256 serviceId,
        bool venueMatchRequired,
        bool offSiteAllowed
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _serviceLocationRules[serviceId] = ServiceLocationRule({
            configured: true,
            venueMatchRequired: venueMatchRequired,
            offSiteAllowed: offSiteAllowed
        });
        emit ServiceLocationRuleUpdated(serviceId, venueMatchRequired, offSiteAllowed);
    }

    /**
     * @inheritdoc IService
     */
    function getServiceLocationRule(uint256 serviceId) external view returns (ServiceLocationRule memory) {
        return _serviceLocationRules[serviceId];
    }

    /**
     * @inheritdoc IService
     */
    function getServiceRewardConfig(uint256 serviceId) external view returns (ServiceRewardConfig memory) {
        return _serviceRewards[serviceId];
    }

    /**
     * @inheritdoc IService
     */
    function rewardReserve() external view returns (uint256) {
        return alzeToken.balanceOf(address(this));
    }

    /**
     * @notice Enforces service-level territorial matching against the venue's registered implantation.
     * @param serviceId Service identifier.
     * @param venue Venue address in the AccessRequest.
     * @param providedGeoKey Hash of the location signed in the AccessRequest.
     */
    function _enforceServiceLocationRule(uint256 serviceId, address venue, bytes32 providedGeoKey) private view {
        if (venue == address(0) || !membershipRegistry.isRegistered(venue)) {
            return;
        }

        ServiceLocationRule memory rule = _serviceLocationRules[serviceId];
        bool matchRequired = rule.configured ? rule.venueMatchRequired : true;
        if (!matchRequired || rule.offSiteAllowed) {
            return;
        }

        GeoLocation memory venueLoc = membershipRegistry.memberLocationOf(venue);
        bytes32 expectedGeoKey = keccak256(
            abi.encode(venueLoc.countryCode, venueLoc.regionCode, venueLoc.subdivisionCode)
        );
        if (providedGeoKey != expectedGeoKey) {
            revert LocationMismatch(expectedGeoKey, providedGeoKey);
        }
    }
}
