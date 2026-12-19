"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronLeft,
  Home,
  Loader2,
  Megaphone,
  Newspaper,
  Orbit,
  QrCode,
  ScanLine,
  Share2,
  ShieldCheck,
  User,
} from "lucide-react";
import {
  encodeFunctionData,
  isAddress,
  keccak256,
  toBytes,
  zeroAddress,
  type Address,
} from "viem";
import { usePublicClient } from "wagmi";
import { useI18n } from "@/i18n/I18nProvider";
import {
  deriveAASessionOwner,
  resolveRealSmartAccountAddress,
  sendSponsoredAlizeUserOp,
} from "@/lib/aaClient";
import { useAuthAccount } from "@/lib/authAccount";
import {
  AA_CONFIG,
  ACTION_VALIDATOR_ABI,
  ACTION_VALIDATOR_TYPES,
  CONTRACT_ADDRESSES,
  MEMBERSHIP_CARD_ABI,
} from "@/lib/contracts";
import {
  encodeCountryCode,
  encodeRegionCode,
  encodeSubdivisionCode,
  resolveRegionCode,
} from "@/lib/geo";
import {
  DEFAULT_TEXT_SCALE,
  isNewsFavorited,
  loadReaderTextScale,
  MAX_TEXT_SCALE,
  MIN_TEXT_SCALE,
  saveReaderTextScale,
  toggleFavoriteNews,
} from "@/lib/newsFavorites";
import {
  formatNewsDateRange,
  getNewsGallery,
  type EditorialScoringConfig,
  type NewsItem,
} from "@/lib/newsTypes";
import { activeChainId } from "@/lib/wagmi";

interface AuthorActorSummary {
  id: string;
  name: string;
  sigle?: string;
  memberType: number;
  communeName: string;
  departmentCode: string;
  regionName: string;
  description?: string;
  isBoostable: boolean;
  avatarUrl?: string;
}

interface NewsDetailViewProps {
  newsId: string;
}

function TextSizeHeaderIcon() {
  return (
    <span
      className="inline-flex items-baseline font-semibold leading-none tracking-tight text-neutral-900 select-none dark:text-neutral-100"
      aria-hidden="true"
    >
      <span className="text-[12px]">A</span>
      <span className="text-[17px]">A</span>
    </span>
  );
}

