import type { Address } from "viem";
import type { MemberTypeId } from "./memberTypes";

export interface DelegationItem {
  beneficiaryAddress: Address;
  beneficiaryName: string;
  beneficiarySigle?: string;
  beneficiaryType?: MemberTypeId;
  beneficiaryAvatar?: string;
  beneficiaryCommune?: string;
  beneficiaryDepartment?: string;
  donatedAlze: number;
  retainedAlze: number;
  totalAlze: number;
  donationShareBps: number;
  lockEndTs: number;
  isMatured: boolean;
  /** Heuristic tag distinguishing onboarding collectivelyBoost vs direct soutenir. */
  kind: "boost" | "soutien";
}

export interface InvitedFriendItem {
  memberAddress: Address;
  name: string;
  sigle?: string;
  memberType?: MemberTypeId;
  avatar?: string;
  communeName?: string;
  departmentCode?: string;
  registeredAtTs: number;
  isActive: boolean;
}

export interface MemberSponsorshipsResponse {
  onChain: boolean;
  memberAddress: Address;
  walletAddress: Address | null;
  isMemberActive: boolean;
  /** Immutable on-chain sponsor who invited this member (`MembershipRegistry.sponsorOf`). */
  mySponsor?: Address | null;
  mySponsorName?: string;
  balances: {
    /** Liquid ALZE held directly on the Smart Account (`Alize.balanceOf(member)`). */
    accountAlze: number;
    /** Unlocked ALZE held in the member's `AlizeWallet` vault. */
    vaultUnlockedAlze: number;
    /** Probation-locked ALZE in the member's `AlizeWallet` vault. */
    vaultLockedAlze: number;
    /** Total immediately usable ALZE (`accountAlze + vaultUnlockedAlze`). */
    totalAvailableAlze: number;
    /** Unix timestamp (seconds) when probation lock expires (0 if unlocked). */
    vaultUnlockTimestamp: number;
  };
  rules: {
    minSoutienAlze: number;
    soutienLockDays: number;
    parrainageBonusAlze: number;
    sponsorshipCap: number;
    sponsorshipPeriodDays: number;
  };
  quota: {
    usedInCurrentWindow: number;
    remainingInCurrentWindow: number;
  };
  delegations: DelegationItem[];
  invitedFriends: InvitedFriendItem[];
}
