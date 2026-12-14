import type { CulturalActionKind } from "./qrPayload";
import type { MemberSponsorshipsResponse } from "./sponsorshipTypes";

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
 * `Compte > Coffre Alize` (`AccountSubViews`) and `Écosystème > Parrainage`
 * (`EcosystemSponsorshipView`) so both screens always display identical
 * balances, probation countdowns, and totals.
 */
export function computeVaultBalanceSummary<
  TActivity extends { actionKind: CulturalActionKind },
>(params: {
  membershipCreatedAt: string;
  sponsorshipData: Pick<
    MemberSponsorshipsResponse,
    "onChain" | "walletAddress" | "balances"
  > | null;
  scannedActivities: readonly TActivity[];
  directAccountAlze?: number;
  directVaultUnlockedAlze?: number;
  directVaultLockedAlze?: number;
  nowMs?: number;
}): {
  summary: VaultBalanceSummary;
  rewardedActivities: TActivity[];
} {
  const {
    membershipCreatedAt,
    sponsorshipData,
    scannedActivities,
    directAccountAlze,
    directVaultUnlockedAlze,
    directVaultLockedAlze,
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

  const hasApiOnChain = Boolean(sponsorshipData?.onChain);
  const onChainUnlockTs = sponsorshipData?.balances.vaultUnlockTimestamp ?? 0;

  const probationEndsMs =
    onChainUnlockTs > 0 ? onChainUnlockTs * 1000 : fallbackProbationEndMs;
  const isInProbation = nowMs < probationEndsMs;
  const probationDaysLeft = isInProbation
    ? Math.max(
        1,
        Math.ceil((probationEndsMs - nowMs) / (24 * 60 * 60 * 1000)),
      )
    : 0;

  const hasOnChainData =
    hasApiOnChain ||
    directAccountAlze !== undefined ||
    directVaultUnlockedAlze !== undefined;

  const accountAlze = hasApiOnChain
    ? (sponsorshipData?.balances.accountAlze ?? 0)
    : (directAccountAlze ?? 0);

  const vaultUnlockedAlze = hasApiOnChain
    ? (sponsorshipData?.balances.vaultUnlockedAlze ?? 0)
    : (directVaultUnlockedAlze ?? 0);

  const availableAlze = hasOnChainData
    ? hasApiOnChain
      ? (sponsorshipData?.balances.totalAvailableAlze ??
        accountAlze + vaultUnlockedAlze)
      : accountAlze + vaultUnlockedAlze
    : isInProbation
      ? activityRewardAlze
      : MEMBERSHIP_RETURN_ALZE + activityRewardAlze;

  const hasOnChainVault =
    Boolean(sponsorshipData?.walletAddress) ||
    directVaultLockedAlze !== undefined;

  const lockedAlze =
    hasApiOnChain && sponsorshipData?.walletAddress
      ? sponsorshipData.balances.vaultLockedAlze
      : directVaultLockedAlze !== undefined
        ? directVaultLockedAlze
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
