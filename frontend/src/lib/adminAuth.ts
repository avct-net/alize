import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  createPublicClient,
  getAddress,
  http,
  isAddress,
  keccak256,
  toBytes,
  type Address,
} from "viem";
import {
  CONTRACT_ADDRESSES,
  DEFAULT_ADMIN_ROLE_HASH,
  MEMBERSHIP_REGISTRY_ABI,
  MODERATOR_ROLE_HASH,
} from "./contracts";

export interface AdminCredentialsStore {
  network?: string;
  chainId?: string;
  adminMultisig: Address;
  adminAccount: {
    email: string;
    password: string;
    address: Address;
    roles: string[];
  };
  moderators?: Address[];
}

export interface ResolvedMemberRoles {
  isDefaultAdmin: boolean;
  isModerator: boolean;
  canManageActions: boolean;
  roles: string[];
}

function deriveAdminSmartAccount(email: string): Address {
  const hash = keccak256(
    toBytes(`alize-erc4337-poc-v1:email:${email.trim().toLowerCase()}`),
  );
  return getAddress(`0x${hash.slice(-40)}`);
}

function safePasswordEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function loadAdminCredentials(): Promise<AdminCredentialsStore | null> {
  const envEmail = process.env.ALIZE_ADMIN_EMAIL?.trim().toLowerCase();
  const envPassword = process.env.ALIZE_ADMIN_PASSWORD?.trim();
  const envMultisig = process.env.ALIZE_ADMIN_MULTISIG?.trim();

  if (envEmail && envPassword) {
    return {
      adminMultisig:
        envMultisig && isAddress(envMultisig)
          ? getAddress(envMultisig)
          : "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      adminAccount: {
        email: envEmail,
        password: envPassword,
        address: deriveAdminSmartAccount(envEmail),
        roles: ["DEFAULT_ADMIN_ROLE", "MODERATOR_ROLE"],
      },
    };
  }

  const candidates = [
    path.join(process.cwd(), "data", "admin-credentials.json"),
    path.resolve(process.cwd(), "..", "backend", "deployments", "default.json"),
  ];

  for (const filePath of candidates) {
    try {
      const raw = await fs.readFile(filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<AdminCredentialsStore>;
      if (parsed.adminAccount?.email && parsed.adminAccount?.password) {
        return {
          network: parsed.network,
          chainId: parsed.chainId,
          adminMultisig:
            parsed.adminMultisig && isAddress(parsed.adminMultisig)
              ? getAddress(parsed.adminMultisig)
              : "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
          adminAccount: {
            email: parsed.adminAccount.email.trim().toLowerCase(),
            password: parsed.adminAccount.password,
            address:
              parsed.adminAccount.address && isAddress(parsed.adminAccount.address)
                ? getAddress(parsed.adminAccount.address)
                : deriveAdminSmartAccount(parsed.adminAccount.email),
            roles: parsed.adminAccount.roles ?? [
              "DEFAULT_ADMIN_ROLE",
              "MODERATOR_ROLE",
            ],
          },
          moderators: parsed.moderators,
        };
      }
    } catch {
      // Try next source
    }
  }

  return null;
}

export interface SeededDemoMemberRecord {
  memberType: string;
  memberTypeId: number;
  name: string;
  sigle: string;
  email: string;
  password: string;
  address: Address;
  wallet: Address;
  cardId: string;
  countryCode: string;
  departmentCode: string;
  departmentName: string;
  region: string;
  regionName: string;
  postalCode: string;
  communeName: string;
  geo: string;
  probationExpired?: boolean;
  registeredAt: string;
  boostBeneficiaryName?: string;
  donationShareBps?: number;
}

export type PublicSeededDemoMember = Omit<SeededDemoMemberRecord, "password">;

export async function loadDemoMemberAccounts(): Promise<
  SeededDemoMemberRecord[]
> {
  const candidates = [
    path.join(process.cwd(), "data", "demo-accounts.json"),
    path.resolve(process.cwd(), "..", "backend", "deployments", "default.json"),
  ];

  for (const filePath of candidates) {
    try {
      const raw = await fs.readFile(filePath, "utf8");
      const parsed = JSON.parse(raw) as {
        accounts?: unknown[];
        demoAccounts?: unknown[];
      };
      const list = Array.isArray(parsed.accounts)
        ? parsed.accounts
        : Array.isArray(parsed.demoAccounts)
          ? parsed.demoAccounts
          : [];

      const validItems = list.filter((entry): entry is SeededDemoMemberRecord => {
        if (!entry || typeof entry !== "object") return false;
        const r = entry as Record<string, unknown>;
        return (
          typeof r.email === "string" &&
          typeof r.password === "string" &&
          typeof r.address === "string" &&
          isAddress(r.address) &&
          typeof r.wallet === "string" &&
          isAddress(r.wallet) &&
          typeof r.cardId === "string"
        );
      });

      if (validItems.length > 0) {
        return validItems.map((item) => ({
          ...item,
          email: item.email.trim().toLowerCase(),
          address: getAddress(item.address),
          wallet: getAddress(item.wallet),
        }));
      }
    } catch {
      // Try next candidate
    }
  }

  return [];
}

