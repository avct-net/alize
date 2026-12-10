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
});
