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
  content?: string;
  imageUrl?: string;
  images?: NewsImageItem[];
  practicalInfo?: NewsPracticalInfo;
  authorAddress: Address;
  authorName: string;
  authorSigle?: string;
  authorMemberType: MemberTypeId;
  locationLabel: string;
  countryCode?: string;
  departmentCode?: string;
  regionCode?: string;
  authorIrcScore?: number;
  authorIrcOnChain?: boolean;
  status: NewsStatus;
  needsReview: boolean;
  moderationNote?: string;
  moderatedBy?: Address;
  moderatedAt?: string;
  validatedBy?: Address;
  validatedAt?: string;
  ircCredited?: boolean;
  ircDelta?: number;
  ircQualityChecks?: NewsQualityChecks;
  onChainRecorded?: boolean;
  onChainTxHash?: string;
  scanCount?: number;
  scannedBy?: string[];
  scanTxHashes?: string[];
  shareCount: number;
  sharedBy: string[];
  editorialQualityBps?: number;
  editorialQualityPercent?: number;
  editorialMultiplierBps?: number;
  editorialMultiplier?: number;
  editorialQualityFlags?: number;
  editorialChecks?: EditorialQualityChecks;
  newsIrcScore?: number;
  newsIrcBreakdown?: NewsSubIrcBreakdown;
  visibilityScore?: number;
  visibilityBreakdown?: VisibilityScoreBreakdown;
  scoringConfigVersion?: number;
  scoringConfigSource?: "onchain" | "fallback";
  contentHash?: string;
  editorialAnchoredOnChain?: boolean;
  editorialAnchorTxHash?: string;
  editorialLastSyncTxHash?: string;
  createdAt: string;
  updatedAt: string;
}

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
    return Boolean(targetRegion) && normalizeGeo(item.regionCode) === targetRegion;
  }
  const targetDept = normalizeGeo(geo.departmentCode);
  return Boolean(targetDept) && normalizeGeo(item.departmentCode) === targetDept;
}

export function sortNewsByIrcDesc(items: NewsItem[]): NewsItem[] {
  return [...items].sort((a, b) => {
    const ircDiff = (b.authorIrcScore ?? 0) - (a.authorIrcScore ?? 0);
    if (ircDiff !== 0) return ircDiff;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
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
    region: byType.filter((item) => matchesNewsGeoScope(item, "region", geo)).length,
    country: byType.filter((item) => matchesNewsGeoScope(item, "country", geo)).length,
  };
}

export function filterAndSortNews(
  items: NewsItem[],
  typeFilter: "all" | NewsType,
  geoScope: NewsGeoScope,
  geo: NewsGeoContext,
  sortMode?: NewsSortMode,
): NewsItem[] {
  const byType =
    typeFilter === "all"
      ? items
      : items.filter((item) => item.newsType === typeFilter);
  const scoped = byType.filter((item) => matchesNewsGeoScope(item, geoScope, geo));
  if (!sortMode) {
    return sortNewsByIrcDesc(scoped);
  }
  return sortNewsByMode(scoped, sortMode);
}
