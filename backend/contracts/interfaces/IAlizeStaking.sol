// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {MemberType, DelegationPosition, CampaignReserveLock} from "../types/AlizeTypes.sol";

/**
 * @title IAlizeStaking
 * @author Alize Chain
 * @notice Interface for O(1) ALZE staking, delegated support (soutien), membership collectivelyBoost, and couponBoost.
 */
interface IAlizeStaking {
    /**
     * @notice Emitted when the staking reward reserve is funded.
     * @param funder Funding address.
     * @param amount ALZE added to the reserve.
     */
    event RewardReserveFunded(address indexed funder, uint256 amount);

    /**
     * @notice Emitted when staking reward rate and distribution window are configured.
     * @param rewardRatePerSecond ALZE distributed per second across total staked weight.
     * @param periodFinish Timestamp when distribution concludes.
     */
    event RewardRateConfigured(uint256 rewardRatePerSecond, uint64 periodFinish);

    /**
     * @notice Emitted when a member stakes ALZE for their own position.
     * @param member Staking member address.
     * @param payer Source address (EOA or AlizeWallet).
     * @param amount Amount staked.
     */
    event Staked(address indexed member, address indexed payer, uint256 amount);

    /**
     * @notice Emitted when a member unstakes their own ALZE principal.
     * @param member Member address.
     * @param recipient Receiving address.
     * @param amount Amount unstaked.
     */
    event Unstaked(address indexed member, address indexed recipient, uint256 amount);

    /**
     * @notice Emitted when accrued staking rewards are claimed.
     * @param account Claiming account.
     * @param recipient Receiving address.
     * @param amount Reward amount transferred.
     */
    event RewardsClaimed(address indexed account, address indexed recipient, uint256 amount);

    /**
     * @notice Emitted when a patron creates or increases a free delegated soutien position.
     * @param patron Patron address.
     * @param beneficiary Supported beneficiary address.
     * @param amount ALZE amount delegated.
     * @param donationShareBps Percentage (BPS) converting to beneficiary own stake at maturity.
     */
    event SoutienStaked(
        address indexed patron,
        address indexed beneficiary,
        uint256 amount,
        uint16 donationShareBps
    );

    /**
     * @notice Emitted when MembershipRegistry stakes a new member's collectivelyBoost delegation.
     * @param patron Newly registered member acting as accounting patron.
     * @param beneficiary Boostable venue/space/network beneficiary.
     * @param amount ALZE amount delegated.
     * @param donationShareBps Percentage (BPS) converting to beneficiary own stake at maturity.
     */
    event CollectivelyBoostStaked(
        address indexed patron,
        address indexed beneficiary,
        uint256 amount,
        uint16 donationShareBps
    );

    /**
     * @notice Emitted when SupportCoupon stakes a couponBoost delegation.
     * @param patron Coupon buyer acting as accounting patron.
     * @param beneficiary Boostable structure beneficiary.
     * @param amount ALZE amount delegated.
     * @param donationShareBps Percentage (BPS) converting to beneficiary own stake at maturity.
     */
    event CouponBoostStaked(
        address indexed patron,
        address indexed beneficiary,
        uint256 amount,
        uint16 donationShareBps
    );

    /**
     * @notice Emitted when SupportCoupon locks 10% ALZE into a collective campaign stability staking tranche.
     * @param campaignId Campaign identifier.
     * @param lockIndex Index of the created time-locked tranche.
     * @param amount ALZE amount locked.
     * @param unlockAt Unlock timestamp (block.timestamp + soutienLockPeriod).
     */
    event CampaignReserveStaked(
        uint256 indexed campaignId,
        uint256 indexed lockIndex,
        uint256 amount,
        uint64 unlockAt
    );

    /**
     * @notice Emitted when a matured collective campaign stability tranche is released to Treasury or CampaignManager.
     * @param campaignId Campaign identifier.
     * @param lockIndex Tranche index.
     * @param destination Receiving address (AlizeTreasury or CampaignManager).
     * @param amount Released ALZE amount.
     */
    event CampaignReserveReleased(
        uint256 indexed campaignId,
        uint256 indexed lockIndex,
        address indexed destination,
        uint256 amount
    );

