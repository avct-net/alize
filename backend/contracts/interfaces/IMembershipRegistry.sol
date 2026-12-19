// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {
    MemberType,
    MemberStatus,
    VerificationLevel,
    GeoLocation,
    MemberProfile,
    FeeConfig,
    PaymentAttestation
} from "../types/AlizeTypes.sol";
import {IGeographyErrors} from "./IGeographyRegistry.sol";

/**
 * @title IMembershipRegistry
 * @author Alize Chain
 * @notice Interface for the canonical member registry and native multi-country geographic repository.
 */
interface IMembershipRegistry is IGeographyErrors {
    /**
     * @notice Emitted upon successful atomic registration of a new member.
     * @param member Registered member EOA.
     * @param memberType Assigned MemberType.
     * @param wallet Deployed AlizeWallet clone address.
     * @param cardId Minted Soulbound MembershipCard token ID.
     * @param geoKey Canonical location key keccak256(abi.encode(countryCode, subdivisionCode)).
     */
    event MemberRegistered(
        address indexed member,
        MemberType indexed memberType,
        address wallet,
        uint256 cardId,
        bytes32 geoKey
    );

    /**
     * @notice Emitted when a member's active state is modified by moderation/governance.
     * @param member Target member address.
     * @param active New active status.
     */
    event MemberActiveStateUpdated(address indexed member, bool active);

    /**
     * @notice Emitted when a member's honorary status is modified.
     * @param member Target member address.
     * @param status New honorary MemberStatus.
     */
    event MemberStatusUpdated(address indexed member, MemberStatus status);

    /**
     * @notice Emitted when a member's off-chain verification progression is recorded on-chain.
     * @param member Target member address.
     * @param level New VerificationLevel.
     * @param verificationRef Off-chain verification reference hash.
     */
    event VerificationLevelUpdated(address indexed member, VerificationLevel level, bytes32 verificationRef);

    /**
     * @notice Emitted when a member's administrative geographic implantation is updated.
     * @param member Target member address.
     * @param oldGeoKey Previous canonical location key.
     * @param newGeoKey New canonical location key.
     * @param updatedAt Timestamp of the update.
     */
    event MemberLocationUpdated(
        address indexed member,
        bytes32 indexed oldGeoKey,
        bytes32 indexed newGeoKey,
        uint64 updatedAt
    );

    /**
     * @notice Emitted when country support or subdivision requirement changes.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param supported Whether the country is enabled.
     * @param requiresSubdivision Whether subdivisions are mandatory for this country.
     */
    event CountrySupportUpdated(bytes2 indexed countryCode, bool supported, bool requiresSubdivision);

    /**
     * @notice Emitted when region support changes for a country.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code (e.g. 2-digit INSEE code for FR).
     * @param supported Whether the region is enabled.
     */
    event RegionSupportUpdated(
        bytes2 indexed countryCode,
        bytes3 indexed regionCode,
        bool supported
    );

    /**
     * @notice Emitted when subdivision support changes for a country.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Parent region code (or bytes3(0) if unattached).
     * @param subdivisionCode ISO 3166-2 local subdivision code.
     * @param supported Whether the subdivision is enabled.
     */
    event SubdivisionSupportUpdated(
        bytes2 indexed countryCode,
        bytes3 indexed regionCode,
        bytes3 indexed subdivisionCode,
        bool supported
    );

    /**
     * @notice Emitted when membership fee configuration is updated.
     * @param registrationFeeEur Fiat registration fee in EUR (18 decimals).
     * @param foundationShareBps Foundation share in BPS.
     * @param memberShareBps Member probation share in BPS.
     * @param collectivelyBoostShareBps CollectivelyBoost share in BPS.
     */
    event FeeConfigUpdated(
        uint256 registrationFeeEur,
        uint16 foundationShareBps,
        uint16 memberShareBps,
        uint16 collectivelyBoostShareBps
    );

    /**
     * @notice Emitted when free soutien eligibility changes for a MemberType.
     * @param memberType Target MemberType.
     * @param allowed Whether the type is sponsorable.
     */
    event SponsorableTypeUpdated(MemberType indexed memberType, bool allowed);

    /**
     * @notice Emitted when membership collectivelyBoost eligibility changes for a MemberType.
     * @param memberType Target MemberType.
     * @param allowed Whether the type is boostable.
     */
    event BoostableTypeUpdated(MemberType indexed memberType, bool allowed);

