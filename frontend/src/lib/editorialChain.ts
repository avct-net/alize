import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  toBytes,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  CONTRACT_ADDRESSES,
  EDITORIAL_IMPACT_INDEX_ABI,
  MODERATOR_ROLE_HASH,
  RECORDER_ROLE_HASH,
} from "./contracts";
import {
  DEFAULT_EDITORIAL_SCORING_CONFIG,
  evaluateEditorialQuality,
  type EditorialScoringConfig,
} from "./editorialScoring";
import { getNewsGallery, type NewsItem } from "./newsTypes";

const CONFIG_CACHE_TTL_MS = 60_000;

let cachedConfig: {
  config: EditorialScoringConfig;
  source: "onchain" | "fallback";
  fetchedAt: number;
} | null = null;

export const ONCHAIN_NEWS_STATUS = {
  NONE: 0,
  PUBLISHED: 1,
  ON_HOLD: 2,
  DISABLED: 3,
} as const;

export function computeNewsKey(newsId: string): Hex {
  return keccak256(toBytes(newsId.trim()));
}

/**
 * Deterministic keccak256 hash of canonical news editorial fields anchored on
 * `EditorialImpactIndex` for tamper-evident auditability.
 */
export function computeNewsContentHash(
  item: Pick<
    NewsItem,
    | "title"
    | "newsType"
    | "startDate"
    | "endDate"
    | "summary"
    | "content"
    | "imageUrl"
    | "images"
    | "practicalInfo"
  >,
): Hex {
  const gallery = getNewsGallery(item).map((img) => ({
    url: img.url.trim(),
    caption: img.caption?.trim() || "",
  }));
  const canonical = JSON.stringify({
    title: item.title.trim(),
    newsType: item.newsType,
    startDate: item.startDate.trim(),
    endDate: item.endDate?.trim() || "",
    summary: item.summary.trim(),
    content: item.content?.trim() || "",
    gallery,
    practicalInfo: item.practicalInfo
      ? {
          venueAddress: item.practicalInfo.venueAddress?.trim() || "",
          openingHours: item.practicalInfo.openingHours?.trim() || "",
          admission: item.practicalInfo.admission?.trim() || "",
        }
      : null,
  });
  return keccak256(toBytes(canonical));
}

function getRpcUrl(): string | null {
  const url = process.env.NEXT_PUBLIC_RPC_URL?.trim();
  return url || null;
}

function getOperatorPrivateKey(): Hex | null {
  const raw = (
    process.env.ALIZE_MODERATOR_PRIVATE_KEY ||
    process.env.FOUNDATION_PAYMENT_SIGNER_PRIVATE_KEY
  )?.trim();
  if (!raw || !/^0x[0-9a-fA-F]{64}$/.test(raw)) return null;
  return raw as Hex;
}

/**
 * Reads the live DAO-governable scoring configuration from `EditorialImpactIndex.getConfig()`
 * with a 60-second in-memory cache and graceful fallback to `DEFAULT_EDITORIAL_SCORING_CONFIG`.
 */
export async function getLiveEditorialScoringConfig(
  forceRefresh = false,
): Promise<{
  config: EditorialScoringConfig;
  source: "onchain" | "fallback";
}> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedConfig &&
    now - cachedConfig.fetchedAt < CONFIG_CACHE_TTL_MS
  ) {
    return { config: cachedConfig.config, source: cachedConfig.source };
  }

  const rpcUrl = getRpcUrl();
  if (!rpcUrl) {
    return { config: DEFAULT_EDITORIAL_SCORING_CONFIG, source: "fallback" };
  }

  try {
    const client = createPublicClient({
      transport: http(rpcUrl, { timeout: 2000 }),
    });
    const raw = await client.readContract({
      address: CONTRACT_ADDRESSES.EditorialImpactIndex,
      abi: EDITORIAL_IMPACT_INDEX_ABI,
      functionName: "getConfig",
    });

    const config: EditorialScoringConfig = {
      configVersion: Number(raw.configVersion),
      baseMultiplierBps: Number(raw.baseMultiplierBps),
      maxBonusMultiplierBps: Number(raw.maxBonusMultiplierBps),
      qualityWeights: {
        hasImageBps: Number(raw.qualityWeights.hasImageBps),
        hasCarouselBps: Number(raw.qualityWeights.hasCarouselBps),
        hasCalibratedSummaryBps: Number(
          raw.qualityWeights.hasCalibratedSummaryBps,
        ),
        hasLongContentBps: Number(raw.qualityWeights.hasLongContentBps),
        hasDateRangeBps: Number(raw.qualityWeights.hasDateRangeBps),
        hasPracticalInfoBps: Number(raw.qualityWeights.hasPracticalInfoBps),
        moderatorValidatedBps: Number(raw.qualityWeights.moderatorValidatedBps),
      },
      subIrcWeights: {
        pointsPerScanBps: Number(raw.subIrcWeights.pointsPerScanBps),
        maxScanPointsBps: Number(raw.subIrcWeights.maxScanPointsBps),
        pointsPerShareBps: Number(raw.subIrcWeights.pointsPerShareBps),
        maxSharePointsBps: Number(raw.subIrcWeights.maxSharePointsBps),
      },
      visibilityWeights: {
        editorialWeightBps: Number(raw.visibilityWeights.editorialWeightBps),
        freshnessWeightBps: Number(raw.visibilityWeights.freshnessWeightBps),
        dynamicsWeightBps: Number(raw.visibilityWeights.dynamicsWeightBps),
        proximityWeightBps: Number(raw.visibilityWeights.proximityWeightBps),
        discoveryWindowDays: Number(raw.visibilityWeights.discoveryWindowDays),
      },
    };

    cachedConfig = { config, source: "onchain", fetchedAt: now };
    return { config, source: "onchain" };
  } catch {
    return { config: DEFAULT_EDITORIAL_SCORING_CONFIG, source: "fallback" };
  }
}