    /**
     * @notice Emitted when matured donated delegation shares convert into beneficiary own stake.
     * @param patron Patron address.
     * @param beneficiary Beneficiary address receiving own stake.
     * @param donatedAmount Converted ALZE amount.
     */
    event DelegationConverted(address indexed patron, address indexed beneficiary, uint256 donatedAmount);

    /**
     * @notice Emitted when a patron reclaims retained delegated principal after lock expiry.
     * @param patron Patron address.
     * @param beneficiary Supported beneficiary address.
     * @param amount Reclaimed ALZE amount.
     */
    event SoutienReclaimed(address indexed patron, address indexed beneficiary, uint256 amount);

    /**
     * @notice Emitted when the minimum free soutien amount is updated.
     * @param minAmount New minimum soutien amount in ALZE.
     */
    event MinSoutienAmountUpdated(uint256 minAmount);

    /**
     * @notice Emitted when the delegated soutien lock duration is updated.
     * @param lockPeriod New lock duration in seconds.
     */
    event SoutienLockPeriodUpdated(uint64 lockPeriod);

    /**
     * @notice Emitted when Phase 2 governance threshold parameters are updated.
     * @param minSoutiens Minimum active supporters required for temporary vote threshold compensation.
     * @param compensationPeriod Duration in seconds from `registeredAt` during which compensation applies.
     */
    event GovernanceParamsUpdated(uint32 minSoutiens, uint64 compensationPeriod);

    /**
     * @notice Funds the staking reward reserve from an external source (e.g. Treasury).
     * @param amount ALZE amount transferred into the reward reserve.
     */
    function fundRewardReserve(uint256 amount) external;

    /**
     * @notice Configures reward emission rate and duration, bounded by available reward reserve.
     * @param rewardRatePerSecond Emission rate in ALZE wei per second.
     * @param duration Distribution duration in seconds.
     */
    function configureRewardRate(uint256 rewardRatePerSecond, uint64 duration) external;

    /**
     * @notice Stakes ALZE from `msg.sender` into their own staking position.
     * @param amount ALZE amount to stake.
     */
    function stake(uint256 amount) external;

    /**
     * @notice Stakes ALZE directly from the caller's owned AlizeWallet without routing through the EOA.
     * @param payer AlizeWallet address owned by `msg.sender`.
     * @param amount ALZE amount to stake.
     */
    function stakeFrom(address payer, uint256 amount) external;

    /**
     * @notice Unstakes own staked principal unconditionally, even if the member is suspended.
     * @param amount ALZE amount to unstake.
     * @param recipient Receiving address (EOA or AlizeWallet).
     */
    function unstake(uint256 amount, address recipient) external;

    /**
     * @notice Claims accrued ALZE rewards unconditionally.
     * @param recipient Receiving address for claimed rewards.
     */
    function claimRewards(address recipient) external;

    /**
     * @notice Stakes ALZE in delegated support for an active sponsorable beneficiary.
     * @param beneficiary Target member address.
     * @param amount ALZE amount to delegate (must be >= minSoutienAmount).
     * @param donationShareBps Share (0..10,000 BPS) that converts to beneficiary own stake at lock expiry.
     */
    function soutenir(address beneficiary, uint256 amount, uint16 donationShareBps) external;

    /**
     * @notice Stakes a membership registration's collectivelyBoost delegation. Restricted to REGISTRY_ROLE.
     * @param patron Newly registered member acting as accounting patron.
     * @param beneficiary Boostable venue/space/network address.
     * @param amount ALZE boost share amount.
     * @param donationShareBps Share (0..10,000 BPS) converting to beneficiary own stake at maturity.
     */
    function collectivelyBoost(
        address patron,
        address beneficiary,
        uint256 amount,
        uint16 donationShareBps
    ) external;

    /**
     * @notice Stakes a campaign coupon's 10% delegated boost toward a boostable structure. Restricted to COUPON_ROLE.
     * @param patron Coupon buyer acting as accounting patron.
     * @param beneficiary Boostable venue/space/network address.
     * @param amount ALZE coupon boost share amount.
     * @param donationShareBps Share (0..10,000 BPS) converting to beneficiary own stake at maturity.
     */
    function couponBoost(
        address patron,
        address beneficiary,
        uint256 amount,
        uint16 donationShareBps
    ) external;

