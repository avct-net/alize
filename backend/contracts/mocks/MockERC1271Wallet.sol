// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/**
 * @title MockERC1271Wallet
 * @author Alize Chain
 * @notice Minimal ERC-1271 smart contract wallet mock used to verify contract-signature validation in ActionValidator.
 */
contract MockERC1271Wallet is IERC1271, IERC721Receiver {
    /// @notice Authorized EOA signer for this smart wallet.
    address public immutable owner;

    /**
     * @notice Initializes the ERC-1271 wallet with its EOA signer.
     * @param owner_ Signer address validating signatures via `isValidSignature`.
     */
    constructor(address owner_) {
        owner = owner_;
    }

    /**
     * @notice Validates an EIP-712 digest against the wallet's EOA owner signature.
     * @param hash Digest hash to verify.
     * @param signature Signature bytes produced by `owner`.
     * @return magicValue ERC-1271 magic value `0x1626ba7e` if valid, `0xffffffff` otherwise.
     */
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4 magicValue) {
        (address recovered, ECDSA.RecoverError err, ) = ECDSA.tryRecover(hash, signature);
        if (err == ECDSA.RecoverError.NoError && recovered == owner) {
            return IERC1271.isValidSignature.selector;
        }
        return bytes4(0xffffffff);
    }

    /**
     * @notice Accepts Soulbound ERC-721 MembershipCard safe mints.
     * @return ERC721Receiver selector.
     */
    function onERC721Received(
        address,
        address,
        uint256,
        bytes calldata
    ) external pure returns (bytes4) {
        return IERC721Receiver.onERC721Received.selector;
    }
}
