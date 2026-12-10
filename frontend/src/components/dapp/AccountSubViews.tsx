"use client";

import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  HeartHandshake,
  Lock,
  Sparkles,
  TrendingUp,
  Vault,
} from "lucide-react";
import { formatUnits } from "viem";
import { useReadContract } from "wagmi";
import { useI18n } from "@/i18n/I18nProvider";
import type { StoredMembership } from "@/lib/authAccount";
import {
  ALIZE_TOKEN_ABI,
  ALIZE_WALLET_ABI,
  CONTRACT_ADDRESSES,
} from "@/lib/contracts";
import type { CulturalActionKind } from "@/lib/qrPayload";
import { activeChainId } from "@/lib/wagmi";

const PROBATION_DAYS = 30;
const PROBATION_MS = PROBATION_DAYS * 24 * 60 * 60 * 1000;
const MEMBERSHIP_RETURN_ALZE = 36;
const ACTION_REWARD_ALZE = 2;

const REWARDED_ACTION_KINDS = new Set<CulturalActionKind>([
  "EXHIBITION_VISIT",
  "PRESS_ARTICLE",
  "CONFERENCE",
  "OTHER",
]);
import { getMemberTypeMeta } from "@/lib/memberTypes";
import type { RecordedActivityItem } from "./QrScannerPanel";

export type AccountDetailSection =
  | "activity"
  | "sponsorship"
  | "ice"
  | "vault";

interface AccountSubViewProps {
  section: AccountDetailSection;
  membership: StoredMembership;
  icePercent: string;
  scannedActivities: RecordedActivityItem[];
  onBack: () => void;
}

function SubViewHeader({
  title,
  onBack,
}: {
  title: string;
  onBack: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="relative flex h-12 shrink-0 items-center justify-center border-b border-neutral-100 px-4 dark:border-neutral-800">
      <button
        type="button"
        onClick={onBack}
        aria-label={t("common.back")}
        className="absolute left-3 flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 transition hover:bg-neutral-100 dark:text-white dark:hover:bg-neutral-800"
      >
        <ChevronLeft className="h-5 w-5" strokeWidth={2.2} />
      </button>
      <span className="text-[15px] font-semibold text-neutral-950 dark:text-white">
        {title}
      </span>
    </div>
  );
}

