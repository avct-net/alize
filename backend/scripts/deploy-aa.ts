/**
 * Déploiement de la brique ERC-4337 v0.7 (Account Abstraction) sur ton L1 Avalanche ou en local :
 *  1. EntryPoint v0.7 (réutilise 0x0000000071727De22E5E9d8BAf0edAc6f37da032 ou ENTRYPOINT_ADDRESS si déjà déployé, sinon déploie AlizeEntryPointV07)
 *  2. AlizeSmartAccountFactory (CREATE2 + EIP-1167 clones d'AlizeSmartAccount avec ERC-1271 & ERC721Holder)
 *  3. AlizeVerifyingPaymaster (sponsorisation gas 1 wei avec signature off-chain + whitelist des contrats Alize)
 *  4. Dépôt initial + stake du Paymaster sur EntryPoint (requis par Pimlico Alto / Alchemy Rundler)
 *
 * Usage :
 *   npx hardhat run scripts/deploy-aa.ts --network alize
 *   npx hardhat run scripts/deploy-aa.ts --network localhost
 */
import fs from "node:fs";
import path from "node:path";
import { network } from "hardhat";
import type { NetworkConnection } from "hardhat/types/network";

const CANONICAL_ENTRYPOINT_V07 = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";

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

export async function deployAlizeAA(connection: NetworkConnection) {
  const { ethers } = connection;
  const [deployer] = await ethers.getSigners();
  const networkInfo = await ethers.provider.getNetwork();
  const networkLabel = connection.networkName || `chain-${networkInfo.chainId.toString()}`;

  const rawAdmin = process.env.ADMIN_MULTISIG?.trim();
  const adminMultisig =
    rawAdmin && ethers.isAddress(rawAdmin) ? ethers.getAddress(rawAdmin) : deployer.address;

  const rawPaymasterSigner =
    process.env.PAYMASTER_SIGNER?.trim() || process.env.FOUNDATION_PAYMENT_SIGNER?.trim();
  const paymasterSigner =
    rawPaymasterSigner && ethers.isAddress(rawPaymasterSigner)
      ? ethers.getAddress(rawPaymasterSigner)
      : deployer.address;

  // 1. EntryPoint v0.7 : réutilise le singleton canonique ou ENTRYPOINT_ADDRESS s'il a déjà du bytecode
  const requestedEntryPoint = process.env.ENTRYPOINT_ADDRESS?.trim() || CANONICAL_ENTRYPOINT_V07;
  let entryPointAddress = ethers.getAddress(requestedEntryPoint);
  let entryPointSource: "CanonicalOrExisting" | "AlizeEntryPointV07" = "CanonicalOrExisting";

  if ((await ethers.provider.getCode(entryPointAddress)) === "0x") {
    const ep = await ethers.deployContract("AlizeEntryPointV07", [], deployer);
    await ep.waitForDeployment();
    entryPointAddress = await ep.getAddress();
    entryPointSource = "AlizeEntryPointV07";
  }

  // 2. AlizeSmartAccountFactory (+ master AlizeSmartAccount)
  const factory = await ethers.deployContract("AlizeSmartAccountFactory", [entryPointAddress], deployer);
  await factory.waitForDeployment();
  const factoryAddress = await factory.getAddress();
  const accountImplAddress = await factory.accountImplementation();

  // 3. AlizeVerifyingPaymaster
  const paymaster = await ethers.deployContract(
    "AlizeVerifyingPaymaster",
    [entryPointAddress, adminMultisig, paymasterSigner],
    deployer,
  );
  await paymaster.waitForDeployment();
  const paymasterAddress = await paymaster.getAddress();

  const adminSigner =
    deployer.address.toLowerCase() === adminMultisig.toLowerCase()
      ? deployer
      : await ethers.getImpersonatedSigner(adminMultisig).catch(() => null);

  // 4. Whitelist automatique des contrats Alize si deployments/<network>.json existe
  const whitelistedTargets: string[] = [];
  const coreDeployPath = path.resolve("deployments", `${networkLabel}.json`);
  if (adminSigner && fs.existsSync(coreDeployPath)) {
    const coreDeploy = JSON.parse(fs.readFileSync(coreDeployPath, "utf8")) as {
      contracts?: Record<string, string | null>;
    };
    const c = coreDeploy.contracts ?? {};
    const targetNames = [
      "MembershipRegistry",
      "ActionValidator",
      "AlizeStaking",
      "Alize",
      "AlizeTreasury",
      "CampaignManager",
      "SupportCoupon",
      "EditorialImpactIndex",
      "ResilienceLifecycleModule",
    ];
    for (const name of targetNames) {
      const addr = c[name];
      if (addr && ethers.isAddress(addr)) {
        await (await paymaster.connect(adminSigner).setAllowedTarget(addr, true)).wait();
        whitelistedTargets.push(`${name}:${addr}`);
      }
    }
    const walletFactoryAddr = c["WalletFactory"];
    if (walletFactoryAddr && ethers.isAddress(walletFactoryAddr)) {
      await (await paymaster.connect(adminSigner).setWalletFactory(walletFactoryAddr)).wait();
      whitelistedTargets.push(`WalletFactory(dynamic AlizeWallet):${walletFactoryAddr}`);
    }
    if (whitelistedTargets.length > 0 && process.env.PAYMASTER_ENFORCE_WHITELIST !== "false") {
      await (await paymaster.connect(adminSigner).setEnforceTargetWhitelist(true)).wait();
    }
  }

  // 5. Financement initial du Paymaster sur EntryPoint (dépôt + stake bundler)
  const depositEth = process.env.PAYMASTER_INITIAL_DEPOSIT_ETH?.trim() || "0.1";
  const depositWei = ethers.parseEther(depositEth);
  if (depositWei > 0n) {
    await (await paymaster.connect(deployer).deposit({ value: depositWei })).wait();
  }

  const stakeEth = process.env.PAYMASTER_STAKE_ETH?.trim() || "0.01";
  const stakeWei = ethers.parseEther(stakeEth);
  const unstakeDelaySec = Number(process.env.PAYMASTER_UNSTAKE_DELAY_SEC ?? "86400");
  if (adminSigner && stakeWei > 0n) {
    await (await paymaster.connect(adminSigner).addStake(unstakeDelaySec, { value: stakeWei })).wait();
  }

  return {
    network: networkLabel,
    chainId: networkInfo.chainId.toString(),
    entryPointSource,
    adminMultisig,
    paymasterSigner,
    whitelistedTargets,
    paymasterDepositWei: (await paymaster.getDeposit()).toString(),
    contracts: {
      EntryPointV07: entryPointAddress,
      AlizeSmartAccountImpl: accountImplAddress,
      AlizeSmartAccountFactory: factoryAddress,
      AlizeVerifyingPaymaster: paymasterAddress,
    },
  };
}

