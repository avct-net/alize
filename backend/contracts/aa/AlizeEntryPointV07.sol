// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ERC4337Utils} from "@openzeppelin/contracts/account/utils/draft-ERC4337Utils.sol";
import {
    IAccount,
    IEntryPoint,
    IPaymaster,
    PackedUserOperation
} from "@openzeppelin/contracts/interfaces/draft-IERC4337.sol";

/**
 * @title AlizeEntryPointV07
 * @author Alize Chain
 * @notice Minimal ERC-4337 v0.7 EntryPoint for local testing and self-hosted Avalanche L1 deployment
 *         when the canonical eth-infinitism EntryPoint v0.7 (`0x0000000071727De22E5E9d8BAf0edAc6f37da032`)
 *         is not yet pre-deployed on the L1.
 * @dev Implements the exact ERC-4337 v0.7 `PackedUserOperation` hash, nonce management, deposit/stake
 *      ledger, `initCode` account creation, account + paymaster validation, execution, `postOp`, and
 *      beneficiary gas reimbursement.
 *      For public/production bundlers (Pimlico Alto / Alchemy Rundler), deploy the canonical
 *      eth-infinitism EntryPoint v0.7 bytecode or pass this contract address via `--entrypoints`.
 */
contract AlizeEntryPointV07 is ReentrancyGuard, IEntryPoint {
    struct DepositInfo {
        uint256 deposit;
        bool staked;
        uint112 stake;
        uint32 unstakeDelaySec;
        uint48 withdrawTime;
    }

    mapping(address account => DepositInfo info) private _deposits;
    mapping(address sender => mapping(uint192 key => uint64 seq)) private _nonceSequenceNumber;

    event Deposited(address indexed account, uint256 totalDeposit);
    event Withdrawn(address indexed account, address withdrawAddress, uint256 amount);
    event StakeLocked(address indexed account, uint256 totalStaked, uint256 unstakeDelaySec);
    event StakeUnlocked(address indexed account, uint256 withdrawTime);
    event StakeWithdrawn(address indexed account, address withdrawAddress, uint256 amount);
    event AccountDeployed(bytes32 indexed userOpHash, address indexed sender, address factory, address paymaster);
    event UserOperationEvent(
        bytes32 indexed userOpHash,
        address indexed sender,
        address indexed paymaster,
        uint256 nonce,
        bool success,
        uint256 actualGasCost,
        uint256 actualGasUsed
    );
    event UserOperationRevertReason(
        bytes32 indexed userOpHash,
        address indexed sender,
        uint256 nonce,
        bytes revertReason
    );

    // --- IEntryPointNonces ---

    function getNonce(address sender, uint192 key) public view override returns (uint256) {
        return (uint256(key) << 64) | uint256(_nonceSequenceNumber[sender][key]);
    }

    // --- IEntryPointStake ---

    function balanceOf(address account) public view override returns (uint256) {
        return _deposits[account].deposit;
    }

    function getDepositInfo(address account) external view returns (DepositInfo memory) {
        return _deposits[account];
    }

    function depositTo(address account) public payable override {
        _deposits[account].deposit += msg.value;
        emit Deposited(account, _deposits[account].deposit);
    }

    function withdrawTo(address payable withdrawAddress, uint256 withdrawAmount) external override nonReentrant {
        DepositInfo storage info = _deposits[msg.sender];
        require(withdrawAmount <= info.deposit, "Withdraw amount too large");
        info.deposit -= withdrawAmount;
        emit Withdrawn(msg.sender, withdrawAddress, withdrawAmount);
        (bool ok, ) = withdrawAddress.call{value: withdrawAmount}("");
        require(ok, "Failed to withdraw");
    }

    function addStake(uint32 unstakeDelaySec) external payable override {
        require(unstakeDelaySec > 0, "must specify unstake delay");
        DepositInfo storage info = _deposits[msg.sender];
        require(unstakeDelaySec >= info.unstakeDelaySec, "cannot decrease unstake time");
        uint256 nextStake = uint256(info.stake) + msg.value;
        require(nextStake <= type(uint112).max, "stake overflow");
        info.stake = uint112(nextStake);
        info.unstakeDelaySec = unstakeDelaySec;
        info.staked = true;
        info.withdrawTime = 0;
        emit StakeLocked(msg.sender, nextStake, unstakeDelaySec);
    }

    function unlockStake() external override {
        DepositInfo storage info = _deposits[msg.sender];
        require(info.unstakeDelaySec != 0 && info.staked, "not staked");
        uint48 withdrawTime = uint48(block.timestamp) + info.unstakeDelaySec;
        info.withdrawTime = withdrawTime;
        info.staked = false;
        emit StakeUnlocked(msg.sender, withdrawTime);
    }

    function withdrawStake(address payable withdrawAddress) external override nonReentrant {
        DepositInfo storage info = _deposits[msg.sender];
        uint256 stake = info.stake;
        require(stake > 0, "No stake to withdraw");
        require(info.withdrawTime > 0 && block.timestamp >= info.withdrawTime, "Stake withdrawal is not due");
        info.stake = 0;
        info.unstakeDelaySec = 0;
        info.withdrawTime = 0;
        emit StakeWithdrawn(msg.sender, withdrawAddress, stake);
        (bool ok, ) = withdrawAddress.call{value: stake}("");
        require(ok, "Failed to withdraw stake");
    }

    // --- ERC-4337 v0.7 Canonical UserOp Hash ---

    function getUserOpHash(PackedUserOperation calldata userOp) public view returns (bytes32) {
        bytes32 packHash = keccak256(
            abi.encode(
                userOp.sender,
                userOp.nonce,
                keccak256(userOp.initCode),
                keccak256(userOp.callData),
                userOp.accountGasLimits,
                userOp.preVerificationGas,
                userOp.gasFees,
                keccak256(userOp.paymasterAndData)
            )
        );
        return keccak256(abi.encode(packHash, address(this), block.chainid));
    }

    // --- IEntryPoint Execution ---

    function handleOps(PackedUserOperation[] calldata ops, address payable beneficiary) external override nonReentrant {
        require(beneficiary != address(0), "AA90 invalid beneficiary");
        uint256 totalCollected = 0;

        for (uint256 i = 0; i < ops.length; ++i) {
            totalCollected += _executeSingleOp(i, ops[i]);
        }

        if (totalCollected > 0) {
            (bool ok, ) = beneficiary.call{value: totalCollected}("");
            require(ok, "AA91 failed send to beneficiary");
        }
    }

    function handleAggregatedOps(UserOpsPerAggregator[] calldata, address payable) external pure override {
        revert("Aggregators not enabled");
    }

    struct OpRuntime {
        bytes32 userOpHash;
        address paymaster;
        uint256 effectiveGasPrice;
        uint256 callGasLimit;
        uint256 maxCost;
        uint256 preGas;
    }

    function _executeSingleOp(uint256 opIndex, PackedUserOperation calldata op) private returns (uint256 actualGasCost) {
        OpRuntime memory rt;
        rt.preGas = gasleft();
        rt.userOpHash = getUserOpHash(op);
        rt.paymaster = op.paymasterAndData.length >= 20 ? address(bytes20(op.paymasterAndData[:20])) : address(0);

        // 1. Validate & increment nonce
        uint192 key = uint192(op.nonce >> 64);
        uint64 seq = uint64(op.nonce);
        if (_nonceSequenceNumber[op.sender][key] != seq) {
            revert FailedOp(opIndex, "AA25 invalid account nonce");
        }
        _nonceSequenceNumber[op.sender][key] = seq + 1;

        // 2. Deploy sender if initCode provided
        if (op.initCode.length > 0) {
            _deploySender(opIndex, op, rt.userOpHash, rt.paymaster);
        }
        if (op.sender.code.length == 0) {
            revert FailedOp(opIndex, "AA20 account not deployed");
        }

        // 3. Calculate gas parameters & max prefund
        uint256 verificationGasLimit;
        {
            uint256 maxFeePerGas = uint128(uint256(op.gasFees));
            uint256 maxPriorityFeePerGas = uint128(uint256(op.gasFees) >> 128);
            rt.effectiveGasPrice = _min(maxFeePerGas, block.basefee + maxPriorityFeePerGas);
            verificationGasLimit = uint128(uint256(op.accountGasLimits) >> 128);
            rt.callGasLimit = uint128(uint256(op.accountGasLimits));
            rt.maxCost = (op.preVerificationGas + verificationGasLimit + rt.callGasLimit) * maxFeePerGas;
        }

        // 4 & 5. Validate account and optional paymaster
        bytes memory pmContext = _validateOp(opIndex, op, rt.userOpHash, rt.paymaster, verificationGasLimit, rt.maxCost);

        // 6. Execute user callData
        bool execSuccess = true;
        if (op.callData.length > 0) {
            (bool ok, bytes memory ret) = op.sender.call{gas: rt.callGasLimit}(op.callData);
            execSuccess = ok;
            if (!ok) {
                emit UserOperationRevertReason(rt.userOpHash, op.sender, op.nonce, ret);
            }
        }

        // 7. Compute actual gas cost, run postOp, and refund unused prefund
        uint256 actualGasUsed = (rt.preGas - gasleft()) + op.preVerificationGas;
        actualGasCost = _min(actualGasUsed * rt.effectiveGasPrice, rt.maxCost);

        if (rt.paymaster != address(0) && pmContext.length > 0) {
            uint256 pmPostOpGas = uint128(bytes16(op.paymasterAndData[36:52]));
            IPaymaster.PostOpMode mode = execSuccess
                ? IPaymaster.PostOpMode.opSucceeded
                : IPaymaster.PostOpMode.opReverted;
            try IPaymaster(rt.paymaster).postOp{gas: pmPostOpGas}(mode, pmContext, actualGasCost, rt.effectiveGasPrice) {} catch {}
        }

        address payer = rt.paymaster != address(0) ? rt.paymaster : op.sender;
        _deposits[payer].deposit += (rt.maxCost - actualGasCost);

        emit UserOperationEvent(
            rt.userOpHash,
            op.sender,
            rt.paymaster,
            op.nonce,
            execSuccess,
            actualGasCost,
            actualGasUsed
        );
    }

    function _validateOp(
        uint256 opIndex,
        PackedUserOperation calldata op,
        bytes32 userOpHash,
        address paymaster,
        uint256 verificationGasLimit,
        uint256 maxCost
    ) private returns (bytes memory pmContext) {
        uint256 missingFunds = 0;
        if (paymaster == address(0)) {
            uint256 curDep = _deposits[op.sender].deposit;
            if (curDep < maxCost) {
                missingFunds = maxCost - curDep;
            }
        }

        uint256 accountValidationData;
        try IAccount(op.sender).validateUserOp{gas: verificationGasLimit}(op, userOpHash, missingFunds) returns (
            uint256 vd
        ) {
            accountValidationData = vd;
        } catch (bytes memory err) {
            revert FailedOpWithRevert(opIndex, "AA23 reverted", err);
        }
        _checkValidationData(opIndex, accountValidationData, false);

        if (paymaster == address(0)) {
            if (_deposits[op.sender].deposit < maxCost) {
                revert FailedOp(opIndex, "AA21 didn't pay prefund");
            }
            _deposits[op.sender].deposit -= maxCost;
            return "";
        }

        if (op.paymasterAndData.length < 52) {
            revert FailedOp(opIndex, "AA93 invalid paymasterAndData");
        }
        uint256 pmVerifGas = uint128(bytes16(op.paymasterAndData[20:36]));
        if (_deposits[paymaster].deposit < maxCost) {
            revert FailedOp(opIndex, "AA31 paymaster deposit too low");
        }
        _deposits[paymaster].deposit -= maxCost;

        uint256 pmValidationData;
        try IPaymaster(paymaster).validatePaymasterUserOp{gas: pmVerifGas}(op, userOpHash, maxCost) returns (
            bytes memory ctx,
            uint256 vd
        ) {
            pmContext = ctx;
            pmValidationData = vd;
        } catch (bytes memory err) {
            revert FailedOpWithRevert(opIndex, "AA33 reverted", err);
        }
        _checkValidationData(opIndex, pmValidationData, true);
    }

    function _deploySender(
        uint256 opIndex,
        PackedUserOperation calldata op,
        bytes32 userOpHash,
        address paymaster
    ) private {
        if (op.sender.code.length > 0) {
            revert FailedOp(opIndex, "AA10 sender already constructed");
        }
        if (op.initCode.length < 20) {
            revert FailedOp(opIndex, "AA13 initCode too short");
        }
        address factory = address(bytes20(op.initCode[:20]));
        bytes calldata initCallData = op.initCode[20:];
        (bool ok, bytes memory ret) = factory.call(initCallData);
        if (!ok || ret.length < 32) {
            revert FailedOpWithRevert(opIndex, "AA13 initCode failed", ret);
        }
        address created = abi.decode(ret, (address));
        if (created != op.sender || op.sender.code.length == 0) {
            revert FailedOp(opIndex, "AA14 initCode must return sender");
        }
        emit AccountDeployed(userOpHash, op.sender, factory, paymaster);
    }

    function _checkValidationData(uint256 opIndex, uint256 validationData, bool isPaymaster) private view {
        (address aggregator, uint48 validAfter, uint48 validUntil, ) = ERC4337Utils.parseValidationData(validationData);
        if (aggregator != address(0)) {
            revert FailedOp(opIndex, isPaymaster ? "AA34 signature error" : "AA24 signature error");
        }
        if (block.timestamp > validUntil || block.timestamp < validAfter) {
            revert FailedOp(opIndex, isPaymaster ? "AA32 paymaster expired or not due" : "AA22 expired or not due");
        }
    }

    function _min(uint256 a, uint256 b) private pure returns (uint256) {
        return a < b ? a : b;
    }

    receive() external payable {
        depositTo(msg.sender);
    }
}
