"use client";

import { ChevronDown, ChevronLeft } from "lucide-react";
import { useReadContract } from "wagmi";
import { useI18n } from "@/i18n/I18nProvider";
import { CONTRACT_ADDRESSES, MEMBERSHIP_REGISTRY_ABI } from "@/lib/contracts";
import { encodeCountryCode, SUPPORTED_COUNTRIES } from "@/lib/geo";
import { activeChainId } from "@/lib/wagmi";
import { AlizeWordmark } from "./TerritorialHeader";

interface CountryStepProps {
  countryCode: string;
  onChangeCountry: (code: string) => void;
  onBack?: () => void;
  onContinue: () => void;
}

export function CountryStep({
  countryCode,
  onChangeCountry,
  onBack,
  onContinue,
}: CountryStepProps) {
  const { t } = useI18n();
  const encodedCountry = encodeCountryCode(countryCode);

  const { data: onChainSupported } = useReadContract({
    chainId: activeChainId,
    address: CONTRACT_ADDRESSES.MembershipRegistry,
    abi: MEMBERSHIP_REGISTRY_ABI,
    functionName: "supportedCountries",
    args: [encodedCountry],
  });

  const isUnsupportedOnChain = onChainSupported === false;

  return (
    <div className="flex flex-1 flex-col justify-between px-6 pt-5 pb-10">
      <div className="flex flex-col">
        <div className="mb-8 flex h-8 items-center">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-1 rounded-full py-1 pr-3 text-sm font-medium text-neutral-600 transition hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
              {t("common.back")}
            </button>
          )}
        </div>

        <div className="mb-12">
          <AlizeWordmark />
        </div>

        <div className="mb-6 text-center">
          <h1 className="text-[19px] font-bold tracking-tight text-neutral-950 dark:text-white">
            {t("country.title")}
          </h1>
          <p className="mt-1.5 text-[14px] text-neutral-700 dark:text-neutral-300">
            {t("country.subtitle")}
          </p>
        </div>

        <div className="relative">
          <select
            aria-label={t("country.subtitle")}
            value={countryCode}
            onChange={(e) => onChangeCountry(e.target.value)}
            className="w-full appearance-none rounded-xl border border-neutral-200 bg-white px-4 py-3.5 pr-10 text-[15px] text-neutral-800 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition outline-none focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white dark:focus:border-white"
          >
            {SUPPORTED_COUNTRIES.map((country) => (
              <option key={country.code} value={country.code}>
                {country.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-neutral-500" />
        </div>

        {isUnsupportedOnChain && (
          <p className="mt-2 text-xs text-red-600 dark:text-red-400">
            {t("country.unsupported")}
          </p>
        )}

        <button
          type="button"
          onClick={onContinue}
          disabled={isUnsupportedOnChain}
          className="mt-4 w-full rounded-xl bg-black py-3.5 text-[15px] font-medium text-white transition hover:bg-neutral-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-neutral-300 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
        >
          {t("common.continue")}
        </button>

        <p className="mt-10 px-1 text-[13px] leading-relaxed text-neutral-600 dark:text-neutral-400">
          {t("country.helper")}
        </p>
      </div>

      <div className="pt-4 text-center text-[11px] text-neutral-400">
        {t("country.stepLabel")}
      </div>
    </div>
  );
}
