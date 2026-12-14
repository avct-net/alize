import { expect } from "chai";
import { network } from "hardhat";
import {
  makeDeployFixture,
  registerTestMember,
  signAccessRequest,
  makeGeoLocation,
  nextNonce,
  MemberType,
} from "./helpers.js";

const { ethers, networkHelpers } = await network.create();
const deployFixture = makeDeployFixture(ethers);

describe("ResilienceAndImpact", function () {
  describe("Recorder access control", function () {
  it("restricts all write functions to RECORDER_ROLE with UnauthorizedCaller revert", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { alice, bob, resilienceIndex } = ctx;
    const loc = makeGeoLocation("FR", "75");

    await expect(
      resilienceIndex.connect(alice).onMemberActivated(bob.address, MemberType.ARTIST, ethers.ZeroAddress, loc),
    ).to.be.revertedWithCustomError(resilienceIndex, "UnauthorizedCaller");

    await expect(
      resilienceIndex.connect(alice).onMemberLocationChanged(bob.address, loc, loc),
    ).to.be.revertedWithCustomError(resilienceIndex, "UnauthorizedCaller");

    await expect(
      resilienceIndex.connect(alice).recordActivity(bob.address, 1, loc),
    ).to.be.revertedWithCustomError(resilienceIndex, "UnauthorizedCaller");

    await expect(
      resilienceIndex.connect(alice).recordRealization(bob.address, ethers.keccak256(ethers.toUtf8Bytes("r1")), loc),
    ).to.be.revertedWithCustomError(resilienceIndex, "UnauthorizedCaller");

    await expect(
      resilienceIndex.connect(alice).recordEngagement(bob.address, 100n, 1, loc),
    ).to.be.revertedWithCustomError(resilienceIndex, "UnauthorizedCaller");

    await expect(
      resilienceIndex.connect(alice).recordDonation(alice.address, bob.address, 10n, 20n, loc, loc),
    ).to.be.revertedWithCustomError(resilienceIndex, "UnauthorizedCaller");

    await expect(
      resilienceIndex.connect(alice).recordCouponSupport(bob.address, ethers.ZeroHash, 10n, 0, loc),
    ).to.be.revertedWithCustomError(resilienceIndex, "UnauthorizedCaller");

    await expect(
      resilienceIndex.connect(alice).recordContribution(alice.address, ethers.ZeroHash, 10n, 1, loc),
    ).to.be.revertedWithCustomError(resilienceIndex, "UnauthorizedCaller");
  });
  });

  describe("IRC & ICE scoring separation", function () {
  it("initializes pending score at 5,000 BPS, transitions pending -> counted on first activity, and keeps IRC and ICE strictly separated", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, carol, resilienceIndex, actionValidator, roles } = ctx;

    const { cardId } = await registerTestMember(ethers, ctx, alice, { memberType: MemberType.ARTIST });
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.EXHIBITION_VENUE });

    expect(await resilienceIndex.getIrcScore(alice.address)).to.equal(5_000n);
    expect(await resilienceIndex.getScore(alice.address)).to.equal(5_000n);
    expect(await resilienceIndex.getIceScore(alice.address)).to.equal(5_000n);
    expect(await resilienceIndex.isCountedMember(alice.address)).to.equal(false);

    // First QR activity promotes alice into diversity counters
    const latest = await ethers.provider.getBlock("latest");
    const req = {
      member: alice.address,
      cardId,
      serviceId: 1n,
      venue: bob.address,
      location: makeGeoLocation("FR", "75"),
      nonce: nextNonce(),
      deadline: BigInt(latest!.timestamp) + 3600n,
    };
    const sig = await signAccessRequest(ethers, await actionValidator.getAddress(), alice, req);
    await actionValidator.connect(bob).validateAction(req, sig);

    expect(await resilienceIndex.isCountedMember(alice.address)).to.equal(true);
    expect(await resilienceIndex.getIrcScore(alice.address)).to.be.greaterThan(5_000n);

    // Grant carol temporary RECORDER_ROLE to verify IRC vs ICE strict separation & financial caps
    await resilienceIndex.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, carol.address);
    const aliceIceBeforeCoupon = await resilienceIndex.getIceScore(alice.address);
    const bobIrcBeforeContrib = await resilienceIndex.getIrcScore(bob.address);

    await resilienceIndex
      .connect(carol)
      .recordCouponSupport(alice.address, ethers.keccak256(ethers.toUtf8Bytes("c-irc")), 10_000n * 10n ** 18n, 0, makeGeoLocation("FR", "75"));
    expect(await resilienceIndex.getIceScore(alice.address)).to.equal(aliceIceBeforeCoupon);

    await resilienceIndex
      .connect(carol)
      .recordContribution(bob.address, ethers.keccak256(ethers.toUtf8Bytes("c-ice")), 1_000_000n * 10n ** 18n, 1, makeGeoLocation("FR", "75"));
    expect(await resilienceIndex.getIrcScore(bob.address)).to.equal(bobIrcBeforeContrib);

    // ICE financial contribution cap: 1M ALZE and 50 ALZE cap identically at iceFinancialCapPerContribution
    const ice1 = await resilienceIndex.getIceScore(bob.address);
    await registerTestMember(ethers, ctx, ctx.dave, { memberType: MemberType.MEMBER });
    await resilienceIndex
      .connect(carol)
      .recordContribution(ctx.dave.address, ethers.keccak256(ethers.toUtf8Bytes("c-ice-2")), 100n * 10n ** 18n, 1, makeGeoLocation("FR", "75"));
    const ice2 = await resilienceIndex.getIceScore(ctx.dave.address);
    expect(ice1).to.equal(ice2);
  });
  });

  describe("Snapshots & Soulbound ImpactCertificate", function () {
  it("seals O(1) snapshots, enforces ContributionMismatch and Soulbound ImpactCertificate", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, funder, alice, bob, alize, treasury, resilienceIndex, impactCertificate } = ctx;

    await treasury.connect(adminMultisig).fundRewardReserve(funder.address, 2_000n * 10n ** 18n);
    await alize.connect(funder).approve(await treasury.getAddress(), 1_500n * 10n ** 18n);
    await treasury.connect(funder).contribute(1_500n * 10n ** 18n);

    // Querying non-existent snapshot reverts InvalidSnapshotId
    await expect(resilienceIndex.getSnapshotMeta(99)).to.be.revertedWithCustomError(
      resilienceIndex,
      "InvalidSnapshotId",
    );

    const tx = await resilienceIndex.connect(adminMultisig).snapshot();
    await expect(tx).to.emit(resilienceIndex, "SnapshotCreated");
    const snapId = 1n;

    // Mismatched amount reverts ContributionMismatch
    await expect(
      impactCertificate.connect(adminMultisig).mintCertificate(funder.address, 999n * 10n ** 18n, snapId, "ipfs://cert"),
    ).to.be.revertedWithCustomError(impactCertificate, "ContributionMismatch");

    await expect(
      impactCertificate.connect(adminMultisig).mintCertificate(funder.address, 1_500n * 10n ** 18n, snapId, "ipfs://cert"),
    ).to.emit(impactCertificate, "ImpactCertificateMinted");

    const cert = await impactCertificate.getCertificate(1n);
    expect(cert.funder).to.equal(funder.address);
    expect(cert.contributionAmount).to.equal(1_500n * 10n ** 18n);
    expect(cert.snapshotId).to.equal(snapId);

    // Soulbound check
    await expect(
      impactCertificate.connect(funder).transferFrom(funder.address, alice.address, 1n),
    ).to.be.revertedWithCustomError(impactCertificate, "SoulboundTokenNonTransferable");

    // Non-moderator cannot mint
    await expect(
      impactCertificate.connect(bob).mintCertificate(funder.address, 100n, snapId, "ipfs://x"),
    ).to.be.revertedWithCustomError(impactCertificate, "AccessControlUnauthorizedAccount");

    // Constructor zero-address guards, zero funder, missing certificate, tokenURI, and supportsInterface
    const CertFactory = await ethers.getContractFactory("ImpactCertificate");
    await expect(
      CertFactory.deploy(ethers.ZeroAddress, await treasury.getAddress(), adminMultisig.address),
    ).to.be.revertedWithCustomError(CertFactory, "ZeroAddressNotAllowed");
    await expect(
      CertFactory.deploy(await resilienceIndex.getAddress(), ethers.ZeroAddress, adminMultisig.address),
    ).to.be.revertedWithCustomError(CertFactory, "ZeroAddressNotAllowed");
    await expect(
      CertFactory.deploy(await resilienceIndex.getAddress(), await treasury.getAddress(), ethers.ZeroAddress),
    ).to.be.revertedWithCustomError(CertFactory, "ZeroAddressNotAllowed");

    await expect(
      impactCertificate.connect(adminMultisig).mintCertificate(ethers.ZeroAddress, 100n, snapId, "ipfs://zero"),
    ).to.be.revertedWithCustomError(impactCertificate, "ZeroAddressNotAllowed");
    await expect(impactCertificate.getCertificate(999n)).to.be.revertedWithCustomError(
      impactCertificate,
      "InvalidCardId",
    );
    expect(await impactCertificate.tokenURI(1n)).to.equal("ipfs://cert");
    expect(await impactCertificate.supportsInterface("0x80ac58cd")).to.equal(true);
  });

  it("covers ResilienceIndex guards, legacy coupon reversals, parameter setters, snapshot/global views, and generosity caps", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, carol, resilienceIndex, roles } = ctx;

    // Constructor zero-address guard
    const RIFactory = await ethers.getContractFactory("ResilienceIndex");
    await expect(RIFactory.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(RIFactory, "ZeroAddressNotAllowed");

    // Unregistered scores default to 5,000 BPS & global pillar views
    expect(await resilienceIndex.getIrcScore(alice.address)).to.equal(5_000n);
    expect(await resilienceIndex.getIceScore(alice.address)).to.equal(5_000n);
    expect((await resilienceIndex.getGlobalIrcPillars()).length).to.equal(6);
    expect((await resilienceIndex.getGlobalIcePillars()).length).to.equal(4);

    // Unauthorized snapshot & setCampaignManager + zero address guard
    await expect(resilienceIndex.connect(alice).snapshot()).to.be.revertedWithCustomError(resilienceIndex, "UnauthorizedCaller");
    await expect(resilienceIndex.connect(alice).setCampaignManager(bob.address)).to.be.revertedWithCustomError(resilienceIndex, "UnauthorizedCaller");
    await expect(resilienceIndex.connect(adminMultisig).setCampaignManager(ethers.ZeroAddress)).to.be.revertedWithCustomError(resilienceIndex, "ZeroAddressNotAllowed");

    // Invalid pillar weights & generosity/caps setters
    await expect(resilienceIndex.connect(adminMultisig).setIrcPillarWeights([1000, 1000, 1000, 1000, 1000, 1000])).to.be.revertedWithCustomError(resilienceIndex, "InvalidPillarWeights");
    await expect(resilienceIndex.connect(adminMultisig).setIcePillarWeights([1000, 1000, 1000, 1000])).to.be.revertedWithCustomError(resilienceIndex, "InvalidPillarWeights");
    await expect(resilienceIndex.connect(adminMultisig).setGenerosityParams(5_000n, 4_000, 5_000)).to.emit(resilienceIndex, "GenerosityParamsUpdated");
    await resilienceIndex.connect(adminMultisig).setFinancialCaps(500n, 2_000n, 400n);

    // Grant RECORDER_ROLE to adminMultisig to exercise edge guards & legacy coupon reversals
    await resilienceIndex.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, adminMultisig.address);
    const paris = makeGeoLocation("FR", "75");

    await expect(resilienceIndex.connect(adminMultisig).onMemberActivated(ethers.ZeroAddress, MemberType.MEMBER, ethers.ZeroAddress, paris)).to.be.revertedWithCustomError(resilienceIndex, "ZeroAddressNotAllowed");
    await resilienceIndex.connect(adminMultisig).onMemberLocationChanged(alice.address, paris, paris); // unregistered early return
    await expect(resilienceIndex.connect(adminMultisig).recordCampaignHosting(ethers.ZeroAddress, 1n, ethers.ZeroHash, paris)).to.be.revertedWithCustomError(resilienceIndex, "ZeroAddressNotAllowed");

    await registerTestMember(ethers, ctx, alice, { memberType: MemberType.ARTIST });
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.MEMBER });

    // Legacy coupon support & contribution reversal (unrecorded no-op, valid reversal, double-reversal revert)
    const missingId = ethers.keccak256(ethers.toUtf8Bytes("missing-cpn"));
    await resilienceIndex.connect(adminMultisig).correctCouponSupport(alice.address, missingId, 0n, 0, paris);
    await resilienceIndex.connect(adminMultisig).correctContribution(bob.address, missingId, 0n, 1, paris);
    await resilienceIndex.connect(adminMultisig).correctCampaignCoupon(1n, bob.address, alice.address, missingId, paris, paris);

    const cpnIrcId = ethers.keccak256(ethers.toUtf8Bytes("rev-irc"));
    await resilienceIndex.connect(adminMultisig).recordCouponSupport(alice.address, cpnIrcId, 50n * 10n ** 18n, 1, paris);
    await expect(resilienceIndex.connect(adminMultisig).correctCouponSupport(alice.address, cpnIrcId, 0n, 1, paris)).to.emit(resilienceIndex, "CouponImpactCorrected");
    await expect(resilienceIndex.connect(adminMultisig).correctCouponSupport(alice.address, cpnIrcId, 0n, 1, paris)).to.be.revertedWithCustomError(resilienceIndex, "CouponAlreadyCorrected");

    const cpnIceId = ethers.keccak256(ethers.toUtf8Bytes("rev-ice"));
    await resilienceIndex.connect(adminMultisig).recordContribution(bob.address, cpnIceId, 50n * 10n ** 18n, 1, paris);
    await expect(resilienceIndex.connect(adminMultisig).correctContribution(bob.address, cpnIceId, 0n, 1, paris)).to.emit(resilienceIndex, "CouponImpactCorrected");
    await expect(resilienceIndex.connect(adminMultisig).correctContribution(bob.address, cpnIceId, 0n, 1, paris)).to.be.revertedWithCustomError(resilienceIndex, "CouponAlreadyCorrected");

    // Campaign coupon double reversal guard
    const campCpnId = ethers.keccak256(ethers.toUtf8Bytes("rev-camp"));
    await resilienceIndex.connect(adminMultisig).recordCampaignCoupon(1n, bob.address, alice.address, campCpnId, 50n * 10n ** 18n, paris, paris);
    await resilienceIndex.connect(adminMultisig).correctCampaignCoupon(1n, bob.address, alice.address, campCpnId, paris, paris);
    await expect(resilienceIndex.connect(adminMultisig).correctCampaignCoupon(1n, bob.address, alice.address, campCpnId, paris, paris)).to.be.revertedWithCustomError(resilienceIndex, "CouponAlreadyCorrected");

    // Snapshot views (valid snapshot #1 + missing snapshot #99 reverts)
    await resilienceIndex.connect(adminMultisig).snapshot();
    const fr = "0x4652";
    const idf = "0x313100";
    const dep75 = "0x373500";
    expect(await resilienceIndex.getIceGeoScore(1n, fr, idf, dep75)).to.be.greaterThanOrEqual(0n);
    expect((await resilienceIndex.getIrcRegionPillars(1n, fr, idf)).length).to.equal(6);
    expect((await resilienceIndex.getIceRegionPillars(1n, fr, idf)).length).to.equal(4);

    await expect(resilienceIndex.getIrcGeoPillars(99n, fr, idf, dep75)).to.be.revertedWithCustomError(resilienceIndex, "InvalidSnapshotId");
    await expect(resilienceIndex.getIceGeoPillars(99n, fr, idf, dep75)).to.be.revertedWithCustomError(resilienceIndex, "InvalidSnapshotId");
    await expect(resilienceIndex.getIrcGeoScore(99n, fr, idf, dep75)).to.be.revertedWithCustomError(resilienceIndex, "InvalidSnapshotId");
    await expect(resilienceIndex.getIceGeoScore(99n, fr, idf, dep75)).to.be.revertedWithCustomError(resilienceIndex, "InvalidSnapshotId");
    await expect(resilienceIndex.getIrcRegionPillars(99n, fr, idf)).to.be.revertedWithCustomError(resilienceIndex, "InvalidSnapshotId");
    await expect(resilienceIndex.getIceRegionPillars(99n, fr, idf)).to.be.revertedWithCustomError(resilienceIndex, "InvalidSnapshotId");
    await expect(resilienceIndex.getIrcRegionScore(99n, fr, idf)).to.be.revertedWithCustomError(resilienceIndex, "InvalidSnapshotId");
    await expect(resilienceIndex.getIceRegionScore(99n, fr, idf)).to.be.revertedWithCustomError(resilienceIndex, "InvalidSnapshotId");
    await expect(resilienceIndex.getIrcCountryScore(99n, fr)).to.be.revertedWithCustomError(resilienceIndex, "InvalidSnapshotId");
    await expect(resilienceIndex.getIceCountryScore(99n, fr)).to.be.revertedWithCustomError(resilienceIndex, "InvalidSnapshotId");

    // Generosity bonus cap & single-beneficiary excess cap (recordDonation directly)
    await resilienceIndex.connect(adminMultisig).setGenerosityParams(10_000n, 3_000, 5_000);
    await resilienceIndex.connect(adminMultisig).recordDonation(carol.address, alice.address, 80n * 10n ** 18n, 100n * 10n ** 18n, paris, paris);
    await resilienceIndex.connect(adminMultisig).recordDonation(carol.address, bob.address, 50n * 10n ** 18n, 100n * 10n ** 18n, paris, paris);
    expect(await resilienceIndex.getGenerosityBonusBps(carol.address)).to.be.lessThanOrEqual(3_000n);
  });
  });
});
