"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Loader2, X } from "lucide-react";
import { useReadContract } from "wagmi";
import { useI18n } from "@/i18n/I18nProvider";
import { CONTRACT_ADDRESSES, MEMBERSHIP_REGISTRY_ABI } from "@/lib/contracts";
import {
  encodeCountryCode,
  encodeRegionCode,
  encodeSubdivisionCode,
  resolveRegionCode,
  searchFrenchCommunesByPostalPrefix,
  SUPPORTED_COUNTRIES,
  type CommuneSuggestion,
  type SelectedLocation,
} from "@/lib/geo";
import { activeChainId } from "@/lib/wagmi";
import { AlizeWordmark } from "./TerritorialHeader";

interface PostalCodeStepProps {
  countryCode: string;
  initialLocation: SelectedLocation | null;
  onBack: () => void;
  onSelectLocation: (loc: SelectedLocation) => void;
}

export function PostalCodeStep({
  countryCode,
  initialLocation,
  onBack,
  onSelectLocation,
}: PostalCodeStepProps) {
  const { t } = useI18n();
  const country =
    SUPPORTED_COUNTRIES.find((c) => c.code === countryCode) ??
    SUPPORTED_COUNTRIES[0];

  const hasInitialFrSelection =
    country.usesFrenchGeoApi &&
    initialLocation?.countryCode === countryCode &&
    Boolean(initialLocation.communeName);

  const [inputValue, setInputValue] = useState(() => {
    if (hasInitialFrSelection && initialLocation) {
      return `${initialLocation.postalCode} ${initialLocation.communeName} ${initialLocation.departmentName}`.trim();
    }
    return initialLocation?.countryCode === countryCode
      ? initialLocation.postalCode
      : "";
  });

  const [selectedFrLocation, setSelectedFrLocation] =
    useState<SelectedLocation | null>(
      hasInitialFrSelection ? initialLocation : null,
    );
  const [suggestions, setSuggestions] = useState<CommuneSuggestion[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [usedFallback, setUsedFallback] = useState(false);
  const [networkError, setNetworkError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Non-France subdivision state
  const [subdivisionCode, setSubdivisionCode] = useState(
    country.subdivisions?.[0]?.code ?? "",
  );

  // Trigger department lookup on geo.api.gouv.fr starting from the 3rd digit
  useEffect(() => {
    if (!country.usesFrenchGeoApi) return;

    if (selectedFrLocation) {
      setSuggestions([]);
      setDropdownOpen(false);
      setHasSearched(false);
      return;
    }

    const digits = inputValue.replace(/[^\d]/g, "");
    if (digits.length < 3) {
      setSuggestions([]);
      setDropdownOpen(false);
      setHasSearched(false);
      setNetworkError(false);
      setUsedFallback(false);
      return;
    }

    let cancelled = false;
    const prefix = digits.slice(0, 5);
    setLoading(true);
    setHasSearched(false);

    searchFrenchCommunesByPostalPrefix(prefix)
      .then(({ suggestions: results, fromFallback, networkError: err }) => {
        if (cancelled) return;
        setSuggestions(results);
        setUsedFallback(fromFallback);
        setNetworkError(err);
        setHasSearched(true);
        setDropdownOpen(results.length > 0);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [inputValue, selectedFrLocation, country.usesFrenchGeoApi]);

  const activeSubdivisionCode = country.usesFrenchGeoApi
    ? selectedFrLocation?.departmentCode ?? ""
    : subdivisionCode;

  const activeRegionCode = country.usesFrenchGeoApi
    ? selectedFrLocation?.regionCode ||
      resolveRegionCode(country.code, activeSubdivisionCode)
    : subdivisionCode;

  const shouldCheckOnChain = country.usesFrenchGeoApi
    ? Boolean(activeSubdivisionCode)
    : true;

  const { data: onChainLocationSupported } = useReadContract({
    chainId: activeChainId,
    address: CONTRACT_ADDRESSES.MembershipRegistry,
    abi: MEMBERSHIP_REGISTRY_ABI,
    functionName: "isSupportedLocation",
    args: shouldCheckOnChain
      ? [
          encodeCountryCode(country.code),
          encodeRegionCode(activeRegionCode),
          encodeSubdivisionCode(activeSubdivisionCode),
        ]
      : undefined,
    query: { enabled: shouldCheckOnChain },
  });

  const handleInputChange = (raw: string) => {
    if (selectedFrLocation) {
      setSelectedFrLocation(null);
      const digitsOnly = raw.replace(/[^\d]/g, "").slice(0, 5);
      setInputValue(digitsOnly);
      return;
    }
    const digitsOnly = raw.replace(/[^\d]/g, "").slice(0, 5);
    setInputValue(digitsOnly);
  };

  const handleClearSelection = () => {
    setSelectedFrLocation(null);
    setInputValue("");
    setSuggestions([]);
    setDropdownOpen(false);
    setHasSearched(false);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handlePickSuggestion = (suggestion: CommuneSuggestion) => {
    const { commune, postalCode, departmentName, displayLabel } = suggestion;
    setSelectedFrLocation({
      countryCode: country.code,
      countryLabel: country.label,
      postalCode,
      communeName: commune.nom,
      departmentCode: commune.codeDepartement,
      departmentName,
      regionCode:
        commune.region?.code ||
        resolveRegionCode(country.code, commune.codeDepartement),
      regionName: commune.region?.nom || "",
      coordinates: commune.centre?.coordinates ?? null,
    });
    setInputValue(displayLabel);
    setDropdownOpen(false);
    setSuggestions([]);
  };

  const handleContinue = () => {
    if (country.usesFrenchGeoApi) {
      if (!selectedFrLocation) return;
      onSelectLocation(selectedFrLocation);
      return;
    }

    const sub = country.subdivisions?.find((s) => s.code === subdivisionCode);
    onSelectLocation({
      countryCode: country.code,
      countryLabel: country.label,
      postalCode: inputValue.trim(),
      communeName: sub?.label || country.label,
      departmentCode: subdivisionCode,
      departmentName: sub?.label || country.label,
      regionCode: subdivisionCode,
      regionName: sub?.label || country.label,
      coordinates: sub?.coordinates ?? null,
    });
  };

  const showDropdown =
    country.usesFrenchGeoApi && dropdownOpen && suggestions.length > 0 && !loading;

  return (
    <div className="flex flex-1 flex-col justify-between px-6 pt-5 pb-10">
      <div className="flex flex-col">
        <div className="mb-8 flex items-center">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1 rounded-full py-1 pr-3 text-sm font-medium text-neutral-600 transition hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
          >
            <ChevronLeft className="h-4 w-4" />
            {country.label}
          </button>
        </div>

        <div className="mb-12">
          <AlizeWordmark />
        </div>

        <div className="mb-6 text-center">
          <h1 className="text-[19px] font-bold tracking-tight text-neutral-950 dark:text-white">
            {t("postal.title")}
          </h1>
          <p className="mt-1.5 text-[14px] text-neutral-700 dark:text-neutral-300">
            {country.usesFrenchGeoApi
              ? t("postal.subtitleFr")
              : t("postal.subtitleOther")}
          </p>
        </div>

        {country.usesFrenchGeoApi ? (
          <div>
            <div className="relative">
              {selectedFrLocation ? (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={handleClearSelection}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Backspace" ||
                      e.key === "Enter" ||
                      e.key === " "
                    ) {
                      e.preventDefault();
                      handleClearSelection();
                    }
                  }}
                  aria-label="Commune sélectionnée, cliquer pour modifier"
                  className="flex w-full cursor-text items-center rounded-xl border border-neutral-200 bg-white px-4 py-3.5 pr-10 text-[15px] transition hover:border-neutral-400 dark:border-neutral-700 dark:bg-neutral-900"
                >
                  <span className="truncate">
                    <span className="font-medium text-neutral-900 dark:text-white">
                      {selectedFrLocation.postalCode}
                    </span>{" "}
                    <span className="text-neutral-800 dark:text-neutral-200">
                      {selectedFrLocation.communeName}
                    </span>{" "}
                    <span className="text-neutral-400 dark:text-neutral-500">
                      {selectedFrLocation.departmentName}
                    </span>
                  </span>
                </div>
              ) : (
                <input
                  ref={inputRef}
                  type="text"
                  inputMode="numeric"
                  value={inputValue}
                  onChange={(e) => handleInputChange(e.target.value)}
                  placeholder={t("postal.placeholder")}
                  aria-label={t("postal.subtitleFr")}
                  className={`w-full border border-neutral-200 bg-white px-4 py-3.5 pr-10 text-[15px] text-neutral-800 placeholder:text-neutral-400 outline-none transition focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white dark:focus:border-white ${
                    showDropdown ? "rounded-t-xl" : "rounded-xl"
                  }`}
                />
              )}
              {loading && (
                <Loader2 className="absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 animate-spin text-neutral-400" />
              )}
              {!loading && inputValue.length > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleClearSelection();
                  }}
                  aria-label="Effacer"
                  className="absolute top-1/2 right-3 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {showDropdown && (
              <div className="alize-scroll max-h-56 overflow-y-auto rounded-b-xl border-x border-b border-neutral-200 bg-white divide-y divide-neutral-200 shadow-sm dark:border-neutral-700 dark:bg-neutral-900 dark:divide-neutral-800">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion.key}
                    type="button"
                    onClick={() => handlePickSuggestion(suggestion)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[14px] text-neutral-700 transition hover:bg-neutral-50 hover:text-neutral-950 active:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
                  >
                    <span className="truncate">
                      <span className="font-medium text-neutral-900 dark:text-white">
                        {suggestion.postalCode}
                      </span>{" "}
                      {suggestion.commune.nom}
                    </span>
                    <span className="shrink-0 text-xs text-neutral-400">
                      {suggestion.departmentName}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {hasSearched && suggestions.length === 0 && !loading && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                {networkError
                  ? t("postal.networkError")
                  : t("postal.noResult", { query: inputValue })}
              </p>
            )}

            {usedFallback && showDropdown && (
              <p className="mt-2 text-[11px] text-neutral-400">
                {t("postal.fallbackNotice")}
              </p>
            )}

            {onChainLocationSupported === false && selectedFrLocation && (
              <p className="mt-2 text-xs text-red-600 dark:text-red-400">
                {t("postal.unsupportedDept", {
                  dept: selectedFrLocation.departmentCode,
                })}
              </p>
            )}

            <button
              type="button"
              onClick={handleContinue}
              disabled={!selectedFrLocation || onChainLocationSupported === false}
              className="mt-4 w-full rounded-xl bg-black py-3.5 text-[15px] font-medium text-white transition hover:bg-neutral-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-neutral-300 dark:bg-white dark:text-black dark:hover:bg-neutral-200 dark:disabled:bg-neutral-800 dark:disabled:text-neutral-500"
            >
              {t("common.continue")}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <select
              value={subdivisionCode}
              onChange={(e) => setSubdivisionCode(e.target.value)}
              aria-label={t("postal.subtitleOther")}
              className="w-full rounded-xl border border-neutral-200 bg-white px-4 py-3.5 text-[15px] text-neutral-800 outline-none focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
            >
              {(country.subdivisions ?? []).map((sub) => (
                <option key={sub.code || "national"} value={sub.code}>
                  {sub.label}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={t("postal.optionalPlaceholder")}
              className="w-full rounded-xl border border-neutral-200 bg-white px-4 py-3.5 text-[15px] text-neutral-800 placeholder:text-neutral-400 outline-none focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
            />

            <button
              type="button"
              onClick={handleContinue}
              disabled={onChainLocationSupported === false}
              className="w-full rounded-xl bg-black py-3.5 text-[15px] font-medium text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:bg-neutral-300 dark:bg-white dark:text-black"
            >
              {t("common.continue")}
            </button>
          </div>
        )}

        <p className="mt-8 px-1 text-[13px] leading-relaxed text-neutral-600 dark:text-neutral-400">
          {t("postal.helper")}
        </p>
      </div>

      <div className="pt-4 text-center text-[11px] text-neutral-400">
        {t("postal.stepLabel")}
      </div>
    </div>
  );
}
