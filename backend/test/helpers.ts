import type { Signer } from "ethers";
import type { HardhatEthers } from "@nomicfoundation/hardhat-ethers/types";
import {
  configureInitialGeography,
  INITIAL_GEOGRAPHY_SPEC,
  makeGeoLocation,
  computeGeoKey,
  computeRegionKey,
  computeCountryKey,
  encodeRegionCode,
  resolveRegionCode,
} from "../scripts/geography.js";

export { makeGeoLocation, computeGeoKey, computeRegionKey, computeCountryKey, encodeRegionCode, resolveRegionCode };

export const MemberType = {
  NONE: 0,
  ARTIST: 1,
  CULTURAL_MEDIATOR: 2,
  CURATOR: 3,
  INSTITUTIONAL_OPERATOR: 4,
  JOURNALIST: 5,
  MEMBER: 6,
  EXHIBITION_VENUE: 7,
  PRIVATE_OPERATOR: 8,
  RESEARCHER: 9,
  ARTIST_RUN_SPACE: 10,
  CONTEMPORARY_ART_NETWORK: 11,
} as const;

export const MemberStatus = {
  NONE: 0,
  BENEFACTOR: 1,
  PATRON: 2,
  GUEST: 3,
  FOUNDER: 4,
} as const;

export const CampaignCadence = {
  GENESIS: 0,
  SEMI_ANNUAL: 1,
  ANNUAL: 2,
  PERMANENT_FUND: 3,
} as const;

export const CampaignStatus = {
  NONE: 0,
  FUNDING: 1,
  ACTIVE: 2,
  CLOSED: 3,
} as const;

export const TOTAL_SUPPLY = 50_000_000n * 10n ** 18n;
export const REGISTRATION_FEE_EUR = 30n * 10n ** 18n;
export const ORACLE_PRICE_ALZE_EUR = 25_000_000n; // 0.25 EUR per ALZE -> 30 EUR = 120 ALZE
export const PARRAINAGE_BONUS = 5n * 10n ** 18n;

export const ROLES = (ethers: HardhatEthers) => ({
  DEFAULT_ADMIN_ROLE: ethers.ZeroHash,
  MODERATOR_ROLE: ethers.keccak256(ethers.toUtf8Bytes("MODERATOR_ROLE")),
  ISSUER_ROLE: ethers.keccak256(ethers.toUtf8Bytes("ISSUER_ROLE")),
  RECORDER_ROLE: ethers.keccak256(ethers.toUtf8Bytes("RECORDER_ROLE")),
  REGISTRY_ROLE: ethers.keccak256(ethers.toUtf8Bytes("REGISTRY_ROLE")),
  COUPON_ROLE: ethers.keccak256(ethers.toUtf8Bytes("COUPON_ROLE")),
  CAMPAIGN_ROLE: ethers.keccak256(ethers.toUtf8Bytes("CAMPAIGN_ROLE")),
  DAO_ROLE: ethers.keccak256(ethers.toUtf8Bytes("DAO_ROLE")),
});

