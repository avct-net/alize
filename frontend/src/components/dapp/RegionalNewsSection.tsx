"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  CircleArrowRight,
  Loader2,
  MapPin,
  Megaphone,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useI18n } from "@/i18n/I18nProvider";
import type { StoredMembership } from "@/lib/authAccount";
import { resolveRegionCode } from "@/lib/geo";
import {
  formatNewsDateRange,
  formatNewsShortDate,
  type NewsItem,
} from "@/lib/newsTypes";

const MAX_HOME_NEWS = 6;

interface RegionalNewsSectionProps {
  membership: StoredMembership;
  refreshSignal?: number;
  onSeeAll: () => void;
}

function buildNewsQrValue(item: NewsItem): string {
  return JSON.stringify({
    kind: "alize_news",
    newsId: item.id,
    venue: item.authorAddress,
    venueName: item.authorName,
    irc: item.authorIrcScore ?? 50,
  });
}

export function RegionalNewsSection({
  membership,
  refreshSignal = 0,
  onSeeAll,
}: RegionalNewsSectionProps) {
  const { locale, t } = useI18n();
  const [items, setItems] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedNews, setSelectedNews] = useState<NewsItem | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch("/api/news?scope=public", { cache: "no-store" })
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
  }, [refreshSignal]);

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

  const filteredItems = useMemo(() => {
    const sameRegion = items.filter(
      (item) =>
        Boolean(userRegionCode) &&
        Boolean(item.regionCode) &&
        item.regionCode === userRegionCode &&
        (item.countryCode || "FR") === membership.location.countryCode,
    );

    const sortByIrcDesc = (a: NewsItem, b: NewsItem) => {
      const diff = (b.authorIrcScore ?? 0) - (a.authorIrcScore ?? 0);
      if (diff !== 0) return diff;
      return (
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    };

    const pool = sameRegion.length >= MAX_HOME_NEWS ? sameRegion : items;
    return [...pool].sort(sortByIrcDesc).slice(0, MAX_HOME_NEWS);
  }, [items, userRegionCode, membership.location.countryCode]);

  return (
    <section className="space-y-3 pt-1">
      {/* Header matching mockup: "Actualité dans votre région" + "Voir tout ->" */}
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

      {/* Horizontal scrollable card strip matching mockup */}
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
            const ircDisplay = (item.authorIrcScore ?? 50).toFixed(1);
            const qrValue = buildNewsQrValue(item);

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedNews(item)}
                className="flex w-[166px] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-neutral-100 bg-white text-left shadow-[0_6px_18px_rgba(0,0,0,0.08)] transition hover:border-neutral-200 hover:shadow-[0_8px_22px_rgba(0,0,0,0.12)] active:scale-[0.99] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none sm:w-[186px] lg:w-[204px]"
              >
                {/* Top banner image */}
                <div className="relative h-[102px] w-full shrink-0 overflow-hidden bg-neutral-100 dark:bg-neutral-800 sm:h-[114px]">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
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

                  {/* Footer: IRC rate bottom-left + mini QR bottom-right */}
                  <div className="mt-4 flex items-end justify-between gap-2">
                    <span
                      title={t("dapp.home.ircLabel")}
                      className="text-[15px] font-semibold tracking-tight tabular-nums text-neutral-950 dark:text-white"
                    >
                      {ircDisplay}
                    </span>
                    <span
                      aria-hidden="true"
                      className="inline-flex rounded bg-white p-0.5 text-neutral-950 dark:bg-white dark:text-neutral-950"
                    >
                      <QRCodeSVG
                        value={qrValue}
                        size={26}
                        level="L"
                        bgColor="#ffffff"
                        fgColor="#0a0a0a"
                      />
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Detail + enlarged QR modal */}
      {selectedNews && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 backdrop-blur-xs sm:items-center"
          onClick={() => setSelectedNews(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl border border-neutral-100 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative h-44 w-full bg-neutral-100 dark:bg-neutral-900">
              {selectedNews.imageUrl ? (
                <img
                  src={selectedNews.imageUrl}
                  alt={selectedNews.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-neutral-900 to-neutral-700 text-white/75">
                  <Megaphone className="h-10 w-10" strokeWidth={1.5} />
                </div>
              )}
              <button
                type="button"
                onClick={() => setSelectedNews(null)}
                aria-label={t("common.close")}
                className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white transition hover:bg-black"
              >
                <X className="h-4 w-4" />
              </button>
              <span className="absolute bottom-3 left-3 rounded-full bg-black/80 px-2.5 py-1 text-[11px] font-semibold text-white">
                IRC {(selectedNews.authorIrcScore ?? 50).toFixed(1)}
              </span>
            </div>

            <div className="space-y-3 p-5">
              <div>
                <h3 className="text-base font-bold leading-snug text-neutral-950 dark:text-white">
                  {selectedNews.title}
                </h3>
                <div className="mt-1 text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  {selectedNews.authorName}
                  {selectedNews.authorSigle
                    ? ` (${selectedNews.authorSigle})`
                    : ""}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays className="h-3.5 w-3.5" />
                    {formatNewsDateRange(
                      selectedNews.startDate,
                      selectedNews.endDate,
                      locale,
                    )}
                  </span>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" />
                    {selectedNews.locationLabel}
                  </span>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                {selectedNews.summary}
              </p>

              <div className="flex flex-col items-center rounded-2xl border border-neutral-100 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-900">
                <div className="rounded-xl bg-white p-2.5 shadow-xs">
                  <QRCodeSVG
                    value={buildNewsQrValue(selectedNews)}
                    size={136}
                    level="M"
                    bgColor="#ffffff"
                    fgColor="#0a0a0a"
                  />
                </div>
                <p className="mt-2 text-center text-[11px] text-neutral-500 dark:text-neutral-400">
                  {t("dapp.home.regionalNews.qrHint")}
                </p>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedNews(null);
                    onSeeAll();
                  }}
                  className="flex-1 rounded-xl bg-neutral-950 py-2.5 text-xs font-semibold text-white transition hover:bg-neutral-800 dark:bg-[#14C0EB] dark:text-black"
                >
                  {t("dapp.home.regionalNews.openInEcosystem")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
