"use client";

import { useState } from "react";
import { CheckCircle2, ChevronLeft, CreditCard, Loader2 } from "lucide-react";
import {
  decodeEventLog,
  encodeFunctionData,
  formatUnits,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useWriteContract,
} from "wagmi";
import { useI18n } from "@/i18n/I18nProvider";
import {
  resolveRealSmartAccountAddress,
  sendSponsoredAlizeUserOp,
} from "@/lib/aaClient";
import type { AuthSession, StoredMembership } from "@/lib/authAccount";
import {
  AA_CONFIG,
  CONTRACT_ADDRESSES,
  MEMBERSHIP_REGISTRY_ABI,
  PRICE_ORACLE_ABI,
} from "@/lib/contracts";
import {
  activeChain,
  activeChainId,
  ensureActiveChainInWallet,
} from "@/lib/wagmi";
import {
  encodeCountryCode,
  encodeRegionCode,
  encodeSubdivisionCode,
  resolveRegionCode,
  type SelectedLocation,
} from "@/lib/geo";
import {
  getMemberTypeMeta,
  requiresFoundationValidation,
  type MemberTypeId,
} from "@/lib/memberTypes";
import type { EnrichedActor } from "./BoostStep";

interface SimulatedPaymentStepProps {
  session: AuthSession;
  location: SelectedLocation;
  memberType: MemberTypeId;
  name: string;
  sigle: string;
  profileImageUrl: string | null;
  boostBeneficiary: EnrichedActor | null;
  donationShareBps: number;
  sponsorAddress?: Address | null;
  onBack: () => void;
  onCompleted: (membership: StoredMembership) => void;
}

interface AttestResponse {
  simulatedFiatStatus: string;
  signer: Address;
  payment: {
    member: Address;
    fiatAmountEur: string;
    paymentRef: Hex;
    locationHash: Hex;
    deadline: string;
    nonce: string;
  };
  signature: Hex;
}

