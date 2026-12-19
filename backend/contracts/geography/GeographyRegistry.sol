// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IGeographyRegistry} from "../interfaces/IGeographyRegistry.sol";
import {
    GeoLocation,
    DAO_ROLE,
    REGISTRY_ROLE,
    UnauthorizedCaller,
    ZeroAddressNotAllowed
} from "../types/AlizeTypes.sol";

/**
 * @title GeographyRegistry
 * @author Alize Chain
 * @notice Isolated, DAO-governable multi-country administrative geographic repository
 *         extracted from MembershipRegistry (ISO 3166-1 alpha-2, regions, ISO 3166-2 subdivisions).
 */
contract GeographyRegistry is AccessControl, IGeographyRegistry {
    /// @notice Maximum allowed batch size for territorial configuration helpers.
    uint256 public constant MAX_GEO_BATCH_SIZE = 100;

    /// @inheritdoc IGeographyRegistry
    mapping(bytes2 => bool) public supportedCountries;

    /// @inheritdoc IGeographyRegistry
    mapping(bytes2 => bool) public subdivisionRequired;

    /// @inheritdoc IGeographyRegistry
    mapping(bytes32 => bool) public supportedRegions;

    /// @inheritdoc IGeographyRegistry
    mapping(bytes32 => bool) public supportedLocations;

    /// @inheritdoc IGeographyRegistry
    mapping(bytes32 => bytes3) public subdivisionParentRegion;

    /// @dev Count of currently enabled subdivisions per country code.
    mapping(bytes2 => uint256) private _countrySubdivisionCount;

    modifier onlyGeoAdmin() {
        _checkGeoAdmin();
        _;
    }

    function _checkGeoAdmin() private view {
        if (
            !hasRole(DEFAULT_ADMIN_ROLE, msg.sender) &&
            !hasRole(DAO_ROLE, msg.sender) &&
            !hasRole(REGISTRY_ROLE, msg.sender)
        ) {
            revert UnauthorizedCaller(msg.sender);
        }
    }

    constructor(address admin, address daoGovernor) {
        if (admin == address(0) || daoGovernor == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(DAO_ROLE, daoGovernor);
    }

    /**
     * @inheritdoc IGeographyRegistry
     */
    function setCountrySupport(
        bytes2 countryCode,
        bool supported,
        bool requiresSubdivision
    ) external onlyGeoAdmin {
        if (!_isValidCountryCode(countryCode)) {
            revert UnsupportedCountry(countryCode);
        }
        supportedCountries[countryCode] = supported;
        subdivisionRequired[countryCode] = requiresSubdivision;
        emit CountrySupportUpdated(countryCode, supported, requiresSubdivision);
    }

    /**
     * @inheritdoc IGeographyRegistry
     */
    function setRegionSupport(bytes2 countryCode, bytes3 regionCode, bool supported) external onlyGeoAdmin {
        _setRegionSupport(countryCode, regionCode, supported);
    }

    /**
     * @inheritdoc IGeographyRegistry
     */
    function setRegionSupportBatch(
        bytes2 countryCode,
        bytes3[] calldata regions,
        bool supported
    ) external onlyGeoAdmin {
        uint256 len = regions.length;
        if (len == 0 || len > MAX_GEO_BATCH_SIZE) {
            revert InvalidBatchSize(len);
        }
        for (uint256 i = 0; i < len; ++i) {
            _setRegionSupport(countryCode, regions[i], supported);
        }
    }

    /**
     * @inheritdoc IGeographyRegistry
     */
    function setSubdivisionSupport(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode,
        bool supported
    ) external onlyGeoAdmin {
        _setSubdivisionSupport(countryCode, regionCode, subdivisionCode, supported);
    }

    /**
     * @inheritdoc IGeographyRegistry
     */
    function setSubdivisionSupportBatch(
        bytes2 countryCode,
        bytes3[] calldata regionCodes,
        bytes3[] calldata subdivisions,
        bool supported
    ) external onlyGeoAdmin {
        uint256 len = subdivisions.length;
        if (len == 0 || len > MAX_GEO_BATCH_SIZE || regionCodes.length != len) {
            revert InvalidBatchSize(len);
        }
        for (uint256 i = 0; i < len; ++i) {
            _setSubdivisionSupport(countryCode, regionCodes[i], subdivisions[i], supported);
        }
    }

    /**
     * @inheritdoc IGeographyRegistry
     */
    function isSupportedRegion(bytes2 countryCode, bytes3 regionCode) external view returns (bool) {
        if (!_isValidCountryCode(countryCode) || !supportedCountries[countryCode]) {
            return false;
        }
        if (!_isValidSubdivisionCode(regionCode)) {
            return false;
        }
        return supportedRegions[_geoPairKey(countryCode, regionCode)];
    }

    /**
     * @inheritdoc IGeographyRegistry
     */
    function parentRegionOf(bytes2 countryCode, bytes3 subdivisionCode) external view returns (bytes3) {
        return subdivisionParentRegion[_geoPairKey(countryCode, subdivisionCode)];
    }

    /**
     * @inheritdoc IGeographyRegistry
     */
    function isSupportedLocation(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (bool) {
        return _checkLocation(countryCode, regionCode, subdivisionCode, false) == 0;
    }

    /**
     * @inheritdoc IGeographyRegistry
     */
    function validateLocation(GeoLocation calldata location) external view {
        uint8 code = _checkLocation(location.countryCode, location.regionCode, location.subdivisionCode, true);
        if (code == 0) return;
        if (code == 1) revert UnsupportedCountry(location.countryCode);
        if (code == 2) revert UnsupportedRegion(location.countryCode, location.regionCode);
        if (code == 3) revert SubdivisionRequired(location.countryCode);
        if (code == 4) revert UnsupportedSubdivision(location.countryCode, location.subdivisionCode);
        if (code == 5) revert UnexpectedSubdivision(location.countryCode, location.subdivisionCode);
        revert RegionSubdivisionMismatch(location.countryCode, location.regionCode, location.subdivisionCode);
    }

    function _setRegionSupport(bytes2 countryCode, bytes3 regionCode, bool supported) private {
        if (!_isValidCountryCode(countryCode)) {
            revert UnsupportedCountry(countryCode);
        }
        if (!_isValidSubdivisionCode(regionCode)) {
            revert UnsupportedRegion(countryCode, regionCode);
        }
        supportedRegions[_geoPairKey(countryCode, regionCode)] = supported;
        emit RegionSupportUpdated(countryCode, regionCode, supported);
    }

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
            if (supported && !supportedRegions[_geoPairKey(countryCode, regionCode)]) {
                revert UnsupportedRegion(countryCode, regionCode);
            }
        }
        bytes32 subKey = _geoPairKey(countryCode, subdivisionCode);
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
     * @dev Shared location validator returning 0 if valid or error code 1..6.
     */
    function _checkLocation(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode,
        bool strictUnexpected
    ) private view returns (uint8) {
        if (!_isValidCountryCode(countryCode) || !supportedCountries[countryCode]) {
            return 1;
        }
        if (regionCode != bytes3(0)) {
            if (!_isValidSubdivisionCode(regionCode) || !supportedRegions[_geoPairKey(countryCode, regionCode)]) {
                return 2;
            }
        }
        if (subdivisionCode == bytes3(0)) {
            return subdivisionRequired[countryCode] ? 3 : 0;
        }
        if (!_isValidSubdivisionCode(subdivisionCode)) {
            return 4;
        }
        if (strictUnexpected && !subdivisionRequired[countryCode] && _countrySubdivisionCount[countryCode] == 0) {
            return 5;
        }
        bytes32 subKey = _geoPairKey(countryCode, subdivisionCode);
        if (!supportedLocations[subKey]) {
            return 4;
        }
        bytes3 expectedRegion = subdivisionParentRegion[subKey];
        if (expectedRegion != bytes3(0) && regionCode != expectedRegion) {
            return 6;
        }
        return 0;
    }

    function _geoPairKey(bytes2 countryCode, bytes3 code) private pure returns (bytes32) {
        return keccak256(abi.encode(countryCode, code));
    }

    function _isValidCountryCode(bytes2 code) private pure returns (bool) {
        return _isUpperAlpha(code[0]) && _isUpperAlpha(code[1]);
    }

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
                if (seenNull || (!_isUpperAlpha(b) && !_isDigit(b))) {
                    return false;
                }
            }
        }
        return true;
    }

    function _isUpperAlpha(bytes1 b) private pure returns (bool) {
        return b >= 0x41 && b <= 0x5A;
    }

    function _isDigit(bytes1 b) private pure returns (bool) {
        return b >= 0x30 && b <= 0x39;
    }
}
