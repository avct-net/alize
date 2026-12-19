"use client";

import { useEffect, useState } from "react";
import {
  BellRing,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Clock,
  Globe,
  HeartHandshake,
  Home,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Newspaper,
  Orbit,
  PlusCircle,
  QrCode,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sun,
  TrendingUp,
  User,
  UserCheck,
  Vault,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { zeroAddress, type Address, type Hex } from "viem";
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useSignTypedData,
} from "wagmi";
import { useTheme } from "@/components/ThemeProvider";
import { useI18n } from "@/i18n/I18nProvider";
import {
  deriveAASessionOwner,
  resolveRealSmartAccountAddress,
} from "@/lib/aaClient";
import type { AuthSession, StoredMembership } from "@/lib/authAccount";
import {
  AA_CONFIG,
  ACTION_VALIDATOR_TYPES,
  CONTRACT_ADDRESSES,
  DEFAULT_ADMIN_ROLE_HASH,
  MEMBERSHIP_CARD_ABI,
  MEMBERSHIP_REGISTRY_ABI,
  MODERATOR_ROLE_HASH,
  RESILIENCE_INDEX_ABI,
} from "@/lib/contracts";
import {
  ACTION_SERVICE_OPTIONS,
  formatActionValidatorError,
} from "@/lib/qrPayload";
import {
  encodeCountryCode,
  encodeRegionCode,
  encodeSubdivisionCode,
  resolveRegionCode,
} from "@/lib/geo";
import {
  canPublishNewsMemberType,
  getMemberTypeMeta,
  requiresFoundationValidation,
} from "@/lib/memberTypes";
import { type NewsItem } from "@/lib/newsTypes";
import {
  FAVORITES_CHANGED_EVENT,
  loadFavoriteNews,
} from "@/lib/newsFavorites";
import {
  AccountSubView,
  type AccountDetailSection,
} from "./AccountSubViews";
import { EcosystemView, type EcosystemSection } from "./EcosystemView";
import { MemberValidationPanel } from "./MemberValidationPanel";
import { NewsEditorPanel } from "./NewsEditorPanel";
import { NewsModerationPanel } from "./NewsModerationPanel";
import {
  QrScannerPanel,
  type RecordedActivityItem,
} from "./QrScannerPanel";
import { ActiveCampaignSection } from "./ActiveCampaignSection";
import { RegionalNewsSection } from "./RegionalNewsSection";
import {
  AlizeLogoMark,
  InviteFriendCompactCard,
  WebBurgerMenu,
} from "./WebBurgerMenu";
import { activeChainId, ensureActiveChainInWallet } from "@/lib/wagmi";

type DAppTab = "home" | "ecosystem" | "qr" | "activity" | "account";
type AccountSubViewMode = "main" | "manage" | "settings" | AccountDetailSection;

interface DAppShellProps {
  session: AuthSession;
  membership: StoredMembership;
  nearbyVenuesCount: number;
  hideMobileFooter?: boolean;
  onStartNewOnboarding: () => void;
  onSignOut: () => void;
}

function getInitials(name: string, sigle?: string): string {
  if (sigle && sigle.trim().length > 0 && sigle.trim().length <= 3) {
    return sigle.trim().toUpperCase();
  }
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return name.trim().slice(0, 2).toUpperCase() || "AL";
}

function shortenAddress(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

/** Material Symbols: `stat_1` (chevron up — collapse) */
function Stat1Icon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 -960 960 960"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M480-528 296-344l-56-56 240-240 240 240-56 56-184-184Z" />
    </svg>
  );
}

/** Material Symbols: `stat_minus_1` (chevron down — expand) */
function StatMinus1Icon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 -960 960 960"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M480-344 240-584l56-56 184 184 184-184 56 56-240 240Z" />
    </svg>
  );
}

/**
 * Full DApp Shell matching Screen 09:
 * - Bottom navigation bar (Accueil, Écosystème, elevated QR IRC/ICE, Activité, Compte)
 * - Account page with top-right Settings gear (Language FR/EN + Light/Dark mode)
 * - Client-side QR Code (Static Member Card + Dynamic EIP-712 ActionValidator)
 */
