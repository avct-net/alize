// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ERC4337Utils} from "@openzeppelin/contracts/account/utils/draft-ERC4337Utils.sol";
import {IEntryPoint, IPaymaster, PackedUserOperation} from "@openzeppelin/contracts/interfaces/draft-IERC4337.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {ZeroAddressNotAllowed} from "../types/AlizeTypes.sol";

/**
 * @title AlizeVerifyingPaymaster
 * @author Alize Chain
 * @notice ERC-4337 v0.7 gas-sponsoring paymaster for the Alize Avalanche L1 (1 wei minBaseFee).
 * @dev Sponsors `PackedUserOperation` gas costs when accompanied by an off-chain ECDSA sponsorship
 *      signature from `verifyingSigner`, with optional strict target contract whitelisting so only
 *      Alize protocol calls (`MembershipRegistry`, `ActionValidator`, `AlizeStaking`, etc.) are sponsored.
 *
 *      `paymasterAndData` layout (ERC-4337 v0.7):
 *      - [0..20)   paymaster address (20 bytes)
 *      - [20..36)  paymasterVerificationGasLimit (16 bytes)
 *      - [36..52)  paymasterPostOpGasLimit (16 bytes)
 *      - [52..58)  validUntil (uint48, 6 bytes)
 *      - [58..64)  validAfter (uint48, 6 bytes)
 *      - [64..129) ECDSA signature (65 bytes) over `toEthSignedMessageHash(getHash(userOp, validUntil, validAfter))`
 */
