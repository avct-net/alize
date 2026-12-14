import { expect } from "chai";
import { network } from "hardhat";
import { makeDeployFixture, TOTAL_SUPPLY } from "./helpers.js";

const { ethers, networkHelpers } = await network.create();
const deployFixture = makeDeployFixture(ethers);

describe("Treasury", function () {
  describe("Budget configuration & role guards", function () {
  it("validates constructor zero addresses, setBudget permissions, and budget disbursement roles/guards", async function () {
    const { adminMultisig, alice, bob, alize, treasury, roles } = await networkHelpers.loadFixture(deployFixture);

    await expect(
      ethers.deployContract("AlizeTreasury", [ethers.ZeroAddress, await alize.getAddress()]),
    ).to.be.revertedWithCustomError(treasury, "ZeroAddressNotAllowed");
    await expect(
      ethers.deployContract("AlizeTreasury", [adminMultisig.address, ethers.ZeroAddress]),
    ).to.be.revertedWithCustomError(treasury, "ZeroAddressNotAllowed");

    const key = ethers.keccak256(ethers.toUtf8Bytes("REGISTRATION_BUDGET"));
    const latest = await ethers.provider.getBlock("latest");
    const now = BigInt(latest!.timestamp);

    await expect(
      treasury.connect(alice).setBudget(key, 1000n, now, now + 1000n),
    ).to.be.revertedWithCustomError(treasury, "AccessControlUnauthorizedAccount");

    await expect(
      treasury.connect(adminMultisig).setBudget(key, 1000n, now + 100n, now + 100n),
    ).to.be.revertedWithCustomError(treasury, "InvalidBudgetPeriod");

    await expect(
      treasury.connect(alice).fundRegistration(bob.address, 100n),
    ).to.be.revertedWithCustomError(treasury, "AccessControlUnauthorizedAccount");

    await expect(
      treasury.connect(alice).fundCoupon(bob.address, 100n),
    ).to.be.revertedWithCustomError(treasury, "AccessControlUnauthorizedAccount");

    await treasury.connect(adminMultisig).grantRole(roles.REGISTRY_ROLE, alice.address);
    await treasury.connect(adminMultisig).setBudget(key, 500n, now, now + 3600n);
    const budget = await treasury.getBudget(key);
    expect(budget.allocated).to.equal(500n);

    await expect(
      treasury.connect(alice).fundRegistration(ethers.ZeroAddress, 100n),
    ).to.be.revertedWithCustomError(treasury, "ZeroAddressNotAllowed");
    await expect(
      treasury.connect(alice).fundRegistration(bob.address, 0n),
    ).to.be.revertedWithCustomError(treasury, "ZeroAmountNotAllowed");

    await treasury.connect(alice).fundRegistration(bob.address, 200n);
    expect(await treasury.remainingBudget(key)).to.equal(300n);
  });
  });

  describe("Funder contributions", function () {
  it("records direct contribute, moderator contributeFor, and rejects zero inputs", async function () {
    const { adminMultisig, funder, alice, alize, treasury } = await networkHelpers.loadFixture(deployFixture);

    await treasury.connect(adminMultisig).fundRewardReserve(funder.address, 1_000n * 10n ** 18n);
    await treasury.connect(adminMultisig).fundRewardReserve(adminMultisig.address, 500n * 10n ** 18n);

    await expect(treasury.connect(funder).contribute(0n)).to.be.revertedWithCustomError(
      treasury,
      "ZeroAmountNotAllowed",
    );
    await expect(
      treasury.connect(adminMultisig).contributeFor(ethers.ZeroAddress, 10n),
    ).to.be.revertedWithCustomError(treasury, "ZeroAddressNotAllowed");

    await alize.connect(funder).approve(await treasury.getAddress(), 600n * 10n ** 18n);
    await expect(treasury.connect(funder).contribute(600n * 10n ** 18n))
      .to.emit(treasury, "ContributionReceived");

    await alize.connect(adminMultisig).approve(await treasury.getAddress(), 400n * 10n ** 18n);
    await expect(treasury.connect(adminMultisig).contributeFor(funder.address, 400n * 10n ** 18n))
      .to.emit(treasury, "ContributionReceived");

    const [total] = await treasury.getContribution(funder.address);
    expect(total).to.equal(1_000n * 10n ** 18n);

    // Non-moderator cannot call contributeFor
    await expect(
      treasury.connect(alice).contributeFor(funder.address, 10n),
    ).to.be.revertedWithCustomError(treasury, "AccessControlUnauthorizedAccount");
  });
  });

  describe("Reserve funding, parrainage primes & exhaustion guards", function () {
  it("funds reserves, exercises payParrainagePrime edge cases, and reverts cleanly on exhausted budgets or insufficient treasury balance without minting", async function () {
    const { adminMultisig, alice, bob, alize, treasury, alizeStaking, actionValidator, roles } =
      await networkHelpers.loadFixture(deployFixture);

    expect(await alizeStaking.availableRewardReserve()).to.equal(500_000n * 10n ** 18n);
    expect(await actionValidator.rewardReserve()).to.equal(250_000n * 10n ** 18n);

    await expect(
      treasury.connect(adminMultisig).fundRewardReserve(ethers.ZeroAddress, 10n),
    ).to.be.revertedWithCustomError(treasury, "ZeroAddressNotAllowed");
    await expect(
      treasury.connect(adminMultisig).fundRewardReserve(await alizeStaking.getAddress(), 0n),
    ).to.be.revertedWithCustomError(treasury, "ZeroAmountNotAllowed");
    await expect(
      treasury.connect(adminMultisig).fundRewardReserve(await alizeStaking.getAddress(), TOTAL_SUPPLY),
    ).to.be.revertedWithCustomError(treasury, "InsufficientRewardReserve");

    await treasury.connect(adminMultisig).fundRewardReserve(await alizeStaking.getAddress(), 10_000n * 10n ** 18n);
    expect(await alizeStaking.availableRewardReserve()).to.equal(510_000n * 10n ** 18n);

    // payParrainagePrime guards
    await treasury.connect(adminMultisig).grantRole(roles.REGISTRY_ROLE, alice.address);
    await expect(
      treasury.connect(alice).payParrainagePrime(ethers.ZeroAddress, bob.address, 10n),
    ).to.be.revertedWithCustomError(treasury, "ZeroAddressNotAllowed");
    await expect(
      treasury.connect(alice).payParrainagePrime(alice.address, ethers.ZeroAddress, 10n),
    ).to.be.revertedWithCustomError(treasury, "ZeroAddressNotAllowed");
    await treasury.connect(alice).payParrainagePrime(alice.address, bob.address, 0n); // early return

    const latest = await ethers.provider.getBlock("latest");
    const now = BigInt(latest!.timestamp);
    const parrainKey = ethers.keccak256(ethers.toUtf8Bytes("PARRAINAGE_BUDGET"));
    await treasury.connect(adminMultisig).setBudget(parrainKey, 50n * 10n ** 18n, now, now + 100n);
    await expect(
      treasury.connect(alice).payParrainagePrime(alice.address, bob.address, 30n * 10n ** 18n),
    ).to.be.revertedWithCustomError(treasury, "BudgetExceeded");

    // Exhaust registration budget -> reverts BudgetExceeded, totalSupply remains strictly 50M
    const key = ethers.keccak256(ethers.toUtf8Bytes("REGISTRATION_BUDGET"));
    await treasury.connect(adminMultisig).setBudget(key, 100n * 10n ** 18n, now, now + 3600n);

    await expect(
      treasury.connect(alice).fundRegistration(alice.address, 101n * 10n ** 18n),
    ).to.be.revertedWithCustomError(treasury, "BudgetExceeded");

    // Budget exceeding actual treasury ALZE balance -> InsufficientRewardReserve
    const freshTreasury = await ethers.deployContract("AlizeTreasury", [
      adminMultisig.address,
      await alize.getAddress(),
    ]);
    await freshTreasury.connect(adminMultisig).grantRole(roles.REGISTRY_ROLE, alice.address);
    await freshTreasury.connect(adminMultisig).setBudget(key, 1_000n, now, now + 3600n);
    await freshTreasury.connect(adminMultisig).setBudget(parrainKey, 1_000n, now, now + 3600n);
    await expect(
      freshTreasury.connect(alice).fundRegistration(alice.address, 100n),
    ).to.be.revertedWithCustomError(freshTreasury, "InsufficientRewardReserve");
    await expect(
      freshTreasury.connect(alice).payParrainagePrime(alice.address, bob.address, 100n),
    ).to.be.revertedWithCustomError(freshTreasury, "InsufficientRewardReserve");

    // Expired budget reverts BudgetPeriodExpired and remainingBudget returns 0
    await networkHelpers.time.increase(4000);
    expect(await treasury.remainingBudget(key)).to.equal(0n);
    await expect(
      treasury.connect(alice).fundRegistration(alice.address, 10n * 10n ** 18n),
    ).to.be.revertedWithCustomError(treasury, "BudgetPeriodExpired");
    await expect(
      treasury.connect(alice).payParrainagePrime(alice.address, bob.address, 10n),
    ).to.be.revertedWithCustomError(treasury, "BudgetPeriodExpired");

    expect(await alize.totalSupply()).to.equal(TOTAL_SUPPLY);
  });
  });
});
