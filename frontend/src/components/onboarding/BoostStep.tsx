"use client";

import { useState } from "react";
import { Check, ChevronLeft, ChevronRight, MapPin, Star } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { PublicActorRecord } from "@/lib/actors";
import type { SelectedLocation } from "@/lib/geo";
import { generateSimulatedRating } from "@/lib/rating";
import { TerritorialHeader } from "./TerritorialHeader";

export interface EnrichedActor extends PublicActorRecord {
  distanceKm: number | null;
  sameDepartment: boolean;
  sameCountry: boolean;
}

interface BoostStepProps {
  location: SelectedLocation;
  actors: EnrichedActor[];
  otherActors: EnrichedActor[];
  nearbyVenuesCount: number;
  loadingActors: boolean;
  selectedBoostBeneficiary: EnrichedActor | null;
  donationShareBps: number;
  onSelectBoostBeneficiary: (actor: EnrichedActor | null) => void;
  onChangeDonationShareBps: (bps: number) => void;
  onEditLocation?: () => void;
  onBack: () => void;
  onContinue: () => void;
}

const DONATION_SHARE_OPTIONS = [0, 2500, 5000, 10000] as const;

function ActorCarouselCard({
  actor,
  isSelected,
  donationShareBps,
  onToggleSelect,
  onChangeDonationShareBps,
}: {
  actor: EnrichedActor;
  isSelected: boolean;
  donationShareBps: number;
  onToggleSelect: () => void;
  onChangeDonationShareBps: (bps: number) => void;
}) {
  const { t } = useI18n();
  const [slideIdx, setSlideIdx] = useState(0);
  const images =
    actor.images && actor.images.length > 0
      ? actor.images
      : ["/venues/cacn-1.svg"];
  const { rating, votes } = generateSimulatedRating(`${actor.id}-${actor.name}`);

  const prevSlide = () =>
    setSlideIdx((i) => (i === 0 ? images.length - 1 : i - 1));
  const nextSlide = () =>
    setSlideIdx((i) => (i === images.length - 1 ? 0 : i + 1));

  return (
    <div
      className={`rounded-2xl border p-3 transition-colors duration-300 ${
        isSelected
          ? "border-black bg-neutral-50/70 shadow-sm dark:border-white dark:bg-neutral-900"
          : "border-neutral-100 bg-white dark:border-neutral-800 dark:bg-neutral-900/60"
      }`}
    >
      {/* Image carousel */}
      <div className="group relative aspect-[16/9] w-full overflow-hidden rounded-xl bg-neutral-100 dark:bg-neutral-800">
        <img
          src={images[slideIdx]}
          alt={`${actor.name} — photo ${slideIdx + 1}`}
          className="h-full w-full object-cover"
        />

        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={prevSlide}
              aria-label="Photo précédente"
              className="absolute top-1/2 left-2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-neutral-900 shadow-sm transition hover:bg-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={nextSlide}
              aria-label="Photo suivante"
              className="absolute top-1/2 right-2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-neutral-900 shadow-sm transition hover:bg-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            {/* Pagination dots */}
            <div className="absolute right-0 bottom-2.5 left-0 flex items-center justify-center gap-1.5">
              {images.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSlideIdx(idx)}
                  aria-label={`Photo ${idx + 1}`}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === slideIdx
                      ? "w-3 bg-white"
                      : "w-1.5 bg-white/55 hover:bg-white/80"
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Actor title & sigle */}
      <div className="mt-3 px-0.5">
        <h3 className="text-[15px] font-bold leading-snug text-neutral-950 dark:text-white">
          {actor.name}{" "}
          {actor.sigle && (
            <span className="font-normal text-neutral-400">{actor.sigle}</span>
          )}
        </h3>

        {/* Simulated Rating + Distance */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-neutral-500 dark:text-neutral-400">
          <span className="inline-flex items-center gap-1">
            <Star className="h-3.5 w-3.5 text-neutral-500" />
            <span className="font-medium text-neutral-700 dark:text-neutral-200">
              {rating.toFixed(1)}
            </span>{" "}
            ({votes} {t("boost.votes")})
          </span>

          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5 text-neutral-500" />
            {actor.distanceKm !== null
              ? `${actor.distanceKm.toFixed(1)} km`
              : actor.communeName || `Dép. ${actor.departmentCode}`}
          </span>
        </div>

        {/* Action row */}
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="truncate text-xs text-neutral-400">
            {actor.communeName} ({actor.departmentCode})
          </span>
          <button
            type="button"
            onClick={onToggleSelect}
            className={`inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-[14px] font-medium transition active:scale-95 ${
              isSelected
                ? "bg-emerald-700 text-white hover:bg-emerald-800"
                : "bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
            }`}
          >
            {isSelected && <Check className="h-4 w-4" />}
            {isSelected ? t("boost.sponsored") : t("boost.sponsorAction")}
          </button>
        </div>

        {/* Fade-in / fade-out donation share banner */}
        <div
          aria-hidden={!isSelected}
          className={`grid transition-all duration-300 ease-in-out ${
            isSelected
              ? "mt-3 grid-rows-[1fr] opacity-100"
              : "pointer-events-none mt-0 grid-rows-[0fr] opacity-0"
          }`}
        >
          <div className="overflow-hidden">
            <div className="rounded-xl border border-neutral-200 bg-white p-2.5 text-xs dark:border-neutral-700 dark:bg-neutral-950">
              <div className="flex items-center justify-between text-neutral-700 dark:text-neutral-300">
                <span className="font-medium">{t("boost.donationBanner")}</span>
                <span className="font-semibold text-neutral-950 dark:text-white">
                  {donationShareBps === 0
                    ? t("boost.zeroPercentLoan")
                    : `${donationShareBps / 100}%`}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {DONATION_SHARE_OPTIONS.map((bps) => (
                  <button
                    key={bps}
                    type="button"
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => onChangeDonationShareBps(bps)}
                    className={`rounded-lg py-1.5 text-[11px] font-medium transition ${
                      donationShareBps === bps
                        ? "bg-black text-white dark:bg-white dark:text-black"
                        : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
                    }`}
                  >
                    {bps / 100}%
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Screen 05: Le choix du Parrainage (exclusivement `collectivelyBoost`).
 */
export function BoostStep({
  location,
  actors,
  otherActors,
  nearbyVenuesCount,
  loadingActors,
  selectedBoostBeneficiary,
  donationShareBps,
  onSelectBoostBeneficiary,
  onChangeDonationShareBps,
  onBack,
  onContinue,
}: BoostStepProps) {
  const { t } = useI18n();
  const [showOtherDepartments, setShowOtherDepartments] = useState(false);

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <TerritorialHeader
        onBack={onBack}
        title={t("boost.headerTitle")}
        location={location}
        nearbyVenuesCount={nearbyVenuesCount}
      />

      <div className="shrink-0 px-5 pt-2 pb-3">
        <h1 className="text-[17px] font-bold tracking-tight text-neutral-950 dark:text-white">
          {t("boost.title")}
        </h1>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-neutral-600 dark:text-neutral-400">
          {t("boost.intro")}
        </p>
      </div>

      {/* Scrollable bottom-sheet style actor list */}
      <div className="alize-scroll min-h-0 flex-1 overflow-y-auto rounded-t-3xl border-t border-neutral-200/80 bg-white px-4 pt-3 pb-4 shadow-[0_-4px_20px_rgba(0,0,0,0.03)] dark:border-neutral-800 dark:bg-neutral-950">
        <div className="mx-auto mb-3 h-1 w-12 rounded-full bg-neutral-300 dark:bg-neutral-700" />

        {loadingActors ? (
          <div className="space-y-3 py-4">
            <div className="h-44 animate-pulse rounded-2xl bg-neutral-100 dark:bg-neutral-900" />
            <div className="h-44 animate-pulse rounded-2xl bg-neutral-100 dark:bg-neutral-900" />
          </div>
        ) : (
          <div className="space-y-4">
            {actors.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-neutral-200 p-5 text-center text-sm text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                {t("boost.emptyDepartment", {
                  dept: `${location.departmentName} (${location.departmentCode})`,
                })}
                {otherActors.length > 0 && !showOtherDepartments && (
                  <button
                    type="button"
                    onClick={() => setShowOtherDepartments(true)}
                    className="mt-3 block w-full rounded-xl border border-neutral-300 bg-white px-4 py-2 text-xs font-medium text-neutral-800 transition hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
                  >
                    {t("boost.showOtherDepts", { count: otherActors.length })}
                  </button>
                )}
              </div>
            ) : (
              actors.map((actor) => {
                const isSelected = selectedBoostBeneficiary?.id === actor.id;
                return (
                  <ActorCarouselCard
                    key={actor.id}
                    actor={actor}
                    isSelected={isSelected}
                    donationShareBps={donationShareBps}
                    onToggleSelect={() =>
                      onSelectBoostBeneficiary(isSelected ? null : actor)
                    }
                    onChangeDonationShareBps={onChangeDonationShareBps}
                  />
                );
              })
            )}

            {showOtherDepartments && otherActors.length > 0 && (
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between px-1 text-xs font-medium text-neutral-400">
                  <span>{t("boost.otherDeptsTitle")}</span>
                  <button
                    type="button"
                    onClick={() => setShowOtherDepartments(false)}
                    className="text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
                  >
                    {t("boost.hide")}
                  </button>
                </div>
                {otherActors.map((actor) => {
                  const isSelected = selectedBoostBeneficiary?.id === actor.id;
                  return (
                    <ActorCarouselCard
                      key={actor.id}
                      actor={actor}
                      isSelected={isSelected}
                      donationShareBps={donationShareBps}
                      onToggleSelect={() =>
                        onSelectBoostBeneficiary(isSelected ? null : actor)
                      }
                      onChangeDonationShareBps={onChangeDonationShareBps}
                    />
                  );
                })}
              </div>
            )}

            {actors.length > 0 &&
              otherActors.length > 0 &&
              !showOtherDepartments && (
                <button
                  type="button"
                  onClick={() => setShowOtherDepartments(true)}
                  className="w-full rounded-xl border border-neutral-200 py-2.5 text-xs font-medium text-neutral-500 transition hover:bg-neutral-50 hover:text-neutral-900 dark:border-neutral-800 dark:hover:bg-neutral-900 dark:hover:text-white"
                >
                  {t("boost.showAlsoOtherDepts", { count: otherActors.length })}
                </button>
              )}
          </div>
        )}
      </div>

      {/* Fixed bottom CTA */}
      <div className="shrink-0 border-t border-neutral-100 bg-white px-5 pt-3 pb-6 dark:border-neutral-800 dark:bg-neutral-950">
        <button
          type="button"
          onClick={onContinue}
          className="w-full rounded-xl bg-black py-3.5 text-[15px] font-medium text-white transition hover:bg-neutral-800 active:scale-[0.99] dark:bg-white dark:text-black dark:hover:bg-neutral-200"
        >
          {selectedBoostBeneficiary
            ? t("boost.continueWith", {
                name:
                  selectedBoostBeneficiary.sigle ||
                  selectedBoostBeneficiary.name,
              })
            : t("common.continue")}
        </button>
      </div>
    </div>
  );
}