    /**
     * @notice Emitted when support coupon eligibility changes for a MemberType.
     * @param memberType Target MemberType.
     * @param allowed Whether the type can be targeted by coupons.
     */
    event CouponTargetTypeUpdated(MemberType indexed memberType, bool allowed);

    /**
     * @notice Emitted when fixed parrainage primes are disbursed to sponsor and member.
     * @param sponsor Sponsor address.
     * @param member Newly registered member address.
     * @param amountEach Fixed bonus paid to each party.
     */
    event ParrainageBonusPaid(address indexed sponsor, address indexed member, uint256 amountEach);

    /**
     * @notice Emitted when probation duration is updated.
     * @param probationPeriod New probation duration in seconds.
     */
    event ProbationPeriodUpdated(uint64 probationPeriod);

    /**
     * @notice Emitted when rolling sponsorship cap parameters are updated.
     * @param cap Maximum sponsored registrations per period.
     * @param periodDuration Rolling period duration in seconds.
     */
    event SponsorshipCapUpdated(uint32 cap, uint64 periodDuration);

    /**
     * @notice Emitted when fixed parrainage bonus amount is updated.
     * @param amount New bonus amount per party in ALZE.
     */
    event ParrainageBonusAmountUpdated(uint256 amount);

    /**
     * @notice Emitted when the price oracle or staleness configuration is updated.
     * @param oracle Price oracle address.
     * @param maxStaleness Maximum allowed oracle age in seconds.
     */
    event PriceOracleUpdated(address indexed oracle, uint64 maxStaleness);

    /**
     * @notice Emitted when the Foundation fiat payment EIP-712 signer is updated.
     * @param signer Foundation payment signer address.
     */
    event FoundationPaymentSignerUpdated(address indexed signer);

    /**
     * @notice Emitted when the linked AlizeStaking contract address is updated.
     * @param staking AlizeStaking contract address.
     */
    event StakingContractUpdated(address indexed staking);

    /**
     * @notice Atomically registers a new member backed by an EIP-712 Foundation fiat payment attestation.
     * @param chosenType MemberType selected by the applicant (1..11).
     * @param metadataURI Off-chain metadata URI for the Soulbound MembershipCard.
     * @param location Mandatory administrative geographic implantation.
     * @param sponsor Optional active sponsor address (any MemberType, address(0) if none).
     * @param boostBeneficiary Optional boostable beneficiary receiving collectivelyBoost share (address(0) if none).
     * @param donationShareBps Donation share (0..10,000 BPS) applied to the boost delegation.
     * @param payment Fiat payment attestation struct.
     * @param paymentSignature EIP-712 signature from FoundationPaymentSigner.
     * @return wallet Address of the newly created AlizeWallet clone.
     * @return cardId Token ID of the newly minted MembershipCard SBT.
     */
    function registerMember(
        MemberType chosenType,
        string calldata metadataURI,
        GeoLocation calldata location,
        address sponsor,
        address boostBeneficiary,
        uint16 donationShareBps,
        PaymentAttestation calldata payment,
        bytes calldata paymentSignature
    ) external returns (address wallet, uint256 cardId);

    /**
     * @notice Suspends or reactivates a member without restricting sovereign fund withdrawals.
     * @param member Target member address.
     * @param active True to activate, false to suspend.
     */
    function setMemberActiveState(address member, bool active) external;

    /**
     * @notice Assigns an honorary status to a registered member.
     * @param member Target member address.
     * @param status Honorary MemberStatus to assign.
     */
    function setMemberStatus(address member, MemberStatus status) external;

    /**
     * @notice Records an updated off-chain verification level for a member.
     * @param member Target member address.
     * @param level Verification progression level.
     * @param verificationRef Reference hash of off-chain verification dossier.
     */
    function setVerificationLevel(address member, VerificationLevel level, bytes32 verificationRef) external;

    /**
     * @notice Atomically updates a member's geographic implantation and moves stock counters in ResilienceIndex.
     * @param member Target member address.
     * @param newLocation Validated new geographic implantation.
     */
    function setMemberLocation(address member, GeoLocation calldata newLocation) external;

    /**
     * @notice Configures support and subdivision requirement for an ISO 3166-1 alpha-2 country code.
     * @param countryCode Normalized uppercase ASCII country code.
     * @param supported True to enable, false to disable.
     * @param requiresSubdivision True if subdivision is mandatory.
     */
    function setCountrySupport(bytes2 countryCode, bool supported, bool requiresSubdivision) external;

