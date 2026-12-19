import { expect } from "chai";
import { network } from "hardhat";
import {
  CampaignCadence,
  CampaignStatus,
  MemberType,
  makeDeployFixture,
  makeGeoLocation,
  nextNonce,
  registerTestMember,
  signAccessRequest,
  signCouponPaymentAttestation,
} from "./helpers.js";

describe("CampaignManager & Campaign IRC/ICE Integration", function () {
  async function loadCtx() {
    const { ethers, networkHelpers } = await network.create();
    const ctx = await networkHelpers.loadFixture(makeDeployFixture(ethers));
    return { ethers, networkHelpers, ctx };
  }

  describe("Genesis Campaign #1 & DAO governance guard", function () {
  it("injects Genesis Campaign #1 (ACTIVE, endAt=0) at deployment and strictly forbids createCampaign without DAO_ROLE", async function () {
    const { ethers, ctx } = await loadCtx();

    expect(await ctx.campaignManager.activeCampaignId()).to.equal(1n);
    const c1 = await ctx.campaignManager.getCampaign(1n);
    expect(c1.id).to.equal(1n);
    expect(c1.cadence).to.equal(CampaignCadence.GENESIS);
    expect(c1.status).to.equal(CampaignStatus.ACTIVE);
    expect(c1.endAt).to.equal(0n);
    expect(c1.disbursementAuthority).to.equal(ctx.adminMultisig.address);
    expect(c1.tracksCommunityGoal).to.equal(true);
    expect(c1.tracksDaoThresholdGoal).to.equal(true);

    // Neither adminMultisig nor deployer holds DAO_ROLE
    expect(await ctx.campaignManager.hasRole(ctx.roles.DAO_ROLE, ctx.adminMultisig.address)).to.equal(false);
    expect(await ctx.campaignManager.hasRole(ctx.roles.DAO_ROLE, ctx.deployer.address)).to.equal(false);

    const latest = await ethers.provider.getBlock("latest");
    const now = BigInt(latest!.timestamp);
    const params = {
      cadence: CampaignCadence.ANNUAL,
      fundingStartAt: now,
      startAt: now + 30n * 24n * 3600n,
      endAt: now + 395n * 24n * 3600n,
      disbursementAuthority: ctx.adminMultisig.address,
      couponsAllowedWhileActive: true,
      tracksCommunityGoal: true,
      tracksDaoThresholdGoal: false,
      eurTarget: 50_000n * 10n ** 18n,
      metadataURI: "ipfs://campaign-2",
    };

    // Even adminMultisig cannot create Campaign #2 or close Genesis Campaign #1
    await expect(ctx.campaignManager.connect(ctx.adminMultisig).createCampaign(params)).to.be.revertedWithCustomError(
      ctx.campaignManager,
      "AccessControlUnauthorizedAccount",
    );
    await expect(ctx.campaignManager.connect(ctx.adminMultisig).closeCampaign(1n)).to.be.revertedWithCustomError(
      ctx.campaignManager,
      "UnauthorizedCaller",
    );

    // One-shot Phase 2 DAO Timelock handover
    await ctx.campaignManager.connect(ctx.adminMultisig).grantDaoTimelock(ctx.other.address);
    await expect(
      ctx.campaignManager.connect(ctx.adminMultisig).grantDaoTimelock(ctx.eve.address),
    ).to.be.revertedWithCustomError(ctx.campaignManager, "DaoTimelockAlreadyConfigured");

    // Now DAO Timelock can vote & create Campaign #2 in FUNDING status ahead of launch
    await ctx.campaignManager.connect(ctx.other).createCampaign(params);
    const c2 = await ctx.campaignManager.getCampaign(2n);
    expect(c2.status).to.equal(CampaignStatus.FUNDING);
    expect(c2.cadence).to.equal(CampaignCadence.ANNUAL);
  });
  });

  describe("Campaign objectives (ICE & DAO threshold)", function () {
  it("Objective 2.1 & Education: credits ICE pillar 1 on converted referral and workshop/conference/Web3 game hosting", async function () {
    const { ethers, ctx } = await loadCtx();

    // Alice (host/sponsor) registers in FR-75
    await registerTestMember(ethers, ctx, ctx.alice, {
      memberType: MemberType.CULTURAL_MEDIATOR,
      countryCode: "FR",
      subdivisionCode: "75",
    });
    // Bob (referred member) registers with Alice as sponsor
    const { cardId: bobCardId } = await registerTestMember(ethers, ctx, ctx.bob, {
      memberType: MemberType.MEMBER,
      countryCode: "FR",
      subdivisionCode: "75",
      sponsor: ctx.alice.address,
    });

    const aliceIceBeforeActivity = await ctx.resilienceIndex.getIceScore(ctx.alice.address);
    const bobIrcBefore = await ctx.resilienceIndex.getIrcScore(ctx.bob.address);

    // Bob validates his FIRST activity on Campaign #1 Web3 Educational Game (serviceId = 12)
    const latest = await ethers.provider.getBlock("latest");
    const loc = makeGeoLocation("FR", "75");
    const req = {
      member: ctx.bob.address,
      cardId: bobCardId,
      serviceId: 12n,
      venue: ctx.alice.address,
      location: loc,
      nonce: nextNonce(),
      deadline: BigInt(latest!.timestamp) + 3600n,
    };
    const sig = await signAccessRequest(ethers, await ctx.actionValidator.getAddress(), ctx.bob, req);
    await ctx.actionValidator.connect(ctx.bob).validateAction(req, sig);

    // Sponsor Alice gets Objective 2.1 converted-referral credit (ICE pillar 1 + 2) ONLY after Bob's first activity
    const aliceIceAfterReferral = await ctx.resilienceIndex.getIceScore(ctx.alice.address);
    expect(aliceIceAfterReferral).to.be.gt(aliceIceBeforeActivity);
    // Bob gets normal activity + Campaign #1 educational action bonus
    expect(await ctx.resilienceIndex.getIrcScore(ctx.bob.address)).to.be.gt(bobIrcBefore);

    // Alice hosts a Web3 sensitization workshop -> activates ICE pillar 1 (Non-financial contribution)
    const hostingId = ethers.keccak256(ethers.toUtf8Bytes("workshop-web3-paris-1"));
    await ctx.actionValidator.connect(ctx.adminMultisig).recordCampaignHosting(ctx.alice.address, 1n, hostingId, loc);
    expect(await ctx.resilienceIndex.getIceScore(ctx.alice.address)).to.be.gt(aliceIceAfterReferral);

    // Anti-replay on hosting actionId
    await expect(
      ctx.actionValidator.connect(ctx.adminMultisig).recordCampaignHosting(ctx.alice.address, 1n, hostingId, loc),
    ).to.be.revertedWithCustomError(ctx.campaignImpactModule, "CampaignActionAlreadyRecorded");

    const metrics = await ctx.campaignManager.getCampaignMetrics(1n);
    expect(metrics.activatedMembersCount).to.equal(1n);
    expect(metrics.convertedReferralsCount).to.equal(1n);
    expect(metrics.educationActionsCount).to.equal(1n);
    expect(metrics.educationHostingCount).to.equal(1n);

    // Campaign-dedicated ICE pillar 1 (Non-financial contribution) is non-zero in FR-75!
    const geoIcePillars = await ctx.campaignManager.getCampaignIceGeoPillars(
      1n,
      loc.countryCode,
      loc.regionCode,
      loc.subdivisionCode,
    );
    expect(geoIcePillars[1]).to.equal(400n); // 150 (converted referral) + 250 (workshop hosting)
  });

  it("Objective 2.2: credits DAO threshold crossing once per campaign, turns off orientation bonus after threshold, and preserves P0 unstake invariant", async function () {
    const { ethers, ctx } = await loadCtx();

    // Register INSTITUTIONAL_OPERATOR (1,000 ALZE threshold) and EXHIBITION_VENUE (500 ALZE threshold) + patron Carol
    await registerTestMember(ethers, ctx, ctx.alice, {
      memberType: MemberType.INSTITUTIONAL_OPERATOR,
      countryCode: "FR",
      subdivisionCode: "75",
    });
    await registerTestMember(ethers, ctx, ctx.bob, {
      memberType: MemberType.EXHIBITION_VENUE,
      countryCode: "FR",
      subdivisionCode: "30",
    });
    await registerTestMember(ethers, ctx, ctx.carol, {
      memberType: MemberType.MEMBER,
      countryCode: "FR",
      subdivisionCode: "30",
    });

    // Fund Alice, Bob, Carol with ALZE from Treasury (via fundRewardReserve-free transfer using funder/admin? Admin transferred all 50M to Treasury, so grant REGISTRY_ROLE or use fundCampaignAlzeUsage + disburseCampaignAlze!)
    // Actually use Campaign #1 ALZE usage envelope + direct wallet funding to stay 100% realistic
    await ctx.campaignManager.connect(ctx.adminMultisig).fundCampaignAlzeUsage(1n, 5_000n * 10n ** 18n);
    await ctx.campaignManager
      .connect(ctx.adminMultisig)
      .disburseCampaignAlze(1n, ctx.alice.address, ethers.keccak256(ethers.toUtf8Bytes("grant-inst")), 1_500n * 10n ** 18n, false, "ipfs://grant-1");
    await ctx.campaignManager
      .connect(ctx.adminMultisig)
      .disburseCampaignAlze(1n, ctx.bob.address, ethers.keccak256(ethers.toUtf8Bytes("grant-venue")), 600n * 10n ** 18n, false, "ipfs://grant-2");
    await ctx.campaignManager
      .connect(ctx.adminMultisig)
      .disburseCampaignAlze(1n, ctx.carol.address, ethers.keccak256(ethers.toUtf8Bytes("grant-carol")), 200n * 10n ** 18n, false, "ipfs://grant-3");

    const aliceWallet = await ethers.getContractAt("AlizeWallet", await ctx.membershipRegistry.walletOf(ctx.alice.address));
    const bobWallet = await ethers.getContractAt("AlizeWallet", await ctx.membershipRegistry.walletOf(ctx.bob.address));
    const carolWallet = await ethers.getContractAt("AlizeWallet", await ctx.membershipRegistry.walletOf(ctx.carol.address));

    const alzeAddr = await ctx.alize.getAddress();
    const stkAddr = await ctx.alizeStaking.getAddress();

    // Carol supports Bob (EXHIBITION_VENUE) BEFORE Bob reaches 500 ALZE -> orientation bonus applies
    await carolWallet.connect(ctx.carol).send(ctx.carol.address, 100n * 10n ** 18n);
    await ctx.alize.connect(ctx.carol).approve(stkAddr, 100n * 10n ** 18n);

    const carolIceBeforeFirstSupport = await ctx.resilienceIndex.getIceScore(ctx.carol.address);
    await ctx.alizeStaking.connect(ctx.carol).soutenir(ctx.bob.address, 50n * 10n ** 18n, 10_000);
    const carolIceAfterFirstSupport = await ctx.resilienceIndex.getIceScore(ctx.carol.address);
    const deltaUnderThreshold = carolIceAfterFirstSupport - carolIceBeforeFirstSupport;
    expect(deltaUnderThreshold).to.be.gt(0n);

    // Alice (INSTITUTIONAL_OPERATOR) stakes 1,000 ALZE -> crosses Phase 2 DAO vote threshold
    await aliceWallet.connect(ctx.alice).approveSpender(alzeAddr, stkAddr, 1_500n * 10n ** 18n);
    const aliceIrcBeforeThreshold = await ctx.resilienceIndex.getIrcScore(ctx.alice.address);
    await ctx.alizeStaking.connect(ctx.alice).stakeFrom(await aliceWallet.getAddress(), 1_000n * 10n ** 18n);
    expect(await ctx.alizeStaking.isEligibleForVote(ctx.alice.address)).to.equal(true);
    expect(await ctx.campaignManager.hasReachedDaoThreshold(1n, ctx.alice.address)).to.equal(true);
    expect(await ctx.resilienceIndex.getIrcScore(ctx.alice.address)).to.be.gt(aliceIrcBeforeThreshold);

    // Anti-farm + P0 invariant: Alice unstakes freely, then restakes -> NOT credited a second time
    await ctx.alizeStaking.connect(ctx.alice).unstake(500n * 10n ** 18n, ctx.alice.address);
    await ctx.alize.connect(ctx.alice).approve(stkAddr, 500n * 10n ** 18n);
    await ctx.alizeStaking.connect(ctx.alice).stake(500n * 10n ** 18n);
    expect((await ctx.campaignManager.getCampaignMetrics(1n)).daoReadyStructuresCount).to.equal(1n);

    // Bob (EXHIBITION_VENUE) stakes 500 ALZE -> crosses 500 ALZE threshold
    await bobWallet.connect(ctx.bob).approveSpender(alzeAddr, stkAddr, 600n * 10n ** 18n);
    await ctx.alizeStaking.connect(ctx.bob).stakeFrom(await bobWallet.getAddress(), 500n * 10n ** 18n);
    expect(await ctx.campaignManager.hasReachedDaoThreshold(1n, ctx.bob.address)).to.equal(true);
    expect((await ctx.campaignManager.getCampaignMetrics(1n)).daoReadyStructuresCount).to.equal(2n);

    // Carol supports Bob AGAIN AFTER Bob reached threshold -> orientation bonus is automatically turned OFF
    const carolIceBeforeSecondSupport = await ctx.resilienceIndex.getIceScore(ctx.carol.address);
    await ctx.alizeStaking.connect(ctx.carol).soutenir(ctx.bob.address, 50n * 10n ** 18n, 10_000);
    const carolIceAfterSecondSupport = await ctx.resilienceIndex.getIceScore(ctx.carol.address);
    const deltaAboveThreshold = carolIceAfterSecondSupport - carolIceBeforeSecondSupport;
    expect(deltaAboveThreshold).to.be.lt(deltaUnderThreshold);
  });
  });

  describe("Budget isolation, reporting & closure", function () {
  it("enforces strict per-campaign EUR/ALZE isolation, seals dedicated IRC/ICE campaign report on closure, and settles remainder", async function () {
    const { ethers, ctx } = await loadCtx();
    await registerTestMember(ethers, ctx, ctx.alice, {
      memberType: MemberType.MEMBER,
      countryCode: "FR",
      subdivisionCode: "75",
    });
    await registerTestMember(ethers, ctx, ctx.bob, {
      memberType: MemberType.EXHIBITION_VENUE,
      countryCode: "FR",
      subdivisionCode: "30",
    });

    // Buy a 100 EUR coupon on Campaign #1 -> 80 EUR campaign budget
    const latest = await ethers.provider.getBlock("latest");
    const { attestation, signature } = await signCouponPaymentAttestation(
      ethers,
      await ctx.supportCoupon.getAddress(),
      ctx.foundationSigner,
      {
        buyer: ctx.alice.address,
        fiatAmountEur: 100n * 10n ** 18n,
        paymentRef: ethers.keccak256(ethers.toUtf8Bytes("c1-report-cpn")),
        seriesId: 1n,
        optionalBoostTarget: ctx.bob.address,
        deadline: BigInt(latest!.timestamp) + 3600n,
        nonce: nextNonce(),
      },
    );
    await ctx.supportCoupon.connect(ctx.alice).buyCampaignCoupon(1n, ctx.bob.address, attestation, signature);

    // EUR disbursement within 80 EUR budget succeeds (external provider for Web3 game allowed)
    await ctx.campaignManager
      .connect(ctx.adminMultisig)
      .recordEurDisbursement(
        1n,
        ctx.eve.address,
        ethers.keccak256(ethers.toUtf8Bytes("web3-game-dev")),
        60n * 10n ** 18n,
        true,
        "ipfs://invoice-game-1",
      );
    // Exceeding remaining 20 EUR reverts
    await expect(
      ctx.campaignManager
        .connect(ctx.adminMultisig)
        .recordEurDisbursement(
          1n,
          ctx.eve.address,
          ethers.keccak256(ethers.toUtf8Bytes("web3-game-over")),
          25n * 10n ** 18n,
          true,
          "ipfs://invoice-over",
        ),
    ).to.be.revertedWithCustomError(ctx.campaignManager, "CampaignBudgetInsufficient");

    // Fund 1,000 ALZE usage budget, disburse 200 ALZE to ActionValidator reserve for workshops
    await ctx.campaignManager.connect(ctx.adminMultisig).fundCampaignAlzeUsage(1n, 1_000n * 10n ** 18n);
    const avBalBefore = await ctx.alize.balanceOf(await ctx.actionValidator.getAddress());
    await ctx.campaignManager
      .connect(ctx.adminMultisig)
      .disburseCampaignAlze(
        1n,
        ethers.ZeroAddress,
        ethers.keccak256(ethers.toUtf8Bytes("av-topup-workshops")),
        200n * 10n ** 18n,
        true,
        "ipfs://av-topup",
      );
    expect(await ctx.alize.balanceOf(await ctx.actionValidator.getAddress())).to.equal(avBalBefore + 200n * 10n ** 18n);

    // Handover to Phase 2 DAO Timelock, close Campaign #1 -> seals dedicated IRC/ICE report!
    await ctx.campaignManager.connect(ctx.adminMultisig).grantDaoTimelock(ctx.other.address);
    await ctx.campaignManager.connect(ctx.other).closeCampaign(1n);

    const closedC1 = await ctx.campaignManager.getCampaign(1n);
    expect(closedC1.status).to.equal(CampaignStatus.CLOSED);
    expect(closedC1.endSnapshotId).to.equal(1n);
    expect(await ctx.campaignManager.activeCampaignId()).to.equal(0n);

    const report = await ctx.campaignManager.getCampaignReport(1n);
    expect(report.exists).to.equal(true);
    expect(report.endSnapshotId).to.equal(1n);
    expect(await ctx.campaignManager.getCampaignIrcScore(1n)).to.be.gt(0n);
    expect(await ctx.campaignManager.getCampaignIceScore(1n)).to.be.gt(0n);

    // Territorial dedicated report scores for FR-30 (IRC) and FR-75 (ICE)
    const loc30 = makeGeoLocation("FR", "30");
    const loc75 = makeGeoLocation("FR", "75");
    expect(
      await ctx.campaignManager.getCampaignIrcGeoScore(1n, loc30.countryCode, loc30.regionCode, loc30.subdivisionCode),
    ).to.be.gt(0n);
    expect(
      await ctx.campaignManager.getCampaignIceGeoScore(1n, loc75.countryCode, loc75.regionCode, loc75.subdivisionCode),
    ).to.be.gt(0n);
    expect(await ctx.campaignManager.getCampaignIrcCountryScore(1n, loc30.countryCode)).to.be.gt(0n);

    // Remainder (800 ALZE) rolled over to Campaign #2 voted by DAO
    const now = BigInt((await ethers.provider.getBlock("latest"))!.timestamp);
    await ctx.campaignManager.connect(ctx.other).createCampaign({
      cadence: CampaignCadence.SEMI_ANNUAL,
      fundingStartAt: now,
      startAt: now + 3600n,
      endAt: now + 180n * 24n * 3600n,
      disbursementAuthority: ctx.other.address,
      couponsAllowedWhileActive: true,
      tracksCommunityGoal: false,
      tracksDaoThresholdGoal: false,
      eurTarget: 10_000n * 10n ** 18n,
      metadataURI: "ipfs://campaign-2",
    });
    await ctx.campaignManager.connect(ctx.other).handleCampaignRemainder(1n, 2n, false);
    expect((await ctx.campaignManager.getCampaign(2n)).alzeUsageBudget).to.equal(800n * 10n ** 18n);
  });

  it("covers constructor/timelock guards, activate/close lifecycle, disbursement/remainder paths, and regional/live score views", async function () {
    const { ethers, networkHelpers, ctx } = await loadCtx();
    const { adminMultisig, alice, bob, carol, other, alize, treasury, membershipRegistry, resilienceIndex, actionValidator, campaignManager } = ctx;

    // Constructor zero-address guard
    const CMFactory = await ethers.getContractFactory("CampaignManager");
    await expect(
      CMFactory.deploy(
        ethers.ZeroAddress,
        await treasury.getAddress(),
        await membershipRegistry.getAddress(),
        await resilienceIndex.getAddress(),
        await actionValidator.getAddress(),
        adminMultisig.address,
        "ipfs://g",
      ),
    ).to.be.revertedWithCustomError(CMFactory, "ZeroAddressNotAllowed");

    // grantDaoTimelock zero address
    await expect(campaignManager.connect(adminMultisig).grantDaoTimelock(ethers.ZeroAddress)).to.be.revertedWithCustomError(campaignManager, "ZeroAddressNotAllowed");
    await campaignManager.connect(adminMultisig).grantDaoTimelock(other.address);

    // Authority & lookup edge cases
    expect(await campaignManager.isCampaignAuthority(999n, adminMultisig.address)).to.equal(false);
    expect(await campaignManager.isCampaignAuthority(1n, adminMultisig.address)).to.equal(true);
    expect(await campaignManager.isOpenForCoupons(999n)).to.equal(false);
    await expect(campaignManager.getCampaign(999n)).to.be.revertedWithCustomError(campaignManager, "CampaignNotFound");
    await expect(campaignManager.getCampaignReport(1n)).to.be.revertedWithCustomError(campaignManager, "CampaignNotFound");

    // Live regional/country/geo score views while campaign #1 is still ACTIVE (exercises live weight fallback)
    const fr = "0x4652";
    const idf = "0x313100";
    const paris = "0x373500";
    expect((await campaignManager.getCampaignIrcGeoPillars(1n, fr, idf, paris)).length).to.equal(6);
    expect(await campaignManager.getCampaignIrcRegionScore(1n, fr, idf)).to.be.greaterThanOrEqual(0n);
    expect(await campaignManager.getCampaignIceRegionScore(1n, fr, idf)).to.be.greaterThanOrEqual(0n);
    expect(await campaignManager.getCampaignIceCountryScore(1n, fr)).to.be.greaterThanOrEqual(0n);

    // createCampaign schedule & active guards
    const latest = await ethers.provider.getBlock("latest");
    const now = BigInt(latest!.timestamp);
    const baseParams = {
      cadence: CampaignCadence.ANNUAL,
      fundingStartAt: now,
      startAt: now + 100n,
      endAt: now + 500n,
      disbursementAuthority: adminMultisig.address,
      couponsAllowedWhileActive: false,
      tracksCommunityGoal: true,
      tracksDaoThresholdGoal: false,
      eurTarget: 10_000n * 10n ** 18n,
      metadataURI: "ipfs://c2",
    };
    await expect(campaignManager.connect(other).createCampaign({ ...baseParams, cadence: CampaignCadence.GENESIS })).to.be.revertedWithCustomError(campaignManager, "InvalidCampaignSchedule");
    await expect(campaignManager.connect(other).createCampaign({ ...baseParams, fundingStartAt: now + 200n })).to.be.revertedWithCustomError(campaignManager, "InvalidCampaignSchedule");
    await expect(campaignManager.connect(other).createCampaign({ ...baseParams, endAt: now + 100n })).to.be.revertedWithCustomError(campaignManager, "InvalidCampaignSchedule");
    await expect(campaignManager.connect(other).createCampaign({ ...baseParams, startAt: now })).to.be.revertedWithCustomError(campaignManager, "ActiveCampaignAlreadyExists");

    // Disbursement & label guards on Campaign #1
    await registerTestMember(ethers, ctx, alice, { memberType: MemberType.MEMBER });
    const ref0 = ethers.ZeroHash;
    await expect(campaignManager.connect(alice).setCampaignService(1n, 5n, true)).to.be.revertedWithCustomError(campaignManager, "UnauthorizedCaller");
    await expect(campaignManager.connect(alice).recordEurDisbursement(1n, alice.address, ref0, 1n, false, "m")).to.be.revertedWithCustomError(campaignManager, "UnauthorizedCaller");
    await expect(campaignManager.connect(adminMultisig).recordEurDisbursement(1n, ethers.ZeroAddress, ref0, 1n, false, "m")).to.be.revertedWithCustomError(campaignManager, "ZeroAddressNotAllowed");
    await expect(campaignManager.connect(adminMultisig).recordEurDisbursement(1n, alice.address, ref0, 0n, false, "m")).to.be.revertedWithCustomError(campaignManager, "ZeroAmountNotAllowed");
    await expect(campaignManager.connect(adminMultisig).recordEurDisbursement(1n, bob.address, ref0, 1n, false, "m")).to.be.revertedWithCustomError(campaignManager, "MemberNotActive");

    await expect(campaignManager.connect(alice).fundCampaignAlzeUsage(1n, 1n)).to.be.revertedWithCustomError(campaignManager, "UnauthorizedCaller");
    await expect(campaignManager.connect(adminMultisig).fundCampaignAlzeUsage(1n, 0n)).to.be.revertedWithCustomError(campaignManager, "ZeroAmountNotAllowed");
    await campaignManager.connect(adminMultisig).fundCampaignAlzeUsage(1n, 50n * 10n ** 18n);

    await expect(campaignManager.connect(alice).disburseCampaignAlze(1n, alice.address, ref0, 1n, false, "m")).to.be.revertedWithCustomError(campaignManager, "UnauthorizedCaller");
    await expect(campaignManager.connect(adminMultisig).disburseCampaignAlze(1n, alice.address, ref0, 0n, false, "m")).to.be.revertedWithCustomError(campaignManager, "ZeroAmountNotAllowed");
    await expect(campaignManager.connect(adminMultisig).disburseCampaignAlze(1n, alice.address, ref0, 100n * 10n ** 18n, false, "m")).to.be.revertedWithCustomError(campaignManager, "CampaignBudgetInsufficient");
    await expect(campaignManager.connect(adminMultisig).disburseCampaignAlze(1n, ethers.ZeroAddress, ref0, 1n, false, "m")).to.be.revertedWithCustomError(campaignManager, "ZeroAddressNotAllowed");
    await expect(campaignManager.connect(adminMultisig).disburseCampaignAlze(1n, bob.address, ref0, 1n, false, "m")).to.be.revertedWithCustomError(campaignManager, "MemberNotActive");

    // Create Campaign #2 in FUNDING state while Campaign #1 is ACTIVE
    await campaignManager.connect(other).createCampaign(baseParams);
    await expect(campaignManager.connect(alice).activateCampaign(2n)).to.be.revertedWithCustomError(campaignManager, "UnauthorizedCaller");
    await expect(campaignManager.connect(other).activateCampaign(2n)).to.be.revertedWithCustomError(campaignManager, "ActiveCampaignAlreadyExists");
    await expect(campaignManager.connect(other).activateCampaign(1n)).to.be.revertedWithCustomError(campaignManager, "InvalidCampaignState");

    // Close Campaign #1 -> test closed guards & returnToTreasury remainder
    await campaignManager.connect(other).closeCampaign(1n);
    await expect(campaignManager.connect(other).closeCampaign(1n)).to.be.revertedWithCustomError(campaignManager, "InvalidCampaignState");
    await expect(campaignManager.connect(adminMultisig).setCampaignService(1n, 5n, true)).to.be.revertedWithCustomError(campaignManager, "InvalidCampaignState");
    await expect(campaignManager.connect(adminMultisig).recordEurDisbursement(1n, alice.address, ref0, 1n, true, "m")).to.be.revertedWithCustomError(campaignManager, "InvalidCampaignState");
    await expect(campaignManager.connect(adminMultisig).fundCampaignAlzeUsage(1n, 1n)).to.be.revertedWithCustomError(campaignManager, "InvalidCampaignState");
    await expect(campaignManager.connect(adminMultisig).disburseCampaignAlze(1n, alice.address, ref0, 1n, true, "m")).to.be.revertedWithCustomError(campaignManager, "InvalidCampaignState");
    await expect(campaignManager.connect(other).handleCampaignRemainder(1n, 1n, false)).to.be.revertedWithCustomError(campaignManager, "InvalidCampaignState");

    // Return Campaign #1 remainder to treasury, then second attempt reverts ZeroAmountNotAllowed
    await expect(campaignManager.connect(other).handleCampaignRemainder(1n, 0n, true)).to.emit(campaignManager, "CampaignRemainderSettled");
    await expect(campaignManager.connect(other).handleCampaignRemainder(1n, 0n, true)).to.be.revertedWithCustomError(campaignManager, "ZeroAmountNotAllowed");

    // Activate Campaign #2 (couponsAllowedWhileActive == false -> isOpenForCoupons false), try non-DAO early close, then expire & permissionless close
    await expect(campaignManager.connect(other).activateCampaign(2n)).to.emit(campaignManager, "CampaignActivated");
    expect(await campaignManager.isOpenForCoupons(2n)).to.equal(false);
    await expect(campaignManager.connect(alice).closeCampaign(2n)).to.be.revertedWithCustomError(campaignManager, "UnauthorizedCaller");
    await networkHelpers.time.increase(600);
    await expect(campaignManager.connect(carol).closeCampaign(2n)).to.emit(campaignManager, "CampaignClosed");

    // Create Campaign #3 starting immediately (startsNow == true while activeCampaignId == 0)
    const latest3 = await ethers.provider.getBlock("latest");
    const now3 = BigInt(latest3!.timestamp);
    await expect(
      campaignManager.connect(other).createCampaign({
        ...baseParams,
        fundingStartAt: now3,
        startAt: now3,
        endAt: now3 + 500n,
        metadataURI: "ipfs://c3",
      }),
    ).to.emit(campaignManager, "CampaignActivated");
    expect(await campaignManager.activeCampaignId()).to.equal(3n);
  });
  });

  describe("Permanent Funds (Option A: standalone coupon series outside primary campaigns)", function () {
  it("allows Phase 1 Admin Multisig then exclusively Phase 2 DAO to create/manage permanent funds with strict isolation", async function () {
    const { ethers, ctx } = await loadCtx();
    const {
      adminMultisig,
      foundationSigner,
      alice,
      bob,
      other: daoTimelock,
      campaignManager,
      supportCoupon,
      membershipRegistry,
    } = ctx;

    await registerTestMember(ethers, ctx, alice, { memberType: MemberType.MEMBER });
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.EXHIBITION_VENUE });
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(bob.address, true);

    // Unauthorized caller cannot create a permanent fund
    await expect(
      campaignManager.connect(alice).createPermanentFund(adminMultisig.address, 0n, "ipfs://unauth"),
    ).to.be.revertedWithCustomError(campaignManager, "UnauthorizedCaller");

    // Phase 1 (daoTimelock == address(0)): Admin Multisig creates Permanent Fund #2 ("Aide juridique")
    await expect(
      campaignManager
        .connect(adminMultisig)
        .createPermanentFund(adminMultisig.address, 10_000n * 10n ** 18n, "ipfs://aide-juridique.json"),
    )
      .to.emit(campaignManager, "CampaignCreated")
      .and.to.emit(campaignManager, "CampaignActivated");

    // Primary activeCampaignId MUST remain untouched on Genesis Campaign #1
    expect(await campaignManager.activeCampaignId()).to.equal(1n);
    expect(await campaignManager.totalCampaigns()).to.equal(2n);

    const fund2 = await campaignManager.getCampaign(2n);
    expect(fund2.cadence).to.equal(BigInt(CampaignCadence.PERMANENT_FUND));
    expect(fund2.status).to.equal(BigInt(CampaignStatus.ACTIVE));
    expect(fund2.endAt).to.equal(0n);
    expect(fund2.couponsAllowedWhileActive).to.equal(true);
    expect(fund2.tracksCommunityGoal).to.equal(false);
    expect(fund2.tracksDaoThresholdGoal).to.equal(false);
    expect(await campaignManager.isOpenForCoupons(2n)).to.equal(true);

    // Admin Multisig creates a standalone fixed-price 20 EUR coupon series (#2) on Fund #2
    const twentyEur = 20n * 10n ** 18n;
    await expect(
      supportCoupon
        .connect(adminMultisig)
        .createCouponSeries(2n, twentyEur, twentyEur, 50, "ipfs://coupon-aide-juridique.json"),
    ).to.emit(supportCoupon, "CouponSeriesCreated");

    // Member Alice buys standalone coupon on Fund #2
    const latest = await ethers.provider.getBlock("latest");
    const deadline = BigInt(latest!.timestamp) + 3600n;
    const { attestation, signature } = await signCouponPaymentAttestation(
      ethers,
      await supportCoupon.getAddress(),
      foundationSigner,
      {
        buyer: alice.address,
        seriesId: 2n,
        optionalBoostTarget: bob.address,
        fiatAmountEur: twentyEur,
        paymentRef: ethers.keccak256(ethers.toUtf8Bytes("aide-juridique-buy-1")),
        deadline,
        nonce: nextNonce(),
      },
    );
    await expect(
      supportCoupon.connect(alice).buyCampaignCoupon(2n, bob.address, attestation, signature),
    ).to.emit(supportCoupon, "CampaignCouponPurchased");

    // Strict budget & metric isolation: Fund #2 credited, Campaign #1 completely untouched
    const c1After = await campaignManager.getCampaign(1n);
    const f2After = await campaignManager.getCampaign(2n);
    expect(c1After.eurRaised).to.equal(0n);
    expect((await campaignManager.getCampaignMetrics(1n)).couponsSold).to.equal(0n);
    expect(f2After.eurRaised).to.equal(twentyEur);
    expect(f2After.eurCampaignBudget).to.equal(16n * 10n ** 18n);
    expect((await campaignManager.getCampaignMetrics(2n)).couponsSold).to.equal(1n);

    // Phase 2 handover: grantDaoTimelock automatically revokes Admin Multisig's ability to create/close permanent funds
    await campaignManager.connect(adminMultisig).grantDaoTimelock(daoTimelock.address);

    await expect(
      campaignManager.connect(adminMultisig).createPermanentFund(adminMultisig.address, 0n, "ipfs://blocked"),
    ).to.be.revertedWithCustomError(campaignManager, "UnauthorizedCaller");

    await expect(campaignManager.connect(adminMultisig).closeCampaign(2n)).to.be.revertedWithCustomError(
      campaignManager,
      "UnauthorizedCaller",
    );

    // createCampaign rejects PERMANENT_FUND cadence (must go through createPermanentFund)
    const now = BigInt((await ethers.provider.getBlock("latest"))!.timestamp);
    await expect(
      campaignManager.connect(daoTimelock).createCampaign({
        cadence: CampaignCadence.PERMANENT_FUND,
        fundingStartAt: now,
        startAt: now + 60n,
        endAt: now + 600n,
        disbursementAuthority: daoTimelock.address,
        couponsAllowedWhileActive: true,
        tracksCommunityGoal: false,
        tracksDaoThresholdGoal: false,
        eurTarget: 0n,
        metadataURI: "ipfs://bad-cadence",
      }),
    ).to.be.revertedWithCustomError(campaignManager, "InvalidCampaignSchedule");

    // DAO_ROLE can create Permanent Fund #3, create standalone series on it, and close Fund #2 with sealed audit report
    await expect(
      campaignManager.connect(daoTimelock).createPermanentFund(daoTimelock.address, 0n, "ipfs://fonds-urgence.json"),
    ).to.emit(campaignManager, "CampaignCreated");
    expect(await campaignManager.totalCampaigns()).to.equal(3n);
    expect(await campaignManager.activeCampaignId()).to.equal(1n);

    await expect(
      supportCoupon.connect(daoTimelock).createCouponSeries(3n, twentyEur, 100n * 10n ** 18n, 0, "ipfs://urgence-series.json"),
    ).to.emit(supportCoupon, "CouponSeriesCreated");

    // Closing Permanent Fund #2 seals its dedicated audit report without altering activeCampaignId (#1)
    await expect(campaignManager.connect(daoTimelock).closeCampaign(2n))
      .to.emit(campaignManager, "CampaignReportSealed")
      .and.to.emit(campaignManager, "CampaignClosed");
    expect(await campaignManager.activeCampaignId()).to.equal(1n);
    expect((await campaignManager.getCampaignReport(2n)).exists).to.equal(true);
    expect(await campaignManager.isOpenForCoupons(2n)).to.equal(false);
  });
  });
});