export function DAppShell({
  session,
  membership,
  nearbyVenuesCount,
  hideMobileFooter = false,
  onStartNewOnboarding,
  onSignOut,
}: DAppShellProps) {
  const { locale, setLocale, t } = useI18n();
  const { theme, setTheme } = useTheme();
  const { isConnected } = useAccount();
  const publicClient = usePublicClient({ chainId: activeChainId });
  const { signTypedDataAsync, isPending: isSigning } = useSignTypedData();
  const [selectedDynamicServiceId, setSelectedDynamicServiceId] = useState(1);
  const [signingDynamicQr, setSigningDynamicQr] = useState(false);

  const [activeTab, setActiveTab] = useState<DAppTab>("home");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    if (
      tabParam === "home" ||
      tabParam === "ecosystem" ||
      tabParam === "qr" ||
      tabParam === "activity" ||
      tabParam === "account"
    ) {
      setActiveTab(tabParam);
      if (tabParam === "home") setHomeView("main");
      if (tabParam === "ecosystem") setEcosystemSection("main");
      if (tabParam === "account") setAccountView("main");
      params.delete("tab");
      const nextUrl = params.toString()
        ? `${window.location.pathname}?${params.toString()}`
        : window.location.pathname;
      window.history.replaceState({}, "", nextUrl);
    }
  }, []);
  const [homeView, setHomeView] = useState<
    "main" | "validate-members" | "create-news" | "moderate-news"
  >("main");
  const [homeActionsOpen, setHomeActionsOpen] = useState(false);
  const [accountView, setAccountView] = useState<AccountSubViewMode>("main");
  const [burgerOpen, setBurgerOpen] = useState(false);
  const [ecosystemSection, setEcosystemSection] =
    useState<EcosystemSection>("main");
  const [showManageQr, setShowManageQr] = useState(false);
  const [pendingValidationCount, setPendingValidationCount] = useState(0);
  const [unreviewedNewsCount, setUnreviewedNewsCount] = useState(0);
  const [onHoldNewsCount, setOnHoldNewsCount] = useState(0);
  const [myOnHoldNewsCount, setMyOnHoldNewsCount] = useState(0);
  const [myPublishedNews, setMyPublishedNews] = useState<NewsItem[]>([]);
  const [favoriteNewsCount, setFavoriteNewsCount] = useState(0);
  const [newsRefreshSignal, setNewsRefreshSignal] = useState(0);

  useEffect(() => {
    const syncFavCount = () => {
      setFavoriteNewsCount(loadFavoriteNews(membership.memberAddress).length);
    };
    syncFavCount();
    window.addEventListener(FAVORITES_CHANGED_EVENT, syncFavCount);
    window.addEventListener("storage", syncFavCount);
    return () => {
      window.removeEventListener(FAVORITES_CHANGED_EVENT, syncFavCount);
      window.removeEventListener("storage", syncFavCount);
    };
  }, [membership.memberAddress, activeTab, accountView]);
  const [memberServerActive, setMemberServerActive] = useState<boolean | null>(
    null,
  );

  // Server-resolved roles (works in PoC/AA mode and synced with deploy.ts)
  const [serverRoles, setServerRoles] = useState<{
    isDefaultAdmin: boolean;
    isModerator: boolean;
  }>({ isDefaultAdmin: false, isModerator: false });

  useEffect(() => {
    let cancelled = false;
    fetch(
      `/api/auth/roles?address=${encodeURIComponent(membership.memberAddress)}`,
      { cache: "no-store" },
    )
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: { isDefaultAdmin?: boolean; isModerator?: boolean } | null,
        ) => {
          if (!cancelled && data) {
            setServerRoles({
              isDefaultAdmin: Boolean(data.isDefaultAdmin),
              isModerator: Boolean(data.isModerator),
            });
          }
        },
      )
      .catch(() => {
        // Ignore
      });
    return () => {
      cancelled = true;
    };
  }, [membership.memberAddress]);

  // On-chain role verification on MembershipRegistry
  const { data: onChainRegistryAdmin } = useReadContract({
    chainId: activeChainId,
    address: CONTRACT_ADDRESSES.MembershipRegistry,
    abi: MEMBERSHIP_REGISTRY_ABI,
    functionName: "hasRole",
    args: [DEFAULT_ADMIN_ROLE_HASH, membership.memberAddress],
  });

  const { data: onChainRegistryMod } = useReadContract({
    chainId: activeChainId,
    address: CONTRACT_ADDRESSES.MembershipRegistry,
    abi: MEMBERSHIP_REGISTRY_ABI,
    functionName: "hasRole",
    args: [MODERATOR_ROLE_HASH, membership.memberAddress],
  });

  const { data: onChainMemberActive } = useReadContract({
    chainId: activeChainId,
    address: CONTRACT_ADDRESSES.MembershipRegistry,
    abi: MEMBERSHIP_REGISTRY_ABI,
    functionName: "isActive",
    args: [membership.memberAddress],
  });

  const isDefaultAdmin = Boolean(
    onChainRegistryAdmin || serverRoles.isDefaultAdmin,
  );
  const isModerator = Boolean(onChainRegistryMod || serverRoles.isModerator);
  const canManageActions = isDefaultAdmin || isModerator;

  const refreshValidationCounts = () => {
    fetch("/api/actors?includeInactive=true", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            actors?: Array<{
              address: string;
              memberType: number;
              isActive?: boolean;
            }>;
            otherActors?: Array<{
              address: string;
              memberType: number;
              isActive?: boolean;
            }>;
          } | null,
        ) => {
          if (!data) return;
          const all = [...(data.actors ?? []), ...(data.otherActors ?? [])];
          const pending = all.filter(
            (a) =>
              requiresFoundationValidation(a.memberType) &&
              a.isActive === false,
          ).length;
          setPendingValidationCount(pending);

          const selfRecord = all.find(
            (a) =>
              a.address.toLowerCase() ===
              membership.memberAddress.toLowerCase(),
          );
          if (selfRecord && typeof selfRecord.isActive === "boolean") {
            setMemberServerActive(selfRecord.isActive);
          }
        },
      )
      .catch(() => {
        // Ignore
      });
  };

  useEffect(() => {
    refreshValidationCounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membership.memberAddress, homeView, activeTab]);

  const isCurrentMemberPendingValidation =
    membership.cardId !== "0" &&
    requiresFoundationValidation(membership.memberType) &&
    onChainMemberActive !== true &&
    (memberServerActive === false ||
      (memberServerActive === null && membership.isActive === false));

  const isMemberActiveForInvite =
    onChainMemberActive !== undefined
      ? Boolean(onChainMemberActive)
      : !isCurrentMemberPendingValidation && membership.isActive !== false;

  const canCreateNewsType = canPublishNewsMemberType(membership.memberType);
  const canCreateNews =
    canManageActions ||
    (canCreateNewsType && !isCurrentMemberPendingValidation);
  const showHomeActionsBlock = canManageActions || canCreateNewsType;

  const refreshNewsCounts = () => {
    if (canManageActions) {
      fetch(
        `/api/news?scope=moderation&actorAddress=${encodeURIComponent(membership.memberAddress)}`,
        { cache: "no-store" },
      )
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              unreviewedCount?: number;
              recentUnvalidatedCount?: number;
              onHoldCount?: number;
              disabledCount?: number;
            } | null,
          ) => {
            if (!data) return;
            setUnreviewedNewsCount(
              data.recentUnvalidatedCount ?? data.unreviewedCount ?? 0,
            );
            setOnHoldNewsCount(
              (data.onHoldCount ?? 0) + (data.disabledCount ?? 0),
            );
          },
        )
        .catch(() => {
          // Ignore
        });
    }

    fetch(
      `/api/news?scope=mine&authorAddress=${encodeURIComponent(membership.memberAddress)}`,
      { cache: "no-store" },
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: NewsItem[] } | null) => {
        if (!data?.items) return;
        setMyOnHoldNewsCount(
          data.items.filter((item) => item.status === "on_hold").length,
        );
        setMyPublishedNews(
          data.items.filter((item) => item.status === "published"),
        );
      })
      .catch(() => {
        // Ignore
      });
  };

  useEffect(() => {
    refreshNewsCounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membership.memberAddress, canManageActions, canCreateNewsType, homeView, activeTab]);

  // Client-side QR state (Scanner first so members can immediately scan exhibitions/articles)
  const [qrMode, setQrMode] = useState<"scan" | "static" | "dynamic">("scan");
  const [dynamicQrPayload, setDynamicQrPayload] = useState<string | null>(null);
  const [dynamicDeadline, setDynamicDeadline] = useState<number | null>(null);
  const [signError, setSignError] = useState<string | null>(null);

  // Scanned cultural actions persisted in localStorage per member
  const [scannedActivities, setScannedActivities] = useState<
    RecordedActivityItem[]
  >([]);

  const activityStorageKey = `alize_activity_${membership.memberAddress.toLowerCase()}`;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(activityStorageKey);
      if (raw) {
        setScannedActivities(JSON.parse(raw) as RecordedActivityItem[]);
      }
    } catch {
      // Ignore storage errors
    }
  }, [activityStorageKey]);

  const handleActionRecorded = (item: RecordedActivityItem) => {
    setScannedActivities((prev) => {
      const next = [item, ...prev];
      try {
        window.localStorage.setItem(activityStorageKey, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
    if (item.mode === "onchain") {
      void refetchIrc();
      void refetchIce();
    }
  };

  const typeMeta = getMemberTypeMeta(membership.memberType);
  const localizedTypeTitle = t(`memberTypes.${typeMeta.key}.title`);
  const initials = getInitials(membership.name, membership.sigle);

  const { data: ircRaw, refetch: refetchIrc } = useReadContract({
    chainId: activeChainId,
    address: CONTRACT_ADDRESSES.ResilienceIndex,
    abi: RESILIENCE_INDEX_ABI,
    functionName: "getIrcScore",
    args: [membership.memberAddress],
  });

  const { data: iceRaw, refetch: refetchIce } = useReadContract({
    chainId: activeChainId,
    address: CONTRACT_ADDRESSES.ResilienceIndex,
    abi: RESILIENCE_INDEX_ABI,
    functionName: "getIceScore",
    args: [membership.memberAddress],
  });

  const activityIrcDelta = scannedActivities.reduce((sum, item) => {
    if (item.actionKind === "NEWS_PUBLISH" || item.mode === "onchain") {
      return sum;
    }
    return sum + (item.actionKind === "NEWS_SHARE" ? 0.8 : 1.0);
  }, 0);
  const activityIceDelta = scannedActivities.reduce((sum, item) => {
    if (item.actionKind === "NEWS_PUBLISH" || item.mode === "onchain") {
      return sum;
    }
    return sum + (item.actionKind === "NEWS_SHARE" ? 1.2 : 1.5);
  }, 0);

  // Anti-editorial-farming: publication alone does not add local IRC credit
  // (editorial quality acts as a latent multiplier unlocked on verified scans & shares).
  const publishedNewsIrcDelta = myPublishedNews.reduce((sum, item) => {
    if (item.onChainRecorded || !item.ircCredited || !item.ircDelta) return sum;
    return sum + item.ircDelta;
  }, 0);

  const ircBase = ircRaw ? Number(ircRaw) / 100 : 50.0;
  const iceBase = iceRaw ? Number(iceRaw) / 100 : 50.0;

  const ircPercent = Math.min(
    100,
    ircBase + activityIrcDelta + publishedNewsIrcDelta,
  ).toFixed(1);
  const icePercent = Math.min(100, iceBase + activityIceDelta).toFixed(1);

  const staticQrPayload = JSON.stringify({
    protocol: "alize-chain",
    type: "membership-card",
    cardId: membership.cardId,
    member: membership.memberAddress,
    memberType: typeMeta.key,
    geo: `${membership.location.countryCode}-${membership.location.departmentCode || "NAT"}`,
  });

  const handleGenerateDynamicQr = async () => {
    setSignError(null);
    setSigningDynamicQr(true);
    const nowSec = Math.floor(Date.now() / 1000);
    const deadline = nowSec + 300;
    const nonce = BigInt(nowSec * 1000 + Math.floor(Math.random() * 999));

    try {
      const aaIdentifier = `${session.authMethod}:${session.email || session.address}`;
      let memberAddress: Address = membership.memberAddress;

      if (
        session.authMethod !== "metamask" &&
        AA_CONFIG.isConfigured &&
        publicClient
      ) {
        const resolved = await resolveRealSmartAccountAddress(
          publicClient,
          aaIdentifier,
        );
        memberAddress = resolved.smartAccountAddress;
      }

      let cardId = BigInt(membership.cardId || "0");
      if (publicClient) {
        try {
          const onChainCardId = await publicClient.readContract({
            address: CONTRACT_ADDRESSES.MembershipCard,
            abi: MEMBERSHIP_CARD_ABI,
            functionName: "cardOf",
            args: [memberAddress],
          });
          if (onChainCardId > 0n) {
            cardId = onChainCardId;
          }
        } catch {
          // Keep stored cardId
        }
      }

      const requestMessage = {
        member: memberAddress,
        cardId,
        serviceId: BigInt(selectedDynamicServiceId),
        venue: zeroAddress,
        location: {
          countryCode: encodeCountryCode(membership.location.countryCode),
          regionCode: encodeRegionCode(
            membership.location.regionCode ??
              resolveRegionCode(
                membership.location.countryCode,
                membership.location.departmentCode,
              ),
          ),
          subdivisionCode: encodeSubdivisionCode(
            membership.location.departmentCode,
          ),
        },
        nonce,
        deadline: BigInt(deadline),
      };

      const domain = {
        name: "AlizeActionValidator",
        version: "1",
        chainId: activeChainId,
        verifyingContract: CONTRACT_ADDRESSES.ActionValidator,
      } as const;

      let signature: Hex;
      if (session.authMethod === "metamask") {
        if (!isConnected) {
          throw new Error(
            "Connectez MetaMask pour signer votre QR Code dynamique EIP-712.",
          );
        }
        await ensureActiveChainInWallet();
        signature = await signTypedDataAsync({
          domain,
          types: ACTION_VALIDATOR_TYPES,
          primaryType: "AccessRequest",
          message: requestMessage,
        });
      } else {
        const owner = deriveAASessionOwner(aaIdentifier);
        signature = await owner.signTypedData({
          domain,
          types: ACTION_VALIDATOR_TYPES,
          primaryType: "AccessRequest",
          message: requestMessage,
        });
      }

      const svcOpt = ACTION_SERVICE_OPTIONS.find(
        (s) => s.serviceId === selectedDynamicServiceId,
      );

      setDynamicDeadline(deadline);
      setDynamicQrPayload(
        JSON.stringify({
          protocol: "alize-chain",
          type: "action-request-eip712",
          request: {
            member: requestMessage.member,
            cardId: requestMessage.cardId.toString(),
            serviceId: requestMessage.serviceId.toString(),
            venue: requestMessage.venue,
            location: requestMessage.location,
            nonce: requestMessage.nonce.toString(),
            deadline: requestMessage.deadline.toString(),
          },
          signature,
          meta: {
            memberName: membership.name,
            serviceLabel: svcOpt
              ? locale === "fr"
                ? svcOpt.labelFr
                : svcOpt.labelEn
              : `Service #${selectedDynamicServiceId}`,
            locationLabel: `${membership.location.countryCode}-${membership.location.departmentCode || "NAT"}`,
          },
        }),
      );
    } catch (err) {
      setSignError(formatActionValidatorError(err));
    } finally {
      setSigningDynamicQr(false);
    }
  };

  const selectTab = (tab: DAppTab) => {
    setActiveTab(tab);
    setShowManageQr(false);
    if (tab === "home") {
      setHomeView("main");
    }
    if (tab === "account") {
      setAccountView("main");
    }
    if (tab === "ecosystem") {
      setEcosystemSection("main");
    }
  };

  const desktopEcosystemSubLinks: {
    id: EcosystemSection;
    label: string;
  }[] = [
    { id: "directory", label: t("dapp.ecosystem.menu.directoryTitle") },
    { id: "news", label: t("dapp.ecosystem.menu.newsTitle") },
    { id: "campaign", label: t("dapp.ecosystem.menu.campaignTitle") },
    { id: "sponsorship", label: t("dapp.ecosystem.menu.sponsorshipTitle") },
    { id: "irc", label: t("dapp.home.ircLabel") },
    { id: "icc", label: t("dapp.home.iceLabel") },
  ];

  const totalAdminAlerts =
    (canManageActions ? pendingValidationCount + unreviewedNewsCount : 0) +
    (!canManageActions ? myOnHoldNewsCount : 0);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white text-neutral-950 transition-colors duration-200 dark:bg-neutral-950 dark:text-neutral-50 lg:flex-row">
      {/* Desktop persistent left sidebar */}
      <aside
        aria-label="Navigation desktop"
        className="hidden shrink-0 flex-col justify-between border-r border-neutral-100 bg-neutral-50/80 p-5 transition-colors duration-200 dark:border-neutral-800 dark:bg-neutral-900/60 lg:flex lg:w-[272px]"
      >
        <div className="space-y-6">
          {/* Brand & territory */}
          <div className="flex items-center gap-3 px-1">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-950 text-white shadow-sm dark:bg-white dark:text-neutral-950">
              <AlizeLogoMark className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-[16px] font-bold tracking-tight text-neutral-950 dark:text-white">
                Alize Chain
              </div>
              <div className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                {membership.location.communeName} (
                {membership.location.departmentCode ||
                  membership.location.countryCode}
                )
              </div>
            </div>
          </div>

          {/* Primary Action CTA: Agir / QR IRC-ICE */}
          <button
            type="button"
            onClick={() => selectTab("qr")}
            className={`flex w-full items-center justify-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-semibold transition active:scale-[0.99] ${
              activeTab === "qr"
                ? "bg-black text-white shadow-sm dark:bg-white dark:text-black"
                : "bg-[#00A4EB] text-white shadow-[0_6px_18px_rgba(0,164,235,0.26)] hover:opacity-95 dark:bg-[#14C0EB] dark:text-black dark:shadow-none"
            }`}
          >
            <QrCode className="h-4 w-4" strokeWidth={2.2} />
            <span>
              {t("dapp.nav.ircIce")} • {t("dapp.qr.title")}
            </span>
          </button>

          {/* Main navigation links */}
          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => selectTab("home")}
              className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                activeTab === "home"
                  ? "bg-white text-[#00A4EB] shadow-[0_2px_10px_rgba(0,0,0,0.05)] dark:bg-neutral-800 dark:text-[#14C0EB] dark:shadow-none"
                  : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-800/60 dark:hover:text-white"
              }`}
            >
              <span className="flex items-center gap-3">
                <Home className="h-4 w-4" strokeWidth={1.9} />
                <span>{t("dapp.nav.home")}</span>
              </span>
              {totalAdminAlerts > 0 && (
                <span className="rounded-full bg-[#00A4EB] px-2 py-0.5 text-[10px] font-bold text-white dark:bg-[#14C0EB] dark:text-black">
                  {totalAdminAlerts}
                </span>
              )}
            </button>

            <div>
              <button
                type="button"
                onClick={() => selectTab("ecosystem")}
                className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  activeTab === "ecosystem"
                    ? "bg-white text-[#00A4EB] shadow-[0_2px_10px_rgba(0,0,0,0.05)] dark:bg-neutral-800 dark:text-[#14C0EB] dark:shadow-none"
                    : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-800/60 dark:hover:text-white"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Orbit className="h-4 w-4" strokeWidth={1.9} />
                  <span>{t("dapp.nav.ecosystem")}</span>
                </span>
              </button>

              {/* Quick Ecosystem sub-navigation on desktop */}
              <div className="mt-1 ml-5 space-y-0.5 border-l border-neutral-200 pl-3 dark:border-neutral-800">
                {desktopEcosystemSubLinks.map((sub) => {
                  const isSubActive =
                    activeTab === "ecosystem" && ecosystemSection === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        setActiveTab("ecosystem");
                        setEcosystemSection(sub.id);
                      }}
                      className={`block w-full truncate rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
                        isSubActive
                          ? "text-[#00A4EB] dark:text-[#14C0EB]"
                          : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800/60 dark:hover:text-white"
                      }`}
                    >
                      {sub.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => selectTab("activity")}
              className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                activeTab === "activity"
                  ? "bg-white text-[#00A4EB] shadow-[0_2px_10px_rgba(0,0,0,0.05)] dark:bg-neutral-800 dark:text-[#14C0EB] dark:shadow-none"
                  : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-800/60 dark:hover:text-white"
              }`}
            >
              <span className="flex items-center gap-3">
                <Newspaper className="h-4 w-4" strokeWidth={1.9} />
                <span>{t("dapp.nav.activity")}</span>
              </span>
              {scannedActivities.length > 0 && (
                <span className="rounded-full bg-neutral-200/80 px-2 py-0.5 text-[10px] font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                  {scannedActivities.length + 1}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => selectTab("account")}
              className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                activeTab === "account"
                  ? "bg-white text-[#00A4EB] shadow-[0_2px_10px_rgba(0,0,0,0.05)] dark:bg-neutral-800 dark:text-[#14C0EB] dark:shadow-none"
                  : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-800/60 dark:hover:text-white"
              }`}
            >
              <span className="flex items-center gap-3">
                <User className="h-4 w-4" strokeWidth={1.9} />
                <span>{t("dapp.nav.account")}</span>
              </span>
            </button>
          </nav>
        </div>

        {/* Bottom sidebar controls: Invite Friend, Language, Theme & Member quick profile */}
        <div className="space-y-3 border-t border-neutral-200/70 pt-4 dark:border-neutral-800">
          <InviteFriendCompactCard
            memberAddress={membership.memberAddress}
            isMemberActive={isMemberActiveForInvite}
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLocale(locale === "fr" ? "en" : "fr")}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs font-medium text-neutral-700 transition hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{locale.toUpperCase()}</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label={t("dapp.settings.appearance")}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs font-medium text-neutral-700 transition hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
            >
              {theme === "dark" ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
              <span>
                {theme === "dark"
                  ? t("dapp.settings.lightMode")
                  : t("dapp.settings.darkMode")}
              </span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-2xl border border-neutral-200/80 bg-white p-2.5 dark:border-neutral-800 dark:bg-neutral-900">
            <button
              type="button"
              onClick={() => {
                setActiveTab("account");
                setAccountView("manage");
              }}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
            >
              {membership.avatarUrl ? (
                <img
                  src={membership.avatarUrl}
                  alt={membership.name}
                  className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-neutral-200 dark:ring-neutral-700"
                />
              ) : (
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black text-xs font-semibold text-white dark:bg-white dark:text-black">
                  {initials}
                </div>
              )}
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-neutral-950 dark:text-white">
                  {membership.name}
                </div>
                <div className="truncate text-[10px] text-neutral-500 dark:text-neutral-400">
                  {localizedTypeTitle}
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("account");
                setAccountView("settings");
              }}
              aria-label={t("dapp.settings.title")}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile-web compact top bar with Burger Menu (mirrors React Native app) */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-neutral-100 bg-white px-4 dark:border-neutral-800 dark:bg-neutral-950 lg:hidden">
        <div className="flex items-center gap-2">
          <AlizeLogoMark className="h-5 w-5 text-neutral-950 dark:text-white" />
          <div className="flex items-baseline gap-1.5 leading-none">
            <span className="text-[15px] font-bold tracking-tight text-neutral-950 dark:text-white">
              Alize
            </span>
            <span className="text-[11px] font-light tracking-wider text-neutral-500 dark:text-neutral-400">
              ALZE
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setBurgerOpen(true)}
          aria-label="Menu"
          className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 transition hover:bg-neutral-100 dark:text-white dark:hover:bg-neutral-800"
        >
          <Menu className="h-5 w-5" strokeWidth={2} />
        </button>
      </header>

      <WebBurgerMenu
        open={burgerOpen}
        onClose={() => setBurgerOpen(false)}
        session={session}
        membership={membership}
        initials={initials}
        isMemberActive={isMemberActiveForInvite}
        onSignOut={onSignOut}
      />

      {/* Main scrollable content area */}
      <div className="alize-scroll min-h-0 flex-1 overflow-y-auto">
        {/* ACCOUNT TAB (Screen 09) */}
        {activeTab === "account" && accountView === "main" && (
          <div className="px-4 pt-3 pb-8 lg:mx-auto lg:max-w-4xl lg:px-8 lg:py-8">
            {/* Top-right Settings gear icon matching Screen 09 */}
            <div className="mb-3 flex items-center justify-between lg:mb-6">
              <h1 className="hidden text-2xl font-bold tracking-tight lg:block">
                {t("dapp.nav.account")}
              </h1>
              <button
                type="button"
                onClick={() => setAccountView("settings")}
                aria-label={t("dapp.settings.title")}
                className="ml-auto flex h-10 w-10 items-center justify-center rounded-full text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
              >
                <Settings className="h-6 w-6" strokeWidth={1.7} />
              </button>
            </div>

            <div className="lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
            <div className="lg:col-span-5">
            {/* Profile Card matching Screen 09 */}
            <button
              type="button"
              onClick={() => setAccountView("manage")}
              className="flex w-full items-center justify-between gap-4 rounded-2xl border border-neutral-100 bg-white px-5 py-5 text-left shadow-[0_6px_24px_rgba(0,0,0,0.07)] transition hover:shadow-[0_8px_28px_rgba(0,0,0,0.11)] active:scale-[0.99] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none"
            >
              <div className="flex min-w-0 items-center gap-4">
                {membership.avatarUrl ? (
                  <img
                    src={membership.avatarUrl}
                    alt={membership.name}
                    className="h-14 w-14 shrink-0 rounded-full object-cover ring-1 ring-neutral-200 dark:ring-neutral-700"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-black text-[20px] font-medium tracking-wide text-white dark:bg-white dark:text-black">
                    {initials}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="truncate text-[19px] font-bold tracking-tight text-neutral-950 dark:text-white">
                    {membership.name}
                  </div>
                  <div className="mt-0.5 text-[14px] text-neutral-500 dark:text-neutral-400">
                    {t("dapp.account.manageAccount")}
                  </div>
                </div>
              </div>
              <ChevronRight
                className="h-5 w-5 shrink-0 text-neutral-800 dark:text-neutral-300"
                strokeWidth={2}
              />
            </button>
            </div>

            {/* Account shortcuts: Activité -> Parrainage -> Indice ICE -> Coffre Alize */}
            <div className="mt-5 divide-y divide-neutral-100 overflow-hidden rounded-2xl border border-neutral-100 bg-white shadow-[0_6px_24px_rgba(0,0,0,0.06)] dark:divide-neutral-800 dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none lg:col-span-7 lg:mt-0">
              {(
                [
                  {
                    key: "activity" as const,
                    icon: Newspaper,
                    title: t("dapp.account.menu.activityTitle"),
                    subtitle: t("dapp.account.menu.activitySubtitle"),
                    badge:
                      scannedActivities.length > 0
                        ? String(scannedActivities.length + 1)
                        : undefined,
                  },
                  {
                    key: "favorites" as const,
                    icon: Bookmark,
                    title: t("dapp.account.menu.favoritesTitle"),
                    subtitle: t("dapp.account.menu.favoritesSubtitle"),
                    badge:
                      favoriteNewsCount > 0
                        ? String(favoriteNewsCount)
                        : undefined,
                  },
                  {
                    key: "sponsorship" as const,
                    icon: HeartHandshake,
                    title: t("dapp.account.menu.sponsorshipTitle"),
                    subtitle: membership.boostBeneficiaryName
                      ? `${membership.boostBeneficiaryName} • ${
                          membership.donationShareBps === 0
                            ? t("boost.zeroPercentLoan")
                            : `${(membership.donationShareBps ?? 0) / 100}%`
                        }`
                      : t("dapp.account.menu.sponsorshipSubtitle"),
                    badge: membership.boostBeneficiaryName ? "35%" : undefined,
                  },
                  {
                    key: "ice" as const,
                    icon: TrendingUp,
                    title: t("dapp.account.menu.iceTitle"),
                    subtitle: t("dapp.account.menu.iceSubtitle"),
                    badge: `${icePercent}%`,
                  },
                  {
                    key: "vault" as const,
                    icon: Vault,
                    title: t("dapp.account.menu.vaultTitle"),
                    subtitle: t("dapp.account.menu.vaultSubtitle"),
                    badge: "ALZE",
                  },
                ] as const
              ).map((entry) => {
                const Icon = entry.icon;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => setAccountView(entry.key)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-4 text-left transition hover:bg-neutral-50 active:bg-neutral-100 dark:hover:bg-neutral-800/70"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100">
                        <Icon className="h-5 w-5" strokeWidth={1.8} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[15px] font-semibold text-neutral-950 dark:text-white">
                          {entry.title}
                        </div>
                        <div className="truncate text-xs text-neutral-500 dark:text-neutral-400">
                          {entry.subtitle}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {entry.badge && (
                        <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                          {entry.badge}
                        </span>
                      )}
                      <ChevronRight
                        className="h-4 w-4 text-neutral-400 dark:text-neutral-500"
                        strokeWidth={2}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
            </div>
          </div>
        )}

        {/* ACCOUNT DETAIL SUB-VIEWS (Activité, Favoris, Parrainage, Indice ICE, Coffre Alize) */}
        {activeTab === "account" &&
          (accountView === "activity" ||
            accountView === "favorites" ||
            accountView === "sponsorship" ||
            accountView === "ice" ||
            accountView === "vault") && (
            <AccountSubView
              section={accountView}
              membership={membership}
              icePercent={icePercent}
              scannedActivities={scannedActivities}
              isMemberActive={isMemberActiveForInvite}
              onBack={() => setAccountView("main")}
            />
          )}

        {/* ACCOUNT MANAGEMENT SUB-VIEW */}
        {activeTab === "account" && accountView === "manage" && (
          <div className="flex flex-col">
            <div className="relative flex h-12 items-center justify-center border-b border-neutral-100 px-4 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => {
                  setShowManageQr(false);
                  setAccountView("main");
                }}
                aria-label={t("common.back")}
                className="absolute left-3 flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 transition hover:bg-neutral-100 dark:text-white dark:hover:bg-neutral-800"
              >
                <ChevronLeft className="h-5 w-5" strokeWidth={2.2} />
              </button>
              <span className="text-[15px] font-semibold">
                {t("dapp.account.manageAccount")}
              </span>
            </div>

            <div className="space-y-4 px-5 py-5 lg:mx-auto lg:w-full lg:max-w-3xl lg:px-8 lg:py-8">
              {/* Member SBT Summary */}
              <div className="rounded-2xl bg-neutral-950 p-5 text-white dark:border dark:border-neutral-800 dark:bg-neutral-900">
                <div className="flex items-center justify-between text-xs text-neutral-400">
                  <span>
                    {t("dapp.account.cardNumber", { id: membership.cardId })}
                  </span>
                  <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium text-white">
                    {localizedTypeTitle}
                  </span>
                </div>
                <div className="mt-2.5 flex items-end justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-xl font-bold">
                      {membership.name}{" "}
                      {membership.sigle && (
                        <span className="font-normal text-neutral-400">
                          {membership.sigle}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-neutral-300">
                      {membership.location.communeName} (
                      {membership.location.countryCode}-
                      {membership.location.departmentCode || "NAT"})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowManageQr((v) => !v)}
                    aria-label={t("dapp.qr.staticTab")}
                    aria-pressed={showManageQr}
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition active:scale-95 ${
                      showManageQr
                        ? "bg-white text-black"
                        : "bg-transparent text-white hover:text-neutral-300"
                    }`}
                  >
                    <QrCode className="h-5 w-5" strokeWidth={1.9} />
                  </button>
                </div>
              </div>

              {showManageQr ? (
                /* Member QR Code view replacing everything below the black card */
                <div className="flex flex-col items-center space-y-5 pt-2">
                  <div className="flex w-full flex-col items-center rounded-2xl border border-neutral-200 bg-white p-6 shadow-[0_6px_24px_rgba(0,0,0,0.06)] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none">
                    <div className="rounded-2xl bg-white p-3">
                      <QRCodeSVG
                        value={staticQrPayload}
                        size={216}
                        level="M"
                      />
                    </div>
                    <p className="mt-3 text-center text-xs text-neutral-500 dark:text-neutral-400">
                      {t("dapp.qr.staticHint")}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowManageQr(false)}
                    className="w-full rounded-xl bg-black py-3.5 text-[15px] font-medium text-white transition hover:bg-neutral-800 active:scale-[0.99] dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                  >
                    {t("common.back")}
                  </button>
                </div>
              ) : (
                <>
                  {/* Technical details */}
                  <div className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4 text-[13px] dark:border-neutral-800 dark:bg-neutral-900">
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-500 dark:text-neutral-400">
                        {t("dapp.account.accountType")}
                      </span>
                      <span className="font-medium text-right">
                        {session.accountKind === "smart_account"
                          ? t("dapp.account.aaLabel")
                          : t("dapp.account.classicLabel")}
                      </span>
                    </div>
                    {session.email && (
                      <div className="flex justify-between gap-2">
                        <span className="text-neutral-500 dark:text-neutral-400">
                          Email
                        </span>
                        <span className="truncate font-medium">
                          {session.email}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-500 dark:text-neutral-400">
                        {t("dapp.account.walletAddress")}
                      </span>
                      <span className="font-mono text-xs">
                        {shortenAddress(membership.memberAddress)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-500 dark:text-neutral-400">
                        {t("dapp.account.vaultAddress")}
                      </span>
                      <span className="font-mono text-xs">
                        {shortenAddress(membership.walletAddress)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-500 dark:text-neutral-400">
                        {t("dapp.account.territory")}
                      </span>
                      <span className="font-medium">
                        {membership.location.postalCode}{" "}
                        {membership.location.communeName}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2.5 pt-2">
                    <button
                      type="button"
                      onClick={onStartNewOnboarding}
                      className="w-full rounded-xl border border-neutral-200 bg-white py-3 text-sm font-medium text-neutral-900 transition hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white dark:hover:bg-neutral-800"
                    >
                      {t("dapp.account.newOnboarding")}
                    </button>

                    <button
                      type="button"
                      onClick={onSignOut}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50/70 py-3 text-sm font-medium text-red-700 transition hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-400"
                    >
                      <LogOut className="h-4 w-4" />
                      <span>{t("dapp.account.signOut")}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* SETTINGS SUB-VIEW (Language + Light/Dark mode) */}
        {activeTab === "account" && accountView === "settings" && (
          <div className="flex flex-col">
            <div className="relative flex h-12 items-center justify-center border-b border-neutral-100 px-4 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setAccountView("main")}
                aria-label={t("common.back")}
                className="absolute left-3 flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 transition hover:bg-neutral-100 dark:text-white dark:hover:bg-neutral-800"
              >
                <ChevronLeft className="h-5 w-5" strokeWidth={2.2} />
              </button>
              <span className="text-[15px] font-semibold">
                {t("dapp.settings.title")}
              </span>
            </div>

            <div className="space-y-5 px-5 py-5 lg:mx-auto lg:w-full lg:max-w-3xl lg:px-8 lg:py-8">
              {/* Language switcher */}
              <div className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Globe className="h-4 w-4 text-neutral-500" />
                  <span>{t("dapp.settings.language")}</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setLocale("fr")}
                    className={`rounded-xl py-2.5 text-sm font-medium transition ${
                      locale === "fr"
                        ? "bg-black text-white dark:bg-white dark:text-black"
                        : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300"
                    }`}
                  >
                    Français
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocale("en")}
                    className={`rounded-xl py-2.5 text-sm font-medium transition ${
                      locale === "en"
                        ? "bg-black text-white dark:bg-white dark:text-black"
                        : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300"
                    }`}
                  >
                    English
                  </button>
                </div>
              </div>

              {/* Light / Dark mode switcher */}
              <div className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  {theme === "dark" ? (
                    <Moon className="h-4 w-4 text-neutral-400" />
                  ) : (
                    <Sun className="h-4 w-4 text-neutral-500" />
                  )}
                  <span>{t("dapp.settings.appearance")}</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTheme("light")}
                    className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-medium transition ${
                      theme === "light"
                        ? "bg-black text-white dark:bg-white dark:text-black"
                        : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300"
                    }`}
                  >
                    <Sun className="h-4 w-4" />
                    <span>{t("dapp.settings.lightMode")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme("dark")}
                    className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-medium transition ${
                      theme === "dark"
                        ? "bg-black text-white dark:bg-white dark:text-black"
                        : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300"
                    }`}
                  >
                    <Moon className="h-4 w-4" />
                    <span>{t("dapp.settings.darkMode")}</span>
                  </button>
                </div>
              </div>

              <p className="px-1 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                {t("dapp.settings.comingSoon")}
              </p>

              <button
                type="button"
                onClick={onSignOut}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50/70 py-3 text-sm font-medium text-red-700 transition hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-400"
              >
                <LogOut className="h-4 w-4" />
                <span>{t("dapp.account.signOut")}</span>
              </button>
            </div>
          </div>
        )}

        {/* HOME TAB */}
        {activeTab === "home" &&
          homeView === "validate-members" &&
          canManageActions && (
            <MemberValidationPanel
              session={session}
              membership={membership}
              isDefaultAdmin={isDefaultAdmin}
              isModerator={isModerator}
              onStatusChanged={refreshValidationCounts}
              onBack={() => setHomeView("main")}
            />
          )}

        {activeTab === "home" &&
          homeView === "moderate-news" &&
          canManageActions && (
            <NewsModerationPanel
              membership={membership}
              isDefaultAdmin={isDefaultAdmin}
              isModerator={isModerator}
              onNewsChanged={() => {
                refreshNewsCounts();
                setNewsRefreshSignal((n) => n + 1);
                void refetchIrc();
              }}
              onBack={() => setHomeView("main")}
            />
          )}

        {activeTab === "home" &&
          homeView === "create-news" &&
          canCreateNews && (
            <NewsEditorPanel
              membership={membership}
              onNewsChanged={() => {
                refreshNewsCounts();
                setNewsRefreshSignal((n) => n + 1);
                void refetchIrc();
                void refetchIce();
              }}
              onNewsPublished={(payload) => {
                refreshNewsCounts();
                setNewsRefreshSignal((n) => n + 1);
                void refetchIrc();
                void refetchIce();
                if (payload.ircCredited) {
                  handleActionRecorded({
                    id: `news-publish-${payload.item.id}`,
                    title: t("dapp.home.news.publishedActivityTitle", {
                      title: payload.item.title,
                    }),
                    venueName: payload.item.authorName,
                    actionKind: "NEWS_PUBLISH",
                    serviceId: 3,
                    locationLabel: payload.item.locationLabel,
                    mode: payload.onChainRecorded ? "onchain" : "poc_simulated",
                    txHash: payload.onChainTxHash,
                    ircDelta: payload.ircDelta,
                    newsId: payload.item.id,
                    timestamp: payload.item.createdAt,
                  });
                }
              }}
              onBack={() => setHomeView("main")}
            />
          )}

        {activeTab === "home" && homeView === "main" && (
          <div className="space-y-4 px-5 pt-6 pb-8 lg:mx-auto lg:max-w-5xl lg:space-y-6 lg:px-8 lg:py-8">
            <div>
              <h1 className="text-[22px] font-bold tracking-tight lg:text-[28px]">
                {t("dapp.home.welcome", { name: membership.name })}
              </h1>
              <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                {t("dapp.home.subtitle")}
              </p>
            </div>

            {/* Pending Foundation validation notice for support-eligible members */}
            {isCurrentMemberPendingValidation && (
              <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 p-3.5 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">
                    {t("dapp.home.pendingValidationTitle")}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-amber-800/90 dark:text-amber-300/80">
                    {t("dapp.home.pendingValidationDesc")}
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6 lg:space-y-0">
            <div className="space-y-4 lg:order-2 lg:col-span-5">
            {/* Role & publisher gated creation/validation collapsible drawer */}
            {showHomeActionsBlock && (
              <div className="overflow-hidden rounded-2xl border border-neutral-100 bg-neutral-50 text-neutral-950 shadow-[0_4px_18px_rgba(0,0,0,0.05)] dark:border-neutral-800 dark:bg-neutral-900 dark:text-white dark:shadow-none">
                <button
                  type="button"
                  onClick={() => setHomeActionsOpen((prev) => !prev)}
                  aria-expanded={homeActionsOpen}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-neutral-100/80 active:bg-neutral-200/60 dark:hover:bg-white/5 dark:active:bg-white/10 ${
                    homeActionsOpen
                      ? "border-b border-neutral-200/70 dark:border-neutral-800"
                      : ""
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00A4EB] dark:text-[#14C0EB]">
                        <ShieldCheck className="h-4 w-4 shrink-0" />
                        {t("dapp.home.admin.blockTitle")}
                      </span>
                      {homeActionsOpen && isDefaultAdmin && (
                        <span className="rounded-full bg-neutral-200/80 px-2 py-0.5 font-mono text-[9px] font-medium text-neutral-700 dark:bg-white/10 dark:text-neutral-300">
                          DEFAULT_ADMIN_ROLE
                        </span>
                      )}
                      {homeActionsOpen && isModerator && (
                        <span className="rounded-full bg-neutral-200/80 px-2 py-0.5 font-mono text-[9px] font-medium text-neutral-700 dark:bg-white/10 dark:text-neutral-300">
                          MODERATOR_ROLE
                        </span>
                      )}
                      {homeActionsOpen && !canManageActions && canCreateNewsType && (
                        <span className="rounded-full bg-neutral-200/80 px-2 py-0.5 text-[9px] font-medium text-neutral-700 dark:bg-white/10 dark:text-neutral-300">
                          {localizedTypeTitle}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                      {t("dapp.home.admin.blockSubtitle")}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {!homeActionsOpen && canManageActions && unreviewedNewsCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#00A4EB] px-2 py-0.5 text-[10px] font-bold text-white dark:bg-[#14C0EB] dark:text-black">
                        <BellRing className="h-2.5 w-2.5" />
                        {unreviewedNewsCount}
                      </span>
                    )}
                    {!homeActionsOpen &&
                      (pendingValidationCount > 0 || myOnHoldNewsCount > 0) && (
                        <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white dark:bg-amber-400 dark:text-black">
                          {canManageActions
                            ? pendingValidationCount
                            : myOnHoldNewsCount}
                        </span>
                      )}
                    <span className="flex items-center justify-center text-neutral-500 dark:text-neutral-400">
                      {homeActionsOpen ? (
                        <Stat1Icon className="h-5 w-5" />
                      ) : (
                        <StatMinus1Icon className="h-5 w-5" />
                      )}
                    </span>
                  </div>
                </button>

                <div
                  className={`grid transition-[grid-template-rows] duration-200 ease-out ${
                    homeActionsOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                  }`}
                >
                  <div className="overflow-hidden">
                    {/* New publication alert banner for moderators & admins */}
                    {canManageActions && unreviewedNewsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setHomeView("moderate-news")}
                        className="flex w-full items-center justify-between gap-2.5 border-b border-[#00A4EB]/25 bg-[#00A4EB]/10 px-4 py-2.5 text-left transition hover:bg-[#00A4EB]/15 dark:border-[#14C0EB]/30 dark:bg-[#14C0EB]/15 dark:hover:bg-[#14C0EB]/20"
                      >
                        <div className="flex min-w-0 items-center gap-2 text-[#00A4EB] dark:text-[#14C0EB]">
                          <BellRing className="h-4 w-4 shrink-0" />
                          <span className="truncate text-xs font-semibold">
                            {t("dapp.home.news.newPublicationAlert", {
                              count: unreviewedNewsCount,
                            })}
                          </span>
                        </div>
                        <span className="shrink-0 rounded-full bg-[#00A4EB] px-2 py-0.5 text-[10px] font-bold text-white dark:bg-[#14C0EB] dark:text-black">
                          {t("dapp.home.news.reviewNowCta")}
                        </span>
                      </button>
                    )}

                    <div className="divide-y divide-neutral-200/70 dark:divide-neutral-800">
                      {canManageActions && (
                        <button
                          type="button"
                          onClick={() => setHomeView("validate-members")}
                          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-neutral-100/80 active:bg-neutral-200/60 dark:hover:bg-white/5 dark:active:bg-white/10"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-neutral-700 ring-1 ring-neutral-200/70 dark:bg-white/10 dark:text-neutral-200 dark:ring-0">
                              <UserCheck className="h-4 w-4" strokeWidth={1.9} />
                            </div>
                            <div className="min-w-0">
                              <div className="text-[14px] font-semibold text-neutral-900 dark:text-white">
                                {t("dapp.home.admin.validateMembersTitle")}
                              </div>
                              <div className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                                {t("dapp.home.admin.validateMembersSubtitle")}
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {pendingValidationCount > 0 && (
                              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white dark:bg-amber-400 dark:text-black">
                                {pendingValidationCount}
                              </span>
                            )}
                            <ChevronRight className="h-4 w-4 text-neutral-400" />
                          </div>
                        </button>
                      )}

                      {canManageActions && (
                        <button
                          type="button"
                          onClick={() => setHomeView("moderate-news")}
                          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-neutral-100/80 active:bg-neutral-200/60 dark:hover:bg-white/5 dark:active:bg-white/10"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-neutral-700 ring-1 ring-neutral-200/70 dark:bg-white/10 dark:text-neutral-200 dark:ring-0">
                              <Megaphone className="h-4 w-4" strokeWidth={1.9} />
                            </div>
                            <div className="min-w-0">
                              <div className="text-[14px] font-semibold text-neutral-900 dark:text-white">
                                {t("dapp.home.news.moderateRowTitle")}
                              </div>
                              <div className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                                {t("dapp.home.news.moderateRowSubtitle")}
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {unreviewedNewsCount > 0 && (
                              <span className="rounded-full bg-[#00A4EB] px-2 py-0.5 text-[10px] font-bold text-white dark:bg-[#14C0EB] dark:text-black">
                                {unreviewedNewsCount}
                              </span>
                            )}
                            {onHoldNewsCount > 0 && (
                              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white dark:bg-amber-400 dark:text-black">
                                {onHoldNewsCount}
                              </span>
                            )}
                            <ChevronRight className="h-4 w-4 text-neutral-400" />
                          </div>
                        </button>
                      )}

                      {(canCreateNewsType || canManageActions) && (
                        <button
                          type="button"
                          disabled={!canCreateNews}
                          onClick={() => setHomeView("create-news")}
                          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-neutral-100/80 active:bg-neutral-200/60 disabled:cursor-not-allowed disabled:opacity-55 dark:hover:bg-white/5 dark:active:bg-white/10"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-neutral-700 ring-1 ring-neutral-200/70 dark:bg-white/10 dark:text-neutral-200 dark:ring-0">
                              <PlusCircle className="h-4 w-4" strokeWidth={1.9} />
                            </div>
                            <div className="min-w-0">
                              <div className="text-[14px] font-semibold text-neutral-900 dark:text-white">
                                {t("dapp.home.news.createRowTitle")}
                              </div>
                              <div className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                                {canCreateNews
                                  ? t("dapp.home.news.createRowSubtitle")
                                  : t("dapp.home.news.createRowLocked")}
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {myOnHoldNewsCount > 0 && (
                              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white dark:bg-amber-400 dark:text-black">
                                {myOnHoldNewsCount}
                              </span>
                            )}
                            <ChevronRight className="h-4 w-4 text-neutral-400" />
                          </div>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Desktop Member Card summary in right column */}
            <div className="hidden rounded-2xl border border-neutral-100 bg-neutral-950 p-5 text-white dark:border-neutral-800 dark:bg-neutral-900 lg:block">
              <div className="flex items-center justify-between text-xs text-neutral-400">
                <span>
                  {t("dapp.account.cardNumber", { id: membership.cardId })}
                </span>
                <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium text-white">
                  {localizedTypeTitle}
                </span>
              </div>
              <div className="mt-3 text-lg font-bold">{membership.name}</div>
              <div className="mt-1 text-xs text-neutral-400">
                {membership.location.communeName} (
                {membership.location.countryCode}-
                {membership.location.departmentCode || "NAT"})
              </div>
              <button
                type="button"
                onClick={() => selectTab("qr")}
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#14C0EB] px-3.5 py-1.5 text-xs font-semibold text-black transition hover:opacity-90"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>{t("dapp.qr.staticTab")}</span>
              </button>
            </div>
            </div>

            <div className="space-y-4 lg:order-1 lg:col-span-7">
            <div className="grid grid-cols-2 gap-3 lg:gap-4">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("ecosystem");
                  setEcosystemSection("irc");
                }}
                className="rounded-2xl border border-neutral-100 bg-white p-4 text-left shadow-[0_4px_18px_rgba(0,0,0,0.05)] transition hover:border-neutral-200 dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none lg:p-5"
              >
                <div className="text-xs text-neutral-500 dark:text-neutral-400">
                  {t("dapp.home.ircLabel")}
                </div>
                <div className="mt-1 text-2xl font-bold lg:text-3xl">{ircPercent}%</div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("ecosystem");
                  setEcosystemSection("icc");
                }}
                className="rounded-2xl border border-neutral-100 bg-white p-4 text-left shadow-[0_4px_18px_rgba(0,0,0,0.05)] transition hover:border-neutral-200 dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none lg:p-5"
              >
                <div className="text-xs text-neutral-500 dark:text-neutral-400">
                  {t("dapp.home.iceLabel")}
                </div>
                <div className="mt-1 text-2xl font-bold lg:text-3xl">{icePercent}%</div>
              </button>
            </div>

            <div className="rounded-2xl border border-neutral-100 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-900 lg:p-5">
              <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                {t("dapp.home.territoryCard")}
              </div>
              <div className="mt-1 text-base font-bold lg:text-lg">
                {membership.location.communeName}{" "}
                <span className="font-normal text-neutral-500">
                  {membership.location.postalCode}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("ecosystem");
                  setEcosystemSection("directory");
                }}
                className="mt-1 text-xs font-medium text-[#00A4EB] hover:underline dark:text-[#14C0EB]"
              >
                {t("dapp.home.nearbyVenues")} : {nearbyVenuesCount}
              </button>
            </div>

            {/* Regional news filtered by IRC rate (matching mockup) */}
            <RegionalNewsSection
              membership={membership}
              refreshSignal={newsRefreshSignal}
              onSeeAll={() => {
                setActiveTab("ecosystem");
                setEcosystemSection("news");
              }}
            />

            {/* Active campaign strip built on the exact same layout */}
            <ActiveCampaignSection
              membership={membership}
              onSeeAll={() => {
                setActiveTab("ecosystem");
                setEcosystemSection("campaign");
              }}
            />

            {/* Desktop quick links to Ecosystem News & Directory */}
            <div className="hidden grid-cols-2 gap-4 lg:grid">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("ecosystem");
                  setEcosystemSection("news");
                }}
                className="flex items-center justify-between rounded-2xl border border-neutral-100 bg-white p-4 text-left shadow-[0_4px_18px_rgba(0,0,0,0.05)] transition hover:border-neutral-200 dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                    <Megaphone className="h-5 w-5" strokeWidth={1.8} />
                  </div>
                  <div>
                    <div className="text-sm font-semibold">
                      {t("dapp.ecosystem.menu.newsTitle")}
                    </div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400">
                      {t("dapp.ecosystem.menu.newsSubtitle")}
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-neutral-400" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab("ecosystem");
                  setEcosystemSection("sponsorship");
                }}
                className="flex items-center justify-between rounded-2xl border border-neutral-100 bg-white p-4 text-left shadow-[0_4px_18px_rgba(0,0,0,0.05)] transition hover:border-neutral-200 dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                    <HeartHandshake className="h-5 w-5" strokeWidth={1.8} />
                  </div>
                  <div>
                    <div className="text-sm font-semibold">
                      {t("dapp.ecosystem.menu.sponsorshipTitle")}
                    </div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400">
                      {t("dapp.ecosystem.menu.sponsorshipSubtitle")}
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-neutral-400" />
              </button>
            </div>
            </div>
            </div>
          </div>
        )}

        {/* ECOSYSTEM TAB */}
        {activeTab === "ecosystem" && (
          <EcosystemView
            section={ecosystemSection}
            onSelectSection={setEcosystemSection}
            session={session}
            membership={membership}
            ircPercent={ircPercent}
            icePercent={icePercent}
            nearbyVenuesCount={nearbyVenuesCount}
            scannedActivities={scannedActivities}
            onActionRecorded={handleActionRecorded}
            onOpenQrScanner={() => selectTab("qr")}
            canCreateNews={canCreateNews}
            onCreateNews={() => {
              setActiveTab("home");
              setHomeView("create-news");
            }}
          />
        )}

        {/* IRC/ICE QR TAB (Center elevated QR button) */}
        {activeTab === "qr" && (
          <div className="space-y-4 px-5 pt-6 pb-8 lg:mx-auto lg:max-w-2xl lg:px-8 lg:py-8">
            <div className="flex items-center justify-between">
              <h1 className="text-[18px] font-bold tracking-tight">
                {t("dapp.qr.title")}
              </h1>
              <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                #{membership.cardId}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-xl bg-neutral-100 p-1 text-xs font-medium dark:bg-neutral-900">
              <button
                type="button"
                onClick={() => setQrMode("scan")}
                className={`rounded-lg py-2 transition ${
                  qrMode === "scan"
                    ? "bg-white text-neutral-950 shadow-xs dark:bg-neutral-800 dark:text-white"
                    : "text-neutral-500"
                }`}
              >
                {t("dapp.qr.scanTab")}
              </button>
              <button
                type="button"
                onClick={() => setQrMode("static")}
                className={`rounded-lg py-2 transition ${
                  qrMode === "static"
                    ? "bg-white text-neutral-950 shadow-xs dark:bg-neutral-800 dark:text-white"
                    : "text-neutral-500"
                }`}
              >
                {t("dapp.qr.staticTab")}
              </button>
              <button
                type="button"
                onClick={() => setQrMode("dynamic")}
                className={`rounded-lg py-2 transition ${
                  qrMode === "dynamic"
                    ? "bg-white text-neutral-950 shadow-xs dark:bg-neutral-800 dark:text-white"
                    : "text-neutral-500"
                }`}
              >
                {t("dapp.qr.dynamicTab")}
              </button>
            </div>

            {qrMode === "scan" ? (
              <QrScannerPanel
                session={session}
                membership={membership}
                onActionRecorded={handleActionRecorded}
              />
            ) : (
              <div className="flex flex-col items-center rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
                {qrMode === "static" ? (
                  <>
                    <div className="rounded-2xl bg-white p-3 shadow-xs">
                      <QRCodeSVG value={staticQrPayload} size={196} level="M" />
                    </div>
                    <p className="mt-3 text-center text-xs text-neutral-500 dark:text-neutral-400">
                      {t("dapp.qr.staticHint")}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="mb-4 w-full">
                      <label className="mb-1.5 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                        {t("dapp.qr.dynamicServiceLabel")}
                      </label>
                      <select
                        value={selectedDynamicServiceId}
                        onChange={(e) => {
                          setSelectedDynamicServiceId(Number(e.target.value));
                          setDynamicQrPayload(null);
                          setDynamicDeadline(null);
                        }}
                        className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-900 outline-none focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
                      >
                        {ACTION_SERVICE_OPTIONS.map((opt) => (
                          <option key={opt.serviceId} value={opt.serviceId}>
                            {locale === "fr" ? opt.labelFr : opt.labelEn}
                          </option>
                        ))}
                      </select>
                    </div>

                    {dynamicQrPayload ? (
                      <>
                        <div className="rounded-2xl bg-white p-3 shadow-xs">
                          <QRCodeSVG
                            value={dynamicQrPayload}
                            size={196}
                            level="L"
                          />
                        </div>
                        <div className="mt-2.5 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          <ShieldCheck className="h-4 w-4" />
                          <span>
                            {t("dapp.qr.validUntil", {
                              time: dynamicDeadline
                                ? new Date(
                                    dynamicDeadline * 1000,
                                  ).toLocaleTimeString(
                                    locale === "fr" ? "fr-FR" : "en-US",
                                  )
                                : "",
                            })}
                          </span>
                        </div>
                      </>
                    ) : (
                      <p className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
                        {t("dapp.qr.dynamicHint")}
                      </p>
                    )}

                    <button
                      type="button"
                      disabled={isSigning || signingDynamicQr}
                      onClick={handleGenerateDynamicQr}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-black px-4 py-2.5 text-xs font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-black"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isSigning || signingDynamicQr ? "animate-spin" : ""}`}
                      />
                      <span>
                        {dynamicQrPayload
                          ? t("dapp.qr.regenerateDynamic")
                          : t("dapp.qr.generateDynamic")}
                      </span>
                    </button>

                    {signError && (
                      <p className="mt-2 text-center text-xs text-red-500">
                        {signError}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* ACTIVITY TAB */}
        {activeTab === "activity" && (
          <div className="space-y-3 px-5 pt-6 pb-8 lg:mx-auto lg:max-w-4xl lg:space-y-5 lg:px-8 lg:py-8">
            <h1 className="text-[20px] font-bold tracking-tight lg:text-2xl">
              {t("dapp.activity.title")}
            </h1>
            <div className="space-y-2.5 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0">
              {scannedActivities.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-neutral-100 bg-white p-4 shadow-[0_4px_16px_rgba(0,0,0,0.04)] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{item.title}</span>
                    <span className="shrink-0 text-[11px] text-neutral-400">
                      {item.locationLabel}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                    {item.venueName} •{" "}
                    {new Date(item.timestamp).toLocaleTimeString(
                      locale === "fr" ? "fr-FR" : "en-US",
                      { hour: "2-digit", minute: "2-digit" },
                    )}
                  </div>
                </div>
              ))}

              <div className="rounded-2xl border border-neutral-100 bg-white p-4 shadow-[0_4px_16px_rgba(0,0,0,0.04)] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none">
                <div className="text-sm font-semibold">
                  {t("dapp.activity.registeredEvent")}
                </div>
                <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                  {localizedTypeTitle} • {membership.location.communeName} (
                  {membership.location.departmentCode})
                </div>
              </div>

              {membership.boostBeneficiaryName && (
                <div className="rounded-2xl border border-neutral-100 bg-white p-4 shadow-[0_4px_16px_rgba(0,0,0,0.04)] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none">
                  <div className="text-sm font-semibold">
                    {t("dapp.activity.boostEvent", {
                      name: membership.boostBeneficiaryName,
                      percent: (membership.donationShareBps ?? 0) / 100,
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Navigation Bar (Mobile / Tablet only, hidden while virtual keyboard is open) */}
      {!hideMobileFooter && (
        <nav
          aria-label="Navigation principale"
          className="relative z-10 shrink-0 border-t border-neutral-100 bg-white px-2 pt-2 pb-4 text-neutral-900 shadow-[0_-4px_18px_rgba(0,0,0,0.05)] transition-colors duration-200 dark:border-neutral-800 dark:bg-black dark:text-white dark:shadow-none lg:hidden"
        >
        <div className="grid grid-cols-5 items-end">
          <button
            type="button"
            onClick={() => selectTab("home")}
            className={`flex flex-col items-center gap-1 py-1 text-[11px] font-medium transition ${
              activeTab === "home"
                ? "text-[#00A4EB] dark:text-[#14C0EB]"
                : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-200 dark:hover:text-white"
            }`}
          >
            <Home className="h-5 w-5" strokeWidth={1.8} />
            <span>{t("dapp.nav.home")}</span>
          </button>

          <button
            type="button"
            onClick={() => selectTab("ecosystem")}
            className={`flex flex-col items-center gap-1 py-1 text-[11px] font-medium transition ${
              activeTab === "ecosystem"
                ? "text-[#00A4EB] dark:text-[#14C0EB]"
                : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-200 dark:hover:text-white"
            }`}
          >
            <Orbit className="h-5 w-5" strokeWidth={1.8} />
            <span>{t("dapp.nav.ecosystem")}</span>
          </button>

          {/* Elevated center circular QR button */}
          <button
            type="button"
            onClick={() => selectTab("qr")}
            className="flex flex-col items-center gap-1 text-[11px] font-medium"
          >
            <span className="-mt-8 flex h-14 w-14 items-center justify-center rounded-full bg-[#00A4EB] text-white shadow-[0_6px_18px_rgba(0,164,235,0.3)] transition active:scale-95 dark:bg-[#14C0EB] dark:text-black dark:shadow-[0_6px_18px_rgba(0,0,0,0.28)]">
              <QrCode className="h-7 w-7" strokeWidth={2} />
            </span>
            <span
              className={
                activeTab === "qr"
                  ? "text-[#00A4EB] dark:text-[#14C0EB]"
                  : "text-neutral-500 dark:text-neutral-200"
              }
            >
              {t("dapp.nav.ircIce")}
            </span>
          </button>

          <button
            type="button"
            onClick={() => selectTab("activity")}
            className={`flex flex-col items-center gap-1 py-1 text-[11px] font-medium transition ${
              activeTab === "activity"
                ? "text-[#00A4EB] dark:text-[#14C0EB]"
                : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-200 dark:hover:text-white"
            }`}
          >
            <Newspaper className="h-5 w-5" strokeWidth={1.8} />
            <span>{t("dapp.nav.activity")}</span>
          </button>

          <button
            type="button"
            onClick={() => selectTab("account")}
            className={`flex flex-col items-center gap-1 py-1 text-[11px] font-medium transition ${
              activeTab === "account"
                ? "text-[#00A4EB] dark:text-[#14C0EB]"
                : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-200 dark:hover:text-white"
            }`}
          >
            <User className="h-5 w-5" strokeWidth={1.8} />
            <span>{t("dapp.nav.account")}</span>
          </button>
        </div>
        </nav>
      )}
    </div>
  );
}
