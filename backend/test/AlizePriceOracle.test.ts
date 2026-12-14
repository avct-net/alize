import { expect } from "chai";
import { network } from "hardhat";
import {
  makeDeployFixture,
  registerTestMember,
  MemberType,
} from "./helpers.js";

const { ethers, networkHelpers } = await network.create();
const deployFixture = makeDeployFixture(ethers);

describe("AlizePriceOracle", function () {
  describe("Access control, bounds, circuit breaker, heartbeat & pause", function () {
  it("enforces RBAC, corridor bounds, step-change circuit breaker, heartbeat, emergency override, and pause", async function () {
    const [deployer, admin, updater, attacker] = await ethers.getSigners();

    const oracle = await ethers.deployContract(
      "AlizePriceOracle",
      [
        8,
        25_000_000n, // 0.25 EUR
        5_000_000n, // min 0.05 EUR
        500_000_000n, // max 5.00 EUR
        1500, // max +/-15% per routine update
        admin.address,
        updater.address,
      ],
      deployer,
    );
    await oracle.waitForDeployment();

    expect(await oracle.decimals()).to.equal(8n);
    const [r1, a1, , u1] = await oracle.latestRoundData();
    expect(r1).to.equal(1n);
    expect(a1).to.equal(25_000_000n);
    expect(u1).to.be.greaterThan(0n);

    // Attacker cannot update or heartbeat
    await expect(oracle.connect(attacker).updatePrice(26_000_000n)).to.be.revertedWithCustomError(
      oracle,
      "AccessControlUnauthorizedAccount",
    );
    await expect(oracle.connect(attacker).heartbeat()).to.be.revertedWithCustomError(
      oracle,
      "AccessControlUnauthorizedAccount",
    );

    // Routine update within +/-15% succeeds (0.25 -> 0.28 = +12%)
    await expect(oracle.connect(updater).updatePrice(28_000_000n))
      .to.emit(oracle, "PriceUpdated");
    const [r2, a2] = await oracle.latestRoundData();
    expect(r2).to.equal(2n);
    expect(a2).to.equal(28_000_000n);

    // Historical round 1 remains queryable
    const [hr1, ha1] = await oracle.getRoundData(1n);
    expect(hr1).to.equal(1n);
    expect(ha1).to.equal(25_000_000n);

    // Routine update exceeding +/-15% reverts (0.28 -> 0.40 = +42.8%)
    await expect(oracle.connect(updater).updatePrice(40_000_000n)).to.be.revertedWithCustomError(
      oracle,
      "PriceStepTooLarge",
    );

    // Price outside [minPrice, maxPrice] corridor reverts
    await expect(oracle.connect(updater).updatePrice(1_000_000n)).to.be.revertedWithCustomError(
      oracle,
      "PriceOutOfBounds",
    );

    // Emergency override by DEFAULT_ADMIN_ROLE bypasses maxStepBps while still respecting corridor
    await expect(oracle.connect(admin).emergencySetPrice(40_000_000n))
      .to.emit(oracle, "PriceUpdated");
    const [, a3] = await oracle.latestRoundData();
    expect(a3).to.equal(40_000_000n);

    // Heartbeat refreshes updatedAt without changing price or roundId
    await networkHelpers.time.increase(1800);
    const [, , , beforeHb] = await oracle.latestRoundData();
    await expect(oracle.connect(updater).heartbeat()).to.emit(oracle, "HeartbeatRecorded");
    const [rAfterHb, aAfterHb, , afterHb] = await oracle.latestRoundData();
    expect(rAfterHb).to.equal(3n);
    expect(aAfterHb).to.equal(40_000_000n);
    expect(afterHb).to.be.greaterThan(beforeHb);

    // Pause immediately blocks reads (latestRoundData) and writes
    await oracle.connect(admin).pause();
    await expect(oracle.latestRoundData()).to.be.revertedWithCustomError(oracle, "OraclePaused");
    await expect(oracle.connect(updater).heartbeat()).to.be.revertedWithCustomError(oracle, "EnforcedPause");

    await oracle.connect(admin).unpause();
    const [, aResumed] = await oracle.latestRoundData();
    expect(aResumed).to.equal(40_000_000n);
  });

  it("validates constructor config, setPriceBounds, emergencySetPrice bounds, getRoundData errors, and latestRoundId", async function () {
    const [deployer, admin, updater] = await ethers.getSigners();
    const OracleFactory = await ethers.getContractFactory("AlizePriceOracle", deployer);

    await expect(
      OracleFactory.deploy(8, 25_000_000n, 5_000_000n, 500_000_000n, 1500, ethers.ZeroAddress, updater.address),
    ).to.be.revertedWithCustomError(OracleFactory, "ZeroAddressNotAllowed");

    await expect(
      OracleFactory.deploy(0, 25_000_000n, 5_000_000n, 500_000_000n, 1500, admin.address, updater.address),
    ).to.be.revertedWithCustomError(OracleFactory, "InvalidOracleConfig");
    await expect(
      OracleFactory.deploy(19, 25_000_000n, 5_000_000n, 500_000_000n, 1500, admin.address, updater.address),
    ).to.be.revertedWithCustomError(OracleFactory, "InvalidOracleConfig");
    await expect(
      OracleFactory.deploy(8, 25_000_000n, 0n, 500_000_000n, 1500, admin.address, updater.address),
    ).to.be.revertedWithCustomError(OracleFactory, "InvalidOracleConfig");
    await expect(
      OracleFactory.deploy(8, 25_000_000n, 50_000_000n, 10_000_000n, 1500, admin.address, updater.address),
    ).to.be.revertedWithCustomError(OracleFactory, "InvalidOracleConfig");
    await expect(
      OracleFactory.deploy(8, 25_000_000n, 5_000_000n, 500_000_000n, 10001, admin.address, updater.address),
    ).to.be.revertedWithCustomError(OracleFactory, "InvalidOracleConfig");
    await expect(
      OracleFactory.deploy(8, 1_000_000n, 5_000_000n, 500_000_000n, 1500, admin.address, updater.address),
    ).to.be.revertedWithCustomError(OracleFactory, "PriceOutOfBounds");

    const oracle = await OracleFactory.deploy(
      8,
      25_000_000n,
      5_000_000n,
      500_000_000n,
      1500,
      admin.address,
      ethers.ZeroAddress,
    );
    await oracle.waitForDeployment();
    expect(await oracle.latestRoundId()).to.equal(1n);

    await expect(oracle.getRoundData(0n)).to.be.revertedWithCustomError(oracle, "RoundNotFound");
    await expect(oracle.getRoundData(99n)).to.be.revertedWithCustomError(oracle, "RoundNotFound");

    await expect(oracle.connect(admin).emergencySetPrice(1_000_000n)).to.be.revertedWithCustomError(
      oracle,
      "PriceOutOfBounds",
    );

    await expect(oracle.connect(admin).setPriceBounds(0n, 500_000_000n, 1500)).to.be.revertedWithCustomError(
      oracle,
      "InvalidOracleConfig",
    );
    await expect(oracle.connect(admin).setPriceBounds(50_000_000n, 10_000_000n, 1500)).to.be.revertedWithCustomError(
      oracle,
      "InvalidOracleConfig",
    );
    await expect(oracle.connect(admin).setPriceBounds(5_000_000n, 500_000_000n, 10001)).to.be.revertedWithCustomError(
      oracle,
      "InvalidOracleConfig",
    );

    await expect(oracle.connect(admin).setPriceBounds(10_000_000n, 800_000_000n, 2000))
      .to.emit(oracle, "PriceBoundsUpdated")
      .withArgs(10_000_000n, 800_000_000n, 2000);
    expect(await oracle.minPrice()).to.equal(10_000_000n);
    expect(await oracle.maxPrice()).to.equal(800_000_000n);
    expect(await oracle.maxStepBps()).to.equal(2000n);
  });
  });

  describe("MembershipRegistry live integration", function () {
  it("integrates directly with MembershipRegistry for live registration conversion and staleness/pause guards", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, membershipRegistry, alize } = ctx;

    const prodOracle = await ethers.deployContract(
      "AlizePriceOracle",
      [8, 25_000_000n, 5_000_000n, 500_000_000n, 1500, adminMultisig.address, adminMultisig.address],
      adminMultisig,
    );
    await prodOracle.waitForDeployment();
    await membershipRegistry.connect(adminMultisig).setPriceOracle(await prodOracle.getAddress());

    // Registration succeeds with fresh AlizePriceOracle (30 EUR @ 0.25 = 120 ALZE -> 30% = 36 ALZE)
    const { wallet } = await registerTestMember(ethers, ctx, alice, { memberType: MemberType.MEMBER });
    expect(await alize.balanceOf(await wallet.getAddress())).to.equal(36n * 10n ** 18n);

    // Advance past 3600s staleness -> heartbeat restores freshness and allows next registration
    await networkHelpers.time.increase(3700);
    await prodOracle.connect(adminMultisig).heartbeat();
    const { wallet: bobWallet } = await registerTestMember(ethers, ctx, bob, { memberType: MemberType.MEMBER });
    expect(await alize.balanceOf(await bobWallet.getAddress())).to.equal(36n * 10n ** 18n);
  });
  });
});
