import type { Address } from "viem";
import {
  sortNewsByMode,
  type EditorialQualityChecks,
  type NewsSortMode,
  type NewsSubIrcBreakdown,
  type VisibilityScoreBreakdown,
} from "./editorialScoring";
import type { MemberTypeId } from "./memberTypes";

export {
  BPS_DENOMINATOR,
  computeNewsSubIrc,
  computeNewsVisibilityScore,
  DEFAULT_EDITORIAL_SCORING_CONFIG,
  evaluateEditorialQuality,
  sortNewsByMode,
  type EditorialQualityChecks,
  type EditorialQualityEvaluation,
  type EditorialScoringConfig,
  type NewsGeoPreference,
  type NewsSortMode,
  type NewsSubIrcBreakdown,
  type VisibilityScoreBreakdown,
} from "./editorialScoring";

export const MAX_NEWS_IMAGES = 8;
export const MAX_NEWS_CONTENT_LENGTH = 8000;

export interface NewsImageItem {
  url: string;
  caption?: string;
  alt?: string;
}

export interface NewsPracticalInfo {
  venueAddress?: string;
  openingHours?: string;
  admission?: string;
  externalUrl?: string;
}

export type NewsType =
  | "exhibition"
  | "residency_output"
  | "conference"
  | "press_article"
  | "workshop"
  | "fair"
  | "network"
  | "other";

export const NEWS_TYPE_VALUES: readonly NewsType[] = [
  "exhibition",
  "residency_output",
  "conference",
  "press_article",
  "workshop",
  "fair",
  "network",
  "other",
] as const;

export type NewsStatus = "published" | "on_hold" | "disabled";

export interface NewsQualityChecks {
  hasImage: boolean;
  wellCalibratedSummary: boolean;
  hasDateRange: boolean;
}

export interface NewsItem {
  id: string;
  title: string;
  newsType: NewsType;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  summary: string;
  /** Optional rich editorial long body (up to 8,000 chars) displayed on the dedicated News page */
  content?: string;
  /** Cover image URL (mirrored from images[0].url for backward compatibility) */
  imageUrl?: string;
  /** Ordered image gallery (up to 8 images) displayed as a carousel on the News page */
  images?: NewsImageItem[];
  /** Optional practical details (address, hours, admission, official link) */
  practicalInfo?: NewsPracticalInfo;
  authorAddress: Address;
  authorName: string;
  authorSigle?: string;
  authorMemberType: MemberTypeId;
  locationLabel: string;
  countryCode?: string;
  departmentCode?: string;
  regionCode?: string;
  /** Enriched author (structure) IRC rate on a 0..100 scale (e.g. 86.2) */
  authorIrcScore?: number;
  /** True when authorIrcScore came directly from on-chain ResilienceIndex */
  authorIrcOnChain?: boolean;
  status: NewsStatus;
  /** True when freshly published or revised by an actor until validated by admin/moderator */
  needsReview: boolean;
  /** Optional precision request or reason left by moderator when putting on hold or disabling */
  moderationNote?: string;
  moderatedBy?: Address;
  moderatedAt?: string;
  validatedBy?: Address;
  validatedAt?: string;
  /** Legacy publication credit flags (kept for backward compatibility) */
  ircCredited?: boolean;
  ircDelta?: number;
  ircQualityChecks?: NewsQualityChecks;
  onChainRecorded?: boolean;
  onChainTxHash?: string;
  /** Unique verified QR scans attached to this news item */
  scanCount?: number;
  scannedBy?: string[];
  scanTxHashes?: string[];
  shareCount: number;
  sharedBy: string[];
  /** Server-computed editorial completeness & LATENT multiplier (activated only on usage) */
  editorialQualityBps?: number;
  editorialQualityPercent?: number;
  editorialMultiplierBps?: number;
  editorialMultiplier?: number;
  editorialQualityFlags?: number;
  editorialChecks?: EditorialQualityChecks;
  /** Dedicated News Sub-IRC (0..100, strictly usage-driven x latent editorial multiplier) */
  newsIrcScore?: number;
  newsIrcBreakdown?: NewsSubIrcBreakdown;
  /** Composite discovery / visibility score (0..100) used for default feed ordering */
  visibilityScore?: number;
  visibilityBreakdown?: VisibilityScoreBreakdown;
  scoringConfigVersion?: number;
  scoringConfigSource?: "onchain" | "fallback";
  /** Canonical keccak256 hash of editorial payload anchored on EditorialImpactIndex */
  contentHash?: string;
  editorialAnchoredOnChain?: boolean;
  editorialAnchorTxHash?: string;
  editorialLastSyncTxHash?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Returns the normalized ordered gallery for a news item, falling back to `imageUrl`.
 */
export function getNewsGallery(item: {
  images?: NewsImageItem[];
  imageUrl?: string;
  title?: string;
}): NewsImageItem[] {
  if (Array.isArray(item.images) && item.images.length > 0) {
    const valid = item.images.filter((img) => Boolean(img?.url?.trim()));
    if (valid.length > 0) return valid;
  }
  if (item.imageUrl?.trim()) {
    return [{ url: item.imageUrl.trim(), alt: item.title }];
  }
  return [];
}

export function isValidNewsSortMode(value: unknown): value is NewsSortMode {
  return (
    value === "relevance" ||
    value === "news_irc" ||
    value === "author_irc" ||
    value === "recent" ||
    value === "upcoming"
  );
}

export const RECENT_UNVALIDATED_DAYS = 7;

/**
 * Evaluates editorial completeness for IRC scoring on publication:
 * - Base valid publication: +1.0% IRC
 * - Image attached: +0.4%
 * - Well-calibrated summary (>= 80 chars): +0.4%
 * - Complete date range (endDate > startDate): +0.2%
 * Total range: 1.0% .. 2.0% IRC.
 */
export function evaluateNewsQuality(input: {
  summary: string;
  imageUrl?: string;
  startDate: string;
  endDate?: string;
}): { ircDelta: number; checks: NewsQualityChecks } {
  const hasImage = Boolean(input.imageUrl?.trim());
  const wellCalibratedSummary = input.summary.trim().length >= 80;
  const hasDateRange = Boolean(
    input.endDate?.trim() && input.endDate.trim() > input.startDate.trim(),
  );

  const raw =
    1.0 +
    (hasImage ? 0.4 : 0) +
    (wellCalibratedSummary ? 0.4 : 0) +
    (hasDateRange ? 0.2 : 0);

  return {
    ircDelta: Math.round(raw * 10) / 10,
    checks: {
      hasImage,
      wellCalibratedSummary,
      hasDateRange,
    },
  };
}

function isPastIsoDate(isoDate: string | undefined, now: Date): boolean {
  if (!isoDate) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return false;
  const endOfDay = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    23,
    59,
    59,
    999,
  );
  return endOfDay.getTime() < now.getTime();
}

