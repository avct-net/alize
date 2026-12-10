"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertCircle,
  Ban,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  Clock,
  ImageUp,
  Loader2,
  Megaphone,
  PencilLine,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { StoredMembership } from "@/lib/authAccount";
import {
  evaluateNewsQuality,
  formatNewsDateRange,
  NEWS_TYPE_VALUES,
  type NewsItem,
  type NewsType,
} from "@/lib/newsTypes";

export interface NewsPublishResult {
  item: NewsItem;
  ircCredited: boolean;
  ircDelta: number;
  onChainRecorded: boolean;
  onChainTxHash?: string;
}

interface NewsEditorPanelProps {
  membership: StoredMembership;
  onNewsChanged?: () => void;
  onNewsPublished?: (result: NewsPublishResult) => void;
  onBack: () => void;
}

export function NewsEditorPanel({
  membership,
  onNewsChanged,
  onNewsPublished,
  onBack,
}: NewsEditorPanelProps) {
  const { locale, t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [newsType, setNewsType] = useState<NewsType>("exhibition");
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState("");
  const [summary, setSummary] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [myNews, setMyNews] = useState<NewsItem[]>([]);
  const [loadingMine, setLoadingMine] = useState(true);

  const loadMyNews = useCallback(async () => {
    setLoadingMine(true);
    try {
      const res = await fetch(
        `/api/news?scope=mine&authorAddress=${encodeURIComponent(membership.memberAddress)}`,
        { cache: "no-store" },
      );
      if (res.ok) {
        const data = (await res.json()) as { items?: NewsItem[] };
        setMyNews(data.items ?? []);
      }
    } catch {
      // Ignore network errors
    } finally {
      setLoadingMine(false);
    }
  }, [membership.memberAddress]);

  useEffect(() => {
    loadMyNews();
  }, [loadMyNews]);

  useEffect(() => {
    return () => {
      if (localPreview) URL.revokeObjectURL(localPreview);
    };
  }, [localPreview]);

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setNewsType("exhibition");
    setStartDate(todayIso);
    setEndDate("");
    setSummary("");
    setImageUrl("");
    if (localPreview) {
      URL.revokeObjectURL(localPreview);
      setLocalPreview(null);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleImageChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    if (localPreview) URL.revokeObjectURL(localPreview);
    const preview = URL.createObjectURL(file);
    setLocalPreview(preview);
    setUploadingImage(true);

    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/uploads/news", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setError(data.error ?? t("dapp.home.news.uploadError"));
        setLocalPreview(null);
        setImageUrl("");
        return;
      }
      setImageUrl(data.url);
    } catch {
      setError(t("dapp.home.news.uploadError"));
      setLocalPreview(null);
      setImageUrl("");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleRemoveImage = () => {
    setImageUrl("");
    if (localPreview) {
      URL.revokeObjectURL(localPreview);
      setLocalPreview(null);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const startEditingItem = (item: NewsItem) => {
    setEditingId(item.id);
    setTitle(item.title);
    setNewsType(item.newsType);
    setStartDate(item.startDate);
    setEndDate(item.endDate ?? "");
    setSummary(item.summary);
    setImageUrl(item.imageUrl ?? "");
    if (localPreview) {
      URL.revokeObjectURL(localPreview);
      setLocalPreview(null);
    }
    setError(null);
    setFeedback(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    if (uploadingImage) return;

    setSubmitting(true);
    try {
      const locationLabel = `${membership.location.communeName} (${membership.location.departmentCode || membership.location.countryCode})`;

      const res = await fetch("/api/news", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          editingId
            ? {
                id: editingId,
                action: "revise",
                actorAddress: membership.memberAddress,
                title,
                newsType,
                startDate,
                endDate: endDate || undefined,
                summary,
                imageUrl: imageUrl || undefined,
              }
            : {
                title,
                newsType,
                startDate,
                endDate: endDate || undefined,
                summary,
                imageUrl: imageUrl || undefined,
                authorAddress: membership.memberAddress,
                authorName: membership.name,
                authorSigle: membership.sigle,
                authorMemberType: membership.memberType,
                locationLabel,
                countryCode: membership.location.countryCode,
                regionCode: membership.location.regionCode,
                departmentCode: membership.location.departmentCode,
              },
        ),
      });

      const data = (await res.json()) as {
        item?: NewsItem;
        ircCredited?: boolean;
        ircDelta?: number;
        onChainRecorded?: boolean;
        onChainTxHash?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? t("dapp.home.admin.actionError"));
        return;
      }

      if (editingId) {
        setFeedback(t("dapp.home.news.updatedSuccess"));
        resetForm();
        await loadMyNews();
        onNewsChanged?.();
      } else {
        const deltaStr = (data.ircDelta ?? 0).toFixed(1).replace(".", ",");
        if (data.onChainRecorded) {
          setFeedback(
            t("dapp.home.news.createdSuccessOnChain", { delta: deltaStr }),
          );
        } else if (data.ircCredited && (data.ircDelta ?? 0) > 0) {
          setFeedback(
            t("dapp.home.news.createdSuccessWithIrc", { delta: deltaStr }),
          );
        } else {
          setFeedback(t("dapp.home.news.createdSuccess"));
        }
        resetForm();
        await loadMyNews();
        if (data.item) {
          onNewsPublished?.({
            item: data.item,
            ircCredited: Boolean(data.ircCredited),
            ircDelta: data.ircDelta ?? 0,
            onChainRecorded: Boolean(data.onChainRecorded),
            onChainTxHash: data.onChainTxHash,
          });
        } else {
          onNewsChanged?.();
        }
      }
    } catch {
      setError(t("dapp.home.admin.actionError"));
    } finally {
      setSubmitting(false);
    }
  };

  const previewSrc = localPreview || imageUrl;
  const liveQuality = evaluateNewsQuality({
    summary,
    imageUrl: previewSrc || undefined,
    startDate,
    endDate: endDate || undefined,
  });

  return (
    <div className="flex flex-col">
      {/* Sticky header */}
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
          {editingId
            ? t("dapp.home.news.editTitle")
            : t("dapp.home.news.createTitle")}
        </span>
      </div>

      <div className="space-y-4 px-4 py-4 pb-8 lg:mx-auto lg:w-full lg:max-w-3xl lg:px-8 lg:py-8">
        {/* Info banner */}
        <div className="rounded-2xl border border-neutral-200 bg-neutral-50 p-3.5 text-xs leading-relaxed text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
          <div className="flex items-center gap-1.5 font-semibold text-neutral-950 dark:text-white">
            <Megaphone className="h-3.5 w-3.5 text-[#00A4EB] dark:text-[#14C0EB]" />
            <span>{t("dapp.home.news.directPublishBadge")}</span>
          </div>
          <p className="mt-1 text-[11px]">{t("dapp.home.news.editorIntro")}</p>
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

        {/* Creation / Revision Form */}
        <form
          onSubmit={handleSubmit}
          className="space-y-3.5 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none"
        >
          {editingId && (
            <div className="flex items-center justify-between rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <span>{t("dapp.home.news.revisingHint")}</span>
              <button
                type="button"
                onClick={resetForm}
                className="font-semibold underline"
              >
                {t("common.cancel")}
              </button>
            </div>
          )}

          {/* Title */}
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-700 dark:text-neutral-300">
              {t("dapp.home.news.fieldTitle")} *
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("dapp.home.news.fieldTitlePlaceholder")}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-black dark:border-neutral-700 dark:bg-neutral-950 dark:text-white dark:focus:border-white"
            />
          </div>

          {/* News Type */}
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-700 dark:text-neutral-300">
              {t("dapp.home.news.fieldType")} *
            </label>
            <select
              value={newsType}
              onChange={(e) => setNewsType(e.target.value as NewsType)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-black dark:border-neutral-700 dark:bg-neutral-950 dark:text-white dark:focus:border-white"
            >
              {NEWS_TYPE_VALUES.map((typeKey) => (
                <option key={typeKey} value={typeKey}>
                  {t(`dapp.ecosystem.news.types.${typeKey}`)}
                </option>
              ))}
            </select>
          </div>

          {/* Start & End dates */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                {t("dapp.home.news.fieldStartDate")} *
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs outline-none focus:border-black dark:border-neutral-700 dark:bg-neutral-950 dark:text-white dark:focus:border-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                {t("dapp.home.news.fieldEndDate")}
              </label>
              <input
                type="date"
                min={startDate || undefined}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs outline-none focus:border-black dark:border-neutral-700 dark:bg-neutral-950 dark:text-white dark:focus:border-white"
              />
            </div>
          </div>

          {/* Short summary */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                {t("dapp.home.news.fieldSummary")} *
              </label>
              <span className="text-[10px] text-neutral-400">
                {summary.length}/500
              </span>
            </div>
            <textarea
              required
              minLength={10}
              maxLength={500}
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={t("dapp.home.news.fieldSummaryPlaceholder")}
              className="w-full resize-none rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-black dark:border-neutral-700 dark:bg-neutral-950 dark:text-white dark:focus:border-white"
            />
          </div>

          {/* Optional Image upload */}
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-700 dark:text-neutral-300">
              {t("dapp.home.news.fieldImage")}
            </label>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={handleImageChange}
              className="hidden"
            />

            {previewSrc ? (
              <div className="relative overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-700">
                <img
                  src={previewSrc}
                  alt={title || "News preview"}
                  className="h-36 w-full object-cover"
                />
                {uploadingImage && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs font-medium text-white">
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    {t("dapp.home.news.uploadingImage")}
                  </div>
                )}
                <div className="flex items-center justify-between bg-neutral-50 px-3 py-2 dark:bg-neutral-950">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingImage}
                    className="text-xs font-medium text-neutral-700 underline dark:text-neutral-300"
                  >
                    {t("dapp.home.news.changeImage")}
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveImage}
                    disabled={uploadingImage}
                    className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t("dapp.home.news.removeImage")}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingImage}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-300 bg-neutral-50 px-3 py-4 text-xs font-medium text-neutral-600 transition hover:border-black hover:text-black dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-300 dark:hover:border-white dark:hover:text-white"
              >
                <ImageUp className="h-4 w-4" />
                <span>{t("dapp.home.news.uploadImageCta")}</span>
              </button>
            )}
          </div>

          {/* Live IRC quality preview */}
          {!editingId && (
            <div className="rounded-xl border border-[#00A4EB]/25 bg-[#00A4EB]/5 p-3 text-[11px] dark:border-[#14C0EB]/25 dark:bg-[#14C0EB]/10">
              <div className="flex items-center justify-between gap-2 font-semibold text-[#00A4EB] dark:text-[#14C0EB]">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  {t("dapp.home.news.ircPreviewTitle")}
                </span>
                <span>+{liveQuality.ircDelta.toFixed(1)}% IRC</span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px] text-neutral-600 dark:text-neutral-300">
                <span className="rounded-full bg-white/80 px-2 py-0.5 dark:bg-neutral-900">
                  {t("dapp.home.news.ircCriterionBase")} (+1.0%)
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 ${
                    liveQuality.checks.hasImage
                      ? "bg-emerald-100 font-medium text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                      : "bg-white/60 text-neutral-400 dark:bg-neutral-900/60"
                  }`}
                >
                  {t("dapp.home.news.ircCriterionImage")} (+0.4%)
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 ${
                    liveQuality.checks.wellCalibratedSummary
                      ? "bg-emerald-100 font-medium text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                      : "bg-white/60 text-neutral-400 dark:bg-neutral-900/60"
                  }`}
                >
                  {t("dapp.home.news.ircCriterionSummary")} (+0.4%)
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 ${
                    liveQuality.checks.hasDateRange
                      ? "bg-emerald-100 font-medium text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                      : "bg-white/60 text-neutral-400 dark:bg-neutral-900/60"
                  }`}
                >
                  {t("dapp.home.news.ircCriterionDates")} (+0.2%)
                </span>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || uploadingImage}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-black py-3 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>
              {editingId
                ? t("dapp.home.news.saveRevisionBtn")
                : t("dapp.home.news.publishBtn")}
            </span>
          </button>
        </form>

        {/* My publications list */}
        <div className="space-y-2.5">
          <h3 className="px-1 text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
            {t("dapp.home.news.myPublicationsTitle")} ({myNews.length})
          </h3>

          {loadingMine ? (
            <div className="flex items-center justify-center py-6 text-xs text-neutral-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {t("common.loading")}
            </div>
          ) : myNews.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-200 p-4 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
              {t("dapp.home.news.myPublicationsEmpty")}
            </div>
          ) : (
            myNews.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-neutral-200 bg-white p-3.5 dark:border-neutral-800 dark:bg-neutral-900"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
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
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          {t("dapp.home.news.statusPublished")}
                        </span>
                      )}
                      {item.status === "published" &&
                        item.ircCredited !== false &&
                        typeof item.ircDelta === "number" &&
                        item.ircDelta > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#00A4EB]/10 px-2 py-0.5 text-[10px] font-semibold text-[#00A4EB] dark:bg-[#14C0EB]/15 dark:text-[#14C0EB]">
                            +{item.ircDelta.toFixed(1)}% IRC
                          </span>
                        )}
                    </div>
                    <div className="mt-1.5 text-sm font-semibold text-neutral-950 dark:text-white">
                      {item.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-[11px] text-neutral-500">
                      <CalendarDays className="h-3 w-3" />
                      <span>
                        {formatNewsDateRange(
                          item.startDate,
                          item.endDate,
                          locale,
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                {item.status === "on_hold" && (
                  <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/80 p-2.5 text-[11px] text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                    <div className="font-semibold">
                      {t("dapp.home.news.holdNoticeTitle")}
                    </div>
                    {item.moderationNote && (
                      <p className="mt-0.5 leading-relaxed">
                        {item.moderationNote}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => startEditingItem(item)}
                      className="mt-2 inline-flex items-center gap-1 rounded-full bg-amber-900 px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-amber-800 dark:bg-amber-400 dark:text-black"
                    >
                      <PencilLine className="h-3 w-3" />
                      <span>{t("dapp.home.news.clarifyAndRepublish")}</span>
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
