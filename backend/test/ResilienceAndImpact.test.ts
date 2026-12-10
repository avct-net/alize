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
  });
});
