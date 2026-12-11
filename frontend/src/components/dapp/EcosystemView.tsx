"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Award,
  BookOpen,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  HeartHandshake,
  Loader2,
  MapPin,
  Megaphone,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  Ticket,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useI18n } from "@/i18n/I18nProvider";
import type { PublicActorRecord } from "@/lib/actors";
import type { StoredMembership } from "@/lib/authAccount";
import {
  buildCampaignHighlightCards,
  type ActiveCampaignData,
} from "@/lib/campaignTypes";
import { resolveRegionCode } from "@/lib/geo";
import { getMemberTypeMeta, MemberTypeId } from "@/lib/memberTypes";
import {
  formatNewsDateRange,
  NEWS_TYPE_VALUES,
  type NewsItem,
  type NewsType,
} from "@/lib/newsTypes";
import { buildNewsActionQrPayload } from "@/lib/qrPayload";
import { generateSimulatedRating } from "@/lib/rating";
import type { RecordedActivityItem } from "./QrScannerPanel";

export type EcosystemSection =
  | "main"
  | "directory"
  | "news"
  | "campaign"
  | "sponsorship"
  | "irc"
  | "icc";

interface EcosystemActor extends PublicActorRecord {
  distanceKm: number | null;
  sameDepartment: boolean;
  sameCountry: boolean;
}

interface EcosystemViewProps {
  section: EcosystemSection;
  onSelectSection: (section: EcosystemSection) => void;
  membership: StoredMembership;
  ircPercent: string;
  icePercent: string;
  nearbyVenuesCount: number;
  scannedActivities: RecordedActivityItem[];
  onActionRecorded: (item: RecordedActivityItem) => void;
}

type DirectoryFilter = "all" | "dept" | "venues" | "artists" | "networks";
type NewsFilter = "all" | NewsType;
type IrcThresholdFilter = 0 | 70 | 80 | 90;

const IRC_THRESHOLDS: readonly IrcThresholdFilter[] = [0, 70, 80, 90] as const;

function SubViewHeader({
  title,
  onBack,
}: {
  title: string;
  onBack: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="relative flex h-12 shrink-0 items-center justify-center border-b border-neutral-100 px-12 dark:border-neutral-800">
      <button
        type="button"
        onClick={onBack}
        aria-label={t("common.back")}
        className="absolute left-3 flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 transition hover:bg-neutral-100 dark:text-white dark:hover:bg-neutral-800"
      >
        <ChevronLeft className="h-5 w-5" strokeWidth={2.2} />
      </button>
      <span className="truncate text-[15px] font-semibold text-neutral-950 dark:text-white">
        {title}
      </span>
    </div>
  );
}

