// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IAlizeWallet} from "../interfaces/IAlizeWallet.sol";
import {IWalletFactory} from "../interfaces/IWalletFactory.sol";
import {
    REGISTRY_ROLE,
    ZeroAddressNotAllowed,
    ZeroAmountNotAllowed,
    NotWalletOwner,
    WalletAlreadyInitialized,
    InsufficientUnlockedBalance,
    FundsLocked,
    SpenderNotWhitelisted,
    UnauthorizedCaller
} from "../types/AlizeTypes.sol";

/**
 * @title AlizeWallet
 * @author Alize Chain
 * @notice Minimal sovereign vault cloned via EIP-1167 for each registered Alize member.
 * @dev Enforces probation fund locks while guaranteeing unconditional withdrawal of unlocked personal
 *      funds regardless of member suspension status (P0 invariant). Master implementation locks
 *      initializers in its constructor via `_disableInitializers()`.
 */
contract AlizeWallet is Initializable, ReentrancyGuard, IAlizeWallet {
    using SafeERC20 for IERC20;

    /// @dev Sovereign EOA owner of this wallet clone.
    address private _owner;

    /// @dev WalletFactory maintaining the central spender whitelist and REGISTRY_ROLE.
    address private _factory;

    /// @dev ALZE token contract address.
    IERC20 private _alzeToken;

    /// @dev ALZE amount locked during probation.
    uint256 private _lockedAmount;

    /// @dev Timestamp when the probation lock expires.
    uint64 private _unlockTimestamp;

    /**
     * @notice Restricts function execution to the sovereign wallet owner.
     */
    modifier onlyOwner() {
        if (msg.sender != _owner) {
            revert NotWalletOwner(msg.sender, _owner);
        }
        _;
    }

    /**
     * @notice Disables initializers on the master implementation contract to prevent takeover.
     */
    constructor() {
        _disableInitializers();
    }

    /**
     * @inheritdoc IAlizeWallet
     */
    function initialize(address owner_, address factory_, address alzeToken_) external {
        if (_owner != address(0)) {
            revert WalletAlreadyInitialized();
        }
        _initializeInternal(owner_, factory_, alzeToken_);
    }

    /**
     * @inheritdoc IAlizeWallet
     */
    function send(address to, uint256 amount) external onlyOwner nonReentrant {
        _transferUnlocked(to, amount);
        emit FundsSent(to, amount);
    }

    /**
     * @inheritdoc IAlizeWallet
     */
    function deposit(uint256 amount) external nonReentrant {
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }
        _alzeToken.safeTransferFrom(msg.sender, address(this), amount);
        emit FundsDeposited(msg.sender, amount);
    }

    /**
     * @inheritdoc IAlizeWallet
     */
    function payService(address recipient, uint256 amount) external onlyOwner nonReentrant {
        _transferUnlocked(recipient, amount);
        emit ServicePaid(recipient, amount);
    }

    /**
     * @inheritdoc IAlizeWallet
     */
    function approveSpender(address token, address spender, uint256 amount) external onlyOwner nonReentrant {
        if (token == address(0) || spender == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (!IWalletFactory(_factory).isSpenderWhitelisted(spender)) {
            revert SpenderNotWhitelisted(spender);
        }
        IERC20(token).forceApprove(spender, amount);
        emit SpenderApproved(token, spender, amount);
    }

    /**
     * @inheritdoc IAlizeWallet
     */
    function lockFunds(uint256 amount, uint64 unlockTimestamp_) external nonReentrant {
        if (!IAccessControl(_factory).hasRole(REGISTRY_ROLE, msg.sender) && msg.sender != _factory) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (amount == 0) {
            return;
        }

        if (block.timestamp >= _unlockTimestamp) {
            _lockedAmount = amount;
            _unlockTimestamp = unlockTimestamp_;
        } else {
            _lockedAmount += amount;
            if (unlockTimestamp_ > _unlockTimestamp) {
                _unlockTimestamp = unlockTimestamp_;
            }
        }

        emit ProbationFundsLocked(amount, _unlockTimestamp);
    }

    /**
     * @inheritdoc IAlizeWallet
     */
    function owner() external view returns (address) {
        return _owner;
    }

    /**
     * @inheritdoc IAlizeWallet
     */
    function factory() external view returns (address) {
        return _factory;
    }

    /**
     * @inheritdoc IAlizeWallet
     */
    function alzeToken() external view returns (address) {
        return address(_alzeToken);
    }

    /**
     * @inheritdoc IAlizeWallet
     */
    function lockedBalance() public view returns (uint256) {
        if (block.timestamp >= _unlockTimestamp) {
            return 0;
        }
        return _lockedAmount;
    }

    /**
     * @inheritdoc IAlizeWallet
     */
    function unlockedBalance() public view returns (uint256) {
        uint256 balance = _alzeToken.balanceOf(address(this));
        uint256 locked = lockedBalance();
        if (balance <= locked) {
            return 0;
        }
        return balance - locked;
    }

    /**
     * @inheritdoc IAlizeWallet
     */
    function unlockTimestamp() external view returns (uint64) {
        return _unlockTimestamp;
    }

    /**
     * @notice Internal initializer protected by OpenZeppelin `initializer` modifier.
     * @dev Rejects calls on the master implementation (`_disableInitializers`) with `InvalidInitialization`.
     * @param owner_ Sovereign member address owning the clone.
     * @param factory_ WalletFactory address.
     * @param alzeToken_ ALZE token address.
     */
    function _initializeInternal(address owner_, address factory_, address alzeToken_) private initializer {
        if (owner_ == address(0) || factory_ == address(0) || alzeToken_ == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        _owner = owner_;
        _factory = factory_;
        _alzeToken = IERC20(alzeToken_);
        emit WalletInitialized(owner_, factory_, alzeToken_);
    }

    /**
     * @notice Validates unlocked balance and probation status before transferring ALZE.
     * @param to Destination address.
     * @param amount Amount of ALZE to transfer.
     */
    function _transferUnlocked(address to, uint256 amount) private {
        if (to == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }

        uint256 totalBal = _alzeToken.balanceOf(address(this));
        uint256 unlocked = unlockedBalance();
        if (amount > totalBal) {
            revert InsufficientUnlockedBalance(unlocked, amount);
        }
        if (amount > unlocked) {
            revert FundsLocked(lockedBalance(), _unlockTimestamp);
        }

        _alzeToken.safeTransfer(to, amount);
    }
}