export function SimulatedPaymentStep({
  session,
  location,
  memberType,
  name,
  sigle,
  profileImageUrl,
  boostBeneficiary,
  donationShareBps,
  sponsorAddress,
  onBack,
  onCompleted,
}: SimulatedPaymentStepProps) {
  const { t } = useI18n();
  const { address: wagmiAddress, isConnected, chainId: walletChainId } =
    useAccount();
  const publicClient = usePublicClient({ chainId: activeChainId });
  const { writeContractAsync } = useWriteContract();

  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const typeMeta = getMemberTypeMeta(memberType);
  const canExecuteOnChainDirectly =
    session.authMethod === "metamask" && isConnected && Boolean(wagmiAddress);
  const canExecuteViaERC4337 =
    session.authMethod !== "metamask" &&
    AA_CONFIG.isConfigured &&
    Boolean(publicClient);
  const canExecuteOnChain = canExecuteOnChainDirectly || canExecuteViaERC4337;

  const { data: feeConfig } = useReadContract({
    chainId: activeChainId,
    address: CONTRACT_ADDRESSES.MembershipRegistry,
    abi: MEMBERSHIP_REGISTRY_ABI,
    functionName: "feeConfig",
  });

  const { data: oracleRound } = useReadContract({
    chainId: activeChainId,
    address: CONTRACT_ADDRESSES.PriceOracle,
    abi: PRICE_ORACLE_ABI,
    functionName: "latestRoundData",
  });

  const { data: oracleDecimals } = useReadContract({
    chainId: activeChainId,
    address: CONTRACT_ADDRESSES.PriceOracle,
    abi: PRICE_ORACLE_ABI,
    functionName: "decimals",
  });

  const registrationFeeEurWei =
    feeConfig?.registrationFeeEur ?? 8n * 10n ** 18n;
  const registrationFeeEur = Number(formatUnits(registrationFeeEurWei, 18));
  const memberSharePct = feeConfig ? Number(feeConfig.memberShareBps) / 100 : 30;
  const boostSharePct = feeConfig
    ? Number(feeConfig.collectivelyBoostShareBps) / 100
    : 35;
  const foundationSharePct = feeConfig
    ? Number(feeConfig.foundationShareBps) / 100
    : 35;

  let estimatedAlze = 120;
  if (oracleRound && oracleRound[1] > 0n && oracleDecimals !== undefined) {
    const priceEur = Number(formatUnits(oracleRound[1], oracleDecimals));
    if (priceEur > 0) {
      estimatedAlze = Math.round(registrationFeeEur / priceEur);
    }
  }

  const runRegistration = async (simulateOnly: boolean) => {
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const aaIdentifier = `${session.authMethod}:${session.email || session.address}`;
      let targetAddress: Address =
        !simulateOnly && canExecuteOnChainDirectly && wagmiAddress
          ? wagmiAddress
          : session.address;

      if (!simulateOnly && canExecuteViaERC4337 && publicClient) {
        const resolved = await resolveRealSmartAccountAddress(
          publicClient,
          aaIdentifier,
        );
        targetAddress = resolved.smartAccountAddress;
      }

      const resolvedRegionCode =
        location.regionCode ??
        resolveRegionCode(location.countryCode, location.departmentCode);

      setStatusMessage("1/3 • Validation du paiement…");
      const attestRes = await fetch("/api/payment/attest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          member: targetAddress,
          countryCode: location.countryCode,
          regionCode: resolvedRegionCode,
          subdivisionCode: location.departmentCode,
          fiatAmountEur: registrationFeeEurWei.toString(),
        }),
      });

      if (!attestRes.ok) {
        const err = (await attestRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          err.error || "Erreur lors de l'attestation de paiement.",
        );
      }

      const attestData = (await attestRes.json()) as AttestResponse;

      let cardId = String(Math.floor(100 + Math.random() * 900));
      let walletAddress: Address = targetAddress;
      let txHash: Hex | undefined;

      if (!simulateOnly) {
        // Validate sponsor on-chain before submitting so an inactive/self referral never reverts registration
        let effectiveSponsor: Address = zeroAddress;
        if (
          sponsorAddress &&
          sponsorAddress.toLowerCase() !== targetAddress.toLowerCase()
        ) {
          if (publicClient) {
            try {
              const sponsorActive = await publicClient.readContract({
                address: CONTRACT_ADDRESSES.MembershipRegistry,
                abi: MEMBERSHIP_REGISTRY_ABI,
                functionName: "isActive",
                args: [sponsorAddress],
              });
              if (sponsorActive) {
                effectiveSponsor = sponsorAddress;
              }
            } catch {
              effectiveSponsor = zeroAddress;
            }
          } else {
            effectiveSponsor = sponsorAddress;
          }
        }

        // Validate optional boostBeneficiary on-chain so off-chain seed venues never revert registration
        let effectiveBoostBeneficiary: Address = zeroAddress;
        let effectiveDonationShareBps = 0;
        if (
          boostBeneficiary &&
          boostBeneficiary.address.toLowerCase() !== targetAddress.toLowerCase()
        ) {
          if (publicClient) {
            try {
              const canBoost = await publicClient.readContract({
                address: CONTRACT_ADDRESSES.MembershipRegistry,
                abi: MEMBERSHIP_REGISTRY_ABI,
                functionName: "isBoostable",
                args: [boostBeneficiary.address],
              });
              if (canBoost) {
                effectiveBoostBeneficiary = boostBeneficiary.address;
                effectiveDonationShareBps = donationShareBps;
              }
            } catch {
              effectiveBoostBeneficiary = zeroAddress;
              effectiveDonationShareBps = 0;
            }
          } else {
            effectiveBoostBeneficiary = boostBeneficiary.address;
            effectiveDonationShareBps = donationShareBps;
          }
        }

        const registerArgs = [
          memberType,
          "",
          {
            countryCode: encodeCountryCode(location.countryCode),
            regionCode: encodeRegionCode(resolvedRegionCode),
            subdivisionCode: encodeSubdivisionCode(location.departmentCode),
          },
          effectiveSponsor,
          effectiveBoostBeneficiary,
          effectiveDonationShareBps,
          {
            member: attestData.payment.member,
            fiatAmountEur: BigInt(attestData.payment.fiatAmountEur),
            paymentRef: attestData.payment.paymentRef,
            locationHash: attestData.payment.locationHash,
            deadline: BigInt(attestData.payment.deadline),
            nonce: BigInt(attestData.payment.nonce),
          },
          attestData.signature,
        ] as const;

        let hash: Hex;
        if (canExecuteViaERC4337 && publicClient) {
          setStatusMessage("2/3 • Envoi ERC-4337 sponsorisé (0 gas)…");
          const registerCalldata = encodeFunctionData({
            abi: MEMBERSHIP_REGISTRY_ABI,
            functionName: "registerMember",
            args: registerArgs,
          });
          const aaResult = await sendSponsoredAlizeUserOp({
            publicClient,
            chainId: activeChainId,
            identifier: aaIdentifier,
            target: CONTRACT_ADDRESSES.MembershipRegistry,
            data: registerCalldata,
          });
          hash = aaResult.txHash;
          targetAddress = aaResult.sender;
        } else {
          setStatusMessage(
            `2/3 • Connexion au réseau ${activeChain.name} (${activeChainId})…`,
          );
          await ensureActiveChainInWallet();
          setStatusMessage("2/3 • Confirmation on-chain…");
          hash = await writeContractAsync({
            chainId: activeChainId,
            address: CONTRACT_ADDRESSES.MembershipRegistry,
            abi: MEMBERSHIP_REGISTRY_ABI,
            functionName: "registerMember",
            args: registerArgs,
          });
        }

        txHash = hash;
        setStatusMessage("2/3 • Attente de validation…");

        if (publicClient) {
          const receipt = await publicClient.waitForTransactionReceipt({
            hash,
          });
          let foundRegistered = false;
          for (const log of receipt.logs) {
            try {
              const decoded = decodeEventLog({
                abi: MEMBERSHIP_REGISTRY_ABI,
                data: log.data,
                topics: log.topics,
              });
              if (decoded.eventName === "MemberRegistered") {
                walletAddress = decoded.args.wallet;
                cardId = decoded.args.cardId.toString();
                foundRegistered = true;
                break;
              }
            } catch {
              // Ignore unrelated logs
            }
          }
          if (!foundRegistered) {
            throw new Error(
              "L'inscription on-chain n'a pas émis MemberRegistered. Vérifiez le bundler et réessayez.",
            );
          }
        }
      }

      setStatusMessage("3/3 • Création de votre fiche profil…");
      const saveRes = await fetch("/api/actors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          address: targetAddress,
          cardId,
          memberType,
          name,
          sigle,
          countryCode: location.countryCode,
          departmentCode: location.departmentCode,
          departmentName: location.departmentName,
          regionName: location.regionName,
          postalCode: location.postalCode,
          communeName: location.communeName,
          coordinates: location.coordinates,
          images: profileImageUrl ? [profileImageUrl] : ["/venues/cacn-1.jpg"],
        }),
      });

      if (!saveRes.ok) {
        throw new Error(
          "Échec de la sauvegarde du fichier JSON public sur le serveur.",
        );
      }

      onCompleted({
        memberAddress: targetAddress,
        walletAddress,
        cardId,
        memberType,
        name: name.trim(),
        sigle: sigle.trim().toUpperCase(),
        avatarUrl: profileImageUrl ?? undefined,
        location,
        mode: simulateOnly ? "poc_simulated" : "onchain",
        isActive: !requiresFoundationValidation(memberType),
        txHash,
        paymentRef: attestData.payment.paymentRef,
        boostBeneficiaryName: boostBeneficiary
          ? boostBeneficiary.sigle || boostBeneficiary.name
          : undefined,
        donationShareBps: boostBeneficiary ? donationShareBps : undefined,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Une erreur est survenue pendant l'adhésion.";
      setErrorMessage(msg);
    } finally {
      setSubmitting(false);
      setStatusMessage(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="relative flex h-12 shrink-0 items-center justify-center border-b border-neutral-100 px-4 dark:border-neutral-800">
        <button
          type="button"
          onClick={onBack}
          disabled={submitting}
          aria-label={t("common.back")}
          className="absolute left-3 flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 transition hover:bg-neutral-100 disabled:opacity-40 dark:text-white dark:hover:bg-neutral-800"
        >
          <ChevronLeft className="h-5 w-5" strokeWidth={2.2} />
        </button>
        <span className="text-[15px] font-semibold text-neutral-950 dark:text-white">
          {t("payment.headerTitle")}
        </span>
      </div>

      <div className="alize-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5">
        <div className="rounded-2xl bg-neutral-950 p-5 text-white dark:border dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex items-center justify-between text-xs text-neutral-400">
            <span>{t("payment.membershipLabel")}</span>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white">
              {t("payment.pocBadge")}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold">{registrationFeeEur} €</span>
            {session.authMethod === "metamask" && (
              <span className="text-sm text-neutral-400">
                ≈ {estimatedAlze} ALZE
              </span>
            )}
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-[11px] text-neutral-300">
            <div>
              <div className="text-neutral-400">{t("payment.shareMember")}</div>
              <div className="font-semibold">{memberSharePct}%</div>
            </div>
            <div>
              <div className="text-neutral-400">{t("payment.shareBoost")}</div>
              <div className="font-semibold">{boostSharePct}%</div>
            </div>
            <div>
              <div className="text-neutral-400">
                {t("payment.shareNetwork")}
              </div>
              <div className="font-semibold">{foundationSharePct}%</div>
            </div>
          </div>
        </div>

        {/* Summary */}
        <div className="space-y-2.5 rounded-2xl border border-neutral-200 bg-white p-4 text-[13px] dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex justify-between gap-2">
            <span className="text-neutral-500 dark:text-neutral-400">
              {t("payment.summaryProfile")}
            </span>
            <span className="font-semibold text-neutral-950 dark:text-white">
              {t(`memberTypes.${typeMeta.key}.title`)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-neutral-500 dark:text-neutral-400">
              {t("payment.summaryName")}
            </span>
            <span className="font-semibold text-neutral-950 dark:text-white">
              {name}
              {sigle ? ` (${sigle})` : ""}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-neutral-500 dark:text-neutral-400">
              {t("payment.summaryLocation")}
            </span>
            <span className="font-semibold text-neutral-950 dark:text-white">
              {location.communeName} ({location.departmentCode || location.countryCode})
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-neutral-500 dark:text-neutral-400">
              {t("payment.summarySponsor")}
            </span>
            <span className="text-right font-semibold text-neutral-950 dark:text-white">
              {boostBeneficiary
                ? `${boostBeneficiary.sigle || boostBeneficiary.name} (${
                    donationShareBps === 0
                      ? t("boost.zeroPercentLoan")
                      : `${donationShareBps / 100}%`
                  })`
                : t("payment.summarySponsorDefault")}
            </span>
          </div>
        </div>

        {/* Minimal PoC fiat notice */}
        <div className="flex items-start gap-2.5 rounded-xl bg-neutral-100 p-3.5 text-xs text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400">
          <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-neutral-700 dark:text-neutral-300" />
          <p>{t("payment.pocNotice")}</p>
        </div>

        {canExecuteOnChainDirectly &&
          walletChainId !== undefined &&
          walletChainId !== activeChainId && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
              <span>
                Wallet sur le réseau #{walletChainId} (attendu : {activeChain.name} #
                {activeChainId})
              </span>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setErrorMessage(null);
                  void ensureActiveChainInWallet().catch((err) => {
                    setErrorMessage(
                      err instanceof Error
                        ? err.message
                        : "Impossible de basculer sur le réseau Alize L1.",
                    );
                  });
                }}
                className="shrink-0 rounded-lg bg-amber-900 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-amber-800 dark:bg-amber-400 dark:text-black"
              >
                Basculer
              </button>
            </div>
          )}

        {statusMessage && (
          <div className="flex items-center gap-2 rounded-xl border border-[#00A4EB]/25 bg-[#00A4EB]/10 px-3.5 py-2.5 text-xs font-medium text-[#00A4EB] dark:border-[#14C0EB]/30 dark:bg-[#14C0EB]/10 dark:text-[#14C0EB]">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#00A4EB] dark:text-[#14C0EB]" />
            <span>{statusMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-400">
            {errorMessage}
          </div>
        )}
      </div>

      <div className="shrink-0 space-y-2 border-t border-neutral-100 bg-white px-5 pt-3 pb-6 dark:border-neutral-800 dark:bg-neutral-950">
        {canExecuteOnChain ? (
          <>
            <button
              type="button"
              disabled={submitting}
              onClick={() => runRegistration(false)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-black py-3.5 text-[14px] font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-black"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              <span>
                {canExecuteViaERC4337
                  ? t("payment.ctaAA", { fee: registrationFeeEur })
                  : t("payment.ctaOnChain", { fee: registrationFeeEur })}
              </span>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => runRegistration(true)}
              className="w-full rounded-xl border border-neutral-200 bg-white py-2.5 text-[13px] font-medium text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
            >
              {t("payment.ctaDemo", { fee: registrationFeeEur })}
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={submitting}
            onClick={() => runRegistration(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-black py-3.5 text-[15px] font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            <span>{t("payment.ctaDemo", { fee: registrationFeeEur })}</span>
          </button>
        )}
      </div>
    </div>
  );
}
