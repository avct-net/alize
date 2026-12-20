import { expect } from "chai";
import { network } from "hardhat";
import {
  MemberType,
  makeDeployFixture,
  makeGeoLocation,
  nextNonce,
  registerTestMember,
  signAccessRequest,
} from "./helpers.js";

const { ethers, networkHelpers } = await network.create();
const deployFixture = makeDeployFixture(ethers);

const DAY = 24n * 3600n;

describe("ResilienceLifecycleModule v2 (70/30 EMA, 4-State Lifecycle, 65%->99% Tiers & Trajectory)", function () {
  it("stays well below EIP-170 limit and enforces constructor & role guards", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, resilienceIndex, resilienceLifecycle } = ctx;

    const rlmCode = await ethers.provider.getCode(await resilienceLifecycle.getAddress());
    const riCode = await ethers.provider.getCode(await resilienceIndex.getAddress());
    expect((rlmCode.length - 2) / 2).to.be.lessThan(14_000);
    expect((riCode.length - 2) / 2).to.be.lessThan(20_500);

    const Factory = await ethers.getContractFactory("ResilienceLifecycleModule");
    const riAddr = await resilienceIndex.getAddress();
    await expect(Factory.deploy(ethers.ZeroAddress, adminMultisig.address, adminMultisig.address)).to.be.revertedWithCustomError(
      Factory,
      "ZeroAddressNotAllowed",
    );
    await expect(Factory.deploy(riAddr, ethers.ZeroAddress, adminMultisig.address)).to.be.revertedWithCustomError(
      Factory,
      "ZeroAddressNotAllowed",
    );
    await expect(Factory.deploy(riAddr, adminMultisig.address, ethers.ZeroAddress)).to.be.revertedWithCustomError(
      Factory,
      "ZeroAddressNotAllowed",
    );

    await expect(
      resilienceLifecycle.connect(alice).settleMemberPeriod(alice.address, {
        periodActivityBps: 7_000,
        avgEditorialQualityBps: 6_000,
        distinctSupporters: 4,
        localSupportCount: 2,
        daoParticipationMet: false,
      }),
    ).to.be.revertedWithCustomError(resilienceLifecycle, "UnauthorizedCaller");

    await expect(
      resilienceLifecycle.connect(alice).updateEmaConfig(8_000, 2_000, 90n * DAY, 3),
    ).to.be.revertedWithCustomError(resilienceLifecycle, "AccessControlUnauthorizedAccount");
  });

  it("applies 70/30 EMA formula, caps average structures at their tier ceiling, and rewards young exceptional structures via trajectory & visibility", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice: youngVenue, bob: member, resilienceIndex, resilienceLifecycle, actionValidator, membershipRegistry } = ctx;

    await registerTestMember(ethers, ctx, youngVenue, {
      memberType: MemberType.EXHIBITION_VENUE,
      countryCode: "FR",
      subdivisionCode: "48", // Sparse rural department -> Territorial Pioneer!
    });
    const { cardId } = await registerTestMember(ethers, ctx, member, {
      memberType: MemberType.MEMBER,
      countryCode: "FR",
      subdivisionCode: "48",
    });
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(youngVenue.address, true);

    // Trigger 1 verified activity so member is counted & youngVenue has active pillars
    const loc = makeGeoLocation("FR", "48");
    const latest = await ethers.provider.getBlock("latest");
    const req = {
      member: member.address,
      cardId,
      serviceId: 1n,
      venue: youngVenue.address,
      location: loc,
      nonce: nextNonce(),
      deadline: BigInt(latest!.timestamp) + 3600n,
    };
    const sig = await signAccessRequest(ethers, await actionValidator.getAddress(), member, req);
    await actionValidator.connect(member).validateAction(req, sig);

    // Period 1: youngVenue performs brilliantly (9,000 BPS activity)
    // EMA = 70% * 5000 + 30% * 9000 = 3500 + 2700 = 6200
    await resilienceLifecycle.connect(adminMultisig).settleMemberPeriod(youngVenue.address, {
      periodActivityBps: 9_000,
      avgEditorialQualityBps: 8_500,
      distinctSupporters: 12,
      localSupportCount: 0, // 0 local share, but Pioneer equity adapts automatically!
      daoParticipationMet: true,
    });

    const rep1 = await resilienceLifecycle.getInstitutionalReport(youngVenue.address);
    expect(rep1.rawEmaIrcBps).to.equal(6_200n);
    expect(rep1.consolidatedIrcBps).to.equal(6_200n);
    expect(rep1.isTerritorialPioneer).to.equal(true);
    expect(rep1.tierCeilingBps).to.equal(6_500n); // Young (<180d) capped at Tier 0 (65%)
    expect(rep1.nextTierCeilingBps).to.equal(7_500n);
    expect(rep1.nextTierMissingMask & 1n).to.equal(1n); // MASK_LONGEVITY flagged pedagogically!
    expect(rep1.nextTierMissingMask & 8n).to.equal(0n); // MASK_LOCAL_SUPPORT NOT flagged thanks to Pioneer equity!

    // Advance to Period 2 & Period 3 with strong activity -> raw EMA exceeds 65% cap, trajectory becomes STEADY_GROWTH/ACCELERATING
    await resilienceIndex.connect(adminMultisig).snapshot();
    await resilienceLifecycle.connect(adminMultisig).settleMemberPeriod(youngVenue.address, {
      periodActivityBps: 10_000, // 70% * 6200 + 30% * 10000 = 4340 + 3000 = 7340
      avgEditorialQualityBps: 8_500,
      distinctSupporters: 12,
      localSupportCount: 0,
      daoParticipationMet: true,
    });

    const rep2 = await resilienceLifecycle.getInstitutionalReport(youngVenue.address);
    expect(rep2.rawEmaIrcBps).to.equal(7_340n);
    expect(rep2.consolidatedIrcBps).to.equal(6_500n); // Clamped by Tier 0 ceiling (65%)
    // Trajectory = STEADY_GROWTH (2) or ACCELERATING (1), boosting site visibility above 65%!
    expect(rep2.trajectory === 1n || rep2.trajectory === 2n).to.equal(true);
    expect(rep2.visibilityScoreBps).to.be.greaterThan(rep2.consolidatedIrcBps);
  });

  it("enforces cumulative AND continuous maintenance on high tiers (90% -> 99%) and supports DAO rule updates", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice: venue, carol: daoGov, resilienceIndex, resilienceLifecycle, membershipRegistry, roles } = ctx;

    await registerTestMember(ethers, ctx, venue, { memberType: MemberType.EXHIBITION_VENUE });
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(venue.address, true);

    // Boost 5 IRC pillars above baseline so multi-pillar balance is met
    await resilienceIndex.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, adminMultisig.address);
    const loc = makeGeoLocation("FR", "75");
    const g = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["bytes2", "bytes3", "bytes3"], [loc.countryCode, loc.regionCode, loc.subdivisionCode]));
    const r = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["bytes2", "bytes3"], [loc.countryCode, loc.regionCode]));
    const c = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["bytes2"], [loc.countryCode]));
    for (let p = 0; p < 5; p++) {
      await resilienceIndex.connect(adminMultisig).applyPillarSignal(venue.address, true, true, p, 3_500n, g, r, c);
    }

    // Fast-forward 3.2 years (1,170 days) -> eligible up to Tier 4 (92%)
    await networkHelpers.time.increase(1_170n * DAY);

    await resilienceLifecycle.connect(adminMultisig).settleMemberPeriod(venue.address, {
      periodActivityBps: 9_800,
      avgEditorialQualityBps: 7_800,
      distinctSupporters: 18,
      localSupportCount: 5,
      daoParticipationMet: true,
    });

    const repHigh = await resilienceLifecycle.getInstitutionalReport(venue.address);
    expect(repHigh.currentTierIndex).to.equal(4n);
    expect(repHigh.tierCeilingBps).to.equal(9_200n);

    // Next period: venue stops maintaining DAO participation -> Tier 4 (92%) is lost, steps down cleanly to Tier 3 (90%)!
    await resilienceIndex.connect(adminMultisig).snapshot();
    await resilienceLifecycle.connect(adminMultisig).settleMemberPeriod(venue.address, {
      periodActivityBps: 9_800,
      avgEditorialQualityBps: 7_800,
      distinctSupporters: 18,
      localSupportCount: 5,
      daoParticipationMet: false,
    });

    const repMaint = await resilienceLifecycle.getInstitutionalReport(venue.address);
    expect(repMaint.currentTierIndex).to.equal(3n);
    expect(repMaint.tierCeilingBps).to.equal(9_000n);
    expect(repMaint.nextTierMissingMask & 32n).to.equal(32n); // MASK_DAO_PARTICIPATION flagged!

    // DAO_ROLE can adjust EMA weights & tier thresholds live (e.g. post-workshop vote)
    await resilienceLifecycle.connect(adminMultisig).grantRole(roles.DAO_ROLE, daoGov.address);
    await expect(resilienceLifecycle.connect(daoGov).updateEmaConfig(8_000, 2_000, 120n * DAY, 4)).to.emit(
      resilienceLifecycle,
      "EmaConfigUpdated",
    );
    expect((await resilienceLifecycle.getEmaConfig()).historyWeightBps).to.equal(8_000n);
  });

  it("supports bounded TEMPORARY_PAUSE, retroactive ARCHIVED_MEMORY (Cultural Memory), and reversible SUSPENDED_ABUSE penalties", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice: venue, bob: fraudster, resilienceIndex, resilienceLifecycle, membershipRegistry } = ctx;

    await registerTestMember(ethers, ctx, venue, { memberType: MemberType.EXHIBITION_VENUE });
    await registerTestMember(ethers, ctx, fraudster, { memberType: MemberType.ARTIST });
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(venue.address, true);

    // 1. Venue establishes strong score in Period 1
    await resilienceLifecycle.connect(adminMultisig).settleMemberPeriod(venue.address, {
      periodActivityBps: 9_000,
      avgEditorialQualityBps: 7_000,
      distinctSupporters: 5,
      localSupportCount: 2,
      daoParticipationMet: true,
    });
    const scoreActive = (await resilienceLifecycle.getInstitutionalReport(venue.address)).consolidatedIrcBps;
    expect(scoreActive).to.equal(6_200n);

    // 2. Bounded TEMPORARY_PAUSE (60 days): Period 2 settlement with 0 activity causes ZERO decay
    const pauseReason = ethers.keccak256(ethers.toUtf8Bytes("travaux-renovation"));
    await expect(resilienceLifecycle.connect(venue).requestTemporaryPause(venue.address, 200n * DAY, pauseReason)).to.be.revertedWithCustomError(
      resilienceLifecycle,
      "InvalidPauseDuration",
    );
    await expect(resilienceLifecycle.connect(venue).requestTemporaryPause(venue.address, 60n * DAY, pauseReason)).to.emit(
      resilienceLifecycle,
      "MemberPaused",
    );
    await resilienceIndex.connect(adminMultisig).snapshot();
    await resilienceLifecycle.connect(adminMultisig).settleMemberPeriod(venue.address, {
      periodActivityBps: 0,
      avgEditorialQualityBps: 0,
      distinctSupporters: 0,
      localSupportCount: 0,
      daoParticipationMet: false,
    });
    expect((await resilienceLifecycle.getInstitutionalReport(venue.address)).consolidatedIrcBps).to.equal(scoreActive);

    // 3. Venue resumes, then silently closes -> Period 3 hits 0 activity (EMA drops), solidarity moderator archives retroactively!
    await resilienceLifecycle.connect(venue).resumeFromPause(venue.address);
    await resilienceIndex.connect(adminMultisig).snapshot();
    await resilienceLifecycle.connect(adminMultisig).settleMemberPeriod(venue.address, {
      periodActivityBps: 0,
      avgEditorialQualityBps: 7_000,
      distinctSupporters: 5,
      localSupportCount: 2,
      daoParticipationMet: false,
    });
    expect((await resilienceLifecycle.getInstitutionalReport(venue.address)).consolidatedIrcBps).to.be.lessThan(scoreActive);

    // Solidarity archive with useLastActiveScore=true restores & freezes the last active score permanently!
    const closeReason = ethers.keccak256(ethers.toUtf8Bytes("fin-financement-honorable"));
    await expect(
      resilienceLifecycle.connect(adminMultisig).archiveCulturalMemory(venue.address, true, closeReason),
    ).to.emit(resilienceLifecycle, "CulturalMemoryArchived");

    const memRep = await resilienceLifecycle.getInstitutionalReport(venue.address);
    expect(memRep.isCulturalMemory).to.equal(true);
    expect(memRep.consolidatedIrcBps).to.equal(scoreActive); // Memory preserved intact!
    expect(memRep.trajectory).to.equal(6n); // ARCHIVED_MEMORY

    // Subsequent settlements never alter Cultural Memory
    await resilienceIndex.connect(adminMultisig).snapshot();
    await resilienceLifecycle.connect(adminMultisig).settleMemberPeriod(venue.address, {
      periodActivityBps: 0,
      avgEditorialQualityBps: 0,
      distinctSupporters: 0,
      localSupportCount: 0,
      daoParticipationMet: false,
    });
    expect((await resilienceLifecycle.getInstitutionalReport(venue.address)).consolidatedIrcBps).to.equal(scoreActive);

    // 4. Fraudster receives motivated abuse penalty -> real downward penalty on ResilienceIndex & Lifecycle, blocks Cultural Memory
    const ircBeforeAbuse = await resilienceIndex.getIrcScore(fraudster.address);
    const fraudReason = ethers.keccak256(ethers.toUtf8Bytes("fraude-qr-averee"));
    await expect(
      resilienceLifecycle.connect(adminMultisig).applyAbusePenalty(fraudster.address, 3, 1_500, fraudReason),
    ).to.emit(resilienceLifecycle, "AbusePenaltyApplied");

    expect(await resilienceIndex.getIrcScore(fraudster.address)).to.be.lessThan(ircBeforeAbuse);
    const abuseRep = await resilienceLifecycle.getInstitutionalReport(fraudster.address);
    expect(abuseRep.lifecycleState).to.equal(3n); // SUSPENDED_ABUSE
    expect(abuseRep.activeAbusePenalties).to.equal(1n);

    // Fraudster CANNOT claim Cultural Memory status while suspended for abuse
    await expect(
      resilienceLifecycle.connect(fraudster).archiveCulturalMemory(fraudster.address, false, closeReason),
    ).to.be.revertedWithCustomError(resilienceLifecycle, "InvalidLifecycleTransition");

    // Rehabilitation on appeal restores state & pillar points
    const rehabReason = ethers.keccak256(ethers.toUtf8Bytes("appel-gagne"));
    await expect(
      resilienceLifecycle.connect(adminMultisig).rehabilitateMember(fraudster.address, 0n, true, rehabReason),
    ).to.emit(resilienceLifecycle, "MemberRehabilitated");

    expect(await resilienceIndex.getIrcScore(fraudster.address)).to.equal(ircBeforeAbuse);
    expect((await resilienceLifecycle.getInstitutionalReport(fraudster.address)).lifecycleState).to.equal(0n); // ACTIVE
  });
});
