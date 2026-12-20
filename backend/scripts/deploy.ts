import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { network } from "hardhat";
import type { NetworkConnection } from "hardhat/types/network";
import {
  APP_LOCALE,
  APP_DEFAULT_COUNTRY,
  configureInitialGeography,
  INITIAL_GEOGRAPHY_SPEC,
  makeGeoLocation,
  computeGeoKey,
  encodeCountryCode,
  encodeRegionCode,
  encodeSubdivisionCode,
  resolveRegionCode,
} from "./geography.js";

export const TOTAL_SUPPLY = 50_000_000n * 10n ** 18n;
export const YEAR1_REGISTRATION_BUDGET = 1_000_000n * 10n ** 18n;
export const YEAR1_PARRAINAGE_BUDGET = 200_000n * 10n ** 18n;
export const YEAR1_COUPON_BUDGET = 500_000n * 10n ** 18n;
export const YEAR1_CAMPAIGN_BUDGET = 250_000n * 10n ** 18n;
export const YEAR1_STAKING_RESERVE = 500_000n * 10n ** 18n;
export const YEAR1_SERVICE_RESERVE = 250_000n * 10n ** 18n;

const REGISTRATION_BUDGET_LABEL = "REGISTRATION_BUDGET";
const REGISTRATION_FEE_EUR = 8n * 10n ** 18n;
const PARRAINAGE_BONUS = 5n * 10n ** 18n;

function loadDotEnvIfPresent(): void {
  const envPath = path.resolve(".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    } else {
      const commentIdx = val.indexOf("#");
      if (commentIdx >= 0) {
        val = val.slice(0, commentIdx).trim();
      }
    }
    if (key.endsWith("_PRIVATE_KEY") && !/^0x[0-9a-fA-F]{64}$/.test(val)) {
      continue;
    }
    if (process.env[key] === undefined || process.env[key] === "") {
      process.env[key] = val;
    }
  }
}

function requireAddressEnv(name: string, ethersLib: { isAddress: (v: string) => boolean }): string {
  const val = process.env[name]?.trim();
  if (!val || !ethersLib.isAddress(val)) {
    throw new Error(
      `Missing or invalid required environment variable: ${name}. ` +
        `Create .env from .env.example (or export ${name}=0x...) with ADMIN_MULTISIG, PRICE_ORACLE, and FOUNDATION_PAYMENT_SIGNER.`,
    );
  }
  return val;
}

function parseIdList(raw: string | undefined): bigint[] {
  if (!raw || raw.trim().length === 0) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => BigInt(s));
}

/**
 * Fixture nommée (compatible Hardhat 3 networkHelpers.loadFixture) qui :
 * 1) déploie et câble l'intégralité des 11 contrats Phase 1 ;
 * 2) insère un jeu complet de données fictives pour le frontend Next.js.
 */
