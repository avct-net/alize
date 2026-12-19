"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Archive,
  Ban,
  BellRing,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  Clock,
  ExternalLink,
  Loader2,
  PauseCircle,
  PlayCircle,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { StoredMembership } from "@/lib/authAccount";
import {
  formatNewsDateRange,
  getNewsGallery,
  isArchivedUnvalidatedNews,
  isRecentUnvalidatedNews,
  type NewsItem,
} from "@/lib/newsTypes";

interface NewsModerationPanelProps {
  membership: StoredMembership;
  isDefaultAdmin: boolean;
  isModerator: boolean;
  onNewsChanged?: () => void;
  onBack: () => void;
}

type ModerationFilter = "queues" | "recent" | "archives" | "published" | "all";

export function NewsModerationPanel({
  membership,
  isDefaultAdmin,
  isModerator,
  onNewsChanged,
  onBack,
}: NewsModerationPanelProps) {
  const { locale, t } = useI18n();

  const [items, setItems] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<ModerationFilter>("queues");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [holdingId, setHoldingId] = useState<string | null>(null);
  const [holdNote, setHoldNote] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadModerationNews = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/news?scope=moderation&actorAddress=${encodeURIComponent(membership.memberAddress)}`,
        { cache: "no-store" },
      );
      if (res.ok) {
        const data = (await res.json()) as { items?: NewsItem[] };
        setItems(data.items ?? []);
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setError(err.error ?? t("dapp.home.admin.actionError"));
      }
    } catch {
      setError(t("dapp.home.admin.actionError"));
    } finally {
      setLoading(false);
    }
  }, [membership.memberAddress, t]);

  useEffect(() => {
    loadModerationNews();
  }, [loadModerationNews]);

  const runAction = async (
    id: string,
    action: "acknowledge" | "hold" | "disable" | "publish" | "delete",
    moderationNote?: string,
  ) => {
    setBusyId(id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/news", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          action,
          actorAddress: membership.memberAddress,
          moderationNote,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? t("dapp.home.admin.actionError"));
        return;
      }

      if (action === "hold") {
        setHoldingId(null);
        setHoldNote("");
        setFeedback(t("dapp.home.news.moderationHeldMsg"));
      } else if (action === "disable") {
        setHoldingId(null);
        setHoldNote("");
        setFeedback(t("dapp.home.news.moderationDisabledMsg"));
      } else if (action === "publish") {
        setFeedback(t("dapp.home.news.moderationRepublishedMsg"));
      } else if (action === "delete") {
        setFeedback(t("dapp.home.news.moderationDeletedMsg"));
      } else {
        setFeedback(t("dapp.home.news.moderationAcknowledgedMsg"));
      }

      await loadModerationNews();
      onNewsChanged?.();
    } catch {
      setError(t("dapp.home.admin.actionError"));
    } finally {
      setBusyId(null);
    }
  };

  const now = new Date();
  const recentUnvalidatedItems = items.filter((i) =>
    isRecentUnvalidatedNews(i, now),
  );
  const archivedUnvalidatedItems = items.filter((i) =>
    isArchivedUnvalidatedNews(i, now),
  );
  const validatedPublishedItems = items.filter(
    (i) => i.status === "published" && !i.needsReview,
  );

  const renderNewsCard = (item: NewsItem) => {
    const isBusy = busyId === item.id;
    const isHoldOpen = holdingId === item.id;
    const gallery = getNewsGallery(item);

    return (
      <article
        key={item.id}
        className="overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900"
      >
        {gallery.length > 0 && (
          <div className="bg-neutral-100 dark:bg-neutral-800">
            <img
              src={gallery[0].url}
              alt={gallery[0].alt || item.title}
              className="h-28 w-full object-cover"
            />
            {gallery.length > 1 && (
              <div className="flex gap-1.5 overflow-x-auto bg-neutral-50 px-3 py-1.5 dark:bg-neutral-950">
                {gallery.map((img, idx) => (
                  <img
                    key={`${img.url}-${idx}`}
                    src={img.url}
                    alt={img.alt || `${item.title} ${idx + 1}`}
                    className="h-10 w-14 shrink-0 rounded-md object-cover ring-1 ring-neutral-200 dark:ring-neutral-800"
                  />
                ))}
              </div>
            )}
          </div>
        )}

        <div className="space-y-2.5 p-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
              {t(`dapp.ecosystem.news.types.${item.newsType}`)}
            </span>

            {item.status === "disabled" ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700 dark:bg-red-950/70 dark:text-red-300">
                <Ban className="h-3 w-3" />
                {t("dapp.home.news.statusDisabled")}
              </span>
            ) : item.status === "on_hold" ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                <Clock className="h-3 w-3" />
                {t("dapp.home.news.statusOnHold")}
              </span>
            ) : item.needsReview ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#00A4EB] px-2 py-0.5 text-[10px] font-semibold text-white dark:bg-[#14C0EB] dark:text-black">
                <BellRing className="h-3 w-3" />
                {t("dapp.home.news.statusUnvalidated")}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                {t("dapp.home.news.statusValidated")}
              </span>
            )}

            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                item.status === "published"
                  ? "bg-[#00A4EB]/10 text-[#00A4EB] dark:bg-[#14C0EB]/15 dark:text-[#14C0EB]"
                  : "bg-neutral-100 text-neutral-400 line-through dark:bg-neutral-800"
              }`}
            >
              {t("dapp.newsDetail.subIrcBadge", {
                score: (item.newsIrcScore ?? 0).toFixed(1),
              })}
            </span>
          </div>

          <div>
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
                {item.title}
              </h3>
              {item.status === "published" && (
                <Link
                  href={`/news/${encodeURIComponent(item.id)}`}
                  className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#00A4EB] hover:underline dark:text-[#14C0EB]"
                >
                  <span>{t("dapp.newsDetail.openPage")}</span>
                  <ExternalLink className="h-3 w-3" />
                </Link>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-neutral-500">
              <span className="font-medium text-neutral-700 dark:text-neutral-300">
                {item.authorName}
                {item.authorSigle ? ` (${item.authorSigle})` : ""}
              </span>
              <span>•</span>
              <CalendarDays className="h-3 w-3" />
              <span>
                {formatNewsDateRange(item.startDate, item.endDate, locale)}
              </span>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
            {item.summary}
          </p>

          {item.content && (
            <details className="rounded-xl border border-neutral-100 bg-neutral-50 px-3 py-2 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300">
              <summary className="cursor-pointer font-semibold text-neutral-800 dark:text-neutral-200">
                {t("dapp.home.news.moderationReadContent")} (
                {item.content.length} car.)
              </summary>
              <p className="mt-2 whitespace-pre-line leading-relaxed">
                {item.content}
              </p>
            </details>
          )}

          {item.moderationNote && (
            <div className="rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <span className="font-semibold">
                {t("dapp.home.news.moderationNoteLabel")} :{" "}
              </span>
              {item.moderationNote}
            </div>
          )}

          {/* Inline hold-with-clarification box */}
          {isHoldOpen && (
            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900/50 dark:bg-amber-950/30">
              <label className="block text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                {t("dapp.home.news.holdNotePrompt")}
              </label>
              <textarea
                rows={2}
                value={holdNote}
                onChange={(e) => setHoldNote(e.target.value)}
                placeholder={t("dapp.home.news.holdNotePlaceholder")}
                className="w-full resize-none rounded-lg border border-amber-300 bg-white px-2.5 py-2 text-xs text-neutral-900 outline-none focus:border-amber-600 dark:border-amber-800 dark:bg-neutral-950 dark:text-white"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => runAction(item.id, "hold", holdNote)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-amber-600 py-2 text-xs font-semibold text-white transition hover:bg-amber-700 disabled:opacity-50"
                >
                  {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{t("dapp.home.news.confirmHoldBtn")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHoldingId(null);
                    setHoldNote("");
                  }}
                  className="rounded-full border border-neutral-300 px-3 py-2 text-xs font-medium text-neutral-700 dark:border-neutral-700 dark:text-neutral-300"
                >
                  {t("common.cancel")}
                </button>
              </div>
            </div>
          )}

          {/* Action buttons */}
          <div className="flex flex-wrap gap-2 pt-1">
            {item.status === "published" && item.needsReview && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => runAction(item.id, "acknowledge")}
                className="inline-flex items-center gap-1.5 rounded-full bg-black px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-black"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{t("dapp.home.news.acknowledgeBtn")}</span>
              </button>
            )}

            {item.status !== "disabled" && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => runAction(item.id, "disable")}
                className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-neutral-100 px-3 py-1.5 text-xs font-semibold text-neutral-800 transition hover:bg-neutral-200 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
              >
                <Ban className="h-3.5 w-3.5" />
                <span>{t("dapp.home.news.disableBtn")}</span>
              </button>
            )}

            {item.status === "published" && !isHoldOpen && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setHoldingId(item.id);
                  setHoldNote("");
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
              >
                <PauseCircle className="h-3.5 w-3.5" />
                <span>{t("dapp.home.news.putOnHoldBtn")}</span>
              </button>
            )}

            {(item.status === "on_hold" || item.status === "disabled") && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => runAction(item.id, "publish")}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
              >
                <PlayCircle className="h-3.5 w-3.5" />
                <span>{t("dapp.home.news.republishBtn")}</span>
              </button>
            )}

            <button
              type="button"
              disabled={isBusy}
              onClick={() => runAction(item.id, "delete")}
              className="ml-auto inline-flex items-center gap-1 rounded-full border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t("dapp.home.news.deleteBtn")}</span>
            </button>
          </div>
        </div>
      </article>
    );
  };

  const renderSection = (params: {
    icon: React.ReactNode;
    title: string;
    subtitle: string;
    count: number;
    sectionItems: NewsItem[];
    emptyText: string;
    badgeTone?: "cyan" | "neutral";
  }) => (
    <section className="space-y-3">
      <div className="flex items-start justify-between gap-2 rounded-2xl border border-neutral-200/80 bg-neutral-50 px-3.5 py-3 dark:border-neutral-800 dark:bg-neutral-900/70">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-bold text-neutral-950 dark:text-white">
            {params.icon}
            <span>{params.title}</span>
          </div>
          <p className="mt-0.5 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            {params.subtitle}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
            params.badgeTone === "cyan" && params.count > 0
              ? "bg-[#00A4EB] text-white dark:bg-[#14C0EB] dark:text-black"
              : "bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
          }`}
        >
          {params.count}
        </span>
      </div>

      {params.sectionItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-200 p-5 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
          {params.emptyText}
        </div>
      ) : (
        <div className="space-y-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0">
          {params.sectionItems.map(renderNewsCard)}
        </div>
      )}
    </section>
  );

  return (
    <div className="flex flex-col">
      {/* Header */}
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
          {t("dapp.home.news.moderationTitle")}
        </span>
      </div>

      <div className="space-y-4 px-4 py-4 pb-8 lg:mx-auto lg:w-full lg:max-w-4xl lg:px-8 lg:py-8">
        {/* Role badge banner */}
        <div className="rounded-2xl bg-neutral-950 p-4 text-white dark:border dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#14C0EB]">
              <ShieldCheck className="h-4 w-4" />
              {t("dapp.home.admin.authorizedAccess")}
            </span>
            <div className="flex gap-1">
              {isDefaultAdmin && (
                <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-[9px]">
                  DEFAULT_ADMIN_ROLE
                </span>
              )}
              {isModerator && (
                <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-[9px]">
                  MODERATOR_ROLE
                </span>
              )}
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-neutral-300">
            {t("dapp.home.news.moderationIntro")}
          </p>
        </div>

        {/* Filter pills */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              {
                id: "queues" as const,
                label: `${t("dapp.home.news.filterQueues")} (${recentUnvalidatedItems.length + archivedUnvalidatedItems.length})`,
              },
              {
                id: "recent" as const,
                label: `${t("dapp.home.news.filterRecentUnvalidated")} (${recentUnvalidatedItems.length})`,
              },
              {
                id: "archives" as const,
                label: `${t("dapp.home.news.filterArchivedUnvalidated")} (${archivedUnvalidatedItems.length})`,
              },
              {
                id: "published" as const,
                label: `${t("dapp.home.news.filterValidated")} (${validatedPublishedItems.length})`,
              },
              {
                id: "all" as const,
                label: `${t("dapp.home.admin.filterAll")} (${items.length})`,
              },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setFilter(pill.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                filter === pill.id
                  ? "bg-black text-white dark:bg-white dark:text-black"
                  : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300"
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {feedback && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-8 text-xs text-neutral-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            {t("common.loading")}
          </div>
        ) : filter === "queues" ? (
          <div className="space-y-6">
            {renderSection({
              icon: (
                <BellRing className="h-4 w-4 text-[#00A4EB] dark:text-[#14C0EB]" />
              ),
              title: t("dapp.home.news.recentUnvalidatedTitle"),
              subtitle: t("dapp.home.news.recentUnvalidatedSubtitle"),
              count: recentUnvalidatedItems.length,
              sectionItems: recentUnvalidatedItems,
              emptyText: t("dapp.home.news.noNewAlerts"),
              badgeTone: "cyan",
            })}

            {renderSection({
              icon: <Archive className="h-4 w-4 text-neutral-500" />,
              title: t("dapp.home.news.archivedUnvalidatedTitle"),
              subtitle: t("dapp.home.news.archivedUnvalidatedSubtitle"),
              count: archivedUnvalidatedItems.length,
              sectionItems: archivedUnvalidatedItems,
              emptyText: t("dapp.home.news.noArchivedUnvalidated"),
              badgeTone: "neutral",
            })}
          </div>
        ) : filter === "recent" ? (
          renderSection({
            icon: (
              <BellRing className="h-4 w-4 text-[#00A4EB] dark:text-[#14C0EB]" />
            ),
            title: t("dapp.home.news.recentUnvalidatedTitle"),
            subtitle: t("dapp.home.news.recentUnvalidatedSubtitle"),
            count: recentUnvalidatedItems.length,
            sectionItems: recentUnvalidatedItems,
            emptyText: t("dapp.home.news.noNewAlerts"),
            badgeTone: "cyan",
          })
        ) : filter === "archives" ? (
          renderSection({
            icon: <Archive className="h-4 w-4 text-neutral-500" />,
            title: t("dapp.home.news.archivedUnvalidatedTitle"),
            subtitle: t("dapp.home.news.archivedUnvalidatedSubtitle"),
            count: archivedUnvalidatedItems.length,
            sectionItems: archivedUnvalidatedItems,
            emptyText: t("dapp.home.news.noArchivedUnvalidated"),
            badgeTone: "neutral",
          })
        ) : (
          (() => {
            const list =
              filter === "published" ? validatedPublishedItems : items;
            return list.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-neutral-200 p-6 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                {t("dapp.home.news.noModerationItems")}
              </div>
            ) : (
              <div className="space-y-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0">
                {list.map(renderNewsCard)}
              </div>
            );
          })()
        )}
      </div>
    </div>
  );
}
