import type { CulturalActionKind } from "./qrPayload";
import type { MemberSponsorshipsData } from "./sponsorship";

export const PROBATION_DAYS = 30;
export const PROBATION_MS = PROBATION_DAYS * 24 * 60 * 60 * 1000;
export const MEMBERSHIP_RETURN_ALZE = 9.6; // 30% of 8 EUR at 0.25 EUR/ALZE (32 ALZE)
export const MEMBERSHIP_BOOST_ALZE = 11.2; // 35% of 8 EUR at 0.25 EUR/ALZE (32 ALZE)
export const ACTION_REWARD_ALZE = 2;

export const REWARDED_ACTION_KINDS = new Set<CulturalActionKind>([
  "EXHIBITION_VISIT",
  "PRESS_ARTICLE",
  "CONFERENCE",
  "WORKSHOP",
  "CAMPAIGN_GAME",
  "NEWS_SHARE",
  "OTHER",
]);

export interface VaultBalanceSummary {
  hasOnChainData: boolean;
  hasOnChainVault: boolean;
  accountAlze: number;
  vaultUnlockedAlze: number;
  availableAlze: number;
  lockedAlze: number;
  totalAlze: number;
  isInProbation: boolean;
  probationDaysLeft: number;
  vaultUnlockTimestamp: number;
  activityRewardAlze: number;
}

/**
 * Single unified balance & probation computation shared by
 * `Compte > Coffre Alize` and `Écosystème > Parrainage` so both screens
 * always display identical figures, probation countdowns, and totals.
 */
export function computeVaultBalanceSummary<
  TActivity extends { actionKind: CulturalActionKind },
>(params: {
  membershipCreatedAt: string;
  sponsorshipData: Pick<
    MemberSponsorshipsData,
    "onChain" | "walletAddress" | "balances"
  > | null;
  scannedActivities: readonly TActivity[];
  nowMs?: number;
}): {
  summary: VaultBalanceSummary;
  rewardedActivities: TActivity[];
} {
  const {
    membershipCreatedAt,
    sponsorshipData,
    scannedActivities,
    nowMs = Date.now(),
  } = params;

  const rewardedActivities = scannedActivities.filter((act) =>
    REWARDED_ACTION_KINDS.has(act.actionKind),
  );
  const activityRewardAlze = rewardedActivities.length * ACTION_REWARD_ALZE;

  const createdMs = new Date(membershipCreatedAt).getTime();
  const fallbackProbationEndMs = Number.isFinite(createdMs)
    ? createdMs + PROBATION_MS
    : nowMs + PROBATION_MS;

  const onChainUnlockTs = sponsorshipData?.balances.vaultUnlockTimestamp ?? 0;
  const hasOnChainData = Boolean(sponsorshipData?.onChain);
  const hasOnChainVault = Boolean(sponsorshipData?.walletAddress);

  const probationEndsMs =
    onChainUnlockTs > 0 ? onChainUnlockTs * 1000 : fallbackProbationEndMs;
  const isInProbation = nowMs < probationEndsMs;
  const probationDaysLeft = isInProbation
    ? Math.max(
        1,
        Math.ceil((probationEndsMs - nowMs) / (24 * 60 * 60 * 1000)),
      )
    : 0;

  const accountAlze = hasOnChainData
    ? (sponsorshipData?.balances.accountAlze ?? 0)
    : 0;
  const vaultUnlockedAlze = hasOnChainData
    ? (sponsorshipData?.balances.vaultUnlockedAlze ?? 0)
    : 0;

  const availableAlze = hasOnChainData
    ? (sponsorshipData?.balances.totalAvailableAlze ??
      accountAlze + vaultUnlockedAlze)
    : isInProbation
      ? activityRewardAlze
      : MEMBERSHIP_RETURN_ALZE + activityRewardAlze;

  const lockedAlze = hasOnChainVault
    ? (sponsorshipData?.balances.vaultLockedAlze ?? 0)
    : isInProbation
      ? MEMBERSHIP_RETURN_ALZE
      : 0;

  const vaultUnlockTimestamp =
    onChainUnlockTs > 0
      ? onChainUnlockTs
      : !hasOnChainVault && isInProbation
        ? Math.floor(fallbackProbationEndMs / 1000)
        : 0;

  return {
    rewardedActivities,
    summary: {
      hasOnChainData,
      hasOnChainVault,
      accountAlze,
      vaultUnlockedAlze,
      availableAlze,
      lockedAlze,
      totalAlze: availableAlze + lockedAlze,
      isInProbation,
      probationDaysLeft,
      vaultUnlockTimestamp,
      activityRewardAlze,
    },
  };
}
