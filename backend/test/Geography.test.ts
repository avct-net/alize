import fs from "node:fs";
import path from "node:path";
import { expect } from "chai";
import { network } from "hardhat";
import {
  makeDeployFixture,
  registerTestMember,
  signPaymentAttestation,
  signCouponPaymentAttestation,
  signAccessRequest,
  makeGeoLocation,
  computeGeoKey,
  nextNonce,
  MemberType,
  REGISTRATION_FEE_EUR,
} from "./helpers.js";
import { encodeCountryCode, encodeRegionCode, encodeSubdivisionCode } from "../scripts/geography.js";

const { ethers, networkHelpers } = await network.create();
const deployFixture = makeDeployFixture(ethers);

describe("Geography", function () {
  describe("Multi-country administrative repository", function () {
  it("validates multi-country repository, France 101 departments (75, 2A, 2B, 974), optional subdivision for PT, and rejects invalid codes", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, foundationSigner, membershipRegistry } = ctx;

    // France requires subdivision + valid 2-digit INSEE parent region (11=IDF, 76=Occitanie, 94=Corse, 04=Réunion)
    expect(await membershipRegistry.isSupportedRegion("0x4652", encodeRegionCode("11"))).to.equal(true);
    expect(await membershipRegistry.isSupportedRegion("0x4652", encodeRegionCode("76"))).to.equal(true);
    expect(await membershipRegistry.isSupportedRegion("0x4652", encodeRegionCode("94"))).to.equal(true);
    expect(await membershipRegistry.isSupportedRegion("0x4652", encodeRegionCode("04"))).to.equal(true);
    expect(await membershipRegistry.parentRegionOf("0x4652", encodeSubdivisionCode("75"))).to.equal(encodeRegionCode("11"));
    expect(await membershipRegistry.parentRegionOf("0x4652", encodeSubdivisionCode("30"))).to.equal(encodeRegionCode("76"));
    expect(await membershipRegistry.parentRegionOf("0x4652", encodeSubdivisionCode("2A"))).to.equal(encodeRegionCode("94"));
    expect(await membershipRegistry.parentRegionOf("0x4652", encodeSubdivisionCode("974"))).to.equal(encodeRegionCode("04"));

    expect(await membershipRegistry.isSupportedLocation("0x4652", encodeRegionCode("11"), "0x373500")).to.equal(true);
    expect(await membershipRegistry.isSupportedLocation("0x4652", encodeRegionCode("76"), encodeSubdivisionCode("30"))).to.equal(true);
    expect(await membershipRegistry.isSupportedLocation("0x4652", encodeRegionCode("94"), "0x324100")).to.equal(true);
    expect(await membershipRegistry.isSupportedLocation("0x4652", encodeRegionCode("94"), "0x324200")).to.equal(true);
    expect(await membershipRegistry.isSupportedLocation("0x4652", encodeRegionCode("04"), "0x393734")).to.equal(true);
    expect(await membershipRegistry.isSupportedLocation("0x4652", "0x000000", "0x000000")).to.equal(false);
    // Mismatched region/department rejected (e.g. Occitanie 76 + Paris 75)
    expect(await membershipRegistry.isSupportedLocation("0x4652", encodeRegionCode("76"), "0x373500")).to.equal(false);

    // European countries
    expect(
      await membershipRegistry.isSupportedLocation(
        encodeCountryCode("BE"),
        encodeRegionCode("BRU"),
        encodeSubdivisionCode("BRU"),
      ),
    ).to.equal(true);
    expect(
      await membershipRegistry.isSupportedLocation(
        encodeCountryCode("DE"),
        encodeRegionCode("BE"),
        encodeSubdivisionCode("BE"),
      ),
    ).to.equal(true);
    expect(await membershipRegistry.isSupportedLocation(encodeCountryCode("PT"), "0x000000", "0x000000")).to.equal(true);
    expect(
      await membershipRegistry.isSupportedLocation(
        encodeCountryCode("PT"),
        encodeRegionCode("11"),
        encodeSubdivisionCode("11"),
      ),
    ).to.equal(true);

    // Non-normalized lowercase codes rejected
    await expect(
      membershipRegistry.connect(adminMultisig).setCountrySupport("0x6672", true, true),
    ).to.be.revertedWithCustomError(membershipRegistry, "UnsupportedCountry");
    await expect(
      membershipRegistry.connect(adminMultisig).setRegionSupport("0x4652", "0x003131", true),
    ).to.be.revertedWithCustomError(membershipRegistry, "UnsupportedRegion");
    await expect(
      membershipRegistry.connect(adminMultisig).setSubdivisionSupport("0x4652", encodeRegionCode("11"), "0x003735", true),
    ).to.be.revertedWithCustomError(membershipRegistry, "UnsupportedSubdivision");

    // Mismatched region + subdivision on registerMember reverts RegionSubdivisionMismatch
    const mismatchLatest = await ethers.provider.getBlock("latest");
    const mismatchDeadline = BigInt(mismatchLatest!.timestamp) + 3600n;
    const mismatchPay = await signPaymentAttestation(
      ethers,
      await membershipRegistry.getAddress(),
      foundationSigner,
      {
        member: alice.address,
        fiatAmountEur: REGISTRATION_FEE_EUR,
        paymentRef: ethers.keccak256(ethers.toUtf8Bytes("fr-region-mismatch")),
        countryCode: "FR",
        regionCode: "76",
        subdivisionCode: "75",
        deadline: mismatchDeadline,
        nonce: nextNonce(),
      },
    );
    await expect(
      membershipRegistry
        .connect(alice)
        .registerMember(
          MemberType.ARTIST,
          "ipfs://mismatch",
          makeGeoLocation("FR", "75", "76"),
          ethers.ZeroAddress,
          ethers.ZeroAddress,
          0,
          mismatchPay.attestation,
          mismatchPay.signature,
        ),
    ).to.be.revertedWithCustomError(membershipRegistry, "RegionSubdivisionMismatch");

    // Empty subdivision rejected for FR
    const latest = await ethers.provider.getBlock("latest");
    const deadline = BigInt(latest!.timestamp) + 3600n;
    const { attestation, signature } = await signPaymentAttestation(
      ethers,
      await membershipRegistry.getAddress(),
      foundationSigner,
      {
        member: alice.address,
        fiatAmountEur: REGISTRATION_FEE_EUR,
        paymentRef: ethers.keccak256(ethers.toUtf8Bytes("fr-empty-sub")),
        countryCode: "FR",
        subdivisionCode: "",
        deadline,
        nonce: nextNonce(),
      },
    );
    await expect(
      membershipRegistry
        .connect(alice)
        .registerMember(
          MemberType.ARTIST,
          "ipfs://a",
          makeGeoLocation("FR", ""),
          ethers.ZeroAddress,
          ethers.ZeroAddress,
          0,
          attestation,
          signature,
        ),
    ).to.be.revertedWithCustomError(membershipRegistry, "SubdivisionRequired");

    // Register successfully in Portugal with empty subdivision
    await registerTestMember(ethers, ctx, bob, {
      memberType: MemberType.ARTIST,
      countryCode: "PT",
      subdivisionCode: "",
    });
    const ptLoc = await membershipRegistry.memberLocationOf(bob.address);
    expect(ptLoc.countryCode).to.equal(encodeCountryCode("PT"));
    expect(ptLoc.subdivisionCode).to.equal("0x000000");

    // All 11 MemberTypes can register in France (e.g. 2A, 974)
    const signers = await ethers.getSigners();
    for (let t = 1; t <= 11; t++) {
      const s = signers[t + 2];
      if (!s || s.address === bob.address) continue;
      await registerTestMember(ethers, ctx, s, {
        memberType: t,
        countryCode: "FR",
        subdivisionCode: t % 2 === 0 ? "2A" : "974",
      });
    }
  });
  });

  describe("Storage packing & member relocation", function () {
  it("verifies MemberProfile 3-slot storage packing and offsets 19 / 21 / 24 in solc storage layout", async function () {
    const buildInfoDir = path.resolve("artifacts/build-info");
    const jsonFiles = fs
      .readdirSync(buildInfoDir)
      .filter((f) => f.endsWith(".json") && !f.endsWith(".output.json"))
      .sort((a, b) => fs.statSync(path.join(buildInfoDir, b)).mtimeMs - fs.statSync(path.join(buildInfoDir, a)).mtimeMs);
    let foundLayout = false;

    for (const file of jsonFiles) {
      if (foundLayout) break;
      const outputFile = file.replace(".json", ".output.json");
      const targetPath = fs.existsSync(path.join(buildInfoDir, outputFile))
        ? path.join(buildInfoDir, outputFile)
        : path.join(buildInfoDir, file);
      const parsed = JSON.parse(fs.readFileSync(targetPath, "utf8"));
      const contractsOut = parsed.output?.contracts ?? parsed.contracts;
      if (!contractsOut) continue;
      for (const [srcName, fileContracts] of Object.entries(contractsOut as Record<string, Record<string, { storageLayout?: { storage: unknown[]; types: Record<string, { numberOfBytes: string; members?: Array<{ label: string; slot: string; offset: number }> }> } }>>)) {
        if (!srcName.endsWith("MembershipRegistry.sol")) continue;
        const regOut = fileContracts["MembershipRegistry"];
        if (regOut?.storageLayout) {
          foundLayout = true;
          const profileType = Object.values(regOut.storageLayout.types).find((t) =>
            t.members?.some((m) => m.label === "countryCode"),
          );
          expect(profileType).to.not.equal(undefined);
          expect(Number(profileType!.numberOfBytes)).to.equal(96); // exactly 3 EVM slots (3 * 32 bytes)
          const countryMember = profileType!.members!.find((m) => m.label === "countryCode");
          const regionMember = profileType!.members!.find((m) => m.label === "regionCode");
          const subMember = profileType!.members!.find((m) => m.label === "subdivisionCode");
          const walletMember = profileType!.members!.find((m) => m.label === "wallet");
          const cardMember = profileType!.members!.find((m) => m.label === "cardId");
          expect(countryMember!.slot).to.equal("0");
          expect(countryMember!.offset).to.equal(19);
          expect(regionMember!.slot).to.equal("0");
          expect(regionMember!.offset).to.equal(21);
          expect(subMember!.slot).to.equal("0");
          expect(subMember!.offset).to.equal(24);
          expect(walletMember!.slot).to.equal("1");
          expect(cardMember!.slot).to.equal("2");
        }
      }
    }
    expect(foundLayout).to.equal(true);
  });

  it("transfers stock counters atomically on setMemberLocation without altering historical periods or activities", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, membershipRegistry, actionValidator, resilienceIndex } = ctx;

    const { cardId } = await registerTestMember(ethers, ctx, alice, {
      memberType: MemberType.ARTIST,
      countryCode: "FR",
      subdivisionCode: "75",
    });
    await registerTestMember(ethers, ctx, bob, {
      memberType: MemberType.EXHIBITION_VENUE,
      countryCode: "FR",
      subdivisionCode: "75",
    });

    // Complete 1 activity in FR-75 so alice is counted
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

    // Seal snapshot 1
    await resilienceIndex.connect(adminMultisig).snapshot();
    const frScoreSnap1 = await resilienceIndex.getIrcGeoScore(
      1n,
      encodeCountryCode("FR"),
      encodeRegionCode("11"),
      encodeSubdivisionCode("75"),
    );
    const frRegionScoreSnap1 = await resilienceIndex.getIrcRegionScore(
      1n,
      encodeCountryCode("FR"),
      encodeRegionCode("11"),
    );
    expect(frScoreSnap1).to.be.greaterThan(0n);
    expect(frRegionScoreSnap1).to.be.greaterThan(0n);

    // Relocate alice to BE-BRU
    await expect(
      membershipRegistry.connect(adminMultisig).setMemberLocation(alice.address, makeGeoLocation("BE", "BRU")),
    ).to.emit(membershipRegistry, "MemberLocationUpdated");

    const [fr75Reg, fr75Counted] = await resilienceIndex.getGeoStocks(
      encodeCountryCode("FR"),
      encodeRegionCode("11"),
      encodeSubdivisionCode("75"),
    );
    const [fr11Reg, fr11Counted] = await resilienceIndex.getRegionStocks(
      encodeCountryCode("FR"),
      encodeRegionCode("11"),
    );
    const [beBruReg, beBruCounted] = await resilienceIndex.getGeoStocks(
      encodeCountryCode("BE"),
      encodeRegionCode("BRU"),
      encodeSubdivisionCode("BRU"),
    );
    const [beBruRegionReg, beBruRegionCounted] = await resilienceIndex.getRegionStocks(
      encodeCountryCode("BE"),
      encodeRegionCode("BRU"),
    );
    expect(fr75Reg).to.equal(1n); // only bob remains in FR-11-75
    expect(fr75Counted).to.equal(0n);
    expect(fr11Reg).to.equal(1n);
    expect(fr11Counted).to.equal(0n);
    expect(beBruReg).to.equal(1n);
    expect(beBruCounted).to.equal(1n);
    expect(beBruRegionReg).to.equal(1n);
    expect(beBruRegionCounted).to.equal(1n);

    // Closed snapshot 1 remains strictly immutable
    expect(
      await resilienceIndex.getIrcGeoScore(
        1n,
        encodeCountryCode("FR"),
        encodeRegionCode("11"),
        encodeSubdivisionCode("75"),
      ),
    ).to.equal(frScoreSnap1);
    expect(
      await resilienceIndex.getIrcRegionScore(1n, encodeCountryCode("FR"), encodeRegionCode("11")),
    ).to.equal(frRegionScoreSnap1);
  });
  });

  describe("Geo-validated actions & realizations", function () {
  it("validates action EIP-712 geo integrity, venue match vs off-site service rules, and unique realizationId", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, actionValidator } = ctx;

    const { cardId } = await registerTestMember(ethers, ctx, alice, {
      memberType: MemberType.MEMBER,
      countryCode: "FR",
      subdivisionCode: "75",
    });
    await registerTestMember(ethers, ctx, bob, {
      memberType: MemberType.EXHIBITION_VENUE,
      countryCode: "FR",
      subdivisionCode: "75",
    });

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

    // Tampered subdivision invalidates signature
    const tampered = { ...req, location: makeGeoLocation("FR", "69") };
    await expect(actionValidator.connect(bob).validateAction(tampered, sig)).to.be.revertedWithCustomError(
      actionValidator,
      "LocationMismatch",
    );

    // Signed for FR-69 against FR-75 venue reverts LocationMismatch on service 1
    const sig69 = await signAccessRequest(ethers, await actionValidator.getAddress(), alice, tampered);
    await expect(actionValidator.connect(bob).validateAction(tampered, sig69)).to.be.revertedWithCustomError(
      actionValidator,
      "LocationMismatch",
    );

    // Service 2 allows off-site actions
    await actionValidator.connect(adminMultisig).setServiceLocationRule(2, true, true);
    const offSiteReq = { ...tampered, serviceId: 2n };
    const offSiteSig = await signAccessRequest(ethers, await actionValidator.getAddress(), alice, offSiteReq);
    await expect(actionValidator.connect(bob).validateAction(offSiteReq, offSiteSig)).to.emit(
      actionValidator,
      "ActionValidated",
    );

    // Unique realizationId cannot be replayed
    const realId = ethers.keccak256(ethers.toUtf8Bytes("expo-lyon-1"));
    await actionValidator.connect(adminMultisig).recordRealization(bob.address, realId, makeGeoLocation("FR", "69"));
    await expect(
      actionValidator.connect(adminMultisig).recordRealization(bob.address, realId, makeGeoLocation("FR", "75")),
    ).to.be.revertedWithCustomError(ctx.resilienceIndex, "RealizationAlreadyRecorded");
  });
  });

  describe("Cross-border coupons, deactivation & O(1) snapshots", function () {
  it("handles cross-border coupons, territorial deactivation without blocking financial exits or coupon corrections, and O(1) snapshot gas", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const {
      adminMultisig,
      alice,
      bob,
      carol,
      foundationSigner,
      alize,
      treasury,
      membershipRegistry,
      supportCoupon,
      alizeStaking,
      resilienceIndex,
    } = ctx;

    // Buyer alice in FR-75, target bob in DE-BE, foreign project in IT-25
    await registerTestMember(ethers, ctx, alice, {
      memberType: MemberType.MEMBER,
      countryCode: "FR",
      subdivisionCode: "75",
    });
    await registerTestMember(ethers, ctx, bob, {
      memberType: MemberType.EXHIBITION_VENUE,
      countryCode: "IT",
      subdivisionCode: "25",
    });
    const { wallet: carolWallet } = await registerTestMember(ethers, ctx, carol, {
      memberType: MemberType.CURATOR,
      countryCode: "ES",
      subdivisionCode: "MD",
    });

    const latest = await ethers.provider.getBlock("latest");
    const { attestation, signature } = await signCouponPaymentAttestation(
      ethers,
      await supportCoupon.getAddress(),
      foundationSigner,
      {
        buyer: alice.address,
        fiatAmountEur: 25n * 10n ** 18n,
        paymentRef: ethers.keccak256(ethers.toUtf8Bytes("cross-border")),
        seriesId: 1n,
        optionalBoostTarget: bob.address,
        deadline: BigInt(latest!.timestamp) + 3600n,
        nonce: nextNonce(),
      },
    );

    const tx = await supportCoupon.connect(alice).buyCampaignCoupon(1n, bob.address, attestation, signature);
    const receipt = await tx.wait();
    const alloc = receipt!.logs
      .map((l) => {
        try {
          return supportCoupon.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      .find((e) => e?.name === "CouponGeoAttributed");
    const couponId = alloc!.args.couponId as string;
    expect(alloc!.args.ircGeoKey).to.equal(computeGeoKey("IT", "25"));
    expect(alloc!.args.iceGeoKey).to.equal(computeGeoKey("FR", "75"));

    // Move alice and deactivate IT-25 and ES-MD!
    await membershipRegistry.connect(adminMultisig).setMemberLocation(alice.address, makeGeoLocation("BE", "WAL"));
    await membershipRegistry
      .connect(adminMultisig)
      .setSubdivisionSupport(encodeCountryCode("IT"), encodeRegionCode("25"), encodeSubdivisionCode("25"), false);
    await membershipRegistry.connect(adminMultisig).setCountrySupport(encodeCountryCode("ES"), false, true);

    // Financial exits succeed unconditionally despite territorial deactivation (P0 invariant)
    await treasury.connect(adminMultisig).fundRewardReserve(carol.address, 50n * 10n ** 18n);
    await alize.connect(carol).approve(await alizeStaking.getAddress(), 50n * 10n ** 18n);
    await alizeStaking.connect(carol).stake(50n * 10n ** 18n);
    await alizeStaking.connect(carol).unstake(50n * 10n ** 18n, await carolWallet.getAddress());

    // Seal snapshot 1 BEFORE correction to verify national & territorial scores and immutability
    const snap1Tx = await resilienceIndex.connect(adminMultisig).snapshot();
    const snap1Gas = (await snap1Tx.wait())!.gasUsed;

    const itCountryScoreSnap1 = await resilienceIndex.getIrcCountryScore(1n, encodeCountryCode("IT"));
    const frIceCountrySnap1 = await resilienceIndex.getIceCountryScore(1n, encodeCountryCode("FR"));
    const itPillarsSnap1 = await resilienceIndex.getIrcGeoPillars(
      1n,
      encodeCountryCode("IT"),
      encodeRegionCode("25"),
      encodeSubdivisionCode("25"),
    );
    const frIcePillarsSnap1 = await resilienceIndex.getIceGeoPillars(
      1n,
      encodeCountryCode("FR"),
      encodeRegionCode("11"),
      encodeSubdivisionCode("75"),
    );
    const frIceRegionSnap1 = await resilienceIndex.getIceRegionScore(
      1n,
      encodeCountryCode("FR"),
      encodeRegionCode("11"),
    );
    expect(itCountryScoreSnap1).to.be.greaterThan(0n);
    expect(frIceCountrySnap1).to.be.greaterThan(0n);
    expect(frIceRegionSnap1).to.be.greaterThan(0n);
    expect(itPillarsSnap1.some((x) => x > 0n)).to.equal(true);
    expect(frIcePillarsSnap1.some((x) => x > 0n)).to.equal(true);

    // Correction in period 2 uses original IT-25 / FR-75 attributions despite move & deactivation, and does NOT alter closed snapshot 1
    await expect(supportCoupon.connect(adminMultisig).correctCouponImpact(couponId, false))
      .to.emit(resilienceIndex, "CampaignCouponCorrected");
    expect(await resilienceIndex.getIrcCountryScore(1n, encodeCountryCode("IT"))).to.equal(itCountryScoreSnap1);
    expect(await resilienceIndex.getIceCountryScore(1n, encodeCountryCode("FR"))).to.equal(frIceCountrySnap1);

    // Snapshot gas stability O(1): snapshot 2 with extra members/territories
    await registerTestMember(ethers, ctx, ctx.dave, {
      memberType: MemberType.ARTIST,
      countryCode: "NL",
      subdivisionCode: "NH",
    });
    const snap2Tx = await resilienceIndex.connect(adminMultisig).snapshot();
    const snap2Gas = (await snap2Tx.wait())!.gasUsed;

    // Second snapshot gas should remain O(1) (within small variance, not scaling with countries/members)
    expect(snap2Gas).to.be.lessThan(snap1Gas + 50_000n);

    // Updating weights bumps formulaVersion without altering closed snapshot 1 scores
    await resilienceIndex.connect(adminMultisig).setIrcPillarWeights([1000, 1000, 1000, 1000, 5000, 1000]);
    await resilienceIndex.connect(adminMultisig).setIcePillarWeights([1000, 3000, 3000, 3000]);
    expect(await resilienceIndex.getIrcCountryScore(1n, encodeCountryCode("IT"))).to.equal(itCountryScoreSnap1);
    expect(await resilienceIndex.getIceCountryScore(1n, encodeCountryCode("FR"))).to.equal(frIceCountrySnap1);

    const [nlReg] = await resilienceIndex.getCountryStocks(encodeCountryCode("NL"));
    expect(nlReg).to.equal(1n);
  });
  });
});
