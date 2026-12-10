/**
 * Script keeper pour maintenir AlizePriceOracle frais sur L1 Avalanche (cron / systemd Debian 13).
 *
 * Modes supportés (par ordre de priorité) :
 *   1. ORACLE_PRICE_EUR       : prix ALZE/EUR explicite (mise à jour ponctuelle gouvernance)
 *   2. CHAINLINK_FEED_ADDRESS : lecture RPC gratuite (`eth_call`, 0 gas) d'un flux Chainlink AggregatorV3
 *                               sur Avalanche C-Chain (Fuji ou Mainnet), puis calcul ALZE/EUR -> L1 Alize
 *   3. ORACLE_FEED_URL        : lecture d'une API JSON externe ({ "alzeEur": 0.25 } ou { "price": 0.25 })
 *   4. Aucun                  : envoi d'un simple `heartbeat()` pour rafraîchir `updatedAt` (< 3600 s)
 *
 * Variables Chainlink C-Chain (Option A — recommandée) :
 *   CHAINLINK_RPC_URL        (défaut: https://api.avax-test.network/ext/bc/C/rpc)
 *   CHAINLINK_FEED_ADDRESS   adresse du flux Chainlink sur C-Chain (ex. flux EUR/USD Fuji ou Mainnet)
 *   CHAINLINK_FEED_MODE      "eur_usd" (défaut: ALZE/EUR = ALZE_REF_USD / EUR_USD) | "direct"
 *   ALZE_REF_USD             prix de référence de 1 ALZE en USD (défaut: "0.27")
 *   CHAINLINK_MAX_STALENESS  âge max accepté du flux Chainlink en secondes (défaut: 86400 = 24h)
 *   ORACLE_MIN_DIFF_BPS      seuil mort en BPS sous lequel on fait un heartbeat (défaut: 10 = 0.10%)
 *   ORACLE_DRY_RUN           "true" pour simuler sans envoyer de transaction sur le L1
 *
 * Exemple cron Debian 13 (toutes les 30 minutes) :
 *   *\/30 * * * * cd /srv/alize/backend && \
 *     ORACLE_ADDRESS=0x... \
 *     CHAINLINK_RPC_URL=https://api.avax-test.network/ext/bc/C/rpc \
 *     CHAINLINK_FEED_ADDRESS=0x... \
 *     ALZE_REF_USD=0.27 \
 *     npx hardhat run scripts/update-oracle.ts --network alize >> /var/log/alize-oracle.log 2>&1
 */
import fs from "node:fs";
import path from "node:path";
import { network } from "hardhat";
import { JsonRpcProvider, Contract } from "ethers";

const DEFAULT_CHAINLINK_RPC_URL = "https://api.avax-test.network/ext/bc/C/rpc";
const DEFAULT_ALZE_REF_USD = "0.27";
const DEFAULT_CHAINLINK_MAX_STALENESS = 86_400; // 24h (couvre le heartbeat forex weekend)
const DEFAULT_MIN_DIFF_BPS = 10; // 0.10%

const CHAINLINK_AGGREGATOR_V3_ABI = [
  "function decimals() external view returns (uint8)",
  "function description() external view returns (string)",
  "function latestRoundData() external view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
] as const;

interface ResolvedTargetPrice {
  source: string;
  scaledPrice: bigint;
  details: string;
}

function resolveOracleAddress(networkName: string): string {
  const fromEnv = process.env.ORACLE_ADDRESS?.trim() || process.env.PRICE_ORACLE?.trim();
  if (fromEnv) return fromEnv;

  const deploymentPath = path.resolve("deployments", `${networkName}.json`);
  if (fs.existsSync(deploymentPath)) {
    const parsed = JSON.parse(fs.readFileSync(deploymentPath, "utf8")) as { priceOracle?: string };
    if (parsed.priceOracle) return parsed.priceOracle;
  }

  throw new Error(`ORACLE_ADDRESS manquant et introuvable dans deployments/${networkName}.json`);
}

function parseDecimalToScaledBigInt(raw: string, decimals: number): bigint {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    throw new Error(`Nombre décimal invalide: ${raw}`);
  }
  const [intPart, fracPart = ""] = trimmed.split(".");
  const paddedFrac = (fracPart + "0".repeat(decimals)).slice(0, decimals);
  const value = BigInt(intPart) * 10n ** BigInt(decimals) + BigInt(paddedFrac || "0");
  if (value <= 0n) {
    throw new Error(`La valeur doit être strictement positive: ${raw}`);
  }
  return value;
}

