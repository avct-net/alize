import {
  formatUnits,
  getAddress,
  isAddress,
  parseUnits,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { apiUrl, CHAIN_ID, CONTRACT_ADDRESSES } from "../config/env";
import {
  resolveRealSmartAccountAddress,
  sendSponsoredAlizeBatchUserOp,
} from "./aaClient";
import { buildAAIdentifier } from "./actionValidator";
import { fetchActors } from "./api";
import {
  ALIZE_STAKING_ABI,
  ALIZE_TOKEN_ABI,
  ALIZE_WALLET_ABI,
  MEMBERSHIP_REGISTRY_ABI,
  WALLET_FACTORY_ABI,
} from "./contracts";
import type { MemberTypeId } from "./memberTypes";
import { alizePublicClient } from "./publicClient";
import {
  buildInviteDeepLink,
  buildInviteShareMessage,
  buildInviteUrl,
  buildSoutenirBatchCalls,
  extractSponsorAddressFromInput,
  formatSponsorshipError,
} from "./sponsorshipHelpers";
import type { AuthSession, EnrichedActor } from "./types";

export {
  buildInviteDeepLink,
  buildInviteShareMessage,
  buildInviteUrl,
  buildSoutenirBatchCalls,
  extractSponsorAddressFromInput,
  formatSponsorshipError,
};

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

export interface MemberSponsorshipsData {
  onChain: boolean;
  source: "api" | "rpc_fallback";
  memberAddress: Address;
  walletAddress: Address | null;
  isMemberActive: boolean;
  mySponsor?: Address | null;
  mySponsorName?: string;
  balances: {
    accountAlze: number;
    vaultUnlockedAlze: number;
    vaultLockedAlze: number;
    totalAvailableAlze: number;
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

function weiToNum(val: bigint | undefined): number {
  if (!val) return 0;
  return Number(formatUnits(val, 18));
}

/**
 * Loads consolidated member sponsorships (balances, active delegations, invited friends, quota).
 * Calls `GET /api/sponsorships?member=...` first; if the server endpoint isn't deployed yet
 * (e.g. 404 before production deploy), falls back seamlessly to direct read-only Avalanche L1 RPC!
 */
export async function fetchMemberSponsorships(params: {
  memberAddress: Address;
  walletAddressHint?: Address;
  boostBeneficiaryHint?: string;
}): Promise<MemberSponsorshipsData> {
  const member = getAddress(params.memberAddress);
  const qs = new URLSearchParams({ member });
  if (
    params.walletAddressHint &&
    params.walletAddressHint.toLowerCase() !== member.toLowerCase()
  ) {
    qs.set("wallet", params.walletAddressHint);
  }
  if (params.boostBeneficiaryHint) {
    qs.set("boostBeneficiary", params.boostBeneficiaryHint);
  }

  try {
    const res = await fetch(apiUrl(`/api/sponsorships?${qs.toString()}`), {
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as Omit<MemberSponsorshipsData, "source">;
      if (data.onChain) {
        return { ...data, source: "api" };
      }
    }
  } catch {
    // Fall back to direct RPC below
  }

  return fetchMemberSponsorshipsDirectRpc(
    member,
    params.walletAddressHint,
    params.boostBeneficiaryHint,
  );
}

async function fetchMemberSponsorshipsDirectRpc(
  member: Address,
  walletAddressHint?: Address,
  boostBeneficiaryHint?: string,
): Promise<MemberSponsorshipsData> {
  const hintLower = (boostBeneficiaryHint || "").trim().toLowerCase();

  const [
    accountBalRes,
    walletRes,
    registryWalletRes,
    isActiveRes,
    mySponsorRes,
    minSoutienRes,
    lockPeriodRes,
    bonusRes,
    capRes,
    capPeriodRes,
    actorsPayload,
  ] = await Promise.all([
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.Alize,
        abi: ALIZE_TOKEN_ABI,
        functionName: "balanceOf",
        args: [member],
      })
      .catch(() => undefined),
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.WalletFactory,
        abi: WALLET_FACTORY_ABI,
        functionName: "walletOf",
        args: [member],
      })
      .catch(() => undefined),
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "walletOf",
        args: [member],
      })
      .catch(() => undefined),
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "isActive",
        args: [member],
      })
      .catch(() => undefined),
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "sponsorOf",
        args: [member],
      })
      .catch(() => undefined),
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.AlizeStaking,
        abi: ALIZE_STAKING_ABI,
        functionName: "minSoutienAmount",
      })
      .catch(() => undefined),
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.AlizeStaking,
        abi: ALIZE_STAKING_ABI,
        functionName: "soutienLockPeriod",
      })
      .catch(() => undefined),
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "parrainageBonusAmount",
      })
      .catch(() => undefined),
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "sponsorshipCap",
      })
      .catch(() => undefined),
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "sponsorshipPeriodDuration",
      })
      .catch(() => undefined),
    fetchActors({ includeInactive: true }).catch(() => ({
      actors: [] as EnrichedActor[],
      otherActors: [] as EnrichedActor[],
      nearbyCount: 0,
    })),
  ]);

  const validHintWallet =
    walletAddressHint &&
    walletAddressHint.toLowerCase() !== zeroAddress.toLowerCase() &&
    walletAddressHint.toLowerCase() !== member.toLowerCase()
      ? getAddress(walletAddressHint)
      : null;

  const walletAddress: Address | null =
    walletRes && walletRes.toLowerCase() !== zeroAddress.toLowerCase()
      ? getAddress(walletRes)
      : registryWalletRes &&
          registryWalletRes.toLowerCase() !== zeroAddress.toLowerCase()
        ? getAddress(registryWalletRes)
        : validHintWallet;

  let vaultUnlockedRaw = 0n;
  let vaultLockedRaw = 0n;
  let vaultUnlockTs = 0;

  if (walletAddress) {
    const [uRes, lRes, tsRes] = await Promise.all([
      alizePublicClient
        .readContract({
          address: walletAddress,
          abi: ALIZE_WALLET_ABI,
          functionName: "unlockedBalance",
        })
        .catch(() => 0n),
      alizePublicClient
        .readContract({
          address: walletAddress,
          abi: ALIZE_WALLET_ABI,
          functionName: "lockedBalance",
        })
        .catch(() => 0n),
      alizePublicClient
        .readContract({
          address: walletAddress,
          abi: ALIZE_WALLET_ABI,
          functionName: "unlockTimestamp",
        })
        .catch(() => 0n),
    ]);
    vaultUnlockedRaw = uRes;
    vaultLockedRaw = lRes;
    vaultUnlockTs = Number(tsRes);
  }

  const allActors = [...actorsPayload.actors, ...actorsPayload.otherActors];
  const byAddr = new Map<string, EnrichedActor>();
  for (const a of allActors) {
    if (!isAddress(a.address)) continue;
    byAddr.set(a.address.toLowerCase(), a);
  }
  const candidates = Array.from(byAddr.values()).filter(
    (a) => a.address.toLowerCase() !== member.toLowerCase(),
  );

  const nowSec = Math.floor(Date.now() / 1000);
  const delegations: DelegationItem[] = [];
  const invitedFriends: InvitedFriendItem[] = [];

  await Promise.all(
    candidates.map(async (actor) => {
      const actorAddr = getAddress(actor.address);
      const [delRes, sponsorRes] = await Promise.all([
        alizePublicClient
          .readContract({
            address: CONTRACT_ADDRESSES.AlizeStaking,
            abi: ALIZE_STAKING_ABI,
            functionName: "getDelegation",
            args: [member, actorAddr],
          })
          .catch(() => undefined),
        alizePublicClient
          .readContract({
            address: CONTRACT_ADDRESSES.MembershipRegistry,
            abi: MEMBERSHIP_REGISTRY_ABI,
            functionName: "sponsorOf",
            args: [actorAddr],
          })
          .catch(() => undefined),
      ]);

      if (
        delRes &&
        delRes.exists &&
        delRes.donatedAmount + delRes.retainedAmount > 0n
      ) {
        const donatedAlze = weiToNum(delRes.donatedAmount);
        const retainedAlze = weiToNum(delRes.retainedAmount);
        const lockEndTs = Number(delRes.lockEnd);
        const matchesBoost =
          Boolean(hintLower) &&
          (actor.address.toLowerCase() === hintLower ||
            actor.name.toLowerCase() === hintLower ||
            (actor.sigle && actor.sigle.toLowerCase() === hintLower));

        delegations.push({
          beneficiaryAddress: actorAddr,
          beneficiaryName: actor.name,
          beneficiarySigle: actor.sigle || undefined,
          beneficiaryType: actor.memberType,
          beneficiaryAvatar: actor.images?.[0],
          beneficiaryCommune: actor.communeName || undefined,
          beneficiaryDepartment: actor.departmentCode || undefined,
          donatedAlze,
          retainedAlze,
          totalAlze: donatedAlze + retainedAlze,
          donationShareBps: Number(delRes.lastDonationShareBps),
          lockEndTs,
          isMatured: lockEndTs > 0 && nowSec >= lockEndTs,
          kind: matchesBoost ? "boost" : "soutien",
        });
      }

      if (sponsorRes && sponsorRes.toLowerCase() === member.toLowerCase()) {
        const regAtRes = await alizePublicClient
          .readContract({
            address: CONTRACT_ADDRESSES.MembershipRegistry,
            abi: MEMBERSHIP_REGISTRY_ABI,
            functionName: "registeredAt",
            args: [actorAddr],
          })
          .catch(() => 0n);

        invitedFriends.push({
          memberAddress: actorAddr,
          name: actor.name,
          sigle: actor.sigle || undefined,
          memberType: actor.memberType,
          avatar: actor.images?.[0],
          communeName: actor.communeName || undefined,
          departmentCode: actor.departmentCode || undefined,
          registeredAtTs:
            Number(regAtRes) ||
            Math.floor(new Date(actor.createdAt).getTime() / 1000) ||
            nowSec,
          isActive: actor.isActive !== false,
        });
      }
    }),
  );

  delegations.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "boost" ? -1 : 1;
    return b.totalAlze - a.totalAlze;
  });
  invitedFriends.sort((a, b) => b.registeredAtTs - a.registeredAtTs);

  const sponsorshipCap = Number(capRes ?? 10);
  const sponsorshipPeriodSec = Number(capPeriodRes ?? 30 * 24 * 3600);
  const windowCutoff =
    sponsorshipPeriodSec > 0 ? nowSec - sponsorshipPeriodSec : 0;
  const usedInCurrentWindow = invitedFriends.filter(
    (f) => f.registeredAtTs >= windowCutoff,
  ).length;

  const accountAlze = weiToNum(accountBalRes);
  const vaultUnlockedAlze = weiToNum(vaultUnlockedRaw);
  const vaultLockedAlze = weiToNum(vaultLockedRaw);

  const mySponsor: Address | null =
    mySponsorRes && mySponsorRes.toLowerCase() !== zeroAddress.toLowerCase()
      ? getAddress(mySponsorRes)
      : null;
  const mySponsorName = mySponsor
    ? byAddr.get(mySponsor.toLowerCase())?.name
    : undefined;

  return {
    onChain: accountBalRes !== undefined || minSoutienRes !== undefined,
    source: "rpc_fallback",
    memberAddress: member,
    walletAddress,
    isMemberActive: Boolean(isActiveRes ?? false),
    mySponsor,
    mySponsorName,
    balances: {
      accountAlze,
      vaultUnlockedAlze,
      vaultLockedAlze,
      totalAvailableAlze: accountAlze + vaultUnlockedAlze,
      vaultUnlockTimestamp: vaultUnlockTs,
    },
    rules: {
      minSoutienAlze: minSoutienRes ? weiToNum(minSoutienRes) : 10,
      soutienLockDays: lockPeriodRes
        ? Math.max(1, Math.round(Number(lockPeriodRes) / 86400))
        : 321,
      parrainageBonusAlze: bonusRes !== undefined ? weiToNum(bonusRes) : 5,
      sponsorshipCap,
      sponsorshipPeriodDays: Math.max(
        1,
        Math.round(sponsorshipPeriodSec / 86400),
      ),
    },
    quota: {
      usedInCurrentWindow,
      remainingInCurrentWindow: Math.max(
        0,
        sponsorshipCap - usedInCurrentWindow,
      ),
    },
    delegations,
    invitedFriends,
  };
}

