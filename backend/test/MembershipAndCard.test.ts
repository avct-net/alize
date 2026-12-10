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
});
