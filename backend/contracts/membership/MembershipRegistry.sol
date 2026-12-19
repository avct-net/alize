// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IMembershipRegistry} from "../interfaces/IMembershipRegistry.sol";
import {IGeographyRegistry} from "../interfaces/IGeographyRegistry.sol";
import {IWalletFactory} from "../interfaces/IWalletFactory.sol";
import {IAlizeWallet} from "../interfaces/IAlizeWallet.sol";
import {IMembershipCard} from "../interfaces/IMembershipCard.sol";
import {IAlizeTreasury} from "../interfaces/IAlizeTreasury.sol";
import {IResilience} from "../interfaces/IResilience.sol";
import {IAlizeStaking} from "../interfaces/IAlizeStaking.sol";
import {IPriceOracle} from "../interfaces/IPriceOracle.sol";
import {
    MemberType,
    MemberStatus,
    VerificationLevel,
    GeoLocation,
    MemberProfile,
    FeeConfig,
    PaymentAttestation,
    BPS_DENOMINATOR,
    MODERATOR_ROLE,
    DAO_ROLE,
    AlreadyRegistered,
    NotRegistered,
    InvalidMemberType,
    InvalidMemberStatus,
    InvalidSponsor,
    SponsorshipCapReached,
    InvalidFeeDistribution,
    InvalidFiatAmount,
    StaleOraclePrice,
    InvalidOraclePrice,
    InvalidLocationHash,
    InvalidSoutienBeneficiary,
    InvalidDonationShareBps,
    MemberTypeNotBoostable,
    ZeroAddressNotAllowed,
    DeadlineExpired,
    NonceAlreadyUsed,
    InvalidSignature
} from "../types/AlizeTypes.sol";

/**
 * @title MembershipRegistry
 * @author Alize Chain
 * @notice Canonical source of truth for member profiles, atomic fiat-backed onboarding,
 *         actor eligibility lists, and the native multi-country administrative geographic repository.
 * @dev Packs `MemberProfile` into exactly 3 storage slots (countryCode at offset 19, subdivisionCode at offset 21).
 */
