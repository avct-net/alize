"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  Clock,
  Loader2,
  MapPin,
  ShieldCheck,
  UserCheck,
  UserX,
} from "lucide-react";
import { getAddress, isAddress, type Address, type Hex } from "viem";
import { useAccount, usePublicClient, useWriteContract } from "wagmi";
import { useI18n } from "@/i18n/I18nProvider";
import type { PublicActorRecord } from "@/lib/actors";
import type { AuthSession, StoredMembership } from "@/lib/authAccount";
import {
  CONTRACT_ADDRESSES,
  MEMBERSHIP_REGISTRY_ABI,
} from "@/lib/contracts";
import {
  getMemberTypeMeta,
  requiresFoundationValidation,
} from "@/lib/memberTypes";
import { activeChainId, ensureActiveChainInWallet } from "@/lib/wagmi";

interface MemberValidationPanelProps {
  session: AuthSession;
  membership: StoredMembership;
  isDefaultAdmin: boolean;
  isModerator: boolean;
  onStatusChanged?: () => void;
  onBack: () => void;
}

type ValidationFilter = "pending" | "active" | "all";

function shortenAddress(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function MemberValidationPanel({
  session,
  membership,
  isDefaultAdmin,
  isModerator,
  onStatusChanged,
  onBack,
}: MemberValidationPanelProps) {
  const { t } = useI18n();
  const { address: wagmiAddress, isConnected } = useAccount();
  const publicClient = usePublicClient({ chainId: activeChainId });
  const { writeContractAsync } = useWriteContract();

  const canWriteOnChain =
    session.authMethod === "metamask" && isConnected && Boolean(wagmiAddress);
  const actorAddress: Address =
    canWriteOnChain && wagmiAddress ? wagmiAddress : membership.memberAddress;

  const [actors, setActors] = useState<PublicActorRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<ValidationFilter>("pending");
  const [busyAddress, setBusyAddress] = useState<string | null>(null);
  const [manualAddress, setManualAddress] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadActors = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/actors?includeInactive=true", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        actors?: PublicActorRecord[];
        otherActors?: PublicActorRecord[];
      };
      const all = [...(data.actors ?? []), ...(data.otherActors ?? [])];
      // Show newest registrations first so newly registered pending members appear on top
      all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      setActors(all);
    } catch {
      // Keep empty list gracefully
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadActors();
  }, []);

  const supportEligibleActors = useMemo(
    () => actors.filter((a) => requiresFoundationValidation(a.memberType)),
    [actors],
  );

  const pendingActors = useMemo(
    () => supportEligibleActors.filter((a) => a.isActive === false),
    [supportEligibleActors],
  );

  const activeActors = useMemo(
    () => supportEligibleActors.filter((a) => a.isActive !== false),
    [supportEligibleActors],
  );

  const visibleActors = useMemo(() => {
    if (filter === "pending") return pendingActors;
    if (filter === "active") return activeActors;
    return supportEligibleActors;
  }, [filter, pendingActors, activeActors, supportEligibleActors]);

  const executeSetActiveState = async (
    targetAddress: Address,
    nextActive: boolean,
    simulateOnly: boolean,
  ) => {
    setBusyAddress(targetAddress.toLowerCase());
    setError(null);
    setFeedback(null);

    try {
      let txHash: Hex | undefined;

      if (!simulateOnly && canWriteOnChain) {
        let isRegisteredOnChain = true;
        if (publicClient) {
          isRegisteredOnChain = await publicClient
            .readContract({
              address: CONTRACT_ADDRESSES.MembershipRegistry,
              abi: MEMBERSHIP_REGISTRY_ABI,
              functionName: "isRegistered",
              args: [getAddress(targetAddress)],
            })
            .catch(() => true);
        }

        if (isRegisteredOnChain) {
          await ensureActiveChainInWallet();
          txHash = await writeContractAsync({
            chainId: activeChainId,
            address: CONTRACT_ADDRESSES.MembershipRegistry,
            abi: MEMBERSHIP_REGISTRY_ABI,
            functionName: "setMemberActiveState",
            args: [getAddress(targetAddress), nextActive],
          });
          if (publicClient) {
            await publicClient.waitForTransactionReceipt({ hash: txHash });
          }
        }
      }

      const res = await fetch("/api/actors/activate", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actorAddress,
          memberAddress: getAddress(targetAddress),
          isActive: nextActive,
          txHash,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        actor?: PublicActorRecord;
        txHash?: Hex;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(payload.error || t("dapp.home.admin.actionError"));
      }

      const effectiveTxHash = txHash ?? payload.txHash;

      if (payload.actor) {
        setActors((prev) =>
          prev.map((a) =>
            a.address.toLowerCase() === targetAddress.toLowerCase()
              ? payload.actor!
              : a,
          ),
        );
      }

      onStatusChanged?.();
      setFeedback(
        nextActive
          ? effectiveTxHash
            ? t("dapp.home.admin.memberActivatedOnChain", {
                tx: `${effectiveTxHash.slice(0, 10)}…`,
              })
            : t("dapp.home.admin.memberActivatedPoc")
          : t("dapp.home.admin.memberDeactivatedMsg"),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("dapp.home.admin.actionError"),
      );
    } finally {
      setBusyAddress(null);
    }
  };

  const handleManualActivate = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = manualAddress.trim();
    if (!isAddress(trimmed)) {
      setError(t("dapp.home.admin.invalidMemberAddress"));
      return;
    }
    await executeSetActiveState(
      getAddress(trimmed),
      true,
      !canWriteOnChain,
    );
    setManualAddress("");
  };

  return (
    <div className="flex flex-col">
      <div className="relative flex h-12 shrink-0 items-center justify-center border-b border-neutral-100 px-12 dark:border-neutral-800">
        <button
          type="button"
          onClick={onBack}
          aria-label={t("common.back")}
          className="absolute left-3 flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 transition hover:bg-neutral-100 dark:text-white dark:hover:bg-neutral-800"
        >
          <ChevronLeft className="h-5 w-5" strokeWidth={2.2} />
        </button>
        <span className="truncate text-[15px] font-semibold text-neutral-950 dark:text-white">
          {t("dapp.home.admin.validateMembersTitle")}
        </span>
      </div>

      <div className="space-y-4 px-4 py-4 lg:mx-auto lg:w-full lg:max-w-4xl lg:px-8 lg:py-8">
        {/* Role & smart contract info header */}
        <div className="rounded-2xl bg-neutral-950 p-4 text-white dark:border dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#14C0EB]">
              <ShieldCheck className="h-4 w-4" />
              {t("dapp.home.admin.authorizedAccess")}
            </span>
            <div className="flex flex-wrap justify-end gap-1">
              {isDefaultAdmin && (
                <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-[10px]">
                  DEFAULT_ADMIN_ROLE
                </span>
              )}
              {isModerator && (
                <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-[10px]">
                  MODERATOR_ROLE
                </span>
              )}
            </div>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-neutral-300">
            {t("dapp.home.admin.validationIntro")}
          </p>
          <div className="mt-2 font-mono text-[10px] text-neutral-400">
            MembershipRegistry: {shortenAddress(CONTRACT_ADDRESSES.MembershipRegistry)}
          </div>
        </div>

        {feedback && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
            {feedback}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Filter tabs */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              {
                id: "pending" as const,
                label: `${t("dapp.home.admin.filterPending")} (${pendingActors.length})`,
              },
              {
                id: "active" as const,
                label: `${t("dapp.home.admin.filterActive")} (${activeActors.length})`,
              },
              {
                id: "all" as const,
                label: `${t("dapp.home.admin.filterAll")} (${supportEligibleActors.length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                filter === tab.id
                  ? "bg-black text-white dark:bg-white dark:text-black"
                  : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Members list */}
        {loading ? (
          <div className="py-8 text-center text-xs text-neutral-500">
            {t("common.loading")}
          </div>
        ) : visibleActors.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-neutral-200 p-6 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
            {filter === "pending"
              ? t("dapp.home.admin.noPendingMembers")
              : t("dapp.home.admin.noMembers")}
          </div>
        ) : (
          <div className="space-y-3">
            {visibleActors.map((actor) => {
              const meta = getMemberTypeMeta(actor.memberType);
              const localizedType = t(`memberTypes.${meta.key}.title`);
              const isPending = actor.isActive === false;
              const isBusy = busyAddress === actor.address.toLowerCase();

              return (
                <div
                  key={actor.id}
                  className={`rounded-2xl border p-3.5 transition ${
                    isPending
                      ? "border-amber-200 bg-amber-50/40 dark:border-amber-900/50 dark:bg-amber-950/20"
                      : "border-neutral-100 bg-white dark:border-neutral-800 dark:bg-neutral-900"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <img
                      src={actor.images[0] || "/venues/cacn-1.jpg"}
                      alt={actor.name}
                      className="h-12 w-12 shrink-0 rounded-xl bg-neutral-100 object-cover dark:bg-neutral-800"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="truncate text-sm font-bold text-neutral-950 dark:text-white">
                          {actor.name}{" "}
                          {actor.sigle && (
                            <span className="font-normal text-neutral-400">
                              {actor.sigle}
                            </span>
                          )}
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            isPending
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300"
                              : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400"
                          }`}
                        >
                          {isPending ? (
                            <Clock className="h-3 w-3" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          {isPending
                            ? t("dapp.home.admin.statusPending")
                            : t("dapp.home.admin.statusActive")}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                        <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                          {localizedType}
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          <MapPin className="h-3 w-3" />
                          {actor.communeName} ({actor.departmentCode})
                        </span>
                      </div>

                      <div className="mt-1 font-mono text-[10px] text-neutral-400">
                        {shortenAddress(actor.address)}
                        {actor.activationTxHash &&
                          ` • tx ${actor.activationTxHash.slice(0, 10)}…`}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-end gap-1.5 border-t border-neutral-100 pt-2.5 dark:border-neutral-800">
                    {isPending ? (
                      canWriteOnChain ? (
                        <>
                          <button
                            type="button"
                            disabled={Boolean(busyAddress)}
                            onClick={() =>
                              executeSetActiveState(actor.address, true, true)
                            }
                            className="rounded-xl border border-neutral-200 px-2.5 py-1.5 text-[11px] font-medium text-neutral-600 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-300"
                          >
                            PoC
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busyAddress)}
                            onClick={() =>
                              executeSetActiveState(actor.address, true, false)
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl bg-black px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-black"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <UserCheck className="h-3.5 w-3.5" />
                            )}
                            <span>{t("dapp.home.admin.activateOnChainBtn")}</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(busyAddress)}
                          onClick={() =>
                            executeSetActiveState(actor.address, true, true)
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-black px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-black"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <UserCheck className="h-3.5 w-3.5" />
                          )}
                          <span>{t("dapp.home.admin.activateMemberBtn")}</span>
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(busyAddress)}
                        onClick={() =>
                          executeSetActiveState(
                            actor.address,
                            false,
                            !canWriteOnChain,
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-400"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <UserX className="h-3.5 w-3.5" />
                        )}
                        <span>{t("dapp.home.admin.suspendMemberBtn")}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Manual activation by Ethereum address (direct MembershipRegistry call) */}
        <form
          onSubmit={handleManualActivate}
          className="space-y-2.5 rounded-2xl border border-neutral-200 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-neutral-900/70"
        >
          <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
            {t("dapp.home.admin.manualActivateTitle")}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={manualAddress}
              onChange={(e) => setManualAddress(e.target.value)}
              placeholder="0x…"
              className="min-w-0 flex-1 rounded-xl border border-neutral-200 bg-white px-3 py-2 font-mono text-xs text-neutral-950 outline-none focus:border-black dark:border-neutral-700 dark:bg-neutral-950 dark:text-white dark:focus:border-white"
            />
            <button
              type="submit"
              disabled={Boolean(busyAddress) || !manualAddress.trim()}
              className="shrink-0 rounded-xl bg-black px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-black"
            >
              {t("dapp.home.admin.activateShort")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
