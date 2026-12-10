"use client";

import { ChevronLeft, Pencil, Search } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { SelectedLocation } from "@/lib/geo";

interface TerritorialHeaderProps {
  onBack: () => void;
  title?: string;
  location: SelectedLocation;
  nearbyVenuesCount: number;
  editable?: boolean;
  onEditLocation?: () => void;
}

export function TerritorialHeader({
  onBack,
  title,
  location,
  nearbyVenuesCount,
  editable = false,
  onEditLocation,
}: TerritorialHeaderProps) {
  const { t } = useI18n();
  const resolvedTitle = title ?? t("common.back");
  const venueLabel =
    nearbyVenuesCount > 1
      ? t("header.venuePlural", { count: nearbyVenuesCount })
      : t("header.venueSingular", { count: nearbyVenuesCount });

  return (
    <div className="shrink-0 bg-white dark:bg-neutral-950">
      <div className="relative flex h-12 items-center justify-center border-b border-neutral-100 px-4 dark:border-neutral-800">
        <button
          type="button"
          onClick={onBack}
          aria-label={t("common.back")}
          className="absolute left-3 flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 transition hover:bg-neutral-100 active:scale-95 dark:text-white dark:hover:bg-neutral-800"
        >
          <ChevronLeft className="h-5 w-5" strokeWidth={2.2} />
        </button>
        <span className="text-[15px] font-semibold text-neutral-950 dark:text-white">
          {resolvedTitle}
        </span>
      </div>

      <div className="px-4 pt-3 pb-2">
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-neutral-100/90 px-4 py-3 dark:bg-neutral-900">
          <div className="flex min-w-0 items-center gap-3">
            <Search
              className="h-5 w-5 shrink-0 text-neutral-800 dark:text-neutral-200"
              strokeWidth={1.8}
            />
            <div className="min-w-0">
              <div className="truncate text-[14px] leading-snug">
                <span className="font-semibold text-neutral-950 dark:text-white">
                  {location.communeName || location.departmentName}
                </span>{" "}
                <span className="text-neutral-500 dark:text-neutral-400">
                  {location.postalCode || location.departmentCode}
                </span>
              </div>
              <div className="truncate text-[13px] leading-snug text-neutral-500 dark:text-neutral-400">
                {t("header.nearby")} •{" "}
                <span className="font-medium text-[#00A4EB] dark:text-[#14C0EB]">
                  {venueLabel}
                </span>
              </div>
            </div>
          </div>

          {editable && onEditLocation && (
            <button
              type="button"
              onClick={onEditLocation}
              aria-label="Modifier la localisation"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-700 transition hover:bg-neutral-200/80 dark:text-neutral-300 dark:hover:bg-neutral-800"
            >
              <Pencil className="h-4 w-4" strokeWidth={1.8} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function AlizeWordmark() {
  return (
    <div className="flex items-baseline justify-center gap-1.5 select-none">
      <span className="text-[28px] font-bold tracking-tight text-neutral-950 dark:text-white">
        Alize
      </span>
      <span className="text-[20px] font-light tracking-wide text-neutral-700 dark:text-neutral-300">
        ALZE
      </span>
    </div>
  );
}