export async function deployAndSeedAlizeFixture(connection: NetworkConnection) {
  const { ethers } = connection;

  const adminMultisig = requireAddressEnv("ADMIN_MULTISIG", ethers);
  const foundationPaymentSigner = requireAddressEnv("FOUNDATION_PAYMENT_SIGNER", ethers);
  const rawPriceOracleEnv = process.env.PRICE_ORACLE?.trim();
  let priceOracle =
    rawPriceOracleEnv && ethers.isAddress(rawPriceOracleEnv)
      ? ethers.getAddress(rawPriceOracleEnv)
      : ethers.ZeroAddress;
  const rawOracleUpdater = process.env.ORACLE_UPDATER?.trim();
  const oracleUpdater =
    rawOracleUpdater && ethers.isAddress(rawOracleUpdater)
      ? ethers.getAddress(rawOracleUpdater)
      : foundationPaymentSigner;

  const signers = await ethers.getSigners();
  const [deployer] = signers;
  const networkInfo = await ethers.provider.getNetwork();
  const networkLabel = connection.networkName || `chain-${networkInfo.chainId.toString()}`;
  const isLocalNetwork = ["default", "localhost", "hardhat", "hardhatMainnet", "hardhatOp"].includes(networkLabel);

  const adminSigner =
    deployer.address.toLowerCase() === adminMultisig.toLowerCase()
      ? deployer
      : await ethers.getImpersonatedSigner(adminMultisig).catch(() => deployer);

  if (adminSigner.address.toLowerCase() !== adminMultisig.toLowerCase()) {
    throw new Error(
      `Deployer ${deployer.address} is not ADMIN_MULTISIG ${adminMultisig}; run initial configuration via Safe batch.`,
    );
  }

  // [Insertion 1] Oracle de prix ALZE/EUR :
  // - Si PRICE_ORACLE pointe déjà vers un contrat déployé -> réutilisation (External)
  // - Sinon en local avec USE_MOCK_ORACLE=true -> MockPriceOracle (tests uniquement)
  // - Sinon (défaut Production L1 Avalanche & local) -> AlizePriceOracle sécurisé (RBAC + bornes + circuit breaker + pause)
  let oracleType: "External" | "AlizePriceOracle" | "MockPriceOracle" = "External";
  let mockOracleAddress: string | null = null;
  const hasExistingOracle =
    priceOracle !== ethers.ZeroAddress && (await ethers.provider.getCode(priceOracle)) !== "0x";

  if (!hasExistingOracle) {
    if (isLocalNetwork && process.env.USE_MOCK_ORACLE === "true") {
      const mockOracle = await ethers.deployContract("MockPriceOracle", [8, 25_000_000n], deployer);
      await mockOracle.waitForDeployment();
      priceOracle = await mockOracle.getAddress();
      mockOracleAddress = priceOracle;
      oracleType = "MockPriceOracle";
    } else {
      const initialOraclePrice = BigInt(process.env.ORACLE_INITIAL_PRICE ?? "25000000"); // 0.25 EUR (8 decimals)
      const minOraclePrice = BigInt(process.env.ORACLE_MIN_PRICE ?? "5000000"); // 0.05 EUR
      const maxOraclePrice = BigInt(process.env.ORACLE_MAX_PRICE ?? "500000000"); // 5.00 EUR
      const maxOracleStepBps = Number(process.env.ORACLE_MAX_STEP_BPS ?? "1500"); // ±15% par mise à jour

      const prodOracle = await ethers.deployContract(
        "AlizePriceOracle",
        [8, initialOraclePrice, minOraclePrice, maxOraclePrice, maxOracleStepBps, adminMultisig, oracleUpdater],
        deployer,
      );
      await prodOracle.waitForDeployment();
      priceOracle = await prodOracle.getAddress();
      oracleType = "AlizePriceOracle";
    }
  }

  // --- Déploiement des 11 contrats Phase 1 (ordre strict des dépendances) ---
  const walletImpl = await ethers.deployContract("AlizeWallet", [], deployer);
  await walletImpl.waitForDeployment();

  const alize = await ethers.deployContract("Alize", [adminMultisig, adminMultisig], deployer);
  await alize.waitForDeployment();

  const treasury = await ethers.deployContract("AlizeTreasury", [adminMultisig, await alize.getAddress()], deployer);
  await treasury.waitForDeployment();

  const walletFactory = await ethers.deployContract(
    "WalletFactory",
    [await walletImpl.getAddress(), await alize.getAddress(), adminMultisig],
    deployer,
  );
  await walletFactory.waitForDeployment();

  const resilienceIndex = await ethers.deployContract("ResilienceIndex", [adminMultisig], deployer);
  await resilienceIndex.waitForDeployment();

  const membershipCard = await ethers.deployContract("MembershipCard", [adminMultisig], deployer);
  await membershipCard.waitForDeployment();

  const membershipRegistry = await ethers.deployContract(
    "MembershipRegistry",
    [
      await walletFactory.getAddress(),
      await membershipCard.getAddress(),
      await alize.getAddress(),
      await treasury.getAddress(),
      await resilienceIndex.getAddress(),
      adminMultisig,
    ],
    deployer,
  );
  await membershipRegistry.waitForDeployment();

  const alizeStaking = await ethers.deployContract(
    "AlizeStaking",
    [await alize.getAddress(), await resilienceIndex.getAddress(), await membershipRegistry.getAddress(), adminMultisig],
    deployer,
  );
  await alizeStaking.waitForDeployment();

  const impactCertificate = await ethers.deployContract(
    "ImpactCertificate",
    [await resilienceIndex.getAddress(), await treasury.getAddress(), adminMultisig],
    deployer,
  );
  await impactCertificate.waitForDeployment();

  const actionValidator = await ethers.deployContract(
    "ActionValidator",
    [
      await alize.getAddress(),
      await membershipCard.getAddress(),
      await membershipRegistry.getAddress(),
      await resilienceIndex.getAddress(),
      await treasury.getAddress(),
      adminMultisig,
    ],
    deployer,
  );
  await actionValidator.waitForDeployment();

  const genesisCampaignURI =
    process.env.GENESIS_CAMPAIGN_URI?.trim() || "https://alize.network/api/metadata/campaigns/1.json";
  const campaignManager = await ethers.deployContract(
    "CampaignManager",
    [
      await alize.getAddress(),
      await treasury.getAddress(),
      await membershipRegistry.getAddress(),
      await resilienceIndex.getAddress(),
      await actionValidator.getAddress(),
      adminMultisig,
      genesisCampaignURI,
    ],
    deployer,
  );
  await campaignManager.waitForDeployment();

  const supportCoupon = await ethers.deployContract(
    "SupportCoupon",
    [
      await alize.getAddress(),
      await treasury.getAddress(),
      await membershipRegistry.getAddress(),
      await alizeStaking.getAddress(),
      await resilienceIndex.getAddress(),
      await campaignManager.getAddress(),
      priceOracle,
      adminMultisig,
    ],
    deployer,
  );
  await supportCoupon.waitForDeployment();

  const rawDaoGovernor = process.env.DAO_TIMELOCK?.trim();
  const daoGovernor =
    rawDaoGovernor && ethers.isAddress(rawDaoGovernor)
      ? ethers.getAddress(rawDaoGovernor)
      : adminMultisig;
  const editorialImpact = await ethers.deployContract(
    "EditorialImpactIndex",
    [adminMultisig, daoGovernor, foundationPaymentSigner],
    deployer,
  );
  await editorialImpact.waitForDeployment();

  const generosityIndex = await ethers.deployContract(
    "GenerosityIndex",
    [adminMultisig, daoGovernor],
    deployer,
  );
  await generosityIndex.waitForDeployment();

  const campaignImpactModule = await ethers.deployContract(
    "CampaignImpactModule",
    [await resilienceIndex.getAddress(), adminMultisig],
    deployer,
  );
  await campaignImpactModule.waitForDeployment();

  const geographyRegistry = await ethers.deployContract(
    "GeographyRegistry",
    [adminMultisig, daoGovernor],
    deployer,
  );
  await geographyRegistry.waitForDeployment();

  const resilienceLifecycle = await ethers.deployContract(
    "ResilienceLifecycleModule",
    [await resilienceIndex.getAddress(), adminMultisig, daoGovernor],
    deployer,
  );
  await resilienceLifecycle.waitForDeployment();

  // --- Câblage des rôles et configuration initiale ---
  const ISSUER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("ISSUER_ROLE"));
  const REGISTRY_ROLE = ethers.keccak256(ethers.toUtf8Bytes("REGISTRY_ROLE"));
  const RECORDER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("RECORDER_ROLE"));
  const COUPON_ROLE = ethers.keccak256(ethers.toUtf8Bytes("COUPON_ROLE"));
  const CAMPAIGN_ROLE = ethers.keccak256(ethers.toUtf8Bytes("CAMPAIGN_ROLE"));
  const DAO_ROLE = ethers.keccak256(ethers.toUtf8Bytes("DAO_ROLE"));
  const MODERATOR_ROLE = ethers.keccak256(ethers.toUtf8Bytes("MODERATOR_ROLE"));
  const DEFAULT_ADMIN_ROLE = ethers.ZeroHash;

  // Compte applicatif DEFAULT_ADMIN_ROLE (Account Abstraction email/mot de passe)
  const adminEmail = (process.env.ADMIN_EMAIL?.trim().toLowerCase() || "admin@alize.app");
  const adminPassword =
    process.env.ADMIN_PASSWORD?.trim() || `AlizeAdmin-${crypto.randomBytes(6).toString("hex")}`;
  const adminAccountHash = ethers.keccak256(
    ethers.toUtf8Bytes(`alize-erc4337-poc-v1:email:${adminEmail}`),
  );
  const adminAccountAddress = ethers.getAddress(`0x${adminAccountHash.slice(-40)}`);
  const adminAccount = {
    email: adminEmail,
    password: adminPassword,
    address: adminAccountAddress,
    roles: ["DEFAULT_ADMIN_ROLE", "MODERATOR_ROLE"],
  };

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

  const cardBaseURI = process.env.CARD_BASE_URI?.trim() || "https://alizechain.org/api/metadata/cards/";
  await (await membershipRegistry.connect(adminSigner).setGeographyRegistry(geoAddr)).wait();
  await (await geographyRegistry.connect(adminSigner).grantRole(REGISTRY_ROLE, regAddr)).wait();
  await (await resilienceIndex.connect(adminSigner).grantRole(RECORDER_ROLE, rlmAddr)).wait();
  await (await membershipCard.connect(adminSigner).setRegistry(regAddr)).wait();
  await (await membershipCard.connect(adminSigner).setBaseURI(cardBaseURI)).wait();
  await (await membershipCard.connect(adminSigner).grantRole(ISSUER_ROLE, regAddr)).wait();
  await (await walletFactory.connect(adminSigner).grantRole(REGISTRY_ROLE, regAddr)).wait();
  await (await walletFactory.connect(adminSigner).setSpenderWhitelisted(stkAddr, true)).wait();
  await (await resilienceIndex.connect(adminSigner).setCampaignManager(cmAddr)).wait();
  await (await resilienceIndex.connect(adminSigner).setGenerosityIndex(giAddr)).wait();
  await (await resilienceIndex.connect(adminSigner).setCampaignImpactModule(cimAddr)).wait();
  await (await generosityIndex.connect(adminSigner).grantRole(RECORDER_ROLE, riAddr)).wait();
  await (await resilienceIndex.connect(adminSigner).grantRole(RECORDER_ROLE, cimAddr)).wait();
  await (await resilienceIndex.connect(adminSigner).grantRole(RECORDER_ROLE, regAddr)).wait();
  await (await resilienceIndex.connect(adminSigner).grantRole(RECORDER_ROLE, stkAddr)).wait();
  await (await resilienceIndex.connect(adminSigner).grantRole(RECORDER_ROLE, avAddr)).wait();
  await (await resilienceIndex.connect(adminSigner).grantRole(RECORDER_ROLE, cpnAddr)).wait();
  await (await resilienceIndex.connect(adminSigner).grantRole(CAMPAIGN_ROLE, cmAddr)).wait();
  await (await actionValidator.connect(adminSigner).setEditorialImpactIndex(eiAddr)).wait();
  await (await editorialImpact.connect(adminSigner).grantRole(RECORDER_ROLE, avAddr)).wait();
  await (await campaignManager.connect(adminSigner).grantRole(RECORDER_ROLE, riAddr)).wait();
  await (await campaignManager.connect(adminSigner).grantRole(RECORDER_ROLE, cimAddr)).wait();
  await (await campaignManager.connect(adminSigner).grantRole(COUPON_ROLE, cpnAddr)).wait();
  await (await treasury.connect(adminSigner).grantRole(REGISTRY_ROLE, regAddr)).wait();
  await (await treasury.connect(adminSigner).grantRole(COUPON_ROLE, cpnAddr)).wait();
  await (await treasury.connect(adminSigner).grantRole(CAMPAIGN_ROLE, cmAddr)).wait();
  await (await alizeStaking.connect(adminSigner).grantRole(REGISTRY_ROLE, regAddr)).wait();
  await (await alizeStaking.connect(adminSigner).grantRole(COUPON_ROLE, cpnAddr)).wait();

  // Attribution des rôles DEFAULT_ADMIN_ROLE + MODERATOR_ROLE au compte applicatif admin
  // Sécurité Production : uniquement sur réseau local (ou opt-in explicite ALLOW_POC_ADMIN_ACCOUNT=true)
  const grantPocAdminAccount = isLocalNetwork || process.env.ALLOW_POC_ADMIN_ACCOUNT === "true";
  if (grantPocAdminAccount && adminAccountAddress.toLowerCase() !== adminMultisig.toLowerCase()) {
    await (await supportCoupon.connect(adminSigner).grantRole(DEFAULT_ADMIN_ROLE, adminAccountAddress)).wait();
    await (await supportCoupon.connect(adminSigner).grantRole(MODERATOR_ROLE, adminAccountAddress)).wait();
    await (await membershipRegistry.connect(adminSigner).grantRole(DEFAULT_ADMIN_ROLE, adminAccountAddress)).wait();
    await (await membershipRegistry.connect(adminSigner).grantRole(MODERATOR_ROLE, adminAccountAddress)).wait();
    await (await actionValidator.connect(adminSigner).grantRole(DEFAULT_ADMIN_ROLE, adminAccountAddress)).wait();
    await (await actionValidator.connect(adminSigner).grantRole(MODERATOR_ROLE, adminAccountAddress)).wait();
    await (await treasury.connect(adminSigner).grantRole(DEFAULT_ADMIN_ROLE, adminAccountAddress)).wait();
    await (await resilienceIndex.connect(adminSigner).grantRole(DEFAULT_ADMIN_ROLE, adminAccountAddress)).wait();
    await (await membershipCard.connect(adminSigner).grantRole(DEFAULT_ADMIN_ROLE, adminAccountAddress)).wait();
    await (await alizeStaking.connect(adminSigner).grantRole(DEFAULT_ADMIN_ROLE, adminAccountAddress)).wait();
    await (await impactCertificate.connect(adminSigner).grantRole(DEFAULT_ADMIN_ROLE, adminAccountAddress)).wait();
    await (await walletFactory.connect(adminSigner).grantRole(DEFAULT_ADMIN_ROLE, adminAccountAddress)).wait();
    await (await alize.connect(adminSigner).grantRole(DEFAULT_ADMIN_ROLE, adminAccountAddress)).wait();
  }

  await (await alize.connect(adminSigner).transfer(treAddr, TOTAL_SUPPLY)).wait();

  const latestBlock = await ethers.provider.getBlock("latest");
  const now = BigInt(latestBlock!.timestamp);
  const oneYear = 365n * 24n * 3600n;
  const regBudgetKey = ethers.keccak256(ethers.toUtf8Bytes(REGISTRATION_BUDGET_LABEL));
  const parrainageBudgetKey = ethers.keccak256(ethers.toUtf8Bytes("PARRAINAGE_BUDGET"));
  const couponBudgetKey = ethers.keccak256(ethers.toUtf8Bytes("COUPON_BUDGET"));
  const campaignBudgetKey = ethers.keccak256(ethers.toUtf8Bytes("CAMPAIGN_BUDGET"));

  await (await treasury.connect(adminSigner).setBudget(regBudgetKey, YEAR1_REGISTRATION_BUDGET, now, now + oneYear)).wait();
  await (await treasury.connect(adminSigner).setBudget(parrainageBudgetKey, YEAR1_PARRAINAGE_BUDGET, now, now + oneYear)).wait();
  await (await treasury.connect(adminSigner).setBudget(couponBudgetKey, YEAR1_COUPON_BUDGET, now, now + oneYear)).wait();
  await (await treasury.connect(adminSigner).setBudget(campaignBudgetKey, YEAR1_CAMPAIGN_BUDGET, now, now + oneYear)).wait();
  await (await treasury.connect(adminSigner).fundRewardReserve(stkAddr, YEAR1_STAKING_RESERVE)).wait();
  await (await treasury.connect(adminSigner).fundRewardReserve(avAddr, YEAR1_SERVICE_RESERVE)).wait();

  await (await membershipRegistry.connect(adminSigner).setStakingContract(stkAddr)).wait();
  await (await membershipRegistry.connect(adminSigner).setPriceOracle(priceOracle)).wait();
  await (await membershipRegistry.connect(adminSigner).setMaxOracleStaleness(3600)).wait();
  await (await membershipRegistry.connect(adminSigner).setFoundationPaymentSigner(foundationPaymentSigner)).wait();
  await (
    await membershipRegistry.connect(adminSigner).setFeeConfig({
      registrationFeeEur: REGISTRATION_FEE_EUR,
      foundationShareBps: 3500,
      memberShareBps: 3000,
      collectivelyBoostShareBps: 3500,
    })
  ).wait();
  await (await membershipRegistry.connect(adminSigner).setProbationPeriod(30 * 24 * 3600)).wait();
  await (await membershipRegistry.connect(adminSigner).setSponsorshipCap(10, 30 * 24 * 3600)).wait();
  await (await membershipRegistry.connect(adminSigner).setParrainageBonusAmount(PARRAINAGE_BONUS)).wait();

  await (await supportCoupon.connect(adminSigner).setFoundationPaymentSigner(foundationPaymentSigner)).wait();
  // Série initiale unique sur Campagne #1 : Soutien libre (5 € – 5 000 €) ; l'admin peut créer d'autres séries ensuite
  const initialSeriesURI =
    process.env.INITIAL_COUPON_SERIES_URI?.trim() || "https://alize.network/api/metadata/coupons/series-1.json";
  await (
    await supportCoupon
      .connect(adminSigner)
      .createCouponSeries(1n, 5n * 10n ** 18n, 5_000n * 10n ** 18n, 0, initialSeriesURI)
  ).wait();

  await (await alizeStaking.connect(adminSigner).setMinSoutienAmount(10n * 10n ** 18n)).wait();
  await (await alizeStaking.connect(adminSigner).setSoutienLockPeriod(321 * 24 * 3600)).wait();
  await (await alizeStaking.connect(adminSigner).setCompensationParams(3, 540 * 24 * 3600)).wait();
  await (await alizeStaking.connect(adminSigner).setMinStakeForVote(4, 1_000n * 10n ** 18n)).wait();
  await (await alizeStaking.connect(adminSigner).setMinStakeForVote(7, 500n * 10n ** 18n)).wait();
  await (await alizeStaking.connect(adminSigner).setMinStakeForVote(10, 500n * 10n ** 18n)).wait();
  await (await alizeStaking.connect(adminSigner).setMinStakeForVote(11, 500n * 10n ** 18n)).wait();
  await (await alizeStaking.connect(adminSigner).configureRewardRate(10n ** 16n, 30 * 24 * 3600)).wait();

  await (await resilienceIndex.connect(adminSigner).setGenerosityParams(5000, 5000, 5000)).wait();
  await (await resilienceIndex.connect(adminSigner).setIrcPillarWeights([2500, 1500, 1500, 1500, 2000, 1000])).wait();
  await (await resilienceIndex.connect(adminSigner).setIcePillarWeights([2500, 2500, 3000, 2000])).wait();

  await configureInitialGeography(membershipRegistry, adminSigner, INITIAL_GEOGRAPHY_SPEC);

  await (await actionValidator.connect(adminSigner).setServiceLocationRule(1, true, false)).wait();
  await (await actionValidator.connect(adminSigner).setServiceRewardConfig(1, 2n * 10n ** 18n, 2n * 10n ** 18n, 1n * 10n ** 18n)).wait();
  // Service 2 : articles / presse / contenus hors-site (pas de correspondance obligatoire avec le territoire du lieu)
  await (await actionValidator.connect(adminSigner).setServiceLocationRule(2, false, true)).wait();
  await (await actionValidator.connect(adminSigner).setServiceRewardConfig(2, 2n * 10n ** 18n, 1n * 10n ** 18n, 1n * 10n ** 18n)).wait();
  // Services éducatifs Campagne #1 : 10=Atelier sensibilisation, 11=Conférence, 12=Jeu pédagogique Web3
  for (const campSvcId of [10n, 11n, 12n]) {
    await (await actionValidator.connect(adminSigner).setServiceLocationRule(campSvcId, false, true)).wait();
    await (
      await actionValidator
        .connect(adminSigner)
        .setServiceRewardConfig(campSvcId, 2n * 10n ** 18n, 2n * 10n ** 18n, 1n * 10n ** 18n)
    ).wait();
    await (await campaignManager.connect(adminSigner).setCampaignService(1n, campSvcId, true)).wait();
  }
  for (const offSiteId of parseIdList(process.env.OFFSITE_SERVICE_IDS)) {
    await (await actionValidator.connect(adminSigner).setServiceLocationRule(offSiteId, true, true)).wait();
  }
  for (const optionalId of parseIdList(process.env.VENUE_MATCH_OPTIONAL_IDS)) {
    await (await actionValidator.connect(adminSigner).setServiceLocationRule(optionalId, false, false)).wait();
  }

  // Vérification des invariants initiaux avant seed
  if ((await alize.totalSupply()) !== TOTAL_SUPPLY) {
    throw new Error("Supply invariant failed");
  }
  if ((await alizeStaking.membershipRegistry()) !== regAddr) {
    throw new Error("Staking registry invariant failed");
  }
  if (!(await membershipRegistry.isSupportedRegion("0x4652", encodeRegionCode("11")))) {
    throw new Error("FR region 11 (Île-de-France) invariant failed");
  }
  if (!(await membershipRegistry.isSupportedLocation("0x4652", encodeRegionCode("11"), "0x373500"))) {
    throw new Error("FR-11-75 geography invariant failed");
  }
  if (deployer.address.toLowerCase() !== adminMultisig.toLowerCase()) {
    if (await alize.hasRole(DEFAULT_ADMIN_ROLE, deployer.address)) {
      throw new Error("Deployer must not retain DEFAULT_ADMIN_ROLE");
    }
  }
  if ((await campaignManager.activeCampaignId()) !== 1n) {
    throw new Error("Genesis Campaign #1 must be ACTIVE at deployment");
  }
  if (
    (await campaignManager.hasRole(DAO_ROLE, adminMultisig)) ||
    (await campaignManager.hasRole(DAO_ROLE, deployer.address))
  ) {
    throw new Error("Neither adminMultisig nor deployer may hold DAO_ROLE before Phase 2 Timelock");
  }

  // ===========================================================================
  // DONNÉES FICTIVES POUR LE FRONTEND NEXT.JS (tous les MemberType + IRC / ICE)
  // Sécurité Production : désactivé par défaut hors réseau local (activer via SEED_DEMO=true)
  // ===========================================================================
  const seedEnabled = isLocalNetwork
    ? process.env.SEED_DEMO !== "false"
    : process.env.SEED_DEMO === "true";
  const demoAccounts: Array<Record<string, unknown>> = [];
  const demoProjects: Array<Record<string, unknown>> = [];
  let initialSnapshotId: string | null = null;

  if (seedEnabled && signers.length >= 14) {
    const foundationSigner =
      signers.find((s) => s.address.toLowerCase() === foundationPaymentSigner.toLowerCase()) ??
      (await ethers.getImpersonatedSigner(foundationPaymentSigner));

    const { chainId } = await ethers.provider.getNetwork();
    let nonce = 1n;

    // Helper EIP-712 PaymentAttestation + registerMember
    const registerDemoMember = async (
      signerIdx: number,
      memberType: number,
      label: string,
      country: string,
      subdivision: string,
      opts: { sponsor?: string; boost?: string; donationBps?: number; status?: number; verif?: number } = {},
    ) => {
      const s = signers[signerIdx];
      const n = nonce++;
      const deadline = now + 7200n;
      const paymentRef = ethers.keccak256(ethers.toUtf8Bytes(`demo-reg-${label}-${n.toString()}`));
      const locationHash = computeGeoKey(country, subdivision);
      const payment = {
        member: s.address,
        fiatAmountEur: REGISTRATION_FEE_EUR,
        paymentRef,
        locationHash,
        deadline,
        nonce: n,
      };
      const sig = await foundationSigner.signTypedData(
        { name: "AlizeMembershipRegistry", version: "1", chainId, verifyingContract: regAddr },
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
      await (
        await membershipRegistry
          .connect(s)
          .registerMember(
            memberType,
            `ipfs://alize-demo/${label.toLowerCase()}`,
            makeGeoLocation(country, subdivision),
            opts.sponsor ?? ethers.ZeroAddress,
            opts.boost ?? ethers.ZeroAddress,
            opts.donationBps ?? 0,
            payment,
            sig,
          )
      ).wait();

      if (opts.status !== undefined && opts.status > 0) {
        await (await membershipRegistry.connect(adminSigner).setMemberStatus(s.address, opts.status)).wait();
      }
      if (opts.verif !== undefined) {
        await (
          await membershipRegistry
            .connect(adminSigner)
            .setVerificationLevel(s.address, opts.verif, ethers.keccak256(ethers.toUtf8Bytes(`verif-${label}`)))
        ).wait();
      }
      if (!(await membershipRegistry.isActive(s.address))) {
        await (await membershipRegistry.connect(adminSigner).setMemberActiveState(s.address, true)).wait();
      }
      return s;
    };

    // [Insertion 2] Les 11 MemberType sur les comptes #2..#12 (multi-pays + parrainage + collectivelyBoost)
    const artist = await registerDemoMember(2, 1, "ARTIST", "FR", "75", { status: 4, verif: 3 });
    const venue = await registerDemoMember(3, 7, "EXHIBITION_VENUE", "FR", "75", { verif: 3 });
    const artistSpace = await registerDemoMember(4, 10, "ARTIST_RUN_SPACE", "FR", "69", { verif: 3 });
    const artNetwork = await registerDemoMember(5, 11, "CONTEMPORARY_ART_NETWORK", "BE", "BRU", { verif: 3 });
    const mediator = await registerDemoMember(6, 2, "CULTURAL_MEDIATOR", "FR", "13", {
      sponsor: artist.address,
      verif: 2,
    });
    const curator = await registerDemoMember(7, 3, "CURATOR", "DE", "BE", { verif: 3 });
    const institution = await registerDemoMember(8, 4, "INSTITUTIONAL_OPERATOR", "FR", "75", { status: 2, verif: 3 });
    const journalist = await registerDemoMember(9, 5, "JOURNALIST", "IT", "25", { verif: 2 });
    const member = await registerDemoMember(10, 6, "MEMBER", "FR", "2A", {
      sponsor: artist.address,
      boost: venue.address,
      donationBps: 5000,
      verif: 1,
    });
    const privateOp = await registerDemoMember(11, 8, "PRIVATE_OPERATOR", "ES", "MD", { status: 1, verif: 2 });
    const researcher = await registerDemoMember(12, 9, "RESEARCHER", "PT", "", { verif: 3 });

    // [Insertion 2b] 4 adhérents français vétérans (> 30 jours, probation expirée -> 36 ALZE débloqués) sur #14..#17
    interface SeededMemberMeta {
      s: typeof artist;
      memberTypeId: number;
      role: string;
      name: string;
      sigle: string;
      email: string;
      countryCode: string;
      departmentCode: string;
      departmentName: string;
      regionName: string;
      postalCode: string;
      communeName: string;
      geo: string;
      region: string;
      daysAgo?: number;
      boostBeneficiaryName?: string;
      donationShareBps?: number;
    }

    const veteranEntries: SeededMemberMeta[] = [];
    if (signers.length >= 18) {
      await (await membershipRegistry.connect(adminSigner).setProbationPeriod(0)).wait();
      try {
        const veteranArtist = await registerDemoMember(14, 1, "VETERAN_FR_ARTIST", "FR", "75", { verif: 3 });
        const veteranVenue = await registerDemoMember(15, 7, "VETERAN_FR_VENUE", "FR", "69", { verif: 3 });
        const veteranCurator = await registerDemoMember(16, 3, "VETERAN_FR_CURATOR", "FR", "33", { verif: 3 });
        const veteranMember = await registerDemoMember(17, 6, "VETERAN_FR_MEMBER", "FR", "31", {
          boost: veteranVenue.address,
          donationBps: 5000,
          verif: 2,
        });
        veteranEntries.push(
          {
            s: veteranArtist,
            memberTypeId: 1,
            role: "ARTIST",
            name: "Atelier Lumière Montmartre",
            sigle: "ALM",
            email: "alm.paris@alize.app",
            countryCode: "FR",
            departmentCode: "75",
            departmentName: "Paris",
            regionName: "Île-de-France",
            postalCode: "75018",
            communeName: "Paris",
            geo: "FR-75",
            region: resolveRegionCode("FR", "75"),
            daysAgo: 55,
          },
          {
            s: veteranVenue,
            memberTypeId: 7,
            role: "EXHIBITION_VENUE",
            name: "La Fabrique Contemporaine",
            sigle: "LFC",
            email: "lfc.lyon@alize.app",
            countryCode: "FR",
            departmentCode: "69",
            departmentName: "Rhône",
            regionName: "Auvergne-Rhône-Alpes",
            postalCode: "69001",
            communeName: "Lyon",
            geo: "FR-69",
            region: resolveRegionCode("FR", "69"),
            daysAgo: 50,
          },
          {
            s: veteranCurator,
            memberTypeId: 3,
            role: "CURATOR",
            name: "Collectif Garonne Curatorial",
            sigle: "CGC",
            email: "cgc.bordeaux@alize.app",
            countryCode: "FR",
            departmentCode: "33",
            departmentName: "Gironde",
            regionName: "Nouvelle-Aquitaine",
            postalCode: "33000",
            communeName: "Bordeaux",
            geo: "FR-33",
            region: resolveRegionCode("FR", "33"),
            daysAgo: 45,
          },
          {
            s: veteranMember,
            memberTypeId: 6,
            role: "MEMBER",
            name: "Camille Delacroix",
            sigle: "CD",
            email: "camille.toulouse@alize.app",
            countryCode: "FR",
            departmentCode: "31",
            departmentName: "Haute-Garonne",
            regionName: "Occitanie",
            postalCode: "31000",
            communeName: "Toulouse",
            geo: "FR-31",
            region: resolveRegionCode("FR", "31"),
            daysAgo: 40,
            boostBeneficiaryName: "La Fabrique Contemporaine",
            donationShareBps: 5000,
          },
        );
      } finally {
        await (await membershipRegistry.connect(adminSigner).setProbationPeriod(30 * 24 * 3600)).wait();
      }
    }

    // [Insertion 3] Dotations ALZE de test + Staking personnel (EOA et stakeFrom depuis AlizeWallet)
    for (const s of signers.slice(2, 14)) {
      await (await treasury.connect(adminSigner).fundRewardReserve(s.address, 2_000n * 10n ** 18n)).wait();
      await (await alize.connect(s).approve(stkAddr, 1_500n * 10n ** 18n)).wait();
    }
    for (const walletOwner of [artist, curator]) {
      const wAddr = await membershipRegistry.walletOf(walletOwner.address);
      await (await treasury.connect(adminSigner).fundRewardReserve(wAddr, 400n * 10n ** 18n)).wait();
      const wallet = await ethers.getContractAt("AlizeWallet", wAddr);
      await (await wallet.connect(walletOwner).approveSpender(await alize.getAddress(), stkAddr, 300n * 10n ** 18n)).wait();
      await (await alizeStaking.connect(walletOwner).stakeFrom(wAddr, 300n * 10n ** 18n)).wait();
    }
    await (await alizeStaking.connect(venue).stake(450n * 10n ** 18n)).wait();
    await (await alizeStaking.connect(artistSpace).stake(250n * 10n ** 18n)).wait();
    await (await alizeStaking.connect(institution).stake(1_100n * 10n ** 18n)).wait();
    await (await alizeStaking.connect(member).stake(200n * 10n ** 18n)).wait();

    // [Insertion 4] Soutiens délégués (soutenir) avec 0%, 50% et 100% de quote-part de donation -> bonus de générosité
    await (await alizeStaking.connect(member).soutenir(artist.address, 150n * 10n ** 18n, 10_000)).wait();
    await (await alizeStaking.connect(privateOp).soutenir(artist.address, 100n * 10n ** 18n, 5_000)).wait();
    await (await alizeStaking.connect(privateOp).soutenir(venue.address, 200n * 10n ** 18n, 5_000)).wait();
    await (await alizeStaking.connect(member).soutenir(artistSpace.address, 100n * 10n ** 18n, 0)).wait();

    // [Insertion 5] Validations QR EIP-712 (ActionValidator) & Réalisations uniques (IRC Activité / Réalisation)
    const validateDemoQr = async (actor: typeof artist, country: string, sub: string) => {
      const cardId = await membershipCard.cardOf(actor.address);
      const req = {
        member: actor.address,
        cardId,
        serviceId: 1n,
        venue: venue.address,
        location: makeGeoLocation(country, sub),
        nonce: nonce++,
        deadline: now + 7200n,
      };
      const sig = await actor.signTypedData(
        { name: "AlizeActionValidator", version: "1", chainId, verifyingContract: avAddr },
        {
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
        },
        req,
      );
      await (await actionValidator.connect(venue).validateAction(req, sig)).wait();
    };
    for (const actor of [artist, mediator, curator, member, researcher]) {
      await validateDemoQr(actor, "FR", "75");
    }
    for (const vet of veteranEntries) {
      await validateDemoQr(vet.s, "FR", "75");
    }
    await (
      await actionValidator
        .connect(adminSigner)
        .recordRealization(artist.address, ethers.keccak256(ethers.toUtf8Bytes("demo-real-artist-1")), makeGeoLocation("FR", "75"))
    ).wait();
    await (
      await actionValidator
        .connect(adminSigner)
        .recordRealization(venue.address, ethers.keccak256(ethers.toUtf8Bytes("demo-real-venue-1")), makeGeoLocation("FR", "75"))
    ).wait();

    // [Insertion 6] Bons de Campagne #1 (Série #1 Soutien libre : Modèle B 80% EUR / 10% Fondation / 10% Staking 321j)
    const buyDemoCampaignCoupon = async (
      buyer: typeof member,
      seriesId: bigint,
      optionalBoostTarget: string,
      fiatEur: bigint,
      tag: string,
    ) => {
      const targetHash = ethers.keccak256(
        ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "address"], [seriesId, optionalBoostTarget]),
      );
      const att = {
        buyer: buyer.address,
        fiatAmountEur: fiatEur,
        paymentRef: ethers.keccak256(ethers.toUtf8Bytes(`demo-cpn-${tag}`)),
        targetHash,
        deadline: now + 7200n,
        nonce: nonce++,
      };
      const sig = await foundationSigner.signTypedData(
        { name: "AlizeSupportCoupon", version: "1", chainId, verifyingContract: cpnAddr },
        {
          CouponPaymentAttestation: [
            { name: "buyer", type: "address" },
            { name: "fiatAmountEur", type: "uint256" },
            { name: "paymentRef", type: "bytes32" },
            { name: "targetHash", type: "bytes32" },
            { name: "deadline", type: "uint256" },
            { name: "nonce", type: "uint256" },
          ],
        },
        att,
      );
      await (await supportCoupon.connect(buyer).buyCampaignCoupon(seriesId, optionalBoostTarget, att, sig)).wait();
    };

    // Bon #1 : 50 € fléché 10% vers le lieu d'exposition (objectif 2.2)
    await buyDemoCampaignCoupon(member, 1n, venue.address, 50n * 10n ** 18n, "campaign1-venue-boost");
    // Bon #2 : 100 € vers la réserve collective de stabilité de la Campagne #1
    await buyDemoCampaignCoupon(mediator, 1n, ethers.ZeroAddress, 100n * 10n ** 18n, "campaign1-collective-reserve");
    demoProjects.push({
      campaignId: "1",
      seriesId: "1",
      title: "Campagne #1 (Genesis) — Soutien libre (5 € – 5 000 €)",
    });

    // [Insertion 7] Contribution financeur (#13), Snapshot O(1) #1 & ImpactCertificate SBT #1
    const funder = signers[13];
    await (await alize.connect(funder).approve(treAddr, 1_500n * 10n ** 18n)).wait();
    await (await treasury.connect(funder).contribute(1_500n * 10n ** 18n)).wait();
    await (await resilienceIndex.connect(adminSigner).snapshot()).wait();
    initialSnapshotId = "1";
    await (
      await impactCertificate
        .connect(adminSigner)
        .mintCertificate(funder.address, 1_500n * 10n ** 18n, 1n, "ipfs://alize-demo/impact-cert-1")
    ).wait();

    // Résumé des comptes démo exporté pour le frontend Next.js (avec email + mot de passe AA distinct par membre)
    const seededMeta: SeededMemberMeta[] = [
      {
        s: artist,
        memberTypeId: 1,
        role: "ARTIST",
        name: "Collectif Vidourle",
        sigle: "CV",
        email: "artiste.paris@alize.app",
        countryCode: "FR",
        departmentCode: "75",
        departmentName: "Paris",
        regionName: "Île-de-France",
        postalCode: "75011",
        communeName: "Paris",
        geo: "FR-75",
        region: resolveRegionCode("FR", "75"),
      },
      {
        s: venue,
        memberTypeId: 7,
        role: "EXHIBITION_VENUE",
        name: "Centre d'Art Contemporain de Nîmes",
        sigle: "CACN",
        email: "cacn.paris@alize.app",
        countryCode: "FR",
        departmentCode: "75",
        departmentName: "Paris",
        regionName: "Île-de-France",
        postalCode: "75003",
        communeName: "Paris",
        geo: "FR-75",
        region: resolveRegionCode("FR", "75"),
      },
      {
        s: artistSpace,
        memberTypeId: 10,
        role: "ARTIST_RUN_SPACE",
        name: "Atelier des Cévennes",
        sigle: "ADC",
        email: "adc.lyon@alize.app",
        countryCode: "FR",
        departmentCode: "69",
        departmentName: "Rhône",
        regionName: "Auvergne-Rhône-Alpes",
        postalCode: "69004",
        communeName: "Lyon",
        geo: "FR-69",
        region: resolveRegionCode("FR", "69"),
      },
      {
        s: artNetwork,
        memberTypeId: 11,
        role: "CONTEMPORARY_ART_NETWORK",
        name: "Réseau Art Contemporain Bruxelles",
        sigle: "RACB",
        email: "reseau.bruxelles@alize.app",
        countryCode: "BE",
        departmentCode: "BRU",
        departmentName: "Bruxelles-Capitale",
        regionName: "Bruxelles-Capitale",
        postalCode: "1000",
        communeName: "Bruxelles",
        geo: "BE-BRU",
        region: resolveRegionCode("BE", "BRU"),
      },
      {
        s: mediator,
        memberTypeId: 2,
        role: "CULTURAL_MEDIATOR",
        name: "Médiation Phocéenne",
        sigle: "MP",
        email: "mediateur.marseille@alize.app",
        countryCode: "FR",
        departmentCode: "13",
        departmentName: "Bouches-du-Rhône",
        regionName: "Provence-Alpes-Côte d'Azur",
        postalCode: "13001",
        communeName: "Marseille",
        geo: "FR-13",
        region: resolveRegionCode("FR", "13"),
      },
      {
        s: curator,
        memberTypeId: 3,
        role: "CURATOR",
        name: "Berlin Curatorial Studio",
        sigle: "BCS",
        email: "curateur.berlin@alize.app",
        countryCode: "DE",
        departmentCode: "BE",
        departmentName: "Berlin",
        regionName: "Berlin",
        postalCode: "10115",
        communeName: "Berlin",
        geo: "DE-BE",
        region: resolveRegionCode("DE", "BE"),
      },
      {
        s: institution,
        memberTypeId: 4,
        role: "INSTITUTIONAL_OPERATOR",
        name: "Direction Culturelle Île-de-France",
        sigle: "DCIDF",
        email: "institution.paris@alize.app",
        countryCode: "FR",
        departmentCode: "75",
        departmentName: "Paris",
        regionName: "Île-de-France",
        postalCode: "75001",
        communeName: "Paris",
        geo: "FR-75",
        region: resolveRegionCode("FR", "75"),
      },
      {
        s: journalist,
        memberTypeId: 5,
        role: "JOURNALIST",
        name: "Rivista Arte Milano",
        sigle: "RAM",
        email: "journaliste.milan@alize.app",
        countryCode: "IT",
        departmentCode: "25",
        departmentName: "Lombardie",
        regionName: "Lombardie",
        postalCode: "20121",
        communeName: "Milan",
        geo: "IT-25",
        region: resolveRegionCode("IT", "25"),
      },
      {
        s: member,
        memberTypeId: 6,
        role: "MEMBER",
        name: "Léna Santoni",
        sigle: "LS",
        email: "membre.ajaccio@alize.app",
        countryCode: "FR",
        departmentCode: "2A",
        departmentName: "Corse-du-Sud",
        regionName: "Corse",
        postalCode: "20000",
        communeName: "Ajaccio",
        geo: "FR-2A",
        region: resolveRegionCode("FR", "2A"),
        boostBeneficiaryName: "Centre d'Art Contemporain de Nîmes",
        donationShareBps: 5000,
      },
      {
        s: privateOp,
        memberTypeId: 8,
        role: "PRIVATE_OPERATOR",
        name: "Fundación Arte Madrid",
        sigle: "FAM",
        email: "operateur.madrid@alize.app",
        countryCode: "ES",
        departmentCode: "MD",
        departmentName: "Madrid",
        regionName: "Communauté de Madrid",
        postalCode: "28001",
        communeName: "Madrid",
        geo: "ES-MD",
        region: resolveRegionCode("ES", "MD"),
      },
      {
        s: researcher,
        memberTypeId: 9,
        role: "RESEARCHER",
        name: "Instituto Artes Lisboa",
        sigle: "IAL",
        email: "chercheur.lisbonne@alize.app",
        countryCode: "PT",
        departmentCode: "",
        departmentName: "Portugal",
        regionName: "Portugal",
        postalCode: "1100",
        communeName: "Lisbonne",
        geo: "PT",
        region: "",
      },
      ...veteranEntries,
    ];
    for (const item of seededMeta) {
      const p = await membershipRegistry.getProfile(item.s.address);
      const memberWallet = await ethers.getContractAt("AlizeWallet", p.wallet);
      const lockedAlze = await memberWallet.lockedBalance();
      const unlockedAlze = await memberWallet.unlockedBalance();
      const simulatedCreatedAt =
        item.daysAgo !== undefined
          ? new Date(Date.now() - item.daysAgo * 24 * 3600 * 1000).toISOString()
          : new Date().toISOString();
      const memberPassword = `Alize-${crypto.randomBytes(5).toString("hex")}`;
      demoAccounts.push({
        memberType: item.role,
        memberTypeId: item.memberTypeId,
        name: item.name,
        sigle: item.sigle,
        email: item.email,
        password: memberPassword,
        address: item.s.address,
        wallet: p.wallet,
        cardId: p.cardId.toString(),
        countryCode: item.countryCode,
        departmentCode: item.departmentCode,
        departmentName: item.departmentName,
        region: item.region,
        regionName: item.regionName,
        postalCode: item.postalCode,
        communeName: item.communeName,
        geo: item.geo,
        probationExpired: lockedAlze === 0n,
        registeredAt: simulatedCreatedAt,
        boostBeneficiaryName: item.boostBeneficiaryName,
        donationShareBps: item.donationShareBps,
        walletUnlockedAlze: unlockedAlze.toString(),
        walletLockedAlze: lockedAlze.toString(),
        ircScoreBps: (await resilienceIndex.getIrcScore(item.s.address)).toString(),
        iceScoreBps: (await resilienceIndex.getIceScore(item.s.address)).toString(),
        ownStakedAlze: (await alizeStaking.ownStakedOf(item.s.address)).toString(),
        delegatedStakeAlze: (await alizeStaking.delegatedStakeOf(item.s.address)).toString(),
        isCountedInDiversity: await resilienceIndex.isCountedMember(item.s.address),
      });
    }
    demoAccounts.push({
      memberType: "FUNDER",
      address: funder.address,
      certificateId: "1",
      contributionAlze: (1_500n * 10n ** 18n).toString(),
    });
  }

  return {
    network: networkLabel,
    chainId: networkInfo.chainId.toString(),
    isLocalNetwork,
    APP_LOCALE,
    APP_DEFAULT_COUNTRY,
    adminMultisig,
    adminAccount: grantPocAdminAccount ? adminAccount : null,
    priceOracle,
    oracleType,
    oracleUpdater,
    cardBaseURI,
    soutienLockPeriodDays: 321,
    mockOracleDeployed: mockOracleAddress,
    foundationPaymentSigner,
    initialSnapshotId,
    contracts: {
      AlizePriceOracle: oracleType === "AlizePriceOracle" ? priceOracle : null,
      AlizeWalletImpl: await walletImpl.getAddress(),
      Alize: await alize.getAddress(),
      AlizeTreasury: treAddr,
      WalletFactory: await walletFactory.getAddress(),
      ResilienceIndex: await resilienceIndex.getAddress(),
      MembershipCard: await membershipCard.getAddress(),
      MembershipRegistry: regAddr,
      AlizeStaking: stkAddr,
      ImpactCertificate: await impactCertificate.getAddress(),
      ActionValidator: avAddr,
      CampaignManager: cmAddr,
      SupportCoupon: cpnAddr,
      EditorialImpactIndex: eiAddr,
      GenerosityIndex: giAddr,
      CampaignImpactModule: cimAddr,
      GeographyRegistry: geoAddr,
      ResilienceLifecycleModule: rlmAddr,
    },
    genesisCampaignId: "1",
    initialCouponSeriesId: "1",
    demoProjects,
    demoAccounts,
  };
}

