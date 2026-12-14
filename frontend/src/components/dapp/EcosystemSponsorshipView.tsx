"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Coins,
  HeartHandshake,
  Loader2,
  Lock,
  MapPin,
  Newspaper,
  QrCode,
  UserPlus,
  X,
} from "lucide-react";
import {
  encodeFunctionData,
  getAddress,
  parseUnits,
  zeroAddress,
  type Address,
} from "viem";
import { usePublicClient, useWriteContract } from "wagmi";
import { useI18n } from "@/i18n/I18nProvider";
import {
  resolveRealSmartAccountAddress,
  sendSponsoredAlizeBatchUserOp,
  type BatchCallItem,
} from "@/lib/aaClient";
import type { PublicActorRecord } from "@/lib/actors";
import type { AuthSession, StoredMembership } from "@/lib/authAccount";
import {
  AA_CONFIG,
  ALIZE_STAKING_ABI,
  ALIZE_TOKEN_ABI,
  ALIZE_WALLET_ABI,
  CONTRACT_ADDRESSES,
  WALLET_FACTORY_ABI,
} from "@/lib/contracts";
import {
  getMemberTypeMeta,
  isSponsorableMemberType,
  isStructureMemberType,
} from "@/lib/memberTypes";
import type {
  DelegationItem,
  MemberSponsorshipsResponse,
} from "@/lib/sponsorshipTypes";
import { computeVaultBalanceSummary } from "@/lib/vaultBalances";
import { activeChainId, ensureActiveChainInWallet } from "@/lib/wagmi";
import type { RecordedActivityItem } from "./QrScannerPanel";

type CategoryFilter = "all" | "persons" | "structures";

const DONATION_OPTIONS = [
  { bps: 0, label: "0 % Prêt" },
  { bps: 2500, label: "25 %" },
  { bps: 5000, label: "50 %" },
  { bps: 10000, label: "100 % Don" },
] as const;

interface EcosystemActorLike extends PublicActorRecord {
  distanceKm?: number | null;
  sameDepartment?: boolean;
  sameCountry?: boolean;
}

interface EcosystemSponsorshipViewProps {
  session: AuthSession;
  membership: StoredMembership;
  actorsInDept: EcosystemActorLike[];
  otherActors: EcosystemActorLike[];
  scannedActivities?: RecordedActivityItem[];
  onGoNews: () => void;
  onGoQr: () => void;
}

