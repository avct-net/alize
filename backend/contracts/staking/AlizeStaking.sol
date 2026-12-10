// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IAlizeStaking} from "../interfaces/IAlizeStaking.sol";
import {IAlizeWallet} from "../interfaces/IAlizeWallet.sol";
import {IResilience} from "../interfaces/IResilience.sol";
import {IMembershipRegistry} from "../interfaces/IMembershipRegistry.sol";
import {
    MemberType,
    GeoLocation,
    DelegationPosition,
    CampaignReserveLock,
    BPS_DENOMINATOR,
    BASE_MULTIPLIER_BPS,
    ENGAGEMENT_STAKE,
    ENGAGEMENT_UNSTAKE,
    ENGAGEMENT_SOUTIEN,
    ENGAGEMENT_COLLECTIVELY_BOOST,
    ENGAGEMENT_COUPON_BOOST,
    ENGAGEMENT_RECLAIM_SOUTIEN,
    REGISTRY_ROLE,
    COUPON_ROLE,
    DAO_ROLE,
    UnauthorizedCaller,
    ZeroAddressNotAllowed,
    ZeroAmountNotAllowed,
    InsufficientStakedBalance,
    InsufficientRewardReserve,
    InvalidRewardRate,
    NotWalletOwnerForStakeFrom,
    MemberTypeNotSponsorable,
    MemberTypeNotBoostable,
    MemberTypeNotCouponTarget,
    InvalidSoutienBeneficiary,
    InvalidDonationShareBps,
    SoutienBelowMinimum,
    SoutienStillLocked,
    InsufficientSoutienBalance,
    CampaignReserveStillLocked
} from "../types/AlizeTypes.sol";

/**
 * @title AlizeStaking
 * @author Alize Chain
 * @notice O(1) rewardPerToken staking contract supporting personal staking, wallet-based `stakeFrom`,
 *         delegated cultural support (`soutenir`), membership `collectivelyBoost`, and `couponBoost`.
 * @dev Guarantees unconditional principal `unstake`, `claimRewards`, and `reclaimSoutien` regardless of
 *      member suspension or territorial deactivation (P0 invariant).
 */