/**
 * Unvalidated items are split into two moderator queues:
 * 1. Recent unvalidated publications: still published, needsReview=true, created within 7 days and not past.
 * 2. Archived unvalidated publications: unvalidated items older than 7 days or past event date,
 *    OR unvalidated items that have been disabled / placed on hold.
 */
export function isArchivedUnvalidatedNews(
  item: NewsItem,
  now: Date = new Date(),
): boolean {
  if (!item.needsReview && item.validatedAt) return false;

  if (item.status === "disabled" || item.status === "on_hold") {
    return !item.validatedAt;
  }

  if (!item.needsReview) return false;

  const createdMs = new Date(item.createdAt).getTime();
  const ageMs = Number.isFinite(createdMs) ? now.getTime() - createdMs : 0;
  const isOlderThanWindow =
    ageMs > RECENT_UNVALIDATED_DAYS * 24 * 60 * 60 * 1000;
  const eventPast = isPastIsoDate(item.endDate || item.startDate, now);

  return isOlderThanWindow || eventPast;
}

export function isRecentUnvalidatedNews(
  item: NewsItem,
  now: Date = new Date(),
): boolean {
  return (
    item.status === "published" &&
    item.needsReview &&
    !isArchivedUnvalidatedNews(item, now)
  );
}

export function isValidNewsType(value: unknown): value is NewsType {
  return (
    typeof value === "string" &&
    (NEWS_TYPE_VALUES as readonly string[]).includes(value)
  );
}

export function formatNewsShortDate(
  isoDate: string,
  locale: "fr" | "en",
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const [, year, month, day] = match;
  return locale === "fr" ? `${day}/${month}/${year}` : `${month}/${day}/${year}`;
}

export function formatNewsDateRange(
  startDate: string,
  endDate: string | undefined,
  locale: "fr" | "en",
): string {
  const fmt = new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const parseDate = (iso: string): Date | null => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!match) return null;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  };

  const start = parseDate(startDate);
  const end = endDate ? parseDate(endDate) : null;

  if (!start) return startDate;
  if (end && endDate !== startDate) {
    return `${fmt.format(start)} — ${fmt.format(end)}`;
  }
  return fmt.format(start);
}

export type NewsGeoScope = "dept" | "region" | "country";

export interface NewsGeoContext {
  countryCode: string;
  regionCode: string;
  departmentCode: string;
}

function normalizeGeo(value: string | undefined): string {
  return (value || "").trim().toUpperCase();
}

export function matchesNewsGeoScope(
  item: NewsItem,
  scope: NewsGeoScope,
  geo: NewsGeoContext,
): boolean {
  const targetCountry = normalizeGeo(geo.countryCode) || "FR";
  const itemCountry = normalizeGeo(item.countryCode) || "FR";
  if (itemCountry !== targetCountry) return false;

  if (scope === "country") {
    return true;
  }
  if (scope === "region") {
    const targetRegion = normalizeGeo(geo.regionCode);
    return (
      Boolean(targetRegion) && normalizeGeo(item.regionCode) === targetRegion
    );
  }
  const targetDept = normalizeGeo(geo.departmentCode);
  return (
    Boolean(targetDept) && normalizeGeo(item.departmentCode) === targetDept
  );
}

export function computeNewsGeoScopeCounts(
  items: NewsItem[],
  typeFilter: "all" | NewsType,
  geo: NewsGeoContext,
): Record<NewsGeoScope, number> {
  const byType =
    typeFilter === "all"
      ? items
      : items.filter((item) => item.newsType === typeFilter);

  return {
    dept: byType.filter((item) => matchesNewsGeoScope(item, "dept", geo)).length,
    region: byType.filter((item) => matchesNewsGeoScope(item, "region", geo))
      .length,
    country: byType.filter((item) => matchesNewsGeoScope(item, "country", geo))
      .length,
  };
}

export function filterAndSortNews(
  items: NewsItem[],
  typeFilter: "all" | NewsType,
  geoScope: NewsGeoScope,
  geo: NewsGeoContext,
  sortMode: NewsSortMode = "relevance",
): NewsItem[] {
  const byType =
    typeFilter === "all"
      ? items
      : items.filter((item) => item.newsType === typeFilter);
  const scoped = byType.filter((item) =>
    matchesNewsGeoScope(item, geoScope, geo),
  );
  return sortNewsByMode(scoped, sortMode);
}
