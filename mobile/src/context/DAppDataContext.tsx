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
import {
  fetchActiveCampaign,
  fetchActors,
  fetchMemberRoles,
  fetchMyNews,
  fetchPublicNews,
} from "../lib/api";
import type { ActiveCampaignData } from "../lib/campaignTypes";
import {
  CONTRACT_ADDRESSES,
  DEFAULT_ADMIN_ROLE_HASH,
  MEMBERSHIP_REGISTRY_ABI,
  MODERATOR_ROLE_HASH,
  RESILIENCE_INDEX_ABI,
} from "../lib/contracts";
import {
  canPublishNewsMemberType,
  requiresFoundationValidation,
} from "../lib/memberTypes";
import { evaluateNewsQuality, type NewsItem } from "../lib/newsTypes";
import { alizePublicClient } from "../lib/publicClient";
import type { RecordedActivityItem } from "../lib/qrPayload";
import { useAuth } from "./AuthContext";

interface DAppDataContextValue {
  ircPercent: string;
  icePercent: string;
  nearbyVenuesCount: number;
  publicNews: NewsItem[];
  loadingNews: boolean;
  activeCampaign: ActiveCampaignData | null;
  loadingCampaign: boolean;
  scannedActivities: RecordedActivityItem[];
  recordActivity: (item: RecordedActivityItem) => void;
  isCurrentMemberPendingValidation: boolean;
  isDefaultAdmin: boolean;
  isModerator: boolean;
  canManageActions: boolean;
  canCreateNews: boolean;
  refreshing: boolean;
  refreshAll: () => Promise<void>;
}

const DAppDataContext = createContext<DAppDataContextValue | null>(null);

