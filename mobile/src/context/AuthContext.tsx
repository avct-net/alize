import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getAddress, keccak256, toBytes, type Address } from "viem";
import { syncMembershipToServer } from "../lib/api";
import { MemberTypeId } from "../lib/memberTypes";
import type { AuthSession, StoredMembership } from "../lib/types";

const SESSION_KEY = "alize_auth_session_v1";
const MEMBERSHIPS_KEY = "alize_memberships_v1";

/**
 * Matches frontend/src/lib/authAccount.tsx counterfactual fallback derivation.
 */
export function deriveCounterfactualSmartAccount(identifier: string): Address {
  const hash = keccak256(
    toBytes(`alize-erc4337-poc-v1:${identifier.trim().toLowerCase()}`),
  );
  return getAddress(`0x${hash.slice(-40)}`);
}

async function readStoredMemberships(): Promise<
  Record<string, StoredMembership>
> {
  try {
    const raw = await AsyncStorage.getItem(MEMBERSHIPS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StoredMembership>) : {};
  } catch {
    return {};
  }
}

async function writeStoredMemberships(
  map: Record<string, StoredMembership>,
): Promise<void> {
  try {
    await AsyncStorage.setItem(MEMBERSHIPS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export interface AuthResult {
  session: AuthSession;
  membership: StoredMembership | null;
}

interface AuthContextValue {
  session: AuthSession | null;
  membership: StoredMembership | null;
  isHydrated: boolean;
  signInWithEmail: (
    email: string,
    options?: {
      autoProvisionAdmin?: boolean;
      overrideAddress?: Address;
      preloadedMembership?: StoredMembership | null;
    },
  ) => Promise<AuthResult>;
  signInWithOAuth: (provider: "google" | "apple") => Promise<AuthResult>;
  saveMembership: (record: StoredMembership) => Promise<void>;
  clearMembershipForCurrentSession: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [membership, setMembership] = useState<StoredMembership | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(SESSION_KEY);
        if (raw && active) {
          const parsed = JSON.parse(raw) as AuthSession;
          if (parsed?.address) {
            const all = await readStoredMemberships();
            if (!active) return;
            setSession(parsed);
            setMembership(all[parsed.address.toLowerCase()] ?? null);
          }
        }
      } catch {
        // Ignore storage errors
      } finally {
        if (active) setIsHydrated(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const persistSession = useCallback(
    async (next: AuthSession): Promise<AuthResult> => {
      const all = await readStoredMemberships();
      const foundMembership = all[next.address.toLowerCase()] ?? null;
      setSession(next);
      setMembership(foundMembership);
      try {
        await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return { session: next, membership: foundMembership };
    },
    [],
  );

  const signInWithEmail = useCallback(
    async (
      email: string,
      options?: {
        autoProvisionAdmin?: boolean;
        overrideAddress?: Address;
        preloadedMembership?: StoredMembership | null;
      },
    ): Promise<AuthResult> => {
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
        const all = await readStoredMemberships();
        all[addr.toLowerCase()] = options.preloadedMembership;
        await writeStoredMemberships(all);
      } else if (options?.autoProvisionAdmin) {
        const all = await readStoredMemberships();
        if (!all[addr.toLowerCase()]) {
          all[addr.toLowerCase()] = {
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
          await writeStoredMemberships(all);
        }
      }

      return persistSession(next);
    },
    [persistSession],
  );

  const signInWithOAuth = useCallback(
    async (provider: "google" | "apple"): Promise<AuthResult> => {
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

  const saveMembership = useCallback(
    async (record: StoredMembership) => {
      const all = await readStoredMemberships();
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
          await AsyncStorage.setItem(
            SESSION_KEY,
            JSON.stringify(syncedSession),
          );
        } catch {
          // Ignore
        }
      }

      await writeStoredMemberships(all);
      setMembership(record);

      if (session?.email && session.authMethod === "email") {
        syncMembershipToServer({
          email: session.email,
          membership: record,
        }).catch(() => {
          // Non-blocking sync
        });
      }
    },
    [session],
  );

  const clearMembershipForCurrentSession = useCallback(async () => {
    if (!session) return;
    const all = await readStoredMemberships();
    delete all[session.address.toLowerCase()];
    await writeStoredMemberships(all);
    setMembership(null);
  }, [session]);

  const signOut = useCallback(async () => {
    setSession(null);
    setMembership(null);
    try {
      await AsyncStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      membership,
      isHydrated,
      signInWithEmail,
      signInWithOAuth,
      saveMembership,
      clearMembershipForCurrentSession,
      signOut,
    }),
    [
      session,
      membership,
      isHydrated,
      signInWithEmail,
      signInWithOAuth,
      saveMembership,
      clearMembershipForCurrentSession,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
