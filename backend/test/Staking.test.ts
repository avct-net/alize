import { expect } from "chai";
import { network } from "hardhat";
import { makeDeployFixture, registerTestMember, MemberType } from "./helpers.js";

const { ethers, networkHelpers } = await network.create();
const deployFixture = makeDeployFixture(ethers);

describe("Staking", function () {
  describe("Personal staking & wallet stakeFrom", function () {
  it("supports EOA stake and stakeFrom AlizeWallet, rejecting unauthorized stakeFrom", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, alize, treasury, alizeStaking, resilienceIndex } = ctx;

    const { wallet } = await registerTestMember(ethers, ctx, alice, { memberType: MemberType.MEMBER });

    // Fund alice EOA and wallet
    await treasury.connect(adminMultisig).fundRewardReserve(alice.address, 100n * 10n ** 18n);
    await treasury.connect(adminMultisig).fundRewardReserve(await wallet.getAddress(), 50n * 10n ** 18n);

    // EOA stake
    await alize.connect(alice).approve(await alizeStaking.getAddress(), 40n * 10n ** 18n);
    await expect(alizeStaking.connect(alice).stake(40n * 10n ** 18n))
      .to.emit(resilienceIndex, "EngagementRecorded");

    // Wallet stakeFrom
    await wallet.connect(alice).approveSpender(await alize.getAddress(), await alizeStaking.getAddress(), 50n * 10n ** 18n);
    await expect(
      alizeStaking.connect(bob).stakeFrom(await wallet.getAddress(), 25n * 10n ** 18n),
    ).to.be.revertedWithCustomError(alizeStaking, "NotWalletOwnerForStakeFrom");

    await alizeStaking.connect(alice).stakeFrom(await wallet.getAddress(), 25n * 10n ** 18n);
    expect(await alizeStaking.ownStakedOf(alice.address)).to.equal(65n * 10n ** 18n);
  });
  });

  describe("O(1) reward distribution", function () {
  it("distributes O(1) rewardPerToken across multiple stakers with IRC multiplier bounded by reserve", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, alize, treasury, alizeStaking } = ctx;

    await registerTestMember(ethers, ctx, alice, { memberType: MemberType.ARTIST });
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.MEMBER });

    await treasury.connect(adminMultisig).fundRewardReserve(alice.address, 100n * 10n ** 18n);
    await treasury.connect(adminMultisig).fundRewardReserve(bob.address, 100n * 10n ** 18n);

    // Configure 1 ALZE/sec for 100 seconds (100 ALZE < 500k reserve)
    await alizeStaking.connect(adminMultisig).configureRewardRate(1n * 10n ** 18n, 100);

    // Exceeding reserve reverts InsufficientRewardReserve
    await expect(
      alizeStaking.connect(adminMultisig).configureRewardRate(10_000n * 10n ** 18n, 100),
    ).to.be.revertedWithCustomError(alizeStaking, "InsufficientRewardReserve");

    await alize.connect(alice).approve(await alizeStaking.getAddress(), 100n * 10n ** 18n);
    await alize.connect(bob).approve(await alizeStaking.getAddress(), 100n * 10n ** 18n);

    await alizeStaking.connect(alice).stake(100n * 10n ** 18n);
    await networkHelpers.time.increase(50);
    await alizeStaking.connect(bob).stake(100n * 10n ** 18n);
    await networkHelpers.time.increase(50);

    const alicePending = await alizeStaking.pendingRewardsOf(alice.address);
    const bobPending = await alizeStaking.pendingRewardsOf(bob.address);
    expect(alicePending).to.be.greaterThan(bobPending);

    await alizeStaking.connect(alice).claimRewards(alice.address);
    expect(await alize.balanceOf(alice.address)).to.be.greaterThan(0n);
  });
  });

  describe("Sovereignty invariant (P0)", function () {
  it("guarantees unconditional unstake and claimRewards even when member is suspended (P0 invariant)", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, alize, treasury, membershipRegistry, alizeStaking } = ctx;

    const { walletAddress } = await registerTestMember(ethers, ctx, alice, { memberType: MemberType.ARTIST });
    await treasury.connect(adminMultisig).fundRewardReserve(alice.address, 50n * 10n ** 18n);

    await alizeStaking.connect(adminMultisig).configureRewardRate(1n * 10n ** 18n, 100);
    await alize.connect(alice).approve(await alizeStaking.getAddress(), 50n * 10n ** 18n);
    await alizeStaking.connect(alice).stake(50n * 10n ** 18n);
    await networkHelpers.time.increase(20);

    // Suspend Alice
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(alice.address, false);
    expect(await membershipRegistry.isActive(alice.address)).to.equal(false);

    // Unstake principal to wallet and claim rewards to EOA both succeed
    await alizeStaking.connect(alice).unstake(50n * 10n ** 18n, walletAddress);
    expect(await alizeStaking.ownStakedOf(alice.address)).to.equal(0n);

    await alizeStaking.connect(alice).claimRewards(alice.address);
    expect(await alize.balanceOf(alice.address)).to.be.greaterThan(0n);
  });

  it("covers constructor guards, fundRewardReserve, zero/invalid inputs, boost & campaign reserve guards, admin setters, views, and 100%-donation maturity", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, carol, alize, treasury, resilienceIndex, membershipRegistry, alizeStaking, roles } = ctx;

    // Constructor zero-address guards
    const StakingFactory = await ethers.getContractFactory("AlizeStaking");
    const aAddr = await alize.getAddress();
    const riAddr = await resilienceIndex.getAddress();
    const mrAddr = await membershipRegistry.getAddress();
    await expect(StakingFactory.deploy(ethers.ZeroAddress, riAddr, mrAddr, adminMultisig.address)).to.be.revertedWithCustomError(StakingFactory, "ZeroAddressNotAllowed");
    await expect(StakingFactory.deploy(aAddr, ethers.ZeroAddress, mrAddr, adminMultisig.address)).to.be.revertedWithCustomError(StakingFactory, "ZeroAddressNotAllowed");
    await expect(StakingFactory.deploy(aAddr, riAddr, ethers.ZeroAddress, adminMultisig.address)).to.be.revertedWithCustomError(StakingFactory, "ZeroAddressNotAllowed");
    await expect(StakingFactory.deploy(aAddr, riAddr, mrAddr, ethers.ZeroAddress)).to.be.revertedWithCustomError(StakingFactory, "ZeroAddressNotAllowed");

    // fundRewardReserve zero & valid
    await expect(alizeStaking.connect(alice).fundRewardReserve(0n)).to.be.revertedWithCustomError(alizeStaking, "ZeroAmountNotAllowed");
    await treasury.connect(adminMultisig).fundRewardReserve(alice.address, 200n * 10n ** 18n);
    await alize.connect(alice).approve(await alizeStaking.getAddress(), 200n * 10n ** 18n);
    await expect(alizeStaking.connect(alice).fundRewardReserve(10n * 10n ** 18n)).to.emit(alizeStaking, "RewardReserveFunded");

    // configureRewardRate duration == 0
    await expect(alizeStaking.connect(adminMultisig).configureRewardRate(1n, 0)).to.be.revertedWithCustomError(alizeStaking, "InvalidRewardRate");

    // stake / stakeFrom / unstake / claimRewards zero guards & early return
    await expect(alizeStaking.connect(alice).stake(0n)).to.be.revertedWithCustomError(alizeStaking, "ZeroAmountNotAllowed");
    await expect(alizeStaking.connect(alice).stakeFrom(ethers.ZeroAddress, 10n)).to.be.revertedWithCustomError(alizeStaking, "ZeroAddressNotAllowed");
    await expect(alizeStaking.connect(alice).unstake(0n, alice.address)).to.be.revertedWithCustomError(alizeStaking, "ZeroAmountNotAllowed");
    await expect(alizeStaking.connect(alice).unstake(1n, ethers.ZeroAddress)).to.be.revertedWithCustomError(alizeStaking, "ZeroAddressNotAllowed");
    await expect(alizeStaking.connect(alice).claimRewards(ethers.ZeroAddress)).to.be.revertedWithCustomError(alizeStaking, "ZeroAddressNotAllowed");
    await alizeStaking.connect(alice).claimRewards(alice.address); // reward == 0 early return

    // Unregistered member stake (exercises _memberLocation empty GeoLocation fallback & isEligibleForVote false)
    expect(await alizeStaking.isEligibleForVote(alice.address)).to.equal(false);
    await alizeStaking.connect(alice).stake(5n * 10n ** 18n);

    // Register alice (MEMBER), bob (EXHIBITION_VENUE), carol (INSTITUTIONAL_OPERATOR -> non couponTarget)
    await registerTestMember(ethers, ctx, alice, { memberType: MemberType.MEMBER });
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.EXHIBITION_VENUE });
    await registerTestMember(ethers, ctx, carol, { memberType: MemberType.INSTITUTIONAL_OPERATOR });

    // Admin setters & views
    await expect(alizeStaking.connect(adminMultisig).setMinSoutienAmount(15n * 10n ** 18n)).to.emit(alizeStaking, "MinSoutienAmountUpdated");
    await expect(alizeStaking.connect(adminMultisig).setSoutienLockPeriod(100)).to.emit(alizeStaking, "SoutienLockPeriodUpdated");
    expect(await alizeStaking.minStakeForVote(MemberType.MEMBER)).to.be.greaterThanOrEqual(0n);
    expect(await alizeStaking.minSoutiensForCompensation()).to.equal(3n);
    expect(await alizeStaking.compensationPeriod()).to.equal(540n * 24n * 3600n);

    // collectivelyBoost guards (grant REGISTRY_ROLE temporarily to adminMultisig)
    await alizeStaking.connect(adminMultisig).grantRole(roles.REGISTRY_ROLE, adminMultisig.address);
    await expect(alizeStaking.connect(adminMultisig).collectivelyBoost(ethers.ZeroAddress, bob.address, 1n, 5000)).to.be.revertedWithCustomError(alizeStaking, "InvalidSoutienBeneficiary");
    await expect(alizeStaking.connect(adminMultisig).collectivelyBoost(bob.address, bob.address, 1n, 5000)).to.be.revertedWithCustomError(alizeStaking, "InvalidSoutienBeneficiary");
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(bob.address, false);
    await expect(alizeStaking.connect(adminMultisig).collectivelyBoost(alice.address, bob.address, 1n, 5000)).to.be.revertedWithCustomError(alizeStaking, "InvalidSoutienBeneficiary");
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(bob.address, true);
    await expect(alizeStaking.connect(adminMultisig).collectivelyBoost(alice.address, carol.address, 1n, 5000)).to.be.revertedWithCustomError(alizeStaking, "MemberTypeNotCouponTarget");
    await expect(alizeStaking.connect(adminMultisig).collectivelyBoost(alice.address, bob.address, 0n, 5000)).to.be.revertedWithCustomError(alizeStaking, "ZeroAmountNotAllowed");
    await expect(alizeStaking.connect(adminMultisig).collectivelyBoost(alice.address, bob.address, 1n, 10001)).to.be.revertedWithCustomError(alizeStaking, "InvalidDonationShareBps");

    // couponBoost guards (unauthorized + grant COUPON_ROLE temporarily to adminMultisig)
    await expect(alizeStaking.connect(alice).couponBoost(alice.address, bob.address, 1n, 10000)).to.be.revertedWithCustomError(alizeStaking, "UnauthorizedCaller");
    await alizeStaking.connect(adminMultisig).grantRole(roles.COUPON_ROLE, adminMultisig.address);
    await expect(alizeStaking.connect(adminMultisig).couponBoost(ethers.ZeroAddress, bob.address, 1n, 10000)).to.be.revertedWithCustomError(alizeStaking, "InvalidSoutienBeneficiary");
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(bob.address, false);
    await expect(alizeStaking.connect(adminMultisig).couponBoost(alice.address, bob.address, 1n, 10000)).to.be.revertedWithCustomError(alizeStaking, "InvalidSoutienBeneficiary");
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(bob.address, true);
    await expect(alizeStaking.connect(adminMultisig).couponBoost(alice.address, carol.address, 1n, 10000)).to.be.revertedWithCustomError(alizeStaking, "MemberTypeNotCouponTarget");
    await expect(alizeStaking.connect(adminMultisig).couponBoost(alice.address, bob.address, 0n, 10000)).to.be.revertedWithCustomError(alizeStaking, "ZeroAmountNotAllowed");
    await expect(alizeStaking.connect(adminMultisig).couponBoost(alice.address, bob.address, 1n, 10001)).to.be.revertedWithCustomError(alizeStaking, "InvalidDonationShareBps");

    // stakeCampaignReserve & releaseCampaignReserve guards + getCampaignReserveLock
    await expect(alizeStaking.connect(adminMultisig).stakeCampaignReserve(1n, 0n)).to.be.revertedWithCustomError(alizeStaking, "ZeroAmountNotAllowed");
    await treasury.connect(adminMultisig).fundRewardReserve(adminMultisig.address, 20n * 10n ** 18n);
    await alize.connect(adminMultisig).approve(await alizeStaking.getAddress(), 20n * 10n ** 18n);
    await alizeStaking.connect(adminMultisig).stakeCampaignReserve(1n, 20n * 10n ** 18n);
    const lockData = await alizeStaking.getCampaignReserveLock(1n, 0n);
    expect(lockData.amount).to.equal(20n * 10n ** 18n);

    await expect(alizeStaking.connect(alice).releaseMaturedCampaignReserve(1n, 0n, alice.address)).to.be.revertedWithCustomError(alizeStaking, "UnauthorizedCaller");
    await expect(alizeStaking.connect(adminMultisig).releaseMaturedCampaignReserve(1n, 0n, ethers.ZeroAddress)).to.be.revertedWithCustomError(alizeStaking, "ZeroAddressNotAllowed");
    await expect(alizeStaking.connect(adminMultisig).releaseMaturedCampaignReserve(1n, 99n, adminMultisig.address)).to.be.revertedWithCustomError(alizeStaking, "InsufficientStakedBalance");
    await networkHelpers.time.increase(120);
    await alizeStaking.connect(adminMultisig).releaseMaturedCampaignReserve(1n, 0n, adminMultisig.address);
    await expect(alizeStaking.connect(adminMultisig).releaseMaturedCampaignReserve(1n, 0n, adminMultisig.address)).to.be.revertedWithCustomError(alizeStaking, "ZeroAmountNotAllowed");

    // reclaimSoutien guards + 100% donation maturation clears delegation & decrements soutienCountOf
    await expect(alizeStaking.connect(alice).reclaimSoutien(bob.address, 0n)).to.be.revertedWithCustomError(alizeStaking, "ZeroAmountNotAllowed");
    await expect(alizeStaking.connect(alice).reclaimSoutien(bob.address, 1n)).to.be.revertedWithCustomError(alizeStaking, "InsufficientSoutienBalance");

    await alizeStaking.connect(alice).soutenir(bob.address, 20n * 10n ** 18n, 10000);
    expect(await alizeStaking.soutienCountOf(bob.address)).to.equal(1n);
    await expect(alizeStaking.finalizeDelegation(alice.address, bob.address)).to.be.revertedWithCustomError(alizeStaking, "SoutienStillLocked");
    await expect(alizeStaking.connect(alice).reclaimSoutien(bob.address, 1n)).to.be.revertedWithCustomError(alizeStaking, "SoutienStillLocked");
    await networkHelpers.time.increase(120);
    await alizeStaking.finalizeDelegation(alice.address, bob.address);
    expect(await alizeStaking.soutienCountOf(bob.address)).to.equal(0n);
    await alizeStaking.connect(bob).unstake(1n * 10n ** 18n, bob.address);

    // Fresh staking contract with 0 reward reserve -> availableRewardReserve() returns 0
    const emptyStaking = await StakingFactory.deploy(aAddr, riAddr, mrAddr, adminMultisig.address);
    expect(await emptyStaking.availableRewardReserve()).to.equal(0n);
  });
  });
});
