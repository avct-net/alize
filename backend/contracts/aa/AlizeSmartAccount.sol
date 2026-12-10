// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {Account} from "@openzeppelin/contracts/account/Account.sol";
import {ERC4337Utils} from "@openzeppelin/contracts/account/utils/draft-ERC4337Utils.sol";
import {IEntryPoint, PackedUserOperation} from "@openzeppelin/contracts/interfaces/draft-IERC4337.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {ERC721Holder} from "@openzeppelin/contracts/token/ERC721/utils/ERC721Holder.sol";
import {SignerECDSA} from "@openzeppelin/contracts/utils/cryptography/signers/SignerECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {ZeroAddressNotAllowed} from "../types/AlizeTypes.sol";

/**
 * @title AlizeSmartAccount
 * @author Alize Chain
 * @notice ERC-4337 v0.7 smart contract account cloned via EIP-1167 for Alize members.
 * @dev Combines:
 *      - OpenZeppelin ERC-4337 `Account` + `SignerECDSA` (EntryPoint v0.7 `toEthSignedMessageHash` convention)
 *      - ERC-1271 `isValidSignature` (native compatibility with `ActionValidator.validateAction`)
 *      - `ERC721Holder` (required so `MembershipCard._safeMint` succeeds during sponsored `registerMember`)
 *      - Single and batch execution (`execute` / `executeBatch`) restricted to EntryPoint or account owner.
 */
contract AlizeSmartAccount is Account, SignerECDSA, Initializable, ERC721Holder, IERC1271 {
    /// @dev ERC-1271 magic value returned when a signature is valid.
    bytes4 private constant ERC1271_MAGIC_VALUE = 0x1626ba7e;

    /// @dev Configured EntryPoint v0.7 instance (canonical or L1-deployed).
    IEntryPoint private immutable _entryPoint;

    /// @notice Emitted once when a cloned smart account is initialized.
    event AlizeSmartAccountInitialized(address indexed entryPoint, address indexed owner);

    /// @notice Emitted when an external call is executed by this smart account.
    event CallExecuted(address indexed target, uint256 value, bytes data);

    /// @notice Reverted when batch array lengths do not match.
    error BatchLengthMismatch();

    /// @notice Reverted when an inner call executed by the account fails.
    error ExecutionFailed(bytes revertData);

    /**
     * @notice Deploys the master implementation bound to `entryPoint_` and locks its initializer.
     * @param entryPoint_ EntryPoint v0.7 address on the target network.
     */
    constructor(IEntryPoint entryPoint_) SignerECDSA(address(0)) {
        if (address(entryPoint_) == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        _entryPoint = entryPoint_;
        _disableInitializers();
    }

    /**
     * @notice Initializes a freshly cloned EIP-1167 AlizeSmartAccount with its ECDSA owner.
     * @param owner_ Controlling signer address (embedded wallet / passkey-derived ECDSA key).
     */
    function initialize(address owner_) external initializer {
        if (owner_ == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        _setSigner(owner_);
        emit AlizeSmartAccountInitialized(address(_entryPoint), owner_);
    }

    /**
     * @inheritdoc Account
     */
    function entryPoint() public view override returns (IEntryPoint) {
        return _entryPoint;
    }

    /**
     * @notice Returns the controlling ECDSA owner address (alias for `signer()`).
     */
    function owner() external view returns (address) {
        return signer();
    }

    /**
     * @notice Executes a single call from this Smart Account.
     * @dev Callable by the configured EntryPoint (via UserOperation) or directly by the owner.
     * @param target Destination contract address.
     * @param value Native token value to forward.
     * @param data Encoded calldata.
     */
    function execute(address target, uint256 value, bytes calldata data) external returns (bytes memory result) {
        _checkEntryPointOrOwner();
        result = _call(target, value, data);
    }

    /**
     * @notice Executes a batch of calls atomically from this Smart Account (e.g. approve + stake).
     * @param targets Destination addresses.
     * @param values Native token values to forward.
     * @param datas Encoded calldatas.
     */
    function executeBatch(
        address[] calldata targets,
        uint256[] calldata values,
        bytes[] calldata datas
    ) external returns (bytes[] memory results) {
        _checkEntryPointOrOwner();
        uint256 len = targets.length;
        if (len != values.length || len != datas.length) {
            revert BatchLengthMismatch();
        }
        results = new bytes[](len);
        for (uint256 i = 0; i < len; ++i) {
            results[i] = _call(targets[i], values[i], datas[i]);
        }
    }

    /**
     * @inheritdoc IERC1271
     * @dev Validates raw EIP-712 digests (used by `ActionValidator`) as well as eth-signed hashes.
     */
    function isValidSignature(bytes32 hash, bytes calldata signature) external view override returns (bytes4) {
        if (_rawSignatureValidation(hash, signature)) {
            return ERC1271_MAGIC_VALUE;
        }
        if (_rawSignatureValidation(MessageHashUtils.toEthSignedMessageHash(hash), signature)) {
            return ERC1271_MAGIC_VALUE;
        }
        return 0xffffffff;
    }

    /**
     * @dev EntryPoint v0.7 standard: signers sign `toEthSignedMessageHash(userOpHash)`
     *      (compatible with `viem` `signMessage({ message: { raw: userOpHash } })` and Alto/Rundler).
     */
    function _signableUserOpHash(
        PackedUserOperation calldata,
        bytes32 userOpHash
    ) internal pure override returns (bytes32) {
        return MessageHashUtils.toEthSignedMessageHash(userOpHash);
    }

    /**
     * @dev Allows calls from EntryPoint, the account itself, or the controlling ECDSA owner.
     */
    function _checkEntryPointOrOwner() internal view {
        if (msg.sender != address(_entryPoint) && msg.sender != address(this) && msg.sender != signer()) {
            revert AccountUnauthorized(msg.sender);
        }
    }

    /**
     * @dev Performs a low-level call and bubbles up revert data on failure.
     */
    function _call(address target, uint256 value, bytes calldata data) internal returns (bytes memory result) {
        if (target == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        bool success;
        (success, result) = target.call{value: value}(data);
        if (!success) {
            if (result.length > 0) {
                assembly ("memory-safe") {
                    revert(add(result, 32), mload(result))
                }
            }
            revert ExecutionFailed(result);
        }
        emit CallExecuted(target, value, data);
    }
}
