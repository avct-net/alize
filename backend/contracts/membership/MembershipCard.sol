// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {IMembershipCard} from "../interfaces/IMembershipCard.sol";
import {IMembershipRegistry} from "../interfaces/IMembershipRegistry.sol";
import {
    MemberType,
    MemberStatus,
    MODERATOR_ROLE,
    ISSUER_ROLE,
    ZeroAddressNotAllowed,
    SoulboundTokenNonTransferable,
    CardAlreadyIssued,
    InvalidCardId
} from "../types/AlizeTypes.sol";

/**
 * @title MembershipCard
 * @author Alize Chain
 * @notice Soulbound ERC-721 membership card NFT bound to a registered member in MembershipRegistry.
 * @dev Transfers between non-zero addresses revert unconditionally with `SoulboundTokenNonTransferable()`.
 *      Only `ISSUER_ROLE` may mint and only `MODERATOR_ROLE` may burn.
 *      Implements Option 1 gas optimization: a single updatable `_baseTokenURI` computes
 *      `<baseURI><tokenId>.json` dynamically without writing per-token URI strings on every mint.
 */
contract MembershipCard is ERC721, AccessControl, IMembershipCard {
    using Strings for uint256;

    /// @notice Linked MembershipRegistry contract queried for live active-member status.
    IMembershipRegistry public registry;

    /// @dev Global metadata base URI prefix (e.g. "https://alizechain.org/api/metadata/cards/").
    string private _baseTokenURI;

    /// @dev Incremental token identifier starting at 1 (0 denotes no card).
    uint256 private _nextTokenId = 1;

    /// @dev Mapping from holder address to their single card token ID.
    mapping(address holder => uint256 tokenId) private _cardOf;

    /// @dev Stored MemberType per minted card ID.
    mapping(uint256 tokenId => MemberType memberType) private _cardTypes;

    /// @dev Stored honorary MemberStatus per minted card ID.
    mapping(uint256 tokenId => MemberStatus memberStatus) private _cardStatuses;

    /// @dev Optional per-token URI override written only when `_baseTokenURI` is empty and `uri` is non-empty.
    mapping(uint256 tokenId => string customUri) private _customTokenURIs;

    /**
     * @notice Initializes the Soulbound MembershipCard contract with the interim admin multisig.
     * @param admin Address granted `DEFAULT_ADMIN_ROLE` and `MODERATOR_ROLE`.
     */
    constructor(address admin) ERC721("Alize Membership Card", "ALZECARD") {
        if (admin == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MODERATOR_ROLE, admin);
    }

    /**
     * @inheritdoc IMembershipCard
     */
    function mintCard(
        address to,
        MemberType mType,
        MemberStatus mStatus,
        string calldata uri
    ) external onlyRole(ISSUER_ROLE) returns (uint256 tokenId) {
        if (to == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (_cardOf[to] != 0) {
            revert CardAlreadyIssued(to);
        }

        tokenId = _nextTokenId++;
        _cardOf[to] = tokenId;
        _cardTypes[tokenId] = mType;
        _cardStatuses[tokenId] = mStatus;

        _safeMint(to, tokenId);

        // Option 1 gas optimization: skip per-token SSTORE when global _baseTokenURI is configured or uri is empty
        if (bytes(_baseTokenURI).length == 0 && bytes(uri).length > 0) {
            _customTokenURIs[tokenId] = uri;
        }

        emit CardMinted(to, tokenId, mType);
    }

    /**
     * @inheritdoc IMembershipCard
     */
    function burnCard(uint256 tokenId) external onlyRole(MODERATOR_ROLE) {
        address holder = _ownerOf(tokenId);
        if (holder == address(0)) {
            revert InvalidCardId(tokenId);
        }
        if (bytes(_customTokenURIs[tokenId]).length > 0) {
            delete _customTokenURIs[tokenId];
        }
        _burn(tokenId);
        emit CardBurned(tokenId, holder);
    }

    /**
     * @inheritdoc IMembershipCard
     */
    function setRegistry(address registry_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (registry_ == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        registry = IMembershipRegistry(registry_);
        emit RegistryUpdated(registry_);
    }

    /**
     * @inheritdoc IMembershipCard
     */
    function setBaseURI(string calldata newBaseURI) external onlyRole(DEFAULT_ADMIN_ROLE) {
        string memory previous = _baseTokenURI;
        _baseTokenURI = newBaseURI;
        emit BaseURIUpdated(previous, newBaseURI);
    }

    /**
     * @inheritdoc IMembershipCard
     */
    function baseURI() external view returns (string memory) {
        return _baseTokenURI;
    }

    /**
     * @notice Synchronizes the honorary status stored on a card when updated by moderation.
     * @param tokenId Card token ID.
     * @param mStatus Updated honorary MemberStatus.
     */
    function syncCardStatus(uint256 tokenId, MemberStatus mStatus) external onlyRole(ISSUER_ROLE) {
        if (_ownerOf(tokenId) == address(0)) {
            revert InvalidCardId(tokenId);
        }
        _cardStatuses[tokenId] = mStatus;
    }

    /**
     * @inheritdoc IMembershipCard
     */
    function isValid(uint256 cardId) external view returns (bool) {
        address holder = _ownerOf(cardId);
        if (holder == address(0) || address(registry) == address(0)) {
            return false;
        }
        return registry.isActive(holder);
    }

    /**
     * @inheritdoc IMembershipCard
     */
    function cardOf(address holder) external view returns (uint256) {
        return _cardOf[holder];
    }

    /**
     * @inheritdoc IMembershipCard
     */
    function cardTypeOf(uint256 cardId) external view returns (MemberType) {
        if (_ownerOf(cardId) == address(0)) {
            revert InvalidCardId(cardId);
        }
        return _cardTypes[cardId];
    }

    /**
     * @inheritdoc IMembershipCard
     */
    function cardStatusOf(uint256 cardId) external view returns (MemberStatus) {
        if (_ownerOf(cardId) == address(0)) {
            revert InvalidCardId(cardId);
        }
        return _cardStatuses[cardId];
    }

    /**
     * @notice Returns the token metadata URI for `tokenId`.
     * @dev When `_baseTokenURI` is configured, dynamically builds `<_baseTokenURI><tokenId>.json`.
     *      Otherwise falls back to an optional per-token URI if one was stored at mint time.
     * @param tokenId Card token identifier.
     * @return Metadata URI string.
     */
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        if (bytes(_baseTokenURI).length > 0) {
            return string.concat(_baseTokenURI, tokenId.toString(), ".json");
        }
        return _customTokenURIs[tokenId];
    }

    /**
     * @notice Returns true if `interfaceId` is supported by ERC721 or AccessControl.
     * @param interfaceId ERC-165 interface identifier.
     * @return True if supported.
     */
    function supportsInterface(bytes4 interfaceId) public view override(ERC721, AccessControl) returns (bool) {
        return super.supportsInterface(interfaceId);
    }

    /**
     * @notice Enforces Soulbound non-transferability: allows mint and burn only, reverts any user transfer.
     * @param to Destination address (address(0) on burn).
     * @param tokenId Card token identifier.
     * @param auth Authorized operator address.
     * @return Previous owner address.
     */
    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0)) {
            revert SoulboundTokenNonTransferable();
        }
        if (to == address(0) && from != address(0)) {
            _cardOf[from] = 0;
        }
        return super._update(to, tokenId, auth);
    }
}
