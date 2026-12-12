// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ERC4337Utils} from "@openzeppelin/contracts/account/utils/draft-ERC4337Utils.sol";
import {IEntryPoint, IPaymaster, PackedUserOperation} from "@openzeppelin/contracts/interfaces/draft-IERC4337.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {IWalletFactory} from "../interfaces/IWalletFactory.sol";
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

    /// @dev Selector of `AlizeWallet.send(address,uint256)`.
    bytes4 private constant WALLET_SEND_SELECTOR = bytes4(keccak256("send(address,uint256)"));

    /// @dev Selector of `AlizeWallet.approveSpender(address,address,uint256)`.
    bytes4 private constant WALLET_APPROVE_SPENDER_SELECTOR =
        bytes4(keccak256("approveSpender(address,address,uint256)"));

    /// @notice Configured EntryPoint v0.7 contract.
    IEntryPoint public immutable entryPoint;

    /// @notice Off-chain backend signer authorizing gas sponsorship.
    address public verifyingSigner;

    /// @notice Optional WalletFactory enabling dynamic sponsorship of each sender's own AlizeWallet clone.
    IWalletFactory public walletFactory;

    /// @notice When true, only calls targeting `allowedTargets` (or the sender's own AlizeWallet) are eligible.
    bool public enforceTargetWhitelist;

    /// @notice Whitelisted destination contracts when `enforceTargetWhitelist` is enabled.
    mapping(address target => bool allowed) public allowedTargets;

    /// @notice Emitted when the off-chain verifying signer is updated.
    event VerifyingSignerUpdated(address indexed previousSigner, address indexed newSigner);

    /// @notice Emitted when the WalletFactory reference used for dynamic AlizeWallet whitelisting is updated.
    event WalletFactoryUpdated(address indexed previousFactory, address indexed newFactory);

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

        if (enforceTargetWhitelist && !_isCallDataAllowed(userOp.sender, userOp.callData)) {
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

    /**
     * @notice Sets the WalletFactory used to dynamically authorize each sender's own AlizeWallet clone.
     * @dev Passing `address(0)` disables dynamic wallet sponsoring without pausing the Paymaster.
     * @param newFactory WalletFactory address (or `address(0)` to disable).
     */
    function setWalletFactory(address newFactory) external onlyRole(DEFAULT_ADMIN_ROLE) {
        address prev = address(walletFactory);
        walletFactory = IWalletFactory(newFactory);
        emit WalletFactoryUpdated(prev, newFactory);
    }

    /**
     * @notice Single on-chain source of truth checking whether `sender` may execute `callData` under Paymaster policy.
     * @dev Called off-chain by `/api/aa/paymaster` so server and on-chain whitelist rules never diverge.
     * @param sender Smart account address (`userOp.sender`).
     * @param callData Encoded `AlizeSmartAccount.execute` or `executeBatch` calldata.
     * @return True if the call is permitted under current Paymaster whitelist policy.
     */
    function isCallAllowed(address sender, bytes calldata callData) external view returns (bool) {
        if (!enforceTargetWhitelist) {
            return true;
        }
        return _isCallDataAllowed(sender, callData);
    }

    /**
     * @notice Checks whether `sender` is allowed to invoke `target` with `innerData`.
     * @dev Permits globally whitelisted Alize contracts (`allowedTargets[target]`) OR the sender's own
     *      `AlizeWallet` clone (`walletFactory.walletOf(sender) == target`) strictly for `send` or `approveSpender`.
     */
    function isTargetCallAllowed(
        address sender,
        address target,
        bytes calldata innerData
    ) external view returns (bool) {
        return _isTargetCallAllowed(sender, target, innerData);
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
     * @dev Checks that `callData` calls `execute` or `executeBatch` strictly against allowed targets
     *      (globally whitelisted protocol contracts OR the sender's own AlizeWallet for `send`/`approveSpender`).
     */
    function _isCallDataAllowed(address sender, bytes calldata callData) private view returns (bool) {
        if (callData.length < 4) return false;
        bytes4 selector = bytes4(callData[:4]);

        if (selector == EXECUTE_SELECTOR) {
            // Minimum ABI-encoded length for execute(address,uint256,bytes): 4 + 32*4 = 132 bytes
            if (callData.length < 132) return false;
            (address target, , bytes memory innerData) = abi.decode(callData[4:], (address, uint256, bytes));
            return _isTargetCallAllowed(sender, target, innerData);
        }

        if (selector == EXECUTE_BATCH_SELECTOR) {
            // Minimum ABI-encoded length for executeBatch(address[],uint256[],bytes[]): 4 + 32*6 = 196 bytes
            if (callData.length < 196) return false;
            (address[] memory targets, , bytes[] memory datas) = abi.decode(
                callData[4:],
                (address[], uint256[], bytes[])
            );
            if (targets.length == 0 || targets.length != datas.length) return false;
            for (uint256 i = 0; i < targets.length; ++i) {
                if (!_isTargetCallAllowed(sender, targets[i], datas[i])) {
                    return false;
                }
            }
            return true;
        }

        return false;
    }

    /**
     * @dev Evaluates per-target sponsorship eligibility for `sender`.
     */
    function _isTargetCallAllowed(
        address sender,
        address target,
        bytes memory innerData
    ) private view returns (bool) {
        if (allowedTargets[target]) {
            return true;
        }
        if (address(walletFactory) == address(0) || sender == address(0) || target == address(0)) {
            return false;
        }
        if (walletFactory.walletOf(sender) != target) {
            return false;
        }
        if (innerData.length < 4) {
            return false;
        }
        bytes4 innerSelector;
        assembly ("memory-safe") {
            innerSelector := mload(add(innerData, 32))
        }
        return innerSelector == WALLET_SEND_SELECTOR || innerSelector == WALLET_APPROVE_SPENDER_SELECTOR;
    }

    receive() external payable {
        entryPoint.depositTo{value: msg.value}(address(this));
    }
}