export function makeDeployFixture(ethers: HardhatEthers) {
  return async function deployAlizeFixture() {
    const signers = await ethers.getSigners();
    const [
      deployer,
      adminMultisig,
      foundationSigner,
      alice,
      bob,
      carol,
      dave,
      eve,
      funder,
      other,
    ] = signers;

    const roles = ROLES(ethers);

    const oracle = await ethers.deployContract("MockPriceOracle", [8, ORACLE_PRICE_ALZE_EUR], deployer);
    const walletImpl = await ethers.deployContract("AlizeWallet", [], deployer);
    const alize = await ethers.deployContract("Alize", [adminMultisig.address, adminMultisig.address], deployer);
    const treasury = await ethers.deployContract(
      "AlizeTreasury",
      [adminMultisig.address, await alize.getAddress()],
      deployer,
    );
    const walletFactory = await ethers.deployContract(
      "WalletFactory",
      [await walletImpl.getAddress(), await alize.getAddress(), adminMultisig.address],
      deployer,
    );
    const resilienceIndex = await ethers.deployContract("ResilienceIndex", [adminMultisig.address], deployer);
    const membershipCard = await ethers.deployContract("MembershipCard", [adminMultisig.address], deployer);
    const membershipRegistry = await ethers.deployContract(
      "MembershipRegistry",
      [
        await walletFactory.getAddress(),
        await membershipCard.getAddress(),
        await alize.getAddress(),
        await treasury.getAddress(),
        await resilienceIndex.getAddress(),
        adminMultisig.address,
      ],
      deployer,
    );
    const alizeStaking = await ethers.deployContract(
      "AlizeStaking",
      [
        await alize.getAddress(),
        await resilienceIndex.getAddress(),
        await membershipRegistry.getAddress(),
        adminMultisig.address,
      ],
      deployer,
    );
    const impactCertificate = await ethers.deployContract(
      "ImpactCertificate",
      [await resilienceIndex.getAddress(), await treasury.getAddress(), adminMultisig.address],
      deployer,
    );
    const actionValidator = await ethers.deployContract(
      "ActionValidator",
      [
        await alize.getAddress(),
        await membershipCard.getAddress(),
        await membershipRegistry.getAddress(),
        await resilienceIndex.getAddress(),
        await treasury.getAddress(),
        adminMultisig.address,
      ],
      deployer,
    );
    const campaignManager = await ethers.deployContract(
      "CampaignManager",
      [
        await alize.getAddress(),
        await treasury.getAddress(),
        await membershipRegistry.getAddress(),
        await resilienceIndex.getAddress(),
        await actionValidator.getAddress(),
        adminMultisig.address,
        "https://alize.network/api/metadata/campaigns/1.json",
      ],
      deployer,
    );
    const supportCoupon = await ethers.deployContract(
      "SupportCoupon",
      [
        await alize.getAddress(),
        await treasury.getAddress(),
        await membershipRegistry.getAddress(),
        await alizeStaking.getAddress(),
        await resilienceIndex.getAddress(),
        await campaignManager.getAddress(),
        await oracle.getAddress(),
        adminMultisig.address,
      ],
      deployer,
    );

    const editorialImpact = await ethers.deployContract(
      "EditorialImpactIndex",
      [adminMultisig.address, adminMultisig.address, foundationSigner.address],
      deployer,
    );
    const generosityIndex = await ethers.deployContract(
      "GenerosityIndex",
      [adminMultisig.address, adminMultisig.address],
      deployer,
    );
    const campaignImpactModule = await ethers.deployContract(
      "CampaignImpactModule",
      [await resilienceIndex.getAddress(), adminMultisig.address],
      deployer,
    );
    const geographyRegistry = await ethers.deployContract(
      "GeographyRegistry",
      [adminMultisig.address, adminMultisig.address],
      deployer,
    );
    const resilienceLifecycle = await ethers.deployContract(
      "ResilienceLifecycleModule",
      [await resilienceIndex.getAddress(), adminMultisig.address, adminMultisig.address],
      deployer,
    );

    const regAddr = await membershipRegistry.getAddress();
    const stkAddr = await alizeStaking.getAddress();
    const avAddr = await actionValidator.getAddress();
    const cmAddr = await campaignManager.getAddress();
    const cpnAddr = await supportCoupon.getAddress();
    const treAddr = await treasury.getAddress();
    const riAddr = await resilienceIndex.getAddress();
    const eiAddr = await editorialImpact.getAddress();
    const giAddr = await generosityIndex.getAddress();
    const cimAddr = await campaignImpactModule.getAddress();
    const geoAddr = await geographyRegistry.getAddress();
    const rlmAddr = await resilienceLifecycle.getAddress();

    // Wire roles
    await membershipRegistry.connect(adminMultisig).setGeographyRegistry(geoAddr);
    await geographyRegistry.connect(adminMultisig).grantRole(roles.REGISTRY_ROLE, regAddr);
    await resilienceIndex.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, rlmAddr);
    await actionValidator.connect(adminMultisig).setEditorialImpactIndex(eiAddr);
    await editorialImpact.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, avAddr);
    await membershipCard.connect(adminMultisig).setRegistry(regAddr);
    await membershipCard.connect(adminMultisig).grantRole(roles.ISSUER_ROLE, regAddr);

    await walletFactory.connect(adminMultisig).grantRole(roles.REGISTRY_ROLE, regAddr);
    await walletFactory.connect(adminMultisig).setSpenderWhitelisted(stkAddr, true);

    await resilienceIndex.connect(adminMultisig).setCampaignManager(cmAddr);
    await resilienceIndex.connect(adminMultisig).setGenerosityIndex(giAddr);
    await resilienceIndex.connect(adminMultisig).setCampaignImpactModule(cimAddr);
    await generosityIndex.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, riAddr);
    await resilienceIndex.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, cimAddr);
    await resilienceIndex.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, regAddr);
    await resilienceIndex.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, stkAddr);
    await resilienceIndex.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, avAddr);
    await resilienceIndex.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, cpnAddr);
    await resilienceIndex.connect(adminMultisig).grantRole(roles.CAMPAIGN_ROLE, cmAddr);

    await campaignManager.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, riAddr);
    await campaignManager.connect(adminMultisig).grantRole(roles.RECORDER_ROLE, cimAddr);
    await campaignManager.connect(adminMultisig).grantRole(roles.COUPON_ROLE, cpnAddr);

    await treasury.connect(adminMultisig).grantRole(roles.REGISTRY_ROLE, regAddr);
    await treasury.connect(adminMultisig).grantRole(roles.COUPON_ROLE, cpnAddr);
    await treasury.connect(adminMultisig).grantRole(roles.CAMPAIGN_ROLE, cmAddr);

    await alizeStaking.connect(adminMultisig).grantRole(roles.REGISTRY_ROLE, regAddr);
    await alizeStaking.connect(adminMultisig).grantRole(roles.COUPON_ROLE, cpnAddr);

    // Fund Treasury with 50M ALZE and configure budgets + reserves
    await alize.connect(adminMultisig).transfer(treAddr, TOTAL_SUPPLY);

    const latestBlock = await ethers.provider.getBlock("latest");
    const now = BigInt(latestBlock!.timestamp);
    const oneYear = 365n * 24n * 3600n;

    await treasury
      .connect(adminMultisig)
      .setBudget(ethers.keccak256(ethers.toUtf8Bytes("REGISTRATION_BUDGET")), 1_000_000n * 10n ** 18n, now, now + oneYear);
    await treasury
      .connect(adminMultisig)
      .setBudget(ethers.keccak256(ethers.toUtf8Bytes("PARRAINAGE_BUDGET")), 200_000n * 10n ** 18n, now, now + oneYear);
    await treasury
      .connect(adminMultisig)
      .setBudget(ethers.keccak256(ethers.toUtf8Bytes("COUPON_BUDGET")), 500_000n * 10n ** 18n, now, now + oneYear);
    await treasury
      .connect(adminMultisig)
      .setBudget(ethers.keccak256(ethers.toUtf8Bytes("CAMPAIGN_BUDGET")), 250_000n * 10n ** 18n, now, now + oneYear);

    await treasury.connect(adminMultisig).fundRewardReserve(stkAddr, 500_000n * 10n ** 18n);
    await treasury.connect(adminMultisig).fundRewardReserve(avAddr, 250_000n * 10n ** 18n);

    // Configure MembershipRegistry
    await membershipRegistry.connect(adminMultisig).setStakingContract(stkAddr);
    await membershipRegistry.connect(adminMultisig).setPriceOracle(await oracle.getAddress());
    await membershipRegistry.connect(adminMultisig).setMaxOracleStaleness(3600);
    await membershipRegistry.connect(adminMultisig).setFoundationPaymentSigner(foundationSigner.address);
    await membershipRegistry.connect(adminMultisig).setFeeConfig({
      registrationFeeEur: REGISTRATION_FEE_EUR,
      foundationShareBps: 3500,
      memberShareBps: 3000,
      collectivelyBoostShareBps: 3500,
    });
    await membershipRegistry.connect(adminMultisig).setProbationPeriod(30 * 24 * 3600);
    await membershipRegistry.connect(adminMultisig).setSponsorshipCap(10, 30 * 24 * 3600);
    await membershipRegistry.connect(adminMultisig).setParrainageBonusAmount(PARRAINAGE_BONUS);

    // Configure Phase 2 DAO staking vote thresholds on AlizeStaking
    await alizeStaking.connect(adminMultisig).setMinStakeForVote(MemberType.INSTITUTIONAL_OPERATOR, 1_000n * 10n ** 18n);
    await alizeStaking.connect(adminMultisig).setMinStakeForVote(MemberType.EXHIBITION_VENUE, 500n * 10n ** 18n);
    await alizeStaking.connect(adminMultisig).setMinStakeForVote(MemberType.ARTIST_RUN_SPACE, 500n * 10n ** 18n);
    await alizeStaking.connect(adminMultisig).setMinStakeForVote(MemberType.CONTEMPORARY_ART_NETWORK, 500n * 10n ** 18n);

    // Configure SupportCoupon (default Model B split 8000 / 1000 / 1000 + initial open series #1)
    await supportCoupon.connect(adminMultisig).setFoundationPaymentSigner(foundationSigner.address);
    await supportCoupon
      .connect(adminMultisig)
      .createCouponSeries(1n, 5n * 10n ** 18n, 5_000n * 10n ** 18n, 0, "https://alize.network/api/metadata/coupons/series-1.json");

    // Configure ActionValidator & Campaign #1 educational services (10=Workshop, 11=Conference, 12=Web3 Game)
    await actionValidator.connect(adminMultisig).setServiceLocationRule(1, true, false);
    await actionValidator
      .connect(adminMultisig)
      .setServiceRewardConfig(1, 2n * 10n ** 18n, 2n * 10n ** 18n, 1n * 10n ** 18n);
    for (const campSvcId of [10n, 11n, 12n]) {
      await actionValidator.connect(adminMultisig).setServiceLocationRule(campSvcId, false, true);
      await actionValidator
        .connect(adminMultisig)
        .setServiceRewardConfig(campSvcId, 2n * 10n ** 18n, 2n * 10n ** 18n, 1n * 10n ** 18n);
      await campaignManager.connect(adminMultisig).setCampaignService(1n, campSvcId, true);
    }

    // Configure multi-country initial geography
    await configureInitialGeography(membershipRegistry, adminMultisig, INITIAL_GEOGRAPHY_SPEC);

    return {
      deployer,
      adminMultisig,
      foundationSigner,
      alice,
      bob,
      carol,
      dave,
      eve,
      funder,
      other,
      roles,
      oracle,
      walletImpl,
      alize,
      treasury,
      walletFactory,
      resilienceIndex,
      membershipCard,
      membershipRegistry,
      alizeStaking,
      impactCertificate,
      actionValidator,
      campaignManager,
      supportCoupon,
      editorialImpact,
      generosityIndex,
      campaignImpactModule,
      geographyRegistry,
      resilienceLifecycle,
    };
  };
}

