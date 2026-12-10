// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {IEntryPoint} from "@openzeppelin/contracts/interfaces/draft-IERC4337.sol";
import {AlizeSmartAccount} from "./AlizeSmartAccount.sol";
import {ZeroAddressNotAllowed} from "../types/AlizeTypes.sol";

/**
 * @title AlizeSmartAccountFactory
 * @author Alize Chain
 * @notice Deterministic CREATE2 factory deploying EIP-1167 clones of `AlizeSmartAccount`.
 * @dev Compliant with ERC-4337 v0.7 `initCode` rules: `createAccount` is idempotent and returns
 *      the existing address without reverting if the account is already deployed.
 */
contract AlizeSmartAccountFactory {
    /// @notice Master `AlizeSmartAccount` implementation cloned for every user.
    AlizeSmartAccount public immutable accountImplementation;

    /// @notice Configured EntryPoint v0.7 address.
    IEntryPoint public immutable entryPoint;

    /// @notice Emitted when a new smart account clone is deployed.
    event SmartAccountCreated(address indexed account, address indexed owner, uint256 salt);

    /**
     * @notice Deploys the master `AlizeSmartAccount` implementation bound to `entryPoint_`.
     * @param entryPoint_ EntryPoint v0.7 contract address.
     */
    constructor(IEntryPoint entryPoint_) {
        if (address(entryPoint_) == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        entryPoint = entryPoint_;
        accountImplementation = new AlizeSmartAccount(entryPoint_);
    }

    /**
     * @notice Deploys (or returns if already deployed) the deterministic `AlizeSmartAccount` for `(owner, salt)`.
     * @param owner Controlling ECDSA signer address.
     * @param salt Deterministic salt (typically 0 for primary account).
     * @return account Deployed `AlizeSmartAccount` instance.
     */
    function createAccount(address owner, uint256 salt) external returns (AlizeSmartAccount account) {
        if (owner == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        bytes32 create2Salt = _computeSalt(owner, salt);
        address predicted = Clones.predictDeterministicAddress(address(accountImplementation), create2Salt, address(this));
        if (predicted.code.length > 0) {
            return AlizeSmartAccount(payable(predicted));
        }

        address clone = Clones.cloneDeterministic(address(accountImplementation), create2Salt);
        account = AlizeSmartAccount(payable(clone));
        account.initialize(owner);

        emit SmartAccountCreated(clone, owner, salt);
    }

    /**
     * @notice Computes the counterfactual smart account address prior to on-chain deployment.
     * @param owner Controlling ECDSA signer address.
     * @param salt Deterministic salt.
     * @return Predicted CREATE2 address.
     */
    function getAddress(address owner, uint256 salt) public view returns (address) {
        return Clones.predictDeterministicAddress(
            address(accountImplementation),
            _computeSalt(owner, salt),
            address(this)
        );
    }

    /**
     * @notice Explicit alias for `getAddress(owner, salt)` avoiding ethers v6 `Contract.getAddress()` shadowing.
     */
    function getAccountAddress(address owner, uint256 salt) external view returns (address) {
        return getAddress(owner, salt);
    }

    /**
     * @dev Computes the canonical CREATE2 salt binding owner and salt.
     */
    function _computeSalt(address owner, uint256 salt) private pure returns (bytes32) {
        return keccak256(abi.encode(owner, salt));
    }
}