contract AlizeVerifyingPaymaster is AccessControl, Pausable, IPaymaster {
    /// @dev Byte offset in `paymasterAndData` where paymaster-specific data starts (20 + 16 + 16).
    uint256 private constant PAYMASTER_DATA_OFFSET = 52;

    /// @dev Byte offset where the 65-byte ECDSA signature starts (52 + 6 + 6).
    uint256 private constant SIGNATURE_OFFSET = 64;

    /// @dev Selector of `AlizeSmartAccount.execute(address,uint256,bytes)`.
    bytes4 private constant EXECUTE_SELECTOR = bytes4(keccak256("execute(address,uint256,bytes)"));

    /// @dev Selector of `AlizeSmartAccount.executeBatch(address[],uint256[],bytes[])`.
    bytes4 private constant EXECUTE_BATCH_SELECTOR = bytes4(keccak256("executeBatch(address[],uint256[],bytes[])"));

    /// @notice Configured EntryPoint v0.7 contract.
    IEntryPoint public immutable entryPoint;

    /// @notice Off-chain backend signer authorizing gas sponsorship.
    address public verifyingSigner;

    /// @notice When true, only calls targeting `allowedTargets` are eligible for sponsorship.
    bool public enforceTargetWhitelist;

    /// @notice Whitelisted destination contracts when `enforceTargetWhitelist` is enabled.
    mapping(address target => bool allowed) public allowedTargets;

    /// @notice Emitted when the off-chain verifying signer is updated.
    event VerifyingSignerUpdated(address indexed previousSigner, address indexed newSigner);

    /// @notice Emitted when target whitelisting mode is toggled.
    event TargetWhitelistModeUpdated(bool enforced);

    /// @notice Emitted when a target contract's sponsorship eligibility changes.
    event AllowedTargetUpdated(address indexed target, bool allowed);

    /// @notice Emitted after a sponsored UserOperation settles in `postOp`.
    event UserOpSponsored(address indexed sender, uint256 actualGasCost, PostOpMode mode);

    /// @notice Reverted when a function restricted to EntryPoint is called by another address.
    error OnlyEntryPoint(address caller);

    /// @notice Reverted when `paymasterAndData` has an invalid length.
    error InvalidPaymasterDataLength();

    /**
     * @notice Deploys the Alize verifying paymaster.
     * @param entryPoint_ EntryPoint v0.7 address.
     * @param admin_ Address granted `DEFAULT_ADMIN_ROLE` (Safe multisig in production).
     * @param verifyingSigner_ Off-chain backend signer authorizing gas sponsorships.
     */
    constructor(IEntryPoint entryPoint_, address admin_, address verifyingSigner_) {
        if (address(entryPoint_) == address(0) || admin_ == address(0) || verifyingSigner_ == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        entryPoint = entryPoint_;
        verifyingSigner = verifyingSigner_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin_);
        emit VerifyingSignerUpdated(address(0), verifyingSigner_);
    }

    modifier onlyEntryPoint() {
        if (msg.sender != address(entryPoint)) {
            revert OnlyEntryPoint(msg.sender);
        }
        _;
    }

    /**
     * @notice Computes the deterministic sponsorship hash signed by `verifyingSigner`.
     * @param userOp Packed ERC-4337 v0.7 UserOperation.
     * @param validUntil Expiration unix timestamp (0 = no upper bound).
     * @param validAfter Activation unix timestamp.
     * @return Digest to sign with `eth_sign` / `signMessage`.
     */
    function getHash(
        PackedUserOperation calldata userOp,
        uint48 validUntil,
        uint48 validAfter
    ) public view returns (bytes32) {
        return
            keccak256(
                abi.encode(
                    userOp.sender,
                    userOp.nonce,
                    keccak256(userOp.initCode),
                    keccak256(userOp.callData),
                    userOp.accountGasLimits,
                    userOp.preVerificationGas,
                    userOp.gasFees,
                    block.chainid,
                    address(this),
                    validUntil,
                    validAfter
                )
            );
    }

    /**
     * @inheritdoc IPaymaster
     */
    function validatePaymasterUserOp(
        PackedUserOperation calldata userOp,
        bytes32,
        uint256
    ) external view override onlyEntryPoint returns (bytes memory context, uint256 validationData) {
        if (paused()) {
            return ("", ERC4337Utils.SIG_VALIDATION_FAILED);
        }

        bytes calldata pmAndData = userOp.paymasterAndData;
        if (pmAndData.length != SIGNATURE_OFFSET + 65) {
            revert InvalidPaymasterDataLength();
        }

        uint48 validUntil = uint48(bytes6(pmAndData[PAYMASTER_DATA_OFFSET:PAYMASTER_DATA_OFFSET + 6]));
        uint48 validAfter = uint48(bytes6(pmAndData[PAYMASTER_DATA_OFFSET + 6:SIGNATURE_OFFSET]));
        bytes calldata signature = pmAndData[SIGNATURE_OFFSET:];

        if (enforceTargetWhitelist && !_isCallDataAllowed(userOp.callData)) {
            return ("", ERC4337Utils.packValidationData(false, validAfter, validUntil));
        }

        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(getHash(userOp, validUntil, validAfter));
        (address recovered, ECDSA.RecoverError err, ) = ECDSA.tryRecoverCalldata(digest, signature);
        bool sigValid = (err == ECDSA.RecoverError.NoError && recovered == verifyingSigner);

        context = abi.encode(userOp.sender);
        validationData = ERC4337Utils.packValidationData(sigValid, validAfter, validUntil);
    }

    /**
     * @inheritdoc IPaymaster
     */
    function postOp(
        PostOpMode mode,
        bytes calldata context,
        uint256 actualGasCost,
        uint256
    ) external override onlyEntryPoint {
        address sender = context.length >= 32 ? abi.decode(context, (address)) : address(0);
        emit UserOpSponsored(sender, actualGasCost, mode);
    }

    // --- Admin & EntryPoint Deposit/Stake Management ---

    function setVerifyingSigner(address newSigner) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newSigner == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        address prev = verifyingSigner;
        verifyingSigner = newSigner;
        emit VerifyingSignerUpdated(prev, newSigner);
    }

    function setEnforceTargetWhitelist(bool enforced) external onlyRole(DEFAULT_ADMIN_ROLE) {
        enforceTargetWhitelist = enforced;
        emit TargetWhitelistModeUpdated(enforced);
    }

    function setAllowedTarget(address target, bool allowed) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (target == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        allowedTargets[target] = allowed;
        emit AllowedTargetUpdated(target, allowed);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    function deposit() external payable {
        entryPoint.depositTo{value: msg.value}(address(this));
    }

    function getDeposit() external view returns (uint256) {
        return entryPoint.balanceOf(address(this));
    }

    function withdrawTo(address payable withdrawAddress, uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        entryPoint.withdrawTo(withdrawAddress, amount);
    }

    function addStake(uint32 unstakeDelaySec) external payable onlyRole(DEFAULT_ADMIN_ROLE) {
        entryPoint.addStake{value: msg.value}(unstakeDelaySec);
    }

    function unlockStake() external onlyRole(DEFAULT_ADMIN_ROLE) {
        entryPoint.unlockStake();
    }

    function withdrawStake(address payable withdrawAddress) external onlyRole(DEFAULT_ADMIN_ROLE) {
        entryPoint.withdrawStake(withdrawAddress);
    }

    /**
     * @dev Checks that `callData` calls `execute` or `executeBatch` strictly against whitelisted targets.
     */
    function _isCallDataAllowed(bytes calldata callData) private view returns (bool) {
        if (callData.length < 4) return false;
        bytes4 selector = bytes4(callData[:4]);

        if (selector == EXECUTE_SELECTOR) {
            if (callData.length < 36) return false;
            address target = abi.decode(callData[4:36], (address));
            return allowedTargets[target];
        }

        if (selector == EXECUTE_BATCH_SELECTOR) {
            (address[] memory targets, , ) = abi.decode(callData[4:], (address[], uint256[], bytes[]));
            if (targets.length == 0) return false;
            for (uint256 i = 0; i < targets.length; ++i) {
                if (!allowedTargets[targets[i]]) {
                    return false;
                }
            }
            return true;
        }

        return false;
    }

    receive() external payable {
        entryPoint.depositTo{value: msg.value}(address(this));
    }
}
