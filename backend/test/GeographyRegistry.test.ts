import { expect } from "chai";
import { network } from "hardhat";
import { makeDeployFixture } from "./helpers.js";

const { ethers, networkHelpers } = await network.create();
const deployFixture = makeDeployFixture(ethers);

describe("GeographyRegistry Modular Split (MembershipRegistry Options A + B)", function () {
  it("keeps MembershipRegistry and GeographyRegistry well below EIP-170 limit", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const mrCode = await ethers.provider.getCode(await ctx.membershipRegistry.getAddress());
    const geoCode = await ethers.provider.getCode(await ctx.geographyRegistry.getAddress());

    const mrBytes = (mrCode.length - 2) / 2;
    const geoBytes = (geoCode.length - 2) / 2;

    expect(mrBytes).to.be.lessThan(20_000);
    expect(geoBytes).to.be.lessThan(7_000);
  });

  it("enforces constructor guards, DAO_ROLE governance, and REGISTRY_ROLE isolation", async function () {
    const ctx = await networkHelpers.loadFixture(deployFixture);
    const { adminMultisig, alice, bob, membershipRegistry, geographyRegistry, roles } = ctx;

    const GeoFactory = await ethers.getContractFactory("GeographyRegistry");
    await expect(GeoFactory.deploy(ethers.ZeroAddress, adminMultisig.address)).to.be.revertedWithCustomError(
      GeoFactory,
      "ZeroAddressNotAllowed",
    );
    await expect(GeoFactory.deploy(adminMultisig.address, ethers.ZeroAddress)).to.be.revertedWithCustomError(
      GeoFactory,
      "ZeroAddressNotAllowed",
    );

    // Unauthorized direct writes revert
    await expect(geographyRegistry.connect(alice).setCountrySupport("0x4245", true, false)).to.be.revertedWithCustomError(
      geographyRegistry,
      "UnauthorizedCaller",
    );

    // DAO_ROLE can directly configure GeographyRegistry and MembershipRegistry reflects it live
    await geographyRegistry.connect(adminMultisig).grantRole(roles.DAO_ROLE, bob.address);
    await expect(geographyRegistry.connect(bob).setCountrySupport("0x4245", true, false)).to.emit(
      geographyRegistry,
      "CountrySupportUpdated",
    );
    expect(await membershipRegistry.supportedCountries("0x4245")).to.equal(true);
    expect(await membershipRegistry.isSupportedLocation("0x4245", "0x000000", "0x000000")).to.equal(true);

    // MembershipRegistry setter enforces role & zero-address guards
    await expect(membershipRegistry.connect(alice).setGeographyRegistry(bob.address)).to.be.revertedWithCustomError(
      membershipRegistry,
      "AccessControlUnauthorizedAccount",
    );
    await expect(
      membershipRegistry.connect(adminMultisig).setGeographyRegistry(ethers.ZeroAddress),
    ).to.be.revertedWithCustomError(membershipRegistry, "ZeroAddressNotAllowed");
  });
});
