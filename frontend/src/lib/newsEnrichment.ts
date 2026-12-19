import { createPublicClient, http, type Address } from "viem";
import { listPublicActors, type PublicActorRecord } from "./actors";
import { CONTRACT_ADDRESSES, RESILIENCE_INDEX_ABI } from "./contracts";
import {
  getLiveEditorialScoringConfig,
  ONCHAIN_NEWS_STATUS,
  readOnChainNewsStateBatch,
} from "./editorialChain";
import {
  computeNewsVisibilityScore,
  type EditorialScoringConfig,
  type NewsGeoPreference,
} from "./editorialScoring";
import { resolveRegionCode } from "./geo";
import { applyServerEditorialScoring } from "./news";
import type { NewsItem } from "./newsTypes";

function parseDeptFromLocationLabel(label: string): string {
  const match = /\(([0-9A-Za-z]{2,3})\)\s*$/.exec(label.trim());
  return match ? match[1].toUpperCase() : "";
}

/**
 * Stable PoC fallback for structure IRC when on-chain ResilienceIndex is still
 * at the 50.0% default or RPC is offline.
 */
function computeFallbackAuthorIrc(item: {
  authorAddress: string;
  authorName: string;
  shareCount?: number;
  needsReview?: boolean;
  imageUrl?: string;
  summary: string;
}): number {
  const key = `${item.authorAddress.toLowerCase()}-${item.authorName.toLowerCase()}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const normalized = (hash >>> 0) % 240; // 68.0 .. 91.9
  const base = 68.0 + normalized / 10;
  const shareBonus = Math.min(4.5, (item.shareCount ?? 0) * 0.3);
  const qualityBonus =
    (item.imageUrl ? 1.1 : 0) +
    (item.summary.trim().length >= 80 ? 0.9 : 0) +
    (item.needsReview === false ? 1.2 : 0);
  const total = Math.min(98.5, Math.max(50.0, base + shareBonus + qualityBonus));
  return Math.round(total * 10) / 10;
}

async function readOnChainIrcScores(
  addresses: Address[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL?.trim();
  if (!rpcUrl || addresses.length === 0) return map;

  const unique = Array.from(
    new Map(addresses.map((a) => [a.toLowerCase(), a])).values(),
  );

  try {
    const client = createPublicClient({
      transport: http(rpcUrl, { timeout: 1500 }),
    });
    const results = await Promise.allSettled(
      unique.map(async (addr) => {
        const raw = await client.readContract({
          address: CONTRACT_ADDRESSES.ResilienceIndex,
          abi: RESILIENCE_INDEX_ABI,
          functionName: "getIrcScore",
          args: [addr],
        });
        return { addr: addr.toLowerCase(), bps: Number(raw) };
      }),
    );

    for (const res of results) {
      if (res.status === "fulfilled" && Number.isFinite(res.value.bps)) {
        map.set(res.value.addr, res.value.bps);
      }
    }
  } catch {
    // Graceful fallback when RPC is unavailable
  }
  return map;
}

export async function enrichPublicNewsItems(
  items: NewsItem[],
  geoPreference?: NewsGeoPreference,
): Promise<{
  items: NewsItem[];
  actorsByAddress: Map<string, PublicActorRecord>;
  scoringConfig: EditorialScoringConfig;
  scoringConfigSource: "onchain" | "fallback";
}> {
  const [actors, onChainBpsByAuthor, liveScoring, onChainNewsById] =
    await Promise.all([
      listPublicActors(),
      readOnChainIrcScores(items.map((i) => i.authorAddress)),
      getLiveEditorialScoringConfig(),
      readOnChainNewsStateBatch(items.map((i) => i.id)),
    ]);

  const { config: scoringConfig, source: scoringConfigSource } = liveScoring;

  const actorsByAddress = new Map(
    actors.map((a) => [a.address.toLowerCase(), a]),
  );

  const now = new Date();
  const enriched: NewsItem[] = [];
  for (const rawItem of items) {
    const onChainState = onChainNewsById.get(rawItem.id);
    // Respect on-chain moderation revocation (ON_HOLD / DISABLED) as primary source of truth
    if (
      onChainState &&
      onChainState.status !== ONCHAIN_NEWS_STATUS.PUBLISHED &&
      rawItem.status === "published"
    ) {
      continue;
    }

    let scored = applyServerEditorialScoring(rawItem, scoringConfig);

    // Override with live on-chain EditorialImpactIndex metrics whenever anchored
    if (onChainState) {
      const scanPoints = Math.round((onChainState.scanPointsBps / 100) * 10) / 10;
      const sharePoints =
        Math.round((onChainState.sharePointsBps / 100) * 10) / 10;
      const rawUsagePoints =
        Math.round((scanPoints + sharePoints) * 10) / 10;
      const newsIrcScore =
        Math.round((onChainState.subIrcBps / 100) * 10) / 10;
      const editorialBonusPoints = Math.max(
        0,
        Math.round((newsIrcScore - rawUsagePoints) * 10) / 10,
      );
      const editorialQualityPercent = Math.round(
        onChainState.qualityBps / 100,
      );
      const editorialMultiplier =
        Math.round((onChainState.multiplierBps / 10_000) * 100) / 100;

      scored = {
        ...scored,
        contentHash: onChainState.contentHash,
        editorialAnchoredOnChain: true,
        editorialQualityBps: onChainState.qualityBps,
        editorialQualityPercent,
        editorialMultiplierBps: onChainState.multiplierBps,
        editorialMultiplier,
        editorialQualityFlags: onChainState.qualityFlags,
        scanCount: onChainState.uniqueScanCount,
        shareCount: onChainState.uniqueShareCount,
        newsIrcScore,
        newsIrcBreakdown: {
          configVersion: scoringConfig.configVersion,
          newsIrcScore,
          newsIrcBps: onChainState.subIrcBps,
          scanPoints,
          sharePoints,
          rawUsagePoints,
          editorialBonusPoints,
          multiplier: editorialMultiplier,
          editorialQualityPercent,
          scanCount: onChainState.uniqueScanCount,
          shareCount: onChainState.uniqueShareCount,
        },
        scoringConfigVersion: scoringConfig.configVersion,
      };
    }

    const actor = actorsByAddress.get(scored.authorAddress.toLowerCase());
    const countryCode = (
      scored.countryCode ||
      actor?.countryCode ||
      "FR"
    ).toUpperCase();
    const departmentCode = (
      scored.departmentCode ||
      actor?.departmentCode ||
      parseDeptFromLocationLabel(scored.locationLabel)
    ).toUpperCase();
    const regionCode =
      scored.regionCode ||
      (departmentCode ? resolveRegionCode(countryCode, departmentCode) : "");

    const rawBps = onChainBpsByAuthor.get(scored.authorAddress.toLowerCase());
    const hasDistinctOnChainScore =
      typeof rawBps === "number" && rawBps > 0 && rawBps !== 5000;
    const authorIrcScore = hasDistinctOnChainScore
      ? Math.round((rawBps / 100) * 10) / 10
      : computeFallbackAuthorIrc(scored);

    const visibility = computeNewsVisibilityScore(
      {
        editorialQualityPercent: scored.editorialQualityPercent ?? 0,
        newsIrcScore: scored.newsIrcScore ?? 0,
        authorIrcScore,
        startDate: scored.startDate,
        endDate: scored.endDate,
        createdAt: scored.createdAt,
        countryCode,
        regionCode,
        departmentCode,
        status: scored.status,
      },
      geoPreference,
      scoringConfig,
      now,
    );

    enriched.push({
      ...scored,
      countryCode,
      departmentCode,
      regionCode,
      authorIrcScore,
      authorIrcOnChain: hasDistinctOnChainScore,
      visibilityScore: visibility.visibilityScore,
      visibilityBreakdown: visibility,
      scoringConfigSource,
    });
  }

  return { items: enriched, actorsByAddress, scoringConfig, scoringConfigSource };
}
