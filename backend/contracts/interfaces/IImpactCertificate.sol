// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {CertificateData} from "../types/AlizeTypes.sol";

/**
 * @title IImpactCertificate
 * @author Alize Chain
 * @notice Interface for Soulbound ERC-721 Impact Certificates linking treasury funding to resilience snapshots.
 */
interface IImpactCertificate {
    /**
     * @notice Emitted when an ImpactCertificate SBT is minted to a treasury funder.
     * @param certificateId Newly minted certificate token ID.
     * @param funder Funder address receiving the certificate.
     * @param contributionAmount Verified ALZE contribution amount.
     * @param snapshotId Sealed ResilienceIndex snapshot identifier.
     */
    event ImpactCertificateMinted(
        uint256 indexed certificateId,
        address indexed funder,
        uint256 contributionAmount,
        uint256 indexed snapshotId
    );

    /**
     * @notice Mints a Soulbound ImpactCertificate tied to a verified contribution and closed snapshot.
     * @param funder Funder address recorded in AlizeTreasury.
     * @param contributionAmount Declared contribution amount matching Treasury records.
     * @param snapshotId Sealed snapshot identifier in ResilienceIndex.
     * @param uri Metadata URI describing the attestation.
     * @return certificateId Newly minted certificate token ID.
     */
    function mintCertificate(
        address funder,
        uint256 contributionAmount,
        uint256 snapshotId,
        string calldata uri
    ) external returns (uint256 certificateId);

    /**
     * @notice Returns certificate details for `certificateId`.
     * @param certificateId Certificate token ID.
     * @return CertificateData struct.
     */
    function getCertificate(uint256 certificateId) external view returns (CertificateData memory);
}