let nonceSeq = 1n;
export function nextNonce(): bigint {
  return nonceSeq++;
}

export async function signPaymentAttestation(
  ethers: HardhatEthers,
  registryAddress: string,
  signer: Signer,
  params: {
    member: string;
    fiatAmountEur: bigint;
    paymentRef: string;
    countryCode: string;
    regionCode?: string;
    subdivisionCode: string;
    deadline: bigint;
    nonce: bigint;
    overrideLocationHash?: string;
  },
) {
  const { chainId } = await ethers.provider.getNetwork();
  const locationHash =
    params.overrideLocationHash ??
    computeGeoKey(params.countryCode, params.subdivisionCode, params.regionCode);
  const attestation = {
    member: params.member,
    fiatAmountEur: params.fiatAmountEur,
    paymentRef: params.paymentRef,
    locationHash,
    deadline: params.deadline,
    nonce: params.nonce,
  };
  const domain = {
    name: "AlizeMembershipRegistry",
    version: "1",
    chainId,
    verifyingContract: registryAddress,
  };
  const types = {
    PaymentAttestation: [
      { name: "member", type: "address" },
      { name: "fiatAmountEur", type: "uint256" },
      { name: "paymentRef", type: "bytes32" },
      { name: "locationHash", type: "bytes32" },
      { name: "deadline", type: "uint256" },
      { name: "nonce", type: "uint256" },
    ],
  };
  const signature = await signer.signTypedData(domain, types, attestation);
  return { attestation, signature };
}

