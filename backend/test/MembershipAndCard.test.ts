import { expect } from "chai";
import { network } from "hardhat";
import {
  makeDeployFixture,
  registerTestMember,
  signPaymentAttestation,
  makeGeoLocation,
  nextNonce,
  MemberType,
  MemberStatus,
  REGISTRATION_FEE_EUR,
  PARRAINAGE_BONUS,
} from "./helpers.js";

const { ethers, networkHelpers } = await network.create();
const deployFixture = makeDeployFixture(ethers);

describe("MembershipAndCard", function () {
  describe("Atomic fiat-backed onboarding", function () {
  it("executes atomic fiat-backed registerMember with oracle conversion, fee split, collectivelyBoost, and parrainage bonuses", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { alice, bob, carol, alize, treasury, membershipRegistry, membershipCard, alizeStaking, resilienceIndex } =
      ctx;

    // Register venue (EXHIBITION_VENUE) as boost target and sponsor (any MemberType, e.g. MEMBER)
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.EXHIBITION_VENUE });
    const { wallet: sponsorWallet } = await registerTestMember(ethers, ctx, carol, {
      memberType: MemberType.MEMBER,
    });

    const sponsorBefore = await alize.balanceOf(await sponsorWallet.getAddress());
    const treasuryBefore = await alize.balanceOf(await treasury.getAddress());

    // Alice registers as ARTIST with sponsor = carol, boostBeneficiary = bob, 50% donationShareBps
    const { wallet, cardId } = await registerTestMember(ethers, ctx, alice, {
      memberType: MemberType.ARTIST,
      sponsor: carol.address,
      boostBeneficiary: bob.address,
      donationShareBps: 5000,
    });

    // 30 EUR @ 0.25 EUR/ALZE = 120 ALZE
    // foundationShare (35%) = 42 ALZE -> Treasury
    // memberShare (30%) = 36 ALZE -> Alice wallet (probation-locked)
    // boostShare (35%) = 42 ALZE -> Staked via collectivelyBoost with Alice as patron
    // parrainageBonus = 5 ALZE each (unlocked!)
    expect(await wallet.lockedBalance()).to.equal(36n * 10n ** 18n);
    expect(await wallet.unlockedBalance()).to.equal(PARRAINAGE_BONUS);
    expect(await alize.balanceOf(await wallet.getAddress())).to.equal(36n * 10n ** 18n + PARRAINAGE_BONUS);
    expect(await alize.balanceOf(await sponsorWallet.getAddress())).to.equal(sponsorBefore + PARRAINAGE_BONUS);

    // Net treasury change: -120 (reg) +42 (foundation) -10 (2x parrainage) = -88 ALZE
    expect(await alize.balanceOf(await treasury.getAddress())).to.equal(treasuryBefore - 88n * 10n ** 18n);

    expect(await alizeStaking.delegatedStakeOf(bob.address)).to.equal(42n * 10n ** 18n);
    expect(await alizeStaking.soutienCountOf(bob.address)).to.equal(1n);
    expect(await membershipRegistry.sponsorOf(alice.address)).to.equal(carol.address);

    // Soulbound card verification
    expect(await membershipCard.ownerOf(cardId)).to.equal(alice.address);
    expect(await membershipCard.isValid(cardId)).to.equal(true);
    await expect(
      membershipCard.connect(alice).transferFrom(alice.address, bob.address, cardId),
    ).to.be.revertedWithCustomError(membershipCard, "SoulboundTokenNonTransferable");

    // Option 1 _baseTokenURI gas optimization & admin access control
    await expect(
      membershipCard.connect(alice).setBaseURI("https://evil.example/"),
    ).to.be.revertedWithCustomError(membershipCard, "AccessControlUnauthorizedAccount");
    await expect(
      membershipCard.connect(ctx.adminMultisig).setBaseURI("https://alizechain.org/api/metadata/cards/"),
    )
      .to.emit(membershipCard, "BaseURIUpdated")
      .withArgs("", "https://alizechain.org/api/metadata/cards/");
    expect(await membershipCard.baseURI()).to.equal("https://alizechain.org/api/metadata/cards/");
    expect(await membershipCard.tokenURI(cardId)).to.equal(
      `https://alizechain.org/api/metadata/cards/${cardId.toString()}.json`,
    );

    // Anti-Sybil: registered but pending until first recordActivity
    expect(await resilienceIndex.isCountedMember(alice.address)).to.equal(false);
    const [, countedBefore] = await resilienceIndex.getGeoStocks("0x4652", "0x313100", "0x373500");
    expect(countedBefore).to.equal(0n);
  });
  });

  describe("Attestation, oracle & fiat guards", function () {
  it("rejects invalid payment attestations, stale oracle prices, and wrong fiat amounts", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { alice, other, foundationSigner, oracle, membershipRegistry } = ctx;

    const latest = await ethers.provider.getBlock("latest");
    const deadline = BigInt(latest!.timestamp) + 3600n;
    const loc = makeGeoLocation("FR", "75");

    // 1. Bad signature (signed by other instead of foundationSigner)
    {
      const nonce = nextNonce();
      const { attestation, signature } = await signPaymentAttestation(
        ethers,
        await membershipRegistry.getAddress(),
        other,
        {
          member: alice.address,
          fiatAmountEur: REGISTRATION_FEE_EUR,
          paymentRef: ethers.keccak256(ethers.toUtf8Bytes("ref-bad-sig")),
          countryCode: "FR",
          subdivisionCode: "75",
          deadline,
          nonce,
        },
      );
      await expect(
        membershipRegistry
          .connect(alice)
          .registerMember(MemberType.MEMBER, "ipfs://1", loc, ethers.ZeroAddress, ethers.ZeroAddress, 0, attestation, signature),
      ).to.be.revertedWithCustomError(membershipRegistry, "InvalidSignature");
    }

    // 2. Wrong locationHash
    {
      const nonce = nextNonce();
      const { attestation, signature } = await signPaymentAttestation(
        ethers,
        await membershipRegistry.getAddress(),
        foundationSigner,
        {
          member: alice.address,
          fiatAmountEur: REGISTRATION_FEE_EUR,
          paymentRef: ethers.keccak256(ethers.toUtf8Bytes("ref-bad-loc")),
          countryCode: "FR",
          subdivisionCode: "75",
          deadline,
          nonce,
          overrideLocationHash: ethers.keccak256(ethers.toUtf8Bytes("wrong")),
        },
      );
      await expect(
        membershipRegistry
          .connect(alice)
          .registerMember(MemberType.MEMBER, "ipfs://1", loc, ethers.ZeroAddress, ethers.ZeroAddress, 0, attestation, signature),
      ).to.be.revertedWithCustomError(membershipRegistry, "InvalidLocationHash");
    }

    // 3. Expired deadline
    {
      const nonce = nextNonce();
      const expired = BigInt(latest!.timestamp) - 10n;
      const { attestation, signature } = await signPaymentAttestation(
        ethers,
        await membershipRegistry.getAddress(),
        foundationSigner,
        {
          member: alice.address,
          fiatAmountEur: REGISTRATION_FEE_EUR,
          paymentRef: ethers.keccak256(ethers.toUtf8Bytes("ref-exp")),
          countryCode: "FR",
          subdivisionCode: "75",
          deadline: expired,
          nonce,
        },
      );
      await expect(
        membershipRegistry
          .connect(alice)
          .registerMember(MemberType.MEMBER, "ipfs://1", loc, ethers.ZeroAddress, ethers.ZeroAddress, 0, attestation, signature),
      ).to.be.revertedWithCustomError(membershipRegistry, "DeadlineExpired");
    }

    // 4. Wrong fiat amount
    {
      const nonce = nextNonce();
      const { attestation, signature } = await signPaymentAttestation(
        ethers,
        await membershipRegistry.getAddress(),
        foundationSigner,
        {
          member: alice.address,
          fiatAmountEur: 10n * 10n ** 18n,
          paymentRef: ethers.keccak256(ethers.toUtf8Bytes("ref-amt")),
          countryCode: "FR",
          subdivisionCode: "75",
          deadline,
          nonce,
        },
      );
      await expect(
        membershipRegistry
          .connect(alice)
          .registerMember(MemberType.MEMBER, "ipfs://1", loc, ethers.ZeroAddress, ethers.ZeroAddress, 0, attestation, signature),
      ).to.be.revertedWithCustomError(membershipRegistry, "InvalidFiatAmount");
    }

    // 5. Stale oracle price
    {
      await oracle.setPriceWithTimestamp(25_000_000n, BigInt(latest!.timestamp) - 7200n);
      const nonce = nextNonce();
      const { attestation, signature } = await signPaymentAttestation(
        ethers,
        await membershipRegistry.getAddress(),
        foundationSigner,
        {
          member: alice.address,
          fiatAmountEur: REGISTRATION_FEE_EUR,
          paymentRef: ethers.keccak256(ethers.toUtf8Bytes("ref-stale")),
          countryCode: "FR",
          subdivisionCode: "75",
          deadline,
          nonce,
        },
      );
      await expect(
        membershipRegistry
          .connect(alice)
          .registerMember(MemberType.MEMBER, "ipfs://1", loc, ethers.ZeroAddress, ethers.ZeroAddress, 0, attestation, signature),
      ).to.be.revertedWithCustomError(membershipRegistry, "StaleOraclePrice");
      await oracle.setPrice(25_000_000n);
    }

    // 6. Replay nonce / paymentRef
    {
      const nonce = nextNonce();
      const paymentRef = ethers.keccak256(ethers.toUtf8Bytes("ref-replay"));
      const { attestation, signature } = await signPaymentAttestation(
        ethers,
        await membershipRegistry.getAddress(),
        foundationSigner,
        {
          member: alice.address,
          fiatAmountEur: REGISTRATION_FEE_EUR,
          paymentRef,
          countryCode: "FR",
          subdivisionCode: "75",
          deadline,
          nonce,
        },
      );
      await membershipRegistry
        .connect(alice)
        .registerMember(MemberType.MEMBER, "ipfs://1", loc, ethers.ZeroAddress, ethers.ZeroAddress, 0, attestation, signature);

      // Replaying with different account bob fails InvalidSignature, replaying for bob with bob signature and same nonce/paymentRef fails NonceAlreadyUsed
      const { attestation: att2, signature: sig2 } = await signPaymentAttestation(
        ethers,
        await membershipRegistry.getAddress(),
        foundationSigner,
        {
          member: other.address,
          fiatAmountEur: REGISTRATION_FEE_EUR,
          paymentRef,
          countryCode: "FR",
          subdivisionCode: "75",
          deadline,
          nonce,
        },
      );
      await expect(
        membershipRegistry
          .connect(other)
          .registerMember(MemberType.MEMBER, "ipfs://2", loc, ethers.ZeroAddress, ethers.ZeroAddress, 0, att2, sig2),
      ).to.be.revertedWithCustomError(membershipRegistry, "NonceAlreadyUsed");
    }
  });
  });

  describe("Sponsorship rules, honorary statuses & MemberType bounds", function () {
  it("enforces sponsor rules (any MemberType, active, rolling cap), budget limits, honorary statuses, and MemberType enum bounds", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, carol, dave, foundationSigner, treasury, membershipRegistry } = ctx;

    // Register carol as PRIVATE_OPERATOR (valid sponsor even without approval!)
    await registerTestMember(ethers, ctx, carol, { memberType: MemberType.PRIVATE_OPERATOR });
    await membershipRegistry.connect(adminMultisig).setSponsorshipCap(1, 30 * 24 * 3600);

    // Alice uses carol as sponsor -> succeeds
    await registerTestMember(ethers, ctx, alice, {
      memberType: MemberType.CONTEMPORARY_ART_NETWORK,
      sponsor: carol.address,
    });
    expect(await membershipRegistry.memberType(alice.address)).to.equal(MemberType.CONTEMPORARY_ART_NETWORK);

    // Bob tries carol as sponsor -> SponsorshipCapReached
    const latest = await ethers.provider.getBlock("latest");
    const deadline = BigInt(latest!.timestamp) + 3600n;
    const { attestation, signature } = await signPaymentAttestation(
      ethers,
      await membershipRegistry.getAddress(),
      foundationSigner,
      {
        member: bob.address,
        fiatAmountEur: REGISTRATION_FEE_EUR,
        paymentRef: ethers.keccak256(ethers.toUtf8Bytes("cap-hit")),
        countryCode: "FR",
        subdivisionCode: "75",
        deadline,
        nonce: nextNonce(),
      },
    );
    await expect(
      membershipRegistry
        .connect(bob)
        .registerMember(
          MemberType.ARTIST_RUN_SPACE,
          "ipfs://bob",
          makeGeoLocation("FR", "75"),
          carol.address,
          ethers.ZeroAddress,
          0,
          attestation,
          signature,
        ),
    ).to.be.revertedWithCustomError(membershipRegistry, "SponsorshipCapReached");

    // Suspended sponsor reverts InvalidSponsor
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(alice.address, false);
    const attInactive = await signPaymentAttestation(
      ethers,
      await membershipRegistry.getAddress(),
      foundationSigner,
      {
        member: bob.address,
        fiatAmountEur: REGISTRATION_FEE_EUR,
        paymentRef: ethers.keccak256(ethers.toUtf8Bytes("inact-sp")),
        countryCode: "FR",
        subdivisionCode: "75",
        deadline,
        nonce: nextNonce(),
      },
    );
    await expect(
      membershipRegistry
        .connect(bob)
        .registerMember(
          MemberType.MEMBER,
          "ipfs://bob",
          makeGeoLocation("FR", "75"),
          alice.address,
          ethers.ZeroAddress,
          0,
          attInactive.attestation,
          attInactive.signature,
        ),
    ).to.be.revertedWithCustomError(membershipRegistry, "InvalidSponsor");

    // Exhausted registration budget reverts BudgetExceeded
    const now = BigInt(latest!.timestamp);
    await treasury
      .connect(adminMultisig)
      .setBudget(ethers.keccak256(ethers.toUtf8Bytes("REGISTRATION_BUDGET")), 10n * 10n ** 18n, now, now + 3600n);
    const attBudget = await signPaymentAttestation(
      ethers,
      await membershipRegistry.getAddress(),
      foundationSigner,
      {
        member: dave.address,
        fiatAmountEur: REGISTRATION_FEE_EUR,
        paymentRef: ethers.keccak256(ethers.toUtf8Bytes("budget-ex")),
        countryCode: "FR",
        subdivisionCode: "75",
        deadline,
        nonce: nextNonce(),
      },
    );
    await expect(
      membershipRegistry
        .connect(dave)
        .registerMember(
          MemberType.MEMBER,
          "ipfs://dave",
          makeGeoLocation("FR", "75"),
          ethers.ZeroAddress,
          ethers.ZeroAddress,
          0,
          attBudget.attestation,
          attBudget.signature,
        ),
    ).to.be.revertedWithCustomError(treasury, "BudgetExceeded");

    // Honorary statuses: MODERATOR_ROLE only
    await expect(
      membershipRegistry.connect(bob).setMemberStatus(carol.address, MemberStatus.FOUNDER),
    ).to.be.revertedWithCustomError(membershipRegistry, "AccessControlUnauthorizedAccount");
    await membershipRegistry.connect(adminMultisig).setMemberStatus(carol.address, MemberStatus.FOUNDER);
    expect((await membershipRegistry.getProfile(carol.address)).status).to.equal(MemberStatus.FOUNDER);

    // Reject MemberType.NONE
    const attNone = await signPaymentAttestation(
      ethers,
      await membershipRegistry.getAddress(),
      foundationSigner,
      {
        member: bob.address,
        fiatAmountEur: REGISTRATION_FEE_EUR,
        paymentRef: ethers.keccak256(ethers.toUtf8Bytes("type-none")),
        countryCode: "FR",
        subdivisionCode: "75",
        deadline,
        nonce: nextNonce(),
      },
    );
    await expect(
      membershipRegistry
        .connect(bob)
        .registerMember(
          MemberType.NONE,
          "ipfs://bob",
          makeGeoLocation("FR", "75"),
          ethers.ZeroAddress,
          ethers.ZeroAddress,
          0,
          attNone.attestation,
          attNone.signature,
        ),
    ).to.be.revertedWithCustomError(membershipRegistry, "InvalidMemberType");

    // Verification progression & MembershipCard burn lifecycle
    const carolCardId = await ctx.membershipCard.cardOf(carol.address);
    expect(await ctx.membershipCard.cardTypeOf(carolCardId)).to.equal(MemberType.PRIVATE_OPERATOR);
    expect(await ctx.membershipCard.cardStatusOf(carolCardId)).to.equal(MemberStatus.NONE);
    expect(await ctx.membershipCard.tokenURI(carolCardId)).to.equal("ipfs://member-card");
    expect(await ctx.membershipCard.supportsInterface("0x80ac58cd")).to.equal(true); // ERC721

    await membershipRegistry
      .connect(adminMultisig)
      .setVerificationLevel(carol.address, 3, ethers.keccak256(ethers.toUtf8Bytes("kyb-ok")));
    expect(await membershipRegistry.verificationLevelOf(carol.address)).to.equal(3n);

    await expect(ctx.membershipCard.connect(adminMultisig).burnCard(carolCardId))
      .to.emit(ctx.membershipCard, "CardBurned")
      .withArgs(carolCardId, carol.address);
    expect(await ctx.membershipCard.isValid(carolCardId)).to.equal(false);
  });

  it("covers MembershipCard constructor, mint/burn/registry/sync guards, custom URI fallback, and ERC-165 views", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, membershipCard, roles } = ctx;

    const CardFactory = await ethers.getContractFactory("MembershipCard");
    await expect(CardFactory.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(
      CardFactory,
      "ZeroAddressNotAllowed",
    );

    await expect(membershipCard.connect(adminMultisig).setRegistry(ethers.ZeroAddress)).to.be.revertedWithCustomError(
      membershipCard,
      "ZeroAddressNotAllowed",
    );

    await membershipCard.connect(adminMultisig).grantRole(roles.ISSUER_ROLE, adminMultisig.address);
    await expect(
      membershipCard.connect(adminMultisig).mintCard(ethers.ZeroAddress, MemberType.MEMBER, 0, ""),
    ).to.be.revertedWithCustomError(membershipCard, "ZeroAddressNotAllowed");

    // Empty baseURI -> stores custom URI, then burns cleanly
    await membershipCard.connect(adminMultisig).setBaseURI("");
    expect(await membershipCard.baseURI()).to.equal("");
    await membershipCard.connect(adminMultisig).mintCard(alice.address, MemberType.ARTIST, 0, "ipfs://custom-alice");
    const tokenId = await membershipCard.cardOf(alice.address);
    expect(await membershipCard.tokenURI(tokenId)).to.equal("ipfs://custom-alice");

    // Duplicate mint reverts CardAlreadyIssued
    await expect(
      membershipCard.connect(adminMultisig).mintCard(alice.address, MemberType.ARTIST, 0, ""),
    ).to.be.revertedWithCustomError(membershipCard, "CardAlreadyIssued");

    // syncCardStatus valid & invalid
    await membershipCard.connect(adminMultisig).syncCardStatus(tokenId, 1);
    expect(await membershipCard.cardStatusOf(tokenId)).to.equal(1n);
    await expect(membershipCard.connect(adminMultisig).syncCardStatus(999n, 1)).to.be.revertedWithCustomError(
      membershipCard,
      "InvalidCardId",
    );

    // Invalid card ID guards
    await expect(membershipCard.cardTypeOf(999n)).to.be.revertedWithCustomError(membershipCard, "InvalidCardId");
    await expect(membershipCard.cardStatusOf(999n)).to.be.revertedWithCustomError(membershipCard, "InvalidCardId");
    await expect(membershipCard.connect(adminMultisig).burnCard(999n)).to.be.revertedWithCustomError(
      membershipCard,
      "InvalidCardId",
    );

    // supportsInterface (ERC-721 = 0x80ac58cd) & burn cleans up custom URI
    expect(await membershipCard.supportsInterface("0x80ac58cd")).to.equal(true);
    await expect(membershipCard.connect(adminMultisig).burnCard(tokenId)).to.emit(membershipCard, "CardBurned");
  });

  it("covers MembershipRegistry constructor, NotRegistered, admin/oracle/geo/sponsorship/boost guards, and views", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const {
      adminMultisig,
      alice,
      bob,
      carol,
      dave,
      foundationSigner,
      alize,
      walletFactory,
      membershipCard,
      treasury,
      resilienceIndex,
      oracle,
      membershipRegistry,
    } = ctx;

    // Constructor zero-address guard
    const RegFactory = await ethers.getContractFactory("MembershipRegistry");
    const wf = await walletFactory.getAddress();
    const mc = await membershipCard.getAddress();
    const a = await alize.getAddress();
    const tr = await treasury.getAddress();
    const ri = await resilienceIndex.getAddress();
    await expect(RegFactory.deploy(ethers.ZeroAddress, mc, a, tr, ri, adminMultisig.address)).to.be.revertedWithCustomError(RegFactory, "ZeroAddressNotAllowed");

    // NotRegistered guards
    const paris = makeGeoLocation("FR", "75");
    await expect(membershipRegistry.connect(adminMultisig).setMemberActiveState(alice.address, true)).to.be.revertedWithCustomError(membershipRegistry, "NotRegistered");
    await expect(membershipRegistry.connect(adminMultisig).setMemberStatus(alice.address, 1)).to.be.revertedWithCustomError(membershipRegistry, "NotRegistered");
    await expect(membershipRegistry.connect(adminMultisig).setVerificationLevel(alice.address, 1, ethers.ZeroHash)).to.be.revertedWithCustomError(membershipRegistry, "NotRegistered");
    await expect(membershipRegistry.connect(adminMultisig).setMemberLocation(alice.address, paris)).to.be.revertedWithCustomError(membershipRegistry, "NotRegistered");
    await expect(membershipRegistry.memberLocationOf(alice.address)).to.be.revertedWithCustomError(membershipRegistry, "NotRegistered");

    // Admin guards: fee config sum, zero addresses, invalid member types, boostable & couponTarget setters
    await expect(
      membershipRegistry.connect(adminMultisig).setFeeConfig({
        registrationFeeEur: 30n * 10n ** 18n,
        foundationShareBps: 5000,
        memberShareBps: 1000,
        collectivelyBoostShareBps: 1000,
      }),
    ).to.be.revertedWithCustomError(membershipRegistry, "InvalidFeeDistribution");
    await expect(membershipRegistry.connect(adminMultisig).setPriceOracle(ethers.ZeroAddress)).to.be.revertedWithCustomError(membershipRegistry, "ZeroAddressNotAllowed");
    await expect(membershipRegistry.connect(adminMultisig).setFoundationPaymentSigner(ethers.ZeroAddress)).to.be.revertedWithCustomError(membershipRegistry, "ZeroAddressNotAllowed");
    await expect(membershipRegistry.connect(adminMultisig).setStakingContract(ethers.ZeroAddress)).to.be.revertedWithCustomError(membershipRegistry, "ZeroAddressNotAllowed");
    await expect(membershipRegistry.connect(adminMultisig).setSponsorableType(MemberType.NONE, true)).to.be.revertedWithCustomError(membershipRegistry, "InvalidMemberType");
    await expect(membershipRegistry.connect(adminMultisig).setBoostableType(MemberType.NONE, true)).to.be.revertedWithCustomError(membershipRegistry, "InvalidMemberType");
    await expect(membershipRegistry.connect(adminMultisig).setCouponTargetType(MemberType.NONE, true)).to.be.revertedWithCustomError(membershipRegistry, "InvalidMemberType");
    await expect(membershipRegistry.connect(adminMultisig).setBoostableType(MemberType.EXHIBITION_VENUE, true)).to.emit(membershipRegistry, "BoostableTypeUpdated");
    await expect(membershipRegistry.connect(adminMultisig).setCouponTargetType(MemberType.ARTIST, true)).to.emit(membershipRegistry, "CouponTargetTypeUpdated");

    // Batch size & geo validation guards
    await expect(membershipRegistry.connect(adminMultisig).setRegionSupportBatch("0x4652", [], true)).to.be.revertedWithCustomError(membershipRegistry, "InvalidBatchSize");
    await expect(membershipRegistry.connect(adminMultisig).setSubdivisionSupportBatch("0x4652", [], [], true)).to.be.revertedWithCustomError(membershipRegistry, "InvalidBatchSize");
    await expect(membershipRegistry.connect(adminMultisig).setSubdivisionSupportBatch("0x4652", ["0x313100"], [], true)).to.be.revertedWithCustomError(membershipRegistry, "InvalidBatchSize");
    await expect(membershipRegistry.connect(adminMultisig).setRegionSupport("0x3132", "0x313100", true)).to.be.revertedWithCustomError(membershipRegistry, "UnsupportedCountry");
    await expect(membershipRegistry.connect(adminMultisig).setSubdivisionSupport("0x3132", "0x313100", "0x373500", true)).to.be.revertedWithCustomError(membershipRegistry, "UnsupportedCountry");
    await expect(membershipRegistry.connect(adminMultisig).setSubdivisionSupport("0x4652", "0x616200", "0x373500", true)).to.be.revertedWithCustomError(membershipRegistry, "UnsupportedRegion");
    await expect(membershipRegistry.connect(adminMultisig).setSubdivisionSupport("0x4652", "0x5a5a00", "0x373500", true)).to.be.revertedWithCustomError(membershipRegistry, "UnsupportedRegion");

    expect(await membershipRegistry.isSupportedRegion("0x5a5a", "0x313100")).to.equal(false);
    expect(await membershipRegistry.isSupportedRegion("0x4652", "0x000000")).to.equal(false);
    expect(await membershipRegistry.isSupportedRegion("0x4652", "0x616200")).to.equal(false);
    expect(await membershipRegistry.isSupportedLocation("0x5a5a", "0x000000", "0x000000")).to.equal(false);
    expect(await membershipRegistry.isSupportedLocation("0x4652", "0x5a5a00", "0x373500")).to.equal(false);

    // Register bob as EXHIBITION_VENUE -> isBoostable true, then test boost/donation/attestation/oracle/geo guards
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.EXHIBITION_VENUE });
    expect(await membershipRegistry.isBoostable(bob.address)).to.equal(true);

    const latest = await ethers.provider.getBlock("latest");
    const buildAttest = async (memberAddr: string, loc: { countryCode: string; regionCode: string; subdivisionCode: string }) => {
      const geoKey = ethers.keccak256(
        ethers.AbiCoder.defaultAbiCoder().encode(["bytes2", "bytes3", "bytes3"], [loc.countryCode, loc.regionCode, loc.subdivisionCode]),
      );
      const payment = {
        member: memberAddr,
        fiatAmountEur: 30n * 10n ** 18n,
        paymentRef: ethers.keccak256(ethers.toUtf8Bytes(`reg-guard-${nextNonce()}`)),
        locationHash: geoKey,
        deadline: BigInt(latest!.timestamp) + 3600n,
        nonce: nextNonce(),
      };
      const { chainId } = await ethers.provider.getNetwork();
      const sig = await foundationSigner.signTypedData(
        { name: "AlizeMembershipRegistry", version: "1", chainId, verifyingContract: await membershipRegistry.getAddress() },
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
      return { payment, sig };
    };

    // donationShareBps > 10000 & inactive boostBeneficiary & wrong attestation member
    const p1 = await buildAttest(alice.address, paris);
    await expect(membershipRegistry.connect(alice).registerMember(MemberType.MEMBER, "", paris, ethers.ZeroAddress, bob.address, 10001, p1.payment, p1.sig)).to.be.revertedWithCustomError(membershipRegistry, "InvalidDonationShareBps");
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(bob.address, false);
    await expect(membershipRegistry.connect(alice).registerMember(MemberType.MEMBER, "", paris, ethers.ZeroAddress, bob.address, 5000, p1.payment, p1.sig)).to.be.revertedWithCustomError(membershipRegistry, "InvalidSoutienBeneficiary");
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(bob.address, true);
    await expect(membershipRegistry.connect(carol).registerMember(MemberType.MEMBER, "", paris, ethers.ZeroAddress, ethers.ZeroAddress, 0, p1.payment, p1.sig)).to.be.revertedWithCustomError(membershipRegistry, "InvalidSignature");

    // Location validation paths during registration: unsupported country, unsupported region, invalid subdivision, unexpected subdivision, unsupported subdivision
    const badC = { countryCode: "0x5a5a", regionCode: "0x000000", subdivisionCode: "0x000000" };
    const pc = await buildAttest(alice.address, badC);
    await expect(membershipRegistry.connect(alice).registerMember(MemberType.MEMBER, "", badC, ethers.ZeroAddress, ethers.ZeroAddress, 0, pc.payment, pc.sig)).to.be.revertedWithCustomError(membershipRegistry, "UnsupportedCountry");

    const badR = { countryCode: "0x4652", regionCode: "0x5a5a00", subdivisionCode: "0x373500" };
    const pr = await buildAttest(alice.address, badR);
    await expect(membershipRegistry.connect(alice).registerMember(MemberType.MEMBER, "", badR, ethers.ZeroAddress, ethers.ZeroAddress, 0, pr.payment, pr.sig)).to.be.revertedWithCustomError(membershipRegistry, "UnsupportedRegion");

    const invSub = { countryCode: "0x4652", regionCode: "0x313100", subdivisionCode: "0x616200" };
    const pi = await buildAttest(alice.address, invSub);
    await expect(membershipRegistry.connect(alice).registerMember(MemberType.MEMBER, "", invSub, ethers.ZeroAddress, ethers.ZeroAddress, 0, pi.payment, pi.sig)).to.be.revertedWithCustomError(membershipRegistry, "UnsupportedSubdivision");

    const unRegSub = { countryCode: "0x4652", regionCode: "0x313100", subdivisionCode: "0x393939" };
    const pu = await buildAttest(alice.address, unRegSub);
    await expect(membershipRegistry.connect(alice).registerMember(MemberType.MEMBER, "", unRegSub, ethers.ZeroAddress, ethers.ZeroAddress, 0, pu.payment, pu.sig)).to.be.revertedWithCustomError(membershipRegistry, "UnsupportedSubdivision");

    await membershipRegistry.connect(adminMultisig).setCountrySupport("0x4c55", true, false); // LU with 0 subdivisions
    const unexpSub = { countryCode: "0x4c55", regionCode: "0x000000", subdivisionCode: "0x303100" };
    const pux = await buildAttest(alice.address, unexpSub);
    await expect(membershipRegistry.connect(alice).registerMember(MemberType.MEMBER, "", unexpSub, ethers.ZeroAddress, ethers.ZeroAddress, 0, pux.payment, pux.sig)).to.be.revertedWithCustomError(membershipRegistry, "UnexpectedSubdivision");

    // Oracle deviation & non-positive price guards
    await membershipRegistry.connect(adminMultisig).setMaxOracleDeviationBps(1000, 25_000_000n);
    await oracle.setPrice(35_000_000n);
    await expect(membershipRegistry.connect(alice).registerMember(MemberType.MEMBER, "", paris, ethers.ZeroAddress, ethers.ZeroAddress, 0, p1.payment, p1.sig)).to.be.revertedWithCustomError(membershipRegistry, "InvalidOraclePrice");
    await oracle.setPrice(0n);
    await expect(membershipRegistry.connect(alice).registerMember(MemberType.MEMBER, "", paris, ethers.ZeroAddress, ethers.ZeroAddress, 0, p1.payment, p1.sig)).to.be.revertedWithCustomError(membershipRegistry, "InvalidOraclePrice");
    await oracle.setPrice(25_000_000n);

    // Sponsorship caps: cap == 0, rolling window 2nd sponsor, and lifetime cap (periodDuration == 0)
    await membershipRegistry.connect(adminMultisig).setSponsorshipCap(0, 3600);
    await expect(membershipRegistry.connect(alice).registerMember(MemberType.MEMBER, "", paris, bob.address, ethers.ZeroAddress, 0, p1.payment, p1.sig)).to.be.revertedWithCustomError(membershipRegistry, "SponsorshipCapReached");
    await membershipRegistry.connect(adminMultisig).setSponsorshipCap(2, 3600);
    await membershipRegistry.connect(alice).registerMember(MemberType.MEMBER, "", paris, bob.address, ethers.ZeroAddress, 0, p1.payment, p1.sig);
    const p2 = await buildAttest(carol.address, paris);
    await membershipRegistry.connect(carol).registerMember(MemberType.MEMBER, "", paris, bob.address, ethers.ZeroAddress, 0, p2.payment, p2.sig); // 2nd in window

    await membershipRegistry.connect(adminMultisig).setSponsorshipCap(1, 0); // lifetime cap
    const p3 = await buildAttest(dave.address, paris);
    await membershipRegistry.connect(dave).registerMember(MemberType.MEMBER, "", paris, alice.address, ethers.ZeroAddress, 0, p3.payment, p3.sig);
    const p4 = await buildAttest(ctx.eve.address, paris);
    await expect(membershipRegistry.connect(ctx.eve).registerMember(MemberType.MEMBER, "", paris, alice.address, ethers.ZeroAddress, 0, p4.payment, p4.sig)).to.be.revertedWithCustomError(membershipRegistry, "SponsorshipCapReached");
  });
  });
});
