// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {MemberType, MemberStatus} from "../types/AlizeTypes.sol";

/**
 * @title IMembershipCard
 * @author Alize Chain
 * @notice Interface for Soulbound ERC-721 membership cards.
 */
interface IMembershipCard {
    /**
     * @notice Emitted when a Soulbound membership card is minted to a new member.
     * @param to Member address receiving the card.
     * @param tokenId Minted card identifier.
     * @param memberType Member type recorded on the card.
     */
    event CardMinted(address indexed to, uint256 indexed tokenId, MemberType memberType);

    /**
     * @notice Emitted when a Soulbound membership card is burned by moderation/governance.
     * @param tokenId Burned card identifier.
     * @param holder Former holder address.
     */
    event CardBurned(uint256 indexed tokenId, address indexed holder);

    /**
     * @notice Emitted when the linked MembershipRegistry address is updated.
     * @param registry Address of the MembershipRegistry contract.
     */
    event RegistryUpdated(address indexed registry);

    /**
     * @notice Emitted when the global base metadata URI is updated (Option 1 gas optimization).
     * @param previousBaseURI Previous base URI.
     * @param newBaseURI New base URI prefix (e.g. "https://alizechain.org/api/metadata/cards/").
     */
    event BaseURIUpdated(string previousBaseURI, string newBaseURI);

    /**
     * @notice Mints a new Soulbound membership card. Restricted to ISSUER_ROLE.
     * @param to Member receiving the card.
     * @param mType MemberType assigned at registration.
     * @param mStatus Initial MemberStatus (NONE).
     * @param uri Metadata URI for the card.
     * @return tokenId Newly minted token identifier.
     */
    function mintCard(
        address to,
        MemberType mType,
        MemberStatus mStatus,
        string calldata uri
    ) external returns (uint256 tokenId);

    /**
     * @notice Burns a membership card. Restricted to MODERATOR_ROLE.
     * @param tokenId Card token identifier to burn.
     */
    function burnCard(uint256 tokenId) external;

    /**
     * @notice Sets the MembershipRegistry contract used for live active-status validation.
     * @param registry MembershipRegistry address.
     */
    function setRegistry(address registry) external;

    /**
     * @notice Sets the global `_baseTokenURI` prefix for off-chain JSON metadata (`<baseURI><tokenId>.json`).
     * @param newBaseURI New base URI string (empty string disables global base URI fallback).
     */
    function setBaseURI(string calldata newBaseURI) external;

    /**
     * @notice Returns the currently configured global base metadata URI prefix.
     * @return Current base URI string.
     */
    function baseURI() external view returns (string memory);

    /**
     * @notice Returns true if `cardId` exists and its holder is currently active in MembershipRegistry.
     * @param cardId Card token identifier.
     * @return True if valid and active.
     */
    function isValid(uint256 cardId) external view returns (bool);

    /**
     * @notice Returns the card tokenId held by `holder` (0 if none).
     * @param holder Member address.
     * @return Card token identifier.
     */
    function cardOf(address holder) external view returns (uint256);

    /**
     * @notice Returns the MemberType stored on `cardId`.
     * @param cardId Card token identifier.
     * @return MemberType of the card.
     */
    function cardTypeOf(uint256 cardId) external view returns (MemberType);

    /**
     * @notice Returns the MemberStatus stored on `cardId`.
     * @param cardId Card token identifier.
     * @return MemberStatus of the card.
     */
    function cardStatusOf(uint256 cardId) external view returns (MemberStatus);
}
