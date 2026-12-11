"use client";

import { useEffect, useMemo, useState } from "react";
import { CircleArrowRight, Flag, Loader2, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useI18n } from "@/i18n/I18nProvider";
import type { StoredMembership } from "@/lib/authAccount";
import {
  buildCampaignHighlightCards,
  type ActiveCampaignData,
  type CampaignHighlightCard,
} from "@/lib/campaignTypes";

interface ActiveCampaignSectionProps {
  membership: StoredMembership;
  onSeeAll: () => void;
}

export function ActiveCampaignSection({
  membership,
  onSeeAll,
}: ActiveCampaignSectionProps) {
  const { locale, t } = useI18n();
  const [campaign, setCampaign] = useState<ActiveCampaignData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedCard, setSelectedCard] =
    useState<CampaignHighlightCard | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch("/api/campaign", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { campaign?: ActiveCampaignData } | null) => {
        if (!cancelled && data?.campaign) {
          setCampaign(data.campaign);
        }
      })
      .catch(() => {
        // Keep graceful fallback
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const cards = useMemo(() => {
    if (!campaign) return [];
    return buildCampaignHighlightCards(campaign, {
      countryCode: membership.location.countryCode,
      regionCode: membership.location.regionCode,
      departmentCode: membership.location.departmentCode,
    });
  }, [
    campaign,
    membership.location.countryCode,
    membership.location.regionCode,
    membership.location.departmentCode,
  ]);

  return (
    <section className="space-y-3 pt-1">
      {/* Header matching RegionalNewsSection: "Campagne en cours" + "Voir tout ->" */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[18px] font-bold tracking-tight text-neutral-950 dark:text-white lg:text-[20px]">
          {t("dapp.home.activeCampaign.title")}
        </h2>
        <button
          type="button"
          onClick={onSeeAll}
          className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-[#00A4EB] transition hover:opacity-80 dark:text-[#14C0EB]"
        >
          <span>{t("dapp.home.activeCampaign.seeAll")}</span>
          <CircleArrowRight className="h-4 w-4" strokeWidth={1.8} />
        </button>
      </div>

      {/* Horizontal scrollable strip with hidden scrollbar and unclipped card shadows */}
      {loading ? (
        <div className="flex items-center justify-center py-8 text-xs text-neutral-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          {t("common.loading")}
        </div>
      ) : cards.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-200 px-4 py-6 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
          {t("dapp.home.activeCampaign.empty")}
        </div>
      ) : (
        <div className="no-scrollbar -mx-3 -mt-2 -mb-3 flex snap-x snap-mandatory gap-3.5 overflow-x-auto scroll-pl-3 px-3 pt-4 pb-6">
          {cards.map((card) => {
            const title = locale === "fr" ? card.titleFr : card.titleEn;
            const subtitle =
              locale === "fr" ? card.subtitleFr : card.subtitleEn;
            const meta = locale === "fr" ? card.metaFr : card.metaEn;

            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setSelectedCard(card)}
                className="flex w-[166px] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-neutral-100 bg-white text-left shadow-[0_6px_18px_rgba(0,0,0,0.08)] transition hover:border-neutral-200 hover:shadow-[0_8px_22px_rgba(0,0,0,0.12)] active:scale-[0.99] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none sm:w-[186px] lg:w-[204px]"
              >
                {/* Top banner image */}
                <div className="relative h-[102px] w-full shrink-0 overflow-hidden bg-neutral-100 dark:bg-neutral-800 sm:h-[114px]">
                  <img
                    src={card.imageUrl}
                    alt={title}
                    className="h-full w-full object-cover"
                  />
                </div>

                {/* Card content */}
                <div className="flex flex-1 flex-col justify-between p-3.5">
                  <div>
                    <div className="line-clamp-2 text-[13px] font-bold leading-snug text-neutral-950 dark:text-white">
                      {title}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                      {subtitle}
                    </div>
                    <div className="mt-1 truncate text-[10px] text-neutral-500 dark:text-neutral-400">
                      {meta}
                    </div>
                  </div>

                  {/* Footer: metric bottom-left + mini QR bottom-right */}
                  <div className="mt-4 flex items-end justify-between gap-2">
                    <span className="text-[15px] font-semibold tracking-tight tabular-nums text-neutral-950 dark:text-white">
                      {card.metricDisplay}
                    </span>
                    <span
                      aria-hidden="true"
                      className="inline-flex rounded bg-white p-0.5 text-neutral-950 dark:bg-white dark:text-neutral-950"
                    >
                      <QRCodeSVG
                        value={card.qrPayload}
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
      {selectedCard && campaign && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 backdrop-blur-xs sm:items-center"
          onClick={() => setSelectedCard(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl border border-neutral-100 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative h-44 w-full bg-neutral-100 dark:bg-neutral-900">
              <img
                src={selectedCard.imageUrl}
                alt={
                  locale === "fr" ? selectedCard.titleFr : selectedCard.titleEn
                }
                className="h-full w-full object-cover"
              />
              <button
                type="button"
                onClick={() => setSelectedCard(null)}
                aria-label={t("common.close")}
                className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white transition hover:bg-black"
              >
                <X className="h-4 w-4" />
              </button>
              <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-black/80 px-2.5 py-1 text-[11px] font-semibold text-white">
                <Flag className="h-3 w-3 text-[#14C0EB]" />
                {t("dapp.ecosystem.campaign.badgeActive", {
                  id: campaign.campaignId,
                })}
              </span>
            </div>

            <div className="space-y-3 p-5">
              <div>
                <h3 className="text-base font-bold leading-snug text-neutral-950 dark:text-white">
                  {locale === "fr"
                    ? selectedCard.titleFr
                    : selectedCard.titleEn}
                </h3>
                <div className="mt-1 text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  {locale === "fr"
                    ? selectedCard.subtitleFr
                    : selectedCard.subtitleEn}
                </div>
                <div className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                  {locale === "fr" ? selectedCard.metaFr : selectedCard.metaEn}
                </div>
              </div>

              <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                {locale === "fr"
                  ? selectedCard.descriptionFr
                  : selectedCard.descriptionEn}
              </p>

              <div className="flex flex-col items-center rounded-2xl border border-neutral-100 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-900">
                <div className="rounded-xl bg-white p-2.5 shadow-xs">
                  <QRCodeSVG
                    value={selectedCard.qrPayload}
                    size={136}
                    level="M"
                    bgColor="#ffffff"
                    fgColor="#0a0a0a"
                  />
                </div>
                <p className="mt-2 text-center text-[11px] text-neutral-500 dark:text-neutral-400">
                  {selectedCard.kind === "campaign_action"
                    ? t("dapp.home.activeCampaign.actionQrHint")
                    : t("dapp.home.activeCampaign.couponQrHint")}
                </p>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCard(null);
                    onSeeAll();
                  }}
                  className="flex-1 rounded-xl bg-neutral-950 py-2.5 text-xs font-semibold text-white transition hover:bg-neutral-800 dark:bg-[#14C0EB] dark:text-black"
                >
                  {t("dapp.home.activeCampaign.openInEcosystem")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