function formatScaledPrice(value: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals);
  const intPart = value / base;
  const fracPart = (value % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return fracPart ? `${intPart.toString()}.${fracPart}` : intPart.toString();
}

async function readChainlinkCChainPrice(targetDecimals: number): Promise<ResolvedTargetPrice> {
  const feedAddress = process.env.CHAINLINK_FEED_ADDRESS!.trim();
  const rpcUrl = process.env.CHAINLINK_RPC_URL?.trim() || DEFAULT_CHAINLINK_RPC_URL;
  const feedMode = (process.env.CHAINLINK_FEED_MODE?.trim().toLowerCase() || "eur_usd") as "eur_usd" | "direct";
  const maxStaleness = Number(process.env.CHAINLINK_MAX_STALENESS ?? String(DEFAULT_CHAINLINK_MAX_STALENESS));

  if (!Number.isFinite(maxStaleness) || maxStaleness <= 0) {
    throw new Error(`CHAINLINK_MAX_STALENESS invalide: ${process.env.CHAINLINK_MAX_STALENESS}`);
  }

  const provider = new JsonRpcProvider(rpcUrl);
  const feed = new Contract(feedAddress, CHAINLINK_AGGREGATOR_V3_ABI, provider);

  const [feedDecimalsRaw, roundData, description] = await Promise.all([
    feed.decimals() as Promise<bigint>,
    feed.latestRoundData() as Promise<[bigint, bigint, bigint, bigint, bigint]>,
    (feed.description() as Promise<string>).catch(() => "ChainlinkFeed"),
  ]);

  const feedDecimals = Number(feedDecimalsRaw);
  const [roundId, answer, , updatedAt, answeredInRound] = roundData;

  if (answer <= 0n) {
    throw new Error(`Prix Chainlink invalide (<= 0): ${answer.toString()}`);
  }
  if (answeredInRound < roundId) {
    throw new Error(`Round Chainlink incomplet: answeredInRound=${answeredInRound} < roundId=${roundId}`);
  }

  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  if (updatedAt === 0n || (nowSec > updatedAt && nowSec - updatedAt > BigInt(maxStaleness))) {
    throw new Error(
      `Flux Chainlink périmé (${description}): updatedAt=${updatedAt.toString()}, age=${(nowSec - updatedAt).toString()}s > max=${maxStaleness}s`,
    );
  }

  let scaledAlzeEur: bigint;
  let details: string;

  if (feedMode === "direct") {
    // Re-scale answer from feedDecimals to targetDecimals
    if (feedDecimals === targetDecimals) {
      scaledAlzeEur = answer;
    } else if (feedDecimals < targetDecimals) {
      scaledAlzeEur = answer * 10n ** BigInt(targetDecimals - feedDecimals);
    } else {
      scaledAlzeEur = answer / 10n ** BigInt(feedDecimals - targetDecimals);
    }
    details = `feed="${description}" round=${roundId.toString()} raw=${formatScaledPrice(answer, feedDecimals)} (direct)`;
  } else {
    // feedMode === "eur_usd": Chainlink returns USD per 1 EUR (feedDecimals)
    // ALZE/EUR = ALZE_REF_USD / EUR_USD
    // In integer math: scaledAlzeEur (targetDecimals) = (alzeRefUsdScaled(targetDecimals) * 10^feedDecimals) / answer
    const refUsdStr = process.env.ALZE_REF_USD?.trim() || DEFAULT_ALZE_REF_USD;
    const refUsdScaled = parseDecimalToScaledBigInt(refUsdStr, targetDecimals);
    scaledAlzeEur = (refUsdScaled * 10n ** BigInt(feedDecimals)) / answer;
    details = `feed="${description}" round=${roundId.toString()} EUR/USD=${formatScaledPrice(answer, feedDecimals)} ALZE_REF_USD=${refUsdStr} -> ALZE/EUR=${formatScaledPrice(scaledAlzeEur, targetDecimals)}`;
  }

  return {
    source: `chainlink(${rpcUrl})`,
    scaledPrice: scaledAlzeEur,
    details,
  };
}

