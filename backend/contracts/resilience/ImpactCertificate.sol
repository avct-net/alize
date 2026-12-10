// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC721URIStorage} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IImpactCertificate} from "../interfaces/IImpactCertificate.sol";
import {IResilience} from "../interfaces/IResilience.sol";
import {IAlizeTreasury} from "../interfaces/IAlizeTreasury.sol";
import {
    CertificateData,
    MODERATOR_ROLE,
    ZeroAddressNotAllowed,
    SoulboundTokenNonTransferable,
    InvalidCardId,
    ContributionMismatch
} from "../types/AlizeTypes.sol";

/**
 * @title ImpactCertificate
 * @author Alize Chain
 * @notice Soulbound ERC-721 certificates verifying on-chain treasury contributions against sealed IRC/ICE snapshots.
 * @dev Non-transferable SBT; minting cross-checks both `AlizeTreasury` cumulative contributions and `ResilienceIndex` snapshots.
 */
contract ImpactCertificate is ERC721, ERC721URIStorage, AccessControl, IImpactCertificate {
    /// @notice ResilienceIndex contract providing sealed IRC/ICE snapshot metrics.
    IResilience public immutable resilienceIndex;

    /// @notice AlizeTreasury contract providing verified cumulative funder contributions.
    IAlizeTreasury public immutable treasury;

    /// @dev Incremental token identifier starting at 1.
    uint256 private _nextCertificateId = 1;

    /// @dev Certificate metadata indexed by token ID.
    mapping(uint256 certificateId => CertificateData data) private _certificates;

    /// @dev Cumulative ALZE already certified per funder to allow incremental certifications without double counting.
    mapping(address funder => uint256 certifiedAmount) private _certifiedAmounts;

    /**
     * @notice Initializes the ImpactCertificate SBT contract.
     * @param resilienceIndex_ ResilienceIndex contract address.
     * @param treasury_ AlizeTreasury contract address.
     * @param admin Address granted `DEFAULT_ADMIN_ROLE` and `MODERATOR_ROLE`.
     */
    constructor(
        address resilienceIndex_,
        address treasury_,
        address admin
    ) ERC721("Alize Impact Certificate", "ALZECERT") {
        if (resilienceIndex_ == address(0) || treasury_ == address(0) || admin == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        resilienceIndex = IResilience(resilienceIndex_);
        treasury = IAlizeTreasury(treasury_);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MODERATOR_ROLE, admin);
    }

    /**
     * @inheritdoc IImpactCertificate
     */
    function mintCertificate(
        address funder,
        uint256 contributionAmount,
        uint256 snapshotId,
        string calldata uri
    ) external onlyRole(MODERATOR_ROLE) returns (uint256 certificateId) {
        if (funder == address(0)) {
            revert ZeroAddressNotAllowed();
        }

        // Cross-check snapshot existence (reverts InvalidSnapshotId if missing)
        resilienceIndex.getSnapshotMeta(snapshotId);

        // Cross-check treasury contribution balance against declared uncertified amount
        (uint256 recordedTotal, ) = treasury.getContribution(funder);
        uint256 uncertified = recordedTotal - _certifiedAmounts[funder];
        if (contributionAmount == 0 || contributionAmount != uncertified) {
            revert ContributionMismatch(funder, contributionAmount, uncertified);
        }

        _certifiedAmounts[funder] += contributionAmount;
        certificateId = _nextCertificateId++;

        _certificates[certificateId] = CertificateData({
            funder: funder,
            contributionAmount: contributionAmount,
            snapshotId: snapshotId,
            issuedAt: uint64(block.timestamp)
        });

        _safeMint(funder, certificateId);
        _setTokenURI(certificateId, uri);

        emit ImpactCertificateMinted(certificateId, funder, contributionAmount, snapshotId);
    }

    /**
     * @inheritdoc IImpactCertificate
     */
    function getCertificate(uint256 certificateId) external view returns (CertificateData memory) {
        if (_ownerOf(certificateId) == address(0)) {
            revert InvalidCardId(certificateId);
        }
        return _certificates[certificateId];
    }

    /**
     * @notice Returns the token metadata URI for `tokenId`.
     * @param tokenId Certificate token identifier.
     * @return Metadata URI string.
     */
    function tokenURI(uint256 tokenId) public view override(ERC721, ERC721URIStorage) returns (string memory) {
        return super.tokenURI(tokenId);
    }

    /**
     * @notice Returns true if `interfaceId` is supported by ERC721, ERC721URIStorage, or AccessControl.
     * @param interfaceId ERC-165 interface identifier.
     * @return True if supported.
     */
    function supportsInterface(
        bytes4 interfaceId
    ) public view override(ERC721, ERC721URIStorage, AccessControl) returns (bool) {
        return super.supportsInterface(interfaceId);
    }

    /**
     * @notice Enforces Soulbound non-transferability: reverts any user-to-user transfer.
     * @param to Destination address.
     * @param tokenId Certificate token identifier.
     * @param auth Authorized operator address.
     * @return Previous owner address.
     */
    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0)) {
            revert SoulboundTokenNonTransferable();
        }
        return super._update(to, tokenId, auth);
    }
}
