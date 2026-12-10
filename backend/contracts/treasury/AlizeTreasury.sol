// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IAlizeTreasury} from "../interfaces/IAlizeTreasury.sol";
import {
    Budget,
    REGISTRATION_BUDGET_KEY,
    PARRAINAGE_BUDGET_KEY,
    COUPON_BUDGET_KEY,
    CAMPAIGN_BUDGET_KEY,
    MODERATOR_ROLE,
    REGISTRY_ROLE,
    COUPON_ROLE,
    CAMPAIGN_ROLE,
    ZeroAddressNotAllowed,
    ZeroAmountNotAllowed,
    InvalidBudgetPeriod,
    BudgetPeriodExpired,
    BudgetExceeded,
    InsufficientRewardReserve
} from "../types/AlizeTypes.sol";

/**
 * @title AlizeTreasury
 * @author Alize Chain
 * @notice Manages the bounded ALZE treasury, periodic budgets, reserve funding, and verifiable funder contributions.
 * @dev Never mints tokens; all disbursements strictly draw from existing ALZE balances and configured periodic budgets.
 */
contract AlizeTreasury is AccessControl, ReentrancyGuard, IAlizeTreasury {
    using SafeERC20 for IERC20;

    /// @notice Reference to the immutable ALZE token contract.
    IERC20 public immutable alzeToken;

    /// @dev Periodic budget envelopes indexed by budget key.
    mapping(bytes32 => Budget) private _budgets;

    /// @dev Cumulative ALZE contributed per funder address.
    mapping(address => uint256) private _cumulativeContributions;

    /// @dev Timestamp of the latest recorded contribution per funder address.
    mapping(address => uint256) private _lastContributionAt;

    /**
     * @notice Initializes the treasury contract with the interim multisig admin and ALZE token address.
     * @param admin Address granted `DEFAULT_ADMIN_ROLE` (Phase 1 multisig).
     * @param alzeToken_ Address of the deployed Alize (ALZE) token contract.
     */
    constructor(address admin, address alzeToken_) {
        if (admin == address(0) || alzeToken_ == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MODERATOR_ROLE, admin);
        alzeToken = IERC20(alzeToken_);
    }

    /**
     * @inheritdoc IAlizeTreasury
     */
    function setBudget(
        bytes32 budgetKey,
        uint256 amount,
        uint64 periodStart,
        uint64 periodEnd
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (periodStart >= periodEnd) {
            revert InvalidBudgetPeriod(periodStart, periodEnd);
        }
        _budgets[budgetKey] = Budget({
            allocated: amount,
            spent: 0,
            periodStart: periodStart,
            periodEnd: periodEnd
        });
        emit BudgetUpdated(budgetKey, amount, periodStart, periodEnd);
    }

    /**
     * @inheritdoc IAlizeTreasury
     */
    function fundRegistration(address to, uint256 amount) external onlyRole(REGISTRY_ROLE) nonReentrant {
        _disburseFromBudget(REGISTRATION_BUDGET_KEY, to, amount);
    }

    /**
     * @inheritdoc IAlizeTreasury
     */
    function payParrainagePrime(
        address sponsor,
        address member,
        uint256 amountEach
    ) external onlyRole(REGISTRY_ROLE) nonReentrant {
        if (sponsor == address(0) || member == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (amountEach == 0) {
            return;
        }

        uint256 totalAmount = amountEach * 2;
        Budget storage budget = _budgets[PARRAINAGE_BUDGET_KEY];
        if (block.timestamp < budget.periodStart || block.timestamp > budget.periodEnd) {
            revert BudgetPeriodExpired(PARRAINAGE_BUDGET_KEY, budget.periodEnd);
        }

        uint256 remaining = budget.allocated - budget.spent;
        if (totalAmount > remaining) {
            revert BudgetExceeded(PARRAINAGE_BUDGET_KEY, totalAmount, remaining);
        }

        uint256 balance = alzeToken.balanceOf(address(this));
        if (balance < totalAmount) {
            revert InsufficientRewardReserve(balance, totalAmount);
        }

        budget.spent += totalAmount;

        alzeToken.safeTransfer(sponsor, amountEach);
        alzeToken.safeTransfer(member, amountEach);

        emit BudgetDisbursed(PARRAINAGE_BUDGET_KEY, sponsor, amountEach);
        emit BudgetDisbursed(PARRAINAGE_BUDGET_KEY, member, amountEach);
    }

    /**
     * @inheritdoc IAlizeTreasury
     */
    function fundCoupon(address to, uint256 amount) external onlyRole(COUPON_ROLE) nonReentrant {
        _disburseFromBudget(COUPON_BUDGET_KEY, to, amount);
    }

    /**
     * @inheritdoc IAlizeTreasury
     */
    function fundCampaign(address to, uint256 amount) external onlyRole(CAMPAIGN_ROLE) nonReentrant {
        _disburseFromBudget(CAMPAIGN_BUDGET_KEY, to, amount);
    }

    /**
     * @inheritdoc IAlizeTreasury
     */
    function fundRewardReserve(
        address reserveContract,
        uint256 amount
    ) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {
        if (reserveContract == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }

        uint256 balance = alzeToken.balanceOf(address(this));
        if (balance < amount) {
            revert InsufficientRewardReserve(balance, amount);
        }

        alzeToken.safeTransfer(reserveContract, amount);
        emit RewardReserveFunded(reserveContract, amount);
    }

    /**
     * @inheritdoc IAlizeTreasury
     */
    function contribute(uint256 amount) external nonReentrant {
        _recordContribution(msg.sender, msg.sender, amount);
    }

    /**
     * @inheritdoc IAlizeTreasury
     */
    function contributeFor(address funder, uint256 amount) external onlyRole(MODERATOR_ROLE) nonReentrant {
        if (funder == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        _recordContribution(msg.sender, funder, amount);
    }

    /**
     * @inheritdoc IAlizeTreasury
     */
    function getContribution(
        address funder
    ) external view returns (uint256 cumulativeTotal, uint256 lastContributionAt) {
        return (_cumulativeContributions[funder], _lastContributionAt[funder]);
    }

    /**
     * @inheritdoc IAlizeTreasury
     */
    function getBudget(bytes32 budgetKey) external view returns (Budget memory) {
        return _budgets[budgetKey];
    }

    /**
     * @inheritdoc IAlizeTreasury
     */
    function remainingBudget(bytes32 budgetKey) external view returns (uint256) {
        Budget storage budget = _budgets[budgetKey];
        if (block.timestamp < budget.periodStart || block.timestamp > budget.periodEnd) {
            return 0;
        }
        return budget.allocated - budget.spent;
    }

    /**
     * @notice Internal helper validating budget window, remaining capacity, and treasury balance before transfer.
     * @param budgetKey Budget identifier key.
     * @param to Recipient address.
     * @param amount ALZE amount to transfer.
     */
    function _disburseFromBudget(bytes32 budgetKey, address to, uint256 amount) internal {
        if (to == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }

        Budget storage budget = _budgets[budgetKey];
        if (block.timestamp < budget.periodStart || block.timestamp > budget.periodEnd) {
            revert BudgetPeriodExpired(budgetKey, budget.periodEnd);
        }

        uint256 remaining = budget.allocated - budget.spent;
        if (amount > remaining) {
            revert BudgetExceeded(budgetKey, amount, remaining);
        }

        uint256 balance = alzeToken.balanceOf(address(this));
        if (balance < amount) {
            revert InsufficientRewardReserve(balance, amount);
        }

        budget.spent += amount;
        alzeToken.safeTransfer(to, amount);

        emit BudgetDisbursed(budgetKey, to, amount);
    }

    /**
     * @notice Internal helper pulling ALZE from `payer` and crediting `funder` on-chain.
     * @param payer Address supplying the ALZE tokens via transferFrom.
     * @param funder Address credited with the contribution.
     * @param amount ALZE amount contributed.
     */
    function _recordContribution(address payer, address funder, uint256 amount) internal {
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }

        uint256 newTotal = _cumulativeContributions[funder] + amount;
        _cumulativeContributions[funder] = newTotal;
        _lastContributionAt[funder] = block.timestamp;

        alzeToken.safeTransferFrom(payer, address(this), amount);

        emit ContributionReceived(funder, amount, newTotal, block.timestamp);
    }
}
