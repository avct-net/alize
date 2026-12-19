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
const fullDeployFixture = makeDeployFixture(ethers);

const FLAG_HAS_IMAGE = 1 << 0;
const FLAG_HAS_CAROUSEL = 1 << 1;
const FLAG_CALIBRATED_SUMMARY = 1 << 2;
const FLAG_LONG_CONTENT = 1 << 3;
const FLAG_DATE_RANGE = 1 << 4;
const FLAG_PRACTICAL_INFO = 1 << 5;
const FLAG_MODERATOR_VALIDATED = 1 << 6;

const ALL_AUTHOR_FLAGS =
  FLAG_HAS_IMAGE |
  FLAG_HAS_CAROUSEL |
  FLAG_CALIBRATED_SUMMARY |
  FLAG_LONG_CONTENT |
  FLAG_DATE_RANGE |
  FLAG_PRACTICAL_INFO; // 90% before moderator validation

const STATUS_NONE = 0n;
const STATUS_PUBLISHED = 1n;
const STATUS_ON_HOLD = 2n;
const STATUS_DISABLED = 3n;

async function deployEditorialFixture() {
  const [deployer, adminMultisig, daoTimelock, operator, venue, member1, member2, attacker] =
    await ethers.getSigners();

  const editorialImpact = await ethers.deployContract(
    "EditorialImpactIndex",
    [adminMultisig.address, daoTimelock.address, operator.address],
    deployer,
  );
  await editorialImpact.waitForDeployment();

  return {
    deployer,
    adminMultisig,
    daoTimelock,
    operator,
    venue,
    member1,
    member2,
    attacker,
    editorialImpact,
  };
}

