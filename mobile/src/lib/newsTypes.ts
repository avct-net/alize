import type { Address } from "viem";
import type { MemberTypeId } from "./memberTypes";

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
  imageUrl?: string;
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
  shareCount: number;
  sharedBy: string[];
  createdAt: string;
  updatedAt: string;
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
): NewsItem[] {
  const byType =
    typeFilter === "all"
      ? items
      : items.filter((item) => item.newsType === typeFilter);
  const scoped = byType.filter((item) => matchesNewsGeoScope(item, geoScope, geo));
  return sortNewsByIrcDesc(scoped);
}
