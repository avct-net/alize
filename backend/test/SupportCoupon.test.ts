import { expect } from "chai";
import { network } from "hardhat";
import {
  CampaignCadence,
  MemberType,
  makeDeployFixture,
  nextNonce,
  registerTestMember,
  signCouponPaymentAttestation,
} from "./helpers.js";

describe("SupportCoupon (Campaign-Exclusive Model B: 80% EUR / 10% Foundation / 10% Staking 321d)", function () {
  async function loadCtx() {
    const { ethers, networkHelpers } = await network.connect();
    const ctx = await networkHelpers.loadFixture(makeDeployFixture(ethers));
    return { ethers, networkHelpers, ctx };
  }

  async function buyCouponHelper(
    ethers: Awaited<ReturnType<typeof network.connect>>["ethers"],
    ctx: Awaited<ReturnType<ReturnType<typeof makeDeployFixture>>>,
    buyer: Awaited<ReturnType<typeof ethers.getSigners>>[number],
    params: {
      seriesId?: bigint;
      boostTarget?: string;
      fiatAmountEur: bigint;
      tag: string;
    },
  ) {
    const latest = await ethers.provider.getBlock("latest");
    const seriesId = params.seriesId ?? 1n;
    const boostTarget = params.boostTarget ?? ethers.ZeroAddress;
    const { attestation, signature } = await signCouponPaymentAttestation(
      ethers,
      await ctx.supportCoupon.getAddress(),
      ctx.foundationSigner,
      {
        buyer: buyer.address,
        fiatAmountEur: params.fiatAmountEur,
        paymentRef: ethers.keccak256(ethers.toUtf8Bytes(`cpn-${params.tag}`)),
        seriesId,
        optionalBoostTarget: boostTarget,
        deadline: BigInt(latest!.timestamp) + 3600n,
        nonce: nextNonce(),
      },
    );
    const tx = await ctx.supportCoupon
      .connect(buyer)
      .buyCampaignCoupon(seriesId, boostTarget, attestation, signature);
    const receipt = await tx.wait();
    const purchasedEvent = receipt!.logs
      .map((l) => {
        try {
          return ctx.supportCoupon.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      .find((e) => e?.name === "CampaignCouponPurchased");
    return {
      tx,
      couponId: purchasedEvent!.args.couponId as string,
      stakingAlzeAmount: purchasedEvent!.args.stakingAlzeAmount as bigint,
    };
  }

  it("initializes Campaign #1 with a single open coupon series (5 EUR - 5,000 EUR) and 80/10/10 split", async function () {
    const { ctx } = await loadCtx();

    const s1 = await ctx.supportCoupon.getCouponSeries(1n);
    expect(s1.seriesId).to.equal(1n);
    expect(s1.campaignId).to.equal(1n);
    expect(s1.active).to.equal(true);
    expect(s1.minEur).to.equal(5n * 10n ** 18n);
    expect(s1.maxEur).to.equal(5_000n * 10n ** 18n);
    expect(s1.maxSupply).to.equal(0n);

    const split = await ctx.supportCoupon.campaignSplitConfig();
    expect(split.campaignShareBps).to.equal(8000n);
    expect(split.foundationShareBps).to.equal(1000n);
    expect(split.stakingShareBps).to.equal(1000n);
  });

  it("allows Admin to create additional thematic coupon series on Campaign #1 and enforces supply/amount bounds", async function () {
    const { ethers, ctx } = await loadCtx();
    await registerTestMember(ethers, ctx, ctx.alice, { memberType: MemberType.MEMBER });

    // Non-authority cannot create series
    await expect(
      ctx.supportCoupon
        .connect(ctx.alice)
        .createCouponSeries(1n, 15n * 10n ** 18n, 15n * 10n ** 18n, 1, "ipfs://series-workshop"),
    ).to.be.revertedWithCustomError(ctx.supportCoupon, "UnauthorizedCaller");

    // Admin creates fixed-price limited series (15 EUR, maxSupply = 1)
    await ctx.supportCoupon
      .connect(ctx.adminMultisig)
      .createCouponSeries(1n, 15n * 10n ** 18n, 15n * 10n ** 18n, 1, "ipfs://series-workshop");

    // Wrong amount reverts
    await expect(
      buyCouponHelper(ethers, ctx, ctx.alice, { seriesId: 2n, fiatAmountEur: 20n * 10n ** 18n, tag: "bad-amt" }),
    ).to.be.revertedWithCustomError(ctx.supportCoupon, "CouponAmountOutOfBounds");

    // Valid purchase consumes the 1 slot
    await buyCouponHelper(ethers, ctx, ctx.alice, { seriesId: 2n, fiatAmountEur: 15n * 10n ** 18n, tag: "ok-1" });

    // Second purchase fails with CouponSeriesSoldOut
    await expect(
      buyCouponHelper(ethers, ctx, ctx.alice, { seriesId: 2n, fiatAmountEur: 15n * 10n ** 18n, tag: "soldout" }),
    ).to.be.revertedWithCustomError(ctx.supportCoupon, "CouponSeriesSoldOut");
  });

  it("executes Model B purchase with 10% ALZE boosted (100% donation, 321d lock) toward a boostable structure", async function () {
    const { ethers, ctx } = await loadCtx();
    const { walletAddress: buyerWallet } = await registerTestMember(ethers, ctx, ctx.alice, {
      memberType: MemberType.MEMBER,
      countryCode: "FR",
      subdivisionCode: "75",
    });
    await registerTestMember(ethers, ctx, ctx.bob, {
      memberType: MemberType.EXHIBITION_VENUE,
      countryCode: "FR",
      subdivisionCode: "30",
    });

    const buyerBalBefore = await ctx.alize.balanceOf(ctx.alice.address);
    const buyerWalletBalBefore = await ctx.alize.balanceOf(buyerWallet);
    const buyerIceBefore = await ctx.resilienceIndex.getIceScore(ctx.alice.address);
    const venueIrcBefore = await ctx.resilienceIndex.getIrcScore(ctx.bob.address);

    // 100 EUR coupon -> 80 EUR campaign, 10 EUR Foundation, 10 EUR stability -> ONLY 10 EUR converted to ALZE (40 ALZE at 0.25 EUR)
    const { couponId, stakingAlzeAmount } = await buyCouponHelper(ethers, ctx, ctx.alice, {
      seriesId: 1n,
      boostTarget: ctx.bob.address,
      fiatAmountEur: 100n * 10n ** 18n,
      tag: "boost-venue",
    });

    expect(stakingAlzeAmount).to.equal(40n * 10n ** 18n);

    // Utility token frame: buyer receives ZERO liquid ALZE
    expect(await ctx.alize.balanceOf(ctx.alice.address)).to.equal(buyerBalBefore);
    expect(await ctx.alize.balanceOf(buyerWallet)).to.equal(buyerWalletBalBefore);

    // Model B EUR accounting in CampaignManager
    const camp = await ctx.campaignManager.getCampaign(1n);
    expect(camp.eurRaised).to.equal(100n * 10n ** 18n);
    expect(camp.eurCampaignBudget).to.equal(80n * 10n ** 18n);
    expect(camp.eurFoundationShare).to.equal(10n * 10n ** 18n);
    expect(camp.eurStabilityReserve).to.equal(10n * 10n ** 18n);
    expect(camp.alzeStakedTotal).to.equal(40n * 10n ** 18n);

    // 10% ALZE staked via couponBoost with forced 100% donation (10,000 BPS) -> zero retained share for buyer
    const delegation = await ctx.alizeStaking.getDelegation(ctx.alice.address, ctx.bob.address);
    expect(delegation.donatedAmount).to.equal(40n * 10n ** 18n);
    expect(delegation.retainedAmount).to.equal(0n);
    expect(delegation.lastDonationShareBps).to.equal(10_000n);

    // Separate IRC (venue in FR-30) and ICE (buyer in FR-75)
    expect(await ctx.resilienceIndex.getIceScore(ctx.alice.address)).to.be.gt(buyerIceBefore);
    expect(await ctx.resilienceIndex.getIrcScore(ctx.bob.address)).to.be.gt(venueIrcBefore);

    const geo = await ctx.supportCoupon.getCouponGeoAttribution(couponId);
    expect(geo.iceCountryCode).to.equal("0x4652");
    expect(geo.iceSubdivisionCode).to.equal("0x373500");
    expect(geo.ircSubdivisionCode).to.equal("0x333000");
  });

  it("allows all 8 isCouponTarget cultural profiles (including ARTIST) for 10% boost, rejects INSTITUTIONAL_OPERATOR/MEMBER, and routes default to collective reserve", async function () {
    const { ethers, networkHelpers, ctx } = await loadCtx();
    await registerTestMember(ethers, ctx, ctx.alice, { memberType: MemberType.MEMBER });
    await registerTestMember(ethers, ctx, ctx.bob, { memberType: MemberType.INSTITUTIONAL_OPERATOR });
    await registerTestMember(ethers, ctx, ctx.carol, { memberType: MemberType.ARTIST });
    await registerTestMember(ethers, ctx, ctx.dave, { memberType: MemberType.MEMBER });

    // Non-couponTarget types (INSTITUTIONAL_OPERATOR, MEMBER) are rejected
    await expect(
      buyCouponHelper(ethers, ctx, ctx.alice, {
        boostTarget: ctx.bob.address,
        fiatAmountEur: 50n * 10n ** 18n,
        tag: "reject-inst",
      }),
    ).to.be.revertedWithCustomError(ctx.supportCoupon, "MemberTypeNotCouponTarget");

    await expect(
      buyCouponHelper(ethers, ctx, ctx.alice, {
        boostTarget: ctx.dave.address,
        fiatAmountEur: 50n * 10n ** 18n,
        tag: "reject-member",
      }),
    ).to.be.revertedWithCustomError(ctx.supportCoupon, "MemberTypeNotCouponTarget");

    // Option 2B: ARTIST is accepted for 10% forced-donation staking boost (321d) to grow the community (Objective 2.1)
    await buyCouponHelper(ethers, ctx, ctx.alice, {
      boostTarget: ctx.carol.address,
      fiatAmountEur: 50n * 10n ** 18n,
      tag: "accept-artist",
    });
    const artistDel = await ctx.alizeStaking.getDelegation(ctx.alice.address, ctx.carol.address);
    expect(artistDel.donatedAmount).to.equal(20n * 10n ** 18n);
    expect(artistDel.retainedAmount).to.equal(0n);
    expect(artistDel.lastDonationShareBps).to.equal(10_000n);

    // Default (boostTarget = ZeroAddress) -> 10% ALZE (20 ALZE for 50 EUR) locked 321d in collective campaign reserve
    await buyCouponHelper(ethers, ctx, ctx.alice, {
      boostTarget: ethers.ZeroAddress,
      fiatAmountEur: 50n * 10n ** 18n,
      tag: "collective-reserve",
    });

    expect(await ctx.alizeStaking.campaignReserveStakedOf(1n)).to.equal(20n * 10n ** 18n);
    expect(await ctx.alizeStaking.getCampaignReserveLockCount(1n)).to.equal(1n);

    // Cannot release before 321 days
    await expect(
      ctx.alizeStaking
        .connect(ctx.adminMultisig)
        .releaseMaturedCampaignReserve(1n, 0n, await ctx.treasury.getAddress()),
    ).to.be.revertedWithCustomError(ctx.alizeStaking, "CampaignReserveStillLocked");

    // Advance 321 days -> matured stability tranche can be released back to Treasury
    await networkHelpers.time.increase(321 * 24 * 3600 + 1);
    const treBefore = await ctx.alize.balanceOf(await ctx.treasury.getAddress());
    await ctx.alizeStaking
      .connect(ctx.adminMultisig)
      .releaseMaturedCampaignReserve(1n, 0n, await ctx.treasury.getAddress());
    expect(await ctx.alize.balanceOf(await ctx.treasury.getAddress())).to.equal(treBefore + 20n * 10n ** 18n);
    expect(await ctx.alizeStaking.campaignReserveStakedOf(1n)).to.equal(0n);
  });

  it("restricts split modification strictly to DAO_ROLE, supports pause, and accurately reverses refunded coupons", async function () {
    const { ethers, ctx } = await loadCtx();
    await registerTestMember(ethers, ctx, ctx.alice, { memberType: MemberType.MEMBER });
    await registerTestMember(ethers, ctx, ctx.bob, { memberType: MemberType.EXHIBITION_VENUE });

    // Even adminMultisig cannot alter split without DAO_ROLE
    await expect(
      ctx.supportCoupon
        .connect(ctx.adminMultisig)
        .setCampaignSplitConfig({ campaignShareBps: 7500, foundationShareBps: 1000, stakingShareBps: 1500 }),
    ).to.be.revertedWithCustomError(ctx.supportCoupon, "AccessControlUnauthorizedAccount");

    // Grant DAO_ROLE to Phase 2 Timelock (simulated by ctx.other) and update split
    await ctx.supportCoupon.connect(ctx.adminMultisig).grantRole(ctx.roles.DAO_ROLE, ctx.other.address);
    await ctx.supportCoupon
      .connect(ctx.other)
      .setCampaignSplitConfig({ campaignShareBps: 7500, foundationShareBps: 1000, stakingShareBps: 1500 });
    expect((await ctx.supportCoupon.campaignSplitConfig()).stakingShareBps).to.equal(1500n);

    // Pause blocks new purchases without blocking corrections
    const iceBefore = await ctx.resilienceIndex.getIceScore(ctx.alice.address);
    const ircBefore = await ctx.resilienceIndex.getIrcScore(ctx.bob.address);
    const { couponId } = await buyCouponHelper(ethers, ctx, ctx.alice, {
      boostTarget: ctx.bob.address,
      fiatAmountEur: 100n * 10n ** 18n,
      tag: "to-refund",
    });

    await ctx.supportCoupon.connect(ctx.adminMultisig).pauseCoupons();
    await expect(
      buyCouponHelper(ethers, ctx, ctx.alice, { fiatAmountEur: 20n * 10n ** 18n, tag: "paused" }),
    ).to.be.revertedWithCustomError(ctx.supportCoupon, "SupportCouponsPaused");

    // Refund/correction works while paused and restores exact IRC/ICE + EUR totals
    await ctx.supportCoupon.connect(ctx.adminMultisig).correctCouponImpact(couponId, true);
    expect(await ctx.resilienceIndex.getIceScore(ctx.alice.address)).to.equal(iceBefore);
    expect(await ctx.resilienceIndex.getIrcScore(ctx.bob.address)).to.equal(ircBefore);
    expect((await ctx.campaignManager.getCampaign(1n)).eurRaised).to.equal(0n);

    // Double correction reverts
    await expect(
      ctx.supportCoupon.connect(ctx.adminMultisig).correctCouponImpact(couponId, true),
    ).to.be.revertedWithCustomError(ctx.supportCoupon, "CouponAlreadyCorrected");

    // Verify DAO-voted Campaign #2 accepts coupons during FUNDING phase before startAt
    await ctx.supportCoupon.connect(ctx.adminMultisig).unpauseCoupons();
    await ctx.campaignManager.connect(ctx.adminMultisig).grantDaoTimelock(ctx.other.address);
    const latest = await ethers.provider.getBlock("latest");
    const now = BigInt(latest!.timestamp);
    await ctx.campaignManager.connect(ctx.other).createCampaign({
      cadence: CampaignCadence.SEMI_ANNUAL,
      fundingStartAt: now,
      startAt: now + 60n * 24n * 3600n,
      endAt: now + 240n * 24n * 3600n,
      disbursementAuthority: ctx.other.address,
      couponsAllowedWhileActive: true,
      tracksCommunityGoal: false,
      tracksDaoThresholdGoal: false,
      eurTarget: 20_000n * 10n ** 18n,
      metadataURI: "ipfs://campaign-2",
    });
    await ctx.supportCoupon
      .connect(ctx.other)
      .createCouponSeries(2n, 10n * 10n ** 18n, 1_000n * 10n ** 18n, 0, "ipfs://series-c2");

    await buyCouponHelper(ethers, ctx, ctx.alice, {
      seriesId: 2n,
      fiatAmountEur: 40n * 10n ** 18n,
      tag: "funding-phase-c2",
    });
    expect((await ctx.campaignManager.getCampaign(2n)).eurRaised).to.equal(40n * 10n ** 18n);
  });
});