export function DAppDataProvider({ children }: { children: ReactNode }) {
  const { membership } = useAuth();

  const [ircRaw, setIrcRaw] = useState<bigint | null>(null);
  const [iceRaw, setIceRaw] = useState<bigint | null>(null);
  const [onChainActive, setOnChainActive] = useState<boolean | null>(null);
  const [memberServerActive, setMemberServerActive] = useState<boolean | null>(
    null,
  );
  const [roles, setRoles] = useState({
    isDefaultAdmin: false,
    isModerator: false,
  });

  const [nearbyVenuesCount, setNearbyVenuesCount] = useState(0);
  const [publicNews, setPublicNews] = useState<NewsItem[]>([]);
  const [myPublishedNews, setMyPublishedNews] = useState<NewsItem[]>([]);
  const [loadingNews, setLoadingNews] = useState(false);

  const [activeCampaign, setActiveCampaign] =
    useState<ActiveCampaignData | null>(null);
  const [loadingCampaign, setLoadingCampaign] = useState(false);

  const [scannedActivities, setScannedActivities] = useState<
    RecordedActivityItem[]
  >([]);
  const [refreshing, setRefreshing] = useState(false);

  const memberAddr = membership?.memberAddress ?? null;
  const activityStorageKey = memberAddr
    ? `alize_activity_${memberAddr.toLowerCase()}`
    : null;

  // Hydrate recorded activities from AsyncStorage
  useEffect(() => {
    if (!activityStorageKey) {
      setScannedActivities([]);
      return;
    }
    let active = true;
    AsyncStorage.getItem(activityStorageKey)
      .then((raw) => {
        if (!active) return;
        if (raw) {
          setScannedActivities(JSON.parse(raw) as RecordedActivityItem[]);
        } else {
          setScannedActivities([]);
        }
      })
      .catch(() => {
        if (active) setScannedActivities([]);
      });
    return () => {
      active = false;
    };
  }, [activityStorageKey]);

  const loadOnChainScoresAndStatus = useCallback(async () => {
    if (!memberAddr) return;
    const [ircRes, iceRes, activeRes, adminRes, modRes, serverRoles] =
      await Promise.allSettled([
        alizePublicClient.readContract({
          address: CONTRACT_ADDRESSES.ResilienceIndex,
          abi: RESILIENCE_INDEX_ABI,
          functionName: "getIrcScore",
          args: [memberAddr],
        }),
        alizePublicClient.readContract({
          address: CONTRACT_ADDRESSES.ResilienceIndex,
          abi: RESILIENCE_INDEX_ABI,
          functionName: "getIceScore",
          args: [memberAddr],
        }),
        alizePublicClient.readContract({
          address: CONTRACT_ADDRESSES.MembershipRegistry,
          abi: MEMBERSHIP_REGISTRY_ABI,
          functionName: "isActive",
          args: [memberAddr],
        }),
        alizePublicClient.readContract({
          address: CONTRACT_ADDRESSES.MembershipRegistry,
          abi: MEMBERSHIP_REGISTRY_ABI,
          functionName: "hasRole",
          args: [DEFAULT_ADMIN_ROLE_HASH, memberAddr],
        }),
        alizePublicClient.readContract({
          address: CONTRACT_ADDRESSES.MembershipRegistry,
          abi: MEMBERSHIP_REGISTRY_ABI,
          functionName: "hasRole",
          args: [MODERATOR_ROLE_HASH, memberAddr],
        }),
        fetchMemberRoles(memberAddr),
      ]);

    if (ircRes.status === "fulfilled") setIrcRaw(ircRes.value);
    if (iceRes.status === "fulfilled") setIceRaw(iceRes.value);
    if (activeRes.status === "fulfilled")
      setOnChainActive(Boolean(activeRes.value));

    const srv =
      serverRoles.status === "fulfilled"
        ? serverRoles.value
        : { isDefaultAdmin: false, isModerator: false };

    setRoles({
      isDefaultAdmin: Boolean(
        (adminRes.status === "fulfilled" && adminRes.value) ||
          srv.isDefaultAdmin,
      ),
      isModerator: Boolean(
        (modRes.status === "fulfilled" && modRes.value) || srv.isModerator,
      ),
    });
  }, [memberAddr]);

  const loadActorsAndCounts = useCallback(async () => {
    if (!membership) return;
    try {
      const [nearbyData, allData] = await Promise.all([
        fetchActors({
          boostableOnly: true,
          country: membership.location.countryCode,
          department: membership.location.departmentCode,
          coordinates: membership.location.coordinates,
        }),
        fetchActors({ includeInactive: true }),
      ]);
      setNearbyVenuesCount(nearbyData.nearbyCount);
      const all = [...allData.actors, ...allData.otherActors];
      const selfRecord = all.find(
        (a) =>
          a.address.toLowerCase() === membership.memberAddress.toLowerCase(),
      );
      if (selfRecord && typeof selfRecord.isActive === "boolean") {
        setMemberServerActive(selfRecord.isActive);
      }
    } catch {
      // Keep previous counts gracefully
    }
  }, [membership]);

  const loadNewsAndCampaign = useCallback(async () => {
    if (!memberAddr) return;
    setLoadingNews(true);
    setLoadingCampaign(true);

    const [pubRes, mineRes, campRes] = await Promise.allSettled([
      fetchPublicNews(),
      fetchMyNews(memberAddr),
      fetchActiveCampaign(),
    ]);

    if (pubRes.status === "fulfilled") setPublicNews(pubRes.value);
    if (mineRes.status === "fulfilled") {
      setMyPublishedNews(
        mineRes.value.filter((item) => item.status === "published"),
      );
    }
    if (campRes.status === "fulfilled" && campRes.value) {
      setActiveCampaign(campRes.value);
    }

    setLoadingNews(false);
    setLoadingCampaign(false);
  }, [memberAddr]);

  const refreshAll = useCallback(async () => {
    if (!membership) return;
    setRefreshing(true);
    try {
      await Promise.all([
        loadOnChainScoresAndStatus(),
        loadActorsAndCounts(),
        loadNewsAndCampaign(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [
    membership,
    loadOnChainScoresAndStatus,
    loadActorsAndCounts,
    loadNewsAndCampaign,
  ]);

  useEffect(() => {
    if (!membership) {
      setIrcRaw(null);
      setIceRaw(null);
      setOnChainActive(null);
      setMemberServerActive(null);
      setNearbyVenuesCount(0);
      setPublicNews([]);
      setMyPublishedNews([]);
      setActiveCampaign(null);
      return;
    }
    void refreshAll();
  }, [membership, refreshAll]);

  const recordActivity = useCallback(
    (item: RecordedActivityItem) => {
      setScannedActivities((prev) => {
        const next = [item, ...prev];
        if (activityStorageKey) {
          AsyncStorage.setItem(activityStorageKey, JSON.stringify(next)).catch(
            () => {},
          );
        }
        return next;
      });
      if (item.mode === "onchain") {
        void loadOnChainScoresAndStatus();
      }
    },
    [activityStorageKey, loadOnChainScoresAndStatus],
  );

  const activityIrcDelta = useMemo(
    () =>
      scannedActivities.reduce((sum, item) => {
        if (item.actionKind === "NEWS_PUBLISH" || item.mode === "onchain") {
          return sum;
        }
        return sum + (item.actionKind === "NEWS_SHARE" ? 0.8 : 1.0);
      }, 0),
    [scannedActivities],
  );

  const activityIceDelta = useMemo(
    () =>
      scannedActivities.reduce((sum, item) => {
        if (item.actionKind === "NEWS_PUBLISH" || item.mode === "onchain") {
          return sum;
        }
        return sum + (item.actionKind === "NEWS_SHARE" ? 1.2 : 1.5);
      }, 0),
    [scannedActivities],
  );

  const publishedNewsIrcDelta = useMemo(
    () =>
      myPublishedNews.reduce((sum, item) => {
        if (item.onChainRecorded || item.ircCredited === false) return sum;
        const delta =
          typeof item.ircDelta === "number"
            ? item.ircDelta
            : evaluateNewsQuality({
                summary: item.summary,
                imageUrl: item.imageUrl,
                startDate: item.startDate,
                endDate: item.endDate,
              }).ircDelta;
        return sum + delta;
      }, 0),
    [myPublishedNews],
  );

  const ircBase = ircRaw !== null && ircRaw > 0n ? Number(ircRaw) / 100 : 50.0;
  const iceBase = iceRaw !== null && iceRaw > 0n ? Number(iceRaw) / 100 : 50.0;

  const ircPercent = Math.min(
    100,
    ircBase + activityIrcDelta + publishedNewsIrcDelta,
  ).toFixed(1);
  const icePercent = Math.min(100, iceBase + activityIceDelta).toFixed(1);

  const canManageActions = roles.isDefaultAdmin || roles.isModerator;

  const isCurrentMemberPendingValidation = Boolean(
    membership &&
      membership.cardId !== "0" &&
      requiresFoundationValidation(membership.memberType) &&
      onChainActive !== true &&
      (memberServerActive === false ||
        (memberServerActive === null && membership.isActive === false)),
  );

  const canCreateNews = Boolean(
    membership &&
      (canManageActions ||
        (canPublishNewsMemberType(membership.memberType) &&
          !isCurrentMemberPendingValidation)),
  );

  const value = useMemo<DAppDataContextValue>(
    () => ({
      ircPercent,
      icePercent,
      nearbyVenuesCount,
      publicNews,
      loadingNews,
      activeCampaign,
      loadingCampaign,
      scannedActivities,
      recordActivity,
      isCurrentMemberPendingValidation,
      isDefaultAdmin: roles.isDefaultAdmin,
      isModerator: roles.isModerator,
      canManageActions,
      canCreateNews,
      refreshing,
      refreshAll,
    }),
    [
      ircPercent,
      icePercent,
      nearbyVenuesCount,
      publicNews,
      loadingNews,
      activeCampaign,
      loadingCampaign,
      scannedActivities,
      recordActivity,
      isCurrentMemberPendingValidation,
      roles.isDefaultAdmin,
      roles.isModerator,
      canManageActions,
      canCreateNews,
      refreshing,
      refreshAll,
    ],
  );

  return (
    <DAppDataContext.Provider value={value}>
      {children}
    </DAppDataContext.Provider>
  );
}

export function useDAppData() {
  const ctx = useContext(DAppDataContext);
  if (!ctx) {
    throw new Error("useDAppData must be used within DAppDataProvider");
  }
  return ctx;
}