    /**
     * @notice Locks 10% ALZE from a campaign coupon into a collective campaign stability reserve (321d lock).
     * @param campaignId Campaign identifier.
     * @param amount ALZE amount to lock.
     * @return lockIndex Newly created lock tranche index.
     */
    function stakeCampaignReserve(uint256 campaignId, uint256 amount) external returns (uint256 lockIndex);

    /**
     * @notice Releases a matured collective campaign reserve lock to Treasury or CampaignManager.
     * @param campaignId Campaign identifier.
     * @param lockIndex Tranche index.
     * @param destination Receiving address (never the buyer).
     */
    function releaseMaturedCampaignReserve(uint256 campaignId, uint256 lockIndex, address destination) external;

    /**
     * @notice Converts matured donated shares of a delegation into beneficiary own stake.
     * @param patron Patron address.
     * @param beneficiary Beneficiary address.
     */
    function finalizeDelegation(address patron, address beneficiary) external;

    /**
     * @notice Reclaims retained delegated principal after `soutienLockPeriod` expiry.
     * @param beneficiary Supported beneficiary address.
     * @param amount Retained ALZE amount to reclaim.
     */
    function reclaimSoutien(address beneficiary, uint256 amount) external;

    /**
     * @notice Returns total effective stake supporting `account` (ownStaked + delegatedStake).
     * @param account Member address.
     * @return Total staked ALZE.
     */
    function stakedOf(address account) external view returns (uint256);

    /**
     * @notice Returns `account`'s own withdrawable staked principal (including matured converted donations).
     * @param account Member address.
     * @return Own staked ALZE.
     */
    function ownStakedOf(address account) external view returns (uint256);

    /**
     * @notice Returns total unconverted delegated ALZE currently supporting `account`.
     * @param account Member address.
     * @return Delegated ALZE amount.
     */
    function delegatedStakeOf(address account) external view returns (uint256);

    /**
     * @notice Returns the number of distinct active supporters for `account`.
     * @param account Member address.
     * @return Distinct active supporter count.
     */
    function soutienCountOf(address account) external view returns (uint256);

    /**
     * @notice Returns the delegation details between `patron` and `beneficiary`.
     * @param patron Patron address.
     * @param beneficiary Beneficiary address.
     * @return DelegationPosition struct.
     */
    function getDelegation(address patron, address beneficiary) external view returns (DelegationPosition memory);

    /**
     * @notice Returns claimable pending rewards for `account`.
     * @param account Member address.
     * @return Pending ALZE reward amount.
     */
    function pendingRewardsOf(address account) external view returns (uint256);

    /**
     * @notice Returns the configured Phase 2 vote threshold for `mType`.
     * @param mType MemberType value.
     * @return Minimum ALZE stake required to vote.
     */
    function minStakeForVote(MemberType mType) external view returns (uint256);

    /**
     * @notice Returns the minimum active supporters required for temporary vote threshold compensation.
     * @return Minimum distinct supporters count.
     */
    function minSoutiensForCompensation() external view returns (uint32);

    /**
     * @notice Returns the duration from registration during which temporary supporter compensation applies.
     * @return Compensation window in seconds.
     */
    function compensationPeriod() external view returns (uint64);

    /**
     * @notice Evaluates Phase 2 voting eligibility according to own stake, sponsorability, and compensation window.
     * @param account Member address.
     * @return True if eligible to vote under Phase 2 arbitration rules.
     */
    function isEligibleForVote(address account) external view returns (bool);

    /**
     * @notice Returns total currently locked ALZE in collective campaign stability reserves for `campaignId`.
     */
    function campaignReserveStakedOf(uint256 campaignId) external view returns (uint256);

    /**
     * @notice Returns number of time-locked stability tranches for `campaignId`.
     */
    function getCampaignReserveLockCount(uint256 campaignId) external view returns (uint256);

    /**
     * @notice Returns a specific time-locked stability tranche for `campaignId`.
     */
    function getCampaignReserveLock(uint256 campaignId, uint256 lockIndex) external view returns (CampaignReserveLock memory);
}
