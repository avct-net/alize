/**
 * Isolated Editorial Impact, News Sub-IRC & Visibility Ranking Module (Mobile mirror).
 * Strictly synchronized with `frontend/src/lib/editorialScoring.ts` and the future
 * on-chain `EditorialImpactIndex` contract (DAO-governable BPS config).
 */

export const BPS_DENOMINATOR = 10_000;

export interface EditorialQualityWeightsBps {
  hasImageBps: number;
  hasCarouselBps: number;
  hasCalibratedSummaryBps: number;
  hasLongContentBps: number;
  hasDateRangeBps: number;
  hasPracticalInfoBps: number;
  moderatorValidatedBps: number;
}

export interface SubIrcWeightsBps {
  pointsPerScanBps: number;
  maxScanPointsBps: number;
  pointsPerShareBps: number;
  maxSharePointsBps: number;
}

export interface VisibilityWeightsBps {
  editorialWeightBps: number;
  freshnessWeightBps: number;
  dynamicsWeightBps: number;
  proximityWeightBps: number;
  discoveryWindowDays: number;
}

export interface EditorialScoringConfig {
  configVersion: number;
  baseMultiplierBps: number;
  maxBonusMultiplierBps: number;
  qualityWeights: EditorialQualityWeightsBps;
  subIrcWeights: SubIrcWeightsBps;
  visibilityWeights: VisibilityWeightsBps;
}

export const DEFAULT_EDITORIAL_SCORING_CONFIG: EditorialScoringConfig = {
  configVersion: 1,
  baseMultiplierBps: 10_000,
  maxBonusMultiplierBps: 2_500,
  qualityWeights: {
    hasImageBps: 2_000,
    hasCarouselBps: 1_500,
    hasCalibratedSummaryBps: 1_500,
    hasLongContentBps: 2_500,
    hasDateRangeBps: 1_000,
    hasPracticalInfoBps: 500,
    moderatorValidatedBps: 1_000,
  },
  subIrcWeights: {
    pointsPerScanBps: 700,
    maxScanPointsBps: 7_000,
    pointsPerShareBps: 350,
    maxSharePointsBps: 3_000,
  },
  visibilityWeights: {
    editorialWeightBps: 3_500,
    freshnessWeightBps: 3_000,
    dynamicsWeightBps: 2_500,
    proximityWeightBps: 1_000,
    discoveryWindowDays: 14,
  },
};

export interface EditorialQualityChecks {
  hasImage: boolean;
  hasCarousel: boolean;
  wellCalibratedSummary: boolean;
  hasLongContent: boolean;
  hasDateRange: boolean;
  hasPracticalInfo: boolean;
  moderatorValidated: boolean;
}

export interface EditorialQualityEvaluation {
  configVersion: number;
  qualityBps: number;
  qualityPercent: number;
  multiplierBps: number;
  multiplier: number;
  qualityFlagsMask: number;
  checks: EditorialQualityChecks;
}

export interface NewsSubIrcBreakdown {
  configVersion: number;
  newsIrcScore: number;
  newsIrcBps: number;
  scanPoints: number;
  sharePoints: number;
  rawUsagePoints: number;
  editorialBonusPoints: number;
  multiplier: number;
  editorialQualityPercent: number;
  scanCount: number;
  shareCount: number;
}

export interface VisibilityScoreBreakdown {
  configVersion: number;
  visibilityScore: number;
  editorialComponent: number;
  freshnessComponent: number;
  dynamicsComponent: number;
  proximityComponent: number;
}

export type NewsSortMode =
  | "relevance"
  | "news_irc"
  | "author_irc"
  | "recent"
  | "upcoming";

export interface EditorialEvalInput {
  summary: string;
  content?: string;
  imageUrl?: string;
  images?: Array<{ url: string }>;
  startDate: string;
  endDate?: string;
  practicalInfo?: {
    venueAddress?: string;
    openingHours?: string;
    admission?: string;
    externalUrl?: string;
  };
  needsReview?: boolean;
  status?: "published" | "on_hold" | "disabled";
}