describe("EditorialImpactIndex", function () {
  describe("Deployment, roles & EIP-170 size", function () {
    it("initializes v1 DAO config, roles, and stays well below EIP-170 bytecode limit", async function () {
      const { adminMultisig, daoTimelock, operator, editorialImpact } =
        await networkHelpers.loadFixture(deployEditorialFixture);

      const addr = await editorialImpact.getAddress();
      const deployedCode = await ethers.provider.getCode(addr);
      const byteSize = (deployedCode.length - 2) / 2;
      expect(byteSize).to.be.lessThan(16_000);

      const cfg = await editorialImpact.getConfig();
      expect(cfg.configVersion).to.equal(1n);
      expect(cfg.baseMultiplierBps).to.equal(10_000n);
      expect(cfg.maxBonusMultiplierBps).to.equal(2_500n);
      expect(cfg.qualityWeights.hasImageBps).to.equal(2_000n);
      expect(cfg.qualityWeights.hasCarouselBps).to.equal(1_500n);
      expect(cfg.qualityWeights.hasCalibratedSummaryBps).to.equal(1_500n);
      expect(cfg.qualityWeights.hasLongContentBps).to.equal(2_500n);
      expect(cfg.qualityWeights.hasDateRangeBps).to.equal(1_000n);
      expect(cfg.qualityWeights.hasPracticalInfoBps).to.equal(500n);
      expect(cfg.qualityWeights.moderatorValidatedBps).to.equal(1_000n);
      expect(cfg.subIrcWeights.pointsPerScanBps).to.equal(700n);
      expect(cfg.subIrcWeights.maxScanPointsBps).to.equal(7_000n);
      expect(cfg.subIrcWeights.pointsPerShareBps).to.equal(350n);
      expect(cfg.subIrcWeights.maxSharePointsBps).to.equal(3_000n);
      expect(cfg.visibilityWeights.editorialWeightBps).to.equal(3_500n);
      expect(cfg.visibilityWeights.discoveryWindowDays).to.equal(14n);

      const DEFAULT_ADMIN_ROLE = ethers.ZeroHash;
      const DAO_ROLE = ethers.keccak256(ethers.toUtf8Bytes("DAO_ROLE"));
      const RECORDER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("RECORDER_ROLE"));
      const MODERATOR_ROLE = ethers.keccak256(ethers.toUtf8Bytes("MODERATOR_ROLE"));

      expect(await editorialImpact.hasRole(DEFAULT_ADMIN_ROLE, adminMultisig.address)).to.equal(true);
      expect(await editorialImpact.hasRole(DAO_ROLE, daoTimelock.address)).to.equal(true);
      expect(await editorialImpact.hasRole(RECORDER_ROLE, operator.address)).to.equal(true);
      expect(await editorialImpact.hasRole(MODERATOR_ROLE, operator.address)).to.equal(true);
    });

    it("rejects zero admin or dao governor in constructor", async function () {
      const [deployer, admin] = await ethers.getSigners();
      await expect(
        ethers.deployContract("EditorialImpactIndex", [ethers.ZeroAddress, admin.address, ethers.ZeroAddress], deployer),
      ).to.be.revertedWithCustomError(
        await ethers.getContractFactory("EditorialImpactIndex"),
        "ZeroAddressNotAllowed",
      );
    });
  });

  describe("Anti-editorial-farming & latent multiplier activation", function () {
    it("credits strictly 0 News IRC on publication even at 100% editorial quality", async function () {
      const { operator, venue, editorialImpact } =
        await networkHelpers.loadFixture(deployEditorialFixture);

      const newsId = ethers.keccak256(ethers.toUtf8Bytes("news-cacn-horizons"));
      const contentHash = ethers.keccak256(ethers.toUtf8Bytes("canonical-json-v1"));

      await expect(
        editorialImpact
          .connect(operator)
          .anchorNews(newsId, venue.address, contentHash, ALL_AUTHOR_FLAGS, true),
      )
        .to.emit(editorialImpact, "NewsAnchored")
        .withArgs(
          newsId,
          venue.address,
          contentHash,
          ALL_AUTHOR_FLAGS | FLAG_MODERATOR_VALIDATED,
          12_500n,
          1n,
        );

      const rec = await editorialImpact.getNewsRecord(newsId);
      expect(rec.author).to.equal(venue.address);
      expect(rec.contentHash).to.equal(contentHash);
      expect(rec.status).to.equal(STATUS_PUBLISHED);
      expect(rec.cachedMultiplierBps).to.equal(12_500n);
      expect(rec.cachedSubIrcBps).to.equal(0n);

      const [qualityBps, multiplierBps, subIrcBps, scanPts, sharePts] =
        await editorialImpact.getLiveNewsMetrics(newsId);
      expect(qualityBps).to.equal(10_000n);
      expect(multiplierBps).to.equal(12_500n);
      expect(subIrcBps).to.equal(0n);
      expect(scanPts).to.equal(0n);
      expect(sharePts).to.equal(0n);
    });

    it("unlocks the latent multiplier on unique verified scans and shares, blocking duplicates", async function () {
      const { operator, venue, member1, member2, editorialImpact } =
        await networkHelpers.loadFixture(deployEditorialFixture);

      const richId = ethers.keccak256(ethers.toUtf8Bytes("news-rich"));
      const bareId = ethers.keccak256(ethers.toUtf8Bytes("news-bare"));
      const hash = ethers.keccak256(ethers.toUtf8Bytes("payload"));

      await editorialImpact
        .connect(operator)
        .anchorNews(richId, venue.address, hash, ALL_AUTHOR_FLAGS, true); // 1.25x
      await editorialImpact
        .connect(operator)
        .anchorNews(bareId, venue.address, hash, 0, false); // 1.00x

      const proof1 = ethers.keccak256(ethers.toUtf8Bytes("tx-scan-1"));
      const proof2 = ethers.keccak256(ethers.toUtf8Bytes("tx-scan-2"));

      // Same usage on both: 2 scans + 1 share
      await editorialImpact.connect(operator).recordVerifiedScan(richId, member1.address, proof1);
      await editorialImpact.connect(operator).recordVerifiedScan(richId, member2.address, proof2);
      await editorialImpact.connect(operator).recordVerifiedShare(richId, member1.address);

      await editorialImpact.connect(operator).recordVerifiedScan(bareId, member1.address, proof1);
      await editorialImpact.connect(operator).recordVerifiedScan(bareId, member2.address, proof2);
      await editorialImpact.connect(operator).recordVerifiedShare(bareId, member1.address);

      // Duplicate scan or share by same member must revert
      await expect(
        editorialImpact.connect(operator).recordVerifiedScan(richId, member1.address, proof1),
      ).to.be.revertedWithCustomError(editorialImpact, "AlreadyRecorded");
      await expect(
        editorialImpact.connect(operator).recordVerifiedShare(richId, member1.address),
      ).to.be.revertedWithCustomError(editorialImpact, "AlreadyRecorded");

      const [, richMult, richSubIrc] = await editorialImpact.getLiveNewsMetrics(richId);
      const [, bareMult, bareSubIrc] = await editorialImpact.getLiveNewsMetrics(bareId);

      // Expected raw usage:
      // 2 scans: (1400 * 7000) / (7000 + 1400) = 1167 BPS
      // 1 share: (350 * 3000) / (3000 + 350) = 313 BPS
      // raw = 1480 BPS; bare (1.00x) = 1480; rich (1.25x) = 1850
      expect(bareMult).to.equal(10_000n);
      expect(richMult).to.equal(12_500n);
      expect(bareSubIrc).to.equal(1_480n);
      expect(richSubIrc).to.equal(1_850n);
      expect(richSubIrc).to.be.greaterThan(bareSubIrc);
    });
  });

  describe("Moderation, revisions & revocability", function () {
    it("supports moderator validation, suspension/revocation (zeroing score), and restoration", async function () {
      const { operator, venue, member1, editorialImpact } =
        await networkHelpers.loadFixture(deployEditorialFixture);

      const newsId = ethers.keccak256(ethers.toUtf8Bytes("news-mod-test"));
      const hashV1 = ethers.keccak256(ethers.toUtf8Bytes("v1"));
      const hashV2 = ethers.keccak256(ethers.toUtf8Bytes("v2"));

      // Anchor unvalidated (90% quality => 1.225x => 12,250 BPS)
      await editorialImpact
        .connect(operator)
        .anchorNews(newsId, venue.address, hashV1, ALL_AUTHOR_FLAGS, false);
      await editorialImpact
        .connect(operator)
        .recordVerifiedScan(newsId, member1.address, ethers.ZeroHash);

      const [qBefore, mBefore, sBefore] = await editorialImpact.getLiveNewsMetrics(newsId);
      expect(qBefore).to.equal(9_000n);
      expect(mBefore).to.equal(12_250n);
      expect(sBefore).to.be.greaterThan(0n);

      // Moderator validates -> 100% quality (1.25x)
      await expect(editorialImpact.connect(operator).validateNews(newsId)).to.emit(
        editorialImpact,
        "NewsValidated",
      );
      const [qVal, mVal, sVal] = await editorialImpact.getLiveNewsMetrics(newsId);
      expect(qVal).to.equal(10_000n);
      expect(mVal).to.equal(12_500n);
      expect(sVal).to.be.greaterThan(sBefore);

      // Put ON_HOLD -> immediately revokes multiplier & sub-IRC to 0 and blocks usage
      const reason = ethers.keccak256(ethers.toUtf8Bytes("needs-clarification"));
      await expect(
        editorialImpact.connect(operator).setNewsStatus(newsId, STATUS_ON_HOLD, reason),
      ).to.emit(editorialImpact, "NewsStatusChanged");

      const [qHold, mHold, sHold] = await editorialImpact.getLiveNewsMetrics(newsId);
      expect(qHold).to.equal(0n);
      expect(mHold).to.equal(0n);
      expect(sHold).to.equal(0n);

      await expect(
        editorialImpact.connect(operator).recordVerifiedShare(newsId, member1.address),
      ).to.be.revertedWithCustomError(editorialImpact, "NewsNotPublished");

      // Author revises contentHash -> updates hash and resets validation
      await editorialImpact
        .connect(operator)
        .updateNewsEditorial(newsId, hashV2, ALL_AUTHOR_FLAGS, true);
      expect((await editorialImpact.getNewsRecord(newsId)).contentHash).to.equal(hashV2);

      // Restore to PUBLISHED -> preserves uniqueScanCount and recomputes score
      await editorialImpact
        .connect(operator)
        .setNewsStatus(newsId, STATUS_PUBLISHED, ethers.ZeroHash);
      const [qRestored, mRestored, sRestored] = await editorialImpact.getLiveNewsMetrics(newsId);
      expect(qRestored).to.equal(9_000n);
      expect(mRestored).to.equal(12_250n);
      expect(sRestored).to.equal(sBefore);

      // Disable permanently -> zeroes again
      await editorialImpact
        .connect(operator)
        .setNewsStatus(newsId, STATUS_DISABLED, reason);
      const [, , sDisabled] = await editorialImpact.getLiveNewsMetrics(newsId);
      expect(sDisabled).to.equal(0n);
      expect((await editorialImpact.getNewsRecord(newsId)).status).to.not.equal(STATUS_NONE);
    });
  });

  describe("DAO governance & access control", function () {
    it("allows only DAO_ROLE to update scoring parameters and immediately applies them live", async function () {
      const { daoTimelock, operator, venue, member1, attacker, editorialImpact } =
        await networkHelpers.loadFixture(deployEditorialFixture);

      const newsId = ethers.keccak256(ethers.toUtf8Bytes("news-dao-test"));
      const hash = ethers.keccak256(ethers.toUtf8Bytes("dao-v1"));

      await editorialImpact
        .connect(operator)
        .anchorNews(newsId, venue.address, hash, ALL_AUTHOR_FLAGS, true);
      await editorialImpact
        .connect(operator)
        .recordVerifiedScan(newsId, member1.address, ethers.ZeroHash);

      // Unauthorized caller cannot update DAO parameters or anchor/moderate
      await expect(
        editorialImpact.connect(attacker).updateMultiplierBounds(10_000, 3_000),
      ).to.be.revertedWithCustomError(editorialImpact, "AccessControlUnauthorizedAccount");
      await expect(
        editorialImpact.connect(operator).updateMultiplierBounds(10_000, 3_000),
      ).to.be.revertedWithCustomError(editorialImpact, "AccessControlUnauthorizedAccount");

      // Invalid sums revert
      await expect(
        editorialImpact.connect(daoTimelock).updateQualityWeights({
          hasImageBps: 5_000,
          hasCarouselBps: 5_000,
          hasCalibratedSummaryBps: 1,
          hasLongContentBps: 0,
          hasDateRangeBps: 0,
          hasPracticalInfoBps: 0,
          moderatorValidatedBps: 0,
        }),
      ).to.be.revertedWithCustomError(editorialImpact, "InvalidWeightsSum");

      await expect(
        editorialImpact.connect(daoTimelock).updateSubIrcWeights({
          pointsPerScanBps: 800,
          maxScanPointsBps: 6_000,
          pointsPerShareBps: 400,
          maxSharePointsBps: 3_000, // sum != 10,000
        }),
      ).to.be.revertedWithCustomError(editorialImpact, "InvalidSubIrcWeights");

      // Valid DAO vote: bump max bonus multiplier from +0.25x to +0.50x (1.50x max)
      await expect(
        editorialImpact.connect(daoTimelock).updateMultiplierBounds(10_000, 5_000),
      )
        .to.emit(editorialImpact, "MultiplierBoundsUpdated")
        .withArgs(2n, 10_000n, 5_000n);

      expect(await editorialImpact.configVersion()).to.equal(2n);

      // Live metrics immediately reflect new DAO v2 multiplier (1.50x)
      const [, liveMultV2, liveSubIrcV2] = await editorialImpact.getLiveNewsMetrics(newsId);
      expect(liveMultV2).to.equal(15_000n);
      // 1 scan: (700 * 7000) / (7000 + 700) = 636 BPS * 1.50 = 954 BPS
      expect(liveSubIrcV2).to.equal(954n);

      // Valid DAO visibility weights update -> configVersion 3
      await editorialImpact.connect(daoTimelock).updateVisibilityWeights({
        editorialWeightBps: 4_000,
        freshnessWeightBps: 2_500,
        dynamicsWeightBps: 2_500,
        proximityWeightBps: 1_000,
        discoveryWindowDays: 21,
      });
      const cfg = await editorialImpact.getConfig();
      expect(cfg.configVersion).to.equal(3n);
      expect(cfg.visibilityWeights.editorialWeightBps).to.equal(4_000n);
      expect(cfg.visibilityWeights.discoveryWindowDays).to.equal(21n);
    });
  });

  describe("End-to-end atomic hook: ActionValidator -> EditorialImpactIndex -> ResilienceIndex", function () {
    it("atomically updates News IRC and modulates the publishing structure global IRC via latent multiplier on QR scan & share", async function () {
      const ctx = await networkHelpers.loadFixture(fullDeployFixture);
      const {
        foundationSigner,
        alice: venueRich,
        bob: venueBare,
        carol: member1,
        dave: member2,
        actionValidator,
        editorialImpact,
        resilienceIndex,
      } = ctx;

      const loc = makeGeoLocation("FR", "30");
      await registerTestMember(ethers, ctx, venueRich, {
        memberType: MemberType.EXHIBITION_VENUE,
        countryCode: "FR",
        subdivisionCode: "30",
      });
      await registerTestMember(ethers, ctx, venueBare, {
        memberType: MemberType.EXHIBITION_VENUE,
        countryCode: "FR",
        subdivisionCode: "30",
      });
      const { cardId: card1 } = await registerTestMember(ethers, ctx, member1, {
        memberType: MemberType.MEMBER,
        countryCode: "FR",
        subdivisionCode: "30",
      });
      const { cardId: card2 } = await registerTestMember(ethers, ctx, member2, {
        memberType: MemberType.MEMBER,
        countryCode: "FR",
        subdivisionCode: "30",
      });

      const richIrcBefore = await resilienceIndex.getIrcScore(venueRich.address);
      const bareIrcBefore = await resilienceIndex.getIrcScore(venueBare.address);
      expect(richIrcBefore).to.equal(5_000n);
      expect(bareIrcBefore).to.equal(5_000n);

      // Anchor rich news (100% -> 1.25x) and bare news (0% -> 1.00x)
      const richNewsId = ethers.keccak256(ethers.toUtf8Bytes("news-e2e-rich"));
      const bareNewsId = ethers.keccak256(ethers.toUtf8Bytes("news-e2e-bare"));
      const contentHash = ethers.keccak256(ethers.toUtf8Bytes("canonical-e2e"));

      await editorialImpact
        .connect(foundationSigner)
        .anchorNews(richNewsId, venueRich.address, contentHash, ALL_AUTHOR_FLAGS, true);
      await editorialImpact
        .connect(foundationSigner)
        .anchorNews(bareNewsId, venueBare.address, contentHash, 0, false);

      // Anti-farming invariant: publication alone credits 0 IRC to both news AND structure
      expect(await resilienceIndex.getIrcScore(venueRich.address)).to.equal(richIrcBefore);
      expect(await resilienceIndex.getIrcScore(venueBare.address)).to.equal(bareIrcBefore);

      // Same QR visit (serviceId=1) + same verified share (serviceId=2) on both venues
      const latest = await ethers.provider.getBlock("latest");
      const avAddr = await actionValidator.getAddress();

      const scanRichReq = {
        member: member1.address,
        cardId: card1,
        serviceId: 1n,
        venue: venueRich.address,
        location: loc,
        nonce: nextNonce(),
        deadline: BigInt(latest!.timestamp) + 3600n,
      };
      const scanRichSig = await signAccessRequest(ethers, avAddr, member1, scanRichReq);
      await expect(
        actionValidator.connect(member1).validateNewsAction(scanRichReq, scanRichSig, richNewsId),
      )
        .to.emit(actionValidator, "NewsActionValidated")
        .and.to.emit(actionValidator, "DeferredActionValidated")
        .and.to.emit(resilienceIndex, "DeferredImpactRecorded");

      const scanBareReq = {
        member: member1.address,
        cardId: card1,
        serviceId: 1n,
        venue: venueBare.address,
        location: loc,
        nonce: nextNonce(),
        deadline: BigInt(latest!.timestamp) + 3600n,
      };
      const scanBareSig = await signAccessRequest(ethers, avAddr, member1, scanBareReq);
      await actionValidator.connect(member1).validateNewsAction(scanBareReq, scanBareSig, bareNewsId);

      // Share (serviceId=2) by member2
      const shareRichReq = {
        member: member2.address,
        cardId: card2,
        serviceId: 2n,
        venue: venueRich.address,
        location: loc,
        nonce: nextNonce(),
        deadline: BigInt(latest!.timestamp) + 3600n,
      };
      const shareRichSig = await signAccessRequest(ethers, avAddr, member2, shareRichReq);
      await actionValidator.connect(member2).validateNewsAction(shareRichReq, shareRichSig, richNewsId);

      const shareBareReq = {
        member: member2.address,
        cardId: card2,
        serviceId: 2n,
        venue: venueBare.address,
        location: loc,
        nonce: nextNonce(),
        deadline: BigInt(latest!.timestamp) + 3600n,
      };
      const shareBareSig = await signAccessRequest(ethers, avAddr, member2, shareBareReq);
      await actionValidator.connect(member2).validateNewsAction(shareBareReq, shareBareSig, bareNewsId);

      // Verify News IRC updated directly on-chain by ActionValidator hook
      const [, , richSubIrc] = await editorialImpact.getLiveNewsMetrics(richNewsId);
      const [, , bareSubIrc] = await editorialImpact.getLiveNewsMetrics(bareNewsId);
      expect(richSubIrc).to.be.greaterThan(bareSubIrc);
      expect((await editorialImpact.getNewsRecord(richNewsId)).uniqueScanCount).to.equal(1n);
      expect((await editorialImpact.getNewsRecord(richNewsId)).uniqueShareCount).to.equal(1n);

      // Verify Structure Global IRC in ResilienceIndex was modulated by editorial multiplier!
      const richIrcAfter = await resilienceIndex.getIrcScore(venueRich.address);
      const bareIrcAfter = await resilienceIndex.getIrcScore(venueBare.address);
      expect(bareIrcAfter).to.be.greaterThan(bareIrcBefore);
      expect(richIrcAfter).to.be.greaterThan(bareIrcAfter);
    });

    it("supports plugging in a brand-new deferred impact domain (e.g. MEDIATION -> ICE) via DAO without redeploying core", async function () {
      const ctx = await networkHelpers.loadFixture(fullDeployFixture);
      const {
        adminMultisig,
        alice: venue,
        bob: member1,
        carol: daoGovernor,
        actionValidator,
        resilienceIndex,
        roles,
      } = ctx;

      await registerTestMember(ethers, ctx, venue, { memberType: MemberType.EXHIBITION_VENUE });
      const { cardId } = await registerTestMember(ethers, ctx, member1, { memberType: MemberType.MEMBER });
      await ctx.membershipRegistry.connect(adminMultisig).setMemberActiveState(venue.address, true);

      // Deploy a brand-new isolated deferred impact module (MEDIATION domain)
      const mediationModule = await ethers.deployContract("MockDeferredImpactModule");
      const MEDIATION_DOMAIN = ethers.keccak256(ethers.toUtf8Bytes("MEDIATION"));
      const mediationId = ethers.keccak256(ethers.toUtf8Bytes("mediation-atelier-1"));

      // Unauthorized caller cannot register an impact module
      await expect(
        actionValidator
          .connect(member1)
          .setImpactModule(MEDIATION_DOMAIN, await mediationModule.getAddress(), false, 1, 3, 2_500),
      ).to.be.revertedWithCustomError(actionValidator, "UnauthorizedCaller");

      // DAO_ROLE plugs the new MEDIATION module targeting ICE pillar 1 + ICE pillar 3 (25% ratio)
      await actionValidator.connect(adminMultisig).grantRole(roles.DAO_ROLE, daoGovernor.address);
      await expect(
        actionValidator
          .connect(daoGovernor)
          .setImpactModule(MEDIATION_DOMAIN, await mediationModule.getAddress(), false, 1, 3, 2_500),
      ).to.emit(actionValidator, "ImpactModuleUpdated");

      // Anchor mediation item with 1.20x latent multiplier -> 0 ICE credited on creation (anti-farming)
      const iceBefore = await resilienceIndex.getIceScore(venue.address);
      await mediationModule.anchorItem(mediationId, venue.address, 200n, 12_000);
      expect(await resilienceIndex.getIceScore(venue.address)).to.equal(iceBefore);

      // Verified participant action unlocks modulated ICE impact atomically
      const latest = await ethers.provider.getBlock("latest");
      const loc = makeGeoLocation("FR", "75");
      const avAddr = await actionValidator.getAddress();
      const req = {
        member: member1.address,
        cardId,
        serviceId: 1n,
        venue: venue.address,
        location: loc,
        nonce: nextNonce(),
        deadline: BigInt(latest!.timestamp) + 3600n,
      };
      const sig = await signAccessRequest(ethers, avAddr, member1, req);

      await expect(actionValidator.connect(member1).validateDeferredAction(req, sig, MEDIATION_DOMAIN, mediationId))
        .to.emit(actionValidator, "DeferredActionValidated")
        .and.to.emit(resilienceIndex, "DeferredImpactRecorded");

      expect(await resilienceIndex.getIceScore(venue.address)).to.be.greaterThan(iceBefore);
    });
  });
});
