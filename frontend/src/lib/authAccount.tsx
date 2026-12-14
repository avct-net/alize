"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { getAddress, keccak256, toBytes, type Address, type Hex } from "viem";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import type { SelectedLocation } from "./geo";
import { MemberTypeId } from "./memberTypes";
import { activeChainId, ensureActiveChainInWallet } from "./wagmi";

export type AuthMethod = "email" | "google" | "apple" | "metamask";
export type AccountKind = "smart_account" | "classic_eoa";

export interface AuthSession {
  authMethod: AuthMethod;
  accountKind: AccountKind;
  address: Address;
  email?: string;
  displayName?: string;
}

export interface StoredMembership {
  memberAddress: Address;
  walletAddress: Address;
  cardId: string;
  memberType: MemberTypeId;
  name: string;
  sigle: string;
  avatarUrl?: string;
  location: SelectedLocation;
  mode: "onchain" | "poc_simulated";
  isActive?: boolean;
  txHash?: Hex;
  paymentRef?: Hex;
  boostBeneficiaryName?: string;
  donationShareBps?: number;
  createdAt: string;
}

const SESSION_KEY = "alize_auth_session_v1";
const MEMBERSHIPS_KEY = "alize_memberships_v1";

/**
 * Deterministic counterfactual Smart Account address for the PoC AA layer.
 * In production, replace with Privy / Alchemy Account Kit / ZeroDev CREATE2 address.
 */
function deriveCounterfactualSmartAccount(identifier: string): Address {
  const hash = keccak256(toBytes(`alize-erc4337-poc-v1:${identifier.trim().toLowerCase()}`));
  return getAddress(`0x${hash.slice(-40)}`);
}

function readStoredMemberships(): Record<string, StoredMembership> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(MEMBERSHIPS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StoredMembership>) : {};
  } catch {
    return {};
  }
}