async function resolveTargetPrice(targetDecimals: number): Promise<ResolvedTargetPrice | null> {
  // 1. Prix explicite gouvernance
  const explicit = process.env.ORACLE_PRICE_EUR?.trim();
  if (explicit) {
    const scaled = parseDecimalToScaledBigInt(explicit, targetDecimals);
    return {
      source: "env:ORACLE_PRICE_EUR",
      scaledPrice: scaled,
      details: `explicit=${explicit} EUR`,
    };
  }

  // 2. Flux Chainlink sur Avalanche C-Chain (Fuji ou Mainnet)
  if (process.env.CHAINLINK_FEED_ADDRESS?.trim()) {
    return readChainlinkCChainPrice(targetDecimals);
  }

  // 3. API JSON externe
  const feedUrl = process.env.ORACLE_FEED_URL?.trim();
  if (feedUrl) {
    const res = await fetch(feedUrl, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      throw new Error(`ORACLE_FEED_URL HTTP ${res.status}`);
    }
    const json = (await res.json()) as { alzeEur?: number | string; price?: number | string };
    const value = json.alzeEur ?? json.price;
    if (value === undefined || value === null) {
      throw new Error(`Réponse ORACLE_FEED_URL invalide: ${JSON.stringify(json)}`);
    }
    const scaled = parseDecimalToScaledBigInt(String(value), targetDecimals);
    return {
      source: `http(${feedUrl})`,
      scaledPrice: scaled,
      details: `json=${String(value)} EUR`,
    };
  }

  // 4. Heartbeat pur
  return null;
}

async function main() {
  const connection = await network.getOrCreate();
  const { ethers } = connection;
  const [keeper] = await ethers.getSigners();
  const oracleAddress = resolveOracleAddress(connection.networkName);
  const dryRun = process.env.ORACLE_DRY_RUN === "true";
  const minDiffBps = BigInt(process.env.ORACLE_MIN_DIFF_BPS ?? String(DEFAULT_MIN_DIFF_BPS));

  const oracle = await ethers.getContractAt("AlizePriceOracle", oracleAddress, keeper);
  const decimals = Number(await oracle.decimals());

  const [roundBefore, priceBefore, , updatedBefore] = await oracle.latestRoundData();
  const target = await resolveTargetPrice(decimals);

  if (!target) {
    if (dryRun) {
      console.log(
        `[AlizePriceOracle][DRY-RUN] Heartbeat | network=${connection.networkName} | round=${roundBefore.toString()} | price=${formatScaledPrice(priceBefore, decimals)} EUR`,
      );
      return;
    }
    const tx = await oracle.heartbeat();
    const receipt = await tx.wait();
    console.log(
      `[AlizePriceOracle] Heartbeat OK | network=${connection.networkName} | keeper=${keeper.address} | round=${roundBefore.toString()} | price=${formatScaledPrice(priceBefore, decimals)} EUR | tx=${receipt?.hash}`,
    );
    return;
  }

  const diff = target.scaledPrice > priceBefore ? target.scaledPrice - priceBefore : priceBefore - target.scaledPrice;
  const diffBps = priceBefore > 0n ? (diff * 10_000n) / priceBefore : 10_000n;
  const withinDeadband = diff === 0n || (minDiffBps > 0n && diffBps < minDiffBps);

  if (withinDeadband) {
    if (dryRun) {
      console.log(
        `[AlizePriceOracle][DRY-RUN] Variation ${diffBps.toString()} bps (< ${minDiffBps.toString()} bps) -> Heartbeat | ${target.details}`,
      );
      return;
    }
    const tx = await oracle.heartbeat();
    const receipt = await tx.wait();
    console.log(
      `[AlizePriceOracle] Variation ${diffBps.toString()} bps (< ${minDiffBps.toString()} bps) -> Heartbeat OK | source=${target.source} | ${target.details} | prevUpdatedAt=${updatedBefore.toString()} | tx=${receipt?.hash}`,
    );
    return;
  }

  if (dryRun) {
    console.log(
      `[AlizePriceOracle][DRY-RUN] updatePrice | ${formatScaledPrice(priceBefore, decimals)} -> ${formatScaledPrice(target.scaledPrice, decimals)} EUR (Δ=${diffBps.toString()} bps) | source=${target.source} | ${target.details}`,
    );
    return;
  }

  const tx = await oracle.updatePrice(target.scaledPrice);
  const receipt = await tx.wait();
  const [roundAfter, priceAfter, , updatedAfter] = await oracle.latestRoundData();
  console.log(
    `[AlizePriceOracle] PriceUpdated OK | network=${connection.networkName} | keeper=${keeper.address} | source=${target.source} | round=${roundBefore.toString()}->${roundAfter.toString()} | price=${formatScaledPrice(priceBefore, decimals)}->${formatScaledPrice(priceAfter, decimals)} EUR (Δ=${diffBps.toString()} bps) | ${target.details} | updatedAt=${updatedAfter.toString()} | tx=${receipt?.hash}`,
  );
}

main().catch((err) => {
  console.error("[AlizePriceOracle] Erreur keeper:", err);
  process.exitCode = 1;
});