/**
 * Executes a real on-chain delegated cultural support (`AlizeStaking.soutenir`)
 * via a single atomic 0-gas ERC-4337 `executeBatch` UserOperation.
 */
export async function executeSponsoredSoutien(params: {
  session: AuthSession;
  beneficiary: Address;
  amountAlze: number;
  donationShareBps: number;
  onStatus?: (msg: string) => void;
}): Promise<{ txHash: Hex; pulledFromVault: boolean }> {
  const { session, beneficiary, amountAlze, donationShareBps, onStatus } =
    params;

  const aaIdentifier = buildAAIdentifier(session);
  onStatus?.("Vérification des soldes ALZE on-chain…");

  const { smartAccountAddress: sender } = await resolveRealSmartAccountAddress(
    alizePublicClient,
    aaIdentifier,
  );

  const amountWei = parseUnits(amountAlze.toString(), 18);

  const [accountBalanceWei, minSoutienWei, walletAddr] = await Promise.all([
    alizePublicClient.readContract({
      address: CONTRACT_ADDRESSES.Alize,
      abi: ALIZE_TOKEN_ABI,
      functionName: "balanceOf",
      args: [sender],
    }),
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.AlizeStaking,
        abi: ALIZE_STAKING_ABI,
        functionName: "minSoutienAmount",
      })
      .catch(() => 10n * 10n ** 18n),
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.WalletFactory,
        abi: WALLET_FACTORY_ABI,
        functionName: "walletOf",
        args: [sender],
      })
      .catch(() => zeroAddress),
  ]);

  if (amountWei < minSoutienWei) {
    throw new Error(
      `Le montant minimum pour un soutien est de ${formatUnits(minSoutienWei, 18)} ALZE.`,
    );
  }

  let vaultUnlockedWei = 0n;
  const hasVault = walletAddr.toLowerCase() !== zeroAddress.toLowerCase();
  if (hasVault && accountBalanceWei < amountWei) {
    vaultUnlockedWei = await alizePublicClient
      .readContract({
        address: walletAddr,
        abi: ALIZE_WALLET_ABI,
        functionName: "unlockedBalance",
      })
      .catch(() => 0n);
  }

  const { calls, pullsFromVaultWei } = buildSoutenirBatchCalls({
    sender,
    beneficiary: getAddress(beneficiary),
    amountWei,
    donationShareBps,
    accountBalanceWei,
    vaultAddress: hasVault ? getAddress(walletAddr) : null,
    vaultUnlockedWei,
  });

  onStatus?.(
    pullsFromVaultWei > 0n
      ? "Rapatriement Coffre + soutien on-chain (0 gas)…"
      : "Envoi du soutien on-chain ERC-4337 (0 gas)…",
  );

  const result = await sendSponsoredAlizeBatchUserOp({
    publicClient: alizePublicClient,
    chainId: CHAIN_ID,
    identifier: aaIdentifier,
    calls,
    callGasLimit: pullsFromVaultWei > 0n ? 2_000_000n : 1_600_000n,
  });

  return {
    txHash: result.txHash,
    pulledFromVault: pullsFromVaultWei > 0n,
  };
}
