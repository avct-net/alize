/**
 * Seeds the 8 official Alize Chain fixtures ON-CHAIN as real ERC-4337 AlizeSmartAccount
 * instances on the deployed Avalanche L1 (`--network alize`), matching exact client-side
 * owner derivation (`alize-erc4337-owner-v1:email:<email>`), so every fixture:
 *  - Exists on-chain in MembershipRegistry (real SBT cardId, real AlizeWallet clone, isActive=true)
 *  - Can log in directly on Web & React Native with email + password (0-gas ERC-4337)
 *  - Can receive real on-chain `collectivelyBoost` and `soutenir` delegations
 *
 * Also refreshes `AlizePriceOracle` price if stale, executes real `ActionValidator.validateAction`
 * UserOps so `camille@alize.app` holds 10.00 liquid ALZE ready to demonstrate `soutenir` live,
 * and writes synchronized off-chain metadata to `../frontend/data/` and `deployments/alize-fixtures.json`.
 *
 * Usage:
 *   npx hardhat run scripts/seed-alize-fixtures.ts --network alize
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { network } from "hardhat";
import { computeGeoKey, makeGeoLocation, resolveRegionCode } from "./geography.js";

interface FixtureSpec {
  key: string;
  memberType: number;
  memberTypeLabel: string;
  name: string;
  sigle: string;
  email: string;
  password: string;
  countryCode: string;
  departmentCode: string;
  departmentName: string;
  regionName: string;
  postalCode: string;
  communeName: string;
  coordinates: [number, number];
  images: string[];
  description: string;
  isBoostable: boolean;
  boostKey?: string;
  donationShareBps?: number;
  actionCount?: number;
}

const FIXTURES: FixtureSpec[] = [
  {
    key: "cacn",
    memberType: 7,
    memberTypeLabel: "EXHIBITION_VENUE",
    name: "Centre d'Art Contemporain de Nîmes",
    sigle: "CACN",
    email: "cacn@alize.app",
    password: "Alize-CACN-2026",
    countryCode: "FR",
    departmentCode: "30",
    departmentName: "Gard",
    regionName: "Occitanie",
    postalCode: "30000",
    communeName: "Nîmes",
    coordinates: [4.3601, 43.8367],
    images: ["/venues/cacn-1.jpg", "/venues/cacn-2.jpg", "/venues/cacn-3.jpg"],
    description:
      "Lieu dédié à la création contemporaine, résidences d'artistes et expositions monographiques au cœur du Gard.",
    isBoostable: true,
    actionCount: 1,
  },
  {
    key: "adc",
    memberType: 10,
    memberTypeLabel: "ARTIST_RUN_SPACE",
    name: "Atelier des Cévennes",
    sigle: "ADC",
    email: "adc@alize.app",
    password: "Alize-ADC-2026",
    countryCode: "FR",
    departmentCode: "30",
    departmentName: "Gard",
    regionName: "Occitanie",
    postalCode: "30140",
    communeName: "Anduze",
    coordinates: [3.9856, 44.0544],
    images: ["/venues/adc-1.jpg", "/venues/adc-2.jpg"],
    description:
      "Artist-run space indépendant dédié aux pratiques expérimentales, éditions et rencontres publiques.",
    isBoostable: true,
    actionCount: 1,
  },
  {
    key: "raco",
    memberType: 11,
    memberTypeLabel: "CONTEMPORARY_ART_NETWORK",
    name: "Réseau Art Contemporain Occitanie",
    sigle: "RACO",
    email: "raco@alize.app",
    password: "Alize-RACO-2026",
    countryCode: "FR",
    departmentCode: "30",
    departmentName: "Gard",
    regionName: "Occitanie",
    postalCode: "30700",
    communeName: "Uzès",
    coordinates: [4.4197, 44.0125],
    images: ["/venues/raco-1.jpg", "/venues/raco-2.jpg"],
    description:
      "Réseau fédérant les centres d'art, espaces indépendants et collectifs du territoire.",
    isBoostable: true,
  },
  {
    key: "vidourle",
    memberType: 1,
    memberTypeLabel: "ARTIST",
    name: "Collectif Vidourle",
    sigle: "CV",
    email: "vidourle@alize.app",
    password: "Alize-CV-2026",
    countryCode: "FR",
    departmentCode: "30",
    departmentName: "Gard",
    regionName: "Occitanie",
    postalCode: "30610",
    communeName: "Sauve",
    coordinates: [3.9486, 43.9422],
    images: ["/venues/actor-vidourle.jpg"],
    description: "Collectif d'artistes plasticiens implanté à Sauve.",
    isBoostable: false,
  },
  {
    key: "montmartre",
    memberType: 1,
    memberTypeLabel: "ARTIST",
    name: "Atelier Lumière Montmartre",
    sigle: "ALM",
    email: "montmartre@alize.app",
    password: "Alize-ALM-2026",
    countryCode: "FR",
    departmentCode: "75",
    departmentName: "Paris",
    regionName: "Île-de-France",
    postalCode: "75018",
    communeName: "Paris",
    coordinates: [2.3431, 48.8867],
    images: ["/venues/actor-montmartre.jpg"],
    description:
      "Atelier de création plastique et gravure contemporaine à Montmartre.",
    isBoostable: false,
  },
  {
    key: "fabrique",
    memberType: 7,
    memberTypeLabel: "EXHIBITION_VENUE",
    name: "La Fabrique Contemporaine",
    sigle: "LFC",
    email: "fabrique@alize.app",
    password: "Alize-LFC-2026",
    countryCode: "FR",
    departmentCode: "69",
    departmentName: "Rhône",
    regionName: "Auvergne-Rhône-Alpes",
    postalCode: "69001",
    communeName: "Lyon",
    coordinates: [4.832, 45.7676],
    images: ["/venues/actor-fabrique.jpg"],
    description:
      "Lieu d'exposition et de médiation dédié aux scènes émergentes en Auvergne-Rhône-Alpes.",
    isBoostable: true,
  },
  {
    key: "garonne",
    memberType: 3,
    memberTypeLabel: "CURATOR",
    name: "Collectif Garonne Curatorial",
    sigle: "CGC",
    email: "garonne@alize.app",
    password: "Alize-CGC-2026",
    countryCode: "FR",
    departmentCode: "33",
    departmentName: "Gironde",
    regionName: "Nouvelle-Aquitaine",
    postalCode: "33000",
    communeName: "Bordeaux",
    coordinates: [-0.5792, 44.8378],
    images: ["/venues/actor-garonne.jpg"],
    description:
      "Plateforme de commissariat d'exposition et de recherche territoriale en Nouvelle-Aquitaine.",
    isBoostable: false,
  },
  {
    key: "camille",
    memberType: 6,
    memberTypeLabel: "MEMBER",
    name: "Camille Delacroix",
    sigle: "CD",
    email: "camille@alize.app",
    password: "Alize-CD-2026",
    countryCode: "FR",
    departmentCode: "31",
    departmentName: "Haute-Garonne",
    regionName: "Occitanie",
    postalCode: "31000",
    communeName: "Toulouse",
    coordinates: [1.4442, 43.6047],
    images: ["/venues/actor-camille.jpg"],
    description:
      "Adhérente culturelle active en Occitanie participant aux expositions et rencontres du réseau Alize.",
    isBoostable: false,
    boostKey: "cacn",
    donationShareBps: 5000,
    actionCount: 5, // 5 × 2 ALZE = 10.00 ALZE liquides prêts pour démontrer `soutenir` en live
  },
];

function loadDotEnvIfPresent(): void {
  const envPath = path.resolve(".env");
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function packUint128Pair(ethers: any, high: bigint, low: bigint): string {
  return ethers.solidityPacked(["uint128", "uint128"], [high, low]);
}

function hashMemberPassword(password: string): { saltHex: string; hashHex: string } {
  const saltHex = crypto.randomBytes(16).toString("hex");
  const hashHex = crypto.scryptSync(password, saltHex, 64).toString("hex");
  return { saltHex, hashHex };
}

async function main() {
  loadDotEnvIfPresent();
  const connection = await network.getOrCreate();
  const { ethers } = connection;
  const [admin] = await ethers.getSigners();
  const net = await ethers.provider.getNetwork();
  const networkLabel = connection.networkName || `chain-${net.chainId.toString()}`;

  const corePath = path.resolve("deployments", `${networkLabel}.json`);
  const aaPath = path.resolve("deployments", `${networkLabel}-aa.json`);
  if (!fs.existsSync(corePath) || !fs.existsSync(aaPath)) {
    throw new Error(`Missing deployment files (${corePath} / ${aaPath}). Run deploy.ts and deploy-aa.ts first.`);
  }

  const core = JSON.parse(fs.readFileSync(corePath, "utf8"));
  const aa = JSON.parse(fs.readFileSync(aaPath, "utf8"));

  const regAddr: string = core.contracts.MembershipRegistry;
  const cardAddr: string = core.contracts.MembershipCard;
  const avAddr: string = core.contracts.ActionValidator;
  const alzeAddr: string = core.contracts.Alize;
  const oracleAddr: string = core.contracts.AlizePriceOracle;
  const epAddr: string = aa.contracts.EntryPointV07;
  const factoryAddr: string = aa.contracts.AlizeSmartAccountFactory;
  const paymasterAddr: string = aa.contracts.AlizeVerifyingPaymaster;

  const registry = await ethers.getContractAt("MembershipRegistry", regAddr, admin);
  const actionValidator = await ethers.getContractAt("ActionValidator", avAddr, admin);
  const alize = await ethers.getContractAt("Alize", alzeAddr, admin);
  const entryPoint = await ethers.getContractAt("AlizeEntryPointV07", epAddr, admin);
  const factory = await ethers.getContractAt("AlizeSmartAccountFactory", factoryAddr, admin);
  const paymaster = await ethers.getContractAt("AlizeVerifyingPaymaster", paymasterAddr, admin);
  const smartAccountIface = (await ethers.getContractFactory("AlizeSmartAccount")).interface;

  // Ensure oracle price is fresh
  if (oracleAddr) {
    const oracle = await ethers.getContractAt("AlizePriceOracle", oracleAddr, admin);
    await (await oracle.updatePrice(25_000_000n)).wait();
  }

  const feeCfg = await registry.feeConfig();
  const registrationFeeEur: bigint = feeCfg.registrationFeeEur;

  // Helper: execute a sponsored ERC-4337 UserOp for a deterministic email owner
  async function executeSponsoredOp(
    email: string,
    target: string,
    innerData: string,
    callGasLimit: bigint,
  ) {
    const ownerKey = ethers.keccak256(
      ethers.toUtf8Bytes(`alize-erc4337-owner-v1:email:${email.trim().toLowerCase()}`),
    );
    const ownerWallet = new ethers.Wallet(ownerKey);
    const sender: string = await factory.getAccountAddress(ownerWallet.address, 0n);
    const code = await ethers.provider.getCode(sender);
    const isDeployed = code !== "0x";
    const initCode = isDeployed
      ? "0x"
      : ethers.concat([
          factoryAddr,
          factory.interface.encodeFunctionData("createAccount", [ownerWallet.address, 0n]),
        ]);

    const nonce: bigint = await entryPoint.getNonce(sender, 0n);
    const callData = smartAccountIface.encodeFunctionData("execute", [target, 0n, innerData]);

    const verificationGasLimit = isDeployed ? 250_000n : 450_000n;
    const preVerificationGas = 60_000n;
    const pmVerifGas = 150_000n;
    const pmPostOpGas = 80_000n;

    const feeData = await ethers.provider.getFeeData();
    const liveGasPrice = feeData.gasPrice ?? 1_000_000_000n;
    const maxFeePerGas = liveGasPrice > 1n ? liveGasPrice * 2n : 10n;
    const maxPriorityFeePerGas = 1n;

    const accountGasLimits = packUint128Pair(ethers, verificationGasLimit, callGasLimit);
    const gasFees = packUint128Pair(ethers, maxPriorityFeePerGas, maxFeePerGas);

    const block = await ethers.provider.getBlock("latest");
    const validAfter = BigInt((block?.timestamp ?? Math.floor(Date.now() / 1000)) - 60);
    const validUntil = validAfter + 3600n;

    const baseOp = {
      sender,
      nonce,
      initCode,
      callData,
      accountGasLimits,
      preVerificationGas,
      gasFees,
      paymasterAndData: "0x",
      signature: "0x",
    };

    const pmHash: string = await paymaster.getHash(baseOp, validUntil, validAfter);
    const pmSig = await admin.signMessage(ethers.getBytes(pmHash));
    const paymasterAndData = ethers.concat([
      paymasterAddr,
      ethers.solidityPacked(["uint128", "uint128", "uint48", "uint48"], [pmVerifGas, pmPostOpGas, validUntil, validAfter]),
      pmSig,
    ]);

    const opWithPm = { ...baseOp, paymasterAndData };
    const userOpHash: string = await entryPoint.getUserOpHash(opWithPm);
    const userSig = await ownerWallet.signMessage(ethers.getBytes(userOpHash));
    const finalOp = { ...opWithPm, signature: userSig };

    const handleOpsGas =
      ((verificationGasLimit + callGasLimit + preVerificationGas + pmVerifGas + pmPostOpGas + 350_000n) * 115n) / 100n;

    const tx = await entryPoint.handleOps([finalOp], admin.address, { gasLimit: handleOpsGas });
    const receipt = await tx.wait();

    // Verify UserOperationEvent.success === true
    let succeeded = false;
    for (const log of receipt!.logs) {
      if (log.address.toLowerCase() !== epAddr.toLowerCase()) continue;
      try {
        const parsed = entryPoint.interface.parseLog(log);
        if (parsed?.name === "UserOperationEvent") {
          succeeded = Boolean(parsed.args.success);
        }
        if (parsed?.name === "UserOperationRevertReason") {
          throw new Error(`UserOp reverted for ${email}: ${parsed.args.revertReason}`);
        }
      } catch (e: any) {
        if (e?.message?.startsWith("UserOp reverted")) throw e;
      }
    }
    if (!succeeded) {
      throw new Error(`UserOp did not succeed for ${email} (tx ${receipt!.hash})`);
    }

    return { sender, ownerWallet, txHash: receipt!.hash };
  }

  const seededByKey = new Map<string, any>();
  const seededList: any[] = [];
  let paymentNonce = 1001n;
  let actionNonceBase = BigInt(Date.now());

  for (const fx of FIXTURES) {
    const ownerKey = ethers.keccak256(
      ethers.toUtf8Bytes(`alize-erc4337-owner-v1:email:${fx.email.trim().toLowerCase()}`),
    );
    const ownerWallet = new ethers.Wallet(ownerKey);
    const smartAccount: string = await factory.getAccountAddress(ownerWallet.address, 0n);
    const alreadyReg: boolean = await registry.isRegistered(smartAccount);
    let regTxHash: string | undefined;

    if (!alreadyReg) {
      const blk = await ethers.provider.getBlock("latest");
      const nowTs = BigInt(blk?.timestamp ?? Math.floor(Date.now() / 1000));
      const pNonce = paymentNonce++;
      const paymentRef = ethers.keccak256(ethers.toUtf8Bytes(`alize-seed-${fx.key}-${pNonce.toString()}`));
      const locationHash = computeGeoKey(fx.countryCode, fx.departmentCode);
      const payment = {
        member: smartAccount,
        fiatAmountEur: registrationFeeEur,
        paymentRef,
        locationHash,
        deadline: nowTs + 3600n,
        nonce: pNonce,
      };

      const paymentSig = await admin.signTypedData(
        { name: "AlizeMembershipRegistry", version: "1", chainId: net.chainId, verifyingContract: regAddr },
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

      const boostTarget = fx.boostKey ? seededByKey.get(fx.boostKey)?.address ?? ethers.ZeroAddress : ethers.ZeroAddress;
      const boostBps = fx.boostKey ? fx.donationShareBps ?? 5000 : 0;

      const regCalldata = registry.interface.encodeFunctionData("registerMember", [
        fx.memberType,
        "",
        makeGeoLocation(fx.countryCode, fx.departmentCode),
        ethers.ZeroAddress,
        boostTarget,
        boostBps,
        payment,
        paymentSig,
      ]);

      const opRes = await executeSponsoredOp(fx.email, regAddr, regCalldata, 2_800_000n);
      regTxHash = opRes.txHash;
    }

    // Activate support-eligible actors on-chain so they are immediately active & boostable/sponsorable
    if (!(await registry.isActive(smartAccount))) {
      await (await registry.setMemberActiveState(smartAccount, true)).wait();
    }

    const profile = await registry.getProfile(smartAccount);
    const cardId = profile.cardId.toString();
    const walletAddress = profile.wallet;

    // Optional real ActionValidator scans (gives real liquid ALZE on-chain + populates IRC/ICE)
    const serviceRotation = [10n, 11n, 12n, 2n, 10n];
    for (let i = 0; i < (fx.actionCount ?? 0); i++) {
      const blk = await ethers.provider.getBlock("latest");
      const nowTs = BigInt(blk?.timestamp ?? Math.floor(Date.now() / 1000));
      const serviceId = serviceRotation[i % serviceRotation.length];
      const aNonce = actionNonceBase++;
      const loc = makeGeoLocation(fx.countryCode, fx.departmentCode);
      const accessReq = {
        member: smartAccount,
        cardId: profile.cardId,
        serviceId,
        venue: ethers.ZeroAddress,
        location: loc,
        nonce: aNonce,
        deadline: nowTs + 600n,
      };
      const actionSig = await ownerWallet.signTypedData(
        { name: "AlizeActionValidator", version: "1", chainId: net.chainId, verifyingContract: avAddr },
        {
          GeoLocation: [
            { name: "countryCode", type: "bytes2" },
            { name: "regionCode", type: "bytes3" },
            { name: "subdivisionCode", type: "bytes3" },
          ],
          AccessRequest: [
            { name: "member", type: "address" },
            { name: "cardId", type: "uint256" },
            { name: "serviceId", type: "uint256" },
            { name: "venue", type: "address" },
            { name: "location", type: "GeoLocation" },
            { name: "nonce", type: "uint256" },
            { name: "deadline", type: "uint256" },
          ],
        },
        accessReq,
      );
      const valCalldata = actionValidator.interface.encodeFunctionData("validateAction", [accessReq, actionSig]);
      await executeSponsoredOp(fx.email, avAddr, valCalldata, 1_600_000n);
    }

    const liquidAlze = ethers.formatUnits(await alize.balanceOf(smartAccount), 18);
    const walletContract = await ethers.getContractAt("AlizeWallet", walletAddress, admin);
    const lockedAlze = ethers.formatUnits(await walletContract.lockedBalance(), 18);
    const regionCode = resolveRegionCode(fx.countryCode, fx.departmentCode);

    const record = {
      ...fx,
      id: `member-${smartAccount.toLowerCase().slice(2, 14)}`,
      address: smartAccount,
      walletAddress,
      cardId,
      regionCode,
      isActive: true,
      liquidAlze,
      lockedAlze,
      regTxHash,
      boostBeneficiaryName: fx.boostKey ? seededByKey.get(fx.boostKey)?.sigle : undefined,
      createdAt: new Date().toISOString(),
    };
    seededByKey.set(fx.key, record);
    seededList.push(record);
  }

  // Save backend/deployments/alize-fixtures.json
  const fixturesOutPath = path.resolve("deployments", `${networkLabel}-fixtures.json`);
  fs.writeFileSync(
    fixturesOutPath,
    JSON.stringify(
      {
        network: networkLabel,
        chainId: net.chainId.toString(),
        seededAt: new Date().toISOString(),
        fixtures: seededList,
      },
      null,
      2,
    ),
  );

  // Sync frontend/data/ cleanly (actors indexed by address, member-accounts with scrypt hashes, news with real author addresses)
  const frontendDataDir = path.resolve("..", "frontend", "data");
  const actorsDir = path.join(frontendDataDir, "actors");
  fs.mkdirSync(actorsDir, { recursive: true });
  for (const f of fs.readdirSync(actorsDir)) {
    if (f.endsWith(".json")) fs.unlinkSync(path.join(actorsDir, f));
  }

  const memberAccounts: any[] = [];
  for (const r of seededList) {
    const publicActor = {
      id: r.id,
      address: r.address,
      cardId: r.cardId,
      memberType: r.memberType,
      name: r.name,
      sigle: r.sigle,
      countryCode: r.countryCode,
      departmentCode: r.departmentCode,
      departmentName: r.departmentName,
      regionName: r.regionName,
      postalCode: r.postalCode,
      communeName: r.communeName,
      coordinates: r.coordinates,
      images: r.images,
      description: r.description,
      isBoostable: r.isBoostable,
      isActive: true,
      createdAt: r.createdAt,
    };
    fs.writeFileSync(path.join(actorsDir, `${r.id}.json`), JSON.stringify(publicActor, null, 2) + "\n");

    const { saltHex, hashHex } = hashMemberPassword(r.password);
    memberAccounts.push({
      email: r.email,
      passwordSalt: saltHex,
      passwordHash: hashHex,
      address: r.address,
      createdAt: r.createdAt,
      updatedAt: r.createdAt,
      membership: {
        memberAddress: r.address,
        walletAddress: r.walletAddress,
        cardId: r.cardId,
        memberType: r.memberType,
        name: r.name,
        sigle: r.sigle,
        avatarUrl: r.images[0],
        location: {
          countryCode: r.countryCode,
          countryLabel: "France",
          postalCode: r.postalCode,
          communeName: r.communeName,
          departmentCode: r.departmentCode,
          departmentName: r.departmentName,
          regionCode: r.regionCode,
          regionName: r.regionName,
          coordinates: r.coordinates,
        },
        mode: "onchain",
        isActive: true,
        txHash: r.regTxHash,
        boostBeneficiaryName: r.boostBeneficiaryName,
        donationShareBps: r.boostBeneficiaryName ? r.donationShareBps : undefined,
        createdAt: r.createdAt,
      },
    });
  }
  fs.writeFileSync(
    path.join(frontendDataDir, "member-accounts.json"),
    JSON.stringify({ accounts: memberAccounts }, null, 2) + "\n",
  );

  // Sync news.json with real on-chain author addresses for CACN, ADC, RACO
  const cacn = seededByKey.get("cacn");
  const adc = seededByKey.get("adc");
  const raco = seededByKey.get("raco");
  const seededNews = [
    {
      id: "news-cacn-horizons",
      title: "Horizons Minéraux — Cycle d'hiver au CACN",
      newsType: "exhibition",
      startDate: "2026-12-12",
      endDate: "2027-02-28",
      summary:
        "Exposition collective réunissant six artistes plasticiens autour des matières géologiques méditerranéennes. QR IRC disponible sur place.",
      imageUrl: "/venues/cacn-1.jpg",
      authorAddress: cacn.address,
      authorName: cacn.name,
      authorSigle: cacn.sigle,
      authorMemberType: cacn.memberType,
      locationLabel: "Nîmes (30)",
      status: "published",
      needsReview: false,
      shareCount: 14,
      sharedBy: [],
      createdAt: "2026-12-01T10:30:00.000Z",
      updatedAt: "2026-12-01T10:30:00.000Z",
    },
    {
      id: "news-adc-residence",
      title: "Sortie de résidence printemps — Atelier des Cévennes",
      newsType: "residency_output",
      startDate: "2027-01-15",
      endDate: "2027-01-18",
      summary:
        "Restitution publique de la résidence de recherche et micro-édition avec rencontres d'artistes et atelier d'impression ouvert au public.",
      imageUrl: "/venues/adc-2.jpg",
      authorAddress: adc.address,
      authorName: adc.name,
      authorSigle: adc.sigle,
      authorMemberType: adc.memberType,
      locationLabel: "Anduze (30)",
      status: "published",
      needsReview: false,
      shareCount: 9,
      sharedBy: [],
      createdAt: "2026-12-02T14:00:00.000Z",
      updatedAt: "2026-12-02T14:00:00.000Z",
    },
    {
      id: "news-raco-bilan",
      title: "Publication du bilan territorial IRC Occitanie",
      newsType: "network",
      startDate: "2026-12-04",
      summary:
        "Première synthèse trimestrielle des actions culturelles validées et des parrainages déployés dans le Gard et les départements voisins.",
      imageUrl: "/venues/raco-2.jpg",
      authorAddress: raco.address,
      authorName: raco.name,
      authorSigle: raco.sigle,
      authorMemberType: raco.memberType,
      locationLabel: "Uzès (30)",
      status: "published",
      needsReview: false,
      shareCount: 7,
      sharedBy: [],
      createdAt: "2026-12-04T09:00:00.000Z",
      updatedAt: "2026-12-04T09:00:00.000Z",
    },
  ];
  fs.writeFileSync(
    path.join(frontendDataDir, "news.json"),
    JSON.stringify({ items: seededNews }, null, 2) + "\n",
  );

  // Print complete table for logs
  console.log(`\n=== ALIZE L1 FIXTURES SEEDED ON-CHAIN (${networkLabel}) -> ${fixturesOutPath} ===`);
  console.log(
    `| ${"Card".padEnd(6)} | ${"Profil".padEnd(24)} | ${"Nom".padEnd(35)} | ${"Email".padEnd(22)} | ${"Mot de passe".padEnd(16)} | ${"Smart Account".padEnd(42)} | ${"ALZE liq / prob".padEnd(16)} |`,
  );
  console.log(`|${"-".repeat(8)}|${"-".repeat(26)}|${"-".repeat(37)}|${"-".repeat(24)}|${"-".repeat(18)}|${"-".repeat(44)}|${"-".repeat(18)}|`);
  for (const r of seededList) {
    console.log(
      `| #${r.cardId.padEnd(5)} | ${r.memberTypeLabel.padEnd(24)} | ${r.name.padEnd(35)} | ${r.email.padEnd(22)} | ${r.password.padEnd(16)} | ${r.address} | ${(r.liquidAlze + " / " + r.lockedAlze).padEnd(16)} |`,
    );
  }
  console.log("");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