    /**
     * @notice Configures support for a region code under a country.
     * @param countryCode Normalized uppercase ASCII country code.
     * @param regionCode Normalized uppercase ASCII alphanumeric region code.
     * @param supported True to enable, false to disable.
     */
    function setRegionSupport(bytes2 countryCode, bytes3 regionCode, bool supported) external;

    /**
     * @notice Configures support for an ISO 3166-2 local subdivision code under a country and parent region.
     * @param countryCode Normalized uppercase ASCII country code.
     * @param regionCode Parent region code (or bytes3(0) if unattached).
     * @param subdivisionCode Normalized uppercase ASCII alphanumeric subdivision code.
     * @param supported True to enable, false to disable.
     */
    function setSubdivisionSupport(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode,
        bool supported
    ) external;

    /**
     * @notice Returns the full packed MemberProfile for `member`.
     * @param member Member address.
     * @return MemberProfile struct.
     */
    function getProfile(address member) external view returns (MemberProfile memory);

    /**
     * @notice Returns whether `member` is registered.
     * @param member Target address.
     * @return True if registered.
     */
    function isRegistered(address member) external view returns (bool);

    /**
     * @notice Returns whether `member` is registered and active.
     * @param member Target address.
     * @return True if active.
     */
    function isActive(address member) external view returns (bool);

    /**
     * @notice Returns the MemberType of `member`.
     * @param member Target address.
     * @return MemberType value.
     */
    function memberType(address member) external view returns (MemberType);

    /**
     * @notice Returns the registration timestamp of `member`.
     * @param member Target address.
     * @return Registration timestamp.
     */
    function registeredAt(address member) external view returns (uint64);

    /**
     * @notice Returns the AlizeWallet address of `member`.
     * @param member Target address.
     * @return Wallet address.
     */
    function walletOf(address member) external view returns (address);

    /**
     * @notice Returns the declared geographic implantation of `member`.
     * @param member Target address.
     * @return GeoLocation struct.
     */
    function memberLocationOf(address member) external view returns (GeoLocation memory);

    /**
     * @notice Returns the immutable original sponsor of `member` (address(0) if none).
     * @param member Target address.
     * @return Sponsor address.
     */
    function sponsorOf(address member) external view returns (address);

    /**
     * @notice Returns whether `member` is registered, active, and belongs to `sponsorableTypes`.
     * @param member Target member address.
     * @return True if eligible for free soutien.
     */
    function isSponsorable(address member) external view returns (bool);

    /**
     * @notice Returns whether `member` is registered, active, and belongs to `boostableTypes`.
     * @param member Target member address.
     * @return True if eligible for membership collectivelyBoost.
     */
    function isBoostable(address member) external view returns (bool);

    /**
     * @notice Returns whether `member` is registered, active, and belongs to `couponTargetTypes`.
     * @param member Target member address.
     * @return True if eligible as a support coupon target.
     */
    function isCouponTarget(address member) external view returns (bool);

    /**
     * @notice Checks whether a country and region pair is currently enabled.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code.
     * @return True if currently supported.
     */
    function isSupportedRegion(bytes2 countryCode, bytes3 regionCode) external view returns (bool);

    /**
     * @notice Returns the parent region code bound to a (countryCode, subdivisionCode) pair.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param subdivisionCode ISO 3166-2 local subdivision code.
     * @return Parent region code (bytes3(0) if unattached).
     */
    function parentRegionOf(bytes2 countryCode, bytes3 subdivisionCode) external view returns (bytes3);

    /**
     * @notice Checks whether a (country, region, subdivision) triplet is currently valid for new operations.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code (or bytes3(0) if optional).
     * @param subdivisionCode ISO 3166-2 local code (or bytes3(0) if optional).
     * @return True if currently supported.
     */
    function isSupportedLocation(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (bool);

    /**
     * @notice Returns the current membership FeeConfig.
     * @return FeeConfig struct.
     */
    function feeConfig() external view returns (FeeConfig memory);

    /**
     * @notice Returns the current VerificationLevel of `member`.
     * @param member Target member address.
     * @return VerificationLevel value.
     */
    function verificationLevelOf(address member) external view returns (VerificationLevel);
}
