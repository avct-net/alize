/**
 * Déploiement isolé du module EditorialImpactIndex (Lot 2 — Qualité éditoriale latente,
 * IRC actualité basé sur l'usage vérifié, gouvernance DAO_ROLE et révocabilité).
 *
 * Usage :
 *   npx hardhat run scripts/deploy-editorial-impact.ts --network alize
 *   npx hardhat run scripts/deploy-editorial-impact.ts --network hardhatMainnet
 */
import fs from "node:fs";
import path from "node:path";
import { network } from "hardhat";
import type { NetworkConnection } from "hardhat/types/network";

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
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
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

export async function deployEditorialImpactIndex(
  connection: NetworkConnection,
) {
  const { ethers } = connection;
  const [deployer] = await ethers.getSigners();
  const networkInfo = await ethers.provider.getNetwork();
  const networkLabel =
    connection.networkName || `chain-${networkInfo.chainId.toString()}`;

  const rawAdmin = process.env.ADMIN_MULTISIG?.trim();
  const adminMultisig =
    rawAdmin && ethers.isAddress(rawAdmin)
      ? ethers.getAddress(rawAdmin)
      : deployer.address;

  const rawDao = process.env.DAO_TIMELOCK?.trim();
  const daoGovernor =
    rawDao && ethers.isAddress(rawDao)
      ? ethers.getAddress(rawDao)
      : adminMultisig;

  const rawOperator =
    process.env.EDITORIAL_OPERATOR?.trim() ||
    process.env.FOUNDATION_PAYMENT_SIGNER?.trim();
  const initialOperator =
    rawOperator && ethers.isAddress(rawOperator)
      ? ethers.getAddress(rawOperator)
      : deployer.address;

  const contract = await ethers.deployContract(
    "EditorialImpactIndex",
    [adminMultisig, daoGovernor, initialOperator],
    deployer,
  );
  await contract.waitForDeployment();
  const address = await contract.getAddress();

  const deployedCode = await ethers.provider.getCode(address);
  const bytecodeBytes = Math.max(0, (deployedCode.length - 2) / 2);
  const cfg = await contract.getConfig();

  return {
    network: networkLabel,
    chainId: networkInfo.chainId.toString(),
    deployedAt: new Date().toISOString(),
    deployer: deployer.address,
    adminMultisig,
    daoGovernor,
    initialOperator,
    bytecodeBytes,
    configVersion: Number(cfg.configVersion),
    contracts: {
      EditorialImpactIndex: address,
    },
  };
}

export async function main() {
  loadDotEnvIfPresent();
  const connection = await network.getOrCreate();
  const output = await deployEditorialImpactIndex(connection);

  const outDir = path.resolve("deployments");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `${output.network}-editorial-impact.json`);
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2));

  console.log(
    `\nEditorialImpactIndex deployment complete (${output.network}, chainId ${output.chainId}) -> ${outPath}`,
  );
  console.log(`  EditorialImpactIndex : ${output.contracts.EditorialImpactIndex}`);
  console.log(`  Bytecode size        : ${output.bytecodeBytes} / 24576 bytes`);
  console.log(`  Config version       : DAO v${output.configVersion}`);
  console.log(`  Admin Multisig       : ${output.adminMultisig}`);
  console.log(`  DAO Governor         : ${output.daoGovernor}`);
  console.log(`  Recorder/Moderator   : ${output.initialOperator}`);

  console.log("\nVariables à copier dans frontend/.env.local et mobile/.env :");
  console.log(
    `NEXT_PUBLIC_EDITORIAL_IMPACT_INDEX_ADDRESS=${output.contracts.EditorialImpactIndex}`,
  );
  console.log(
    `EXPO_PUBLIC_EDITORIAL_IMPACT_INDEX_ADDRESS=${output.contracts.EditorialImpactIndex}\n`,
  );
}

if (
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv.some(
    (arg) =>
      arg.endsWith("deploy-editorial-impact.ts") ||
      arg.endsWith("deploy-editorial-impact.js"),
  )
) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