export interface OnChainNewsState {
  status: number;
  author: Address;
  contentHash: Hex;
  qualityFlags: number;
  uniqueScanCount: number;
  uniqueShareCount: number;
  configVersionAtAnchor: number;
  qualityBps: number;
  multiplierBps: number;
  subIrcBps: number;
  scanPointsBps: number;
  sharePointsBps: number;
}

/**
 * Reads live on-chain `getNewsRecord` + `getLiveNewsMetrics` in parallel for a batch
 * of news IDs so `EditorialImpactIndex` acts as the PRIMARY source of truth whenever anchored.
 */
export async function readOnChainNewsStateBatch(
  newsIds: string[],
): Promise<Map<string, OnChainNewsState>> {
  const result = new Map<string, OnChainNewsState>();
  const rpcUrl = getRpcUrl();
  if (!rpcUrl || newsIds.length === 0) return result;

  const uniqueIds = Array.from(new Set(newsIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return result;

  try {
    const client = createPublicClient({
      transport: http(rpcUrl, { timeout: 2500 }),
    });
    const settled = await Promise.allSettled(
      uniqueIds.map(async (id) => {
        const newsKey = computeNewsKey(id);
        const [rec, metrics] = await Promise.all([
          client.readContract({
            address: CONTRACT_ADDRESSES.EditorialImpactIndex,
            abi: EDITORIAL_IMPACT_INDEX_ABI,
            functionName: "getNewsRecord",
            args: [newsKey],
          }),
          client.readContract({
            address: CONTRACT_ADDRESSES.EditorialImpactIndex,
            abi: EDITORIAL_IMPACT_INDEX_ABI,
            functionName: "getLiveNewsMetrics",
            args: [newsKey],
          }),
        ]);
        const status = Number(rec.status);
        if (status === ONCHAIN_NEWS_STATUS.NONE) return null;
        return {
          id,
          state: {
            status,
            author: rec.author,
            contentHash: rec.contentHash,
            qualityFlags: Number(rec.qualityFlags),
            uniqueScanCount: Number(rec.uniqueScanCount),
            uniqueShareCount: Number(rec.uniqueShareCount),
            configVersionAtAnchor: Number(rec.configVersionAtAnchor),
            qualityBps: Number(metrics[0]),
            multiplierBps: Number(metrics[1]),
            subIrcBps: Number(metrics[2]),
            scanPointsBps: Number(metrics[3]),
            sharePointsBps: Number(metrics[4]),
          } satisfies OnChainNewsState,
        };
      }),
    );

    for (const entry of settled) {
      if (entry.status === "fulfilled" && entry.value) {
        result.set(entry.value.id, entry.value.state);
      }
    }
  } catch {
    // Graceful fallback when RPC is offline
  }

  return result;
}

function getWriteClients() {
  const rpcUrl = getRpcUrl();
  const key = getOperatorPrivateKey();
  if (!rpcUrl || !key) return null;

  const account = privateKeyToAccount(key);
  const transport = http(rpcUrl, { timeout: 5000 });
  const publicClient = createPublicClient({ transport });
  const walletClient = createWalletClient({ account, transport });
  return { account, publicClient, walletClient };
}

function computeQualityFlagsMask(item: NewsItem): number {
  const gallery = getNewsGallery(item);
  const evaluation = evaluateEditorialQuality({
    summary: item.summary,
    content: item.content,
    imageUrl: gallery[0]?.url ?? item.imageUrl,
    images: gallery,
    startDate: item.startDate,
    endDate: item.endDate,
    practicalInfo: item.practicalInfo,
    needsReview: item.needsReview,
    status: item.status,
  });
  return evaluation.qualityFlagsMask;
}

/**
 * Anchors a news item on `EditorialImpactIndex` (idempotent if already anchored).
 */
export async function anchorNewsOnEditorialIndex(
  item: NewsItem,
): Promise<{ txHash?: Hex; contentHash: Hex; alreadyAnchored?: boolean } | null> {
  const contentHash = computeNewsContentHash(item);
  const clients = getWriteClients();
  if (!clients) return null;

  try {
    const { account, publicClient, walletClient } = clients;
    const newsKey = computeNewsKey(item.id);

    const [canRecord, existing] = await Promise.all([
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "hasRole",
        args: [RECORDER_ROLE_HASH, account.address],
      }),
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "getNewsRecord",
        args: [newsKey],
      }),
    ]);

    if (!canRecord) return null;
    if (Number(existing.status) !== ONCHAIN_NEWS_STATUS.NONE) {
      return { contentHash, alreadyAnchored: true };
    }

    const flagsMask = computeQualityFlagsMask(item);
    const txHash = await walletClient.writeContract({
      address: CONTRACT_ADDRESSES.EditorialImpactIndex,
      abi: EDITORIAL_IMPACT_INDEX_ABI,
      functionName: "anchorNews",
      args: [
        newsKey,
        item.authorAddress,
        contentHash,
        flagsMask,
        !item.needsReview,
      ],
      chain: null,
    });
    await publicClient.waitForTransactionReceipt({ hash: txHash });
    return { txHash, contentHash };
  } catch (err) {
    console.warn("EditorialImpactIndex anchorNews skipped:", err);
    return null;
  }
}

