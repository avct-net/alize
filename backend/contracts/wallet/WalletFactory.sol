// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {IWalletFactory} from "../interfaces/IWalletFactory.sol";
import {IAlizeWallet} from "../interfaces/IAlizeWallet.sol";
import {
    REGISTRY_ROLE,
    ZeroAddressNotAllowed,
    UnauthorizedCaller,
    WalletCreationFailed
} from "../types/AlizeTypes.sol";

/**
 * @title WalletFactory
 * @author Alize Chain
 * @notice Deterministic EIP-1167 minimal proxy factory for AlizeWallet clones and central spender whitelist.
 * @dev Ensures clone deployment and initialization occur atomically in a single transaction to prevent front-running.
 */
contract WalletFactory is AccessControl, IWalletFactory {
    /// @notice Master AlizeWallet implementation address used for EIP-1167 cloning.
    address public immutable implementation;

    /// @notice Immutable ALZE token contract address passed to each new wallet clone.
    address public immutable alzeToken;

    /// @dev Mapping from member owner EOA to their deployed AlizeWallet clone.
    mapping(address owner => address wallet) private _wallets;

    /// @dev Central whitelist of spenders that AlizeWallet clones are permitted to approve.
    mapping(address spender => bool allowed) private _whitelistedSpenders;

    /**
     * @notice Initializes the factory with master implementation, ALZE token, and admin multisig.
     * @param implementation_ Address of the deployed AlizeWallet master implementation.
     * @param alzeToken_ Address of the ALZE token contract.
     * @param admin Address receiving `DEFAULT_ADMIN_ROLE`.
     */
    constructor(address implementation_, address alzeToken_, address admin) {
        if (implementation_ == address(0) || alzeToken_ == address(0) || admin == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        implementation = implementation_;
        alzeToken = alzeToken_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    /**
     * @inheritdoc IWalletFactory
     */
    function createWallet(address owner) external returns (address wallet) {
        if (!hasRole(REGISTRY_ROLE, msg.sender) && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (owner == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (_wallets[owner] != address(0)) {
            revert WalletCreationFailed();
        }

        bytes32 salt = bytes32(uint256(uint160(owner)));
        wallet = Clones.cloneDeterministic(implementation, salt);

        _wallets[owner] = wallet;
        IAlizeWallet(wallet).initialize(owner, address(this), alzeToken);

        emit WalletCreated(owner, wallet);
    }

    /**
     * @inheritdoc IWalletFactory
     */
    function setSpenderWhitelisted(address spender, bool allowed) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (spender == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        _whitelistedSpenders[spender] = allowed;
        emit SpenderWhitelistUpdated(spender, allowed);
    }

    /**
     * @inheritdoc IWalletFactory
     */
    function isSpenderWhitelisted(address spender) external view returns (bool) {
        return _whitelistedSpenders[spender];
    }

    /**
     * @inheritdoc IWalletFactory
     */
    function walletOf(address owner) external view returns (address) {
        return _wallets[owner];
    }

    /**
     * @notice Predicts the deterministic EIP-1167 wallet address for `owner`.
     * @param owner Target member EOA address.
     * @return Predicted clone address.
     */
    function predictWalletAddress(address owner) external view returns (address) {
        return Clones.predictDeterministicAddress(implementation, bytes32(uint256(uint160(owner))), address(this));
    }
}
