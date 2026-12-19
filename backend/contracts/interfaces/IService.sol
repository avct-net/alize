// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessRequest, GeoLocation, ServiceLocationRule, ServiceRewardConfig} from "../types/AlizeTypes.sol";

/**
 * @title IService
 * @author Alize Chain
 * @notice Interface for ActionValidator handling EIP-712 QR code service validations and realizations.
 */
interface IService {
    /**
     * @notice Emitted when a QR code AccessRequest is validated and rewarded.
     * @param member Member address.
     * @param cardId MembershipCard token ID.
     * @param serviceId Validated service category ID.
     * @param venue Venue or operator address.
     * @param geoKey Territorial key of the action.
     */
    event ActionValidated(
        address indexed member,
        uint256 indexed cardId,
        uint256 indexed serviceId,
        address venue,
        bytes32 geoKey
    );

    /**
     * @notice Emitted when EditorialImpactIndex satellite module address is updated.
     */
    event EditorialImpactIndexUpdated(address indexed editorialImpactIndex);

    /**
     * @notice Emitted when a deferred anti-farming impact module is registered or updated for a domain.
     */
    event ImpactModuleUpdated(
        bytes32 indexed domainId,
        address indexed module,
        bool isIrc,
        uint8 primaryPillar,
        uint8 secondaryPillar,
        uint16 secondaryRatioBps
    );

    /**
     * @notice Emitted when a validated news action (QR scan or share) atomically updates
     *         EditorialImpactIndex and modulates the publishing structure's global IRC.
     */
    event NewsActionValidated(
        bytes32 indexed newsId,
        address indexed member,
        address indexed author,
        uint256 serviceId,
        uint16 multiplierBps,
        uint16 newSubIrcBps
    );

    /**
     * @notice Emitted when any deferred anti-farming impact action is atomically validated and routed.
     */
    event DeferredActionValidated(
        bytes32 indexed domainId,
        bytes32 indexed targetId,
        address indexed member,
        address beneficiary,
        uint256 serviceId,
        uint16 multiplierBps,
        uint16 subScoreBps
    );

    /**
     * @notice Emitted when reward payouts for a serviceId are updated.
     * @param serviceId Service identifier.
     * @param memberReward ALZE reward for the member.
     * @param venueReward ALZE reward for the venue.
     * @param foundationReward ALZE reward for the Treasury.
     */
    event ServiceRewardConfigUpdated(
        uint256 indexed serviceId,
        uint256 memberReward,
        uint256 venueReward,
        uint256 foundationReward
    );

    /**
     * @notice Emitted when geographic matching rules for a serviceId are updated.
     * @param serviceId Service identifier.
     * @param venueMatchRequired Whether action location must match registered venue location.
     * @param offSiteAllowed Whether off-site actions are explicitly permitted.
     */
    event ServiceLocationRuleUpdated(
        uint256 indexed serviceId,
        bool venueMatchRequired,
        bool offSiteAllowed
    );

    /**
     * @notice Emitted when the service reward reserve receives ALZE funding.
     * @param funder Funding address.
     * @param amount ALZE amount funded.
     */
    event ServiceReserveFunded(address indexed funder, uint256 amount);

    /**
     * @notice Validates a member's EIP-712 QR AccessRequest (ECDSA or ERC-1271), transfers rewards from reserve, and records IRC activity.
     * @param request AccessRequest struct signed by the member.
     * @param signature EIP-712 / ERC-1271 signature bytes.
     */
    function validateAction(AccessRequest calldata request, bytes calldata signature) external;

    /**
     * @notice Validates a news-linked EIP-712 QR scan or share, atomically recording verified usage
     *         in EditorialImpactIndex and modulating the publishing structure's global IRC.
     */
    function validateNewsAction(
        AccessRequest calldata request,
        bytes calldata signature,
        bytes32 newsId
    ) external;

    /**
     * @notice Generic entry point for any domain-registered deferred anti-farming impact module
     *         (e.g. EDITORIAL, MEDIATION, CURATION, ARCHIVE...).
     */
    function validateDeferredAction(
        AccessRequest calldata request,
        bytes calldata signature,
        bytes32 domainId,
        bytes32 targetId
    ) external;

    /**
     * @notice Configures the isolated EditorialImpactIndex contract for atomic news impact hooks.
     */
    function setEditorialImpactIndex(address editorialImpactIndex_) external;

    /**
     * @notice Registers or updates a plug-and-play deferred anti-farming impact module for `domainId`.
     *         Restricted to DEFAULT_ADMIN_ROLE or DAO_ROLE.
     */
    function setImpactModule(
        bytes32 domainId,
        address module,
        bool isIrc,
        uint8 primaryPillar,
        uint8 secondaryPillar,
        uint16 secondaryRatioBps
    ) external;

    /**
     * @notice Records a unique completed cultural realization on-chain. Restricted to MODERATOR_ROLE.
     * @param member Member address credited with the realization.
     * @param realizationId Unique realization identifier.
     * @param location Territorial location where the realization took place.
     */
    function recordRealization(address member, bytes32 realizationId, GeoLocation calldata location) external;

    /**
     * @notice Records a campaign workshop, conference, mediation, or Web3 educational game hosting action (ICE pillar 1).
     * @param host Organizing member / trainer / venue address.
     * @param campaignId Active campaign identifier.
     * @param actionId Unique hosting action identifier (anti-replay).
     * @param location Territorial location of the hosting action.
     */
    function recordCampaignHosting(
        address host,
        uint256 campaignId,
        bytes32 actionId,
        GeoLocation calldata location
    ) external;

    /**
     * @notice Transfers ALZE into the ActionValidator service reward reserve.
     * @param amount ALZE amount to deposit into reserve.
     */
    function fundRewardReserve(uint256 amount) external;

    /**
     * @notice Configures reward amounts per validated action for `serviceId`. Restricted to DEFAULT_ADMIN_ROLE.
     * @param serviceId Service identifier.
     * @param memberReward ALZE reward paid to member.
     * @param venueReward ALZE reward paid to venue.
     * @param foundationReward ALZE reward paid to Treasury.
     */
    function setServiceRewardConfig(
        uint256 serviceId,
        uint256 memberReward,
        uint256 venueReward,
        uint256 foundationReward
    ) external;

    /**
     * @notice Configures territorial matching rules for `serviceId`. Restricted to DEFAULT_ADMIN_ROLE.
     * @param serviceId Service identifier.
     * @param venueMatchRequired True if location must match registered venue location.
     * @param offSiteAllowed True if off-site actions are permitted for this service.
     */
    function setServiceLocationRule(
        uint256 serviceId,
        bool venueMatchRequired,
        bool offSiteAllowed
    ) external;

    /**
     * @notice Returns the location rule configured for `serviceId`.
     * @param serviceId Service identifier.
     * @return ServiceLocationRule struct.
     */
    function getServiceLocationRule(uint256 serviceId) external view returns (ServiceLocationRule memory);

    /**
     * @notice Returns the reward configuration for `serviceId`.
     * @param serviceId Service identifier.
     * @return ServiceRewardConfig struct.
     */
    function getServiceRewardConfig(uint256 serviceId) external view returns (ServiceRewardConfig memory);

    /**
     * @notice Returns current ALZE balance held as service reward reserve.
     * @return Reserve ALZE balance.
     */
    function rewardReserve() external view returns (uint256);
}
