import {
  encodeFunctionData,
  formatUnits,
  getAddress,
  isAddress,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { API_BASE_URL, CONTRACT_ADDRESSES } from "../config/env";
import {
  ALIZE_STAKING_ABI,
  ALIZE_TOKEN_ABI,
  ALIZE_WALLET_ABI,
} from "./contracts";

export interface SoutenirBatchCall {
  target: Address;
  value?: bigint;
  data: Hex;
}

export function buildInviteUrl(memberAddress: Address): string {
  return `${API_BASE_URL}/?sponsor=${getAddress(memberAddress)}`;
}

export function buildInviteDeepLink(memberAddress: Address): string {
  return `alize://invite?sponsor=${getAddress(memberAddress)}`;
}

export function buildInviteShareMessage(
  memberAddress: Address,
  bonusAlze = 5,
): string {
  const webUrl = buildInviteUrl(memberAddress);
  return (
    `Rejoins-moi sur Alize Chain pour soutenir la résilience culturelle de notre territoire ! ` +
    `En utilisant mon lien d'invitation, nous recevons chacun +${bonusAlze} ALZE à ton adhésion :\n${webUrl}`
  );
}

/**
 * Extracts a valid sponsor Ethereum address from any referral input:
 * - https://alize.network/?sponsor=0x...
 * - https://alize.network/?ref=0x...
 * - alize://invite?sponsor=0x...
 * - Raw 0x... address or pasted invitation message containing one.
 */
export function extractSponsorAddressFromInput(input: string): Address | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (isAddress(trimmed)) {
    return getAddress(trimmed);
  }

  try {
    const urlMatch = /(https?:\/\/[^\s]+|alize:\/\/[^\s]+)/i.exec(trimmed);
    if (urlMatch) {
      const parsed = new URL(urlMatch[1]);
      const param =
        parsed.searchParams.get("sponsor") || parsed.searchParams.get("ref");
      if (param && isAddress(param.trim())) {
        return getAddress(param.trim());
      }
    }
  } catch {
    // Fall through to regex extraction
  }

  const addrMatch = /0x[a-fA-F0-9]{40}/.exec(trimmed);
  if (addrMatch && isAddress(addrMatch[0])) {
    return getAddress(addrMatch[0]);
  }

  return null;
}

/**
 * Pure helper constructing the atomic ERC-4337 `executeBatch` calls for `AlizeStaking.soutenir`:
 * 1. Optional `AlizeWallet.send(sender, deficitWei)` if the Smart Account lacks liquid ALZE
 *    and the member's AlizeWallet has enough unlocked balance (Option B Paymaster).
 * 2. `Alize.approve(AlizeStaking, amountWei)`
 * 3. `AlizeStaking.soutenir(beneficiary, amountWei, donationShareBps)`
 */
export function buildSoutenirBatchCalls(params: {
  sender: Address;
  beneficiary: Address;
  amountWei: bigint;
  donationShareBps: number;
  accountBalanceWei: bigint;
  vaultAddress?: Address | null;
  vaultUnlockedWei?: bigint;
}): { calls: SoutenirBatchCall[]; pullsFromVaultWei: bigint } {
  const {
    sender,
    beneficiary,
    amountWei,
    donationShareBps,
    accountBalanceWei,
    vaultAddress,
    vaultUnlockedWei = 0n,
  } = params;

  const calls: SoutenirBatchCall[] = [];
  let pullsFromVaultWei = 0n;

  if (accountBalanceWei < amountWei) {
    const deficit = amountWei - accountBalanceWei;
    if (
      vaultAddress &&
      vaultAddress.toLowerCase() !== zeroAddress.toLowerCase() &&
      vaultUnlockedWei >= deficit
    ) {
      pullsFromVaultWei = deficit;
      calls.push({
        target: vaultAddress,
        value: 0n,
        data: encodeFunctionData({
          abi: ALIZE_WALLET_ABI,
          functionName: "send",
          args: [sender, deficit],
        }),
      });
    } else {
      throw new Error(
        `Solde ALZE insuffisant (${formatUnits(accountBalanceWei + vaultUnlockedWei, 18)} ALZE disponibles).`,
      );
    }
  }

  calls.push({
    target: CONTRACT_ADDRESSES.Alize,
    value: 0n,
    data: encodeFunctionData({
      abi: ALIZE_TOKEN_ABI,
      functionName: "approve",
      args: [CONTRACT_ADDRESSES.AlizeStaking, amountWei],
    }),
  });

  calls.push({
    target: CONTRACT_ADDRESSES.AlizeStaking,
    value: 0n,
    data: encodeFunctionData({
      abi: ALIZE_STAKING_ABI,
      functionName: "soutenir",
      args: [beneficiary, amountWei, donationShareBps],
    }),
  });

  return { calls, pullsFromVaultWei };
}

export function formatSponsorshipError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  if (raw.includes("SoutienBelowMinimum")) {
    return "Le montant est inférieur au minimum requis (10 ALZE).";
  }
  if (raw.includes("MemberTypeNotSponsorable")) {
    return "Ce type de profil n'est pas éligible au parrainage de soutien.";
  }
  if (raw.includes("InvalidSoutienBeneficiary")) {
    return "Ce bénéficiaire n'est pas actif on-chain (ou correspond à votre propre compte).";
  }
  if (raw.includes("FundsLocked")) {
    return "Vos ALZE du Coffre sont encore verrouillés pendant la période de probation (30 jours).";
  }
  if (
    raw.includes("AA34") ||
    raw.includes("Opération refusée par le Paymaster")
  ) {
    return "Le transfert depuis le Coffre nécessite le redéploiement du Paymaster Option B sur l'Avalanche L1.";
  }
  return raw || "Impossible de finaliser le soutien on-chain.";
}
