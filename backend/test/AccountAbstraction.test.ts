import { expect } from "chai";
import { network } from "hardhat";
import {
  makeDeployFixture,
  registerTestMember,
  signPaymentAttestation,
  signAccessRequest,
  makeGeoLocation,
  nextNonce,
  MemberType,
  REGISTRATION_FEE_EUR,
} from "./helpers.js";

const { ethers, networkHelpers } = await network.create();
const deployFixture = makeDeployFixture(ethers);

function packUint128Pair(high: bigint, low: bigint): string {
  return ethers.solidityPacked(["uint128", "uint128"], [high, low]);
}

function packPaymasterAndData(
  paymaster: string,
  verifGas: bigint,
  postOpGas: bigint,
  validUntil: number,
  validAfter: number,
  signature: string,
): string {
  return ethers.solidityPacked(
    ["address", "uint128", "uint128", "uint48", "uint48", "bytes"],
    [paymaster, verifGas, postOpGas, validUntil, validAfter, signature],
  );
}

/**
 * Builds EIP-1167 minimal proxy creation bytecode pointing to `implementation`
 * so we can test `AlizeSmartAccount.initialize(address(0))` directly on an
 * uninitialized clone without adding test-only Solidity contracts.
 */
function buildEip1167CreationCode(implementation: string): string {
  const impl = implementation.toLowerCase().replace(/^0x/, "");
  // 10-byte creation prefix + 45-byte EIP-1167 runtime bytecode
  return `0x3d602d80600a3d3981f3363d3d373d3d3d363d73${impl}5af43d82803e903d91602b57fd5bf3`;
}