export async function signCouponPaymentAttestation(
  ethers: HardhatEthers,
  supportCouponAddress: string,
  signer: Signer,
  params: {
    buyer: string;
    fiatAmountEur: bigint;
    paymentRef: string;
    seriesId: bigint;
    optionalBoostTarget?: string;
    deadline: bigint;
    nonce: bigint;
  },
) {
  const { chainId } = await ethers.provider.getNetwork();
  const boostTarget = params.optionalBoostTarget ?? ethers.ZeroAddress;
  const targetHash = ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "address"], [params.seriesId, boostTarget]),
  );
  const attestation = {
    buyer: params.buyer,
    fiatAmountEur: params.fiatAmountEur,
    paymentRef: params.paymentRef,
    targetHash,
    deadline: params.deadline,
    nonce: params.nonce,
  };
  const domain = {
    name: "AlizeSupportCoupon",
    version: "1",
    chainId,
    verifyingContract: supportCouponAddress,
  };
  const types = {
    CouponPaymentAttestation: [
      { name: "buyer", type: "address" },
      { name: "fiatAmountEur", type: "uint256" },
      { name: "paymentRef", type: "bytes32" },
      { name: "targetHash", type: "bytes32" },
      { name: "deadline", type: "uint256" },
      { name: "nonce", type: "uint256" },
    ],
  };
  const signature = await signer.signTypedData(domain, types, attestation);
  return { attestation, signature };
}