export function NewsDetailView({ newsId }: NewsDetailViewProps) {
  const router = useRouter();
  const { locale, t } = useI18n();
  const { session, membership } = useAuthAccount();
  const publicClient = usePublicClient({ chainId: activeChainId });

  const carouselRef = useRef<HTMLDivElement | null>(null);

  const [item, setItem] = useState<NewsItem | null>(null);
  const [authorActor, setAuthorActor] = useState<AuthorActorSummary | null>(
    null,
  );
  const [scoringConfig, setScoringConfig] =
    useState<EditorialScoringConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [activeSlide, setActiveSlide] = useState(0);

  const [textSizeOpen, setTextSizeOpen] = useState(false);
  const [textScale, setTextScale] = useState<number>(DEFAULT_TEXT_SCALE);
  const [favorited, setFavorited] = useState(false);

  const [sharing, setSharing] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  useEffect(() => {
    setTextScale(loadReaderTextScale());
  }, []);

  useEffect(() => {
    if (!item) return;
    setFavorited(isNewsFavorited(item.id, membership?.memberAddress));
  }, [item, membership?.memberAddress]);

  const handleChangeTextScale = (next: number) => {
    const saved = saveReaderTextScale(next);
    setTextScale(saved);
  };

  const handleToggleFavorite = () => {
    if (!item) return;
    const res = toggleFavoriteNews(item, membership?.memberAddress);
    setFavorited(res.favorited);
  };

  const loadNews = useCallback(async () => {
    setLoading(true);
    setNotFound(false);
    try {
      const qs = new URLSearchParams();
      if (membership?.location.countryCode) {
        qs.set("country", membership.location.countryCode);
      }
      if (membership?.location.regionCode) {
        qs.set("region", membership.location.regionCode);
      }
      if (membership?.location.departmentCode) {
        qs.set("department", membership.location.departmentCode);
      }
      const queryStr = qs.toString() ? `?${qs.toString()}` : "";
      const res = await fetch(
        `/api/news/${encodeURIComponent(newsId)}${queryStr}`,
        { cache: "no-store" },
      );
      if (res.status === 404) {
        setNotFound(true);
        setItem(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        item?: NewsItem;
        authorActor?: AuthorActorSummary | null;
        scoringConfig?: EditorialScoringConfig;
      };
      if (data.item) {
        setItem(data.item);
        setAuthorActor(data.authorActor ?? null);
        setScoringConfig(data.scoringConfig ?? null);
        setActiveSlide(0);
        if (carouselRef.current) {
          carouselRef.current.scrollLeft = 0;
        }
      }
    } catch {
      // Keep graceful state
    } finally {
      setLoading(false);
    }
  }, [
    newsId,
    membership?.location.countryCode,
    membership?.location.regionCode,
    membership?.location.departmentCode,
  ]);

  useEffect(() => {
    void loadNews();
  }, [loadNews]);

  const gallery = useMemo(() => (item ? getNewsGallery(item) : []), [item]);
  const currentSlide = gallery[activeSlide] ?? gallery[0];

  const handleCarouselScroll = () => {
    const el = carouselRef.current;
    if (!el || el.clientWidth <= 0) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx >= 0 && idx < gallery.length && idx !== activeSlide) {
      setActiveSlide(idx);
    }
  };

  const scrollToSlide = (idx: number) => {
    const el = carouselRef.current;
    if (!el) return;
    el.scrollTo({ left: idx * el.clientWidth, behavior: "smooth" });
    setActiveSlide(idx);
  };

  const paragraphs = useMemo(() => {
    const raw = (item?.content ?? "").trim();
    if (!raw) return [];
    return raw
      .split(/\n\s*\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
  }, [item?.content]);

  const memberAddrLower = membership?.memberAddress?.toLowerCase() ?? "";
  const alreadyShared = Boolean(
    memberAddrLower &&
      (item?.sharedBy ?? []).some(
        (addr) => addr.toLowerCase() === memberAddrLower,
      ),
  );

  const handleShare = async () => {
    if (!item) return;
    setSharing(true);
    setShareFeedback(null);

    const shareUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}/news/${encodeURIComponent(item.id)}`
        : "";
    const shareText = `${item.title} — ${item.authorName} (${item.locationLabel})\n${item.summary}`;

    let shareAborted = false;
    try {
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function"
      ) {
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
          .catch(() => {});
      }

      if (shareAborted) return;

      if (!membership) {
        setShareFeedback(t("dapp.newsDetail.linkCopiedGuest"));
        return;
      }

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
          subIrcDelta?: number;
        };
        if (data.item) setItem(data.item);

        if (data.newlyCredited) {
          let onChainTxHash: string | undefined;
          if (
            publicClient &&
            session &&
            membership.mode === "onchain" &&
            session.authMethod !== "metamask" &&
            AA_CONFIG.isConfigured
          ) {
            try {
              const aaIdentifier = `${session.authMethod}:${session.email || session.address}`;
              const { smartAccountAddress } =
                await resolveRealSmartAccountAddress(publicClient, aaIdentifier);
              let cardId = BigInt(membership.cardId || "0");
              try {
                const liveCard = await publicClient.readContract({
                  address: CONTRACT_ADDRESSES.MembershipCard,
                  abi: MEMBERSHIP_CARD_ABI,
                  functionName: "cardOf",
                  args: [smartAccountAddress],
                });
                if (liveCard > 0n) cardId = liveCard;
              } catch {
                // Keep stored cardId
              }
              const countryCode = (
                item.countryCode ||
                membership.location.countryCode ||
                "FR"
              ).toUpperCase();
              const subdivisionCode = (
                item.departmentCode ||
                membership.location.departmentCode ||
                "30"
              ).toUpperCase();
              const regionCode =
                item.regionCode ||
                membership.location.regionCode ||
                resolveRegionCode(countryCode, subdivisionCode);
              const venue: Address =
                item.authorAddress && isAddress(item.authorAddress)
                  ? item.authorAddress
                  : zeroAddress;
              const request = {
                member: smartAccountAddress,
                cardId,
                serviceId: 2n,
                venue,
                location: {
                  countryCode: encodeCountryCode(countryCode),
                  regionCode: encodeRegionCode(regionCode),
                  subdivisionCode: encodeSubdivisionCode(subdivisionCode),
                },
                nonce: BigInt(
                  keccak256(toBytes(`alize:news-share:${item.id.trim()}`)),
                ),
                deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
              };
              const owner = deriveAASessionOwner(aaIdentifier);
              const sig = await owner.signTypedData({
                domain: {
                  name: "AlizeActionValidator",
                  version: "1",
                  chainId: activeChainId,
                  verifyingContract: CONTRACT_ADDRESSES.ActionValidator,
                },
                types: ACTION_VALIDATOR_TYPES,
                primaryType: "AccessRequest",
                message: request,
              });
              const newsKey = keccak256(toBytes(item.id.trim()));
              const callData = encodeFunctionData({
                abi: ACTION_VALIDATOR_ABI,
                functionName: "validateNewsAction",
                args: [request, sig, newsKey],
              });
              const aaRes = await sendSponsoredAlizeUserOp({
                publicClient,
                chainId: activeChainId,
                identifier: aaIdentifier,
                target: CONTRACT_ADDRESSES.ActionValidator,
                data: callData,
                callGasLimit: 1_800_000n,
              });
              onChainTxHash = aaRes.txHash;
            } catch {
              // Keep off-chain IRC credit
            }
          }

          const subDeltaStr = (data.subIrcDelta ?? 0)
            .toFixed(1)
            .replace(".", ",");
          setShareFeedback(
            onChainTxHash
              ? t("dapp.newsDetail.shareSuccessOnChain", {
                  subDelta: subDeltaStr,
                })
              : t("dapp.newsDetail.shareSuccess", {
                  subDelta: subDeltaStr,
                }),
          );
        } else {
          setShareFeedback(t("dapp.ecosystem.news.sharedAlreadyCredited"));
        }
      }
    } finally {
      setSharing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-white text-sm text-neutral-500 dark:bg-neutral-950 dark:text-neutral-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#00A4EB]" />
        {t("common.loading")}
      </div>
    );
  }

  if (notFound || !item) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-white px-6 text-center dark:bg-neutral-950">
        <Megaphone className="h-10 w-10 text-neutral-400" />
        <h1 className="mt-4 text-lg font-bold text-neutral-950 dark:text-white">
          {t("dapp.newsDetail.notFoundTitle")}
        </h1>
        <p className="mt-1 max-w-sm text-xs text-neutral-500 dark:text-neutral-400">
          {t("dapp.newsDetail.notFoundDesc")}
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex items-center gap-2 rounded-full bg-neutral-950 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-neutral-800 dark:bg-[#14C0EB] dark:text-black"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{t("dapp.newsDetail.backToAlize")}</span>
        </Link>
      </div>
    );
  }

  const subIrcDisplay = (item.newsIrcScore ?? 0).toFixed(1);
  const breakdown = item.newsIrcBreakdown;

  const territoryLine = [
    authorActor?.regionName?.trim(),
    item.locationLabel?.trim(),
  ]
    .filter(Boolean)
    .join(" - ")
    .toUpperCase();

  const hasPracticalInfo = Boolean(
    item.practicalInfo?.venueAddress?.trim() ||
      item.practicalInfo?.openingHours?.trim() ||
      item.practicalInfo?.admission?.trim(),
  );

  const sliderProgressPct =
    ((textScale - MIN_TEXT_SCALE) / (MAX_TEXT_SCALE - MIN_TEXT_SCALE)) * 100;

  return (
    <div className="min-h-dvh bg-white text-neutral-950 dark:bg-neutral-950 dark:text-neutral-50">
      {/* Minimalist Sticky Top Header: Back + AA (text size) + Bookmark (favorites) + Share */}
      <header className="sticky top-0 z-30 border-b border-neutral-100 bg-white/95 backdrop-blur-md dark:border-neutral-800 dark:bg-neutral-950/95">
        <div className="mx-auto flex h-13 max-w-4xl items-center justify-between gap-3 px-3 sm:px-6">
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined" && window.history.length > 1) {
                router.back();
              } else {
                router.push("/");
              }
            }}
            aria-label={t("common.back")}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 transition hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-neutral-800"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={2.2} />
          </button>

          <div className="flex items-center gap-1">
            {/* Text size toggle (AA) */}
            <button
              type="button"
              onClick={() => setTextSizeOpen((prev) => !prev)}
              aria-label={t("dapp.newsDetail.textSizeLabel")}
              aria-expanded={textSizeOpen}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 transition dark:text-neutral-100"
            >
              <TextSizeHeaderIcon />
            </button>

            {/* Favorites bookmark toggle */}
            <button
              type="button"
              onClick={handleToggleFavorite}
              aria-label={
                favorited
                  ? t("dapp.newsDetail.removeFavorite")
                  : t("dapp.newsDetail.addFavorite")
              }
              aria-pressed={favorited}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 transition hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-neutral-800"
            >
              <Bookmark
                className={`h-5 w-5 transition ${
                  favorited
                    ? "fill-[#00A4EB] text-[#00A4EB] dark:fill-[#14C0EB] dark:text-[#14C0EB]"
                    : ""
                }`}
                strokeWidth={1.9}
              />
            </button>

            {/* Share button */}
            <button
              type="button"
              disabled={sharing}
              onClick={() => void handleShare()}
              aria-label={
                alreadyShared
                  ? t("dapp.ecosystem.news.sharedBtn")
                  : t("dapp.ecosystem.news.shareBtn")
              }
              className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition disabled:opacity-50 ${
                alreadyShared
                  ? "text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                  : "text-neutral-900 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-neutral-800"
              }`}
            >
              {sharing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : alreadyShared ? (
                <Check className="h-5 w-5" strokeWidth={2.2} />
              ) : (
                <Share2 className="h-5 w-5" strokeWidth={1.9} />
              )}
            </button>
          </div>
        </div>

        {/* Text size adjuster bar (theme-adaptive, matching reference slider) */}
        {textSizeOpen && (
          <div className="border-t border-neutral-100 bg-white dark:border-neutral-800 dark:bg-neutral-950">
            <div className="mx-auto flex max-w-4xl items-center gap-4 px-5 py-3.5 sm:px-8">
              <button
                type="button"
                onClick={() => handleChangeTextScale(textScale - 0.1)}
                aria-label={t("dapp.newsDetail.decreaseTextSize")}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-serif text-[15px] font-medium text-neutral-800 transition hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                A
              </button>

              <div className="relative flex flex-1 items-center">
                {/* Visual track */}
                <div className="pointer-events-none relative h-[3px] w-full rounded-full bg-neutral-200 dark:bg-neutral-700">
                  <div
                    className="h-full rounded-full bg-[#00A4EB] dark:bg-[#14C0EB]"
                    style={{ width: `${sliderProgressPct}%` }}
                  />
                  <div
                    className="absolute top-1/2 h-4.5 w-4.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#00A4EB] shadow-xs dark:bg-[#14C0EB]"
                    style={{ left: `${sliderProgressPct}%` }}
                  />
                </div>
                {/* Native accessible range overlay */}
                <input
                  type="range"
                  min={MIN_TEXT_SCALE}
                  max={MAX_TEXT_SCALE}
                  step={0.05}
                  value={textScale}
                  onChange={(e) =>
                    handleChangeTextScale(Number(e.target.value))
                  }
                  aria-label={t("dapp.newsDetail.textSizeLabel")}
                  className="absolute inset-0 h-8 w-full cursor-pointer opacity-0"
                />
              </div>

              <button
                type="button"
                onClick={() => handleChangeTextScale(textScale + 0.1)}
                aria-label={t("dapp.newsDetail.increaseTextSize")}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-serif text-[24px] font-medium text-neutral-900 transition hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-neutral-800"
              >
                A
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-4xl pb-28 sm:px-6 sm:pt-5">
        {/* Finger-swipeable horizontal Media Carousel — panoramic 20/9 (-1/5 height vs 16/9) */}
        <section
          className="relative w-full overflow-hidden bg-neutral-100 dark:bg-neutral-900 sm:rounded-2xl"
          style={{ aspectRatio: "20 / 9" }}
        >
          {gallery.length > 0 ? (
            <div
              ref={carouselRef}
              onScroll={handleCarouselScroll}
              className="no-scrollbar absolute inset-0 flex h-full w-full snap-x snap-mandatory overflow-x-auto scroll-smooth"
              style={{ WebkitOverflowScrolling: "touch" }}
            >
              {gallery.map((img, idx) => (
                <div
                  key={`${img.url}-${idx}`}
                  className="relative h-full w-full shrink-0 snap-center bg-neutral-100 dark:bg-neutral-800"
                >
                  <img
                    src={img.url}
                    alt={img.alt || item.title}
                    draggable={false}
                    className="absolute inset-0 h-full w-full select-none object-cover"
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="absolute inset-0 flex h-full w-full items-center justify-center bg-gradient-to-br from-neutral-900 to-neutral-700 text-white/75">
              <Megaphone className="h-12 w-12" strokeWidth={1.5} />
            </div>
          )}

          {/* Bottom-center pagination dots overlaid on carousel */}
          {gallery.length > 1 && (
            <div className="absolute right-0 bottom-3 left-0 flex items-center justify-center gap-1.5">
              {gallery.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => scrollToSlide(idx)}
                  aria-label={`Slide ${idx + 1}`}
                  className={`h-2 w-2 rounded-full transition ${
                    idx === activeSlide
                      ? "bg-white shadow-xs"
                      : "bg-white/45 hover:bg-white/75"
                  }`}
                />
              ))}
            </div>
          )}
        </section>

        {currentSlide?.caption && (
          <p className="px-5 pt-2 text-[11.5px] italic text-neutral-500 dark:text-neutral-400 sm:px-1">
            {currentSlide.caption}
          </p>
        )}

        {/* Share feedback toast */}
        {shareFeedback && (
          <div className="mx-5 mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300 sm:mx-0">
            {shareFeedback}
          </div>
        )}

        {/* Main 2-column layout on desktop, editorial flow on mobile */}
        <div className="mt-5 grid gap-8 px-5 sm:px-0 lg:grid-cols-3">
          {/* Left column: Minimalist editorial article matching reference image */}
          <article className="space-y-3.5 lg:col-span-2">
            <div className="space-y-1">
              {territoryLine && (
                <div className="text-[11px] font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
                  {territoryLine}
                </div>
              )}

              <h1
                className="leading-[1.18] font-extrabold tracking-tight text-neutral-950 dark:text-white"
                style={{ fontSize: `${Math.round(26 * textScale)}px` }}
              >
                {item.title}
              </h1>
            </div>

            {/* Chapô / Summary */}
            <p
              className="leading-[1.42] font-normal text-neutral-800 dark:text-neutral-200"
              style={{ fontSize: `${Math.round(15.5 * textScale)}px` }}
            >
              {item.summary}
            </p>

            {/* Subtle Date | Author line + Long multi-paragraph plain body text */}
            <div className="space-y-4 pt-[10px]">
              <div className="text-[12.5px] leading-snug text-neutral-400 dark:text-neutral-500">
                <span>
                  {formatNewsDateRange(item.startDate, item.endDate, locale)}
                </span>
                <span className="mx-2">|</span>
                <span>
                  {item.authorName}
                  {item.authorSigle ? ` (${item.authorSigle})` : ""}
                </span>
              </div>

              {paragraphs.length > 0 && (
                <div
                  className="space-y-3 leading-[1.45] text-neutral-800 dark:text-neutral-200"
                  style={{ fontSize: `${Math.round(15 * textScale)}px` }}
                >
                  {paragraphs.map((paragraph, idx) => (
                    <p key={idx} className="whitespace-pre-line">
                      {paragraph}
                    </p>
                  ))}
                </div>
              )}
            </div>

            {/* Practical info: plain text without box, without icons, without external link button */}
            {hasPracticalInfo && (
              <div
                className="space-y-1 pt-3 leading-[1.42] text-neutral-700 dark:text-neutral-300"
                style={{ fontSize: `${Math.round(14 * textScale)}px` }}
              >
                <h2 className="font-bold text-neutral-950 dark:text-white">
                  {t("dapp.newsDetail.practicalInfoTitle")}
                </h2>
                {item.practicalInfo?.venueAddress?.trim() && (
                  <p>
                    <span className="font-semibold text-neutral-900 dark:text-white">
                      {t("dapp.newsDetail.addressLabel")} :{" "}
                    </span>
                    {item.practicalInfo.venueAddress}
                  </p>
                )}
                {item.practicalInfo?.openingHours?.trim() && (
                  <p>
                    <span className="font-semibold text-neutral-900 dark:text-white">
                      {t("dapp.newsDetail.hoursLabel")} :{" "}
                    </span>
                    {item.practicalInfo.openingHours}
                  </p>
                )}
                {item.practicalInfo?.admission?.trim() && (
                  <p>
                    <span className="font-semibold text-neutral-900 dark:text-white">
                      {t("dapp.newsDetail.admissionLabel")} :{" "}
                    </span>
                    {item.practicalInfo.admission}
                  </p>
                )}
              </div>
            )}
          </article>

          {/* Right sidebar: IRC ACTU white shadowed card (no QR code block) */}
          <aside className="space-y-5">
            <div className="space-y-4 rounded-2xl border border-neutral-100 bg-white p-5 text-neutral-950 shadow-[0_6px_24px_rgba(0,0,0,0.07)] dark:border-neutral-800 dark:bg-neutral-900 dark:text-white dark:shadow-none">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold tracking-wide text-neutral-950 uppercase dark:text-white">
                  {t("dapp.newsDetail.subIrcTitle")}
                </span>
                <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10px] font-semibold text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                  DAO v
                  {scoringConfig?.configVersion ?? item.scoringConfigVersion ?? 1}
                </span>
              </div>

              <div className="text-4xl font-bold tracking-tight tabular-nums text-neutral-950 dark:text-white">
                {subIrcDisplay}
              </div>

              {/* Progress bar */}
              <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <div
                  className="h-full rounded-full bg-[#00A4EB] transition-all duration-300 dark:bg-[#14C0EB]"
                  style={{
                    width: `${Math.min(100, Math.max(2, item.newsIrcScore ?? 0))}%`,
                  }}
                />
              </div>

              {/* Usage breakdown */}
              <div className="space-y-2 border-t border-neutral-100 pt-3 text-xs dark:border-neutral-800">
                <div className="flex items-center justify-between text-neutral-600 dark:text-neutral-300">
                  <span className="inline-flex items-center gap-1.5">
                    <ScanLine className="h-3.5 w-3.5 text-[#00A4EB] dark:text-[#14C0EB]" />
                    <span>{t("dapp.newsDetail.verifiedScans")}</span>
                  </span>
                  <span className="font-semibold tabular-nums text-neutral-950 dark:text-white">
                    {breakdown?.scanCount ?? item.scanCount ?? 0}
                  </span>
                </div>
                <div className="flex items-center justify-between text-neutral-600 dark:text-neutral-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Share2 className="h-3.5 w-3.5 text-[#00A4EB] dark:text-[#14C0EB]" />
                    <span>{t("dapp.newsDetail.verifiedShares")}</span>
                  </span>
                  <span className="font-semibold tabular-nums text-neutral-950 dark:text-white">
                    {breakdown?.shareCount ?? item.shareCount ?? 0}
                  </span>
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                {t("dapp.newsDetail.latentMultiplierHint")}
              </p>

              {/* Validation & on-chain anchor badges */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2.5 py-1 text-[10px] font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
                  <ShieldCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    {item.needsReview
                      ? t("dapp.home.news.statusUnvalidated")
                      : t("dapp.home.news.statusValidated")}
                  </span>
                </span>
                {item.onChainRecorded && item.onChainTxHash && (
                  <span className="rounded-full bg-[#00A4EB]/10 px-2.5 py-1 font-mono text-[10px] text-[#00A4EB] dark:bg-[#14C0EB]/15 dark:text-[#14C0EB]">
                    tx {item.onChainTxHash.slice(0, 8)}…
                    {item.onChainTxHash.slice(-4)}
                  </span>
                )}
              </div>

              {!membership && (
                <Link
                  href="/"
                  className="mt-2 inline-flex w-full items-center justify-center rounded-xl bg-neutral-950 py-2.5 text-xs font-semibold text-white transition hover:bg-neutral-800 dark:bg-[#14C0EB] dark:text-black"
                >
                  {t("dapp.newsDetail.joinAlizeCta")}
                </Link>
              )}
            </div>
          </aside>
        </div>
      </main>

      {/* Bottom Navigation Bar matching DAppShell */}
      <nav
        aria-label="Navigation principale"
        className="fixed right-0 bottom-0 left-0 z-30 border-t border-neutral-100 bg-white px-2 pt-2 pb-4 text-neutral-900 shadow-[0_-4px_18px_rgba(0,0,0,0.05)] transition-colors duration-200 dark:border-neutral-800 dark:bg-black dark:text-white dark:shadow-none"
      >
        <div className="mx-auto grid max-w-4xl grid-cols-5 items-end">
          <Link
            href="/?tab=home"
            className="flex flex-col items-center gap-1 py-1 text-[11px] font-medium text-[#00A4EB] transition dark:text-[#14C0EB]"
          >
            <Home className="h-5 w-5" strokeWidth={1.8} />
            <span>{t("dapp.nav.home")}</span>
          </Link>

          <Link
            href="/?tab=ecosystem"
            className="flex flex-col items-center gap-1 py-1 text-[11px] font-medium text-neutral-500 transition hover:text-neutral-900 dark:text-neutral-200 dark:hover:text-white"
          >
            <Orbit className="h-5 w-5" strokeWidth={1.8} />
            <span>{t("dapp.nav.ecosystem")}</span>
          </Link>

          <Link
            href="/?tab=qr"
            className="flex flex-col items-center gap-1 text-[11px] font-medium"
          >
            <span className="-mt-8 flex h-14 w-14 items-center justify-center rounded-full bg-[#00A4EB] text-white shadow-[0_6px_18px_rgba(0,164,235,0.3)] transition active:scale-95 dark:bg-[#14C0EB] dark:text-black dark:shadow-[0_6px_18px_rgba(0,0,0,0.28)]">
              <QrCode className="h-7 w-7" strokeWidth={2} />
            </span>
            <span className="text-neutral-500 dark:text-neutral-200">
              {t("dapp.nav.ircIce")}
            </span>
          </Link>

          <Link
            href="/?tab=activity"
            className="flex flex-col items-center gap-1 py-1 text-[11px] font-medium text-neutral-500 transition hover:text-neutral-900 dark:text-neutral-200 dark:hover:text-white"
          >
            <Newspaper className="h-5 w-5" strokeWidth={1.8} />
            <span>{t("dapp.nav.activity")}</span>
          </Link>

          <Link
            href="/?tab=account"
            className="flex flex-col items-center gap-1 py-1 text-[11px] font-medium text-neutral-500 transition hover:text-neutral-900 dark:text-neutral-200 dark:hover:text-white"
          >
            <User className="h-5 w-5" strokeWidth={1.8} />
            <span>{t("dapp.nav.account")}</span>
          </Link>
        </div>
      </nav>
    </div>
  );
}