describe("ERC-4337 v0.7 Account Abstraction (AlizeSmartAccount + Factory + VerifyingPaymaster + EntryPointV07)", function () {
  async function deployAAFixture() {
    const core = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, foundationSigner, membershipRegistry, actionValidator, alizeStaking } = core;

    const entryPoint = await ethers.deployContract("AlizeEntryPointV07", [], adminMultisig);
    await entryPoint.waitForDeployment();

    const factory = await ethers.deployContract(
      "AlizeSmartAccountFactory",
      [await entryPoint.getAddress()],
      adminMultisig,
    );
    await factory.waitForDeployment();

    const paymaster = await ethers.deployContract(
      "AlizeVerifyingPaymaster",
      [await entryPoint.getAddress(), adminMultisig.address, foundationSigner.address],
      adminMultisig,
    );
    await paymaster.waitForDeployment();

    await paymaster.connect(adminMultisig).setAllowedTarget(await membershipRegistry.getAddress(), true);
    await paymaster.connect(adminMultisig).setAllowedTarget(await actionValidator.getAddress(), true);
    await paymaster.connect(adminMultisig).setAllowedTarget(await alizeStaking.getAddress(), true);
    await paymaster.connect(adminMultisig).setEnforceTargetWhitelist(true);

    // Fund Paymaster deposit + bundler stake on EntryPoint
    await paymaster.connect(adminMultisig).deposit({ value: ethers.parseEther("1") });
    await paymaster.connect(adminMultisig).addStake(86_400, { value: ethers.parseEther("0.1") });

    return { ...core, entryPoint, factory, paymaster };
  }

  // ---------------------------------------------------------------------------
  // End-to-end sponsored flow
  // ---------------------------------------------------------------------------
  describe("End-to-end sponsored UserOperation & ERC-1271", function () {
    it("deploys AlizeSmartAccount atomically via sponsored UserOp, registers member (ERC721Holder), and validates ERC-1271 QR action", async function () {
      const ctx = await networkHelpers.loadFixture(deployAAFixture);
      const {
        adminMultisig,
        foundationSigner,
        bob,
        carol,
        alize,
        membershipCard,
        membershipRegistry,
        actionValidator,
        resilienceIndex,
        entryPoint,
        factory,
        paymaster,
      } = ctx;

      // Register bob as an active FR-75 EXHIBITION_VENUE so the AA member can scan a QR there
      await registerTestMember(ethers, ctx, bob, {
        memberType: MemberType.EXHIBITION_VENUE,
        countryCode: "FR",
        subdivisionCode: "75",
      });

      // Fresh gasless EOA owner (0 native balance!) controlling an AlizeSmartAccount
      const aaOwner = ethers.Wallet.createRandom();
      const salt = 0n;
      const sender = await factory.getAccountAddress(aaOwner.address, salt);
      expect(await ethers.provider.getBalance(sender)).to.equal(0n);
      expect(await ethers.provider.getCode(sender)).to.equal("0x");

      const latest = await ethers.provider.getBlock("latest");
      const nowTs = latest!.timestamp;
      const deadline = BigInt(nowTs + 3600);

      // 1. Foundation EIP-712 payment attestation targeting the counterfactual Smart Account address
      const { attestation, signature: paymentSig } = await signPaymentAttestation(
        ethers,
        await membershipRegistry.getAddress(),
        foundationSigner,
        {
          member: sender,
          fiatAmountEur: REGISTRATION_FEE_EUR,
          paymentRef: ethers.keccak256(ethers.toUtf8Bytes("aa-sponsored-reg-1")),
          countryCode: "FR",
          subdivisionCode: "75",
          deadline,
          nonce: nextNonce(),
        },
      );

      const registerCalldata = membershipRegistry.interface.encodeFunctionData("registerMember", [
        MemberType.MEMBER,
        "",
        makeGeoLocation("FR", "75"),
        ethers.ZeroAddress,
        bob.address,
        5000,
        attestation,
        paymentSig,
      ]);

      const accountIface = (await ethers.getContractFactory("AlizeSmartAccount")).interface;
      const execCalldata = accountIface.encodeFunctionData("execute", [
        await membershipRegistry.getAddress(),
        0n,
        registerCalldata,
      ]);

      const factoryAddr = factory.target as string;
      const initCode = ethers.solidityPacked(
        ["address", "bytes"],
        [factoryAddr, factory.interface.encodeFunctionData("createAccount", [aaOwner.address, salt])],
      );

      const validUntil = nowTs + 600;
      const validAfter = nowTs - 60;
      const pmVerifGas = 150_000n;
      const pmPostOpGas = 80_000n;

      // Build draft UserOp for Paymaster signing
      const draftOp = {
        sender,
        nonce: await entryPoint.getNonce(sender, 0n),
        initCode,
        callData: execCalldata,
        accountGasLimits: packUint128Pair(400_000n, 3_000_000n),
        preVerificationGas: 50_000n,
        gasFees: packUint128Pair(1n, 10_000_000_000n),
        paymasterAndData: "0x",
        signature: "0x",
      };

      const pmHash = await paymaster.getHash(draftOp, validUntil, validAfter);
      const pmSig = await foundationSigner.signMessage(ethers.getBytes(pmHash));
      const paymasterAndData = packPaymasterAndData(
        await paymaster.getAddress(),
        pmVerifGas,
        pmPostOpGas,
        validUntil,
        validAfter,
        pmSig,
      );

      const userOp = { ...draftOp, paymasterAndData };
      const userOpHash = await entryPoint.getUserOpHash(userOp);
      userOp.signature = await aaOwner.signMessage(ethers.getBytes(userOpHash));

      const pmDepositBefore = await paymaster.getDeposit();

      // Bundler (carol) submits handleOps -> deploys SmartAccount, sponsors gas, registers member atomically!
      const handleTx = await entryPoint.connect(carol).handleOps([userOp], carol.address);
      const rcpt = await handleTx.wait();
      for (const log of rcpt!.logs) {
        try {
          const parsed = entryPoint.interface.parseLog(log);
          if (parsed?.name === "UserOperationRevertReason") {
            throw new Error(`Inner UserOp reverted: ${parsed.args.revertReason}`);
          }
        } catch (e) {
          if (e instanceof Error && e.message.startsWith("Inner UserOp reverted:")) throw e;
        }
      }
      await expect(handleTx)
        .to.emit(entryPoint, "AccountDeployed")
        .and.to.emit(entryPoint, "UserOperationEvent")
        .and.to.emit(paymaster, "UserOpSponsored");

      // SmartAccount deployed, owns Soulbound MembershipCard & AlizeWallet with 36 ALZE
      expect(await ethers.provider.getCode(sender)).to.not.equal("0x");
      const profile = await membershipRegistry.getProfile(sender);
      expect(profile.memberType).to.equal(BigInt(MemberType.MEMBER));
      expect(profile.isActive).to.equal(true);
      expect(await membershipCard.ownerOf(profile.cardId)).to.equal(sender);
      expect(await alize.balanceOf(profile.wallet)).to.equal(36n * 10n ** 18n);
      expect(await paymaster.getDeposit()).to.be.lessThan(pmDepositBefore);

      // 2. ERC-1271 QR AccessRequest signed by aaOwner, verified on-chain via AlizeSmartAccount.isValidSignature
      const qrReq = {
        member: sender,
        cardId: profile.cardId,
        serviceId: 1n,
        venue: bob.address,
        location: makeGeoLocation("FR", "75"),
        nonce: nextNonce(),
        deadline: BigInt(nowTs + 3600),
      };
      const qrSig = await signAccessRequest(ethers, await actionValidator.getAddress(), aaOwner, qrReq);
      await expect(actionValidator.connect(bob).validateAction(qrReq, qrSig)).to.emit(
        actionValidator,
        "ActionValidated",
      );

      expect(await alize.balanceOf(sender)).to.equal(2n * 10n ** 18n);
      expect(await resilienceIndex.isCountedMember(sender)).to.equal(true);

      // Nonce incremented to 1 on EntryPoint
      expect(await entryPoint.getNonce(sender, 0n)).to.equal(1n);
      expect(await adminMultisig.getAddress()).to.not.equal(ethers.ZeroAddress);
    });
  });

  // ---------------------------------------------------------------------------
  // AlizeSmartAccountFactory unit tests
  // ---------------------------------------------------------------------------
  describe("AlizeSmartAccountFactory", function () {
    it("reverts constructor on zero entryPoint address", async function () {
      const ctx = await networkHelpers.loadFixture(deployAAFixture);
      const Factory = await ethers.getContractFactory("AlizeSmartAccountFactory", ctx.adminMultisig);
      await expect(Factory.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(Factory, "ZeroAddressNotAllowed");
    });

    it("reverts createAccount on zero owner, deploys deterministically, and is idempotent", async function () {
      const { factory, alice } = await networkHelpers.loadFixture(deployAAFixture);

      await expect(factory.createAccount(ethers.ZeroAddress, 0n)).to.be.revertedWithCustomError(
        factory,
        "ZeroAddressNotAllowed",
      );

      const predicted0 = await factory.getAccountAddress(alice.address, 0n);
      const predicted1 = await factory.getAccountAddress(alice.address, 1n);
      expect(predicted0).to.not.equal(predicted1);
      expect(await factory.getFunction("getAddress(address,uint256)")(alice.address, 0n)).to.equal(predicted0);

      // First call deploys and emits SmartAccountCreated
      await expect(factory.createAccount(alice.address, 0n))
        .to.emit(factory, "SmartAccountCreated")
        .withArgs(predicted0, alice.address, 0n);

      // Second call is idempotent: returns same address and emits nothing
      const returnedAddr = await factory.createAccount.staticCall(alice.address, 0n);
      expect(returnedAddr).to.equal(predicted0);
      await expect(factory.createAccount(alice.address, 0n)).to.not.emit(factory, "SmartAccountCreated");
    });
  });

  // ---------------------------------------------------------------------------
  // AlizeSmartAccount unit tests
  // ---------------------------------------------------------------------------
  describe("AlizeSmartAccount", function () {
    it("reverts constructor on zero entryPoint and prevents initializing master implementation or zero owner", async function () {
      const { adminMultisig, factory, alice } = await networkHelpers.loadFixture(deployAAFixture);

      const SmartAccountFactory = await ethers.getContractFactory("AlizeSmartAccount", adminMultisig);
      await expect(SmartAccountFactory.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(
        SmartAccountFactory,
        "ZeroAddressNotAllowed",
      );

      // Master implementation has initializers disabled
      const implAddr = await factory.accountImplementation();
      const masterImpl = await ethers.getContractAt("AlizeSmartAccount", implAddr);
      await expect(masterImpl.initialize(alice.address)).to.be.revertedWithCustomError(
        masterImpl,
        "InvalidInitialization",
      );

      // Fresh uninitialized EIP-1167 clone rejects address(0) owner
      const deployTx = await adminMultisig.sendTransaction({ data: buildEip1167CreationCode(implAddr) });
      const deployRcpt = await deployTx.wait();
      const rawClone = await ethers.getContractAt("AlizeSmartAccount", deployRcpt!.contractAddress!);
      await expect(rawClone.initialize(ethers.ZeroAddress)).to.be.revertedWithCustomError(
        rawClone,
        "ZeroAddressNotAllowed",
      );

      // Double initialization on deployed account reverts
      await factory.createAccount(alice.address, 0n);
      const acctAddr = await factory.getAccountAddress(alice.address, 0n);
      const account = await ethers.getContractAt("AlizeSmartAccount", acctAddr);
      await expect(account.initialize(alice.address)).to.be.revertedWithCustomError(account, "InvalidInitialization");
    });

    it("supports owner() view, execute, executeBatch, self-call, access control, and revert bubbling", async function () {
      const { entryPoint, factory, alice, bob, other } = await networkHelpers.loadFixture(deployAAFixture);

      await factory.createAccount(alice.address, 0n);
      const acctAddr = await factory.getAccountAddress(alice.address, 0n);
      const account = await ethers.getContractAt("AlizeSmartAccount", acctAddr);

      expect(await account.entryPoint()).to.equal(await entryPoint.getAddress());
      expect(await account.owner()).to.equal(alice.address);

      // Fund smart account with native ETH
      await alice.sendTransaction({ to: acctAddr, value: ethers.parseEther("1") });
      expect(await ethers.provider.getBalance(acctAddr)).to.equal(ethers.parseEther("1"));

      // Unauthorized caller rejected for both execute and executeBatch
      await expect(account.connect(other).execute(bob.address, 0n, "0x"))
        .to.be.revertedWithCustomError(account, "AccountUnauthorized")
        .withArgs(other.address);
      await expect(account.connect(other).executeBatch([bob.address], [0n], ["0x"]))
        .to.be.revertedWithCustomError(account, "AccountUnauthorized")
        .withArgs(other.address);

      // Zero target reverts with ZeroAddressNotAllowed
      await expect(account.connect(alice).execute(ethers.ZeroAddress, 0n, "0x")).to.be.revertedWithCustomError(
        account,
        "ZeroAddressNotAllowed",
      );

      // execute by owner transfers ETH and emits CallExecuted
      const execEthTx = account.connect(alice).execute(bob.address, ethers.parseEther("0.2"), "0x");
      await expect(execEthTx)
        .to.emit(account, "CallExecuted")
        .withArgs(bob.address, ethers.parseEther("0.2"), "0x");
      expect(await ethers.provider.getBalance(acctAddr)).to.equal(ethers.parseEther("0.8"));

      // Self-call (msg.sender == address(this)) succeeds
      const innerTransfer = account.interface.encodeFunctionData("execute", [
        bob.address,
        ethers.parseEther("0.1"),
        "0x",
      ]);
      await expect(account.connect(alice).execute(acctAddr, 0n, innerTransfer)).to.changeEtherBalance(
        ethers,
        bob,
        ethers.parseEther("0.1"),
      );

      // executeBatch length mismatch checks
      await expect(
        account.connect(alice).executeBatch([bob.address, other.address], [0n], ["0x", "0x"]),
      ).to.be.revertedWithCustomError(account, "BatchLengthMismatch");
      await expect(
        account.connect(alice).executeBatch([bob.address, other.address], [0n, 0n], ["0x"]),
      ).to.be.revertedWithCustomError(account, "BatchLengthMismatch");

      // Valid executeBatch transfers ETH to two recipients atomically
      await expect(
        account
          .connect(alice)
          .executeBatch(
            [bob.address, other.address],
            [ethers.parseEther("0.15"), ethers.parseEther("0.05")],
            ["0x", "0x"],
          ),
      ).to.changeEtherBalances(ethers, [bob, other], [ethers.parseEther("0.15"), ethers.parseEther("0.05")]);

      // Revert bubbling with custom error data (calling factory.createAccount(ZeroAddress, 0))
      const factoryAddr = factory.target as string;
      const badCreateCall = factory.interface.encodeFunctionData("createAccount", [ethers.ZeroAddress, 0n]);
      await expect(
        account.connect(alice).execute(factoryAddr, 0n, badCreateCall),
      ).to.be.revertedWithCustomError(factory, "ZeroAddressNotAllowed");

      // Revert with empty revert data wraps in ExecutionFailed("0x")
      await expect(
        account.connect(alice).execute(factoryAddr, 0n, "0xdeadbeef"),
      ).to.be.revertedWithCustomError(account, "ExecutionFailed").withArgs("0x");
    });

    it("validates ERC-1271 signatures for raw digests, eth-signed hashes, and rejects invalid signatures", async function () {
      const { factory, other } = await networkHelpers.loadFixture(deployAAFixture);

      const ownerWallet = ethers.Wallet.createRandom();
      await factory.createAccount(ownerWallet.address, 0n);
      const acctAddr = await factory.getAccountAddress(ownerWallet.address, 0n);
      const account = await ethers.getContractAt("AlizeSmartAccount", acctAddr);

      const digest = ethers.keccak256(ethers.toUtf8Bytes("alize-erc1271-test"));

      // 1. Raw digest signature (e.g. EIP-712)
      const rawSig = ownerWallet.signingKey.sign(digest).serialized;
      expect(await account.isValidSignature(digest, rawSig)).to.equal("0x1626ba7e");

      // 2. eth_sign / personal_sign wrapped hash
      const ethSignedSig = await ownerWallet.signMessage(ethers.getBytes(digest));
      expect(await account.isValidSignature(digest, ethSignedSig)).to.equal("0x1626ba7e");

      // 3. Wrong signer returns 0xffffffff
      const wrongSig = await other.signMessage(ethers.getBytes(digest));
      expect(await account.isValidSignature(digest, wrongSig)).to.equal("0xffffffff");

      // 4. Malformed signature length returns 0xffffffff
      expect(await account.isValidSignature(digest, "0x1234")).to.equal("0xffffffff");
    });
  });

  // ---------------------------------------------------------------------------
  // AlizeVerifyingPaymaster unit & integration tests
  // ---------------------------------------------------------------------------
  describe("AlizeVerifyingPaymaster", function () {
    it("reverts constructor on zero addresses and restricts EntryPoint-only hooks", async function () {
      const { adminMultisig, foundationSigner, entryPoint, paymaster, other } =
        await networkHelpers.loadFixture(deployAAFixture);

      const PM = await ethers.getContractFactory("AlizeVerifyingPaymaster", adminMultisig);
      const epAddr = await entryPoint.getAddress();
      await expect(PM.deploy(ethers.ZeroAddress, adminMultisig.address, foundationSigner.address))
        .to.be.revertedWithCustomError(PM, "ZeroAddressNotAllowed");
      await expect(PM.deploy(epAddr, ethers.ZeroAddress, foundationSigner.address))
        .to.be.revertedWithCustomError(PM, "ZeroAddressNotAllowed");
      await expect(PM.deploy(epAddr, adminMultisig.address, ethers.ZeroAddress))
        .to.be.revertedWithCustomError(PM, "ZeroAddressNotAllowed");

      const dummyOp = {
        sender: other.address,
        nonce: 0n,
        initCode: "0x",
        callData: "0x",
        accountGasLimits: packUint128Pair(100_000n, 100_000n),
        preVerificationGas: 21_000n,
        gasFees: packUint128Pair(1n, 1n),
        paymasterAndData: "0x",
        signature: "0x",
      };

      await expect(paymaster.connect(other).validatePaymasterUserOp(dummyOp, ethers.ZeroHash, 0n))
        .to.be.revertedWithCustomError(paymaster, "OnlyEntryPoint")
        .withArgs(other.address);

      await expect(paymaster.connect(other).postOp(0, "0x", 0n, 0n))
        .to.be.revertedWithCustomError(paymaster, "OnlyEntryPoint")
        .withArgs(other.address);

      // Direct postOp from impersonated EntryPoint with short context decodes sender = address(0)
      await networkHelpers.setBalance(epAddr, ethers.parseEther("1"));
      const epSigner = await ethers.getImpersonatedSigner(epAddr);
      await expect(paymaster.connect(epSigner).postOp(0, "0x1234", 42n, 1n))
        .to.emit(paymaster, "UserOpSponsored")
        .withArgs(ethers.ZeroAddress, 42n, 0);
    });

    it("enforces Paymaster signer validation, target whitelist (execute & executeBatch), expiration, pause/unpause, and malformed data", async function () {
      const ctx = await networkHelpers.loadFixture(deployAAFixture);
      const { adminMultisig, foundationSigner, other, carol, entryPoint, factory, paymaster, membershipRegistry, alizeStaking } =
        ctx;

      const aaOwner = ethers.Wallet.createRandom();
      await factory.createAccount(aaOwner.address, 0n);
      const sender = await factory.getAccountAddress(aaOwner.address, 0n);

      const latest = await ethers.provider.getBlock("latest");
      const nowTs = latest!.timestamp;

      const accountIface = (await ethers.getContractFactory("AlizeSmartAccount")).interface;

      const makeOp = async (
        callData: string,
        signer: typeof foundationSigner,
        validUntil: number,
        validAfter: number = nowTs - 60,
        overridePmSig?: string,
      ) => {
        const draft = {
          sender,
          nonce: await entryPoint.getNonce(sender, 0n),
          initCode: "0x",
          callData,
          accountGasLimits: packUint128Pair(250_000n, 250_000n),
          preVerificationGas: 40_000n,
          gasFees: packUint128Pair(1n, 10_000_000_000n),
          paymasterAndData: "0x",
          signature: "0x",
        };
        const pmHash = await paymaster.getHash(draft, validUntil, validAfter);
        const pmSig = overridePmSig ?? (await signer.signMessage(ethers.getBytes(pmHash)));
        const fullOp = {
          ...draft,
          paymasterAndData: packPaymasterAndData(
            await paymaster.getAddress(),
            120_000n,
            60_000n,
            validUntil,
            validAfter,
            pmSig,
          ),
        };
        const uoHash = await entryPoint.getUserOpHash(fullOp);
        fullOp.signature = await aaOwner.signMessage(ethers.getBytes(uoHash));
        return fullOp;
      };

      const regAddr = await membershipRegistry.getAddress();
      const stakingAddr = await alizeStaking.getAddress();

      // 1. Non-whitelisted target rejected (AA34)
      const forbiddenCalldata = accountIface.encodeFunctionData("execute", [other.address, 0n, "0x"]);
      await expect(
        entryPoint.connect(carol).handleOps([await makeOp(forbiddenCalldata, foundationSigner, nowTs + 300)], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA34 signature error");

      // 2. Calldata shorter than 4 bytes rejected under whitelist
      await expect(entryPoint.connect(carol).handleOps([await makeOp("0x1234", foundationSigner, nowTs + 300)], carol.address))
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA34 signature error");

      // 3. `execute` selector with truncated payload (< 36 bytes) rejected
      const execSelector = accountIface.getFunction("execute")!.selector;
      await expect(
        entryPoint.connect(carol).handleOps([await makeOp(execSelector, foundationSigner, nowTs + 300)], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA34 signature error");

      // 4. Unknown selector rejected under whitelist
      await expect(
        entryPoint.connect(carol).handleOps([await makeOp("0xdeadbeef", foundationSigner, nowTs + 300)], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA34 signature error");

      // 5. executeBatch with empty targets rejected
      const emptyBatch = accountIface.encodeFunctionData("executeBatch", [[], [], []]);
      await expect(
        entryPoint.connect(carol).handleOps([await makeOp(emptyBatch, foundationSigner, nowTs + 300)], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA34 signature error");

      // 6. executeBatch containing a non-whitelisted target rejected
      const mixedBatch = accountIface.encodeFunctionData("executeBatch", [
        [regAddr, other.address],
        [0n, 0n],
        ["0x", "0x"],
      ]);
      await expect(
        entryPoint.connect(carol).handleOps([await makeOp(mixedBatch, foundationSigner, nowTs + 300)], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA34 signature error");

      // 7. executeBatch where ALL targets are whitelisted is accepted and sponsored!
      //    (Inner calls have empty calldata -> inner call reverts, which also exercises PostOpMode.opReverted!)
      const allowedBatch = accountIface.encodeFunctionData("executeBatch", [
        [regAddr, stakingAddr],
        [0n, 0n],
        ["0x", "0x"],
      ]);
      await expect(
        entryPoint.connect(carol).handleOps([await makeOp(allowedBatch, foundationSigner, nowTs + 300)], carol.address),
      )
        .to.emit(entryPoint, "UserOperationRevertReason")
        .and.to.emit(paymaster, "UserOpSponsored");

      // 8. Wrong paymaster signer rejected even on whitelisted target
      const allowedCalldata = accountIface.encodeFunctionData("execute", [regAddr, 0n, "0x"]);
      await expect(
        entryPoint.connect(carol).handleOps([await makeOp(allowedCalldata, other, nowTs + 300)], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA34 signature error");

      // 9. Malformed 65-byte signature (invalid recovery byte) rejected (AA34)
      const invalid65Sig = `0x${"00".repeat(65)}`;
      await expect(
        entryPoint
          .connect(carol)
          .handleOps([await makeOp(allowedCalldata, foundationSigner, nowTs + 300, nowTs - 60, invalid65Sig)], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA34 signature error");

      // 10. Invalid paymasterAndData length (!= 129 bytes) reverts with InvalidPaymasterDataLength inside AA33
      const shortSigOp = await makeOp(allowedCalldata, foundationSigner, nowTs + 300, nowTs - 60, "0x1234");
      await expect(entryPoint.connect(carol).handleOps([shortSigOp], carol.address))
        .to.be.revertedWithCustomError(entryPoint, "FailedOpWithRevert")
        .withArgs(0n, "AA33 reverted", paymaster.interface.encodeErrorResult("InvalidPaymasterDataLength"));

      // 11. Expired validUntil rejected (AA32)
      await expect(
        entryPoint.connect(carol).handleOps([await makeOp(allowedCalldata, foundationSigner, nowTs - 10)], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA32 paymaster expired or not due");

      // 12. Future validAfter rejected (AA32)
      await expect(
        entryPoint
          .connect(carol)
          .handleOps([await makeOp(allowedCalldata, foundationSigner, nowTs + 600, nowTs + 300)], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA32 paymaster expired or not due");

      // 13. Paused paymaster rejected, then unpause restores sponsorship
      await paymaster.connect(adminMultisig).pause();
      await expect(
        entryPoint.connect(carol).handleOps([await makeOp(allowedCalldata, foundationSigner, nowTs + 300)], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA34 signature error");

      await paymaster.connect(adminMultisig).unpause();

      // 14. Disabling target whitelist allows sponsoring arbitrary targets (with validUntil = 0 -> no upper bound)
      await paymaster.connect(adminMultisig).setEnforceTargetWhitelist(false);
      await expect(
        entryPoint.connect(carol).handleOps([await makeOp(forbiddenCalldata, foundationSigner, 0)], carol.address),
      ).to.emit(paymaster, "UserOpSponsored");
    });

    it("manages admin configuration, deposits, receive(), withdrawals, and EntryPoint stake lifecycle", async function () {
      const { adminMultisig, foundationSigner, bob, other, paymaster, entryPoint } =
        await networkHelpers.loadFixture(deployAAFixture);

      // Non-admin reverts on all admin functions
      await expect(paymaster.connect(other).setVerifyingSigner(bob.address)).to.be.revertedWithCustomError(
        paymaster,
        "AccessControlUnauthorizedAccount",
      );
      await expect(paymaster.connect(other).setEnforceTargetWhitelist(false)).to.be.revertedWithCustomError(
        paymaster,
        "AccessControlUnauthorizedAccount",
      );
      await expect(paymaster.connect(other).setAllowedTarget(bob.address, true)).to.be.revertedWithCustomError(
        paymaster,
        "AccessControlUnauthorizedAccount",
      );
      await expect(paymaster.connect(other).pause()).to.be.revertedWithCustomError(
        paymaster,
        "AccessControlUnauthorizedAccount",
      );
      await expect(paymaster.connect(other).unpause()).to.be.revertedWithCustomError(
        paymaster,
        "AccessControlUnauthorizedAccount",
      );
      await expect(paymaster.connect(other).withdrawTo(other.address, 1n)).to.be.revertedWithCustomError(
        paymaster,
        "AccessControlUnauthorizedAccount",
      );
      await expect(paymaster.connect(other).addStake(86_400, { value: 1n })).to.be.revertedWithCustomError(
        paymaster,
        "AccessControlUnauthorizedAccount",
      );
      await expect(paymaster.connect(other).unlockStake()).to.be.revertedWithCustomError(
        paymaster,
        "AccessControlUnauthorizedAccount",
      );
      await expect(paymaster.connect(other).withdrawStake(other.address)).to.be.revertedWithCustomError(
        paymaster,
        "AccessControlUnauthorizedAccount",
      );

      // Zero address checks on setters
      await expect(paymaster.connect(adminMultisig).setVerifyingSigner(ethers.ZeroAddress)).to.be.revertedWithCustomError(
        paymaster,
        "ZeroAddressNotAllowed",
      );
      await expect(
        paymaster.connect(adminMultisig).setAllowedTarget(ethers.ZeroAddress, true),
      ).to.be.revertedWithCustomError(paymaster, "ZeroAddressNotAllowed");

      // Rotate verifyingSigner
      await expect(paymaster.connect(adminMultisig).setVerifyingSigner(bob.address))
        .to.emit(paymaster, "VerifyingSignerUpdated")
        .withArgs(foundationSigner.address, bob.address);
      expect(await paymaster.verifyingSigner()).to.equal(bob.address);

      // Direct ETH transfer to paymaster triggers receive() and increases deposit on EntryPoint
      const depBefore = await paymaster.getDeposit();
      await bob.sendTransaction({ to: await paymaster.getAddress(), value: ethers.parseEther("0.25") });
      expect(await paymaster.getDeposit()).to.equal(depBefore + ethers.parseEther("0.25"));

      // Withdraw part of deposit via Paymaster.withdrawTo
      await expect(
        paymaster.connect(adminMultisig).withdrawTo(bob.address, ethers.parseEther("0.25")),
      ).to.changeEtherBalance(ethers, bob, ethers.parseEther("0.25"));
      expect(await paymaster.getDeposit()).to.equal(depBefore);

      // Unlock stake -> advance past unstakeDelay -> withdrawStake
      const infoBefore = await entryPoint.getDepositInfo(await paymaster.getAddress());
      expect(infoBefore.staked).to.equal(true);
      expect(infoBefore.stake).to.equal(ethers.parseEther("0.1"));

      await expect(paymaster.connect(adminMultisig).unlockStake()).to.emit(entryPoint, "StakeUnlocked");

      await networkHelpers.time.increase(86_401);
      const bobBalBefore = await ethers.provider.getBalance(bob.address);
      await expect(paymaster.connect(adminMultisig).withdrawStake(bob.address)).to.emit(entryPoint, "StakeWithdrawn");
      expect(await ethers.provider.getBalance(bob.address)).to.equal(bobBalBefore + ethers.parseEther("0.1"));

      const infoAfter = await entryPoint.getDepositInfo(await paymaster.getAddress());
      expect(infoAfter.staked).to.equal(false);
      expect(infoAfter.stake).to.equal(0n);
    });

    it("dynamically authorizes each sender's own AlizeWallet via WalletFactory (send/approveSpender only) and sponsors atomic vault->approve->soutenir batch", async function () {
      const ctx = await networkHelpers.loadFixture(deployAAFixture);
      const {
        adminMultisig,
        foundationSigner,
        bob,
        carol,
        other,
        alize,
        walletFactory,
        membershipRegistry,
        alizeStaking,
        entryPoint,
        factory,
        paymaster,
      } = ctx;

      const walletFactoryAddr = await walletFactory.getAddress();
      const alizeAddr = await alize.getAddress();
      const stakingAddr = await alizeStaking.getAddress();

      // Non-admin cannot set walletFactory
      await expect(paymaster.connect(other).setWalletFactory(walletFactoryAddr)).to.be.revertedWithCustomError(
        paymaster,
        "AccessControlUnauthorizedAccount",
      );

      // Admin configures WalletFactory + allows ALZE token contract
      await expect(paymaster.connect(adminMultisig).setWalletFactory(walletFactoryAddr))
        .to.emit(paymaster, "WalletFactoryUpdated")
        .withArgs(ethers.ZeroAddress, walletFactoryAddr);
      await paymaster.connect(adminMultisig).setAllowedTarget(alizeAddr, true);

      // Register bob as an active sponsorable ARTIST (MemberType.ARTIST)
      await registerTestMember(ethers, ctx, bob, {
        memberType: MemberType.ARTIST,
        countryCode: "FR",
        subdivisionCode: "75",
      });
      const bobWalletAddr = await walletFactory.walletOf(bob.address);

      // Register a gasless AA Smart Account member via sponsored UserOp (receives 30% ALZE locked 30d in its AlizeWallet)
      const aaOwner = ethers.Wallet.createRandom();
      const salt = 0n;
      const sender = await factory.getAccountAddress(aaOwner.address, salt);

      const latest = await ethers.provider.getBlock("latest");
      const nowTs = latest!.timestamp;
      const accountIface = (await ethers.getContractFactory("AlizeSmartAccount")).interface;
      const walletIface = (await ethers.getContractFactory("AlizeWallet")).interface;

      const { attestation, signature: paymentSig } = await signPaymentAttestation(
        ethers,
        await membershipRegistry.getAddress(),
        foundationSigner,
        {
          member: sender,
          fiatAmountEur: REGISTRATION_FEE_EUR,
          paymentRef: ethers.keccak256(ethers.toUtf8Bytes("aa-optionb-reg-1")),
          countryCode: "FR",
          subdivisionCode: "75",
          deadline: BigInt(nowTs + 3600),
          nonce: nextNonce(),
        },
      );

      const registerCalldata = membershipRegistry.interface.encodeFunctionData("registerMember", [
        MemberType.MEMBER,
        "",
        makeGeoLocation("FR", "75"),
        ethers.ZeroAddress,
        ethers.ZeroAddress,
        0,
        attestation,
        paymentSig,
      ]);

      const regOpDraft = {
        sender,
        nonce: await entryPoint.getNonce(sender, 0n),
        initCode: ethers.solidityPacked(
          ["address", "bytes"],
          [factory.target as string, factory.interface.encodeFunctionData("createAccount", [aaOwner.address, salt])],
        ),
        callData: accountIface.encodeFunctionData("execute", [
          await membershipRegistry.getAddress(),
          0n,
          registerCalldata,
        ]),
        accountGasLimits: packUint128Pair(450_000n, 1_500_000n),
        preVerificationGas: 60_000n,
        gasFees: packUint128Pair(1n, 10_000_000_000n),
        paymasterAndData: "0x",
        signature: "0x",
      };
      const regPmHash = await paymaster.getHash(regOpDraft, nowTs + 600, 0);
      const regOp = {
        ...regOpDraft,
        paymasterAndData: packPaymasterAndData(
          await paymaster.getAddress(),
          150_000n,
          80_000n,
          nowTs + 600,
          0,
          await foundationSigner.signMessage(ethers.getBytes(regPmHash)),
        ),
      };
      regOp.signature = await aaOwner.signMessage(ethers.getBytes(await entryPoint.getUserOpHash(regOp)));
      await (await entryPoint.connect(carol).handleOps([regOp], carol.address)).wait();

      const senderWalletAddr = await walletFactory.walletOf(sender);
      expect(senderWalletAddr).to.not.equal(ethers.ZeroAddress);

      // Verify single-source-of-truth view helpers (`isTargetCallAllowed` & `isCallAllowed`)
      const sendData = walletIface.encodeFunctionData("send", [sender, ethers.parseEther("15")]);
      const approveSpenderData = walletIface.encodeFunctionData("approveSpender", [
        alizeAddr,
        stakingAddr,
        ethers.parseEther("15"),
      ]);
      const payServiceData = walletIface.encodeFunctionData("payService", [bob.address, ethers.parseEther("5")]);
      const depositData = walletIface.encodeFunctionData("deposit", [ethers.parseEther("5")]);

      // 1. Own wallet allowed for send & approveSpender ONLY
      expect(await paymaster.isTargetCallAllowed(sender, senderWalletAddr, sendData)).to.equal(true);
      expect(await paymaster.isTargetCallAllowed(sender, senderWalletAddr, approveSpenderData)).to.equal(true);
      expect(await paymaster.isTargetCallAllowed(sender, senderWalletAddr, payServiceData)).to.equal(false);
      expect(await paymaster.isTargetCallAllowed(sender, senderWalletAddr, depositData)).to.equal(false);
      expect(await paymaster.isTargetCallAllowed(sender, senderWalletAddr, "0x")).to.equal(false);

      // 2. Another member's wallet strictly rejected (cross-user isolation)
      expect(await paymaster.isTargetCallAllowed(sender, bobWalletAddr, sendData)).to.equal(false);

      // Helper to build sponsored UserOp for `sender`
      const buildOp = async (callData: string) => {
        const blk = await ethers.provider.getBlock("latest");
        const validUntil = blk!.timestamp + 600;
        const draft = {
          sender,
          nonce: await entryPoint.getNonce(sender, 0n),
          initCode: "0x",
          callData,
          accountGasLimits: packUint128Pair(300_000n, 800_000n),
          preVerificationGas: 50_000n,
          gasFees: packUint128Pair(1n, 10_000_000_000n),
          paymasterAndData: "0x",
          signature: "0x",
        };
        const pmHash = await paymaster.getHash(draft, validUntil, 0);
        const fullOp = {
          ...draft,
          paymasterAndData: packPaymasterAndData(
            await paymaster.getAddress(),
            150_000n,
            80_000n,
            validUntil,
            0,
            await foundationSigner.signMessage(ethers.getBytes(pmHash)),
          ),
        };
        fullOp.signature = await aaOwner.signMessage(ethers.getBytes(await entryPoint.getUserOpHash(fullOp)));
        return fullOp;
      };

      // 3. On-chain rejection of forbidden wallet selector (`payService`) and cross-user wallet (`bobWalletAddr`)
      const forbiddenSelectorCalldata = accountIface.encodeFunctionData("execute", [
        senderWalletAddr,
        0n,
        payServiceData,
      ]);
      expect(await paymaster.isCallAllowed(sender, forbiddenSelectorCalldata)).to.equal(false);
      await expect(entryPoint.connect(carol).handleOps([await buildOp(forbiddenSelectorCalldata)], carol.address))
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA34 signature error");

      const crossUserWalletCalldata = accountIface.encodeFunctionData("execute", [bobWalletAddr, 0n, sendData]);
      expect(await paymaster.isCallAllowed(sender, crossUserWalletCalldata)).to.equal(false);
      await expect(entryPoint.connect(carol).handleOps([await buildOp(crossUserWalletCalldata)], carol.address))
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA34 signature error");

      // 4. Advance past 30-day probation so member's AlizeWallet balance is unlocked
      await networkHelpers.time.increase(30 * 24 * 3600 + 60);
      const senderWallet = await ethers.getContractAt("AlizeWallet", senderWalletAddr);
      const unlocked = await senderWallet.unlockedBalance();
      expect(unlocked).to.be.greaterThanOrEqual(ethers.parseEther("15"));

      // 5. Execute 1 atomic 0-gas executeBatch: AlizeWallet.send -> Alize.approve -> AlizeStaking.soutenir
      const supportAmount = ethers.parseEther("15");
      const approveCall = alize.interface.encodeFunctionData("approve", [stakingAddr, supportAmount]);
      const soutenirCall = alizeStaking.interface.encodeFunctionData("soutenir", [bob.address, supportAmount, 5000]);
      const batchCalldata = accountIface.encodeFunctionData("executeBatch", [
        [senderWalletAddr, alizeAddr, stakingAddr],
        [0n, 0n, 0n],
        [sendData, approveCall, soutenirCall],
      ]);

      expect(await paymaster.isCallAllowed(sender, batchCalldata)).to.equal(true);
      await expect(entryPoint.connect(carol).handleOps([await buildOp(batchCalldata)], carol.address))
        .to.emit(paymaster, "UserOpSponsored")
        .and.to.emit(alizeStaking, "SoutienStaked")
        .withArgs(sender, bob.address, supportAmount, 5000);

      // Verify on-chain delegation position created & sender paid 0 native gas
      const pos = await alizeStaking.getDelegation(sender, bob.address);
      expect(pos.exists).to.equal(true);
      expect(pos.donatedAmount).to.equal(ethers.parseEther("7.5"));
      expect(pos.retainedAmount).to.equal(ethers.parseEther("7.5"));
      expect(await ethers.provider.getBalance(sender)).to.equal(0n);

      // 6. Disabling walletFactory (setWalletFactory(ZeroAddress)) immediately revokes dynamic wallet sponsorship
      await expect(paymaster.connect(adminMultisig).setWalletFactory(ethers.ZeroAddress))
        .to.emit(paymaster, "WalletFactoryUpdated")
        .withArgs(walletFactoryAddr, ethers.ZeroAddress);
      expect(await paymaster.isCallAllowed(sender, batchCalldata)).to.equal(false);

      // Truncated executeBatch calldata (< 196 bytes) is rejected when whitelist is enforced
      const executeBatchSelector = accountIface.getFunction("executeBatch")!.selector;
      expect(await paymaster.isCallAllowed(sender, `${executeBatchSelector}${"00".repeat(32)}`)).to.equal(false);

      // Disabling whitelist enforcement makes isCallAllowed return true unconditionally
      await paymaster.connect(adminMultisig).setEnforceTargetWhitelist(false);
      expect(await paymaster.isCallAllowed(sender, batchCalldata)).to.equal(true);
    });
  });

  // ---------------------------------------------------------------------------
  // AlizeEntryPointV07 unit & error-path tests
  // ---------------------------------------------------------------------------
  describe("AlizeEntryPointV07", function () {
    it("handles deposit, receive(), withdrawTo, stake lifecycle, and revert guards", async function () {
      const { entryPoint, factory, alice, bob } = await networkHelpers.loadFixture(deployAAFixture);
      const epAddr = await entryPoint.getAddress();
      const nonPayableTarget = factory.target as string;

      // receive() credits msg.sender deposit
      await expect(alice.sendTransaction({ to: epAddr, value: ethers.parseEther("0.5") }))
        .to.emit(entryPoint, "Deposited")
        .withArgs(alice.address, ethers.parseEther("0.5"));
      expect(await entryPoint.balanceOf(alice.address)).to.equal(ethers.parseEther("0.5"));

      // withdrawTo guards
      await expect(
        entryPoint.connect(alice).withdrawTo(bob.address, ethers.parseEther("1")),
      ).to.be.revertedWith("Withdraw amount too large");
      await expect(
        entryPoint.connect(alice).withdrawTo(nonPayableTarget, ethers.parseEther("0.1")),
      ).to.be.revertedWith("Failed to withdraw");

      // Valid withdrawTo
      const bobBeforeWithdraw = await ethers.provider.getBalance(bob.address);
      await expect(entryPoint.connect(alice).withdrawTo(bob.address, ethers.parseEther("0.2")))
        .to.emit(entryPoint, "Withdrawn")
        .withArgs(alice.address, bob.address, ethers.parseEther("0.2"));
      expect(await ethers.provider.getBalance(bob.address)).to.equal(bobBeforeWithdraw + ethers.parseEther("0.2"));

      // Stake guards before staking
      await expect(entryPoint.connect(alice).addStake(0, { value: 1n })).to.be.revertedWith(
        "must specify unstake delay",
      );
      await expect(entryPoint.connect(alice).unlockStake()).to.be.revertedWith("not staked");
      await expect(entryPoint.connect(alice).withdrawStake(bob.address)).to.be.revertedWith("No stake to withdraw");

      // Valid addStake
      await expect(entryPoint.connect(alice).addStake(100, { value: ethers.parseEther("0.3") }))
        .to.emit(entryPoint, "StakeLocked")
        .withArgs(alice.address, ethers.parseEther("0.3"), 100);

      // Cannot decrease unstake delay
      await expect(entryPoint.connect(alice).addStake(50, { value: 1n })).to.be.revertedWith(
        "cannot decrease unstake time",
      );

      // Stake overflow (> uint112.max)
      const overUint112 = 1n << 112n;
      await networkHelpers.setBalance(alice.address, overUint112 + ethers.parseEther("10"));
      await expect(entryPoint.connect(alice).addStake(100, { value: overUint112 })).to.be.revertedWith(
        "stake overflow",
      );

      // Cannot withdraw before unlocking
      await expect(entryPoint.connect(alice).withdrawStake(bob.address)).to.be.revertedWith(
        "Stake withdrawal is not due",
      );

      // Unlock stake -> cannot unlock twice -> cannot withdraw before delay
      await entryPoint.connect(alice).unlockStake();
      await expect(entryPoint.connect(alice).unlockStake()).to.be.revertedWith("not staked");
      await expect(entryPoint.connect(alice).withdrawStake(bob.address)).to.be.revertedWith(
        "Stake withdrawal is not due",
      );

      // Advance past unstake delay -> non-payable recipient fails -> valid recipient succeeds
      await networkHelpers.time.increase(101);
      await expect(entryPoint.connect(alice).withdrawStake(nonPayableTarget)).to.be.revertedWith(
        "Failed to withdraw stake",
      );
      const bobBeforeStakeWithdraw = await ethers.provider.getBalance(bob.address);
      await expect(entryPoint.connect(alice).withdrawStake(bob.address))
        .to.emit(entryPoint, "StakeWithdrawn")
        .withArgs(alice.address, bob.address, ethers.parseEther("0.3"));
      expect(await ethers.provider.getBalance(bob.address)).to.equal(
        bobBeforeStakeWithdraw + ethers.parseEther("0.3"),
      );

      // handleAggregatedOps is disabled
      await expect(entryPoint.handleAggregatedOps([], bob.address)).to.be.revertedWith("Aggregators not enabled");
    });

    it("supports self-funded UserOps (no paymaster), 2D nonces, zero-fee ops, and batch handleOps", async function () {
      const { entryPoint, factory, bob, carol } = await networkHelpers.loadFixture(deployAAFixture);

      const aaOwner = ethers.Wallet.createRandom();
      await factory.createAccount(aaOwner.address, 0n);
      const sender = await factory.getAccountAddress(aaOwner.address, 0n);
      const accountIface = (await ethers.getContractFactory("AlizeSmartAccount")).interface;

      const signSelfOp = async (overrides: Partial<{
        nonce: bigint;
        callData: string;
        gasFees: string;
        signer: typeof aaOwner;
      }> = {}) => {
        const op = {
          sender,
          nonce: overrides.nonce ?? (await entryPoint.getNonce(sender, 0n)),
          initCode: "0x",
          callData: overrides.callData ?? accountIface.encodeFunctionData("execute", [bob.address, 0n, "0x"]),
          accountGasLimits: packUint128Pair(200_000n, 150_000n),
          preVerificationGas: 30_000n,
          gasFees: overrides.gasFees ?? packUint128Pair(1n, 10_000_000_000n),
          paymasterAndData: "0x",
          signature: "0x",
        };
        const uoHash = await entryPoint.getUserOpHash(op);
        op.signature = await (overrides.signer ?? aaOwner).signMessage(ethers.getBytes(uoHash));
        return op;
      };

      // 1. Self-funded op with 0 deposit and 0 ETH fails with AA21
      await expect(entryPoint.connect(carol).handleOps([await signSelfOp()], carol.address))
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA21 didn't pay prefund");

      // 2. Fund sender with ETH so validateUserOp pays missingFunds to EntryPoint
      await bob.sendTransaction({ to: sender, value: ethers.parseEther("0.5") });

      // Wrong account signature fails with AA24
      const wrongWallet = ethers.Wallet.createRandom();
      await expect(
        entryPoint.connect(carol).handleOps([await signSelfOp({ signer: wrongWallet })], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA24 signature error");

      // Valid self-funded op succeeds, pays beneficiary, and refunds unused prefund to sender deposit
      await expect(entryPoint.connect(carol).handleOps([await signSelfOp()], carol.address)).to.emit(
        entryPoint,
        "UserOperationEvent",
      );
      expect(await entryPoint.balanceOf(sender)).to.be.greaterThan(0n);

      // 3. Second self-funded op uses existing EntryPoint deposit (missingFunds == 0) + 2D nonce key = 7
      await entryPoint.depositTo(sender, { value: ethers.parseEther("0.5") });
      const nonceKey7 = await entryPoint.getNonce(sender, 7n);
      expect(nonceKey7).to.equal(7n << 64n);

      // Batch of 2 ops: one on key 7 with empty callData, one on key 0 with zero gasFees (totalCollected branch)
      const op1 = await signSelfOp({ nonce: nonceKey7, callData: "0x" });
      const op2 = await signSelfOp({
        nonce: await entryPoint.getNonce(sender, 0n),
        gasFees: packUint128Pair(10_000_000_000n, 10_000_000_000n), // maxPriorityFee + basefee > maxFeePerGas
      });
      await expect(entryPoint.connect(carol).handleOps([op1, op2], carol.address)).to.emit(
        entryPoint,
        "UserOperationEvent",
      );
      expect(await entryPoint.getNonce(sender, 7n)).to.equal((7n << 64n) + 1n);
      expect(await entryPoint.getNonce(sender, 0n)).to.equal(2n);

      // Zero gasFees op executes with totalCollected == 0 (skips beneficiary ETH transfer)
      const zeroFeeOp = await signSelfOp({
        nonce: await entryPoint.getNonce(sender, 0n),
        gasFees: packUint128Pair(0n, 0n),
      });
      await expect(entryPoint.connect(carol).handleOps([zeroFeeOp], carol.address)).to.emit(
        entryPoint,
        "UserOperationEvent",
      );
    });

    it("enforces all ERC-4337 AAxx validation and deployment failure codes", async function () {
      const { entryPoint, factory, paymaster, foundationSigner, bob, carol } =
        await networkHelpers.loadFixture(deployAAFixture);

      const aaOwner = ethers.Wallet.createRandom();
      const sender = await factory.getAccountAddress(aaOwner.address, 0n);
      const baseOp = {
        sender,
        nonce: 0n,
        initCode: "0x",
        callData: "0x",
        accountGasLimits: packUint128Pair(200_000n, 150_000n),
        preVerificationGas: 30_000n,
        gasFees: packUint128Pair(1n, 10_000_000_000n),
        paymasterAndData: "0x",
        signature: "0x",
      };

      // AA90: zero beneficiary
      await expect(entryPoint.connect(carol).handleOps([baseOp], ethers.ZeroAddress)).to.be.revertedWith(
        "AA90 invalid beneficiary",
      );

      // AA25: invalid nonce
      await expect(
        entryPoint.connect(carol).handleOps([{ ...baseOp, nonce: 99n }], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA25 invalid account nonce");

      // AA20: account not deployed and empty initCode
      await expect(entryPoint.connect(carol).handleOps([baseOp], carol.address))
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA20 account not deployed");

      // AA13: initCode too short (< 20 bytes)
      await expect(
        entryPoint.connect(carol).handleOps([{ ...baseOp, initCode: "0x1234" }], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA13 initCode too short");

      const factoryAddr = factory.target as string;
      // AA13: factory call reverts
      const revertingInitCode = ethers.solidityPacked(
        ["address", "bytes"],
        [factoryAddr, factory.interface.encodeFunctionData("createAccount", [ethers.ZeroAddress, 0n])],
      );
      await expect(
        entryPoint.connect(carol).handleOps([{ ...baseOp, initCode: revertingInitCode }], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOpWithRevert")
        .withArgs(0n, "AA13 initCode failed", factory.interface.encodeErrorResult("ZeroAddressNotAllowed"));

      // AA14: factory returns an address != op.sender
      const wrongSenderInitCode = ethers.solidityPacked(
        ["address", "bytes"],
        [factoryAddr, factory.interface.encodeFunctionData("createAccount", [bob.address, 0n])],
      );
      await expect(
        entryPoint.connect(carol).handleOps([{ ...baseOp, initCode: wrongSenderInitCode }], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA14 initCode must return sender");

      // AA23: validateUserOp reverts (calling factory as sender, which has no validateUserOp)
      await expect(
        entryPoint.connect(carol).handleOps([{ ...baseOp, sender: factoryAddr }], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOpWithRevert")
        .withArgs(0n, "AA23 reverted", "0x");

      // Deploy sender now for post-deployment error checks
      await factory.createAccount(aaOwner.address, 0n);

      // AA10: sender already constructed when initCode provided
      const validInitCode = ethers.solidityPacked(
        ["address", "bytes"],
        [factoryAddr, factory.interface.encodeFunctionData("createAccount", [aaOwner.address, 0n])],
      );
      await expect(
        entryPoint.connect(carol).handleOps([{ ...baseOp, initCode: validInitCode }], carol.address),
      )
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA10 sender already constructed");

      // AA93: paymasterAndData between 20 and 51 bytes
      const shortPmDataOp = {
        ...baseOp,
        paymasterAndData: ethers.solidityPacked(["address", "bytes4"], [await paymaster.getAddress(), "0x12345678"]),
      };
      shortPmDataOp.signature = await aaOwner.signMessage(ethers.getBytes(await entryPoint.getUserOpHash(shortPmDataOp)));
      await expect(entryPoint.connect(carol).handleOps([shortPmDataOp], carol.address))
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA93 invalid paymasterAndData");

      // AA31: paymaster deposit too low
      const latest = await ethers.provider.getBlock("latest");
      const nowTs = latest!.timestamp;
      const unfundedPm = await ethers.deployContract(
        "AlizeVerifyingPaymaster",
        [await entryPoint.getAddress(), carol.address, foundationSigner.address],
        carol,
      );
      await unfundedPm.waitForDeployment();

      const lowDepDraft = { ...baseOp };
      const lowDepHash = await unfundedPm.getHash(lowDepDraft, nowTs + 300, nowTs - 60);
      const lowDepSig = await foundationSigner.signMessage(ethers.getBytes(lowDepHash));
      const lowDepOp = {
        ...lowDepDraft,
        paymasterAndData: packPaymasterAndData(
          await unfundedPm.getAddress(),
          120_000n,
          60_000n,
          nowTs + 300,
          nowTs - 60,
          lowDepSig,
        ),
      };
      lowDepOp.signature = await aaOwner.signMessage(ethers.getBytes(await entryPoint.getUserOpHash(lowDepOp)));
      await expect(entryPoint.connect(carol).handleOps([lowDepOp], carol.address))
        .to.be.revertedWithCustomError(entryPoint, "FailedOp")
        .withArgs(0n, "AA31 paymaster deposit too low");

      // AA91: beneficiary cannot receive ETH
      await entryPoint.depositTo(sender, { value: ethers.parseEther("0.5") });
      const payableOp = { ...baseOp };
      payableOp.signature = await aaOwner.signMessage(ethers.getBytes(await entryPoint.getUserOpHash(payableOp)));
      await expect(
        entryPoint.connect(carol).handleOps([payableOp], factoryAddr),
      ).to.be.revertedWith("AA91 failed send to beneficiary");
    });
  });
});
