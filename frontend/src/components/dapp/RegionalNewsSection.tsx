"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  CircleArrowRight,
  Loader2,
  Megaphone,
  Share2,
} from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { StoredMembership } from "@/lib/authAccount";
import { resolveRegionCode } from "@/lib/geo";
import {
  formatNewsShortDate,
  getNewsGallery,
  sortNewsByMode,
  type NewsItem,
} from "@/lib/newsTypes";
import {
  SocialShareModal,
  shouldUseNativeShare,
} from "@/components/news/SocialShareModal";

const MAX_HOME_NEWS = 6;

interface RegionalNewsSectionProps {
  membership: StoredMembership;
  refreshSignal?: number;
  onSeeAll: () => void;
}

export function RegionalNewsSection({
  membership,
  refreshSignal = 0,
  onSeeAll,
}: RegionalNewsSectionProps) {
  const router = useRouter();
  const { locale, t } = useI18n();
  const [items, setItems] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [justSharedId, setJustSharedId] = useState<string | null>(null);
  const [shareModalItem, setShareModalItem] = useState<NewsItem | null>(null);

  const userRegionCode = useMemo(
    () =>
      membership.location.regionCode ||
      resolveRegionCode(
        membership.location.countryCode,
        membership.location.departmentCode,
      ),
    [
      membership.location.countryCode,
      membership.location.departmentCode,
      membership.location.regionCode,
    ],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({
      scope: "public",
      sort: "relevance",
      country: membership.location.countryCode || "FR",
    });
    if (userRegionCode) params.set("region", userRegionCode);
    if (membership.location.departmentCode) {
      params.set("department", membership.location.departmentCode);
    }

    fetch(`/api/news?${params.toString()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: NewsItem[] } | null) => {
        if (!cancelled && data?.items) {
          setItems(data.items);
        }
      })
      .catch(() => {
        // Keep current list gracefully
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    refreshSignal,
    membership.location.countryCode,
    membership.location.departmentCode,
    userRegionCode,
  ]);

  const filteredItems = useMemo(() => {
    const sameRegion = items.filter(
      (item) =>
        Boolean(userRegionCode) &&
        Boolean(item.regionCode) &&
        item.regionCode === userRegionCode &&
        (item.countryCode || "FR") === membership.location.countryCode,
    );

    const pool = sameRegion.length >= MAX_HOME_NEWS ? sameRegion : items;
    return sortNewsByMode(pool, "relevance").slice(0, MAX_HOME_NEWS);
  }, [items, userRegionCode, membership.location.countryCode]);

  const recordQuickShare = async (item: NewsItem) => {
    setSharingId(item.id);
    try {
      const res = await fetch("/api/news/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newsId: item.id,
          memberAddress: membership.memberAddress,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { item?: NewsItem };
        if (data.item) {
          setItems((prev) =>
            prev.map((n) => (n.id === data.item!.id ? data.item! : n)),
          );
        }
      }

      setJustSharedId(item.id);
      window.setTimeout(() => {
        setJustSharedId((curr) => (curr === item.id ? null : curr));
      }, 2200);
    } finally {
      setSharingId(null);
    }
  };

  const handleQuickShare = async (item: NewsItem) => {
    if (!shouldUseNativeShare()) {
      setShareModalItem(item);
      return;
    }

    setSharingId(item.id);
    const shareUrl = `${window.location.origin}/news/${encodeURIComponent(item.id)}`;
    const shareText = `${item.title} — ${item.authorName} (${item.locationLabel})\n${item.summary}`;

    let shareAborted = false;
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

    if (shareAborted) {
      setSharingId(null);
      return;
    }

    await recordQuickShare(item);
  };

  return (
    <section className="space-y-3 pt-1">
      {/* Header: "Actualité dans votre région" + "Voir tout ->" */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[18px] font-bold tracking-tight text-neutral-950 dark:text-white lg:text-[20px]">
          {t("dapp.home.regionalNews.title")}
        </h2>
        <button
          type="button"
          onClick={onSeeAll}
          className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-[#00A4EB] transition hover:opacity-80 dark:text-[#14C0EB]"
        >
          <span>{t("dapp.home.regionalNews.seeAll")}</span>
          <CircleArrowRight className="h-4 w-4" strokeWidth={1.8} />
        </button>
      </div>

      {/* Horizontal scrollable card strip */}
      {loading ? (
        <div className="flex items-center justify-center py-8 text-xs text-neutral-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          {t("common.loading")}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-200 px-4 py-6 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
          {t("dapp.home.regionalNews.emptyForFilter")}
        </div>
      ) : (
        <div className="no-scrollbar -mx-3 -mt-2 -mb-3 flex snap-x snap-mandatory gap-3.5 overflow-x-auto scroll-pl-3 px-3 pt-4 pb-6">
          {filteredItems.map((item) => {
            const subIrcDisplay = (item.newsIrcScore ?? 0).toFixed(1);
            const authorIrcDisplay = (item.authorIrcScore ?? 50).toFixed(1);
            const gallery = getNewsGallery(item);
            const coverUrl = gallery[0]?.url ?? item.imageUrl;
            const isSharing = sharingId === item.id;
            const isJustShared = justSharedId === item.id;

            return (
              <div
                key={item.id}
                role="link"
                tabIndex={0}
                onClick={() =>
                  router.push(`/news/${encodeURIComponent(item.id)}`)
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    router.push(`/news/${encodeURIComponent(item.id)}`);
                  }
                }}
                className="flex w-[176px] shrink-0 cursor-pointer snap-start flex-col overflow-hidden rounded-2xl border border-neutral-100 bg-white text-left shadow-[0_6px_18px_rgba(0,0,0,0.08)] transition hover:border-neutral-200 hover:shadow-[0_8px_22px_rgba(0,0,0,0.12)] active:scale-[0.99] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none sm:w-[196px] lg:w-[214px]"
              >
                {/* Top banner image */}
                <div className="relative h-[104px] w-full shrink-0 overflow-hidden bg-neutral-100 dark:bg-neutral-800 sm:h-[116px]">
                  {coverUrl ? (
                    <img
                      src={coverUrl}
                      alt={item.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-neutral-900 to-neutral-700 text-white/75">
                      <Megaphone className="h-7 w-7" strokeWidth={1.6} />
                    </div>
                  )}
                </div>

                {/* Card content */}
                <div className="flex flex-1 flex-col justify-between p-3.5">
                  <div>
                    <div className="line-clamp-2 text-[13px] font-bold leading-snug text-neutral-950 dark:text-white">
                      {item.title}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                      {item.authorName}
                    </div>
                    <div className="mt-1 text-[10px] text-neutral-500 dark:text-neutral-400">
                      {formatNewsShortDate(item.startDate, locale)}
                    </div>
                  </div>

                  {/* Footer: News IRC + discreet grey structure IRC bottom-left + Share icon bottom-right */}
                  <div className="mt-3.5 flex items-end justify-between gap-2">
                    <div
                      title={`${t("dapp.newsDetail.subIrcTitle")} ${subIrcDisplay} • ${t("dapp.newsDetail.structureIrcLabel")} ${authorIrcDisplay}`}
                    >
                      <div className="text-[9px] font-semibold uppercase tracking-wide text-[#00A4EB] dark:text-[#14C0EB]">
                        {t("dapp.newsDetail.subIrcShort")}
                      </div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-[15px] font-bold tracking-tight tabular-nums text-neutral-950 dark:text-white">
                          {subIrcDisplay}
                        </span>
                        <span className="text-[11px] font-medium tabular-nums text-neutral-400 dark:text-neutral-500">
                          {authorIrcDisplay}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isSharing}
                      aria-label={t("dapp.ecosystem.news.shareBtn")}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleQuickShare(item);
                      }}
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition disabled:opacity-50 ${
                        isJustShared
                          ? "border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-400"
                          : "border-neutral-200/80 bg-neutral-50 text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
                      }`}
                    >
                      {isSharing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : isJustShared ? (
                        <Check className="h-4 w-4" strokeWidth={2.2} />
                      ) : (
                        <Share2 className="h-4 w-4" strokeWidth={1.9} />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <SocialShareModal
        item={shareModalItem}
        onClose={() => setShareModalItem(null)}
        onShareTriggered={recordQuickShare}
      />
    </section>
  );
}
