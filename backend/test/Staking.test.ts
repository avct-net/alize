import { expect } from "chai";
import { network } from "hardhat";
import { makeDeployFixture, registerTestMember, MemberType } from "./helpers.js";

const { ethers, networkHelpers } = await network.create();
const deployFixture = makeDeployFixture(ethers);

describe("Staking", function () {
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
});