export async function main() {
  loadDotEnvIfPresent();
  const connection = await network.getOrCreate();
  const output = await deployAlizeAA(connection);

  const outDir = path.resolve("deployments");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `${output.network}-aa.json`);
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2));

  console.log(`\nERC-4337 v0.7 AA deployment complete (${output.network}, chainId ${output.chainId}) -> ${outPath}`);
  console.log(`  EntryPoint v0.7          : ${output.contracts.EntryPointV07} (${output.entryPointSource})`);
  console.log(`  AlizeSmartAccount Impl   : ${output.contracts.AlizeSmartAccountImpl}`);
  console.log(`  AlizeSmartAccountFactory : ${output.contracts.AlizeSmartAccountFactory}`);
  console.log(`  AlizeVerifyingPaymaster  : ${output.contracts.AlizeVerifyingPaymaster}`);
  console.log(`  Paymaster VerifyingSigner: ${output.paymasterSigner}`);
  console.log(`  Paymaster Deposit (wei)  : ${output.paymasterDepositWei}`);
  if (output.whitelistedTargets.length > 0) {
    console.log(`  Whitelisted targets (${output.whitelistedTargets.length}):`);
    for (const t of output.whitelistedTargets) console.log(`    - ${t}`);
  }

  console.log("\nVariables à copier dans frontend/.env.local :");
  console.log(`NEXT_PUBLIC_ENTRYPOINT_ADDRESS=${output.contracts.EntryPointV07}`);
  console.log(`NEXT_PUBLIC_AA_FACTORY_ADDRESS=${output.contracts.AlizeSmartAccountFactory}`);
  console.log(`NEXT_PUBLIC_PAYMASTER_ADDRESS=${output.contracts.AlizeVerifyingPaymaster}`);
  console.log(`NEXT_PUBLIC_BUNDLER_URL=http://localhost:4337`);
  console.log(`# Côté serveur (même clé que paymasterSigner) :`);
  console.log(`# PAYMASTER_SIGNER_PRIVATE_KEY=0x...\n`);
}

if (
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv.some((arg) => arg.endsWith("deploy-aa.ts") || arg.endsWith("deploy-aa.js"))
) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
