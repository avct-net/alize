"use client";

import { useI18n } from "@/i18n/I18nProvider";
import type { SelectedLocation } from "@/lib/geo";
import { MEMBER_TYPES, type MemberTypeId } from "@/lib/memberTypes";
import { TerritorialHeader } from "./TerritorialHeader";

interface ProfileTypeStepProps {
  location: SelectedLocation;
  nearbyVenuesCount: number;
  selectedMemberType: MemberTypeId | null;
  onSelectMemberType: (type: MemberTypeId) => void;
  onBack: () => void;
  onContinue: () => void;
}

function renderHighlightedDescription(text: string) {
  const parts = text.split(/(\(IRC\)|\(ICE\)|\bIRC\b|\bICE\b)/g);
  return parts.map((part, idx) =>
    /^(\(IRC\)|\(ICE\)|IRC|ICE)$/.test(part) ? (
      <strong key={idx} className="font-bold">
        {part}
      </strong>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

export function ProfileTypeStep({
  location,
  nearbyVenuesCount,
  selectedMemberType,
  onSelectMemberType,
  onBack,
  onContinue,
}: ProfileTypeStepProps) {
  const { t } = useI18n();
  const isOddCount = MEMBER_TYPES.length % 2 === 1;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <TerritorialHeader
        onBack={onBack}
        title={t("profile.headerTitle")}
        location={location}
        nearbyVenuesCount={nearbyVenuesCount}
      />

      <div className="shrink-0 px-5 pt-4 pb-3">
        <h1 className="text-[16px] font-bold leading-snug tracking-tight text-neutral-950 dark:text-white">
          {t("profile.question")}
        </h1>
      </div>

      {/* ONLY this 2-column grid scrolls */}
      <div className="alize-scroll min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-5">
        <div className="grid grid-cols-2 gap-3.5">
          {MEMBER_TYPES.map((item, idx) => {
            const isSelected = selectedMemberType === item.id;
            const isLastOdd = isOddCount && idx === MEMBER_TYPES.length - 1;
            const category = t(`memberTypes.${item.key}.category`);
            const title = t(`memberTypes.${item.key}.title`);
            const description = t(`memberTypes.${item.key}.description`);

            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectMemberType(item.id)}
                className={`grid min-h-[112px] w-full items-center rounded-2xl px-3.5 py-4 text-center transition-all duration-300 ease-in-out active:scale-[0.98] ${
                  isLastOdd ? "col-span-2" : ""
                } ${
                  isSelected
                    ? "border border-black bg-black text-white shadow-[0_8px_24px_rgba(0,0,0,0.18)] dark:border-white dark:bg-white dark:text-black"
                    : "border border-neutral-100/90 bg-white text-neutral-950 shadow-[0_6px_24px_rgba(0,0,0,0.07)] hover:shadow-[0_8px_28px_rgba(0,0,0,0.11)] dark:border-neutral-800 dark:bg-neutral-900 dark:text-white dark:shadow-none"
                }`}
              >
                {/* Unselected face */}
                <div
                  aria-hidden={isSelected}
                  className={`col-start-1 row-start-1 flex flex-col items-center justify-center transition-opacity duration-300 ease-in-out ${
                    isSelected ? "pointer-events-none opacity-0" : "opacity-100"
                  }`}
                >
                  <div className="text-[13px] font-normal text-neutral-800 dark:text-neutral-300">
                    {category}
                  </div>
                  <div className="mt-1 text-[19px] font-bold leading-[1.15] tracking-tight text-neutral-950 dark:text-white">
                    {title}
                  </div>
                </div>

                {/* Selected face */}
                <div
                  aria-hidden={!isSelected}
                  className={`col-start-1 row-start-1 flex items-center justify-center transition-opacity duration-300 ease-in-out ${
                    isSelected ? "opacity-100" : "pointer-events-none opacity-0"
                  }`}
                >
                  <p className="text-[13px] leading-snug font-normal text-neutral-100 dark:text-neutral-900">
                    {renderHighlightedDescription(description)}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Fixed bottom CTA */}
      <div className="shrink-0 border-t border-neutral-100 bg-white px-5 pt-3 pb-6 dark:border-neutral-800 dark:bg-neutral-950">
        <button
          type="button"
          onClick={onContinue}
          disabled={selectedMemberType === null}
          className="w-full rounded-xl bg-black py-3.5 text-[15px] font-medium text-white transition hover:bg-neutral-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-neutral-300 dark:bg-white dark:text-black dark:hover:bg-neutral-200 dark:disabled:bg-neutral-800 dark:disabled:text-neutral-500"
        >
          {t("common.continue")}
        </button>
      </div>
    </div>
  );
}