/**
 * Updates `contentHash` and `qualityFlags` on `EditorialImpactIndex` after author revision.
 */
export async function updateNewsEditorialOnChain(
  item: NewsItem,
  resetValidation = true,
): Promise<{ txHash: Hex; contentHash: Hex } | null> {
  const contentHash = computeNewsContentHash(item);
  const clients = getWriteClients();
  if (!clients) return null;

  try {
    const { account, publicClient, walletClient } = clients;
    const newsKey = computeNewsKey(item.id);

    const [canRecord, existing] = await Promise.all([
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "hasRole",
        args: [RECORDER_ROLE_HASH, account.address],
      }),
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "getNewsRecord",
        args: [newsKey],
      }),
    ]);

    if (!canRecord) return null;

    const flagsMask = computeQualityFlagsMask(item);
    if (Number(existing.status) === ONCHAIN_NEWS_STATUS.NONE) {
      const anchorTx = await walletClient.writeContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "anchorNews",
        args: [
          newsKey,
          item.authorAddress,
          contentHash,
          flagsMask,
          !item.needsReview,
        ],
        chain: null,
      });
      await publicClient.waitForTransactionReceipt({ hash: anchorTx });
      return { txHash: anchorTx, contentHash };
    }

    const txHash = await walletClient.writeContract({
      address: CONTRACT_ADDRESSES.EditorialImpactIndex,
      abi: EDITORIAL_IMPACT_INDEX_ABI,
      functionName: "updateNewsEditorial",
      args: [newsKey, contentHash, flagsMask, resetValidation],
      chain: null,
    });
    await publicClient.waitForTransactionReceipt({ hash: txHash });
    return { txHash, contentHash };
  } catch (err) {
    console.warn("EditorialImpactIndex updateNewsEditorial skipped:", err);
    return null;
  }
}

/**
 * Records a unique verified QR scan on `EditorialImpactIndex` (auto-anchors legacy news if needed).
 */