contract MembershipRegistry is AccessControl, ReentrancyGuard, EIP712, IMembershipRegistry {
    using SafeERC20 for IERC20;

    /// @dev Rolling sponsorship cap window tracker per sponsor.
    struct SponsorshipTracker {
        uint64 windowStart;
        uint32 count;
    }

    /// @notice EIP-712 typehash for Foundation fiat payment attestations.
    bytes32 public constant PAYMENT_ATTESTATION_TYPEHASH =
        keccak256(
            "PaymentAttestation(address member,uint256 fiatAmountEur,bytes32 paymentRef,bytes32 locationHash,uint256 deadline,uint256 nonce)"
        );

    /// @notice Maximum allowed batch size for territorial configuration helpers.
    uint256 public constant MAX_GEO_BATCH_SIZE = 100;

    /// @notice WalletFactory contract used for atomic EIP-1167 wallet creation.
    IWalletFactory public immutable walletFactory;

    /// @notice MembershipCard SBT contract.
    IMembershipCard public immutable membershipCard;

    /// @notice ALZE token contract.
    IERC20 public immutable alzeToken;

    /// @notice AlizeTreasury contract funding fiat-to-ALZE conversions and parrainage primes.
    IAlizeTreasury public immutable treasury;

    /// @notice ResilienceIndex contract tracking IRC/ICE metrics and territorial stocks.
    IResilience public immutable resilienceIndex;

    /// @notice Isolated DAO-governable geographic repository.
    IGeographyRegistry public geographyRegistry;

    /// @notice AlizeStaking contract receiving membership collectivelyBoost delegations.
    IAlizeStaking public stakingContract;

    /// @notice External Chainlink-compatible ALZE/EUR price oracle.
    IPriceOracle public priceOracle;

    /// @notice Foundation signer address authorizing EIP-712 PaymentAttestation payloads.
    address public foundationPaymentSigner;

    /// @notice Probation lock duration in seconds applied to memberShare upon registration.
    uint64 public probationPeriod = 30 days;

    /// @notice Maximum allowed staleness in seconds for oracle price reads.
    uint64 public maxOracleStaleness = 3600;

    /// @notice Maximum allowed oracle deviation in BPS relative to reference price (0 disables deviation check).
    uint16 public maxOracleDeviationBps;

    /// @notice Reference ALZE/EUR oracle price used when maxOracleDeviationBps > 0.
    uint256 public referenceOraclePrice;

    /// @notice Maximum sponsored registrations permitted per sponsor within `sponsorshipPeriodDuration`.
    uint32 public sponsorshipCap = 10;

    /// @notice Rolling window duration in seconds for sponsorship caps.
    uint64 public sponsorshipPeriodDuration = 30 days;

    /// @notice Fixed ALZE bonus paid to both sponsor and new member upon sponsored registration.
    uint256 public parrainageBonusAmount;

    /// @dev Active registration fee configuration.
    FeeConfig private _feeConfig;

    /// @dev Member profiles packed into 3 storage slots per address.
    mapping(address member => MemberProfile profile) private _profiles;

    /// @dev Immutable original sponsor address recorded once at registration.
    mapping(address member => address sponsor) private _sponsorOf;

    /// @dev Off-chain verification progression level per member.
    mapping(address member => VerificationLevel level) private _verificationLevels;

    /// @dev Rolling sponsorship counters per sponsor address.
    mapping(address sponsor => SponsorshipTracker tracker) private _sponsorshipTrackers;

    /// @dev Consumed payment references preventing attestation replay.
    mapping(bytes32 paymentRef => bool used) private _usedPaymentRefs;

    /// @dev Consumed EIP-712 nonces per signer.
    mapping(address signer => mapping(uint256 nonce => bool used)) private _usedNonces;

    /// @notice Eligible MemberTypes for free delegated support (`soutenir`).
    mapping(MemberType => bool) public sponsorableTypes;

    /// @notice Eligible MemberTypes for membership `collectivelyBoost`.
    mapping(MemberType => bool) public boostableTypes;

    /// @notice Eligible MemberTypes for targeted `SupportCoupon` allocations.
    mapping(MemberType => bool) public couponTargetTypes;

    /**
     * @notice Deploys MembershipRegistry and initializes default actor eligibility lists.
     * @param walletFactory_ WalletFactory contract address.
     * @param membershipCard_ MembershipCard contract address.
     * @param alzeToken_ ALZE token contract address.
     * @param treasury_ AlizeTreasury contract address.
     * @param resilienceIndex_ ResilienceIndex contract address.
     * @param admin Interim multisig address receiving `DEFAULT_ADMIN_ROLE` and `MODERATOR_ROLE`.
     */
    constructor(
        address walletFactory_,
        address membershipCard_,
        address alzeToken_,
        address treasury_,
        address resilienceIndex_,
        address admin
    ) EIP712("AlizeMembershipRegistry", "1") {
        if (
            walletFactory_ == address(0) ||
            membershipCard_ == address(0) ||
            alzeToken_ == address(0) ||
            treasury_ == address(0) ||
            resilienceIndex_ == address(0) ||
            admin == address(0)
        ) {
            revert ZeroAddressNotAllowed();
        }

        walletFactory = IWalletFactory(walletFactory_);
        membershipCard = IMembershipCard(membershipCard_);
        alzeToken = IERC20(alzeToken_);
        treasury = IAlizeTreasury(treasury_);
        resilienceIndex = IResilience(resilienceIndex_);

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MODERATOR_ROLE, admin);

        // Initialize distinct eligibility lists per Section 4
        _initDefaultEligibilityLists();
    }

    /**
     * @notice Restricts execution to accounts holding either `MODERATOR_ROLE` or `DEFAULT_ADMIN_ROLE`.
     */
    modifier onlyModeratorOrAdmin() {
        _checkModeratorOrAdmin();
        _;
    }

    modifier onlyAdmin() {
        _checkRole(DEFAULT_ADMIN_ROLE);
        _;
    }

    function _checkModeratorOrAdmin() private view {
        if (!hasRole(MODERATOR_ROLE, msg.sender) && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert AccessControlUnauthorizedAccount(msg.sender, MODERATOR_ROLE);
        }
    }

    /**
     * @inheritdoc IMembershipRegistry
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
    ) external nonReentrant returns (address wallet, uint256 cardId) {
        _validateRegistrationPreconditions(
            chosenType,
            location,
            sponsor,
            boostBeneficiary,
            donationShareBps,
            payment,
            paymentSignature
        );

        // Effects: mark anti-replay & record immutable sponsor link
        _usedPaymentRefs[payment.paymentRef] = true;
        _usedNonces[foundationPaymentSigner][payment.nonce] = true;
        if (sponsor != address(0)) {
            _consumeSponsorshipSlot(sponsor);
            _sponsorOf[msg.sender] = sponsor;
        }

        // Interactions & state completion in strict sequence
        {
            uint256 alzeAmount = _convertEurToAlze(payment.fiatAmountEur);
            treasury.fundRegistration(address(this), alzeAmount);
            (wallet, cardId) = _createWalletCardAndProfile(chosenType, metadataURI, location);
            _distributeRegistrationFunds(wallet, alzeAmount, sponsor, boostBeneficiary, donationShareBps);
        }

        resilienceIndex.onMemberActivated(msg.sender, chosenType, sponsor, location);
        if (!_profiles[msg.sender].isActive) {
            resilienceIndex.onMemberActiveStateChanged(msg.sender, false);
        }

        emit MemberRegistered(msg.sender, chosenType, wallet, cardId, _geoFullKey(location));
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function setMemberActiveState(address member, bool active) external onlyModeratorOrAdmin {
        MemberProfile storage profile = _requireProfile(member);
        profile.isActive = active;
        resilienceIndex.onMemberActiveStateChanged(member, active);
        emit MemberActiveStateUpdated(member, active);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function setMemberStatus(address member, MemberStatus status) external onlyModeratorOrAdmin {
        MemberProfile storage profile = _requireProfile(member);
        if (uint8(status) > uint8(MemberStatus.FOUNDER)) {
            revert InvalidMemberStatus(status);
        }
        profile.status = status;
        emit MemberStatusUpdated(member, status);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function setVerificationLevel(
        address member,
        VerificationLevel level,
        bytes32 verificationRef
    ) external onlyModeratorOrAdmin {
        MemberProfile storage profile = _requireProfile(member);
        _verificationLevels[member] = level;
        profile.lastRenewedAt = uint64(block.timestamp);
        emit VerificationLevelUpdated(member, level, verificationRef);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function setMemberLocation(
        address member,
        GeoLocation calldata newLocation
    ) external onlyRole(MODERATOR_ROLE) nonReentrant {
        MemberProfile storage profile = _requireProfile(member);
        _requireGeoRegistry().validateLocation(newLocation);

        GeoLocation memory oldLocation = GeoLocation({
            countryCode: profile.countryCode,
            regionCode: profile.regionCode,
            subdivisionCode: profile.subdivisionCode
        });
        bytes32 oldGeoKey = _geoFullKey(oldLocation);
        bytes32 newGeoKey = _geoFullKey(newLocation);

        profile.countryCode = newLocation.countryCode;
        profile.regionCode = newLocation.regionCode;
        profile.subdivisionCode = newLocation.subdivisionCode;

        resilienceIndex.onMemberLocationChanged(member, oldLocation, newLocation);

        emit MemberLocationUpdated(member, oldGeoKey, newGeoKey, uint64(block.timestamp));
    }

    /**
     * @notice Wires the isolated GeographyRegistry module (admin or DAO).
     */
    function setGeographyRegistry(address geographyRegistry_) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender) && !hasRole(DAO_ROLE, msg.sender)) {
            revert AccessControlUnauthorizedAccount(msg.sender, DEFAULT_ADMIN_ROLE);
        }
        _requireNonZero(geographyRegistry_);
        geographyRegistry = IGeographyRegistry(geographyRegistry_);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function setCountrySupport(
        bytes2 countryCode,
        bool supported,
        bool requiresSubdivision
    ) external onlyAdmin {
        _requireGeoRegistry().setCountrySupport(countryCode, supported, requiresSubdivision);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function setRegionSupport(
        bytes2 countryCode,
        bytes3 regionCode,
        bool supported
    ) external onlyAdmin {
        _requireGeoRegistry().setRegionSupport(countryCode, regionCode, supported);
    }

    /**
     * @notice Configures a bounded batch (1..100) of regions for a country code.
     */
    function setRegionSupportBatch(
        bytes2 countryCode,
        bytes3[] calldata regions,
        bool supported
    ) external onlyAdmin {
        _requireGeoRegistry().setRegionSupportBatch(countryCode, regions, supported);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function setSubdivisionSupport(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode,
        bool supported
    ) external onlyAdmin {
        _requireGeoRegistry().setSubdivisionSupport(countryCode, regionCode, subdivisionCode, supported);
    }

    /**
     * @notice Configures a bounded batch (1..100) of subdivisions bound to their parent regions for a country code.
     */
    function setSubdivisionSupportBatch(
        bytes2 countryCode,
        bytes3[] calldata regionCodes,
        bytes3[] calldata subdivisions,
        bool supported
    ) external onlyAdmin {
        _requireGeoRegistry().setSubdivisionSupportBatch(countryCode, regionCodes, subdivisions, supported);
    }

    /**
     * @notice Configures registration fiat fee and BPS distribution (must sum to 10,000).
     */
    function setFeeConfig(FeeConfig calldata config) external onlyAdmin {
        if (
            uint256(config.foundationShareBps) +
                uint256(config.memberShareBps) +
                uint256(config.collectivelyBoostShareBps) !=
            BPS_DENOMINATOR
        ) {
            revert InvalidFeeDistribution();
        }
        _feeConfig = config;
        emit FeeConfigUpdated(
            config.registrationFeeEur,
            config.foundationShareBps,
            config.memberShareBps,
            config.collectivelyBoostShareBps
        );
    }

    /**
     * @notice Configures probation lock duration in seconds for new member wallets.
     */
    function setProbationPeriod(uint64 duration) external onlyAdmin {
        probationPeriod = duration;
        emit ProbationPeriodUpdated(duration);
    }

    /**
     * @notice Configures rolling sponsorship cap and window duration.
     */
    function setSponsorshipCap(uint32 cap, uint64 periodDuration) external onlyAdmin {
        sponsorshipCap = cap;
        sponsorshipPeriodDuration = periodDuration;
        emit SponsorshipCapUpdated(cap, periodDuration);
    }

    /**
     * @notice Configures fixed ALZE parrainage bonus paid to both sponsor and new member.
     */
    function setParrainageBonusAmount(uint256 amount) external onlyAdmin {
        parrainageBonusAmount = amount;
        emit ParrainageBonusAmountUpdated(amount);
    }

    /**
     * @notice Sets the external Chainlink-compatible ALZE/EUR price oracle.
     */
    function setPriceOracle(address oracle) external onlyAdmin {
        _requireNonZero(oracle);
        priceOracle = IPriceOracle(oracle);
        emit PriceOracleUpdated(oracle, maxOracleStaleness);
    }

    /**
     * @notice Configures maximum allowed staleness in seconds for oracle price reads.
     */
    function setMaxOracleStaleness(uint64 maxAge) external onlyAdmin {
        maxOracleStaleness = maxAge;
        emit PriceOracleUpdated(address(priceOracle), maxAge);
    }

    /**
     * @notice Configures maximum allowed oracle price deviation relative to a reference price.
     */
    function setMaxOracleDeviationBps(uint16 maxDeviationBps, uint256 referencePrice) external onlyAdmin {
        maxOracleDeviationBps = maxDeviationBps;
        referenceOraclePrice = referencePrice;
    }

    /**
     * @notice Sets the Foundation signer authorizing EIP-712 fiat payment attestations.
     */
    function setFoundationPaymentSigner(address signer) external onlyAdmin {
        _requireNonZero(signer);
        foundationPaymentSigner = signer;
        emit FoundationPaymentSignerUpdated(signer);
    }

    /**
     * @notice Sets the AlizeStaking contract receiving collectivelyBoost delegations.
     */
    function setStakingContract(address staking) external onlyAdmin {
        _requireNonZero(staking);
        stakingContract = IAlizeStaking(staking);
        emit StakingContractUpdated(staking);
    }

    /**
     * @notice Updates free soutien eligibility for a MemberType.
     */
    function setSponsorableType(MemberType mType, bool allowed) external onlyAdmin {
        _requireValidMemberType(mType);
        sponsorableTypes[mType] = allowed;
        emit SponsorableTypeUpdated(mType, allowed);
    }

    /**
     * @notice Updates membership collectivelyBoost eligibility for a MemberType.
     */
    function setBoostableType(MemberType mType, bool allowed) external onlyAdmin {
        _requireValidMemberType(mType);
        boostableTypes[mType] = allowed;
        emit BoostableTypeUpdated(mType, allowed);
    }

    /**
     * @notice Updates support coupon target eligibility for a MemberType.
     */
    function setCouponTargetType(MemberType mType, bool allowed) external onlyAdmin {
        _requireValidMemberType(mType);
        couponTargetTypes[mType] = allowed;
        emit CouponTargetTypeUpdated(mType, allowed);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function getProfile(address member) external view returns (MemberProfile memory) {
        return _profiles[member];
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function isRegistered(address member) external view returns (bool) {
        return _profiles[member].memberType != MemberType.NONE;
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function isActive(address member) external view returns (bool) {
        return _profiles[member].memberType != MemberType.NONE && _profiles[member].isActive;
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function memberType(address member) external view returns (MemberType) {
        return _profiles[member].memberType;
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function registeredAt(address member) external view returns (uint64) {
        return _profiles[member].registeredAt;
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function walletOf(address member) external view returns (address) {
        return _profiles[member].wallet;
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function memberLocationOf(address member) external view returns (GeoLocation memory) {
        MemberProfile storage profile = _requireProfile(member);
        return GeoLocation({
            countryCode: profile.countryCode,
            regionCode: profile.regionCode,
            subdivisionCode: profile.subdivisionCode
        });
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function sponsorOf(address member) external view returns (address) {
        return _sponsorOf[member];
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function isSponsorable(address member) external view returns (bool) {
        return _isEligible(member, sponsorableTypes);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function isBoostable(address member) external view returns (bool) {
        return _isEligible(member, boostableTypes);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function isCouponTarget(address member) external view returns (bool) {
        return _isEligible(member, couponTargetTypes);
    }

    /**
     * @notice Backward-compatible geography getters delegating to GeographyRegistry.
     */
    function supportedCountries(bytes2 countryCode) external view returns (bool) {
        IGeographyRegistry geo = geographyRegistry;
        return address(geo) != address(0) && geo.supportedCountries(countryCode);
    }

    function subdivisionRequired(bytes2 countryCode) external view returns (bool) {
        IGeographyRegistry geo = geographyRegistry;
        return address(geo) != address(0) && geo.subdivisionRequired(countryCode);
    }

    function supportedRegions(bytes32 key) external view returns (bool) {
        IGeographyRegistry geo = geographyRegistry;
        return address(geo) != address(0) && geo.supportedRegions(key);
    }

    function supportedLocations(bytes32 key) external view returns (bool) {
        IGeographyRegistry geo = geographyRegistry;
        return address(geo) != address(0) && geo.supportedLocations(key);
    }

    function subdivisionParentRegion(bytes32 key) external view returns (bytes3) {
        IGeographyRegistry geo = geographyRegistry;
        return address(geo) == address(0) ? bytes3(0) : geo.subdivisionParentRegion(key);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function isSupportedRegion(bytes2 countryCode, bytes3 regionCode) external view returns (bool) {
        IGeographyRegistry geo = geographyRegistry;
        return address(geo) != address(0) && geo.isSupportedRegion(countryCode, regionCode);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function parentRegionOf(bytes2 countryCode, bytes3 subdivisionCode) external view returns (bytes3) {
        IGeographyRegistry geo = geographyRegistry;
        return address(geo) == address(0) ? bytes3(0) : geo.parentRegionOf(countryCode, subdivisionCode);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function isSupportedLocation(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (bool) {
        IGeographyRegistry geo = geographyRegistry;
        return address(geo) != address(0) && geo.isSupportedLocation(countryCode, regionCode, subdivisionCode);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function feeConfig() external view returns (FeeConfig memory) {
        return _feeConfig;
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function verificationLevelOf(address member) external view returns (VerificationLevel) {
        return _verificationLevels[member];
    }

    /**
     * @notice Deploys the member wallet clone, mints the Soulbound card, and stores the packed MemberProfile.
     * @param chosenType Selected MemberType.
     * @param metadataURI Off-chain metadata URI for the card.
     * @param location Declared administrative GeoLocation.
     * @return wallet Newly deployed AlizeWallet clone address.
     * @return cardId Newly minted MembershipCard token ID.
     */
    function _createWalletCardAndProfile(
        MemberType chosenType,
        string calldata metadataURI,
        GeoLocation calldata location
    ) private returns (address wallet, uint256 cardId) {
        wallet = walletFactory.createWallet(msg.sender);
        cardId = membershipCard.mintCard(msg.sender, chosenType, MemberStatus.NONE, metadataURI);

        uint64 nowTs = uint64(block.timestamp);
        bool initialActive = !_requiresFoundationValidation(chosenType);
        _profiles[msg.sender] = MemberProfile({
            memberType: chosenType,
            status: MemberStatus.NONE,
            isActive: initialActive,
            registeredAt: nowTs,
            lastRenewedAt: nowTs,
            countryCode: location.countryCode,
            regionCode: location.regionCode,
            subdivisionCode: location.subdivisionCode,
            wallet: wallet,
            cardId: cardId
        });
        _verificationLevels[msg.sender] = VerificationLevel.DECLARED;
    }

    /**
     * @notice Returns true if `chosenType` is eligible to receive support (soutien, boost, or coupon)
     *         and therefore starts with `isActive = false` pending Foundation validation.
     * @dev Excludes INSTITUTIONAL_OPERATOR, MEMBER, and PRIVATE_OPERATOR under default eligibility lists.
     */
    function _requiresFoundationValidation(MemberType chosenType) private view returns (bool) {
        return sponsorableTypes[chosenType] || boostableTypes[chosenType] || couponTargetTypes[chosenType];
    }

    /**
     * @notice Validates all preconditions for member registration prior to state changes and external funding.
     * @param chosenType Selected MemberType.
     * @param location Declared administrative GeoLocation.
     * @param sponsor Optional sponsor address.
     * @param boostBeneficiary Optional collectivelyBoost beneficiary.
     * @param donationShareBps Donation share in BPS for collectivelyBoost.
     * @param payment Foundation payment attestation.
     * @param paymentSignature Foundation EIP-712 signature.
     */
    function _validateRegistrationPreconditions(
        MemberType chosenType,
        GeoLocation calldata location,
        address sponsor,
        address boostBeneficiary,
        uint16 donationShareBps,
        PaymentAttestation calldata payment,
        bytes calldata paymentSignature
    ) private view {
        if (_profiles[msg.sender].memberType != MemberType.NONE) {
            revert AlreadyRegistered(msg.sender);
        }
        _requireValidMemberType(chosenType);

        _requireGeoRegistry().validateLocation(location);
        bytes32 geoKey = _geoFullKey(location);

        _verifyPaymentAttestation(msg.sender, geoKey, payment, paymentSignature);

        if (sponsor != address(0)) {
            if (
                sponsor == msg.sender ||
                _profiles[sponsor].memberType == MemberType.NONE ||
                !_profiles[sponsor].isActive
            ) {
                revert InvalidSponsor(sponsor);
            }
        }

        if (donationShareBps > BPS_DENOMINATOR) {
            revert InvalidDonationShareBps(donationShareBps);
        }
        if (boostBeneficiary != address(0)) {
            MemberProfile storage boostProfile = _profiles[boostBeneficiary];
            if (
                boostBeneficiary == msg.sender ||
                boostProfile.memberType == MemberType.NONE ||
                !boostProfile.isActive
            ) {
                revert InvalidSoutienBeneficiary(boostBeneficiary);
            }
            if (!boostableTypes[boostProfile.memberType]) {
                revert MemberTypeNotBoostable(boostProfile.memberType);
            }
        }
    }

    /**
     * @notice Distributes converted registration ALZE across Treasury, probation-locked wallet, boost, and parrainage bonuses.
     * @param wallet Newly deployed member wallet clone.
     * @param alzeAmount Total ALZE converted from registration fiat fee.
     * @param sponsor Optional sponsor address.
     * @param boostBeneficiary Optional boostable beneficiary address.
     * @param donationShareBps Donation share in BPS for boost delegation.
     */
    function _distributeRegistrationFunds(
        address wallet,
        uint256 alzeAmount,
        address sponsor,
        address boostBeneficiary,
        uint16 donationShareBps
    ) private {
        uint256 memberShare = (alzeAmount * _feeConfig.memberShareBps) / BPS_DENOMINATOR;
        uint256 boostShare = (alzeAmount * _feeConfig.collectivelyBoostShareBps) / BPS_DENOMINATOR;
        uint256 foundationShare = alzeAmount - memberShare - boostShare;

        if (foundationShare > 0) {
            alzeToken.safeTransfer(address(treasury), foundationShare);
        }

        if (memberShare > 0) {
            alzeToken.safeTransfer(wallet, memberShare);
            if (probationPeriod > 0) {
                IAlizeWallet(wallet).lockFunds(memberShare, uint64(block.timestamp) + probationPeriod);
            }
        }

        if (boostShare > 0) {
            if (boostBeneficiary != address(0)) {
                _requireNonZero(address(stakingContract));
                alzeToken.forceApprove(address(stakingContract), boostShare);
                stakingContract.collectivelyBoost(msg.sender, boostBeneficiary, boostShare, donationShareBps);
            } else {
                alzeToken.safeTransfer(address(treasury), boostShare);
            }
        }

        if (sponsor != address(0) && parrainageBonusAmount > 0) {
            address sponsorWallet = _profiles[sponsor].wallet;
            treasury.payParrainagePrime(sponsorWallet, wallet, parrainageBonusAmount);
            emit ParrainageBonusPaid(sponsor, msg.sender, parrainageBonusAmount);
        }
    }

    /**
     * @notice Initializes the distinct default actor eligibility mappings for Phase 1.
     */
    function _initDefaultEligibilityLists() private {
        // Free soutien defaults
        sponsorableTypes[MemberType.ARTIST] = true;
        sponsorableTypes[MemberType.EXHIBITION_VENUE] = true;
        sponsorableTypes[MemberType.ARTIST_RUN_SPACE] = true;
        sponsorableTypes[MemberType.CONTEMPORARY_ART_NETWORK] = true;
        sponsorableTypes[MemberType.CULTURAL_MEDIATOR] = true;
        sponsorableTypes[MemberType.CURATOR] = true;
        sponsorableTypes[MemberType.JOURNALIST] = true;
        sponsorableTypes[MemberType.RESEARCHER] = true;

        // CollectivelyBoost strict defaults (ARTIST intentionally excluded)
        boostableTypes[MemberType.EXHIBITION_VENUE] = true;
        boostableTypes[MemberType.ARTIST_RUN_SPACE] = true;
        boostableTypes[MemberType.CONTEMPORARY_ART_NETWORK] = true;

        // SupportCoupon defaults
        couponTargetTypes[MemberType.ARTIST] = true;
        couponTargetTypes[MemberType.EXHIBITION_VENUE] = true;
        couponTargetTypes[MemberType.ARTIST_RUN_SPACE] = true;
        couponTargetTypes[MemberType.CONTEMPORARY_ART_NETWORK] = true;
        couponTargetTypes[MemberType.CULTURAL_MEDIATOR] = true;
        couponTargetTypes[MemberType.CURATOR] = true;
        couponTargetTypes[MemberType.JOURNALIST] = true;
        couponTargetTypes[MemberType.RESEARCHER] = true;
    }

    function _requireProfile(address member) private view returns (MemberProfile storage profile) {
        profile = _profiles[member];
        if (profile.memberType == MemberType.NONE) {
            revert NotRegistered(member);
        }
    }

    function _requireValidMemberType(MemberType mType) private pure {
        if (uint8(mType) == 0 || uint8(mType) > uint8(MemberType.CONTEMPORARY_ART_NETWORK)) {
            revert InvalidMemberType(mType);
        }
    }

    function _requireNonZero(address account) private pure {
        if (account == address(0)) {
            revert ZeroAddressNotAllowed();
        }
    }

    function _requireGeoRegistry() private view returns (IGeographyRegistry geo) {
        geo = geographyRegistry;
        _requireNonZero(address(geo));
    }

    function _isEligible(address member, mapping(MemberType => bool) storage list) private view returns (bool) {
        MemberProfile storage profile = _profiles[member];
        return profile.memberType != MemberType.NONE && profile.isActive && list[profile.memberType];
    }

    function _geoFullKey(GeoLocation memory loc) private pure returns (bytes32) {
        return keccak256(abi.encode(loc.countryCode, loc.regionCode, loc.subdivisionCode));
    }

    /**
     * @notice Verifies Foundation EIP-712 payment signature, deadline, anti-replay, fiat amount, and location hash.
     */
    function _verifyPaymentAttestation(
        address applicant,
        bytes32 geoKey,
        PaymentAttestation calldata payment,
        bytes calldata paymentSignature
    ) private view {
        _requireNonZero(foundationPaymentSigner);
        if (payment.member != applicant) {
            revert InvalidSignature();
        }
        if (block.timestamp > payment.deadline) {
            revert DeadlineExpired(payment.deadline, block.timestamp);
        }
        if (payment.locationHash != geoKey) {
            revert InvalidLocationHash(payment.locationHash, geoKey);
        }
        if (_usedPaymentRefs[payment.paymentRef] || _usedNonces[foundationPaymentSigner][payment.nonce]) {
            revert NonceAlreadyUsed(foundationPaymentSigner, payment.nonce);
        }
        if (payment.fiatAmountEur != _feeConfig.registrationFeeEur || payment.fiatAmountEur == 0) {
            revert InvalidFiatAmount(payment.fiatAmountEur, _feeConfig.registrationFeeEur);
        }

        bytes32 structHash = keccak256(
            abi.encode(
                PAYMENT_ATTESTATION_TYPEHASH,
                payment.member,
                payment.fiatAmountEur,
                payment.paymentRef,
                payment.locationHash,
                payment.deadline,
                payment.nonce
            )
        );
        bytes32 digest = _hashTypedDataV4(structHash);
        if (!SignatureChecker.isValidSignatureNow(foundationPaymentSigner, digest, paymentSignature)) {
            revert InvalidSignature();
        }
    }

    /**
     * @notice Converts an 18-decimal EUR fiat amount into 18-decimal ALZE wei using the external oracle.
     */
    function _convertEurToAlze(uint256 fiatAmountEur) private view returns (uint256 alzeAmount) {
        _requireNonZero(address(priceOracle));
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

        uint8 oracleDecimals = priceOracle.decimals();
        alzeAmount = (fiatAmountEur * (10 ** oracleDecimals)) / price;
    }

    /**
     * @notice Consumes one sponsorship slot inside the sponsor's rolling time window.
     */
    function _consumeSponsorshipSlot(address sponsor) private {
        SponsorshipTracker storage tracker = _sponsorshipTrackers[sponsor];
        if (
            sponsorshipPeriodDuration > 0 &&
            (tracker.windowStart == 0 || block.timestamp >= tracker.windowStart + sponsorshipPeriodDuration)
        ) {
            tracker.windowStart = uint64(block.timestamp);
            tracker.count = 0;
        }
        if (tracker.count >= sponsorshipCap) {
            revert SponsorshipCapReached(sponsor, tracker.windowStart);
        }
        tracker.count += 1;
    }
}