export interface NewsGeoPreference {
  countryCode?: string;
  regionCode?: string;
  departmentCode?: string;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function parseIsoDateLocal(isoDate: string | undefined): Date | null {
  if (!isoDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function computeConcavePointsBps(
  count: number,
  unitBps: number,
  maxBps: number,
): number {
  if (count <= 0 || unitBps <= 0 || maxBps <= 0) return 0;
  const k = (count * unitBps) / maxBps;
  const raw = maxBps * (1 - Math.exp(-k));
  return Math.min(maxBps, Math.round(raw));
}

export function evaluateEditorialQuality(
  input: EditorialEvalInput,
  config: EditorialScoringConfig = DEFAULT_EDITORIAL_SCORING_CONFIG,
): EditorialQualityEvaluation {
  const galleryCount = Array.isArray(input.images)
    ? input.images.filter((img) => Boolean(img?.url?.trim())).length
    : 0;
  const effectiveImageCount =
    galleryCount > 0 ? galleryCount : input.imageUrl?.trim() ? 1 : 0;

  const hasImage = effectiveImageCount >= 1;
  const hasCarousel = effectiveImageCount >= 2;
  const wellCalibratedSummary = input.summary.trim().length >= 80;
  const hasLongContent = (input.content ?? "").trim().length >= 200;
  const hasDateRange = Boolean(
    input.endDate?.trim() && input.endDate.trim() > input.startDate.trim(),
  );
  const p = input.practicalInfo;
  const hasPracticalInfo = Boolean(
    p &&
      (p.venueAddress?.trim() ||
        p.openingHours?.trim() ||
        p.admission?.trim() ||
        p.externalUrl?.trim()),
  );
  const moderatorValidated = input.needsReview === false;

  const w = config.qualityWeights;
  const qualityBps = Math.min(
    BPS_DENOMINATOR,
    (hasImage ? w.hasImageBps : 0) +
      (hasCarousel ? w.hasCarouselBps : 0) +
      (wellCalibratedSummary ? w.hasCalibratedSummaryBps : 0) +
      (hasLongContent ? w.hasLongContentBps : 0) +
      (hasDateRange ? w.hasDateRangeBps : 0) +
      (hasPracticalInfo ? w.hasPracticalInfoBps : 0) +
      (moderatorValidated ? w.moderatorValidatedBps : 0),
  );

  const isActive = !input.status || input.status === "published";
  const multiplierBps = isActive
    ? config.baseMultiplierBps +
      Math.round((qualityBps * config.maxBonusMultiplierBps) / BPS_DENOMINATOR)
    : 0;

  const qualityFlagsMask =
    (hasImage ? 1 << 0 : 0) |
    (hasCarousel ? 1 << 1 : 0) |
    (wellCalibratedSummary ? 1 << 2 : 0) |
    (hasLongContent ? 1 << 3 : 0) |
    (hasDateRange ? 1 << 4 : 0) |
    (hasPracticalInfo ? 1 << 5 : 0) |
    (moderatorValidated ? 1 << 6 : 0);

  return {
    configVersion: config.configVersion,
    qualityBps,
    qualityPercent: Math.round(qualityBps / 100),
    multiplierBps,
    multiplier: round2(multiplierBps / BPS_DENOMINATOR),
    qualityFlagsMask,
    checks: {
      hasImage,
      hasCarousel,
      wellCalibratedSummary,
      hasLongContent,
      hasDateRange,
      hasPracticalInfo,
      moderatorValidated,
    },
  };
}

export function computeNewsSubIrc(
  input: {
    scanCount?: number;
    shareCount?: number;
    editorial: EditorialQualityEvaluation;
    status?: "published" | "on_hold" | "disabled";
  },
  config: EditorialScoringConfig = DEFAULT_EDITORIAL_SCORING_CONFIG,
): NewsSubIrcBreakdown {
  const scanCount = Math.max(0, Math.floor(input.scanCount ?? 0));
  const shareCount = Math.max(0, Math.floor(input.shareCount ?? 0));
  const isPublished = !input.status || input.status === "published";

  if (!isPublished || (scanCount === 0 && shareCount === 0)) {
    return {
      configVersion: config.configVersion,
      newsIrcScore: 0,
      newsIrcBps: 0,
      scanPoints: 0,
      sharePoints: 0,
      rawUsagePoints: 0,
      editorialBonusPoints: 0,
      multiplier: isPublished ? input.editorial.multiplier : 0,
      editorialQualityPercent: input.editorial.qualityPercent,
      scanCount,
      shareCount,
    };
  }

  const scanBps = computeConcavePointsBps(
    scanCount,
    config.subIrcWeights.pointsPerScanBps,
    config.subIrcWeights.maxScanPointsBps,
  );
  const shareBps = computeConcavePointsBps(
    shareCount,
    config.subIrcWeights.pointsPerShareBps,
    config.subIrcWeights.maxSharePointsBps,
  );
  const rawUsageBps = Math.min(BPS_DENOMINATOR, scanBps + shareBps);

  const amplifiedBps = Math.min(
    BPS_DENOMINATOR,
    Math.round((rawUsageBps * input.editorial.multiplierBps) / BPS_DENOMINATOR),
  );
  const bonusBps = Math.max(0, amplifiedBps - rawUsageBps);

  return {
    configVersion: config.configVersion,
    newsIrcScore: round1(amplifiedBps / 100),
    newsIrcBps: amplifiedBps,
    scanPoints: round1(scanBps / 100),
    sharePoints: round1(shareBps / 100),
    rawUsagePoints: round1(rawUsageBps / 100),
    editorialBonusPoints: round1(bonusBps / 100),
    multiplier: input.editorial.multiplier,
    editorialQualityPercent: input.editorial.qualityPercent,
    scanCount,
    shareCount,
  };
}

export function computeNewsVisibilityScore(
  input: {
    editorialQualityPercent: number;
    newsIrcScore: number;
    authorIrcScore?: number;
    startDate: string;
    endDate?: string;
    createdAt: string;
    countryCode?: string;
    regionCode?: string;
    departmentCode?: string;
    status?: "published" | "on_hold" | "disabled";
  },
  geoPreference?: NewsGeoPreference,
  config: EditorialScoringConfig = DEFAULT_EDITORIAL_SCORING_CONFIG,
  now: Date = new Date(),
): VisibilityScoreBreakdown {
  if (input.status && input.status !== "published") {
    return {
      configVersion: config.configVersion,
      visibilityScore: 0,
      editorialComponent: 0,
      freshnessComponent: 0,
      dynamicsComponent: 0,
      proximityComponent: 0,
    };
  }

  const w = config.visibilityWeights;
  const editorialComponent = Math.min(100, Math.max(0, input.editorialQualityPercent));

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDt = parseIsoDateLocal(input.startDate);
  const endDt = parseIsoDateLocal(input.endDate) ?? startDt;
  const dayMs = 24 * 60 * 60 * 1000;

  let calendarScore = 60;
  if (startDt && endDt) {
    const startMs = startDt.getTime();
    const endMs = endDt.getTime();
    if (todayStart >= startMs && todayStart <= endMs) {
      calendarScore = 100;
    } else if (startMs > todayStart) {
      const daysUntil = Math.ceil((startMs - todayStart) / dayMs);
      if (daysUntil <= 14) calendarScore = 92;
      else if (daysUntil <= 45) calendarScore = 78;
      else calendarScore = 62;
    } else {
      const daysSinceEnd = Math.ceil((todayStart - endMs) / dayMs);
      calendarScore = Math.max(15, 50 - daysSinceEnd * 1.5);
    }
  }

  const createdMs = new Date(input.createdAt).getTime();
  const ageDays = Number.isFinite(createdMs)
    ? Math.max(0, (now.getTime() - createdMs) / dayMs)
    : 30;
  const discoveryBoost =
    ageDays <= w.discoveryWindowDays
      ? Math.round(15 * (1 - ageDays / w.discoveryWindowDays))
      : 0;
  const freshnessComponent = Math.min(100, round1(calendarScore * 0.85 + discoveryBoost));

  const authorIrc = Math.min(100, Math.max(0, input.authorIrcScore ?? 50));
  const dampedAuthorIrc = Math.sqrt(authorIrc / 100) * 100;
  const dynamicsComponent = round1(
    input.newsIrcScore * 0.7 + dampedAuthorIrc * 0.3,
  );

  const norm = (s?: string) => (s || "").trim().toUpperCase();
  const prefCountry = norm(geoPreference?.countryCode);
  const prefRegion = norm(geoPreference?.regionCode);
  const prefDept = norm(geoPreference?.departmentCode);
  const itemCountry = norm(input.countryCode) || "FR";
  const itemRegion = norm(input.regionCode);
  const itemDept = norm(input.departmentCode);

  let proximityComponent = 50;
  if (prefDept && itemDept && prefDept === itemDept && (!prefCountry || itemCountry === prefCountry)) {
    proximityComponent = 100;
  } else if (prefRegion && itemRegion && prefRegion === itemRegion && (!prefCountry || itemCountry === prefCountry)) {
    proximityComponent = 70;
  } else if (prefCountry && itemCountry === prefCountry) {
    proximityComponent = 35;
  } else if (prefCountry) {
    proximityComponent = 10;
  }

  const weighted =
    (editorialComponent * w.editorialWeightBps +
      freshnessComponent * w.freshnessWeightBps +
      dynamicsComponent * w.dynamicsWeightBps +
      proximityComponent * w.proximityWeightBps) /
    BPS_DENOMINATOR;

  return {
    configVersion: config.configVersion,
    visibilityScore: round1(Math.min(100, Math.max(0, weighted))),
    editorialComponent: round1(editorialComponent),
    freshnessComponent: round1(freshnessComponent),
    dynamicsComponent: round1(dynamicsComponent),
    proximityComponent: round1(proximityComponent),
  };
}

export function sortNewsByMode<
  T extends {
    visibilityScore?: number;
    newsIrcScore?: number;
    authorIrcScore?: number;
    startDate: string;
    endDate?: string;
    createdAt: string;
  },
>(items: T[], mode: NewsSortMode = "relevance", now: Date = new Date()): T[] {
  const list = [...items];

  if (mode === "news_irc") {
    return list.sort((a, b) => {
      const diff = (b.newsIrcScore ?? 0) - (a.newsIrcScore ?? 0);
      if (diff !== 0) return diff;
      const visDiff = (b.visibilityScore ?? 0) - (a.visibilityScore ?? 0);
      if (visDiff !== 0) return visDiff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }

  if (mode === "author_irc") {
    return list.sort((a, b) => {
      const diff = (b.authorIrcScore ?? 0) - (a.authorIrcScore ?? 0);
      if (diff !== 0) return diff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }

  if (mode === "recent") {
    return list.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }

  if (mode === "upcoming") {
    const todayIso = now.toISOString().slice(0, 10);
    const rankDate = (item: T) => {
      const end = item.endDate || item.startDate;
      if (item.startDate <= todayIso && end >= todayIso) return 0;
      if (item.startDate > todayIso) return 1;
      return 2;
    };
    return list.sort((a, b) => {
      const ra = rankDate(a);
      const rb = rankDate(b);
      if (ra !== rb) return ra - rb;
      if (ra === 2) return b.startDate.localeCompare(a.startDate);
      return a.startDate.localeCompare(b.startDate);
    });
  }

  return list.sort((a, b) => {
    const visDiff = (b.visibilityScore ?? 0) - (a.visibilityScore ?? 0);
    if (visDiff !== 0) return visDiff;
    const subDiff = (b.newsIrcScore ?? 0) - (a.newsIrcScore ?? 0);
    if (subDiff !== 0) return subDiff;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}