contract AlizeStaking is AccessControl, ReentrancyGuard, IAlizeStaking {
    using SafeERC20 for IERC20;

    /// @notice ALZE token contract.
    IERC20 public immutable alzeToken;

    /// @notice ResilienceIndex contract supplying IRC multipliers and recording engagement/donation signals.
    IResilience public immutable resilienceIndex;

    /// @notice Immutable MembershipRegistry reference validating eligibility and reading locations.
    IMembershipRegistry public immutable membershipRegistry;

    /// @notice Current reward emission rate in ALZE wei per second.
    uint256 public rewardRate;

    /// @notice Timestamp when the current reward distribution period ends.
    uint64 public periodFinish;

    /// @notice Last timestamp when global `rewardPerTokenStored` was updated.
    uint64 public lastUpdateTime;

    /// @notice Global accumulated reward per staked ALZE scaled by 1e18.
    uint256 public rewardPerTokenStored;

    /// @notice Total principal currently held across all own stakes and unconverted delegations.
    uint256 public totalPrincipalStaked;

    /// @notice Minimum ALZE deposit required for free delegated support (`soutenir`).
    uint256 public minSoutienAmount = 10 ether;

    /// @notice Lock period in seconds for delegated support positions before conversion/reclaim.
    uint64 public soutienLockPeriod = 321 days;

    /// @dev Minimum active distinct supporters required for Phase 2 temporary vote compensation.
    uint32 private _minSoutiensForCompensation = 3;

    /// @dev Duration in seconds from registration during which temporary vote compensation applies (18 months).
    uint64 private _compensationPeriod = 540 days;

    /// @dev Phase 2 minimum stake required to vote per MemberType.
    mapping(MemberType => uint256) private _minStakeForVote;

    /// @dev Own withdrawable staked principal per account.
    mapping(address account => uint256) private _ownStaked;

    /// @dev Total unconverted delegated principal supporting each beneficiary.
    mapping(address beneficiary => uint256) private _delegatedStakeOf;

    /// @dev Number of distinct active supporters per beneficiary.
    mapping(address beneficiary => uint256) private _soutienCountOf;

    /// @dev Sum of donated shares across active incoming delegations (earning rewards for beneficiary).
    mapping(address beneficiary => uint256) private _incomingDonatedWeight;

    /// @dev Sum of retained shares across active outgoing delegations (earning rewards for patron).
    mapping(address patron => uint256) private _outgoingRetainedWeight;

    /// @dev Delegated support positions indexed by (patron, beneficiary).
    mapping(address patron => mapping(address beneficiary => DelegationPosition)) private _delegations;

    /// @dev Last `rewardPerTokenStored` checkpoint settled per account.
    mapping(address account => uint256) private _userRewardPerTokenPaid;

    /// @dev Unclaimed accrued ALZE rewards per account.
    mapping(address account => uint256) private _rewards;

    /// @dev Collective campaign stability reserve locks (321d) indexed by campaignId.
    mapping(uint256 campaignId => CampaignReserveLock[]) private _campaignReserveLocks;

    /// @dev Total currently locked ALZE in collective stability reserves per campaignId.
    mapping(uint256 campaignId => uint256) private _campaignReserveStaked;

    /**
     * @notice Initializes AlizeStaking with immutable token, resilience, and registry references.
     * @param alzeToken_ ALZE token contract address.
     * @param resilienceIndex_ ResilienceIndex contract address.
     * @param membershipRegistry_ Immutable MembershipRegistry contract address.
     * @param admin Interim multisig address receiving `DEFAULT_ADMIN_ROLE`.
     */
    constructor(
        address alzeToken_,
        address resilienceIndex_,
        address membershipRegistry_,
        address admin
    ) {
        if (
            alzeToken_ == address(0) ||
            resilienceIndex_ == address(0) ||
            membershipRegistry_ == address(0) ||
            admin == address(0)
        ) {
            revert ZeroAddressNotAllowed();
        }
        alzeToken = IERC20(alzeToken_);
        resilienceIndex = IResilience(resilienceIndex_);
        membershipRegistry = IMembershipRegistry(membershipRegistry_);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function fundRewardReserve(uint256 amount) external nonReentrant {
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }
        alzeToken.safeTransferFrom(msg.sender, address(this), amount);
        emit RewardReserveFunded(msg.sender, amount);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function configureRewardRate(
        uint256 rewardRatePerSecond,
        uint64 duration
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (duration == 0) {
            revert InvalidRewardRate();
        }
        _updateReward(address(0));

        uint256 required = rewardRatePerSecond * uint256(duration);
        uint256 available = availableRewardReserve();
        if (required > available) {
            revert InsufficientRewardReserve(available, required);
        }

        rewardRate = rewardRatePerSecond;
        lastUpdateTime = uint64(block.timestamp);
        periodFinish = uint64(block.timestamp) + duration;

        emit RewardRateConfigured(rewardRatePerSecond, periodFinish);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function stake(uint256 amount) external nonReentrant {
        _depositOwnStake(msg.sender, msg.sender, amount);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function stakeFrom(address payer, uint256 amount) external nonReentrant {
        if (payer == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (IAlizeWallet(payer).owner() != msg.sender) {
            revert NotWalletOwnerForStakeFrom(msg.sender, payer);
        }
        _depositOwnStake(msg.sender, payer, amount);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function unstake(uint256 amount, address recipient) external nonReentrant {
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }
        if (recipient == address(0)) {
            revert ZeroAddressNotAllowed();
        }

        _updateReward(msg.sender);

        uint256 own = _ownStaked[msg.sender];
        if (amount > own) {
            revert InsufficientStakedBalance(own, amount);
        }

        _ownStaked[msg.sender] = own - amount;
        totalPrincipalStaked -= amount;

        alzeToken.safeTransfer(recipient, amount);

        _safeRecordEngagement(msg.sender, amount, ENGAGEMENT_UNSTAKE);
        emit Unstaked(msg.sender, recipient, amount);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function claimRewards(address recipient) external nonReentrant {
        if (recipient == address(0)) {
            revert ZeroAddressNotAllowed();
        }

        _updateReward(msg.sender);

        uint256 reward = _rewards[msg.sender];
        if (reward == 0) {
            return;
        }

        uint256 available = availableRewardReserve();
        if (reward > available) {
            revert InsufficientRewardReserve(available, reward);
        }

        _rewards[msg.sender] = 0;
        alzeToken.safeTransfer(recipient, reward);

        emit RewardsClaimed(msg.sender, recipient, reward);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function soutenir(address beneficiary, uint256 amount, uint16 donationShareBps) external nonReentrant {
        if (beneficiary == address(0) || beneficiary == msg.sender || !membershipRegistry.isActive(beneficiary)) {
            revert InvalidSoutienBeneficiary(beneficiary);
        }
        if (!membershipRegistry.isSponsorable(beneficiary)) {
            revert MemberTypeNotSponsorable(membershipRegistry.memberType(beneficiary));
        }
        if (amount < minSoutienAmount) {
            revert SoutienBelowMinimum(amount, minSoutienAmount);
        }
        if (donationShareBps > BPS_DENOMINATOR) {
            revert InvalidDonationShareBps(donationShareBps);
        }

        alzeToken.safeTransferFrom(msg.sender, address(this), amount);
        _addDelegation(msg.sender, beneficiary, amount, donationShareBps, ENGAGEMENT_SOUTIEN);

        emit SoutienStaked(msg.sender, beneficiary, amount, donationShareBps);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function collectivelyBoost(
        address patron,
        address beneficiary,
        uint256 amount,
        uint16 donationShareBps
    ) external nonReentrant {
        if (!hasRole(REGISTRY_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (patron == address(0) || beneficiary == address(0) || beneficiary == patron) {
            revert InvalidSoutienBeneficiary(beneficiary);
        }
        if (!membershipRegistry.isActive(beneficiary)) {
            revert InvalidSoutienBeneficiary(beneficiary);
        }
        if (!membershipRegistry.isCouponTarget(beneficiary)) {
            revert MemberTypeNotCouponTarget(membershipRegistry.memberType(beneficiary));
        }
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }
        if (donationShareBps > BPS_DENOMINATOR) {
            revert InvalidDonationShareBps(donationShareBps);
        }

        alzeToken.safeTransferFrom(msg.sender, address(this), amount);
        _addDelegation(patron, beneficiary, amount, donationShareBps, ENGAGEMENT_COLLECTIVELY_BOOST);

        emit CollectivelyBoostStaked(patron, beneficiary, amount, donationShareBps);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function couponBoost(
        address patron,
        address beneficiary,
        uint256 amount,
        uint16 donationShareBps
    ) external nonReentrant {
        if (!hasRole(COUPON_ROLE, msg.sender)) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (patron == address(0) || beneficiary == address(0) || beneficiary == patron) {
            revert InvalidSoutienBeneficiary(beneficiary);
        }
        if (!membershipRegistry.isActive(beneficiary)) {
            revert InvalidSoutienBeneficiary(beneficiary);
        }
        if (!membershipRegistry.isCouponTarget(beneficiary)) {
            revert MemberTypeNotCouponTarget(membershipRegistry.memberType(beneficiary));
        }
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }
        if (donationShareBps > BPS_DENOMINATOR) {
            revert InvalidDonationShareBps(donationShareBps);
        }

        alzeToken.safeTransferFrom(msg.sender, address(this), amount);
        _addDelegation(patron, beneficiary, amount, donationShareBps, ENGAGEMENT_COUPON_BOOST);

        emit CouponBoostStaked(patron, beneficiary, amount, donationShareBps);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function stakeCampaignReserve(
        uint256 campaignId,
        uint256 amount
    ) external onlyRole(COUPON_ROLE) nonReentrant returns (uint256 lockIndex) {
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }
        _updateReward(address(0));

        uint64 unlockAt = uint64(block.timestamp) + soutienLockPeriod;
        lockIndex = _campaignReserveLocks[campaignId].length;
        _campaignReserveLocks[campaignId].push(
            CampaignReserveLock({amount: amount, unlockAt: unlockAt, released: false})
        );
        _campaignReserveStaked[campaignId] += amount;
        totalPrincipalStaked += amount;

        alzeToken.safeTransferFrom(msg.sender, address(this), amount);

        emit CampaignReserveStaked(campaignId, lockIndex, amount, unlockAt);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function releaseMaturedCampaignReserve(
        uint256 campaignId,
        uint256 lockIndex,
        address destination
    ) external nonReentrant {
        if (!hasRole(DAO_ROLE, msg.sender) && !(campaignId == 1 && hasRole(DEFAULT_ADMIN_ROLE, msg.sender))) {
            revert UnauthorizedCaller(msg.sender);
        }
        if (destination == address(0)) {
            revert ZeroAddressNotAllowed();
        }
        if (lockIndex >= _campaignReserveLocks[campaignId].length) {
            revert InsufficientStakedBalance(0, 1);
        }

        CampaignReserveLock storage lock = _campaignReserveLocks[campaignId][lockIndex];
        if (lock.released || lock.amount == 0) {
            revert ZeroAmountNotAllowed();
        }
        if (block.timestamp < lock.unlockAt) {
            revert CampaignReserveStillLocked(campaignId, lock.unlockAt, uint64(block.timestamp));
        }

        _updateReward(address(0));

        uint256 amount = lock.amount;
        lock.released = true;
        _campaignReserveStaked[campaignId] -= amount;
        totalPrincipalStaked -= amount;

        alzeToken.safeTransfer(destination, amount);

        emit CampaignReserveReleased(campaignId, lockIndex, destination, amount);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function finalizeDelegation(address patron, address beneficiary) external nonReentrant {
        _finalizeDelegationIfMatured(patron, beneficiary, true);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function reclaimSoutien(address beneficiary, uint256 amount) external nonReentrant {
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }

        DelegationPosition storage pos = _delegations[msg.sender][beneficiary];
        if (!pos.exists) {
            revert InsufficientSoutienBalance(0, amount);
        }
        if (block.timestamp < pos.lockEnd) {
            revert SoutienStillLocked(pos.lockEnd, uint64(block.timestamp));
        }

        _finalizeDelegationIfMatured(msg.sender, beneficiary, false);

        if (amount > pos.retainedAmount) {
            revert InsufficientSoutienBalance(pos.retainedAmount, amount);
        }

        _updateReward(msg.sender);

        pos.retainedAmount -= amount;
        _outgoingRetainedWeight[msg.sender] -= amount;
        _delegatedStakeOf[beneficiary] -= amount;
        totalPrincipalStaked -= amount;

        if (pos.retainedAmount == 0 && pos.donatedAmount == 0) {
            pos.exists = false;
            if (_soutienCountOf[beneficiary] > 0) {
                _soutienCountOf[beneficiary] -= 1;
            }
        }

        alzeToken.safeTransfer(msg.sender, amount);

        _safeRecordEngagement(msg.sender, amount, ENGAGEMENT_RECLAIM_SOUTIEN);
        emit SoutienReclaimed(msg.sender, beneficiary, amount);
    }

    /**
     * @notice Sets minimum ALZE deposit for free delegated support. Restricted to DEFAULT_ADMIN_ROLE.
     * @param amount Minimum ALZE amount in wei.
     */
    function setMinSoutienAmount(uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        minSoutienAmount = amount;
        emit MinSoutienAmountUpdated(amount);
    }

    /**
     * @notice Sets lock duration for delegated support positions. Restricted to DEFAULT_ADMIN_ROLE.
     * @param duration Lock period in seconds.
     */
    function setSoutienLockPeriod(uint64 duration) external onlyRole(DEFAULT_ADMIN_ROLE) {
        soutienLockPeriod = duration;
        emit SoutienLockPeriodUpdated(duration);
    }

    /**
     * @notice Configures Phase 2 vote threshold for a specific MemberType. Restricted to DEFAULT_ADMIN_ROLE.
     * @param mType Target MemberType.
     * @param amount Minimum ALZE stake required to vote in Phase 2 DAO.
     */
    function setMinStakeForVote(MemberType mType, uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _minStakeForVote[mType] = amount;
    }

    /**
     * @notice Configures Phase 2 temporary supporter compensation parameters. Restricted to DEFAULT_ADMIN_ROLE.
     * @param minSoutiens Minimum active distinct supporters required for compensation.
     * @param period Compensation window duration in seconds from `registeredAt`.
     */
    function setCompensationParams(uint32 minSoutiens, uint64 period) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _minSoutiensForCompensation = minSoutiens;
        _compensationPeriod = period;
        emit GovernanceParamsUpdated(minSoutiens, period);
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function stakedOf(address account) public view returns (uint256) {
        return _ownStaked[account] + _delegatedStakeOf[account];
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function ownStakedOf(address account) external view returns (uint256) {
        return _ownStaked[account];
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function delegatedStakeOf(address account) external view returns (uint256) {
        return _delegatedStakeOf[account];
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function soutienCountOf(address account) external view returns (uint256) {
        return _soutienCountOf[account];
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function getDelegation(address patron, address beneficiary) external view returns (DelegationPosition memory) {
        return _delegations[patron][beneficiary];
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function pendingRewardsOf(address account) external view returns (uint256) {
        uint256 rpt = _currentRewardPerToken();
        uint256 delta = rpt - _userRewardPerTokenPaid[account];
        uint256 weight = _ownStaked[account] + _incomingDonatedWeight[account] + _outgoingRetainedWeight[account];
        uint256 baseEarned = (weight * delta) / 1e18;
        uint256 multiplierBps = _safeGetMultiplier(account);
        return _rewards[account] + (baseEarned * multiplierBps) / BPS_DENOMINATOR;
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function minStakeForVote(MemberType mType) external view returns (uint256) {
        return _minStakeForVote[mType];
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function minSoutiensForCompensation() external view returns (uint32) {
        return _minSoutiensForCompensation;
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function compensationPeriod() external view returns (uint64) {
        return _compensationPeriod;
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function isEligibleForVote(address account) public view returns (bool) {
        MemberType mType = membershipRegistry.memberType(account);
        if (mType == MemberType.NONE || !membershipRegistry.isActive(account)) {
            return false;
        }
        uint256 threshold = _minStakeForVote[mType];
        if (_ownStaked[account] >= threshold) {
            return true;
        }
        if (membershipRegistry.isSponsorable(account)) {
            uint64 regAt = membershipRegistry.registeredAt(account);
            if (
                block.timestamp <= uint256(regAt) + uint256(_compensationPeriod) &&
                _soutienCountOf[account] >= _minSoutiensForCompensation &&
                stakedOf(account) >= threshold
            ) {
                return true;
            }
        }
        return false;
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function campaignReserveStakedOf(uint256 campaignId) external view returns (uint256) {
        return _campaignReserveStaked[campaignId];
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function getCampaignReserveLockCount(uint256 campaignId) external view returns (uint256) {
        return _campaignReserveLocks[campaignId].length;
    }

    /**
     * @inheritdoc IAlizeStaking
     */
    function getCampaignReserveLock(
        uint256 campaignId,
        uint256 lockIndex
    ) external view returns (CampaignReserveLock memory) {
        return _campaignReserveLocks[campaignId][lockIndex];
    }

    /**
     * @notice Returns the unallocated ALZE reserve available for staking rewards without touching user principal.
     * @return Available reward reserve balance in ALZE wei.
     */
    function availableRewardReserve() public view returns (uint256) {
        uint256 balance = alzeToken.balanceOf(address(this));
        if (balance <= totalPrincipalStaked) {
            return 0;
        }
        return balance - totalPrincipalStaked;
    }

    /**
     * @notice Internal helper handling own stake deposits from EOA or owned AlizeWallet.
     * @param beneficiary Account credited with the staked position.
     * @param payer Source address supplying ALZE tokens.
     * @param amount ALZE amount to stake.
     */
    function _depositOwnStake(address beneficiary, address payer, uint256 amount) private {
        if (amount == 0) {
            revert ZeroAmountNotAllowed();
        }

        _updateReward(beneficiary);

        _ownStaked[beneficiary] += amount;
        totalPrincipalStaked += amount;

        alzeToken.safeTransferFrom(payer, address(this), amount);

        _safeRecordEngagement(beneficiary, amount, ENGAGEMENT_STAKE);
        _tryNotifyDaoThreshold(beneficiary);
        emit Staked(beneficiary, payer, amount);
    }

    /**
     * @notice Shared helper creating or incrementing a delegated support position and notifying ResilienceIndex.
     * @param patron Supporting patron address.
     * @param beneficiary Supported beneficiary address.
     * @param amount Delegated ALZE amount.
     * @param donationShareBps Donation share in BPS (0..10,000).
     * @param engagementKind Engagement signal constant.
     */
    function _addDelegation(
        address patron,
        address beneficiary,
        uint256 amount,
        uint16 donationShareBps,
        uint8 engagementKind
    ) private {
        _finalizeDelegationIfMatured(patron, beneficiary, false);

        _updateReward(patron);
        _updateReward(beneficiary);

        uint256 donatedPart = (amount * uint256(donationShareBps)) / BPS_DENOMINATOR;
        uint256 retainedPart = amount - donatedPart;

        DelegationPosition storage pos = _delegations[patron][beneficiary];
        if (!pos.exists) {
            pos.exists = true;
            _soutienCountOf[beneficiary] += 1;
        }

        pos.donatedAmount += donatedPart;
        pos.retainedAmount += retainedPart;
        pos.lastDonationShareBps = donationShareBps;
        pos.lockEnd = uint64(block.timestamp) + soutienLockPeriod;

        _incomingDonatedWeight[beneficiary] += donatedPart;
        _outgoingRetainedWeight[patron] += retainedPart;
        _delegatedStakeOf[beneficiary] += amount;
        totalPrincipalStaked += amount;

        _safeRecordEngagement(patron, amount, engagementKind);
        uint256 donationSignalTotal = engagementKind == ENGAGEMENT_COUPON_BOOST ? 0 : amount;
        _safeRecordDonation(patron, beneficiary, donatedPart, donationSignalTotal);
        _tryNotifyDaoThreshold(beneficiary);
    }

    /**
     * @notice Converts matured donated shares of a delegation into beneficiary's unconditional own stake.
     * @param patron Supporting patron address.
     * @param beneficiary Supported beneficiary address.
     * @param revertIfLocked Whether to revert with `SoutienStillLocked` if lock has not yet expired.
     */
    function _finalizeDelegationIfMatured(address patron, address beneficiary, bool revertIfLocked) private {
        DelegationPosition storage pos = _delegations[patron][beneficiary];
        if (!pos.exists) {
            return;
        }
        if (block.timestamp < pos.lockEnd) {
            if (revertIfLocked) {
                revert SoutienStillLocked(pos.lockEnd, uint64(block.timestamp));
            }
            return;
        }
        if (pos.donatedAmount == 0) {
            return;
        }

        _updateReward(beneficiary);

        uint256 donated = pos.donatedAmount;
        pos.donatedAmount = 0;

        _incomingDonatedWeight[beneficiary] -= donated;
        _delegatedStakeOf[beneficiary] -= donated;
        _ownStaked[beneficiary] += donated;

        if (pos.retainedAmount == 0) {
            pos.exists = false;
            if (_soutienCountOf[beneficiary] > 0) {
                _soutienCountOf[beneficiary] -= 1;
            }
        }

        emit DelegationConverted(patron, beneficiary, donated);
        _tryNotifyDaoThreshold(beneficiary);
    }

    /**
     * @notice Updates global `rewardPerTokenStored` and settles accrued rewards for `account`.
     * @param account Account to settle (address(0) updates global accumulator only).
     */
    function _updateReward(address account) private {
        rewardPerTokenStored = _currentRewardPerToken();
        lastUpdateTime = _lastTimeRewardApplicable();

        if (account != address(0)) {
            uint256 delta = rewardPerTokenStored - _userRewardPerTokenPaid[account];
            if (delta > 0) {
                uint256 weight = _ownStaked[account] +
                    _incomingDonatedWeight[account] +
                    _outgoingRetainedWeight[account];
                if (weight > 0) {
                    uint256 baseEarned = (weight * delta) / 1e18;
                    uint256 multiplierBps = _safeGetMultiplier(account);
                    _rewards[account] += (baseEarned * multiplierBps) / BPS_DENOMINATOR;
                }
            }
            _userRewardPerTokenPaid[account] = rewardPerTokenStored;
        }
    }

    /**
     * @notice Computes the current global reward per token scaled by 1e18 in O(1).
     * @return Current accumulated reward per token.
     */
    function _currentRewardPerToken() private view returns (uint256) {
        if (totalPrincipalStaked == 0) {
            return rewardPerTokenStored;
        }
        uint64 applicable = _lastTimeRewardApplicable();
        if (applicable <= lastUpdateTime) {
            return rewardPerTokenStored;
        }
        uint256 elapsed = uint256(applicable - lastUpdateTime);
        return rewardPerTokenStored + (elapsed * rewardRate * 1e18) / totalPrincipalStaked;
    }

    /**
     * @notice Returns the latest timestamp at which rewards are applicable.
     * @return Minimum of `block.timestamp` and `periodFinish`.
     */
    function _lastTimeRewardApplicable() private view returns (uint64) {
        uint64 nowTs = uint64(block.timestamp);
        return nowTs < periodFinish ? nowTs : periodFinish;
    }

    /**
     * @notice Safely fetches IRC multiplier for `account`, defaulting to 10,000 BPS if unavailable.
     * @param account Member address.
     * @return Multiplier in BPS.
     */
    function _safeGetMultiplier(address account) private view returns (uint256) {
        try resilienceIndex.getMultiplier(account) returns (uint256 mult) {
            return mult;
        } catch {
            return BASE_MULTIPLIER_BPS;
        }
    }

    /**
     * @notice Resolves stored member location without validating territory activation so exits never revert.
     * @param account Member address.
     * @return GeoLocation struct (zeroed if unregistered).
     */
    function _safeMemberLocation(address account) private view returns (GeoLocation memory) {
        if (membershipRegistry.isRegistered(account)) {
            return membershipRegistry.memberLocationOf(account);
        }
        return GeoLocation({countryCode: bytes2(0), regionCode: bytes3(0), subdivisionCode: bytes3(0)});
    }

    /**
     * @notice Notifies ResilienceIndex of staking/soutien engagement in O(1).
     * @param member Account engaging or exiting.
     * @param amount Engaged ALZE amount.
     * @param kind Engagement signal kind constant.
     */
    function _safeRecordEngagement(address member, uint256 amount, uint8 kind) private {
        GeoLocation memory loc = _safeMemberLocation(member);
        resilienceIndex.recordEngagement(member, amount, kind, loc);
    }

    /**
     * @notice Notifies ResilienceIndex of a delegation donation commitment.
     * @param patron Supporting patron address.
     * @param beneficiary Supported beneficiary address.
     * @param donatedAmount Donated share in ALZE.
     * @param totalAmount Total delegation amount in ALZE.
     */
    function _safeRecordDonation(
        address patron,
        address beneficiary,
        uint256 donatedAmount,
        uint256 totalAmount
    ) private {
        GeoLocation memory patronLoc = _safeMemberLocation(patron);
        GeoLocation memory beneficiaryLoc = _safeMemberLocation(beneficiary);
        resilienceIndex.recordDonation(patron, beneficiary, donatedAmount, totalAmount, patronLoc, beneficiaryLoc);
    }

    /**
     * @notice Best-effort O(1) notification when a target Phase 2 governance structure crosses its vote threshold.
     * @dev Protected with try/catch so staking operations never revert if campaign tracking is unavailable.
     *      Never invoked during unstake/claim/reclaim (preserves P0 exit invariant).
     * @param structure Member address whose stake increased.
     */
    function _tryNotifyDaoThreshold(address structure) private {
        if (!membershipRegistry.isRegistered(structure)) {
            return;
        }
        MemberType mType = membershipRegistry.memberType(structure);
        bool isTargetType = mType == MemberType.INSTITUTIONAL_OPERATOR ||
            mType == MemberType.EXHIBITION_VENUE ||
            mType == MemberType.ARTIST_RUN_SPACE ||
            mType == MemberType.CONTEMPORARY_ART_NETWORK;
        if (!isTargetType || !isEligibleForVote(structure)) {
            return;
        }
        GeoLocation memory loc = _safeMemberLocation(structure);
        try resilienceIndex.recordDaoThresholdReached(structure, loc) {} catch {}
    }
}