export async function signAccessRequest(
  ethers: HardhatEthers,
  actionValidatorAddress: string,
  signer: Signer,
  request: {
    member: string;
    cardId: bigint;
    serviceId: bigint;
    venue: string;
    location: { countryCode: string; regionCode: string; subdivisionCode: string };
    nonce: bigint;
    deadline: bigint;
  },
) {
  const { chainId } = await ethers.provider.getNetwork();
  const domain = {
    name: "AlizeActionValidator",
    version: "1",
    chainId,
    verifyingContract: actionValidatorAddress,
  };
  const types = {
    AccessRequest: [
      { name: "member", type: "address" },
      { name: "cardId", type: "uint256" },
      { name: "serviceId", type: "uint256" },
      { name: "venue", type: "address" },
      { name: "location", type: "GeoLocation" },
      { name: "nonce", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    GeoLocation: [
      { name: "countryCode", type: "bytes2" },
      { name: "regionCode", type: "bytes3" },
      { name: "subdivisionCode", type: "bytes3" },
    ],
  };
  return signer.signTypedData(domain, types, request);
}

export async function registerTestMember(
  ethers: HardhatEthers,
  ctx: Awaited<ReturnType<ReturnType<typeof makeDeployFixture>>>,
  applicant: Signer,
  opts: {
    memberType?: number;
    countryCode?: string;
    regionCode?: string;
    subdivisionCode?: string;
    sponsor?: string;
    boostBeneficiary?: string;
    donationShareBps?: number;
    fiatAmountEur?: bigint;
    uri?: string;
  } = {},
) {
  const latest = await ethers.provider.getBlock("latest");
  const deadline = BigInt(latest!.timestamp) + 3600n;
  const nonce = nextNonce();
  const countryCode = opts.countryCode ?? "FR";
  const subdivisionCode = opts.subdivisionCode ?? "75";
  const regionCode = opts.regionCode;
  const fiatAmountEur = opts.fiatAmountEur ?? REGISTRATION_FEE_EUR;
  const applicantAddress = await applicant.getAddress();
  const paymentRef = ethers.keccak256(
    ethers.toUtf8Bytes(`pay-${applicantAddress}-${nonce.toString()}`),
  );

  const { attestation, signature } = await signPaymentAttestation(
    ethers,
    await ctx.membershipRegistry.getAddress(),
    ctx.foundationSigner,
    {
      member: applicantAddress,
      fiatAmountEur,
      paymentRef,
      countryCode,
      regionCode,
      subdivisionCode,
      deadline,
      nonce,
    },
  );

  const tx = await ctx.membershipRegistry
    .connect(applicant)
    .registerMember(
      opts.memberType ?? MemberType.MEMBER,
      opts.uri ?? "ipfs://member-card",
      makeGeoLocation(countryCode, subdivisionCode, regionCode),
      opts.sponsor ?? ethers.ZeroAddress,
      opts.boostBeneficiary ?? ethers.ZeroAddress,
      opts.donationShareBps ?? 0,
      attestation,
      signature,
    );
  await tx.wait();

  if (!(await ctx.membershipRegistry.isActive(applicantAddress))) {
    await ctx.membershipRegistry.connect(ctx.adminMultisig).setMemberActiveState(applicantAddress, true);
  }

  const profile = await ctx.membershipRegistry.getProfile(applicantAddress);
  return {
    walletAddress: profile.wallet,
    cardId: profile.cardId,
    wallet: await ethers.getContractAt("AlizeWallet", profile.wallet),
  };
}