export async function recordVerifiedScanOnEditorialIndex(
  item: NewsItem,
  memberAddress: Address,
  proofTxHash?: Hex,
): Promise<{ txHash: Hex } | null> {
  const clients = getWriteClients();
  if (!clients) return null;

  try {
    const { account, publicClient, walletClient } = clients;
    const newsKey = computeNewsKey(item.id);

    const [canRecord, existing, already] = await Promise.all([
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "hasRole",
        args: [RECORDER_ROLE_HASH, account.address],
      }),
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "getNewsRecord",
        args: [newsKey],
      }),
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "hasScanned",
        args: [newsKey, memberAddress],
      }),
    ]);

    if (!canRecord || already) return null;

    if (Number(existing.status) === ONCHAIN_NEWS_STATUS.NONE) {
      await anchorNewsOnEditorialIndex(item);
    }

    const txHash = await walletClient.writeContract({
      address: CONTRACT_ADDRESSES.EditorialImpactIndex,
      abi: EDITORIAL_IMPACT_INDEX_ABI,
      functionName: "recordVerifiedScan",
      args: [newsKey, memberAddress, proofTxHash ?? zeroHash],
      chain: null,
    });
    await publicClient.waitForTransactionReceipt({ hash: txHash });
    return { txHash };
  } catch (err) {
    console.warn("EditorialImpactIndex recordVerifiedScan skipped:", err);
    return null;
  }
}

/**
 * Records a unique verified share on `EditorialImpactIndex` (auto-anchors legacy news if needed).
 */
export async function recordVerifiedShareOnEditorialIndex(
  item: NewsItem,
  memberAddress: Address,
): Promise<{ txHash: Hex } | null> {
  const clients = getWriteClients();
  if (!clients) return null;

  try {
    const { account, publicClient, walletClient } = clients;
    const newsKey = computeNewsKey(item.id);

    const [canRecord, existing, already] = await Promise.all([
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "hasRole",
        args: [RECORDER_ROLE_HASH, account.address],
      }),
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "getNewsRecord",
        args: [newsKey],
      }),
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "hasShared",
        args: [newsKey, memberAddress],
      }),
    ]);

    if (!canRecord || already) return null;

    if (Number(existing.status) === ONCHAIN_NEWS_STATUS.NONE) {
      await anchorNewsOnEditorialIndex(item);
    }

    const txHash = await walletClient.writeContract({
      address: CONTRACT_ADDRESSES.EditorialImpactIndex,
      abi: EDITORIAL_IMPACT_INDEX_ABI,
      functionName: "recordVerifiedShare",
      args: [newsKey, memberAddress],
      chain: null,
    });
    await publicClient.waitForTransactionReceipt({ hash: txHash });
    return { txHash };
  } catch (err) {
    console.warn("EditorialImpactIndex recordVerifiedShare skipped:", err);
    return null;
  }
}

/**
 * Mirrors Foundation moderation & revocability actions on `EditorialImpactIndex`:
 * - `acknowledge` -> `validateNews`
 * - `hold` -> `setNewsStatus(ON_HOLD)` (immediately zeroes multiplier & sub-IRC)
 * - `disable` / `delete` -> `setNewsStatus(DISABLED)` (immediately zeroes multiplier & sub-IRC)
 * - `publish` -> `setNewsStatus(PUBLISHED)` (restores from preserved usage counters)
 */
export async function moderateNewsOnEditorialIndex(
  item: NewsItem,
  action: "acknowledge" | "hold" | "disable" | "publish" | "delete",
  moderationNote?: string,
): Promise<{ txHash: Hex } | null> {
  const clients = getWriteClients();
  if (!clients) return null;

  try {
    const { account, publicClient, walletClient } = clients;
    const newsKey = computeNewsKey(item.id);

    const [canModerate, existing] = await Promise.all([
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "hasRole",
        args: [MODERATOR_ROLE_HASH, account.address],
      }),
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "getNewsRecord",
        args: [newsKey],
      }),
    ]);

    if (!canModerate) return null;

    if (Number(existing.status) === ONCHAIN_NEWS_STATUS.NONE) {
      await anchorNewsOnEditorialIndex(item);
    }

    let txHash: Hex;
    if (action === "acknowledge") {
      txHash = await walletClient.writeContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "validateNews",
        args: [newsKey],
        chain: null,
      });
    } else {
      const targetStatus =
        action === "hold"
          ? ONCHAIN_NEWS_STATUS.ON_HOLD
          : action === "publish"
            ? ONCHAIN_NEWS_STATUS.PUBLISHED
            : ONCHAIN_NEWS_STATUS.DISABLED;
      const reasonHash = moderationNote?.trim()
        ? keccak256(toBytes(moderationNote.trim()))
        : zeroHash;

      txHash = await walletClient.writeContract({
        address: CONTRACT_ADDRESSES.EditorialImpactIndex,
        abi: EDITORIAL_IMPACT_INDEX_ABI,
        functionName: "setNewsStatus",
        args: [newsKey, targetStatus, reasonHash],
        chain: null,
      });
    }

    await publicClient.waitForTransactionReceipt({ hash: txHash });
    return { txHash };
  } catch (err) {
    console.warn("EditorialImpactIndex moderation sync skipped:", err);
    return null;
  }
}
