import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";
import type { Address } from "viem";
import { fetchActors } from "../lib/api";
import type { SelectedLocation } from "../lib/geo";
import type { MemberTypeId } from "../lib/memberTypes";
import { extractSponsorAddressFromInput } from "../lib/sponsorship";
import type { EnrichedActor } from "../lib/types";

const PENDING_SPONSOR_KEY = "alize_pending_sponsor_v1";

interface OnboardingContextValue {
  countryCode: string;
  setCountryCode: (code: string) => void;
  location: SelectedLocation | null;
  setLocation: (loc: SelectedLocation | null) => void;
  memberType: MemberTypeId | null;
  setMemberType: (type: MemberTypeId | null) => void;
  actors: EnrichedActor[];
  otherActors: EnrichedActor[];
  nearbyVenuesCount: number;
  loadingActors: boolean;
  boostBeneficiary: EnrichedActor | null;
  setBoostBeneficiary: (actor: EnrichedActor | null) => void;
  donationShareBps: number;
  setDonationShareBps: (bps: number) => void;
  name: string;
  setName: (v: string) => void;
  sigle: string;
  setSigle: (v: string) => void;
  profileImageUrl: string | null;
  setProfileImageUrl: (url: string | null) => void;
  sponsorAddress: Address | null;
  setSponsorAddress: (addr: Address | null) => void;
  resetOnboarding: () => void;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const [countryCode, setCountryCodeState] = useState("FR");
  const [location, setLocation] = useState<SelectedLocation | null>(null);
  const [memberType, setMemberType] = useState<MemberTypeId | null>(null);

  const [actors, setActors] = useState<EnrichedActor[]>([]);
  const [otherActors, setOtherActors] = useState<EnrichedActor[]>([]);
  const [nearbyVenuesCount, setNearbyVenuesCount] = useState(0);
  const [loadingActors, setLoadingActors] = useState(false);

  const [boostBeneficiary, setBoostBeneficiary] =
    useState<EnrichedActor | null>(null);
  const [donationShareBps, setDonationShareBps] = useState(5000);

  const [name, setName] = useState("");
  const [sigle, setSigle] = useState("");
  const [profileImageUrl, setProfileImageUrl] = useState<string | null>(null);
  const [sponsorAddress, setSponsorAddressState] = useState<Address | null>(
    null,
  );

  const setSponsorAddress = useCallback((addr: Address | null) => {
    setSponsorAddressState(addr);
    if (addr) {
      AsyncStorage.setItem(PENDING_SPONSOR_KEY, addr).catch(() => {});
    } else {
      AsyncStorage.removeItem(PENDING_SPONSOR_KEY).catch(() => {});
    }
  }, []);

  // Capture referral links (`alize://invite?sponsor=0x...` or `https://alize.network/?sponsor=0x...`)
  useEffect(() => {
    const captureUrl = (url: string | null) => {
      if (!url) return;
      const found = extractSponsorAddressFromInput(url);
      if (found) setSponsorAddress(found);
    };

    AsyncStorage.getItem(PENDING_SPONSOR_KEY)
      .then((stored) => {
        if (stored) {
          const parsed = extractSponsorAddressFromInput(stored);
          if (parsed) setSponsorAddressState(parsed);
        }
      })
      .catch(() => {});

    Linking.getInitialURL()
      .then(captureUrl)
      .catch(() => {});
    const sub = Linking.addEventListener("url", (event) =>
      captureUrl(event.url),
    );
    return () => sub.remove();
  }, [setSponsorAddress]);

  const setCountryCode = useCallback((code: string) => {
    setCountryCodeState(code);
    setLocation(null);
    setBoostBeneficiary(null);
  }, []);

  const resetOnboarding = useCallback(() => {
    setCountryCodeState("FR");
    setLocation(null);
    setMemberType(null);
    setActors([]);
    setOtherActors([]);
    setNearbyVenuesCount(0);
    setBoostBeneficiary(null);
    setDonationShareBps(5000);
    setName("");
    setSigle("");
    setProfileImageUrl(null);
  }, []);

  useEffect(() => {
    if (!location) return;
    let cancelled = false;
    setLoadingActors(true);

    fetchActors({
      boostableOnly: true,
      country: location.countryCode,
      department: location.departmentCode,
      coordinates: location.coordinates,
    })
      .then((data) => {
        if (cancelled) return;
        setActors(data.actors);
        setOtherActors(data.otherActors);
        setNearbyVenuesCount(data.nearbyCount);
      })
      .catch(() => {
        if (cancelled) return;
        setActors([]);
        setOtherActors([]);
        setNearbyVenuesCount(0);
      })
      .finally(() => {
        if (!cancelled) setLoadingActors(false);
      });

    return () => {
      cancelled = true;
    };
  }, [location]);

  const value = useMemo<OnboardingContextValue>(
    () => ({
      countryCode,
      setCountryCode,
      location,
      setLocation,
      memberType,
      setMemberType,
      actors,
      otherActors,
      nearbyVenuesCount,
      loadingActors,
      boostBeneficiary,
      setBoostBeneficiary,
      donationShareBps,
      setDonationShareBps,
      name,
      setName,
      sigle,
      setSigle,
      profileImageUrl,
      setProfileImageUrl,
      sponsorAddress,
      setSponsorAddress,
      resetOnboarding,
    }),
    [
      countryCode,
      setCountryCode,
      location,
      memberType,
      actors,
      otherActors,
      nearbyVenuesCount,
      loadingActors,
      boostBeneficiary,
      donationShareBps,
      name,
      sigle,
      profileImageUrl,
      sponsorAddress,
      setSponsorAddress,
      resetOnboarding,
    ],
  );

  return (
    <OnboardingContext.Provider value={value}>
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOnboarding() {
  const ctx = useContext(OnboardingContext);
  if (!ctx) {
    throw new Error("useOnboarding must be used within OnboardingProvider");
  }
  return ctx;
}
