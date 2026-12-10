// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IMembershipRegistry} from "../interfaces/IMembershipRegistry.sol";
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
    UnsupportedCountry,
    UnsupportedRegion,
    RegionSubdivisionMismatch,
    UnsupportedSubdivision,
    SubdivisionRequired,
    UnexpectedSubdivision,
    InvalidLocationHash,
    InvalidBatchSize,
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

    /// @notice Enabled ISO 3166-1 alpha-2 country codes.
    mapping(bytes2 => bool) public supportedCountries;

    /// @notice Whether subdivisions are mandatory for a given country code.
    mapping(bytes2 => bool) public subdivisionRequired;

    /// @notice Enabled canonical region keys keccak256(abi.encode(countryCode, regionCode)).
    mapping(bytes32 => bool) public supportedRegions;

    /// @notice Enabled canonical subdivision keys keccak256(abi.encode(countryCode, subdivisionCode)).
    mapping(bytes32 => bool) public supportedLocations;

    /// @notice Canonical parent region bound to a subdivision key keccak256(abi.encode(countryCode, subdivisionCode)).
    mapping(bytes32 => bytes3) public subdivisionParentRegion;

    /// @dev Count of currently enabled subdivisions per country code.
    mapping(bytes2 => uint256) private _countrySubdivisionCount;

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
        if (!hasRole(MODERATOR_ROLE, msg.sender) && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert AccessControlUnauthorizedAccount(msg.sender, MODERATOR_ROLE);
        }
        _;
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

        emit MemberRegistered(
            msg.sender,
            chosenType,
            wallet,
            cardId,
            keccak256(abi.encode(location.countryCode, location.regionCode, location.subdivisionCode))
        );
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function setMemberActiveState(address member, bool active) external onlyModeratorOrAdmin {
        MemberProfile storage profile = _profiles[member];
        if (profile.memberType == MemberType.NONE) {
            revert NotRegistered(member);
        }
        profile.isActive = active;
        resilienceIndex.onMemberActiveStateChanged(member, active);
        emit MemberActiveStateUpdated(member, active);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function setMemberStatus(address member, MemberStatus status) external onlyModeratorOrAdmin {
        MemberProfile storage profile = _profiles[member];
        if (profile.memberType == MemberType.NONE) {
            revert NotRegistered(member);
        }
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
        MemberProfile storage profile = _profiles[member];
        if (profile.memberType == MemberType.NONE) {
            revert NotRegistered(member);
        }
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
        MemberProfile storage profile = _profiles[member];
        if (profile.memberType == MemberType.NONE) {
            revert NotRegistered(member);
        }
        _validateLocation(newLocation);

        GeoLocation memory oldLocation = GeoLocation({
            countryCode: profile.countryCode,
            regionCode: profile.regionCode,
            subdivisionCode: profile.subdivisionCode
        });
        bytes32 oldGeoKey = keccak256(
            abi.encode(oldLocation.countryCode, oldLocation.regionCode, oldLocation.subdivisionCode)
        );
        bytes32 newGeoKey = keccak256(
            abi.encode(newLocation.countryCode, newLocation.regionCode, newLocation.subdivisionCode)
        );

        profile.countryCode = newLocation.countryCode;
        profile.regionCode = newLocation.regionCode;
        profile.subdivisionCode = newLocation.subdivisionCode;

        resilienceIndex.onMemberLocationChanged(member, oldLocation, newLocation);

        emit MemberLocationUpdated(member, oldGeoKey, newGeoKey, uint64(block.timestamp));
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function setCountrySupport(
        bytes2 countryCode,
        bool supported,
        bool requiresSubdivision
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (!_isValidCountryCode(countryCode)) {
            revert UnsupportedCountry(countryCode);
        }
        supportedCountries[countryCode] = supported;
        subdivisionRequired[countryCode] = requiresSubdivision;
        emit CountrySupportUpdated(countryCode, supported, requiresSubdivision);
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function setRegionSupport(
        bytes2 countryCode,
        bytes3 regionCode,
        bool supported
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _setRegionSupport(countryCode, regionCode, supported);
    }

    /**
     * @notice Configures a bounded batch (1..100) of regions for a country code.
     * @param countryCode Normalized ISO 3166-1 alpha-2 country code.
     * @param regions Array of normalized region codes (e.g. 2-digit INSEE codes for FR).
     * @param supported True to enable, false to disable.
     */
    function setRegionSupportBatch(
        bytes2 countryCode,
        bytes3[] calldata regions,
        bool supported
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        uint256 len = regions.length;
        if (len == 0 || len > MAX_GEO_BATCH_SIZE) {
            revert InvalidBatchSize(len);
        }
        for (uint256 i = 0; i < len; ++i) {
            _setRegionSupport(countryCode, regions[i], supported);
        }
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function setSubdivisionSupport(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode,
        bool supported
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _setSubdivisionSupport(countryCode, regionCode, subdivisionCode, supported);
    }

    /**
     * @notice Configures a bounded batch (1..100) of subdivisions bound to their parent regions for a country code.
     * @param countryCode Normalized ISO 3166-1 alpha-2 country code.
     * @param regionCodes Parallel array of parent region codes (or bytes3(0) if unattached).
     * @param subdivisions Parallel array of normalized ISO 3166-2 local subdivision codes.
     * @param supported True to enable, false to disable.
     */
    function setSubdivisionSupportBatch(
        bytes2 countryCode,
        bytes3[] calldata regionCodes,
        bytes3[] calldata subdivisions,
        bool supported
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        uint256 len = subdivisions.length;
        if (len == 0 || len > MAX_GEO_BATCH_SIZE || regionCodes.length != len) {
            revert InvalidBatchSize(len);
        }
        for (uint256 i = 0; i < len; ++i) {
            _setSubdivisionSupport(countryCode, regionCodes[i], subdivisions[i], supported);
        }
    }

    /**
     * @notice Configures registration fiat fee and BPS distribution (must sum to 10,000).
     * @param config FeeConfig struct.
     */
    function setFeeConfig(FeeConfig calldata config) external onlyRole(DEFAULT_ADMIN_ROLE) {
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
     * @param duration Probation duration in seconds.
     */
    function setProbationPeriod(uint64 duration) external onlyRole(DEFAULT_ADMIN_ROLE) {
        probationPeriod = duration;
        emit ProbationPeriodUpdated(duration);
    }

    /**
     * @notice Configures rolling sponsorship cap and window duration.
     * @param cap Maximum registrations a sponsor may endorse per rolling window.
     * @param periodDuration Rolling window length in seconds.
     */
    function setSponsorshipCap(uint32 cap, uint64 periodDuration) external onlyRole(DEFAULT_ADMIN_ROLE) {
        sponsorshipCap = cap;
        sponsorshipPeriodDuration = periodDuration;
        emit SponsorshipCapUpdated(cap, periodDuration);
    }

    /**
     * @notice Configures fixed ALZE parrainage bonus paid to both sponsor and new member.
     * @param amount Bonus amount per party in ALZE wei.
     */
    function setParrainageBonusAmount(uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        parrainageBonusAmount = amount;
        emit ParrainageBonusAmountUpdated(amount);
    }

    /**
     * @notice Sets the external Chainlink-compatible ALZE/EUR price oracle.
     * @param oracle Oracle contract address.
     */
    function setPriceOracle(address oracle) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (oracle == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        priceOracle = IPriceOracle(oracle);
        emit PriceOracleUpdated(oracle, maxOracleStaleness);
    }

    /**
     * @notice Configures maximum allowed staleness in seconds for oracle price reads.
     * @param maxAge Maximum age in seconds.
     */
    function setMaxOracleStaleness(uint64 maxAge) external onlyRole(DEFAULT_ADMIN_ROLE) {
        maxOracleStaleness = maxAge;
        emit PriceOracleUpdated(address(priceOracle), maxAge);
    }

    /**
     * @notice Configures maximum allowed oracle price deviation relative to a reference price.
     * @param maxDeviationBps Maximum deviation in BPS (0 disables check).
     * @param referencePrice Reference ALZE/EUR answer in oracle decimals.
     */
    function setMaxOracleDeviationBps(
        uint16 maxDeviationBps,
        uint256 referencePrice
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        maxOracleDeviationBps = maxDeviationBps;
        referenceOraclePrice = referencePrice;
    }

    /**
     * @notice Sets the Foundation signer authorizing EIP-712 fiat payment attestations.
     * @param signer Foundation payment signer address.
     */
    function setFoundationPaymentSigner(address signer) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (signer == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        foundationPaymentSigner = signer;
        emit FoundationPaymentSignerUpdated(signer);
    }

    /**
     * @notice Sets the AlizeStaking contract receiving collectivelyBoost delegations.
     * @param staking AlizeStaking contract address.
     */
    function setStakingContract(address staking) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (staking == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        stakingContract = IAlizeStaking(staking);
        emit StakingContractUpdated(staking);
    }

    /**
     * @notice Updates free soutien eligibility for a MemberType.
     * @param mType Target MemberType.
     * @param allowed Whether the type is eligible for free soutien.
     */
    function setSponsorableType(MemberType mType, bool allowed) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (uint8(mType) == 0 || uint8(mType) > uint8(MemberType.CONTEMPORARY_ART_NETWORK)) {
            revert InvalidMemberType(mType);
        }
        sponsorableTypes[mType] = allowed;
        emit SponsorableTypeUpdated(mType, allowed);
    }

    /**
     * @notice Updates membership collectivelyBoost eligibility for a MemberType.
     * @param mType Target MemberType.
     * @param allowed Whether the type is eligible for membership boost.
     */
    function setBoostableType(MemberType mType, bool allowed) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (uint8(mType) == 0 || uint8(mType) > uint8(MemberType.CONTEMPORARY_ART_NETWORK)) {
            revert InvalidMemberType(mType);
        }
        boostableTypes[mType] = allowed;
        emit BoostableTypeUpdated(mType, allowed);
    }

    /**
     * @notice Updates support coupon target eligibility for a MemberType.
     * @param mType Target MemberType.
     * @param allowed Whether the type can be targeted by support coupons.
     */
    function setCouponTargetType(MemberType mType, bool allowed) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (uint8(mType) == 0 || uint8(mType) > uint8(MemberType.CONTEMPORARY_ART_NETWORK)) {
            revert InvalidMemberType(mType);
        }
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
        MemberProfile storage profile = _profiles[member];
        if (profile.memberType == MemberType.NONE) {
            revert NotRegistered(member);
        }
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
        MemberProfile storage profile = _profiles[member];
        return profile.memberType != MemberType.NONE && profile.isActive && sponsorableTypes[profile.memberType];
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function isBoostable(address member) external view returns (bool) {
        MemberProfile storage profile = _profiles[member];
        return profile.memberType != MemberType.NONE && profile.isActive && boostableTypes[profile.memberType];
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function isCouponTarget(address member) external view returns (bool) {
        MemberProfile storage profile = _profiles[member];
        return profile.memberType != MemberType.NONE && profile.isActive && couponTargetTypes[profile.memberType];
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function isSupportedRegion(bytes2 countryCode, bytes3 regionCode) external view returns (bool) {
        if (!_isValidCountryCode(countryCode) || !supportedCountries[countryCode]) {
            return false;
        }
        if (!_isValidSubdivisionCode(regionCode)) {
            return false;
        }
        return supportedRegions[keccak256(abi.encode(countryCode, regionCode))];
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function parentRegionOf(bytes2 countryCode, bytes3 subdivisionCode) external view returns (bytes3) {
        return subdivisionParentRegion[keccak256(abi.encode(countryCode, subdivisionCode))];
    }

    /**
     * @inheritdoc IMembershipRegistry
     */
    function isSupportedLocation(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (bool) {
        if (!_isValidCountryCode(countryCode) || !supportedCountries[countryCode]) {
            return false;
        }
        if (regionCode != bytes3(0)) {
            if (
                !_isValidSubdivisionCode(regionCode) ||
                !supportedRegions[keccak256(abi.encode(countryCode, regionCode))]
            ) {
                return false;
            }
        }
        if (subdivisionCode == bytes3(0)) {
            return !subdivisionRequired[countryCode];
        }
        if (!_isValidSubdivisionCode(subdivisionCode)) {
            return false;
        }
        bytes32 subKey = keccak256(abi.encode(countryCode, subdivisionCode));
        if (!supportedLocations[subKey]) {
            return false;
        }
        bytes3 expectedRegion = subdivisionParentRegion[subKey];
        if (expectedRegion != bytes3(0) && regionCode != expectedRegion) {
            return false;
        }
        return true;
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
        if (uint8(chosenType) == 0 || uint8(chosenType) > uint8(MemberType.CONTEMPORARY_ART_NETWORK)) {
            revert InvalidMemberType(chosenType);
        }

        _validateLocation(location);
        bytes32 geoKey = keccak256(abi.encode(location.countryCode, location.regionCode, location.subdivisionCode));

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
                if (address(stakingContract) == address(0)) {
                    revert ZeroAddressNotAllowed();
                }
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

    /**
     * @notice Internal setter validating country/region normalization.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Region code (e.g. 2-digit INSEE code for FR).
     * @param supported True to enable, false to disable.
     */
    function _setRegionSupport(bytes2 countryCode, bytes3 regionCode, bool supported) private {
        if (!_isValidCountryCode(countryCode)) {
            revert UnsupportedCountry(countryCode);
        }
        if (!_isValidSubdivisionCode(regionCode)) {
            revert UnsupportedRegion(countryCode, regionCode);
        }
        bytes32 regKey = keccak256(abi.encode(countryCode, regionCode));
        supportedRegions[regKey] = supported;
        emit RegionSupportUpdated(countryCode, regionCode, supported);
    }

    /**
     * @notice Internal setter validating country/region/subdivision normalization and updating subdivision counts.
     * @param countryCode ISO 3166-1 alpha-2 country code.
     * @param regionCode Parent region code (or bytes3(0) if unattached).
     * @param subdivisionCode ISO 3166-2 local subdivision code.
     * @param supported True to enable, false to disable.
     */
    function _setSubdivisionSupport(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode,
        bool supported
    ) private {
        if (!_isValidCountryCode(countryCode)) {
            revert UnsupportedCountry(countryCode);
        }
        if (!_isValidSubdivisionCode(subdivisionCode)) {
            revert UnsupportedSubdivision(countryCode, subdivisionCode);
        }
        if (regionCode != bytes3(0)) {
            if (!_isValidSubdivisionCode(regionCode)) {
                revert UnsupportedRegion(countryCode, regionCode);
            }
            if (supported && !supportedRegions[keccak256(abi.encode(countryCode, regionCode))]) {
                revert UnsupportedRegion(countryCode, regionCode);
            }
        }
        bytes32 subKey = keccak256(abi.encode(countryCode, subdivisionCode));
        bool currentlySupported = supportedLocations[subKey];
        if (supported && !currentlySupported) {
            _countrySubdivisionCount[countryCode] += 1;
        } else if (!supported && currentlySupported) {
            _countrySubdivisionCount[countryCode] -= 1;
        }
        supportedLocations[subKey] = supported;
        subdivisionParentRegion[subKey] = supported ? regionCode : bytes3(0);
        emit SubdivisionSupportUpdated(countryCode, regionCode, subdivisionCode, supported);
    }

    /**
     * @notice Validates a GeoLocation against normalized ASCII rules, region binding, and active repository state.
     * @param location GeoLocation struct to validate.
     */
    function _validateLocation(GeoLocation calldata location) private view {
        if (!_isValidCountryCode(location.countryCode) || !supportedCountries[location.countryCode]) {
            revert UnsupportedCountry(location.countryCode);
        }
        if (location.regionCode != bytes3(0)) {
            if (
                !_isValidSubdivisionCode(location.regionCode) ||
                !supportedRegions[keccak256(abi.encode(location.countryCode, location.regionCode))]
            ) {
                revert UnsupportedRegion(location.countryCode, location.regionCode);
            }
        }
        if (location.subdivisionCode == bytes3(0)) {
            if (subdivisionRequired[location.countryCode]) {
                revert SubdivisionRequired(location.countryCode);
            }
            return;
        }
        if (!_isValidSubdivisionCode(location.subdivisionCode)) {
            revert UnsupportedSubdivision(location.countryCode, location.subdivisionCode);
        }
        if (!subdivisionRequired[location.countryCode] && _countrySubdivisionCount[location.countryCode] == 0) {
            revert UnexpectedSubdivision(location.countryCode, location.subdivisionCode);
        }
        bytes32 subKey = keccak256(abi.encode(location.countryCode, location.subdivisionCode));
        if (!supportedLocations[subKey]) {
            revert UnsupportedSubdivision(location.countryCode, location.subdivisionCode);
        }
        bytes3 expectedRegion = subdivisionParentRegion[subKey];
        if (expectedRegion != bytes3(0) && location.regionCode != expectedRegion) {
            revert RegionSubdivisionMismatch(location.countryCode, location.regionCode, location.subdivisionCode);
        }
    }

    /**
     * @notice Verifies Foundation EIP-712 payment signature, deadline, anti-replay, fiat amount, and location hash.
     * @param applicant Registering applicant EOA.
     * @param geoKey Canonical hash of the declared GeoLocation.
     * @param payment PaymentAttestation struct.
     * @param paymentSignature Foundation EIP-712 signature.
     */
    function _verifyPaymentAttestation(
        address applicant,
        bytes32 geoKey,
        PaymentAttestation calldata payment,
        bytes calldata paymentSignature
    ) private view {
        if (foundationPaymentSigner == address(0)) {
            revert ZeroAddressNotAllowed();
        }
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
     * @param fiatAmountEur Fiat amount in EUR (18 decimals).
     * @return alzeAmount Equivalent ALZE amount in wei.
     */
    function _convertEurToAlze(uint256 fiatAmountEur) private view returns (uint256 alzeAmount) {
        if (address(priceOracle) == address(0)) {
            revert ZeroAddressNotAllowed();
        }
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
     * @param sponsor Sponsor address.
     */
    function _consumeSponsorshipSlot(address sponsor) private {
        SponsorshipTracker storage tracker = _sponsorshipTrackers[sponsor];
        if (sponsorshipPeriodDuration == 0) {
            if (tracker.count >= sponsorshipCap) {
                revert SponsorshipCapReached(sponsor, tracker.windowStart);
            }
            tracker.count += 1;
            return;
        }

        if (tracker.windowStart == 0 || block.timestamp >= tracker.windowStart + sponsorshipPeriodDuration) {
            if (sponsorshipCap == 0) {
                revert SponsorshipCapReached(sponsor, uint64(block.timestamp));
            }
            tracker.windowStart = uint64(block.timestamp);
            tracker.count = 1;
        } else {
            if (tracker.count >= sponsorshipCap) {
                revert SponsorshipCapReached(sponsor, tracker.windowStart);
            }
            tracker.count += 1;
        }
    }

    /**
     * @notice Validates normalized ISO 3166-1 alpha-2 uppercase ASCII country code.
     * @param code Two-byte country code.
     * @return True if both bytes are uppercase ASCII A-Z.
     */
    function _isValidCountryCode(bytes2 code) private pure returns (bool) {
        return _isUpperAlpha(code[0]) && _isUpperAlpha(code[1]);
    }

    /**
     * @notice Validates normalized left-aligned 1..3 char uppercase ASCII alphanumeric subdivision code.
     * @param code Three-byte subdivision code.
     * @return True if canonical (non-zero, A-Z/0-9 prefix, trailing 0x00 padding only).
     */
    function _isValidSubdivisionCode(bytes3 code) private pure returns (bool) {
        if (code == bytes3(0)) {
            return false;
        }
        bool seenNull = false;
        for (uint256 i = 0; i < 3; ++i) {
            bytes1 b = code[i];
            if (b == 0x00) {
                seenNull = true;
            } else {
                if (seenNull) {
                    return false;
                }
                if (!_isUpperAlpha(b) && !_isDigit(b)) {
                    return false;
                }
            }
        }
        return true;
    }

    /**
     * @notice Checks whether byte `b` is uppercase ASCII A-Z.
     * @param b Input byte.
     * @return True if `0x41 <= b <= 0x5A`.
     */
    function _isUpperAlpha(bytes1 b) private pure returns (bool) {
        return b >= 0x41 && b <= 0x5A;
    }

    /**
     * @notice Checks whether byte `b` is ASCII digit 0-9.
     * @param b Input byte.
     * @return True if `0x30 <= b <= 0x39`.
     */
    function _isDigit(bytes1 b) private pure returns (bool) {
        return b >= 0x30 && b <= 0x39;
    }
}
