"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, MapPin, ShieldCheck, UserPlus } from "lucide-react";
import { getAddress, isAddress, type Address } from "viem";
import { useReadContract } from "wagmi";
import { AuthStep } from "@/components/auth/AuthStep";
import { DAppShell } from "@/components/dapp/DAppShell";
import { useI18n } from "@/i18n/I18nProvider";
import { useAuthAccount, type StoredMembership } from "@/lib/authAccount";
import { CONTRACT_ADDRESSES, MEMBERSHIP_REGISTRY_ABI } from "@/lib/contracts";
import type { SelectedLocation } from "@/lib/geo";
import { getMemberTypeMeta, MemberTypeId } from "@/lib/memberTypes";
import { activeChain, activeChainId } from "@/lib/wagmi";
import { BoostStep, type EnrichedActor } from "./BoostStep";
import { CountryStep } from "./CountryStep";
import { IdentityFormStep } from "./IdentityFormStep";
import { PostalCodeStep } from "./PostalCodeStep";
import { ProfileTypeStep } from "./ProfileTypeStep";
import { SimulatedPaymentStep } from "./SimulatedPaymentStep";

type AppScreen =
  | "auth"
  | "country"
  | "postal"
  | "profile"
  | "boost"
  | "identity"
  | "payment"
  | "dapp";

const FADE_OUT_MS = 160;
const PENDING_SPONSOR_KEY = "alize_pending_sponsor_v1";

