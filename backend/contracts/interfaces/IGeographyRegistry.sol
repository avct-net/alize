// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {GeoLocation} from "../types/AlizeTypes.sol";

/**
 * @title IGeographyErrors
 * @author Alize Chain
 * @notice Shared custom error interface ensuring identical ABI error selectors across
 *         GeographyRegistry and delegating registries (e.g. MembershipRegistry) at 0 runtime bytecode cost.
 */
interface IGeographyErrors {
    error UnsupportedCountry(bytes2 countryCode);
    error UnsupportedRegion(bytes2 countryCode, bytes3 regionCode);
    error RegionSubdivisionMismatch(bytes2 countryCode, bytes3 regionCode, bytes3 subdivisionCode);
    error UnsupportedSubdivision(bytes2 countryCode, bytes3 subdivisionCode);
    error SubdivisionRequired(bytes2 countryCode);
    error UnexpectedSubdivision(bytes2 countryCode, bytes3 subdivisionCode);
    error InvalidBatchSize(uint256 size);
}

/**
 * @title IGeographyRegistry
 * @author Alize Chain
 * @notice Isolated DAO-governable multi-country administrative geographic repository.
 */
interface IGeographyRegistry is IGeographyErrors {
    event CountrySupportUpdated(bytes2 indexed countryCode, bool supported, bool requiresSubdivision);
    event RegionSupportUpdated(bytes2 indexed countryCode, bytes3 indexed regionCode, bool supported);
    event SubdivisionSupportUpdated(
        bytes2 indexed countryCode,
        bytes3 indexed regionCode,
        bytes3 indexed subdivisionCode,
        bool supported
    );

    function supportedCountries(bytes2 countryCode) external view returns (bool);

    function subdivisionRequired(bytes2 countryCode) external view returns (bool);

    function supportedRegions(bytes32 key) external view returns (bool);

    function supportedLocations(bytes32 key) external view returns (bool);

    function subdivisionParentRegion(bytes32 key) external view returns (bytes3);

    function setCountrySupport(bytes2 countryCode, bool supported, bool requiresSubdivision) external;

    function setRegionSupport(bytes2 countryCode, bytes3 regionCode, bool supported) external;

    function setRegionSupportBatch(bytes2 countryCode, bytes3[] calldata regions, bool supported) external;

    function setSubdivisionSupport(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode,
        bool supported
    ) external;

    function setSubdivisionSupportBatch(
        bytes2 countryCode,
        bytes3[] calldata regionCodes,
        bytes3[] calldata subdivisions,
        bool supported
    ) external;

    function isSupportedRegion(bytes2 countryCode, bytes3 regionCode) external view returns (bool);

    function parentRegionOf(bytes2 countryCode, bytes3 subdivisionCode) external view returns (bytes3);

    function isSupportedLocation(
        bytes2 countryCode,
        bytes3 regionCode,
        bytes3 subdivisionCode
    ) external view returns (bool);

    function validateLocation(GeoLocation calldata location) external view;
}
