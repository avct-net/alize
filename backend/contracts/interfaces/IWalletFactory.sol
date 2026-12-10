// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/**
 * @title IWalletFactory
 * @author Alize Chain
 * @notice Interface for deterministic EIP-1167 wallet cloning and central spender whitelisting.
 */
interface IWalletFactory {
    /**
     * @notice Emitted when a new AlizeWallet clone is deployed and initialized for an owner.
     * @param owner Member EOA owning the wallet.
     * @param wallet Deployed wallet clone address.
     */
    event WalletCreated(address indexed owner, address indexed wallet);

    /**
     * @notice Emitted when a spender whitelist authorization changes.
     * @param spender Spender contract address.
     * @param allowed Whether the spender is whitelisted.
     */
    event SpenderWhitelistUpdated(address indexed spender, bool allowed);

    /**
     * @notice Atomically clones and initializes an AlizeWallet for `owner`.
     * @param owner Member EOA that will own the newly created wallet.
     * @return wallet Address of the deployed and initialized AlizeWallet clone.
     */
    function createWallet(address owner) external returns (address wallet);

    /**
     * @notice Updates whether `spender` is whitelisted for `approveSpender` calls from all wallets.
     * @param spender Target spender contract address.
     * @param allowed True to allow, false to disallow.
     */
    function setSpenderWhitelisted(address spender, bool allowed) external;

    /**
     * @notice Checks whether a spender is currently whitelisted.
     * @param spender Target spender address.
     * @return True if whitelisted.
     */
    function isSpenderWhitelisted(address spender) external view returns (bool);

    /**
     * @notice Returns the wallet address deployed for a given owner.
     * @param owner Member EOA address.
     * @return Wallet address (address(0) if none).
     */
    function walletOf(address owner) external view returns (address);

    /**
     * @notice Returns the master AlizeWallet implementation address used for cloning.
     * @return Master implementation address.
     */
    function implementation() external view returns (address);
}
