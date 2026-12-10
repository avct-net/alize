// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/**
 * @title IAlizeWallet
 * @author Alize Chain
 * @notice Interface for minimal EIP-1167 sovereign member vaults holding personal ALZE funds.
 * @dev Funds held outside active probation remain unconditionally withdrawable regardless of member suspension.
 */
interface IAlizeWallet {
    /**
     * @notice Emitted when a cloned wallet is initialized.
     * @param owner Sovereign owner EOA of the wallet.
     * @param factory Address of the deploying WalletFactory.
     * @param alzeToken Address of the ALZE token contract.
     */
    event WalletInitialized(address indexed owner, address indexed factory, address indexed alzeToken);

    /**
     * @notice Emitted when the owner transfers unlocked ALZE directly out of the wallet.
     * @param to Recipient address.
     * @param amount Amount of ALZE transferred.
     */
    event FundsSent(address indexed to, uint256 amount);

    /**
     * @notice Emitted when ALZE tokens are deposited into the wallet.
     * @param from Depositor address.
     * @param amount Amount of ALZE deposited.
     */
    event FundsDeposited(address indexed from, uint256 amount);

    /**
     * @notice Emitted when the owner pays a service provider using unlocked ALZE.
     * @param recipient Service recipient address.
     * @param amount Amount of ALZE paid.
     */
    event ServicePaid(address indexed recipient, uint256 amount);

    /**
     * @notice Emitted when the owner approves a whitelisted spender on an ERC-20 token.
     * @param token Token address approved.
     * @param spender Whitelisted spender address.
     * @param amount Allowance amount granted.
     */
    event SpenderApproved(address indexed token, address indexed spender, uint256 amount);

    /**
     * @notice Emitted when registration share funds are locked for the probation period.
     * @param amount Amount locked in probation.
     * @param unlockTimestamp Timestamp after which locked funds become withdrawable.
     */
    event ProbationFundsLocked(uint256 amount, uint64 unlockTimestamp);

    /**
     * @notice Initializes the EIP-1167 clone atomically upon deployment.
     * @param owner_ Sovereign member address owning the wallet.
     * @param factory_ Address of the WalletFactory maintaining the spender whitelist.
     * @param alzeToken_ Address of the ALZE token contract.
     */
    function initialize(address owner_, address factory_, address alzeToken_) external;

    /**
     * @notice Sends unlocked ALZE to a recipient. Unconditionally callable by owner even if suspended.
     * @param to Recipient address.
     * @param amount Amount of ALZE to send.
     */
    function send(address to, uint256 amount) external;

    /**
     * @notice Deposits ALZE into the wallet from `msg.sender`.
     * @param amount Amount of ALZE to transfer into the wallet.
     */
    function deposit(uint256 amount) external;

    /**
     * @notice Pays a service recipient from unlocked ALZE balance.
     * @param recipient Service provider or venue address.
     * @param amount Amount of ALZE to pay.
     */
    function payService(address recipient, uint256 amount) external;

    /**
     * @notice Approves a whitelisted spender (e.g. AlizeStaking) to pull tokens from the wallet.
     * @param token ERC-20 token address.
     * @param spender Target spender address (must be whitelisted in WalletFactory).
     * @param amount Allowance amount.
     */
    function approveSpender(address token, address spender, uint256 amount) external;

    /**
     * @notice Locks probation funds until `unlockTimestamp_`. Restricted to REGISTRY_ROLE via factory/registry.
     * @param amount Amount of ALZE to lock in probation.
     * @param unlockTimestamp_ Unix timestamp when probation ends.
     */
    function lockFunds(uint256 amount, uint64 unlockTimestamp_) external;

    /**
     * @notice Returns the sovereign owner address of the wallet.
     * @return Wallet owner EOA.
     */
    function owner() external view returns (address);

    /**
     * @notice Returns the WalletFactory address associated with this wallet.
     * @return Factory contract address.
     */
    function factory() external view returns (address);

    /**
     * @notice Returns the ALZE token address associated with this wallet.
     * @return ALZE token contract address.
     */
    function alzeToken() external view returns (address);

    /**
     * @notice Returns the amount of ALZE currently locked in probation (0 once expired).
     * @return Locked ALZE amount.
     */
    function lockedBalance() external view returns (uint256);

    /**
     * @notice Returns the amount of ALZE currently unlocked and freely withdrawable.
     * @return Unlocked ALZE amount.
     */
    function unlockedBalance() external view returns (uint256);

    /**
     * @notice Returns the probation unlock timestamp.
     * @return Unix timestamp when probation expires.
     */
    function unlockTimestamp() external view returns (uint64);
}
