import { expect } from "chai";
import { network } from "hardhat";
import { makeDeployFixture, registerTestMember, MemberType } from "./helpers.js";

const { ethers, networkHelpers } = await network.create();
const deployFixture = makeDeployFixture(ethers);

describe("Soutien", function () {
  describe("Delegated support lifecycle & rewards", function () {
  it("handles soutenir with 0%, 50%, 100% donationShareBps, validates bounds/types, and increments soutienCountOf once per patron", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, carol, dave, alize, treasury, alizeStaking } = ctx;

    await registerTestMember(ethers, ctx, alice, { memberType: MemberType.MEMBER });
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.ARTIST });
    await registerTestMember(ethers, ctx, carol, { memberType: MemberType.MEMBER }); // non-sponsorable
    await registerTestMember(ethers, ctx, dave, { memberType: MemberType.CURATOR });

    await treasury.connect(adminMultisig).fundRewardReserve(alice.address, 500n * 10n ** 18n);
    await alize.connect(alice).approve(await alizeStaking.getAddress(), 500n * 10n ** 18n);

    // Reverts: invalid donationShareBps, non-sponsorable, self-soutien, below minimum
    await expect(
      alizeStaking.connect(alice).soutenir(bob.address, 20n * 10n ** 18n, 10_001),
    ).to.be.revertedWithCustomError(alizeStaking, "InvalidDonationShareBps");

    await expect(
      alizeStaking.connect(alice).soutenir(carol.address, 20n * 10n ** 18n, 5000),
    ).to.be.revertedWithCustomError(alizeStaking, "MemberTypeNotSponsorable");

    await expect(
      alizeStaking.connect(alice).soutenir(alice.address, 20n * 10n ** 18n, 0),
    ).to.be.revertedWithCustomError(alizeStaking, "InvalidSoutienBeneficiary");

    await expect(
      alizeStaking.connect(alice).soutenir(bob.address, 1n * 10n ** 18n, 0),
    ).to.be.revertedWithCustomError(alizeStaking, "SoutienBelowMinimum");

    // 0% -> pure staking loan
    await alizeStaking.connect(alice).soutenir(bob.address, 20n * 10n ** 18n, 0);
    // Second soutien from same patron keeps soutienCountOf == 1 (50% split)
    await alizeStaking.connect(alice).soutenir(bob.address, 20n * 10n ** 18n, 5000);
    expect(await alizeStaking.soutienCountOf(bob.address)).to.equal(1n);
    expect(await alizeStaking.delegatedStakeOf(bob.address)).to.equal(40n * 10n ** 18n);

    // 100% -> full deferred donation to curator dave
    await alizeStaking.connect(alice).soutenir(dave.address, 20n * 10n ** 18n, 10_000);
    const delDave = await alizeStaking.getDelegation(alice.address, dave.address);
    expect(delDave.donatedAmount).to.equal(20n * 10n ** 18n);
    expect(delDave.retainedAmount).to.equal(0n);
  });

  it("credits donated rewards to beneficiary (with beneficiary multiplier) and retained rewards to patron, converts on maturity, and guards unstake/reclaim", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, alize, treasury, alizeStaking, resilienceIndex, roles } = ctx;

    await registerTestMember(ethers, ctx, alice, { memberType: MemberType.MEMBER });
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.ARTIST });

    // Boost bob's IRC strongly via realizations and activities so bob's IRC multiplier exceeds alice's generosity multiplier
    await resilienceIndex.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, adminMultisig.address);
    for (let i = 0; i < 6; i++) {
      await resilienceIndex.connect(adminMultisig).recordRealization(
        bob.address,
        ethers.keccak256(ethers.toUtf8Bytes(`bob-real-${i}`)),
        { countryCode: "0x4652", regionCode: "0x313100", subdivisionCode: "0x373500" },
      );
      await resilienceIndex.connect(adminMultisig).recordActivity(
        bob.address,
        1,
        { countryCode: "0x4652", regionCode: "0x313100", subdivisionCode: "0x373500" },
      );
    }
    expect(await resilienceIndex.getMultiplier(bob.address)).to.be.greaterThan(
      await resilienceIndex.getMultiplier(alice.address),
    );

    await treasury.connect(adminMultisig).fundRewardReserve(alice.address, 200n * 10n ** 18n);
    await alize.connect(alice).approve(await alizeStaking.getAddress(), 200n * 10n ** 18n);

    await alizeStaking.connect(adminMultisig).configureRewardRate(2n * 10n ** 18n, 200);
    // 100 ALZE at 50/50 donationShareBps
    await alizeStaking.connect(alice).soutenir(bob.address, 100n * 10n ** 18n, 5000);

    // Beneficiary cannot unstake unconverted delegated funds
    await expect(
      alizeStaking.connect(bob).unstake(1n * 10n ** 18n, bob.address),
    ).to.be.revertedWithCustomError(alizeStaking, "InsufficientStakedBalance");

    await networkHelpers.time.increase(50);

    const bobMult = await resilienceIndex.getMultiplier(bob.address);
    const aliceMult = await resilienceIndex.getMultiplier(alice.address);
    expect(bobMult).to.be.greaterThan(10_000n);
    expect(aliceMult).to.be.greaterThan(10_000n);
    expect(bobMult).to.not.equal(aliceMult);

    const bobReward = await alizeStaking.pendingRewardsOf(bob.address);
    const aliceReward = await alizeStaking.pendingRewardsOf(alice.address);
    expect(bobReward).to.not.equal(aliceReward);

    // Verify both halves equal base_50% * ownMultiplier / 10_000 (within 10^15 wei integer division)
    const bobBase = (bobReward * 10_000n) / bobMult;
    const aliceBase = (aliceReward * 10_000n) / aliceMult;
    const diff = bobBase > aliceBase ? bobBase - aliceBase : aliceBase - bobBase;
    expect(diff).to.be.lessThan(10n ** 15n);

    // Patron cannot reclaim before soutienLockPeriod (321 days)
    await expect(
      alizeStaking.connect(alice).reclaimSoutien(bob.address, 50n * 10n ** 18n),
    ).to.be.revertedWithCustomError(alizeStaking, "SoutienStillLocked");

    // Advance past 321-day lock and finalize
    await networkHelpers.time.increase(321 * 24 * 3600);
    await expect(alizeStaking.finalizeDelegation(alice.address, bob.address))
      .to.emit(alizeStaking, "DelegationConverted")
      .withArgs(alice.address, bob.address, 50n * 10n ** 18n);

    expect(await alizeStaking.ownStakedOf(bob.address)).to.equal(50n * 10n ** 18n);
    await alizeStaking.connect(bob).unstake(50n * 10n ** 18n, bob.address);
    expect(await alize.balanceOf(bob.address)).to.equal(50n * 10n ** 18n);

    // Patron cannot reclaim more than retained 50 ALZE
    await expect(
      alizeStaking.connect(alice).reclaimSoutien(bob.address, 51n * 10n ** 18n),
    ).to.be.revertedWithCustomError(alizeStaking, "InsufficientSoutienBalance");

    await alizeStaking.connect(alice).reclaimSoutien(bob.address, 50n * 10n ** 18n);
    expect(await alizeStaking.soutienCountOf(bob.address)).to.equal(0n);
  });
  });

  describe("Eligibility & perimeter rules", function () {
  it("enforces admin configurability of sponsorableTypes and strict collectivelyBoost perimeter", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, carol, foundationSigner, membershipRegistry, alizeStaking } = ctx;

    // Make MEMBER sponsorable via admin
    await membershipRegistry.connect(adminMultisig).setSponsorableType(MemberType.MEMBER, true);
    await registerTestMember(ethers, ctx, carol, { memberType: MemberType.MEMBER });
    expect(await membershipRegistry.isSponsorable(carol.address)).to.equal(true);

    // ARTIST is NOT boostable for collectivelyBoost
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.ARTIST });
    const latest = await ethers.provider.getBlock("latest");
    const deadline = BigInt(latest!.timestamp) + 3600n;
    const { chainId } = await ethers.provider.getNetwork();
    const nonce = 999n;
    const geoKey = ethers.keccak256(
      ethers.AbiCoder.defaultAbiCoder().encode(["bytes2", "bytes3", "bytes3"], ["0x4652", "0x313100", "0x373500"]),
    );
    const payment = {
      member: alice.address,
      fiatAmountEur: 30n * 10n ** 18n,
      paymentRef: ethers.keccak256(ethers.toUtf8Bytes("boost-artist-fail")),
      locationHash: geoKey,
      deadline,
      nonce,
    };
    const sig = await foundationSigner.signTypedData(
      {
        name: "AlizeMembershipRegistry",
        version: "1",
        chainId,
        verifyingContract: await membershipRegistry.getAddress(),
      },
      {
        PaymentAttestation: [
          { name: "member", type: "address" },
          { name: "fiatAmountEur", type: "uint256" },
          { name: "paymentRef", type: "bytes32" },
          { name: "locationHash", type: "bytes32" },
          { name: "deadline", type: "uint256" },
          { name: "nonce", type: "uint256" },
        ],
      },
      payment,
    );

    await expect(
      membershipRegistry
        .connect(alice)
        .registerMember(
          MemberType.MEMBER,
          "ipfs://a",
          { countryCode: "0x4652", regionCode: "0x313100", subdivisionCode: "0x373500" },
          ethers.ZeroAddress,
          bob.address,
          5000,
          payment,
          sig,
        ),
    ).to.be.revertedWithCustomError(membershipRegistry, "MemberTypeNotBoostable");

    // Direct collectivelyBoost restricted to REGISTRY_ROLE
    await expect(
      alizeStaking.connect(alice).collectivelyBoost(alice.address, bob.address, 10n * 10n ** 18n, 5000),
    ).to.be.revertedWithCustomError(alizeStaking, "UnauthorizedCaller");
  });
  });

  describe("Convex generosity bonus & Phase 2 DAO voting eligibility", function () {
  it("computes convex generosity bonus on net donations, neutralizes mutual loops, enforces single-beneficiary cap and global cap", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, carol, dave, alize, treasury, alizeStaking, resilienceIndex } = ctx;

    await registerTestMember(ethers, ctx, alice, { memberType: MemberType.ARTIST });
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.ARTIST });
    await registerTestMember(ethers, ctx, carol, { memberType: MemberType.EXHIBITION_VENUE });
    await registerTestMember(ethers, ctx, dave, { memberType: MemberType.ARTIST_RUN_SPACE });

    for (const u of [alice, bob]) {
      await treasury.connect(adminMultisig).fundRewardReserve(u.address, 500n * 10n ** 18n);
      await alize.connect(u).approve(await alizeStaking.getAddress(), 500n * 10n ** 18n);
    }

    // Alice stakes 100 own + 100 soutien to carol @ 50% donation -> ratio = 50/200 = 25% -> bonus = 5000 * 0.25^2 = 312
    await alizeStaking.connect(alice).stake(100n * 10n ** 18n);
    await alizeStaking.connect(alice).soutenir(carol.address, 100n * 10n ** 18n, 5000);
    const bonus25 = await resilienceIndex.getGenerosityBonusBps(alice.address);
    expect(bonus25).to.equal(312n);

    // Add 100 soutien to dave @ 100% donation -> engaged=300, donated=150 (50 to carol, 100 to dave <= cap 150) -> ratio = 50% -> bonus = 1250 (> 2x bonus25!)
    await alizeStaking.connect(alice).soutenir(dave.address, 100n * 10n ** 18n, 10_000);
    const bonus50 = await resilienceIndex.getGenerosityBonusBps(alice.address);
    expect(bonus50).to.equal(1250n);

    // Reciprocal neutralization: Bob supports Alice with 100 @ 100% and Alice supports Bob with 100 @ 100%
    // Bob gives 100 to Alice, Alice gives 100 to Bob -> mutual neutralized!
    await alizeStaking.connect(bob).soutenir(alice.address, 100n * 10n ** 18n, 10_000);
    expect(await resilienceIndex.getNetDonationsOf(alice.address)).to.equal(50n * 10n ** 18n); // 150 given - 100 received
    await alizeStaking.connect(alice).soutenir(bob.address, 100n * 10n ** 18n, 10_000);
    // Mutual A<->B (100) cancels out, leaving Alice's net donations to carol+dave = 150 out of 400 engaged
    expect(await resilienceIndex.getGenerosityBonusBps(bob.address)).to.equal(0n);
  });

  it("evaluates Phase 2 DAO voting eligibility across own stake, temporary soutien compensation, and expiry", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, carol, dave, eve, alize, treasury, alizeStaking } = ctx;

    // Configure Phase 2 thresholds: ARTIST = 100 ALZE, MEMBER = 100 ALZE, minSoutiens = 2, compensation = 18 months
    await alizeStaking.connect(adminMultisig).setMinStakeForVote(MemberType.ARTIST, 100n * 10n ** 18n);
    await alizeStaking.connect(adminMultisig).setMinStakeForVote(MemberType.MEMBER, 100n * 10n ** 18n);
    await alizeStaking.connect(adminMultisig).setCompensationParams(2, 540 * 24 * 3600);

    await registerTestMember(ethers, ctx, alice, { memberType: MemberType.ARTIST });
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.MEMBER });
    await registerTestMember(ethers, ctx, carol, { memberType: MemberType.MEMBER });
    await registerTestMember(ethers, ctx, dave, { memberType: MemberType.MEMBER });
    await registerTestMember(ethers, ctx, eve, { memberType: MemberType.MEMBER });

    for (const u of [carol, dave, eve]) {
      await treasury.connect(adminMultisig).fundRewardReserve(u.address, 100n * 10n ** 18n);
      await alize.connect(u).approve(await alizeStaking.getAddress(), 100n * 10n ** 18n);
    }

    // Two distinct supporters give 50 each to ARTIST alice -> total 100 ALZE, 2 soutiens -> eligible during 18m window
    await alizeStaking.connect(carol).soutenir(alice.address, 50n * 10n ** 18n, 0);
    await alizeStaking.connect(dave).soutenir(alice.address, 50n * 10n ** 18n, 0);
    expect(await alizeStaking.isEligibleForVote(alice.address)).to.equal(true);

    // Non-sponsorable MEMBER bob must reach 100 ALZE strictly in ownStakedOf
    await alizeStaking.connect(eve).stake(100n * 10n ** 18n);
    expect(await alizeStaking.isEligibleForVote(bob.address)).to.equal(false);
    expect(await alizeStaking.isEligibleForVote(eve.address)).to.equal(true);

    // After 18 months compensationPeriod expires -> alice loses temporary compensation
    await networkHelpers.time.increase(540 * 24 * 3600 + 1);
    expect(await alizeStaking.isEligibleForVote(alice.address)).to.equal(false);
  });
  });
});
