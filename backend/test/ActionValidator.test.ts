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

describe("ActionValidator", function () {
  describe("ECDSA & ERC-1271 validation", function () {
  it("validates ECDSA QR AccessRequest, pays rewards from reserve, and moves member into counted IRC counters", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { alice, bob, alize, treasury, actionValidator, resilienceIndex } = ctx;

    const { cardId } = await registerTestMember(ethers, ctx, alice, { memberType: MemberType.MEMBER });
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.EXHIBITION_VENUE });

    const treasuryBefore = await alize.balanceOf(await treasury.getAddress());
    const reserveBefore = await actionValidator.rewardReserve();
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

    await expect(actionValidator.connect(bob).validateAction(req, sig)).to.emit(actionValidator, "ActionValidated");

    expect(await alize.balanceOf(alice.address)).to.equal(2n * 10n ** 18n);
    expect(await alize.balanceOf(bob.address)).to.equal(2n * 10n ** 18n);
    expect(await alize.balanceOf(await treasury.getAddress())).to.equal(treasuryBefore + 1n * 10n ** 18n);
    expect(await actionValidator.rewardReserve()).to.equal(reserveBefore - 5n * 10n ** 18n);
    expect(await resilienceIndex.isCountedMember(alice.address)).to.equal(true);
  });

  it("validates ERC-1271 smart contract signatures via SignatureChecker", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { alice, bob, foundationSigner, membershipRegistry, actionValidator } = ctx;

    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.EXHIBITION_VENUE });

    // Deploy MockERC1271Wallet owned by alice and register the contract itself as a member!
    const smartWallet = await ethers.deployContract("MockERC1271Wallet", [alice.address]);
    const smartAddr = await smartWallet.getAddress();

    const latest = await ethers.provider.getBlock("latest");
    const deadline = BigInt(latest!.timestamp) + 3600n;
    const nonce = nextNonce();
    const { chainId } = await ethers.provider.getNetwork();

    const geoKey = ethers.keccak256(
      ethers.AbiCoder.defaultAbiCoder().encode(["bytes2", "bytes3", "bytes3"], ["0x4652", "0x313100", "0x373500"]),
    );
    const payment = {
      member: smartAddr,
      fiatAmountEur: 30n * 10n ** 18n,
      paymentRef: ethers.keccak256(ethers.toUtf8Bytes("erc1271-reg")),
      locationHash: geoKey,
      deadline,
      nonce,
    };
    const regSig = await foundationSigner.signTypedData(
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

    // Impersonate smart contract to register itself
    await networkHelpers.setBalance(smartAddr, 10n ** 18n);
    const smartSigner = await ethers.getImpersonatedSigner(smartAddr);
    await membershipRegistry
      .connect(smartSigner)
      .registerMember(
        MemberType.ARTIST,
        "ipfs://smart",
        makeGeoLocation("FR", "75"),
        ethers.ZeroAddress,
        ethers.ZeroAddress,
        0,
        payment,
        regSig,
      );
    if (!(await membershipRegistry.isActive(smartAddr))) {
      await membershipRegistry.connect(ctx.adminMultisig).setMemberActiveState(smartAddr, true);
    }

    const cardId = (await membershipRegistry.getProfile(smartAddr)).cardId;
    const req = {
      member: smartAddr,
      cardId,
      serviceId: 1n,
      venue: bob.address,
      location: makeGeoLocation("FR", "75"),
      nonce: nextNonce(),
      deadline,
    };

    // Signed by EOA alice, verified via smartWallet.isValidSignature
    const sig = await signAccessRequest(ethers, await actionValidator.getAddress(), alice, req);
    await expect(actionValidator.connect(bob).validateAction(req, sig)).to.emit(actionValidator, "ActionValidated");
  });
  });

  describe("Security & revert guards", function () {
  it("reverts on expired deadline, replayed nonce, invalid signature, suspended member, and insufficient reserve", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, carol, membershipRegistry, actionValidator } = ctx;

    const { cardId } = await registerTestMember(ethers, ctx, alice, { memberType: MemberType.MEMBER });
    await registerTestMember(ethers, ctx, bob, { memberType: MemberType.EXHIBITION_VENUE });

    const latest = await ethers.provider.getBlock("latest");
    const loc = makeGeoLocation("FR", "75");

    // 1. DeadlineExpired
    const expReq = {
      member: alice.address,
      cardId,
      serviceId: 1n,
      venue: bob.address,
      location: loc,
      nonce: nextNonce(),
      deadline: BigInt(latest!.timestamp) - 1n,
    };
    const expSig = await signAccessRequest(ethers, await actionValidator.getAddress(), alice, expReq);
    await expect(actionValidator.connect(bob).validateAction(expReq, expSig)).to.be.revertedWithCustomError(
      actionValidator,
      "DeadlineExpired",
    );

    // 2. InvalidSignature (signed by carol)
    const badReq = {
      member: alice.address,
      cardId,
      serviceId: 1n,
      venue: bob.address,
      location: loc,
      nonce: nextNonce(),
      deadline: BigInt(latest!.timestamp) + 3600n,
    };
    const badSig = await signAccessRequest(ethers, await actionValidator.getAddress(), carol, badReq);
    await expect(actionValidator.connect(bob).validateAction(badReq, badSig)).to.be.revertedWithCustomError(
      actionValidator,
      "InvalidSignature",
    );

    // 3. NonceAlreadyUsed
    const validSig = await signAccessRequest(ethers, await actionValidator.getAddress(), alice, badReq);
    await actionValidator.connect(bob).validateAction(badReq, validSig);
    await expect(actionValidator.connect(bob).validateAction(badReq, validSig)).to.be.revertedWithCustomError(
      actionValidator,
      "NonceAlreadyUsed",
    );

    // 4. MemberNotActive
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(alice.address, false);
    const suspReq = { ...badReq, nonce: nextNonce() };
    const suspSig = await signAccessRequest(ethers, await actionValidator.getAddress(), alice, suspReq);
    await expect(actionValidator.connect(bob).validateAction(suspReq, suspSig)).to.be.revertedWithCustomError(
      actionValidator,
      "MemberNotActive",
    );

    // 5. InsufficientRewardReserve
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(alice.address, true);
    await actionValidator.connect(adminMultisig).setServiceRewardConfig(99, 1_000_000n * 10n ** 18n, 0, 0);
    const bigReq = { ...badReq, serviceId: 99n, nonce: nextNonce() };
    const bigSig = await signAccessRequest(ethers, await actionValidator.getAddress(), alice, bigReq);
    await expect(actionValidator.connect(bob).validateAction(bigReq, bigSig)).to.be.revertedWithCustomError(
      actionValidator,
      "InsufficientRewardReserve",
    );
  });

  it("covers constructor guards, zero-venue reward routing, unsupported geo paths, hosting/realization guards, fundRewardReserve, and config views", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, alize, membershipCard, membershipRegistry, resilienceIndex, treasury, actionValidator } = ctx;

    const ValidatorFactory = await ethers.getContractFactory("ActionValidator");
    const aAddr = await alize.getAddress();
    const mcAddr = await membershipCard.getAddress();
    const mrAddr = await membershipRegistry.getAddress();
    const riAddr = await resilienceIndex.getAddress();
    const trAddr = await treasury.getAddress();
    await expect(ValidatorFactory.deploy(ethers.ZeroAddress, mcAddr, mrAddr, riAddr, trAddr, adminMultisig.address)).to.be.revertedWithCustomError(ValidatorFactory, "ZeroAddressNotAllowed");
    await expect(ValidatorFactory.deploy(aAddr, ethers.ZeroAddress, mrAddr, riAddr, trAddr, adminMultisig.address)).to.be.revertedWithCustomError(ValidatorFactory, "ZeroAddressNotAllowed");
    await expect(ValidatorFactory.deploy(aAddr, mcAddr, ethers.ZeroAddress, riAddr, trAddr, adminMultisig.address)).to.be.revertedWithCustomError(ValidatorFactory, "ZeroAddressNotAllowed");
    await expect(ValidatorFactory.deploy(aAddr, mcAddr, mrAddr, ethers.ZeroAddress, trAddr, adminMultisig.address)).to.be.revertedWithCustomError(ValidatorFactory, "ZeroAddressNotAllowed");
    await expect(ValidatorFactory.deploy(aAddr, mcAddr, mrAddr, riAddr, ethers.ZeroAddress, adminMultisig.address)).to.be.revertedWithCustomError(ValidatorFactory, "ZeroAddressNotAllowed");
    await expect(ValidatorFactory.deploy(aAddr, mcAddr, mrAddr, riAddr, trAddr, ethers.ZeroAddress)).to.be.revertedWithCustomError(ValidatorFactory, "ZeroAddressNotAllowed");

    const { cardId } = await registerTestMember(ethers, ctx, alice, { memberType: MemberType.MEMBER });
    const latest = await ethers.provider.getBlock("latest");
    const deadline = BigInt(latest!.timestamp) + 3600n;
    const validLoc = makeGeoLocation("FR", "75");
    const badCountryLoc = { countryCode: "0x5a5a", regionCode: "0x000000", subdivisionCode: "0x000000" };
    const badSubLoc = { countryCode: "0x4652", regionCode: "0x313100", subdivisionCode: "0x393939" };

    // validateAction: zero member, invalid cardId, unsupported country, unsupported subdivision
    await expect(
      actionValidator.validateAction({ member: ethers.ZeroAddress, cardId, serviceId: 1n, venue: ethers.ZeroAddress, location: validLoc, nonce: nextNonce(), deadline }, "0x"),
    ).to.be.revertedWithCustomError(actionValidator, "ZeroAddressNotAllowed");
    await expect(
      actionValidator.validateAction({ member: alice.address, cardId: 999n, serviceId: 1n, venue: ethers.ZeroAddress, location: validLoc, nonce: nextNonce(), deadline }, "0x"),
    ).to.be.revertedWithCustomError(actionValidator, "InvalidCardId");
    await expect(
      actionValidator.validateAction({ member: alice.address, cardId, serviceId: 1n, venue: ethers.ZeroAddress, location: badCountryLoc, nonce: nextNonce(), deadline }, "0x"),
    ).to.be.revertedWithCustomError(actionValidator, "UnsupportedCountry");
    await expect(
      actionValidator.validateAction({ member: alice.address, cardId, serviceId: 1n, venue: ethers.ZeroAddress, location: badSubLoc, nonce: nextNonce(), deadline }, "0x"),
    ).to.be.revertedWithCustomError(actionValidator, "UnsupportedSubdivision");

    // venue == address(0) routes venueReward to treasury
    const treasuryBefore = await alize.balanceOf(trAddr);
    const noVenueReq = { member: alice.address, cardId, serviceId: 1n, venue: ethers.ZeroAddress, location: validLoc, nonce: nextNonce(), deadline };
    const noVenueSig = await signAccessRequest(ethers, await actionValidator.getAddress(), alice, noVenueReq);
    await expect(actionValidator.validateAction(noVenueReq, noVenueSig)).to.emit(actionValidator, "ActionValidated");
    // venueReward (2 ALZE) + foundationReward (1 ALZE) = 3 ALZE to treasury
    expect(await alize.balanceOf(trAddr)).to.equal(treasuryBefore + 3n * 10n ** 18n);

    // recordRealization & recordCampaignHosting guards
    const rId = ethers.keccak256(ethers.toUtf8Bytes("guard-real"));
    const aId = ethers.keccak256(ethers.toUtf8Bytes("guard-host"));
    await expect(actionValidator.connect(adminMultisig).recordRealization(ethers.ZeroAddress, rId, validLoc)).to.be.revertedWithCustomError(actionValidator, "ZeroAddressNotAllowed");
    await expect(actionValidator.connect(adminMultisig).recordRealization(bob.address, rId, validLoc)).to.be.revertedWithCustomError(actionValidator, "MemberNotActive");
    await expect(actionValidator.connect(adminMultisig).recordRealization(alice.address, rId, badCountryLoc)).to.be.revertedWithCustomError(actionValidator, "UnsupportedCountry");
    await expect(actionValidator.connect(adminMultisig).recordRealization(alice.address, rId, badSubLoc)).to.be.revertedWithCustomError(actionValidator, "UnsupportedSubdivision");

    await expect(actionValidator.connect(adminMultisig).recordCampaignHosting(ethers.ZeroAddress, 1n, aId, validLoc)).to.be.revertedWithCustomError(actionValidator, "ZeroAddressNotAllowed");
    await expect(actionValidator.connect(adminMultisig).recordCampaignHosting(bob.address, 1n, aId, validLoc)).to.be.revertedWithCustomError(actionValidator, "MemberNotActive");
    await expect(actionValidator.connect(adminMultisig).recordCampaignHosting(alice.address, 1n, aId, badCountryLoc)).to.be.revertedWithCustomError(actionValidator, "UnsupportedCountry");
    await expect(actionValidator.connect(adminMultisig).recordCampaignHosting(alice.address, 1n, aId, badSubLoc)).to.be.revertedWithCustomError(actionValidator, "UnsupportedSubdivision");

    // fundRewardReserve zero & valid + config views
    await expect(actionValidator.connect(alice).fundRewardReserve(0n)).to.be.revertedWithCustomError(actionValidator, "ZeroAmountNotAllowed");
    await treasury.connect(adminMultisig).fundRewardReserve(alice.address, 10n * 10n ** 18n);
    await alize.connect(alice).approve(await actionValidator.getAddress(), 10n * 10n ** 18n);
    await expect(actionValidator.connect(alice).fundRewardReserve(10n * 10n ** 18n)).to.emit(actionValidator, "ServiceReserveFunded");

    const rule = await actionValidator.getServiceLocationRule(1n);
    expect(rule.configured).to.equal(true);
    const rewardCfg = await actionValidator.getServiceRewardConfig(1n);
    expect(rewardCfg.memberReward).to.equal(2n * 10n ** 18n);
  });
  });
});
