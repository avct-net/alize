// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {Budget} from "../types/AlizeTypes.sol";

/**
 * @title IAlizeTreasury
 * @author Alize Chain
 * @notice Interface for AlizeTreasury managing bounded ALZE supply, periodic budgets, reserves, and funder contributions.
 */
interface IAlizeTreasury {
    /**
     * @notice Emitted when a periodic budget envelope is configured or updated.
     * @param budgetKey Budget identifier hash.
     * @param amount Total ALZE allocated to the budget.
     * @param periodStart Start timestamp of the budget period.
     * @param periodEnd End timestamp of the budget period.
     */
    event BudgetUpdated(bytes32 indexed budgetKey, uint256 amount, uint64 periodStart, uint64 periodEnd);

    /**
     * @notice Emitted when ALZE is disbursed from a budget envelope.
     * @param budgetKey Budget identifier hash.
     * @param to Recipient address.
     * @param amount Amount disbursed.
     */
    event BudgetDisbursed(bytes32 indexed budgetKey, address indexed to, uint256 amount);

    /**
     * @notice Emitted when an incentive reserve contract (Staking or ActionValidator) is funded.
     * @param reserveContract Target reserve contract address.
     * @param amount Amount of ALZE transferred.
     */
    event RewardReserveFunded(address indexed reserveContract, uint256 amount);

    /**
     * @notice Emitted when a funder contributes ALZE directly or via Foundation fiat conversion.
     * @param funder Funder address credited on-chain.
     * @param amount Amount contributed in this operation.
     * @param cumulativeTotal Cumulative ALZE contributed by this funder.
     * @param timestamp Block timestamp of the contribution.
     */
    event ContributionReceived(
        address indexed funder,
        uint256 amount,
        uint256 cumulativeTotal,
        uint256 timestamp
    );

    /**
     * @notice Configures a periodic budget envelope. Restricted to DEFAULT_ADMIN_ROLE.
     * @param budgetKey Budget identifier key.
     * @param amount ALZE amount allocated for the period.
     * @param periodStart Period start timestamp.
     * @param periodEnd Period end timestamp.
     */
    function setBudget(bytes32 budgetKey, uint256 amount, uint64 periodStart, uint64 periodEnd) external;

    /**
     * @notice Disburses ALZE from REGISTRATION_BUDGET for a fiat-backed registration. Restricted to REGISTRY_ROLE.
     * @param to Recipient address (MembershipRegistry).
     * @param amount ALZE amount to transfer.
     */
    function fundRegistration(address to, uint256 amount) external;

    /**
     * @notice Disburses fixed parrainage bonuses from PARRAINAGE_BUDGET to both sponsor and new member. Restricted to REGISTRY_ROLE.
     * @param sponsor Sponsor receiving address (wallet or EOA).
     * @param member New member receiving address (AlizeWallet).
     * @param amountEach Fixed bonus amount transferred to each party.
     */
    function payParrainagePrime(address sponsor, address member, uint256 amountEach) external;

    /**
     * @notice Disburses ALZE from COUPON_BUDGET for a fiat-backed support coupon. Restricted to COUPON_ROLE.
     * @param to Recipient address (SupportCoupon).
     * @param amount ALZE amount to transfer.
     */
    function fundCoupon(address to, uint256 amount) external;

    /**
     * @notice Disburses ALZE from CAMPAIGN_BUDGET into a campaign's isolated usage envelope. Restricted to CAMPAIGN_ROLE.
     * @param to Recipient address (CampaignManager).
     * @param amount ALZE amount to transfer.
     */
    function fundCampaign(address to, uint256 amount) external;

    /**
     * @notice Funds a reward reserve contract (AlizeStaking or ActionValidator). Restricted to DEFAULT_ADMIN_ROLE.
     * @param reserveContract Target reserve contract.
     * @param amount ALZE amount to transfer.
     */
    function fundRewardReserve(address reserveContract, uint256 amount) external;

    /**
     * @notice Allows a funder to inject ALZE directly into the treasury and record its contribution on-chain.
     * @param amount ALZE amount to contribute.
     */
    function contribute(uint256 amount) external;

    /**
     * @notice Records a treasury contribution on behalf of a funder after off-chain fiat conversion. Restricted to MODERATOR_ROLE.
     * @param funder Funder address credited on-chain.
     * @param amount ALZE amount transferred and credited.
     */
    function contributeFor(address funder, uint256 amount) external;

    /**
     * @notice Returns cumulative contribution total and last contribution timestamp for `funder`.
     * @param funder Funder address.
     * @return cumulativeTotal Total ALZE contributed by `funder`.
     * @return lastContributionAt Timestamp of the latest contribution.
     */
    function getContribution(address funder) external view returns (uint256 cumulativeTotal, uint256 lastContributionAt);

    /**
     * @notice Returns the full Budget configuration and spent state for `budgetKey`.
     * @param budgetKey Budget identifier key.
     * @return Budget struct.
     */
    function getBudget(bytes32 budgetKey) external view returns (Budget memory);

    /**
     * @notice Returns remaining available ALZE in `budgetKey`.
     * @param budgetKey Budget identifier key.
     * @return Remaining ALZE amount.
     */
    function remainingBudget(bytes32 budgetKey) external view returns (uint256);
}