export async function verifyDemoMemberEmailPassword(
  email: string,
  password: string,
): Promise<{
  isDemoMember: boolean;
  valid: boolean;
  member?: PublicSeededDemoMember;
}> {
  const normalized = email.trim().toLowerCase();
  const accounts = await loadDemoMemberAccounts();
  const match = accounts.find((acc) => acc.email === normalized);
  if (!match) {
    return { isDemoMember: false, valid: true };
  }

  const valid = safePasswordEqual(password, match.password);
  if (!valid) {
    return { isDemoMember: true, valid: false };
  }

  const { password: _omitted, ...publicMember } = match;
  void _omitted;
  return {
    isDemoMember: true,
    valid: true,
    member: publicMember,
  };
}

export async function verifyAdminEmailPassword(
  email: string,
  password: string,
): Promise<{
  isAdminEmail: boolean;
  valid: boolean;
  adminAddress?: Address;
  roles?: string[];
}> {
  const normalized = email.trim().toLowerCase();
  const store = await loadAdminCredentials();
  if (!store) {
    return { isAdminEmail: false, valid: true };
  }

  if (normalized !== store.adminAccount.email) {
    return { isAdminEmail: false, valid: true };
  }

  const valid = safePasswordEqual(password, store.adminAccount.password);
  return {
    isAdminEmail: true,
    valid,
    adminAddress: valid ? store.adminAccount.address : undefined,
    roles: valid ? store.adminAccount.roles : undefined,
  };
}

/**
 * Resolves DEFAULT_ADMIN_ROLE and MODERATOR_ROLE for an address using:
 * 1. Deployed admin-credentials.json / deployments/default.json (works in PoC & offline mode)
 * 2. Live on-chain MembershipRegistry.hasRole(...) check when the RPC node is reachable.
 */
export async function resolveMemberRoles(
  address: string,
): Promise<ResolvedMemberRoles> {
  if (!address || !isAddress(address)) {
    return {
      isDefaultAdmin: false,
      isModerator: false,
      canManageActions: false,
      roles: [],
    };
  }

  const normalized = address.toLowerCase();
  let isDefaultAdmin = false;
  let isModerator = false;

  const store = await loadAdminCredentials();
  if (store) {
    if (
      normalized === store.adminAccount.address.toLowerCase() ||
      normalized === store.adminMultisig.toLowerCase()
    ) {
      isDefaultAdmin = true;
      isModerator = true;
    }
    if (
      Array.isArray(store.moderators) &&
      store.moderators.some((m) => m.toLowerCase() === normalized)
    ) {
      isModerator = true;
    }
  }

  // Also check live on-chain roles if RPC is reachable
  if (!isDefaultAdmin || !isModerator) {
    const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL?.trim();
    if (rpcUrl) {
      try {
        const client = createPublicClient({
          transport: http(rpcUrl, { timeout: 1500 }),
        });
        const [onChainRegAdmin, onChainRegMod] = await Promise.all([
          client.readContract({
            address: CONTRACT_ADDRESSES.MembershipRegistry,
            abi: MEMBERSHIP_REGISTRY_ABI,
            functionName: "hasRole",
            args: [DEFAULT_ADMIN_ROLE_HASH, getAddress(address)],
          }),
          client.readContract({
            address: CONTRACT_ADDRESSES.MembershipRegistry,
            abi: MEMBERSHIP_REGISTRY_ABI,
            functionName: "hasRole",
            args: [MODERATOR_ROLE_HASH, getAddress(address)],
          }),
        ]);
        if (onChainRegAdmin) isDefaultAdmin = true;
        if (onChainRegMod) isModerator = true;
      } catch {
        // RPC offline in PoC mode — fall back gracefully to local store
      }
    }
  }

  const roles: string[] = [];
  if (isDefaultAdmin) roles.push("DEFAULT_ADMIN_ROLE");
  if (isModerator) roles.push("MODERATOR_ROLE");

  return {
    isDefaultAdmin,
    isModerator,
    canManageActions: isDefaultAdmin || isModerator,
    roles,
  };
}
