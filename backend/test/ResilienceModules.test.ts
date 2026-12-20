import { expect } from "chai";
import { network } from "hardhat";
import { makeDeployFixture, makeGeoLocation } from "./helpers.js";

const { ethers, networkHelpers } = await network.create();
const deployFixture = makeDeployFixture(ethers);

describe("Resilience Modular Split (GenerosityIndex + CampaignImpactModule)", function () {
  it("keeps ResilienceIndex, GenerosityIndex, and CampaignImpactModule far below EIP-170 limit", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const riCode = await ethers.provider.getCode(await ctx.resilienceIndex.getAddress());
    const giCode = await ethers.provider.getCode(await ctx.generosityIndex.getAddress());
    const cimCode = await ethers.provider.getCode(await ctx.campaignImpactModule.getAddress());

    const riBytes = (riCode.length - 2) / 2;
    const giBytes = (giCode.length - 2) / 2;
    const cimBytes = (cimCode.length - 2) / 2;

    expect(riBytes).to.be.lessThan(20_500);
    expect(giBytes).to.be.lessThan(5_000);
    expect(cimBytes).to.be.lessThan(10_000);
  });

  it("enforces constructor guards, DAO_ROLE governance, and RECORDER_ROLE isolation on both modules", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, resilienceIndex, generosityIndex, campaignImpactModule, roles } = ctx;
    const paris = makeGeoLocation("FR", "75");

    const GIFactory = await ethers.getContractFactory("GenerosityIndex");
    await expect(GIFactory.deploy(ethers.ZeroAddress, adminMultisig.address)).to.be.revertedWithCustomError(
      GIFactory,
      "ZeroAddressNotAllowed",
    );
    await expect(GIFactory.deploy(adminMultisig.address, ethers.ZeroAddress)).to.be.revertedWithCustomError(
      GIFactory,
      "ZeroAddressNotAllowed",
    );

    const CIMFactory = await ethers.getContractFactory("CampaignImpactModule");
    await expect(CIMFactory.deploy(ethers.ZeroAddress, adminMultisig.address)).to.be.revertedWithCustomError(
      CIMFactory,
      "ZeroAddressNotAllowed",
    );
    await expect(
      CIMFactory.deploy(await resilienceIndex.getAddress(), ethers.ZeroAddress),
    ).to.be.revertedWithCustomError(CIMFactory, "ZeroAddressNotAllowed");

    // Unauthorized direct writes revert
    await expect(
      generosityIndex.connect(alice).recordEngagedDelta(alice.address, 100n, true),
    ).to.be.revertedWithCustomError(generosityIndex, "UnauthorizedCaller");
    await expect(
      generosityIndex.connect(alice).recordDonation(alice.address, bob.address, 100n),
    ).to.be.revertedWithCustomError(generosityIndex, "UnauthorizedCaller");
    await expect(
      generosityIndex.connect(alice).setGenerosityParams(4_000n, 3_500, 4_000),
    ).to.be.revertedWithCustomError(generosityIndex, "UnauthorizedCaller");
    await expect(
      campaignImpactModule.connect(alice).recordCampaignHosting(alice.address, 1n, ethers.ZeroHash, paris),
    ).to.be.revertedWithCustomError(campaignImpactModule, "UnauthorizedCaller");

    // DAO_ROLE can directly tune GenerosityIndex parameters
    await generosityIndex.connect(adminMultisig).grantRole(roles.DAO_ROLE, bob.address);
    await expect(generosityIndex.connect(bob).setGenerosityParams(6_000n, 4_500, 4_000)).to.emit(
      generosityIndex,
      "GenerosityParamsUpdated",
    );
    expect(await generosityIndex.generosityFactorK()).to.equal(6_000n);
    expect(await generosityIndex.generosityBonusCapBps()).to.equal(4_500n);
    expect(await generosityIndex.maxBeneficiaryShareBps()).to.equal(4_000n);

    // ResilienceIndex module setters enforce role & zero-address guards
    await expect(resilienceIndex.connect(alice).setGenerosityIndex(bob.address)).to.be.revertedWithCustomError(
      resilienceIndex,
      "UnauthorizedCaller",
    );
    await expect(
      resilienceIndex.connect(adminMultisig).setGenerosityIndex(ethers.ZeroAddress),
    ).to.be.revertedWithCustomError(resilienceIndex, "ZeroAddressNotAllowed");
    await expect(resilienceIndex.connect(alice).setCampaignImpactModule(bob.address)).to.be.revertedWithCustomError(
      resilienceIndex,
      "UnauthorizedCaller",
    );
    await expect(
      resilienceIndex.connect(adminMultisig).setCampaignImpactModule(ethers.ZeroAddress),
    ).to.be.revertedWithCustomError(resilienceIndex, "ZeroAddressNotAllowed");
  });
});