export function EcosystemView({
  section,
  onSelectSection,
  membership,
  ircPercent,
  icePercent,
  nearbyVenuesCount,
  scannedActivities,
  onActionRecorded,
}: EcosystemViewProps) {
  const { locale, t } = useI18n();

  const [actors, setActors] = useState<EcosystemActor[]>([]);
  const [otherActors, setOtherActors] = useState<EcosystemActor[]>([]);
  const [loadingActors, setLoadingActors] = useState(true);

  // Dynamic published news
  const [newsItems, setNewsItems] = useState<NewsItem[]>([]);
  const [loadingNews, setLoadingNews] = useState(true);
  const [activeCampaign, setActiveCampaign] =
    useState<ActiveCampaignData | null>(null);
  const [loadingCampaign, setLoadingCampaign] = useState(true);
  const [sharingNewsId, setSharingNewsId] = useState<string | null>(null);
  const [shareToast, setShareToast] = useState<{
    id: string;
    message: string;
  } | null>(null);

  // Directory filters
  const [searchQuery, setSearchQuery] = useState("");
  const [directoryFilter, setDirectoryFilter] =
    useState<DirectoryFilter>("all");
  const [expandedActorId, setExpandedActorId] = useState<string | null>(null);

  // News filters (type + IRC threshold + region)
  const [newsFilter, setNewsFilter] = useState<NewsFilter>("all");
  const [newsMinIrc, setNewsMinIrc] = useState<IrcThresholdFilter>(0);
  const [newsRegionOnly, setNewsRegionOnly] = useState(false);

  // Local PoC persistence for extra supports
  const memberKey = membership.memberAddress.toLowerCase();
  const [extraSupports, setExtraSupports] = useState<string[]>([]);

  useEffect(() => {
    try {
      const savedSupports = window.localStorage.getItem(
        `alize_eco_supports_${memberKey}`,
      );
      if (savedSupports)
        setExtraSupports(JSON.parse(savedSupports) as string[]);
    } catch {
      // Ignore storage errors
    }
  }, [memberKey]);

  useEffect(() => {
    let cancelled = false;

    async function loadActors() {
      setLoadingActors(true);
      try {
        const params = new URLSearchParams();
        if (membership.location.departmentCode) {
          params.set("department", membership.location.departmentCode);
        }
        if (membership.location.countryCode) {
          params.set("country", membership.location.countryCode);
        }
        if (membership.location.coordinates) {
          params.set("lng", String(membership.location.coordinates[0]));
          params.set("lat", String(membership.location.coordinates[1]));
        }

        const res = await fetch(`/api/actors?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          actors?: EcosystemActor[];
          otherActors?: EcosystemActor[];
        };
        if (!cancelled) {
          setActors((data.actors ?? []).filter((a) => a.isActive !== false));
          setOtherActors(
            (data.otherActors ?? []).filter((a) => a.isActive !== false),
          );
        }
      } catch {
        // Keep empty list gracefully
      } finally {
        if (!cancelled) setLoadingActors(false);
      }
    }

    loadActors();
    return () => {
      cancelled = true;
    };
  }, [
    membership.location.departmentCode,
    membership.location.countryCode,
    membership.location.coordinates,
    section,
  ]);

  useEffect(() => {
    let cancelled = false;
    async function loadNews() {
      setLoadingNews(true);
      try {
        const res = await fetch("/api/news?scope=public", {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as { items?: NewsItem[] };
        if (!cancelled) {
          setNewsItems(data.items ?? []);
        }
      } catch {
        // Keep current list gracefully
      } finally {
        if (!cancelled) setLoadingNews(false);
      }
    }
    loadNews();
    return () => {
      cancelled = true;
    };
  }, [section]);

  useEffect(() => {
    let cancelled = false;
    async function loadCampaign() {
      setLoadingCampaign(true);
      try {
        const res = await fetch("/api/campaign", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { campaign?: ActiveCampaignData };
        if (!cancelled && data.campaign) {
          setActiveCampaign(data.campaign);
        }
      } catch {
        // Keep current campaign gracefully
      } finally {
        if (!cancelled) setLoadingCampaign(false);
      }
    }
    loadCampaign();
    return () => {
      cancelled = true;
    };
  }, [section]);

  const handleShareNews = async (item: NewsItem) => {
    setSharingNewsId(item.id);
    setShareToast(null);

    const shareUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}/?news=${encodeURIComponent(item.id)}`
        : "";
    const shareText = `${item.title} — ${item.authorName} (${item.locationLabel})\n${item.summary}`;

    let shareAborted = false;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        try {
          await navigator.share({
            title: item.title,
            text: shareText,
            url: shareUrl,
          });
        } catch (err) {
          if (err instanceof Error && err.name === "AbortError") {
            shareAborted = true;
          }
        }
      } else if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        await navigator.clipboard
          .writeText(`${shareText}\n${shareUrl}`)
          .catch(() => {
            // Ignore clipboard errors in restricted contexts
          });
      }

      if (shareAborted) return;

      const res = await fetch("/api/news/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newsId: item.id,
          memberAddress: membership.memberAddress,
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          item?: NewsItem;
          newlyCredited?: boolean;
        };

        if (data.item) {
          setNewsItems((prev) =>
            prev.map((n) => (n.id === data.item!.id ? data.item! : n)),
          );
        }

        if (data.newlyCredited) {
          onActionRecorded({
            id: `news-share-${item.id}-${Date.now()}`,
            title: t("dapp.ecosystem.news.sharedActivityTitle", {
              title: item.title,
            }),
            venueName: item.authorName,
            actionKind: "NEWS_SHARE",
            serviceId: 3,
            locationLabel: item.locationLabel,
            mode: "poc_simulated",
            timestamp: new Date().toISOString(),
          });
          setShareToast({
            id: item.id,
            message: t("dapp.ecosystem.news.sharedBoostSuccess"),
          });
        } else {
          setShareToast({
            id: item.id,
            message: t("dapp.ecosystem.news.sharedAlreadyCredited"),
          });
        }
      }
    } finally {
      setSharingNewsId(null);
    }
  };

  const allActors = useMemo(
    () => [...actors, ...otherActors],
    [actors, otherActors],
  );

  const boostableInDept = useMemo(
    () => actors.filter((a) => a.isBoostable),
    [actors],
  );
  const boostableOther = useMemo(
    () => otherActors.filter((a) => a.isBoostable),
    [otherActors],
  );
  const totalBoostableCount = boostableInDept.length + boostableOther.length;

  const toggleExtraSupport = (address: string) => {
    const normalized = address.toLowerCase();
    setExtraSupports((prev) => {
      const next = prev.includes(normalized)
        ? prev.filter((item) => item !== normalized)
        : [...prev, normalized];
      try {
        window.localStorage.setItem(
          `alize_eco_supports_${memberKey}`,
          JSON.stringify(next),
        );
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  // Filtered directory actors
  const filteredActors = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return allActors.filter((actor) => {
      if (directoryFilter === "dept" && !actor.sameDepartment) return false;
      if (
        directoryFilter === "venues" &&
        actor.memberType !== MemberTypeId.EXHIBITION_VENUE &&
        actor.memberType !== MemberTypeId.ARTIST_RUN_SPACE
      ) {
        return false;
      }
      if (
        directoryFilter === "artists" &&
        actor.memberType !== MemberTypeId.ARTIST
      ) {
        return false;
      }
      if (
        directoryFilter === "networks" &&
        actor.memberType !== MemberTypeId.CONTEMPORARY_ART_NETWORK
      ) {
        return false;
      }
      if (!query) return true;
      const meta = getMemberTypeMeta(actor.memberType);
      const localizedType = t(`memberTypes.${meta.key}.title`).toLowerCase();
      return (
        actor.name.toLowerCase().includes(query) ||
        actor.sigle.toLowerCase().includes(query) ||
        actor.communeName.toLowerCase().includes(query) ||
        actor.departmentCode.toLowerCase().includes(query) ||
        localizedType.includes(query)
      );
    });
  }, [allActors, directoryFilter, searchQuery, t]);

  // MAIN ECOSYSTEM HUB
  if (section === "main") {
    const menuItems = [
      {
        key: "directory" as const,
        icon: BookOpen,
        title: t("dapp.ecosystem.menu.directoryTitle"),
        subtitle: t("dapp.ecosystem.menu.directorySubtitle"),
        badge: allActors.length > 0 ? String(allActors.length) : undefined,
      },
      {
        key: "news" as const,
        icon: Megaphone,
        title: t("dapp.ecosystem.menu.newsTitle"),
        subtitle: t("dapp.ecosystem.menu.newsSubtitle"),
        badge: newsItems.length > 0 ? String(newsItems.length) : undefined,
      },
      {
        key: "campaign" as const,
        icon: Flag,
        title: t("dapp.ecosystem.menu.campaignTitle"),
        subtitle: t("dapp.ecosystem.menu.campaignSubtitle"),
        badge: activeCampaign
          ? `#${activeCampaign.campaignId}`
          : "#1",
      },
      {
        key: "sponsorship" as const,
        icon: HeartHandshake,
        title: t("dapp.ecosystem.menu.sponsorshipTitle"),
        subtitle: t("dapp.ecosystem.menu.sponsorshipSubtitle"),
        badge:
          totalBoostableCount > 0 ? String(totalBoostableCount) : undefined,
      },
      {
        key: "irc" as const,
        icon: Activity,
        title: t("dapp.ecosystem.menu.ircTitle"),
        subtitle: t("dapp.ecosystem.menu.ircSubtitle"),
        badge: `${ircPercent}%`,
      },
      {
        key: "icc" as const,
        icon: Award,
        title: t("dapp.ecosystem.menu.iccTitle"),
        subtitle: t("dapp.ecosystem.menu.iccSubtitle"),
        badge: `${icePercent}%`,
      },
    ];

    return (
      <div className="px-4 pt-5 pb-8 lg:mx-auto lg:max-w-5xl lg:px-8 lg:py-8">
        {/* Header & active territory pill */}
        <div className="px-1">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-[22px] font-bold tracking-tight text-neutral-950 dark:text-white lg:text-[28px]">
              {t("dapp.ecosystem.title")}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2.5 py-1 text-[11px] font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
              <MapPin className="h-3 w-3 shrink-0" />
              <span className="max-w-[140px] truncate lg:max-w-none">
                {t("dapp.ecosystem.territoryChip", {
                  commune: membership.location.communeName,
                  country: membership.location.countryCode,
                  dept: membership.location.departmentCode || "NAT",
                })}
              </span>
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400 lg:text-sm">
            {t("dapp.ecosystem.subtitle")}
          </p>
        </div>

        {/* Ecosystem Menu Entries — list on mobile, card grid on desktop */}
        <div className="mt-4 divide-y divide-neutral-100 overflow-hidden rounded-2xl border border-neutral-100 bg-white shadow-[0_6px_24px_rgba(0,0,0,0.06)] dark:divide-neutral-800 dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none lg:mt-6 lg:grid lg:grid-cols-2 lg:gap-4 lg:divide-y-0 lg:overflow-visible lg:border-0 lg:bg-transparent lg:shadow-none dark:lg:bg-transparent xl:grid-cols-3">
          {menuItems.map((entry) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.key}
                type="button"
                onClick={() => onSelectSection(entry.key)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-neutral-50 active:bg-neutral-100 dark:hover:bg-neutral-800/70 lg:rounded-2xl lg:border lg:border-neutral-100 lg:bg-white lg:p-5 lg:shadow-[0_4px_18px_rgba(0,0,0,0.05)] lg:hover:border-neutral-200 dark:lg:border-neutral-800 dark:lg:bg-neutral-900 dark:lg:shadow-none"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100">
                    <Icon className="h-5 w-5" strokeWidth={1.8} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold leading-snug text-neutral-950 dark:text-white">
                      {entry.title}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-neutral-500 dark:text-neutral-400">
                      {entry.subtitle}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {entry.badge && (
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                      {entry.badge}
                    </span>
                  )}
                  <ChevronRight
                    className="h-4 w-4 text-neutral-400 dark:text-neutral-500"
                    strokeWidth={2}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // 1. ANNUAIRE
  if (section === "directory") {
    const filterTabs: { id: DirectoryFilter; label: string }[] = [
      { id: "all", label: t("dapp.ecosystem.directory.filterAll") },
      { id: "dept", label: t("dapp.ecosystem.directory.filterDept") },
      { id: "venues", label: t("dapp.ecosystem.directory.filterVenues") },
      { id: "artists", label: t("dapp.ecosystem.directory.filterArtists") },
      { id: "networks", label: t("dapp.ecosystem.directory.filterNetworks") },
    ];

    return (
      <div className="flex flex-col">
        <SubViewHeader
          title={t("dapp.ecosystem.menu.directoryTitle")}
          onBack={() => onSelectSection("main")}
        />
        <div className="space-y-4 px-4 py-4 lg:mx-auto lg:w-full lg:max-w-5xl lg:px-8 lg:py-6">
          {/* Search box */}
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-neutral-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("dapp.ecosystem.directory.searchPlaceholder")}
              className="w-full rounded-xl border border-neutral-200 bg-white py-2.5 pr-3.5 pl-10 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-black focus:outline-none dark:border-neutral-800 dark:bg-neutral-900 dark:text-white dark:focus:border-white"
            />
          </div>

          {/* Filter pills */}
          <div className="flex flex-wrap gap-1.5">
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDirectoryFilter(tab.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  directoryFilter === tab.id
                    ? "bg-black text-white dark:bg-white dark:text-black"
                    : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Actor cards */}
          {loadingActors ? (
            <div className="py-8 text-center text-xs text-neutral-500">
              {t("common.loading")}
            </div>
          ) : filteredActors.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-200 p-6 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
              {t("dapp.ecosystem.directory.empty")}
            </div>
          ) : (
            <div className="space-y-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0">
              {filteredActors.map((actor) => {
                const meta = getMemberTypeMeta(actor.memberType);
                const localizedType = t(`memberTypes.${meta.key}.title`);
                const { rating, votes } = generateSimulatedRating(
                  `${actor.id}-${actor.name}`,
                );
                const isExpanded = expandedActorId === actor.id;

                return (
                  <button
                    key={actor.id}
                    type="button"
                    onClick={() =>
                      setExpandedActorId(isExpanded ? null : actor.id)
                    }
                    className="w-full rounded-2xl border border-neutral-100 bg-white p-3.5 text-left shadow-[0_4px_16px_rgba(0,0,0,0.04)] transition hover:border-neutral-200 dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none"
                  >
                    <div className="flex items-start gap-3">
                      <img
                        src={actor.images[0] || "/venues/cacn-1.svg"}
                        alt={actor.name}
                        className="h-14 w-14 shrink-0 rounded-xl bg-neutral-100 object-cover dark:bg-neutral-800"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="truncate text-sm font-bold text-neutral-950 dark:text-white">
                            {actor.name}{" "}
                            {actor.sigle && (
                              <span className="font-normal text-neutral-400">
                                {actor.sigle}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                            {localizedType}
                          </span>
                          {actor.isBoostable && (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                              {t("dapp.ecosystem.directory.boostableBadge")}
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400">
                          <span className="inline-flex items-center gap-1 truncate">
                            <MapPin className="h-3 w-3 shrink-0" />
                            {actor.communeName} ({actor.departmentCode})
                            {actor.distanceKm !== null &&
                              ` • ${t("dapp.ecosystem.directory.kmAway", {
                                km: Math.round(actor.distanceKm),
                              })}`}
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-neutral-700 dark:text-neutral-300">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                            {rating} ({votes})
                          </span>
                        </div>
                      </div>
                    </div>

                    {isExpanded && actor.description && (
                      <p className="mt-3 border-t border-neutral-100 pt-2.5 text-xs leading-relaxed text-neutral-600 dark:border-neutral-800 dark:text-neutral-300">
                        {actor.description}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 2. ACTUALITÉ
  if (section === "news") {
    const userRegionCode =
      membership.location.regionCode ||
      resolveRegionCode(
        membership.location.countryCode,
        membership.location.departmentCode,
      );

    const presentTypes = new Set(newsItems.map((i) => i.newsType));
    const filterCategories: { id: NewsFilter; label: string }[] = [
      { id: "all", label: t("dapp.ecosystem.news.filterAll") },
      ...NEWS_TYPE_VALUES.filter((typeKey) => presentTypes.has(typeKey)).map(
        (typeKey) => ({
          id: typeKey as NewsFilter,
          label: t(`dapp.ecosystem.news.types.${typeKey}`),
        }),
      ),
    ];

    const visibleNews = newsItems
      .filter((item) => {
        if (newsFilter !== "all" && item.newsType !== newsFilter) return false;
        if ((item.authorIrcScore ?? 50) < newsMinIrc) return false;
        if (newsRegionOnly && userRegionCode) {
          if (
            item.regionCode !== userRegionCode ||
            (item.countryCode || "FR") !== membership.location.countryCode
          ) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        const ircDiff = (b.authorIrcScore ?? 0) - (a.authorIrcScore ?? 0);
        if (ircDiff !== 0) return ircDiff;
        return (
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
      });

    return (
      <div className="flex flex-col">
        <SubViewHeader
          title={t("dapp.ecosystem.menu.newsTitle")}
          onBack={() => onSelectSection("main")}
        />
        <div className="space-y-4 px-4 py-4 lg:mx-auto lg:w-full lg:max-w-5xl lg:px-8 lg:py-6">
          {/* IRC threshold + region filter bar */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              {t("dapp.home.regionalNews.ircFilterLabel")}
            </span>
            {IRC_THRESHOLDS.map((threshold) => (
              <button
                key={threshold}
                type="button"
                onClick={() => setNewsMinIrc(threshold)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  newsMinIrc === threshold
                    ? "bg-[#00A4EB] text-white dark:bg-[#14C0EB] dark:text-black"
                    : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300"
                }`}
              >
                {threshold === 0
                  ? t("dapp.home.regionalNews.ircAll")
                  : `IRC ≥ ${threshold}`}
              </button>
            ))}
            {userRegionCode && (
              <button
                type="button"
                onClick={() => setNewsRegionOnly((prev) => !prev)}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  newsRegionOnly
                    ? "bg-black text-white dark:bg-white dark:text-black"
                    : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300"
                }`}
              >
                <MapPin className="h-3 w-3" />
                <span>{t("dapp.ecosystem.news.myRegionOnly")}</span>
              </button>
            )}
          </div>

          {/* News type filter pills */}
          <div className="flex flex-wrap gap-1.5">
            {filterCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setNewsFilter(cat.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  newsFilter === cat.id
                    ? "bg-black text-white dark:bg-white dark:text-black"
                    : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {loadingNews ? (
            <div className="flex items-center justify-center py-8 text-xs text-neutral-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {t("common.loading")}
            </div>
          ) : visibleNews.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-200 p-6 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
              {t("dapp.ecosystem.news.empty")}
            </div>
          ) : (
            <div className="space-y-3.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0">
              {visibleNews.map((item) => {
                const alreadyShared = (item.sharedBy ?? []).some(
                  (addr) => addr.toLowerCase() === memberKey,
                );
                const isSharing = sharingNewsId === item.id;

                return (
                  <article
                    key={item.id}
                    className="overflow-hidden rounded-2xl border border-neutral-100 bg-white shadow-[0_4px_16px_rgba(0,0,0,0.05)] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none"
                  >
                    <div className="relative h-36 w-full bg-neutral-100 dark:bg-neutral-800">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-neutral-900 to-neutral-700 text-white/70">
                          <Megaphone className="h-8 w-8" strokeWidth={1.5} />
                        </div>
                      )}
                      <span className="absolute top-2.5 left-2.5 rounded-full bg-black/80 px-2.5 py-0.5 text-[10px] font-semibold text-white">
                        {t(`dapp.ecosystem.news.types.${item.newsType}`)}
                      </span>
                      <span className="absolute top-2.5 right-2.5 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-neutral-950 shadow-xs">
                        IRC {(item.authorIrcScore ?? 50).toFixed(1)}
                      </span>
                    </div>

                    <div className="p-4">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                        <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {formatNewsDateRange(
                            item.startDate,
                            item.endDate,
                            locale,
                          )}
                        </span>
                        <span>•</span>
                        <span>{item.locationLabel}</span>
                      </div>

                      <h2 className="mt-1.5 text-[15px] font-bold leading-snug text-neutral-950 dark:text-white">
                        {item.title}
                      </h2>

                      <div className="mt-0.5 text-xs font-medium text-neutral-600 dark:text-neutral-300">
                        {item.authorName}
                        {item.authorSigle ? ` (${item.authorSigle})` : ""}
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                        {item.summary}
                      </p>

                      {/* Share action + IRC score & mini QR */}
                      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-neutral-100 pt-3 dark:border-neutral-800">
                        <div className="flex items-center gap-2.5">
                          <span className="inline-flex rounded bg-white p-0.5 ring-1 ring-neutral-200/80 dark:ring-neutral-700">
                            <QRCodeSVG
                              value={buildNewsActionQrPayload(item)}
                              size={24}
                              level="L"
                              bgColor="#ffffff"
                              fgColor="#0a0a0a"
                            />
                          </span>
                          <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                            {t("dapp.ecosystem.news.sharesCount", {
                              count: item.shareCount ?? 0,
                            })}
                          </span>
                        </div>

                        <button
                          type="button"
                          disabled={isSharing}
                          onClick={() => handleShareNews(item)}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                            alreadyShared
                              ? "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                              : "bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                          }`}
                        >
                          {isSharing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : alreadyShared ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Share2 className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {alreadyShared
                              ? t("dapp.ecosystem.news.sharedBtn")
                              : t("dapp.ecosystem.news.shareBtn")}
                          </span>
                          <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[9px] font-bold dark:bg-black/15">
                            +IRC / +ICE
                          </span>
                        </button>
                      </div>

                      {shareToast?.id === item.id && (
                        <div className="mt-2.5 flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                          <Sparkles className="h-3.5 w-3.5 shrink-0" />
                          <span>{shareToast.message}</span>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 2 bis. CAMPAGNE EN COURS
  if (section === "campaign") {
    const campaignCards = activeCampaign
      ? buildCampaignHighlightCards(activeCampaign, {
          countryCode: membership.location.countryCode,
          regionCode: membership.location.regionCode,
          departmentCode: membership.location.departmentCode,
        })
      : [];
    const actionCards = campaignCards.filter(
      (c) => c.kind === "campaign_action",
    );
    const series1 = activeCampaign?.series[0];
    const campaignPct = activeCampaign
      ? activeCampaign.split.campaignShareBps / 100
      : 80;
    const foundationPct = activeCampaign
      ? activeCampaign.split.foundationShareBps / 100
      : 10;
    const stakingPct = activeCampaign
      ? activeCampaign.split.stakingShareBps / 100
      : 10;

    return (
      <div className="flex flex-col">
        <SubViewHeader
          title={t("dapp.ecosystem.menu.campaignTitle")}
          onBack={() => onSelectSection("main")}
        />
        <div className="space-y-4 px-4 py-4 lg:mx-auto lg:w-full lg:max-w-5xl lg:px-8 lg:py-6">
          {loadingCampaign && !activeCampaign ? (
            <div className="flex items-center justify-center py-10 text-xs text-neutral-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {t("common.loading")}
            </div>
          ) : (
            <>
              {/* Hero card */}
              <div className="rounded-2xl bg-neutral-950 p-5 text-white dark:border dark:border-neutral-800 dark:bg-neutral-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#14C0EB]">
                    <Flag className="h-4 w-4" />
                    <span>
                      {t("dapp.ecosystem.campaign.badgeActive", {
                        id: activeCampaign?.campaignId ?? 1,
                      })}
                    </span>
                  </span>
                  <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                    {activeCampaign?.status ?? "ACTIVE"}
                  </span>
                </div>

                <h2 className="mt-2.5 text-lg font-bold tracking-tight">
                  {t("dapp.ecosystem.campaign.heroTitle")}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-neutral-300">
                  {t("dapp.ecosystem.campaign.heroSubtitle")}
                </p>

                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-xl bg-white/10 p-3">
                    <div className="text-[10px] text-neutral-400">
                      {t("dapp.ecosystem.campaign.metricEurRaised")}
                    </div>
                    <div className="mt-0.5 text-base font-bold tabular-nums">
                      {Math.round(activeCampaign?.eurRaised ?? 0)} €
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/10 p-3">
                    <div className="text-[10px] text-neutral-400">
                      {t("dapp.ecosystem.campaign.metricAlzeStaked")}
                    </div>
                    <div className="mt-0.5 text-base font-bold tabular-nums">
                      {Math.round(activeCampaign?.alzeStakedTotal ?? 0)} ALZE
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/10 p-3">
                    <div className="text-[10px] text-neutral-400">
                      {t("dapp.ecosystem.campaign.metricCouponsSold")}
                    </div>
                    <div className="mt-0.5 text-base font-bold tabular-nums">
                      {activeCampaign?.metrics.couponsSold ?? 0}
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/10 p-3">
                    <div className="text-[10px] text-neutral-400">
                      {t("dapp.ecosystem.campaign.metricDaoReady")}
                    </div>
                    <div className="mt-0.5 text-base font-bold tabular-nums">
                      {activeCampaign?.metrics.daoReadyStructuresCount ?? 0}
                    </div>
                  </div>
                </div>
              </div>

              {/* Phase 1 Objectives */}
              <div className="space-y-3 rounded-2xl border border-neutral-100 bg-white p-4 shadow-[0_4px_16px_rgba(0,0,0,0.04)] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none">
                <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-white">
                  <Target className="h-4 w-4 text-[#00A4EB] dark:text-[#14C0EB]" />
                  <span>{t("dapp.ecosystem.campaign.objectivesTitle")}</span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="rounded-xl bg-neutral-50 p-3 dark:bg-neutral-800/70">
                    <div className="text-xs font-bold text-neutral-950 dark:text-white">
                      {t("dapp.ecosystem.campaign.goal1Title")}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-neutral-600 dark:text-neutral-300">
                      {t("dapp.ecosystem.campaign.goal1Desc")}
                    </p>
                  </div>
                  <div className="rounded-xl bg-neutral-50 p-3 dark:bg-neutral-800/70">
                    <div className="text-xs font-bold text-neutral-950 dark:text-white">
                      {t("dapp.ecosystem.campaign.goal2Title")}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-neutral-600 dark:text-neutral-300">
                      {t("dapp.ecosystem.campaign.goal2Desc")}
                    </p>
                  </div>
                </div>
              </div>

              {/* Model B Split + Series #1 */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-3 rounded-2xl border border-neutral-100 bg-white p-4 shadow-[0_4px_16px_rgba(0,0,0,0.04)] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-white">
                      <ShieldCheck className="h-4 w-4 text-[#00A4EB] dark:text-[#14C0EB]" />
                      <span>{t("dapp.ecosystem.campaign.splitTitle")}</span>
                    </div>
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-semibold text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                      {campaignPct} / {foundationPct} / {stakingPct}%
                    </span>
                  </div>

                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                    <div
                      className="h-full bg-[#00A4EB] dark:bg-[#14C0EB]"
                      style={{ width: `${campaignPct}%` }}
                    />
                    <div
                      className="h-full bg-neutral-900 dark:bg-white"
                      style={{ width: `${foundationPct}%` }}
                    />
                    <div
                      className="h-full bg-emerald-500"
                      style={{ width: `${stakingPct}%` }}
                    />
                  </div>

                  <ul className="space-y-1.5 text-[11px] text-neutral-600 dark:text-neutral-300">
                    <li>
                      •{" "}
                      {t("dapp.ecosystem.campaign.splitCampaign", {
                        pct: campaignPct,
                      })}
                    </li>
                    <li>
                      •{" "}
                      {t("dapp.ecosystem.campaign.splitFoundation", {
                        pct: foundationPct,
                      })}
                    </li>
                    <li>
                      •{" "}
                      {t("dapp.ecosystem.campaign.splitStaking", {
                        pct: stakingPct,
                      })}
                    </li>
                  </ul>
                  <p className="text-[10px] text-neutral-400">
                    {t("dapp.ecosystem.campaign.daoGovernanceNote")}
                  </p>
                </div>

                {/* Active coupon series */}
                <div className="space-y-3 rounded-2xl border border-neutral-100 bg-white p-4 shadow-[0_4px_16px_rgba(0,0,0,0.04)] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-white">
                      <Ticket className="h-4 w-4 text-[#00A4EB] dark:text-[#14C0EB]" />
                      <span>{t("dapp.ecosystem.campaign.seriesTitle")}</span>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                      {series1?.active
                        ? t("dapp.ecosystem.campaign.seriesActive")
                        : t("dapp.ecosystem.campaign.seriesInactive")}
                    </span>
                  </div>

                  <div className="rounded-xl bg-neutral-50 p-3 dark:bg-neutral-800/70">
                    <div className="text-sm font-bold text-neutral-950 dark:text-white">
                      {t("dapp.ecosystem.campaign.seriesFreeSupport")}
                    </div>
                    <div className="mt-1 text-xs text-neutral-600 dark:text-neutral-300">
                      {t("dapp.ecosystem.campaign.seriesBounds", {
                        min: series1?.minEur ?? 5,
                        max: series1?.maxEur ?? 5000,
                      })}
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                      {t("dapp.ecosystem.campaign.option2bDesc")}
                    </p>
                  </div>
                </div>
              </div>

              {/* Scannable Campaign Actions (#10, #11, #12) */}
              <div className="space-y-2.5">
                <div className="px-1">
                  <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
                    {t("dapp.ecosystem.campaign.actionsTitle")}
                  </h3>
                  <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                    {t("dapp.ecosystem.campaign.actionsSubtitle")}
                  </p>
                </div>

                <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  {actionCards.map((card) => {
                    const title =
                      locale === "fr" ? card.titleFr : card.titleEn;
                    const desc =
                      locale === "fr" ? card.descriptionFr : card.descriptionEn;
                    const meta = locale === "fr" ? card.metaFr : card.metaEn;

                    return (
                      <article
                        key={card.id}
                        className="flex flex-col overflow-hidden rounded-2xl border border-neutral-100 bg-white shadow-[0_4px_16px_rgba(0,0,0,0.05)] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none"
                      >
                        <div className="relative h-28 w-full bg-neutral-100 dark:bg-neutral-800">
                          <img
                            src={card.imageUrl}
                            alt={title}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute top-2.5 left-2.5 rounded-full bg-black/80 px-2.5 py-0.5 text-[10px] font-semibold text-white">
                            Service #{card.serviceId}
                          </span>
                        </div>
                        <div className="flex flex-1 flex-col justify-between p-4">
                          <div>
                            <h4 className="text-sm font-bold text-neutral-950 dark:text-white">
                              {title}
                            </h4>
                            <div className="mt-0.5 text-[11px] font-medium text-[#00A4EB] dark:text-[#14C0EB]">
                              {meta}
                            </div>
                            <p className="mt-2 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                              {desc}
                            </p>
                          </div>
                          <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-neutral-100 pt-3 dark:border-neutral-800">
                            <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                              {t("dapp.ecosystem.campaign.scanToValidate")}
                            </span>
                            <span className="inline-flex rounded bg-white p-0.5 ring-1 ring-neutral-200/80 dark:ring-neutral-700">
                              <QRCodeSVG
                                value={card.qrPayload}
                                size={32}
                                level="L"
                                bgColor="#ffffff"
                                fgColor="#0a0a0a"
                              />
                            </span>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // 3. PARRAINAGE
  if (section === "sponsorship") {
    const shareLabel =
      membership.donationShareBps === 0
        ? t("boost.zeroPercentLoan")
        : `${(membership.donationShareBps ?? 0) / 100}%`;

    const renderBoostableCard = (actor: EcosystemActor) => {
      const isOnboardingBoost =
        Boolean(membership.boostBeneficiaryName) &&
        membership.boostBeneficiaryName?.trim().toLowerCase() ===
          actor.name.trim().toLowerCase();
      const isSupported =
        isOnboardingBoost ||
        extraSupports.includes(actor.address.toLowerCase());
      const { rating, votes } = generateSimulatedRating(
        `${actor.id}-${actor.name}`,
      );

      return (
        <div
          key={actor.id}
          className="rounded-2xl border border-neutral-100 bg-white p-3.5 shadow-[0_4px_16px_rgba(0,0,0,0.04)] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none"
        >
          <div className="flex items-start gap-3">
            <img
              src={actor.images[0] || "/venues/cacn-1.svg"}
              alt={actor.name}
              className="h-14 w-14 shrink-0 rounded-xl bg-neutral-100 object-cover dark:bg-neutral-800"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-neutral-950 dark:text-white">
                {actor.name}{" "}
                {actor.sigle && (
                  <span className="font-normal text-neutral-400">
                    {actor.sigle}
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                <span>
                  {actor.communeName} ({actor.departmentCode})
                </span>
                <span>•</span>
                <span className="inline-flex items-center gap-0.5 text-neutral-700 dark:text-neutral-300">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  {rating} ({votes})
                </span>
              </div>
              <div className="mt-2.5 flex items-center justify-end">
                {isOnboardingBoost ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                    <Check className="h-3 w-3" />
                    {t("dapp.ecosystem.sponsorship.sponsoredBadge")}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleExtraSupport(actor.address)}
                    className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
                      isSupported
                        ? "bg-emerald-600 text-white dark:bg-emerald-500"
                        : "bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black"
                    }`}
                  >
                    {isSupported ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>
                          {t("dapp.ecosystem.sponsorship.supportedBtn")}
                        </span>
                      </>
                    ) : (
                      <span>{t("dapp.ecosystem.sponsorship.supportBtn")}</span>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      );
    };

    return (
      <div className="flex flex-col">
        <SubViewHeader
          title={t("dapp.ecosystem.menu.sponsorshipTitle")}
          onBack={() => onSelectSection("main")}
        />
        <div className="space-y-4 px-4 py-4 lg:mx-auto lg:w-full lg:max-w-5xl lg:px-8 lg:py-6">
          {/* Active onboarding collectivelyBoost card */}
          <div className="rounded-2xl bg-neutral-950 p-4 text-white dark:border dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#14C0EB]">
              <HeartHandshake className="h-4 w-4" />
              <span>{t("dapp.ecosystem.sponsorship.activeTitle")}</span>
            </div>
            {membership.boostBeneficiaryName ? (
              <div className="mt-2">
                <div className="text-base font-bold">
                  {membership.boostBeneficiaryName}
                </div>
                <div className="mt-1 text-xs text-neutral-300">
                  {t("dapp.ecosystem.sponsorship.activeMeta", {
                    share: shareLabel,
                  })}
                </div>
              </div>
            ) : (
              <p className="mt-2 text-xs leading-relaxed text-neutral-300">
                {t("dapp.ecosystem.sponsorship.noneActive")}
              </p>
            )}
          </div>

          <div>
            <h2 className="px-1 text-sm font-bold text-neutral-950 dark:text-white">
              {t("dapp.ecosystem.sponsorship.eligibleTitle")}
            </h2>
            <p className="mt-0.5 px-1 text-xs text-neutral-500 dark:text-neutral-400">
              {t("dapp.ecosystem.sponsorship.eligibleSubtitle")}
            </p>
          </div>

          {totalBoostableCount === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-200 p-6 text-center text-xs text-neutral-500 dark:border-neutral-800">
              {t("dapp.ecosystem.sponsorship.empty")}
            </div>
          ) : (
            <div className="space-y-4">
              {boostableInDept.length > 0 && (
                <div className="space-y-2.5">
                  <div className="px-1 text-[11px] font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
                    {t("dapp.ecosystem.sponsorship.inYourDept")}
                  </div>
                  <div className="space-y-2.5 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0">
                    {boostableInDept.map(renderBoostableCard)}
                  </div>
                </div>
              )}

              {boostableOther.length > 0 && (
                <div className="space-y-2.5">
                  <div className="px-1 text-[11px] font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
                    {t("dapp.ecosystem.sponsorship.otherDepts")}
                  </div>
                  <div className="space-y-2.5 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0">
                    {boostableOther.map(renderBoostableCard)}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 5. INDICE DE RÉSILIENCE CULTURELLE (IRC)
  if (section === "irc") {
    const densityScore = Math.min(100, 48 + allActors.length * 6);
    const programmingScore = Math.min(100, 52 + nearbyVenuesCount * 8);
    const sponsorshipScore = Math.min(
      100,
      50 + (membership.boostBeneficiaryName ? 12 : 0) + extraSupports.length * 6,
    );
    const attendanceScore = Math.min(100, 50 + scannedActivities.length * 5);

    const ircPillars = [
      {
        label: t("dapp.ecosystem.irc.pillarDensity"),
        score: densityScore,
      },
      {
        label: t("dapp.ecosystem.irc.pillarProgramming"),
        score: programmingScore,
      },
      {
        label: t("dapp.ecosystem.irc.pillarSponsorship"),
        score: sponsorshipScore,
      },
      {
        label: t("dapp.ecosystem.irc.pillarAttendance"),
        score: attendanceScore,
      },
    ];

    return (
      <div className="flex flex-col">
        <SubViewHeader
          title={t("dapp.ecosystem.menu.ircTitle")}
          onBack={() => onSelectSection("main")}
        />
        <div className="space-y-4 px-4 py-4 lg:mx-auto lg:w-full lg:max-w-4xl lg:px-8 lg:py-6">
          <div className="rounded-2xl bg-neutral-950 p-5 text-white dark:border dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-center gap-2 text-xs text-[#14C0EB]">
              <Activity className="h-4 w-4" />
              <span>{t("dapp.ecosystem.irc.heroTitle")}</span>
            </div>
            <div className="mt-2 text-3xl font-bold">{ircPercent}%</div>
            <div className="mt-1 text-xs text-neutral-400">
              {t("dapp.ecosystem.irc.heroSubtitle", {
                country: membership.location.countryCode,
                dept: membership.location.departmentCode || "NAT",
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-neutral-200">
                {t("dapp.ecosystem.irc.actorsCount", {
                  count: allActors.length,
                })}
              </span>
              <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-neutral-200">
                {t("dapp.ecosystem.irc.venuesCount", {
                  count: totalBoostableCount,
                })}
              </span>
            </div>
          </div>

          <p className="px-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            {t("dapp.ecosystem.irc.explanation")}
          </p>

          <div className="space-y-3.5 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
              {t("dapp.ecosystem.irc.breakdownTitle")}
            </div>
            {ircPillars.map((pillar) => (
              <div key={pillar.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-neutral-800 dark:text-neutral-200">
                    {pillar.label}
                  </span>
                  <span className="font-semibold text-neutral-950 dark:text-white">
                    {pillar.score}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                  <div
                    className="h-full rounded-full bg-black transition-all duration-300 dark:bg-[#14C0EB]"
                    style={{ width: `${pillar.score}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // 6. INDICE DE CONTRIBUTION CULTURELLE (ICC)
  const activityBoost = Math.min(25, scannedActivities.length * 4);
  const supportBoost =
    (membership.boostBeneficiaryName ? 8 : 0) +
    Math.min(12, extraSupports.length * 4);
  const reliabilityBoost = Math.min(15, scannedActivities.length * 3);

  const iccPillars = [
    {
      label: t("dapp.ecosystem.icc.pillarFinancial"),
      weight: 25,
      score: 50,
    },
    {
      label: t("dapp.ecosystem.icc.pillarSupport"),
      weight: 25,
      score: Math.min(100, 50 + supportBoost),
    },
    {
      label: t("dapp.ecosystem.icc.pillarParticipation"),
      weight: 30,
      score: Math.min(100, 50 + activityBoost),
    },
    {
      label: t("dapp.ecosystem.icc.pillarReliability"),
      weight: 20,
      score: Math.min(100, 50 + reliabilityBoost),
    },
  ];

  return (
    <div className="flex flex-col">
      <SubViewHeader
        title={t("dapp.ecosystem.menu.iccTitle")}
        onBack={() => onSelectSection("main")}
      />
      <div className="space-y-4 px-4 py-4 lg:mx-auto lg:w-full lg:max-w-4xl lg:px-8 lg:py-6">
        <div className="rounded-2xl bg-neutral-950 p-5 text-white dark:border dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex items-center gap-2 text-xs text-[#14C0EB]">
            <Award className="h-4 w-4" />
            <span>{t("dapp.ecosystem.icc.heroTitle")}</span>
          </div>
          <div className="mt-2 text-3xl font-bold">{icePercent}%</div>
          <div className="mt-1 text-xs text-neutral-400">
            {t("dapp.ecosystem.icc.heroSubtitle")}
          </div>
        </div>

        <p className="px-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          {t("dapp.ecosystem.icc.explanation")}
        </p>

        <div className="space-y-3.5 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
            {t("dapp.ecosystem.icc.breakdownTitle")}
          </div>
          {iccPillars.map((pillar) => (
            <div key={pillar.label} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-neutral-800 dark:text-neutral-200">
                  {pillar.label}{" "}
                  <span className="text-neutral-400">({pillar.weight}%)</span>
                </span>
                <span className="font-semibold text-neutral-950 dark:text-white">
                  {pillar.score}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <div
                  className="h-full rounded-full bg-black transition-all duration-300 dark:bg-[#14C0EB]"
                  style={{ width: `${pillar.score}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-2 rounded-2xl border border-neutral-100 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-900/70">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-white">
            <Sparkles className="h-3.5 w-3.5 text-[#00A4EB] dark:text-[#14C0EB]" />
            <span>{t("dapp.ecosystem.icc.tipsTitle")}</span>
          </div>
          <ul className="space-y-1.5 text-xs text-neutral-600 dark:text-neutral-400">
            <li>• {t("dapp.ecosystem.icc.tipScan")}</li>
            <li>• {t("dapp.ecosystem.icc.tipSponsor")}</li>
            <li>• {t("dapp.ecosystem.icc.tipShare")}</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