export function AccountSubView({
  section,
  membership,
  icePercent,
  scannedActivities,
  onBack,
}: AccountSubViewProps) {
  const { locale, t } = useI18n();
  const typeMeta = getMemberTypeMeta(membership.memberType);
  const localizedTypeTitle = t(`memberTypes.${typeMeta.key}.title`);

  const canReadWallet =
    section === "vault" &&
    membership.mode === "onchain" &&
    membership.walletAddress !== membership.memberAddress;

  const { data: unlockedRaw } = useReadContract({
    chainId: activeChainId,
    address: membership.walletAddress,
    abi: ALIZE_WALLET_ABI,
    functionName: "unlockedBalance",
    query: { enabled: canReadWallet },
  });

  const { data: lockedRaw } = useReadContract({
    chainId: activeChainId,
    address: membership.walletAddress,
    abi: ALIZE_WALLET_ABI,
    functionName: "lockedBalance",
    query: { enabled: canReadWallet },
  });

  // ActionValidator.validateAction sends +2 ALZE activity rewards directly to memberAddress
  const { data: memberTokenBalanceRaw } = useReadContract({
    chainId: activeChainId,
    address: CONTRACT_ADDRESSES.Alize,
    abi: ALIZE_TOKEN_ABI,
    functionName: "balanceOf",
    args: [membership.memberAddress],
    query: { enabled: canReadWallet },
  });

  // Only QR-validated cultural actions pay +2 ALZE (NEWS_SHARE & NEWS_PUBLISH credit IRC/ICE only)
  const rewardedActivities = scannedActivities.filter((act) =>
    REWARDED_ACTION_KINDS.has(act.actionKind),
  );
  const activityRewardAlze = rewardedActivities.length * ACTION_REWARD_ALZE;

  const createdMs = new Date(membership.createdAt).getTime();
  const probationEndsMs = Number.isFinite(createdMs)
    ? createdMs + PROBATION_MS
    : Date.now() + PROBATION_MS;
  const isInProbationPoc = Date.now() < probationEndsMs;
  const probationDaysLeft = isInProbationPoc
    ? Math.max(
        1,
        Math.ceil((probationEndsMs - Date.now()) / (24 * 60 * 60 * 1000)),
      )
    : 0;

  // Option B (faithful to MembershipRegistry + ActionValidator):
  // - On-chain: unlocked = AlizeWallet.unlockedBalance + Alize.balanceOf(memberAddress), locked = AlizeWallet.lockedBalance
  // - PoC: 36 ALZE membership return is probation-locked for 30 days; +2 ALZE per QR participation is immediately available
  const availableNum =
    unlockedRaw !== undefined
      ? Number(formatUnits(unlockedRaw, 18)) +
        (memberTokenBalanceRaw !== undefined
          ? Number(formatUnits(memberTokenBalanceRaw, 18))
          : 0)
      : isInProbationPoc
        ? activityRewardAlze
        : MEMBERSHIP_RETURN_ALZE + activityRewardAlze;

  const lockedNum =
    lockedRaw !== undefined
      ? Number(formatUnits(lockedRaw, 18))
      : isInProbationPoc
        ? MEMBERSHIP_RETURN_ALZE
        : 0;

  const availableAlze = availableNum.toFixed(2);
  const lockedAlze = lockedNum.toFixed(2);
  const totalAlze = (availableNum + lockedNum).toFixed(2);
  const isMembershipReturnLocked = lockedNum > 0;

  if (section === "activity") {
    return (
      <div className="flex flex-col">
        <SubViewHeader
          title={t("dapp.account.menu.activityTitle")}
          onBack={onBack}
        />
        <div className="space-y-3 px-5 py-5 lg:mx-auto lg:w-full lg:max-w-3xl lg:px-8 lg:py-8">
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
              <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                {item.venueName} •{" "}
                {new Date(item.timestamp).toLocaleDateString(
                  locale === "fr" ? "fr-FR" : "en-US",
                )}{" "}
                {new Date(item.timestamp).toLocaleTimeString(
                  locale === "fr" ? "fr-FR" : "en-US",
                  { hour: "2-digit", minute: "2-digit" },
                )}
              </div>
            </div>
          ))}

          <div className="rounded-2xl border border-neutral-100 bg-white p-4 shadow-[0_4px_16px_rgba(0,0,0,0.04)] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="h-4 w-4 text-neutral-500" />
              <span>{t("dapp.activity.registeredEvent")}</span>
            </div>
            <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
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
    );
  }

  if (section === "sponsorship") {
    const shareLabel =
      membership.donationShareBps === 0
        ? t("boost.zeroPercentLoan")
        : `${(membership.donationShareBps ?? 0) / 100}%`;

    return (
      <div className="flex flex-col">
        <SubViewHeader
          title={t("dapp.account.menu.sponsorshipTitle")}
          onBack={onBack}
        />
        <div className="space-y-4 px-5 py-5 lg:mx-auto lg:w-full lg:max-w-3xl lg:px-8 lg:py-8">
          {/* Highlighted collectivelyBoost row */}
          <div className="rounded-2xl border border-black/10 bg-neutral-950 p-4 text-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#14C0EB]">
                <HeartHandshake className="h-3.5 w-3.5" />
                {t("dapp.account.sections.boostRowTitle")}
              </span>
              <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-medium text-white">
                {t("dapp.account.sections.boostRowBadge")}
              </span>
            </div>

            {membership.boostBeneficiaryName ? (
              <div className="mt-3">
                <div className="text-[16px] font-bold">
                  {membership.boostBeneficiaryName}
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-neutral-300">
                  <span>
                    {t("dapp.account.sections.boostRowSub", {
                      share: shareLabel,
                    })}
                  </span>
                  <span className="font-semibold text-white">42 ALZE</span>
                </div>
              </div>
            ) : (
              <p className="mt-2.5 text-xs leading-relaxed text-neutral-300">
                {t("dapp.account.sections.boostEmpty")}
              </p>
            )}
          </div>

          {/* Other delegated supports */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
              {t("dapp.account.sections.otherSponsorships")}
            </div>
            <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
              {t("dapp.account.sections.otherSponsorshipsEmpty")}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (section === "ice") {
    // Official 4 ICE pillars from ResilienceIndex.sol (_iceWeights = [2500, 2500, 3000, 2000])
    const activityBoost = Math.min(25, scannedActivities.length * 4);
    const supportBoost = membership.boostBeneficiaryName ? 8 : 0;
    const pillars = [
      {
        label: t("dapp.account.sections.icePillarFinancial"),
        weight: 25,
        score: 50,
      },
      {
        label: t("dapp.account.sections.icePillarSupport"),
        weight: 25,
        score: Math.min(100, 50 + supportBoost),
      },
      {
        label: t("dapp.account.sections.icePillarParticipation"),
        weight: 30,
        score: Math.min(100, 50 + activityBoost),
      },
      {
        label: t("dapp.account.sections.icePillarReliability"),
        weight: 20,
        score: 50,
      },
    ];

    return (
      <div className="flex flex-col">
        <SubViewHeader
          title={t("dapp.account.menu.iceTitle")}
          onBack={onBack}
        />
        <div className="space-y-4 px-5 py-5 lg:mx-auto lg:w-full lg:max-w-3xl lg:px-8 lg:py-8">
          <div className="rounded-2xl bg-neutral-950 p-5 text-white dark:border dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-center gap-2 text-xs text-neutral-400">
              <TrendingUp className="h-4 w-4 text-[#14C0EB]" />
              <span>{t("dapp.account.sections.iceScoreTitle")}</span>
            </div>
            <div className="mt-2 text-3xl font-bold">{icePercent}%</div>
          </div>

          <div className="space-y-3.5 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
              {t("dapp.account.sections.iceBreakdownTitle")}
            </div>

            {pillars.map((pillar) => (
              <div key={pillar.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-neutral-800 dark:text-neutral-200">
                    {pillar.label}{" "}
                    <span className="text-neutral-400">({pillar.weight}%)</span>
                  </span>
                  <span className="font-semibold text-neutral-950 dark:text-white">
                    {pillar.score}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                  <div
                    className="h-full rounded-full bg-black transition-all duration-300 dark:bg-[#14C0EB]"
                    style={{ width: `${pillar.score}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Vault ("Coffre Alize")
  const transactions = [
    ...rewardedActivities.map((act) => ({
      id: act.id,
      direction: "in" as const,
      label: t("dapp.account.sections.vaultTxActivity", { title: act.title }),
      amount: `+${ACTION_REWARD_ALZE.toFixed(2)} ALZE`,
      badge: undefined as string | undefined,
      date: act.timestamp,
    })),
    ...(membership.boostBeneficiaryName
      ? [
          {
            id: "tx-boost",
            direction: "out" as const,
            label: `${t("dapp.account.sections.vaultTxBoost")} • ${membership.boostBeneficiaryName}`,
            amount: "42.00 ALZE",
            badge: undefined as string | undefined,
            date: membership.createdAt,
          },
        ]
      : []),
    {
      id: "tx-membership",
      direction: "in" as const,
      label: t("dapp.account.sections.vaultTxMembership"),
      amount: `+${MEMBERSHIP_RETURN_ALZE.toFixed(2)} ALZE`,
      badge: isMembershipReturnLocked
        ? t("dapp.account.sections.vaultTxProbationBadge")
        : undefined,
      date: membership.createdAt,
    },
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <div className="flex flex-col">
      <SubViewHeader
        title={t("dapp.account.menu.vaultTitle")}
        onBack={onBack}
      />
      <div className="space-y-4 px-5 py-5">
        <div className="rounded-2xl bg-neutral-950 p-5 text-white dark:border dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex items-center gap-2 text-xs text-neutral-400">
            <Vault className="h-4 w-4 text-[#14C0EB]" />
            <span>{t("dapp.account.sections.vaultAvailable")}</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold">{availableAlze}</span>
            <span className="text-sm font-medium text-neutral-400">ALZE</span>
          </div>
          {lockedNum > 0 && (
            <div className="mt-3 space-y-2">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-neutral-200">
                <Lock className="h-3 w-3" />
                <span>
                  {t("dapp.account.sections.vaultLocked")} : {lockedAlze} ALZE
                  {unlockedRaw === undefined && probationDaysLeft > 0
                    ? ` (${t("dapp.account.sections.vaultProbationDays", { days: probationDaysLeft })})`
                    : ""}
                </span>
              </div>
              <div className="text-[11px] text-neutral-400">
                {t("dapp.account.sections.vaultTotal")} :{" "}
                <span className="font-semibold text-white">
                  {totalAlze} ALZE
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          <div className="px-1 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
            {t("dapp.account.sections.vaultTransactions")}
          </div>

          <div className="divide-y divide-neutral-100 rounded-2xl border border-neutral-200 bg-white dark:divide-neutral-800 dark:border-neutral-800 dark:bg-neutral-900">
            {transactions.map((tx) => (
              <div
                key={tx.id}
                className="flex items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                      tx.direction === "in"
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400"
                        : "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
                    }`}
                  >
                    {tx.direction === "in" ? (
                      <ArrowDownLeft className="h-4 w-4" />
                    ) : (
                      <ArrowUpRight className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[13px] font-medium text-neutral-950 dark:text-white">
                        {tx.label}
                      </span>
                      {tx.badge && (
                        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                          {tx.badge}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-neutral-400">
                      {new Date(tx.date).toLocaleDateString(
                        locale === "fr" ? "fr-FR" : "en-US",
                      )}
                    </div>
                  </div>
                </div>
                <span
                  className={`shrink-0 text-xs font-semibold ${
                    tx.direction === "in"
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-neutral-700 dark:text-neutral-300"
                  }`}
                >
                  {tx.amount}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