function formatSoutienError(err: unknown): string {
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

export function EcosystemSponsorshipView({
  session,
  membership,
  actorsInDept,
  otherActors,
  scannedActivities = [],
  onGoNews,
  onGoQr,
}: EcosystemSponsorshipViewProps) {
  const { locale, t } = useI18n();
  const publicClient = usePublicClient({ chainId: activeChainId });
  const { writeContractAsync } = useWriteContract();

  const [spData, setSpData] = useState<MemberSponsorshipsResponse | null>(null);
  const [loadingSp, setLoadingSp] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");

  const [selectedActor, setSelectedActor] = useState<EcosystemActorLike | null>(
    null,
  );
  const [amountInput, setAmountInput] = useState("10");
  const [donationShareBps, setDonationShareBps] = useState<number>(5000);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [txSuccessHash, setTxSuccessHash] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);

  const loadSponsorships = useCallback(async () => {
    setLoadingSp(true);
    try {
      const qs = new URLSearchParams({ member: membership.memberAddress });
      if (
        membership.walletAddress &&
        membership.walletAddress.toLowerCase() !==
          membership.memberAddress.toLowerCase()
      ) {
        qs.set("wallet", membership.walletAddress);
      }
      if (membership.boostBeneficiaryName) {
        qs.set("boostBeneficiary", membership.boostBeneficiaryName);
      }
      const res = await fetch(`/api/sponsorships?${qs.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as MemberSponsorshipsResponse;
        setSpData(json);
      }
    } catch {
      // Keep previous data
    } finally {
      setLoadingSp(false);
    }
  }, [
    membership.memberAddress,
    membership.walletAddress,
    membership.boostBeneficiaryName,
  ]);

  useEffect(() => {
    void loadSponsorships();
  }, [loadSponsorships, scannedActivities.length]);

  const myAddr = membership.memberAddress.toLowerCase();
  const eligibleDept = useMemo(
    () =>
      actorsInDept.filter(
        (a) =>
          a.isActive !== false &&
          isSponsorableMemberType(a.memberType) &&
          a.address.toLowerCase() !== myAddr,
      ),
    [actorsInDept, myAddr],
  );
  const eligibleOther = useMemo(
    () =>
      otherActors.filter(
        (a) =>
          a.isActive !== false &&
          isSponsorableMemberType(a.memberType) &&
          a.address.toLowerCase() !== myAddr,
      ),
    [otherActors, myAddr],
  );

  const filterList = useCallback(
    (list: EcosystemActorLike[]) => {
      if (categoryFilter === "all") return list;
      if (categoryFilter === "structures") {
        return list.filter((a) => isStructureMemberType(a.memberType));
      }
      return list.filter((a) => !isStructureMemberType(a.memberType));
    },
    [categoryFilter],
  );

  const visibleDept = useMemo(
    () => filterList(eligibleDept),
    [eligibleDept, filterList],
  );
  const visibleOther = useMemo(
    () => filterList(eligibleOther),
    [eligibleOther, filterList],
  );

  const delegationByAddr = useMemo(() => {
    const map = new Map<string, DelegationItem>();
    for (const d of spData?.delegations ?? []) {
      map.set(d.beneficiaryAddress.toLowerCase(), d);
    }
    return map;
  }, [spData]);

  const minSoutienAlze = spData?.rules.minSoutienAlze ?? 10;
  const lockDays = spData?.rules.soutienLockDays ?? 321;
  const bonusAlze = spData?.rules.parrainageBonusAlze ?? 5;

  const { summary: vaultSummary } = computeVaultBalanceSummary({
    membershipCreatedAt: membership.createdAt,
    sponsorshipData: spData,
    scannedActivities,
  });

  const {
    hasOnChainData,
    accountAlze,
    vaultUnlockedAlze,
    availableAlze: totalAvailableAlze,
    lockedAlze: vaultLockedAlze,
    totalAlze: totalCombinedAlze,
    probationDaysLeft,
    vaultUnlockTimestamp: vaultUnlockTs,
  } = vaultSummary;

  const hasEnoughAlze = totalAvailableAlze >= minSoutienAlze;
  const missingAlze = Math.max(0, minSoutienAlze - totalAvailableAlze);
  const canInviteFriend = spData?.onChain
    ? spData.isMemberActive
    : membership.isActive !== false;
  const dateLocale = locale === "fr" ? "fr-FR" : "en-US";

  const openModal = (actor: EcosystemActorLike) => {
    setSelectedActor(actor);
    setAmountInput(String(minSoutienAlze));
    setDonationShareBps(5000);
    setTxError(null);
    setTxSuccessHash(null);
    setStatusMessage(null);
  };

  const closeModal = () => {
    if (submitting) return;
    setSelectedActor(null);
    setTxError(null);
    setTxSuccessHash(null);
    setStatusMessage(null);
  };

  const handleConfirmSupport = async () => {
    if (!selectedActor || !publicClient) return;
    const parsedAmt = Number(amountInput.replace(",", "."));
    if (!Number.isFinite(parsedAmt) || parsedAmt < minSoutienAlze) {
      setTxError(
        `Le montant minimum pour un parrainage de soutien est de ${minSoutienAlze} ALZE.`,
      );
      return;
    }
    if (parsedAmt > totalAvailableAlze) {
      setTxError(
        `Montant supérieur à vos ALZE disponibles (${totalAvailableAlze.toFixed(1)} ALZE).`,
      );
      return;
    }

    setSubmitting(true);
    setTxError(null);
    setTxSuccessHash(null);

    try {
      const amountWei = parseUnits(parsedAmt.toString(), 18);
      const beneficiary = getAddress(selectedActor.address);

      if (session.authMethod !== "metamask" && AA_CONFIG.isConfigured) {
        const aaIdentifier = `${session.authMethod}:${session.email || session.address}`;
        setStatusMessage("Vérification des soldes ALZE on-chain…");
        const { smartAccountAddress: sender } =
          await resolveRealSmartAccountAddress(publicClient, aaIdentifier);

        const [accountBalWei, walletAddr] = await Promise.all([
          publicClient.readContract({
            address: CONTRACT_ADDRESSES.Alize,
            abi: ALIZE_TOKEN_ABI,
            functionName: "balanceOf",
            args: [sender],
          }),
          publicClient
            .readContract({
              address: CONTRACT_ADDRESSES.WalletFactory,
              abi: WALLET_FACTORY_ABI,
              functionName: "walletOf",
              args: [sender],
            })
            .catch(() => zeroAddress),
        ]);

        const calls: BatchCallItem[] = [];
        let pullsFromVault = false;

        if (accountBalWei < amountWei) {
          const deficit = amountWei - accountBalWei;
          const hasVault =
            walletAddr.toLowerCase() !== zeroAddress.toLowerCase();
          const vaultUnlockedWei = hasVault
            ? await publicClient
                .readContract({
                  address: walletAddr,
                  abi: ALIZE_WALLET_ABI,
                  functionName: "unlockedBalance",
                })
                .catch(() => 0n)
            : 0n;

          if (!hasVault || vaultUnlockedWei < deficit) {
            throw new Error(
              "Solde ALZE disponible insuffisant pour ce montant.",
            );
          }

          pullsFromVault = true;
          calls.push({
            target: getAddress(walletAddr),
            value: 0n,
            data: encodeFunctionData({
              abi: ALIZE_WALLET_ABI,
              functionName: "send",
              args: [sender, deficit],
            }),
          });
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

        setStatusMessage(
          pullsFromVault
            ? "Rapatriement Coffre + soutien on-chain (0 gas)…"
            : "Envoi du soutien on-chain ERC-4337 (0 gas)…",
        );

        const res = await sendSponsoredAlizeBatchUserOp({
          publicClient,
          chainId: activeChainId,
          identifier: aaIdentifier,
          calls,
          callGasLimit: pullsFromVault ? 2_000_000n : 1_600_000n,
        });
        setTxSuccessHash(res.txHash);
      } else {
        await ensureActiveChainInWallet();
        setStatusMessage("1/2 • Approbation ALZE…");
        const approveHash = await writeContractAsync({
          chainId: activeChainId,
          address: CONTRACT_ADDRESSES.Alize,
          abi: ALIZE_TOKEN_ABI,
          functionName: "approve",
          args: [CONTRACT_ADDRESSES.AlizeStaking, amountWei],
        });
        await publicClient.waitForTransactionReceipt({ hash: approveHash });

        setStatusMessage("2/2 • Validation du soutien on-chain…");
        const soutienHash = await writeContractAsync({
          chainId: activeChainId,
          address: CONTRACT_ADDRESSES.AlizeStaking,
          abi: ALIZE_STAKING_ABI,
          functionName: "soutenir",
          args: [beneficiary, amountWei, donationShareBps],
        });
        await publicClient.waitForTransactionReceipt({ hash: soutienHash });
        setTxSuccessHash(soutienHash);
      }

      void loadSponsorships();
    } catch (err) {
      setTxError(formatSoutienError(err));
    } finally {
      setSubmitting(false);
      setStatusMessage(null);
    }
  };

  const handleQuickInvite = async () => {
    if (!canInviteFriend) return;
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://alize.network";
    const inviteUrl = `${origin}/?sponsor=${membership.memberAddress}`;
    const text = `Rejoins-moi sur Alize Chain ! En utilisant mon lien d'invitation, nous recevons chacun +${bonusAlze} ALZE à ton adhésion : ${inviteUrl}`;
    if (typeof navigator !== "undefined" && "share" in navigator) {
      try {
        await navigator.share({
          title: "Invitation Alize Chain",
          text,
          url: inviteUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setInviteCopied(true);
      setTimeout(() => setInviteCopied(false), 2000);
    } catch {
      // Ignore
    }
  };

  const allEligibleCount = eligibleDept.length + eligibleOther.length;
  const personsCount = [...eligibleDept, ...eligibleOther].filter(
    (a) => !isStructureMemberType(a.memberType),
  ).length;
  const structuresCount = allEligibleCount - personsCount;

  const parsedModalAmt = Number(amountInput.replace(",", ".")) || 0;
  const modalDonated = (parsedModalAmt * donationShareBps) / 10000;
  const modalRetained = Math.max(0, parsedModalAmt - modalDonated);
  const modalNeedsVaultPull =
    parsedModalAmt > accountAlze &&
    accountAlze + vaultUnlockedAlze >= parsedModalAmt;

  const renderActorCard = (actor: EcosystemActorLike) => {
    const existing = delegationByAddr.get(actor.address.toLowerCase());
    const typeMeta = getMemberTypeMeta(actor.memberType);
    const typeLabel = t(`memberTypes.${typeMeta.key}.title`);

    return (
      <div
        key={actor.id}
        className="rounded-2xl border border-neutral-100 bg-white p-3.5 shadow-[0_4px_16px_rgba(0,0,0,0.04)] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none"
      >
        <div className="flex items-start gap-3">
          <img
            src={actor.images[0] || "/venues/cacn-1.jpg"}
            alt={actor.name}
            className="h-14 w-14 shrink-0 rounded-xl bg-neutral-100 object-cover dark:bg-neutral-800"
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold text-neutral-950 dark:text-white">
              {actor.name}{" "}
              {actor.sigle && (
                <span className="font-normal text-neutral-400">
                  {actor.sigle}
                </span>
              )}
            </div>
            <div className="truncate text-[11px] font-semibold text-[#00A4EB] dark:text-[#14C0EB]">
              {typeLabel}
            </div>
            <div className="mt-1 flex items-center gap-1 text-[11px] text-neutral-500 dark:text-neutral-400">
              <MapPin className="h-3 w-3 shrink-0" />
              <span className="truncate">
                {actor.communeName} ({actor.departmentCode})
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
              {existing && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white">
                  <Check className="h-3 w-3" />
                  Soutenu ({existing.totalAlze.toFixed(0)} ALZE)
                </span>
              )}
              <button
                type="button"
                onClick={() => openModal(actor)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-black px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-neutral-800 active:scale-95 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
              >
                <HeartHandshake className="h-3.5 w-3.5" />
                <span>{existing ? "Soutenir +" : "Soutenir"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 px-4 py-4 lg:mx-auto lg:w-full lg:max-w-5xl lg:px-8 lg:py-6">
      {/* Real ALZE Balance Readiness Card */}
      <div className="rounded-2xl bg-neutral-950 p-4 text-white dark:border dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#14C0EB]">
            <Coins className="h-4 w-4" />
            <span>ALZE disponibles pour soutenir</span>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              hasEnoughAlze
                ? "bg-emerald-500/20 text-emerald-300"
                : "bg-amber-500/20 text-amber-300"
            }`}
          >
            {loadingSp
              ? "Synchronisation…"
              : hasEnoughAlze
                ? `Prêt (≥ ${minSoutienAlze} ALZE)`
                : `Min. ${minSoutienAlze} ALZE`}
          </span>
        </div>

        <div className="mt-2 text-2xl font-extrabold">
          {totalAvailableAlze.toFixed(2)} ALZE
        </div>
        {hasOnChainData && (
          <div className="mt-1 text-xs text-neutral-400">
            Compte actif : {accountAlze.toFixed(2)} ALZE • Coffre déverrouillé :{" "}
            {vaultUnlockedAlze.toFixed(2)} ALZE
          </div>
        )}
        {vaultLockedAlze > 0 && (
          <div className="mt-2.5 space-y-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-neutral-200">
              <Lock className="h-3 w-3" />
              <span>
                {t("dapp.account.sections.vaultLocked")} :{" "}
                {vaultLockedAlze.toFixed(2)} ALZE
                {probationDaysLeft > 0
                  ? ` (${t("dapp.account.sections.vaultProbationDays", { days: probationDaysLeft })})`
                  : ""}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-white/10 pt-2 text-xs text-neutral-300">
              <span>{t("dapp.account.sections.vaultTotal")}</span>
              <span className="font-bold text-white">
                {totalCombinedAlze.toFixed(2)} ALZE
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Heading + 3-way Category Filter */}
      <div>
        <h2 className="px-1 text-sm font-bold text-neutral-950 dark:text-white">
          Soutenir une personne ou une structure
        </h2>
        <p className="mt-0.5 px-1 text-xs text-neutral-500 dark:text-neutral-400">
          Artistes, curateurs, médiateurs, journalistes, chercheurs, lieux
          d&apos;exposition, artist-run spaces et réseaux (min. {minSoutienAlze}{" "}
          ALZE • blocage {lockDays} j).
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {(
          [
            { id: "all", label: `Tous (${allEligibleCount})` },
            { id: "persons", label: `Personnes (${personsCount})` },
            { id: "structures", label: `Structures (${structuresCount})` },
          ] as const
        ).map((tab) => {
          const active = categoryFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                active
                  ? "border-neutral-950 bg-neutral-950 text-white dark:border-white dark:bg-white dark:text-neutral-950"
                  : "border-neutral-200 bg-neutral-50 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {visibleDept.length === 0 && visibleOther.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-200 p-6 text-center text-xs text-neutral-500 dark:border-neutral-800">
          Aucun acteur éligible trouvé dans cette catégorie.
        </div>
      ) : (
        <div className="space-y-4">
          {visibleDept.length > 0 && (
            <div className="space-y-2.5">
              <div className="px-1 text-[11px] font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
                {t("dapp.ecosystem.sponsorship.inYourDept")}
              </div>
              <div className="space-y-2.5 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0">
                {visibleDept.map(renderActorCard)}
              </div>
            </div>
          )}

          {visibleOther.length > 0 && (
            <div className="space-y-2.5">
              <div className="px-1 text-[11px] font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
                {t("dapp.ecosystem.sponsorship.otherDepts")}
              </div>
              <div className="space-y-2.5 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0">
                {visibleOther.map(renderActorCard)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal: Soutenir OR Comment récupérer des ALZE */}
      {selectedActor && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="absolute inset-0" onClick={closeModal} />
          <div className="relative z-10 max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-neutral-200 bg-white p-5 shadow-2xl dark:border-neutral-800 dark:bg-neutral-950 sm:rounded-3xl">
            <div className="flex items-center justify-between gap-2 pb-3">
              <div className="flex min-w-0 items-center gap-2">
                <HeartHandshake className="h-5 w-5 shrink-0 text-[#00A4EB]" />
                <h3 className="truncate text-base font-bold text-neutral-950 dark:text-white">
                  {selectedActor.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {hasEnoughAlze ? (
              txSuccessHash ? (
                <div className="flex flex-col items-center gap-3 py-4 text-center">
                  <CheckCircle2 className="h-9 w-9 text-emerald-600" />
                  <div className="text-base font-bold text-neutral-950 dark:text-white">
                    Parrainage validé on-chain !
                  </div>
                  <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                    Votre soutien de {parsedModalAmt} ALZE envers{" "}
                    {selectedActor.name} est enregistré dans AlizeStaking (0
                    gas).
                  </p>
                  <div className="font-mono text-[11px] text-neutral-500">
                    Tx : {txSuccessHash.slice(0, 14)}…{txSuccessHash.slice(-8)}
                  </div>
                  <button
                    type="button"
                    onClick={closeModal}
                    className="mt-1 w-full rounded-xl bg-neutral-950 py-2.5 text-xs font-bold text-white dark:bg-white dark:text-neutral-950"
                  >
                    Fermer
                  </button>
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div>
                    <label className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                      Montant en ALZE (disponibles :{" "}
                      {totalAvailableAlze.toFixed(1)} ALZE)
                    </label>
                    <input
                      type="number"
                      min={minSoutienAlze}
                      step="1"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-lg font-bold text-neutral-950 outline-none focus:border-[#00A4EB] dark:border-neutral-800 dark:bg-neutral-900 dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    {[10, 25, 50].map((v) => (
                      <button
                        key={v}
                        type="button"
                        disabled={v > totalAvailableAlze}
                        onClick={() => setAmountInput(String(v))}
                        className="rounded-xl border border-neutral-200 bg-neutral-50 py-2 text-xs font-bold text-neutral-900 disabled:opacity-40 dark:border-neutral-800 dark:bg-neutral-900 dark:text-white"
                      >
                        {v} ALZE
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setAmountInput(
                          String(Math.floor(totalAvailableAlze * 10) / 10),
                        )
                      }
                      className="rounded-xl border border-neutral-200 bg-neutral-50 py-2 text-xs font-bold text-[#00A4EB] dark:border-neutral-800 dark:bg-neutral-900 dark:text-[#14C0EB]"
                    >
                      Max
                    </button>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                      Quote-part de don (blocage {lockDays} j)
                    </div>
                    <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                      {DONATION_OPTIONS.map((opt) => {
                        const active = donationShareBps === opt.bps;
                        return (
                          <button
                            key={opt.bps}
                            type="button"
                            onClick={() => setDonationShareBps(opt.bps)}
                            className={`rounded-xl border py-2 text-[11px] font-bold transition ${
                              active
                                ? "border-neutral-950 bg-neutral-950 text-white dark:border-white dark:bg-white dark:text-neutral-950"
                                : "border-neutral-200 bg-neutral-50 text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs dark:border-neutral-800 dark:bg-neutral-900">
                    <div>
                      • Don définitif à l&apos;échéance :{" "}
                      <strong>{modalDonated.toFixed(1)} ALZE</strong>
                    </div>
                    <div className="text-neutral-600 dark:text-neutral-400">
                      • Part récupérable après {lockDays} j :{" "}
                      <strong>{modalRetained.toFixed(1)} ALZE</strong>
                    </div>
                    {modalNeedsVaultPull && (
                      <div className="text-[#0082BA] dark:text-[#14C0EB]">
                        • Rapatriement automatique depuis votre Coffre inclus en
                        1 opération (0 gas).
                      </div>
                    )}
                  </div>

                  {statusMessage && (
                    <div className="flex items-center gap-2 text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                      <Loader2 className="h-4 w-4 animate-spin text-[#00A4EB]" />
                      <span>{statusMessage}</span>
                    </div>
                  )}

                  {txError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
                      {txError}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleConfirmSupport()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-neutral-950 py-3 text-xs font-bold text-white transition hover:bg-neutral-800 disabled:opacity-60 dark:bg-white dark:text-neutral-950"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <HeartHandshake className="h-4 w-4" />
                    )}
                    <span>
                      {submitting
                        ? "Validation on-chain…"
                        : `Confirmer le soutien (${parsedModalAmt || minSoutienAlze} ALZE • 0 gas)`}
                    </span>
                  </button>
                </div>
              )
            ) : (
              /* INSUFFICIENT ALZE -> HOW TO EARN ALZE */
              <div className="space-y-3">
                <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <div className="font-bold">
                      Solde ALZE insuffisant ({totalAvailableAlze.toFixed(1)} /{" "}
                      {minSoutienAlze} ALZE)
                    </div>
                    <p className="mt-0.5 leading-relaxed">
                      Il vous manque{" "}
                      <strong>{missingAlze.toFixed(1)} ALZE</strong> pour
                      soutenir {selectedActor.name}.
                    </p>
                  </div>
                </div>

                {vaultLockedAlze > 0 && (
                  <div className="flex items-start gap-2 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-neutral-400" />
                    <span>
                      Vous avez{" "}
                      <strong>{vaultLockedAlze.toFixed(1)} ALZE</strong> en
                      probation dans votre Coffre
                      {vaultUnlockTs > 0
                        ? ` (déblocage le ${new Date(vaultUnlockTs * 1000).toLocaleDateString(dateLocale)})`
                        : " (30 jours)"}
                      .
                    </span>
                  </div>
                )}

                <div className="text-xs font-bold text-neutral-950 dark:text-white">
                  Comment récupérer des ALZE dès maintenant ?
                </div>

                <button
                  type="button"
                  onClick={() => {
                    closeModal();
                    onGoNews();
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl border border-neutral-200 bg-white p-3 text-left transition hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-[#00A4EB] dark:bg-neutral-800">
                    <Newspaper className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-neutral-950 dark:text-white">
                      Partager des actualités culturelles
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      +2 ALZE liquides (+0,8 % IRC / +1,2 % ICE) par actualité
                      partagée.
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    closeModal();
                    onGoQr();
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl border border-neutral-200 bg-white p-3 text-left transition hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-[#00A4EB] dark:bg-neutral-800">
                    <QrCode className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-neutral-950 dark:text-white">
                      Visiter une exposition, un atelier ou une conférence
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      +2 ALZE liquides crédités à chaque scan QR validé.
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={!canInviteFriend}
                  onClick={() => void handleQuickInvite()}
                  className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition ${
                    canInviteFriend
                      ? "border-neutral-200 bg-white hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900"
                      : "cursor-not-allowed border-neutral-200 bg-neutral-100 opacity-60 dark:border-neutral-800 dark:bg-neutral-900/60"
                  }`}
                >
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      canInviteFriend
                        ? "bg-neutral-100 text-[#00A4EB] dark:bg-neutral-800"
                        : "bg-neutral-200 text-neutral-400 dark:bg-neutral-800 dark:text-neutral-500"
                    }`}
                  >
                    <UserPlus className="h-4 w-4" />
                  </div>
                  <div>
                    <div
                      className={`text-xs font-bold ${
                        canInviteFriend
                          ? "text-neutral-950 dark:text-white"
                          : "text-neutral-500 dark:text-neutral-400"
                      }`}
                    >
                      {!canInviteFriend
                        ? "Inviter un ami (compte inactif)"
                        : inviteCopied
                          ? "Lien d'invitation copié !"
                          : "Inviter un ami sur Alize"}
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      {canInviteFriend
                        ? `+${bonusAlze} ALZE crédités à son adhésion via votre lien.`
                        : "Disponible dès que votre compte est actif on-chain (validation Fondation)."}
                    </div>
                  </div>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
