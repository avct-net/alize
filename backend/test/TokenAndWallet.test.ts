import { expect } from "chai";
import { network } from "hardhat";
import {
  makeDeployFixture,
  registerTestMember,
  MemberType,
  TOTAL_SUPPLY,
} from "./helpers.js";

const { ethers, networkHelpers } = await network.create();
const deployFixture = makeDeployFixture(ethers);

describe("TokenAndWallet", function () {
  describe("Alize ERC-20 token (fixed supply & permit)", function () {
  it("mints exact 50,000,000 ALZE supply once with no post-deployment mint function or MINTER_ROLE", async function () {
    const { adminMultisig, alice, alize, treasury } = await networkHelpers.loadFixture(deployFixture);

    expect(await alize.name()).to.equal("Alize");
    expect(await alize.symbol()).to.equal("ALZE");
    expect(await alize.totalSupply()).to.equal(TOTAL_SUPPLY);
    expect(await alize.CLOCK_MODE()).to.equal("mode=timestamp");

    // Treasury received full supply minus Year 1 staking + service reserves (750k ALZE)
    const expectedTreasury = TOTAL_SUPPLY - 750_000n * 10n ** 18n;
    expect(await alize.balanceOf(await treasury.getAddress())).to.equal(expectedTreasury);

    // Verify ABI exposes zero mint functions and no MINTER_ROLE
    const fnNames = alize.interface.fragments
      .filter((f) => f.type === "function")
      .map((f) => (f as unknown as { name: string }).name.toLowerCase());
    expect(fnNames.some((n) => n.includes("mint"))).to.equal(false);
    expect(fnNames.some((n) => n.includes("minter"))).to.equal(false);

    // Fresh deployment check: initialHolder receives 50M directly; zero addresses revert
    await expect(
      ethers.deployContract("Alize", [ethers.ZeroAddress, alice.address]),
    ).to.be.revertedWithCustomError(alize, "ZeroAddressNotAllowed");
    await expect(
      ethers.deployContract("Alize", [adminMultisig.address, ethers.ZeroAddress]),
    ).to.be.revertedWithCustomError(alize, "ZeroAddressNotAllowed");

    const freshAlize = await ethers.deployContract("Alize", [adminMultisig.address, alice.address]);
    expect(await freshAlize.balanceOf(alice.address)).to.equal(TOTAL_SUPPLY);
    expect(await freshAlize.clock()).to.be.greaterThan(0n);

    // Test ERC20Votes delegation + ERC20Permit + ERC20Burnable
    await freshAlize.connect(alice).delegate(alice.address);
    expect(await freshAlize.getVotes(alice.address)).to.equal(TOTAL_SUPPLY);

    const { chainId } = await ethers.provider.getNetwork();
    const permitNonce = await freshAlize.nonces(alice.address);
    const latest = await ethers.provider.getBlock("latest");
    const deadline = BigInt(latest!.timestamp) + 3600n;
    const permitSig = await alice.signTypedData(
      {
        name: "Alize",
        version: "1",
        chainId,
        verifyingContract: await freshAlize.getAddress(),
      },
      {
        Permit: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
          { name: "value", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
      {
        owner: alice.address,
        spender: adminMultisig.address,
        value: 100n * 10n ** 18n,
        nonce: permitNonce,
        deadline,
      },
    );
    const { v, r, s } = ethers.Signature.from(permitSig);
    await freshAlize.permit(alice.address, adminMultisig.address, 100n * 10n ** 18n, deadline, v, r, s);
    expect(await freshAlize.allowance(alice.address, adminMultisig.address)).to.equal(100n * 10n ** 18n);

    await freshAlize.connect(alice).burn(10n * 10n ** 18n);
    expect(await freshAlize.totalSupply()).to.equal(TOTAL_SUPPLY - 10n * 10n ** 18n);
  });
  });

  describe("WalletFactory & EIP-1167 AlizeWallet deployment", function () {
  it("deploys EIP-1167 AlizeWallet atomically via WalletFactory and prevents master or double initialization", async function () {
    const { adminMultisig, alice, bob, alize, walletImpl, walletFactory } =
      await networkHelpers.loadFixture(deployFixture);

    // WalletFactory constructor & admin zero-address / permission guards
    await expect(
      ethers.deployContract("WalletFactory", [ethers.ZeroAddress, await alize.getAddress(), adminMultisig.address]),
    ).to.be.revertedWithCustomError(walletFactory, "ZeroAddressNotAllowed");
    await expect(
      ethers.deployContract("WalletFactory", [await walletImpl.getAddress(), ethers.ZeroAddress, adminMultisig.address]),
    ).to.be.revertedWithCustomError(walletFactory, "ZeroAddressNotAllowed");
    await expect(
      ethers.deployContract("WalletFactory", [await walletImpl.getAddress(), await alize.getAddress(), ethers.ZeroAddress]),
    ).to.be.revertedWithCustomError(walletFactory, "ZeroAddressNotAllowed");

    await expect(
      walletFactory.connect(bob).createWallet(alice.address),
    ).to.be.revertedWithCustomError(walletFactory, "UnauthorizedCaller");
    await expect(
      walletFactory.connect(adminMultisig).createWallet(ethers.ZeroAddress),
    ).to.be.revertedWithCustomError(walletFactory, "ZeroAddressNotAllowed");
    await expect(
      walletFactory.connect(adminMultisig).setSpenderWhitelisted(ethers.ZeroAddress, true),
    ).to.be.revertedWithCustomError(walletFactory, "ZeroAddressNotAllowed");

    // Master implementation must reject initialize() via _disableInitializers()
    await expect(
      walletImpl.initialize(bob.address, await walletFactory.getAddress(), await alize.getAddress()),
    ).to.be.revertedWithCustomError(walletImpl, "InvalidInitialization");

    // Atomic clone + initialize via factory
    const predicted = await walletFactory.predictWalletAddress(alice.address);
    await expect(walletFactory.connect(adminMultisig).createWallet(alice.address))
      .to.emit(walletFactory, "WalletCreated")
      .withArgs(alice.address, predicted);

    expect(await walletFactory.walletOf(alice.address)).to.equal(predicted);
    const wallet = await ethers.getContractAt("AlizeWallet", predicted);
    expect(await wallet.owner()).to.equal(alice.address);

    // Fraudulent re-initialization on clone reverts WalletAlreadyInitialized
    await expect(
      wallet.connect(bob).initialize(bob.address, await walletFactory.getAddress(), await alize.getAddress()),
    ).to.be.revertedWithCustomError(wallet, "WalletAlreadyInitialized");

    // Duplicate wallet creation for same owner reverts WalletCreationFailed
    await expect(
      walletFactory.connect(adminMultisig).createWallet(alice.address),
    ).to.be.revertedWithCustomError(walletFactory, "WalletCreationFailed");
  });
  });

  describe("Vault sovereignty, probation locks & spender whitelist", function () {
  it("allows deposits and sovereign withdrawals even if the member is suspended (P0 invariant)", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, alize, treasury, membershipRegistry } = ctx;

    const { wallet } = await registerTestMember(ethers, ctx, alice, { memberType: MemberType.ARTIST });

    // Fund alice EOA from treasury via admin budget/direct contribution simulation (use adminMultisig -> funder? No, test direct deposit from treasury/funder)
    // Transfer from staking reserve? No, use a fresh Alize or treasury fundRewardReserve? Wait: treasury has 49.25M ALZE, let's fund a test EOA via fundRewardReserve on alice for test liquidity
    await treasury.connect(adminMultisig).fundRewardReserve(alice.address, 100n * 10n ** 18n);
    await alize.connect(alice).approve(await wallet.getAddress(), 50n * 10n ** 18n);
    await wallet.connect(alice).deposit(50n * 10n ** 18n);

    // Suspend alice in MembershipRegistry
    await membershipRegistry.connect(adminMultisig).setMemberActiveState(alice.address, false);
    expect(await membershipRegistry.isActive(alice.address)).to.equal(false);

    // Unlocked funds (50 ALZE deposited on top of probation-locked memberShare) remain unconditionally withdrawable
    const unlocked = await wallet.unlockedBalance();
    expect(unlocked).to.equal(50n * 10n ** 18n);

    await expect(wallet.connect(alice).send(bob.address, 30n * 10n ** 18n))
      .to.emit(wallet, "FundsSent")
      .withArgs(bob.address, 30n * 10n ** 18n);
    expect(await alize.balanceOf(bob.address)).to.equal(30n * 10n ** 18n);

    // Non-owner cannot withdraw
    await expect(
      wallet.connect(bob).send(bob.address, 1n * 10n ** 18n),
    ).to.be.revertedWithCustomError(wallet, "NotWalletOwner");
  });

  it("enforces probation lockFunds with FundsLocked revert and unlocks after probation expiry", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { alice, bob, alize } = ctx;

    const { wallet } = await registerTestMember(ethers, ctx, alice, { memberType: MemberType.MEMBER });

    // At 0.25 EUR/ALZE, 30 EUR = 120 ALZE. memberShare = 30% = 36 ALZE (locked 30 days)
    const expectedMemberShare = 36n * 10n ** 18n;
    expect(await wallet.lockedBalance()).to.equal(expectedMemberShare);
    expect(await wallet.unlockedBalance()).to.equal(0n);

    await expect(
      wallet.connect(alice).send(bob.address, 10n * 10n ** 18n),
    ).to.be.revertedWithCustomError(wallet, "FundsLocked");

    // Advance past 30-day probation period
    await networkHelpers.time.increase(30 * 24 * 3600 + 1);
    expect(await wallet.lockedBalance()).to.equal(0n);
    expect(await wallet.unlockedBalance()).to.equal(expectedMemberShare);

    await wallet.connect(alice).send(bob.address, expectedMemberShare);
    expect(await alize.balanceOf(bob.address)).to.equal(expectedMemberShare);
  });

  it("enforces WalletFactory central spender whitelist in approveSpender", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, alize, alizeStaking } = ctx;

    const { wallet } = await registerTestMember(ethers, ctx, alice, { memberType: MemberType.MEMBER });

    await expect(
      wallet.connect(alice).approveSpender(await alize.getAddress(), bob.address, 10n * 10n ** 18n),
    )
      .to.be.revertedWithCustomError(wallet, "SpenderNotWhitelisted")
      .withArgs(bob.address);

    // AlizeStaking is pre-whitelisted
    await expect(
      wallet.connect(alice).approveSpender(await alize.getAddress(), await alizeStaking.getAddress(), 10n * 10n ** 18n),
    ).to.emit(wallet, "SpenderApproved");

    // Whitelisting bob succeeds too
    await ctx.walletFactory.connect(adminMultisig).setSpenderWhitelisted(bob.address, true);
    await wallet.connect(alice).approveSpender(await alize.getAddress(), bob.address, 5n * 10n ** 18n);
    expect(await alize.allowance(await wallet.getAddress(), bob.address)).to.equal(5n * 10n ** 18n);
  });

  it("supports payService from unlocked balance and covers wallet validation, incremental lockFunds, and zero-input reverts", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, alize, treasury, walletFactory, walletImpl, roles } = ctx;

    // Test clone deployed directly to hit zero-address guards in _initializeInternal
    const freshCloneFactory = await ethers.deployContract("WalletFactory", [
      await walletImpl.getAddress(),
      await alize.getAddress(),
      adminMultisig.address,
    ]);
    await freshCloneFactory.connect(adminMultisig).grantRole(roles.REGISTRY_ROLE, adminMultisig.address);

    const { wallet } = await registerTestMember(ethers, ctx, alice, { memberType: MemberType.MEMBER });
    expect(await wallet.factory()).to.equal(await walletFactory.getAddress());
    expect(await wallet.alzeToken()).to.equal(await alize.getAddress());
    expect(await wallet.unlockTimestamp()).to.be.greaterThan(0n);

    // Deposit(0), send(address(0)), send(0), approveSpender(address(0)), lockFunds unauthorized / 0 / extending
    await expect(wallet.connect(alice).deposit(0n)).to.be.revertedWithCustomError(wallet, "ZeroAmountNotAllowed");
    await expect(
      wallet.connect(alice).send(ethers.ZeroAddress, 1n),
    ).to.be.revertedWithCustomError(wallet, "ZeroAddressNotAllowed");
    await expect(wallet.connect(alice).send(bob.address, 0n)).to.be.revertedWithCustomError(
      wallet,
      "ZeroAmountNotAllowed",
    );
    await expect(
      wallet.connect(alice).approveSpender(ethers.ZeroAddress, bob.address, 1n),
    ).to.be.revertedWithCustomError(wallet, "ZeroAddressNotAllowed");
    await expect(
      wallet.connect(alice).approveSpender(await alize.getAddress(), ethers.ZeroAddress, 1n),
    ).to.be.revertedWithCustomError(wallet, "ZeroAddressNotAllowed");
    await expect(
      wallet.connect(bob).lockFunds(10n, 9999999999n),
    ).to.be.revertedWithCustomError(wallet, "UnauthorizedCaller");

    // Grant temporary REGISTRY_ROLE to adminMultisig on walletFactory to test lockFunds(0) and incremental lock extension
    await walletFactory.connect(adminMultisig).grantRole(roles.REGISTRY_ROLE, adminMultisig.address);
    const currentUnlock = await wallet.unlockTimestamp();
    await wallet.connect(adminMultisig).lockFunds(0n, currentUnlock + 100n); // early return
    await wallet.connect(adminMultisig).lockFunds(10n * 10n ** 18n, currentUnlock + 500n);
    expect(await wallet.unlockTimestamp()).to.equal(currentUnlock + 500n);
    expect(await wallet.lockedBalance()).to.equal(46n * 10n ** 18n);
    await wallet.connect(adminMultisig).lockFunds(5n * 10n ** 18n, currentUnlock); // earlier timestamp keeps longer lock
    expect(await wallet.unlockTimestamp()).to.equal(currentUnlock + 500n);

    await treasury.connect(adminMultisig).fundRewardReserve(await wallet.getAddress(), 30n * 10n ** 18n);
    await expect(wallet.connect(alice).payService(bob.address, 15n * 10n ** 18n))
      .to.emit(wallet, "ServicePaid")
      .withArgs(bob.address, 15n * 10n ** 18n);
    expect(await alize.balanceOf(bob.address)).to.equal(15n * 10n ** 18n);

    await expect(
      wallet.connect(alice).send(bob.address, 500n * 10n ** 18n),
    ).to.be.revertedWithCustomError(wallet, "InsufficientUnlockedBalance");

    // Verify _initializeInternal zero-address guards via raw uninitialized EIP-1167 clone
    const implHex = (await walletImpl.getAddress()).slice(2).toLowerCase();
    const initCode = `0x3d602d80600a3d3981f3363d3d373d3d3d363d73${implHex}5af43d82803e903d91602b57fd5bf3`;
    const deployTx = await alice.sendTransaction({ data: initCode });
    const deployRcpt = await deployTx.wait();
    const rawClone = await ethers.getContractAt("AlizeWallet", deployRcpt!.contractAddress!);
    await expect(
      rawClone.initialize(ethers.ZeroAddress, await walletFactory.getAddress(), await alize.getAddress()),
    ).to.be.revertedWithCustomError(rawClone, "ZeroAddressNotAllowed");
    await expect(
      rawClone.initialize(alice.address, ethers.ZeroAddress, await alize.getAddress()),
    ).to.be.revertedWithCustomError(rawClone, "ZeroAddressNotAllowed");
    await expect(
      rawClone.initialize(alice.address, await walletFactory.getAddress(), ethers.ZeroAddress),
    ).to.be.revertedWithCustomError(rawClone, "ZeroAddressNotAllowed");
  });
  });
});
