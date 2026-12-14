import { NextRequest, NextResponse } from "next/server";
import {
  createPublicClient,
  formatUnits,
  getAddress,
  http,
  isAddress,
  zeroAddress,
  type Address,
} from "viem";
import { listPublicActors, type PublicActorRecord } from "@/lib/actors";
import {
  ALIZE_STAKING_ABI,
  ALIZE_TOKEN_ABI,
  ALIZE_WALLET_ABI,
  CONTRACT_ADDRESSES,
  MEMBERSHIP_REGISTRY_ABI,
  WALLET_FACTORY_ABI,
} from "@/lib/contracts";
import type {
  DelegationItem,
  InvitedFriendItem,
  MemberSponsorshipsResponse,
} from "@/lib/sponsorshipTypes";

export const dynamic = "force-dynamic";

function weiToNum(val: bigint | undefined): number {
  if (!val) return 0;
  return Number(formatUnits(val, 18));
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const rawMember = searchParams.get("member")?.trim();
    const rawWalletHint = searchParams.get("wallet")?.trim() || "";
    const boostBeneficiaryHint =
      searchParams.get("boostBeneficiary")?.trim().toLowerCase() || "";

    if (!rawMember || !isAddress(rawMember)) {
      return NextResponse.json(
        { error: "Paramètre 'member' (adresse Ethereum) requis et valide." },
        { status: 400 },
      );
    }

    const member = getAddress(rawMember);
    const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL?.trim();

    const defaultResponse: MemberSponsorshipsResponse = {
      onChain: false,
      memberAddress: member,
      walletAddress: null,
      isMemberActive: true,
      mySponsor: null,
      balances: {
        accountAlze: 0,
        vaultUnlockedAlze: 0,
        vaultLockedAlze: 0,
        totalAvailableAlze: 0,
        vaultUnlockTimestamp: 0,
      },
      rules: {
        minSoutienAlze: 10,
        soutienLockDays: 321,
        parrainageBonusAlze: 5,
        sponsorshipCap: 10,
        sponsorshipPeriodDays: 30,
      },
      quota: {
        usedInCurrentWindow: 0,
        remainingInCurrentWindow: 10,
      },
      delegations: [],
      invitedFriends: [],
    };

    if (!rpcUrl) {
      return NextResponse.json(defaultResponse);
    }

    const client = createPublicClient({
      transport: http(rpcUrl, { timeout: 5000 }),
    });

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
      rawActors,
    ] = await Promise.all([
      client
        .readContract({
          address: CONTRACT_ADDRESSES.Alize,
          abi: ALIZE_TOKEN_ABI,
          functionName: "balanceOf",
          args: [member],
        })
        .catch(() => undefined),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.WalletFactory,
          abi: WALLET_FACTORY_ABI,
          functionName: "walletOf",
          args: [member],
        })
        .catch(() => undefined),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.MembershipRegistry,
          abi: MEMBERSHIP_REGISTRY_ABI,
          functionName: "walletOf",
          args: [member],
        })
        .catch(() => undefined),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.MembershipRegistry,
          abi: MEMBERSHIP_REGISTRY_ABI,
          functionName: "isActive",
          args: [member],
        })
        .catch(() => undefined),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.MembershipRegistry,
          abi: MEMBERSHIP_REGISTRY_ABI,
          functionName: "sponsorOf",
          args: [member],
        })
        .catch(() => undefined),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.AlizeStaking,
          abi: ALIZE_STAKING_ABI,
          functionName: "minSoutienAmount",
        })
        .catch(() => undefined),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.AlizeStaking,
          abi: ALIZE_STAKING_ABI,
          functionName: "soutienLockPeriod",
        })
        .catch(() => undefined),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.MembershipRegistry,
          abi: MEMBERSHIP_REGISTRY_ABI,
          functionName: "parrainageBonusAmount",
        })
        .catch(() => undefined),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.MembershipRegistry,
          abi: MEMBERSHIP_REGISTRY_ABI,
          functionName: "sponsorshipCap",
        })
        .catch(() => undefined),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.MembershipRegistry,
          abi: MEMBERSHIP_REGISTRY_ABI,
          functionName: "sponsorshipPeriodDuration",
        })
        .catch(() => undefined),
      listPublicActors().catch(() => [] as PublicActorRecord[]),
    ]);

    const onChainReachable =
      accountBalRes !== undefined || minSoutienRes !== undefined;

    if (!onChainReachable) {
      return NextResponse.json(defaultResponse);
    }

    const validHintWallet =
      rawWalletHint &&
      isAddress(rawWalletHint) &&
      rawWalletHint.toLowerCase() !== zeroAddress.toLowerCase() &&
      rawWalletHint.toLowerCase() !== member.toLowerCase()
        ? getAddress(rawWalletHint)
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
        client
          .readContract({
            address: walletAddress,
            abi: ALIZE_WALLET_ABI,
            functionName: "unlockedBalance",
          })
          .catch(() => 0n),
        client
          .readContract({
            address: walletAddress,
            abi: ALIZE_WALLET_ABI,
            functionName: "lockedBalance",
          })
          .catch(() => 0n),
        client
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

    // Deduplicate actors by lowercased address (keeping latest record)
    const actorsByAddr = new Map<string, PublicActorRecord>();
    for (const actor of rawActors) {
      if (!isAddress(actor.address)) continue;
      actorsByAddr.set(actor.address.toLowerCase(), actor);
    }
    const candidateActors = Array.from(actorsByAddr.values()).filter(
      (a) => a.address.toLowerCase() !== member.toLowerCase(),
    );

    const nowSec = Math.floor(Date.now() / 1000);
    const delegations: DelegationItem[] = [];
    const invitedFriends: InvitedFriendItem[] = [];

    await Promise.all(
      candidateActors.map(async (actor) => {
        const actorAddr = getAddress(actor.address);
        const [delRes, sponsorRes] = await Promise.all([
          client
            .readContract({
              address: CONTRACT_ADDRESSES.AlizeStaking,
              abi: ALIZE_STAKING_ABI,
              functionName: "getDelegation",
              args: [member, actorAddr],
            })
            .catch(() => undefined),
          client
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
          const matchesBoostHint =
            Boolean(boostBeneficiaryHint) &&
            (actor.address.toLowerCase() === boostBeneficiaryHint ||
              actor.name.toLowerCase() === boostBeneficiaryHint ||
              (actor.sigle &&
                actor.sigle.toLowerCase() === boostBeneficiaryHint));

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
            kind: matchesBoostHint ? "boost" : "soutien",
          });
        }

        if (sponsorRes && sponsorRes.toLowerCase() === member.toLowerCase()) {
          const [regAtRes, friendActiveRes] = await Promise.all([
            client
              .readContract({
                address: CONTRACT_ADDRESSES.MembershipRegistry,
                abi: MEMBERSHIP_REGISTRY_ABI,
                functionName: "registeredAt",
                args: [actorAddr],
              })
              .catch(() => 0n),
            client
              .readContract({
                address: CONTRACT_ADDRESSES.MembershipRegistry,
                abi: MEMBERSHIP_REGISTRY_ABI,
                functionName: "isActive",
                args: [actorAddr],
              })
              .catch(() => actor.isActive !== false),
          ]);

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
            isActive: Boolean(friendActiveRes),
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
      ? actorsByAddr.get(mySponsor.toLowerCase())?.name
      : undefined;

    const response: MemberSponsorshipsResponse = {
      onChain: true,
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

    return NextResponse.json(response);
  } catch (error) {
    console.error("GET /api/sponsorships error:", error);
    return NextResponse.json(
      { error: "Impossible de charger les parrainages on-chain." },
      { status: 500 },
    );
  }
}