export async function main() {
  loadDotEnvIfPresent();

  const connection = await network.getOrCreate();
  const useFixture =
    process.env.USE_LOAD_FIXTURE !== "false" &&
    ["default", "localhost", "hardhatMainnet", "hardhatOp"].includes(connection.networkName);

  const output = useFixture
    ? await connection.networkHelpers.loadFixture(deployAndSeedAlizeFixture)
    : await deployAndSeedAlizeFixture(connection);

  const outDir = path.resolve("deployments");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `${output.network}.json`);
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2));

  // Synchronise les identifiants PoC locaux vers le frontend s'il est présent à côté du backend
  const frontendDataDir = path.resolve("..", "frontend", "data");
  if (fs.existsSync(path.resolve("..", "frontend"))) {
    fs.mkdirSync(frontendDataDir, { recursive: true });
    if (output.adminAccount) {
      fs.writeFileSync(
        path.join(frontendDataDir, "admin-credentials.json"),
        JSON.stringify(
          {
            network: output.network,
            chainId: output.chainId,
            adminMultisig: output.adminMultisig,
            adminAccount: output.adminAccount,
            updatedAt: new Date().toISOString(),
          },
          null,
          2,
        ),
      );
    }
    const aaDemoMembers = output.demoAccounts.filter((acc) => typeof acc.email === "string" && typeof acc.password === "string");
    if (aaDemoMembers.length > 0) {
      fs.writeFileSync(
        path.join(frontendDataDir, "demo-accounts.json"),
        JSON.stringify(
          {
            network: output.network,
            chainId: output.chainId,
            accounts: aaDemoMembers,
            updatedAt: new Date().toISOString(),
          },
          null,
          2,
        ),
      );
    }
  }

  console.log(`\nDeployment complete (${output.network}, chainId ${output.chainId}) -> ${outPath}`);
  console.log("Deployed contracts:");
  for (const [name, address] of Object.entries(output.contracts)) {
    if (address) {
      console.log(`  ${name.padEnd(20)} : ${address}`);
    }
  }
  console.log("\nProduction configuration:");
  console.log(`  Price Oracle         : ${output.priceOracle} (${output.oracleType})`);
  console.log(`  Oracle Updater       : ${output.oracleUpdater}`);
  console.log(`  Card Base URI        : ${output.cardBaseURI}`);
  console.log(`  Soutien Lock Period  : ${output.soutienLockPeriodDays} days`);
  console.log(`  Admin Multisig       : ${output.adminMultisig}`);
  if (output.adminAccount) {
    console.log("\nDEFAULT_ADMIN_ROLE PoC account (local DApp login):");
    console.log(`  Email                : ${output.adminAccount.email}`);
    console.log(`  Password             : ${output.adminAccount.password}`);
    console.log(`  Smart Account        : ${output.adminAccount.address}`);
    console.log(`  Roles                : ${output.adminAccount.roles.join(", ")}`);
  } else {
    console.log("\nProduction mode: PoC email admin account NOT granted any on-chain role (only Admin Multisig holds DEFAULT_ADMIN_ROLE).");
  }
  if (output.demoAccounts.length > 0) {
    console.log(
      `\nSeeded ${output.demoAccounts.length} demo accounts & ${output.demoProjects.length} projects (snapshotId=${output.initialSnapshotId}).`,
    );
    const printableMembers = output.demoAccounts.filter(
      (acc) => typeof acc.email === "string" && typeof acc.password === "string",
    );
    if (printableMembers.length > 0) {
      console.log("\nComptes adhérents Account Abstraction (DApp login) :");
      console.log(
        `| ${"Carte".padEnd(7)} | ${"Signer".padEnd(42)} | ${"Profil".padEnd(28)} | ${"Territoire".padEnd(18)} | ${"Adresse mail".padEnd(28)} | ${"Mot de passe".padEnd(16)} |`,
      );
      console.log(`|${"-".repeat(9)}|${"-".repeat(44)}|${"-".repeat(30)}|${"-".repeat(20)}|${"-".repeat(30)}|${"-".repeat(18)}|`);
      for (const acc of printableMembers) {
        const card = `card-${String(acc.cardId ?? "")}`;
        const signer = String(acc.address ?? "");
        const profil = `${String(acc.memberType ?? "")}${acc.probationExpired ? " (>30j)" : ""}`;
        const territory = `${String(acc.geo ?? "")}${acc.region ? ` (R${String(acc.region)})` : ""}`;
        const email = String(acc.email ?? "");
        const pwd = String(acc.password ?? "");
        console.log(
          `| ${card.padEnd(7)} | ${signer.padEnd(42)} | ${profil.padEnd(28)} | ${territory.padEnd(18)} | ${email.padEnd(28)} | ${pwd.padEnd(16)} |`,
        );
      }
    }
  }
  console.log("");

  return output;
}

if (
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv.some((arg) => arg.endsWith("deploy.ts") || arg.endsWith("deploy.js"))
) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