export function OnboardingFlow() {
  const { t } = useI18n();
  const {
    session,
    membership,
    isHydrated,
    walletChainId,
    isWrongNetwork,
    switchToActiveChain,
    saveMembership,
    clearMembershipForCurrentSession,
    signOut,
  } = useAuthAccount();
  const [switchingNetwork, setSwitchingNetwork] = useState(false);

  const [step, setStep] = useState<AppScreen>("auth");
  const [initializedFromStorage, setInitializedFromStorage] = useState(false);
  const [isScreenVisible, setIsScreenVisible] = useState(true);
  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);

  const [countryCode, setCountryCode] = useState("FR");
  const [location, setLocation] = useState<SelectedLocation | null>(null);
  const [memberType, setMemberType] = useState<MemberTypeId | null>(null);

  // Boostable actors fetched from JSON server store (/api/actors), dynamically sorted by department
  const [actors, setActors] = useState<EnrichedActor[]>([]);
  const [otherActors, setOtherActors] = useState<EnrichedActor[]>([]);
  const [nearbyVenuesCount, setNearbyVenuesCount] = useState<number>(0);
  const [loadingActors, setLoadingActors] = useState(false);

  // Exclusively `collectivelyBoost` during onboarding
  const [boostBeneficiary, setBoostBeneficiary] =
    useState<EnrichedActor | null>(null);
  const [donationShareBps, setDonationShareBps] = useState<number>(5000);

  // V1 profile fields
  const [name, setName] = useState("");
  const [sigle, setSigle] = useState("");
  const [profileImageUrl, setProfileImageUrl] = useState<string | null>(null);
  const [sponsorAddress, setSponsorAddress] = useState<Address | null>(null);

  const { data: sponsorIsActiveOnChain } = useReadContract({
    chainId: activeChainId,
    address: CONTRACT_ADDRESSES.MembershipRegistry,
    abi: MEMBERSHIP_REGISTRY_ABI,
    functionName: "isActive",
    args: sponsorAddress ? [sponsorAddress] : undefined,
    query: { enabled: Boolean(sponsorAddress) },
  });

  // Capture referral link `?sponsor=0x...` (or `?ref=0x...`) from URL or localStorage
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = (params.get("sponsor") || params.get("ref") || "").trim();
      if (raw && isAddress(raw)) {
        const checksum = getAddress(raw);
        setSponsorAddress(checksum);
        window.localStorage.setItem(PENDING_SPONSOR_KEY, checksum);
        return;
      }
      const stored = window.localStorage.getItem(PENDING_SPONSOR_KEY)?.trim();
      if (stored && isAddress(stored)) {
        setSponsorAddress(getAddress(stored));
      }
    } catch {
      // Ignore storage/URL errors
    }
  }, []);

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // Sync initial screen once localStorage session hydrates
  useEffect(() => {
    if (!isHydrated || initializedFromStorage) return;
    if (session && membership) {
      setLocation(membership.location);
      setStep("dapp");
    } else if (session) {
      setStep("country");
    } else {
      setStep("auth");
    }
    setInitializedFromStorage(true);
  }, [isHydrated, initializedFromStorage, session, membership]);

  const goToStep = useCallback(
    (nextStep: AppScreen, beforeSwap?: () => void) => {
      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current);
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }

      setIsScreenVisible(false);

      transitionTimerRef.current = setTimeout(() => {
        beforeSwap?.();
        setStep(nextStep);
        rafRef.current = requestAnimationFrame(() => {
          setIsScreenVisible(true);
        });
      }, FADE_OUT_MS);
    },
    [],
  );

  // Fetch nearby boostable venues whenever location is selected (or restored from membership)
  useEffect(() => {
    const activeLoc = location ?? membership?.location ?? null;
    if (!activeLoc) return;
    let cancelled = false;

    const params = new URLSearchParams({
      boostableOnly: "true",
      country: activeLoc.countryCode,
      department: activeLoc.departmentCode,
    });
    if (activeLoc.coordinates) {
      params.set("lng", String(activeLoc.coordinates[0]));
      params.set("lat", String(activeLoc.coordinates[1]));
    }

    setLoadingActors(true);
    fetch(`/api/actors?${params.toString()}`, { cache: "no-store" })
      .then((res) => res.json())
      .then(
        (data: {
          actors?: EnrichedActor[];
          otherActors?: EnrichedActor[];
          nearbyCount?: number;
        }) => {
          if (cancelled) return;
          const list = data.actors ?? [];
          setActors(list);
          setOtherActors(data.otherActors ?? []);
          setNearbyVenuesCount(data.nearbyCount ?? list.length);
        },
      )
      .catch(() => {
        if (!cancelled) {
          setActors([]);
          setOtherActors([]);
          setNearbyVenuesCount(0);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingActors(false);
      });

    return () => {
      cancelled = true;
    };
  }, [location, membership]);

  const handleAfterAuth = (hasMembership: boolean) => {
    goToStep(hasMembership ? "dapp" : "country");
  };

  // Keep onboarding location synced if membership loads right after auth
  useEffect(() => {
    if (initializedFromStorage && membership && step === "dapp") {
      setLocation(membership.location);
    }
  }, [initializedFromStorage, step, membership]);

  const handleMembershipCompleted = (record: StoredMembership) => {
    try {
      window.localStorage.removeItem(PENDING_SPONSOR_KEY);
    } catch {
      // Ignore storage errors
    }
    setSponsorAddress(null);
    goToStep("dapp", () => {
      saveMembership(record);
    });
  };

  const handleStartNewOnboarding = () => {
    goToStep("country", () => {
      clearMembershipForCurrentSession();
      setLocation(null);
      setMemberType(null);
      setBoostBeneficiary(null);
      setDonationShareBps(5000);
      setName("");
      setSigle("");
      setProfileImageUrl(null);
    });
  };

  const handleSignOut = () => {
    goToStep("auth", () => {
      signOut();
      setLocation(null);
      setMemberType(null);
      setBoostBeneficiary(null);
      setDonationShareBps(5000);
      setName("");
      setSigle("");
      setProfileImageUrl(null);
    });
  };

  const isDAppScreen = step === "dapp" && Boolean(session && membership);

  const onboardingSteps: { id: AppScreen; label: string }[] = [
    { id: "auth", label: t("desktop.steps.auth") },
    { id: "country", label: t("desktop.steps.country") },
    { id: "postal", label: t("desktop.steps.postal") },
    { id: "profile", label: t("desktop.steps.profile") },
    { id: "boost", label: t("desktop.steps.boost") },
    { id: "identity", label: t("desktop.steps.identity") },
    { id: "payment", label: t("desktop.steps.payment") },
  ];
  const currentStepIdx = onboardingSteps.findIndex((s) => s.id === step);
  const selectedTypeMeta =
    memberType !== null ? getMemberTypeMeta(memberType) : null;

  return (
    <main
      className={`flex min-h-dvh w-full items-center justify-center bg-neutral-100 transition-colors duration-200 dark:bg-neutral-900 ${
        isDAppScreen ? "sm:p-6 lg:p-0" : "sm:p-6 lg:p-8"
      }`}
    >
      <div
        className={
          isDAppScreen
            ? "flex h-dvh w-full max-w-[430px] flex-col overflow-hidden bg-white text-neutral-950 transition-colors duration-200 dark:bg-neutral-950 dark:text-neutral-50 sm:h-[844px] sm:rounded-[34px] sm:border sm:border-neutral-200/90 sm:shadow-[0_20px_60px_rgba(0,0,0,0.08)] dark:sm:border-neutral-800 lg:h-dvh lg:max-w-none lg:rounded-none lg:border-0 lg:shadow-none"
            : "flex h-dvh w-full max-w-[430px] flex-col overflow-hidden bg-white text-neutral-950 transition-colors duration-200 dark:bg-neutral-950 dark:text-neutral-50 sm:h-[844px] sm:rounded-[34px] sm:border sm:border-neutral-200/90 sm:shadow-[0_20px_60px_rgba(0,0,0,0.08)] dark:sm:border-neutral-800 lg:grid lg:h-[780px] lg:max-h-[92dvh] lg:max-w-[1040px] lg:grid-cols-[380px_1fr] lg:rounded-[28px]"
        }
      >
        {/* Desktop left brand & progress rail during Auth / Onboarding */}
        {!isDAppScreen && (
          <aside className="hidden flex-col justify-between bg-neutral-950 p-9 text-white dark:border-r dark:border-neutral-800 lg:flex">
            <div>
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#14C0EB] text-base font-black tracking-tight text-black">
                  AZ
                </div>
                <div>
                  <div className="text-lg font-bold tracking-tight">
                    Alize Chain
                  </div>
                  <div className="text-xs text-neutral-400">
                    {t("desktop.brandTagline")}
                  </div>
                </div>
              </div>

              <ol className="mt-10 space-y-3">
                {onboardingSteps.map((item, idx) => {
                  const isDone = currentStepIdx > idx;
                  const isActive = currentStepIdx === idx;
                  return (
                    <li
                      key={item.id}
                      className="flex items-center gap-3 text-sm"
                    >
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition ${
                          isDone
                            ? "bg-[#14C0EB] text-black"
                            : isActive
                              ? "border border-[#14C0EB] bg-[#14C0EB]/15 text-[#14C0EB]"
                              : "border border-white/15 text-neutral-500"
                        }`}
                      >
                        {isDone ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> : idx + 1}
                      </span>
                      <span
                        className={
                          isActive
                            ? "font-semibold text-white"
                            : isDone
                              ? "text-neutral-300"
                              : "text-neutral-500"
                        }
                      >
                        {item.label}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="space-y-3">
              {(location || selectedTypeMeta) && (
                <div className="space-y-2 rounded-2xl border border-white/10 bg-white/5 p-4 text-xs">
                  {location && (
                    <div className="flex items-center gap-2 text-neutral-200">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-[#14C0EB]" />
                      <span className="truncate font-medium">
                        {location.communeName} ({location.departmentCode || location.countryCode})
                      </span>
                    </div>
                  )}
                  {selectedTypeMeta && (
                    <div className="flex items-center gap-2 text-neutral-300">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#14C0EB]" />
                      <span className="truncate">
                        {t(`memberTypes.${selectedTypeMeta.key}.title`)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <p className="text-[11px] leading-relaxed text-neutral-500">
                {t("desktop.onboardingFootnote")}
              </p>
            </div>
          </aside>
        )}

        <div
          className={`flex h-full min-h-0 flex-1 flex-col overflow-hidden transition-opacity duration-200 ease-in-out ${
            isScreenVisible ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        >
          {isWrongNetwork && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-200">
              <span className="truncate">
                Réseau #{walletChainId} détecté • Basculer sur{" "}
                <strong>
                  {activeChain.name} ({activeChainId})
                </strong>
              </span>
              <button
                type="button"
                disabled={switchingNetwork}
                onClick={() => {
                  setSwitchingNetwork(true);
                  void switchToActiveChain().finally(() => {
                    setSwitchingNetwork(false);
                  });
                }}
                className="shrink-0 rounded-lg bg-amber-900 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-amber-800 disabled:opacity-50 dark:bg-amber-400 dark:text-black"
              >
                {switchingNetwork ? "…" : "Changer de réseau"}
              </button>
            </div>
          )}
          {step === "auth" && <AuthStep onAuthenticated={handleAfterAuth} />}

          {step === "country" && (
            <CountryStep
              countryCode={countryCode}
              onChangeCountry={(code) => {
                setCountryCode(code);
                setLocation(null);
              }}
              onBack={handleSignOut}
              onContinue={() => goToStep("postal")}
            />
          )}

          {step === "postal" && (
            <PostalCodeStep
              countryCode={countryCode}
              initialLocation={location}
              onBack={() => goToStep("country")}
              onSelectLocation={(loc) => {
                goToStep("profile", () => {
                  setLocation(loc);
                  setBoostBeneficiary(null);
                });
              }}
            />
          )}

          {step === "profile" && location && (
            <ProfileTypeStep
              location={location}
              nearbyVenuesCount={nearbyVenuesCount}
              selectedMemberType={memberType}
              onSelectMemberType={setMemberType}
              onBack={() => goToStep("postal")}
              onContinue={() => {
                if (memberType !== null) goToStep("boost");
              }}
            />
          )}

          {step === "boost" && location && (
            <BoostStep
              location={location}
              actors={actors}
              otherActors={otherActors}
              nearbyVenuesCount={nearbyVenuesCount}
              loadingActors={loadingActors}
              selectedBoostBeneficiary={boostBeneficiary}
              donationShareBps={donationShareBps}
              onSelectBoostBeneficiary={setBoostBeneficiary}
              onChangeDonationShareBps={setDonationShareBps}
              onBack={() => goToStep("profile")}
              onContinue={() => goToStep("identity")}
            />
          )}

          {step === "identity" && location && memberType !== null && session && (
            <IdentityFormStep
              session={session}
              location={location}
              memberType={memberType}
              name={name}
              sigle={sigle}
              profileImageUrl={profileImageUrl}
              onChangeName={setName}
              onChangeSigle={setSigle}
              onChangeProfileImageUrl={setProfileImageUrl}
              onBack={() => goToStep("boost")}
              onContinue={() => goToStep("payment")}
            />
          )}

          {!isDAppScreen && sponsorAddress && (
            <div
              className={
                sponsorIsActiveOnChain === false
                  ? "mx-5 mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200"
                  : "mx-5 mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200"
              }
            >
              <UserPlus
                className={`h-3.5 w-3.5 shrink-0 ${
                  sponsorIsActiveOnChain === false
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-emerald-600 dark:text-emerald-400"
                }`}
              />
              <span className="truncate">
                {sponsorIsActiveOnChain === false
                  ? `Parrain non actif on-chain (${sponsorAddress.slice(0, 6)}…${sponsorAddress.slice(-4)}) • prime +5 ALZE indisponible`
                  : `Parrainage détecté (${sponsorAddress.slice(0, 6)}…${sponsorAddress.slice(-4)}) • +5 ALZE à l'adhésion`}
              </span>
            </div>
          )}

          {step === "payment" && location && memberType !== null && session && (
            <SimulatedPaymentStep
              session={session}
              location={location}
              memberType={memberType}
              name={name}
              sigle={sigle}
              profileImageUrl={profileImageUrl}
              boostBeneficiary={boostBeneficiary}
              donationShareBps={donationShareBps}
              sponsorAddress={sponsorAddress}
              onBack={() => goToStep("identity")}
              onCompleted={handleMembershipCompleted}
            />
          )}

          {step === "dapp" && session && membership && (
            <DAppShell
              session={session}
              membership={membership}
              nearbyVenuesCount={nearbyVenuesCount}
              onStartNewOnboarding={handleStartNewOnboarding}
              onSignOut={handleSignOut}
            />
          )}
        </div>
      </div>
    </main>
  );
}