function writeStoredMemberships(map: Record<string, StoredMembership>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MEMBERSHIPS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export interface AuthResult {
  session: AuthSession;
  membership: StoredMembership | null;
}

interface AuthAccountContextValue {
  session: AuthSession | null;
  membership: StoredMembership | null;
  isHydrated: boolean;
  isConnectingWallet: boolean;
  walletChainId: number | undefined;
  isWrongNetwork: boolean;
  switchToActiveChain: () => Promise<void>;
  signInWithEmail: (
    email: string,
    options?: {
      autoProvisionAdmin?: boolean;
      overrideAddress?: Address;
      preloadedMembership?: StoredMembership | null;
    },
  ) => AuthResult;
  signInWithOAuth: (provider: "google" | "apple") => AuthResult;
  signInWithClassicWallet: () => Promise<AuthResult>;
  saveMembership: (record: StoredMembership) => void;
  clearMembershipForCurrentSession: () => void;
  signOut: () => void;
}

const AuthAccountContext = createContext<AuthAccountContextValue | null>(null);

export function AuthAccountProvider({ children }: { children: ReactNode }) {
  const {
    address: wagmiAddress,
    isConnected: isWagmiConnected,
    chainId: wagmiChainId,
  } = useAccount();
  const { connectors, connectAsync, isPending: isConnectingWallet } =
    useConnect();
  const { disconnect } = useDisconnect();

  const [session, setSession] = useState<AuthSession | null>(null);
  const [membership, setMembership] = useState<StoredMembership | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

  const loadMembershipForAddress = useCallback((addr: Address) => {
    const all = readStoredMemberships();
    return all[addr.toLowerCase()] ?? null;
  }, []);

  // Hydrate persisted session
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AuthSession;
        if (parsed?.address) {
          setSession(parsed);
          setMembership(loadMembershipForAddress(parsed.address));
        }
      }
    } catch {
      // Ignore storage errors
    } finally {
      setIsHydrated(true);
    }
  }, [loadMembershipForAddress]);

  // Keep classic MetaMask session synced if account changes in wallet
  useEffect(() => {
    if (
      session?.authMethod === "metamask" &&
      isWagmiConnected &&
      wagmiAddress &&
      wagmiAddress.toLowerCase() !== session.address.toLowerCase()
    ) {
      const updated: AuthSession = {
        ...session,
        address: wagmiAddress,
      };
      setSession(updated);
      setMembership(loadMembershipForAddress(wagmiAddress));
      try {
        window.localStorage.setItem(SESSION_KEY, JSON.stringify(updated));
      } catch {
        // Ignore
      }
    }
  }, [session, isWagmiConnected, wagmiAddress, loadMembershipForAddress]);

  const persistSession = useCallback(
    (next: AuthSession): AuthResult => {
      const foundMembership = loadMembershipForAddress(next.address);
      setSession(next);
      setMembership(foundMembership);
      try {
        window.localStorage.setItem(SESSION_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return { session: next, membership: foundMembership };
    },
    [loadMembershipForAddress],
  );

  const signInWithEmail = useCallback(
    (
      email: string,
      options?: {
        autoProvisionAdmin?: boolean;
        overrideAddress?: Address;
        preloadedMembership?: StoredMembership | null;
      },
    ): AuthResult => {
      const normalized = email.trim().toLowerCase();
      const addr =
        options?.preloadedMembership?.memberAddress ??
        options?.overrideAddress ??
        deriveCounterfactualSmartAccount(`email:${normalized}`);
      const next: AuthSession = {
        authMethod: "email",
        accountKind: "smart_account",
        address: addr,
        email: normalized,
      };
      if (options?.preloadedMembership) {
        const all = readStoredMemberships();
        all[addr.toLowerCase()] = options.preloadedMembership;
        writeStoredMemberships(all);
      } else if (options?.autoProvisionAdmin) {
        const existing = readStoredMemberships()[addr.toLowerCase()];
        if (!existing) {
          const adminMembership: StoredMembership = {
            memberAddress: addr,
            walletAddress: addr,
            cardId: "0",
            memberType: MemberTypeId.INSTITUTIONAL_OPERATOR,
            name: "Admin Fondation Alize",
            sigle: "ADM",
            location: {
              countryCode: "FR",
              countryLabel: "France",
              departmentCode: "30",
              departmentName: "Gard",
              regionCode: "76",
              regionName: "Occitanie",
              postalCode: "30000",
              communeName: "Nîmes",
              coordinates: [4.3601, 43.8367],
            },
            mode: "poc_simulated",
            createdAt: new Date().toISOString(),
          };
          const all = readStoredMemberships();
          all[addr.toLowerCase()] = adminMembership;
          writeStoredMemberships(all);
        }
      }
      return persistSession(next);
    },
    [persistSession],
  );

  const signInWithOAuth = useCallback(
    (provider: "google" | "apple"): AuthResult => {
      const demoEmail =
        provider === "google"
          ? "membre.google@alize.app"
          : "membre.apple@alize.app";
      const addr = deriveCounterfactualSmartAccount(`${provider}:${demoEmail}`);
      const next: AuthSession = {
        authMethod: provider,
        accountKind: "smart_account",
        address: addr,
        email: demoEmail,
      };
      return persistSession(next);
    },
    [persistSession],
  );

  const switchToActiveChain = useCallback(async () => {
    await ensureActiveChainInWallet();
  }, []);

  const restoreOrProvisionWalletMembership = useCallback(
    async (connectedAddr: Address) => {
      const existing = loadMembershipForAddress(connectedAddr);
      if (existing) return;

      // 1. If the connected wallet holds DEFAULT_ADMIN_ROLE or MODERATOR_ROLE (e.g. Core multisig/admin),
      //    auto-provision the admin session so it enters the DApp directly without onboarding.
      try {
        const rolesRes = await fetch(
          `/api/auth/roles?address=${encodeURIComponent(connectedAddr)}`,
          { cache: "no-store" },
        );
        if (rolesRes.ok) {
          const rolesData = (await rolesRes.json()) as {
            canManageActions?: boolean;
          };
          if (rolesData.canManageActions) {
            const adminMembership: StoredMembership = {
              memberAddress: connectedAddr,
              walletAddress: connectedAddr,
              cardId: "0",
              memberType: MemberTypeId.INSTITUTIONAL_OPERATOR,
              name: "Admin Fondation Alize",
              sigle: "ADM",
              location: {
                countryCode: "FR",
                countryLabel: "France",
                departmentCode: "30",
                departmentName: "Gard",
                regionCode: "76",
                regionName: "Occitanie",
                postalCode: "30000",
                communeName: "Nîmes",
                coordinates: [4.3601, 43.8367],
              },
              mode: "onchain",
              isActive: true,
              createdAt: new Date().toISOString(),
            };
            const all = readStoredMemberships();
            all[connectedAddr.toLowerCase()] = adminMembership;
            writeStoredMemberships(all);
            return;
          }
        }
      } catch {
        // Continue to actor lookup
      }

      // 2. If this wallet already has a registered actor profile on the server, restore it.
      try {
        const actorsRes = await fetch("/api/actors?includeInactive=true", {
          cache: "no-store",
        });
        if (actorsRes.ok) {
          const actorsData = (await actorsRes.json()) as {
            actors?: Array<{
              address: Address;
              cardId?: string;
              memberType: MemberTypeId;
              name: string;
              sigle?: string;
              images?: string[];
              countryCode?: string;
              departmentCode?: string;
              departmentName?: string;
              regionName?: string;
              postalCode?: string;
              communeName?: string;
              coordinates?: [number, number] | null;
              isActive?: boolean;
              createdAt?: string;
            }>;
            otherActors?: Array<{
              address: Address;
              cardId?: string;
              memberType: MemberTypeId;
              name: string;
              sigle?: string;
              images?: string[];
              countryCode?: string;
              departmentCode?: string;
              departmentName?: string;
              regionName?: string;
              postalCode?: string;
              communeName?: string;
              coordinates?: [number, number] | null;
              isActive?: boolean;
              createdAt?: string;
            }>;
          };
          const pool = [
            ...(actorsData.actors ?? []),
            ...(actorsData.otherActors ?? []),
          ];
          const match = pool.find(
            (a) => a.address.toLowerCase() === connectedAddr.toLowerCase(),
          );
          if (match) {
            const restored: StoredMembership = {
              memberAddress: connectedAddr,
              walletAddress: connectedAddr,
              cardId: match.cardId || "0",
              memberType: match.memberType,
              name: match.name,
              sigle: match.sigle || "",
              avatarUrl: match.images?.[0],
              location: {
                countryCode: match.countryCode || "FR",
                countryLabel:
                  (match.countryCode || "FR") === "FR"
                    ? "France"
                    : match.countryCode || "FR",
                departmentCode: match.departmentCode || "75",
                departmentName: match.departmentName || "",
                regionName: match.regionName || "",
                postalCode: match.postalCode || "",
                communeName: match.communeName || "",
                coordinates: match.coordinates ?? null,
              },
              mode: "onchain",
              isActive: match.isActive,
              createdAt: match.createdAt || new Date().toISOString(),
            };
            const all = readStoredMemberships();
            all[connectedAddr.toLowerCase()] = restored;
            writeStoredMemberships(all);
          }
        }
      } catch {
        // Proceed to onboarding if lookup fails
      }
    },
    [loadMembershipForAddress],
  );

  const signInWithClassicWallet = useCallback(async (): Promise<AuthResult> => {
    if (isWagmiConnected && wagmiAddress) {
      await ensureActiveChainInWallet();
      await restoreOrProvisionWalletMembership(wagmiAddress);
      const next: AuthSession = {
        authMethod: "metamask",
        accountKind: "classic_eoa",
        address: wagmiAddress,
      };
      return persistSession(next);
    }

    const injectedConnector = connectors[0];
    if (!injectedConnector) {
      throw new Error("NO_WALLET");
    }

    const res = await connectAsync({
      connector: injectedConnector,
      chainId: activeChainId,
    });
    await ensureActiveChainInWallet();
    const connectedAddr = res.accounts[0];
    await restoreOrProvisionWalletMembership(connectedAddr);
    const next: AuthSession = {
      authMethod: "metamask",
      accountKind: "classic_eoa",
      address: connectedAddr,
    };
    return persistSession(next);
  }, [
    connectors,
    connectAsync,
    isWagmiConnected,
    wagmiAddress,
    persistSession,
    restoreOrProvisionWalletMembership,
  ]);

  const saveMembership = useCallback(
    (record: StoredMembership) => {
      const all = readStoredMemberships();
      all[record.memberAddress.toLowerCase()] = record;
      if (
        session &&
        session.address.toLowerCase() !== record.memberAddress.toLowerCase()
      ) {
        all[session.address.toLowerCase()] = record;
        const syncedSession: AuthSession = {
          ...session,
          address: record.memberAddress,
        };
        setSession(syncedSession);
        try {
          window.localStorage.setItem(
            SESSION_KEY,
            JSON.stringify(syncedSession),
          );
        } catch {
          // Ignore storage errors
        }
      }
      writeStoredMemberships(all);
      setMembership(record);

      // Persist completed membership to server-side email account store when available
      if (session?.email && session.authMethod === "email") {
        fetch("/api/auth/membership", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: session.email,
            membership: record,
          }),
        }).catch(() => {
          // Non-blocking sync
        });
      }
    },
    [session],
  );

  const clearMembershipForCurrentSession = useCallback(() => {
    if (!session) return;
    const all = readStoredMemberships();
    delete all[session.address.toLowerCase()];
    writeStoredMemberships(all);
    setMembership(null);
  }, [session]);

  const signOut = useCallback(() => {
    if (session?.authMethod === "metamask" && isWagmiConnected) {
      disconnect();
    }
    setSession(null);
    setMembership(null);
    try {
      window.localStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore
    }
  }, [session, isWagmiConnected, disconnect]);

  const isWrongNetwork = Boolean(
    session?.authMethod === "metamask" &&
      isWagmiConnected &&
      wagmiChainId !== undefined &&
      wagmiChainId !== activeChainId,
  );

  const value = useMemo(
    () => ({
      session,
      membership,
      isHydrated,
      isConnectingWallet,
      walletChainId: wagmiChainId,
      isWrongNetwork,
      switchToActiveChain,
      signInWithEmail,
      signInWithOAuth,
      signInWithClassicWallet,
      saveMembership,
      clearMembershipForCurrentSession,
      signOut,
    }),
    [
      session,
      membership,
      isHydrated,
      isConnectingWallet,
      wagmiChainId,
      isWrongNetwork,
      switchToActiveChain,
      signInWithEmail,
      signInWithOAuth,
      signInWithClassicWallet,
      saveMembership,
      clearMembershipForCurrentSession,
      signOut,
    ],
  );

  return (
    <AuthAccountContext.Provider value={value}>
      {children}
    </AuthAccountContext.Provider>
  );
}

export function useAuthAccount() {
  const ctx = useContext(AuthAccountContext);
  if (!ctx) {
    throw new Error("useAuthAccount must be used within AuthAccountProvider");
  }
  return ctx;
}
