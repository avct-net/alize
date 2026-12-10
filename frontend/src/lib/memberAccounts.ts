import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getAddress, isAddress, keccak256, toBytes, type Address } from "viem";
import type { StoredMembership } from "./authAccount";

export interface StoredMemberAccount {
  email: string;
  passwordSalt: string;
  passwordHash: string;
  address: Address;
  membership?: StoredMembership;
  createdAt: string;
  updatedAt: string;
}

interface MemberAccountsStoreFile {
  accounts: StoredMemberAccount[];
}

const DEFAULT_ACCOUNTS_FILE = path.join(
  process.cwd(),
  "data",
  "member-accounts.json",
);

function getAccountsFilePath(): string {
  const custom = process.env.ALIZE_MEMBER_ACCOUNTS_FILE?.trim();
  return custom ? path.resolve(custom) : DEFAULT_ACCOUNTS_FILE;
}

export function deriveEmailSmartAccountAddress(email: string): Address {
  const hash = keccak256(
    toBytes(`alize-erc4337-poc-v1:email:${email.trim().toLowerCase()}`),
  );
  return getAddress(`0x${hash.slice(-40)}`);
}

function hashPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, saltHex, 64).toString("hex");
}

function verifyPasswordHash(
  password: string,
  saltHex: string,
  expectedHashHex: string,
): boolean {
  const derived = Buffer.from(hashPassword(password, saltHex), "hex");
  const expected = Buffer.from(expectedHashHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

async function readAccountsStore(): Promise<MemberAccountsStoreFile> {
  const filePath = getAccountsFilePath();
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<MemberAccountsStoreFile>;
    if (Array.isArray(parsed.accounts)) {
      return { accounts: parsed.accounts };
    }
  } catch {
    // Store not created yet
  }
  return { accounts: [] };
}

async function writeAccountsStore(
  store: MemberAccountsStoreFile,
): Promise<void> {
  const filePath = getAccountsFilePath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(store, null, 2), "utf8");
}

export async function findMemberAccountByEmail(
  email: string,
): Promise<StoredMemberAccount | null> {
  const normalized = email.trim().toLowerCase();
  const store = await readAccountsStore();
  return store.accounts.find((a) => a.email === normalized) ?? null;
}

export async function createMemberAccount(input: {
  email: string;
  password: string;
  address?: Address;
}): Promise<{ created: boolean; account: StoredMemberAccount }> {
  const normalized = input.email.trim().toLowerCase();
  const store = await readAccountsStore();
  const existing = store.accounts.find((a) => a.email === normalized);
  if (existing) {
    return { created: false, account: existing };
  }

  const saltHex = crypto.randomBytes(16).toString("hex");
  const now = new Date().toISOString();
  const resolvedAddress =
    input.address && isAddress(input.address)
      ? getAddress(input.address)
      : deriveEmailSmartAccountAddress(normalized);

  const account: StoredMemberAccount = {
    email: normalized,
    passwordSalt: saltHex,
    passwordHash: hashPassword(input.password, saltHex),
    address: resolvedAddress,
    createdAt: now,
    updatedAt: now,
  };

  store.accounts.push(account);
  await writeAccountsStore(store);
  return { created: true, account };
}

export async function verifyMemberAccountCredentials(
  email: string,
  password: string,
): Promise<{
  found: boolean;
  valid: boolean;
  account?: StoredMemberAccount;
}> {
  const account = await findMemberAccountByEmail(email);
  if (!account) {
    return { found: false, valid: false };
  }
  const valid = verifyPasswordHash(
    password,
    account.passwordSalt,
    account.passwordHash,
  );
  return {
    found: true,
    valid,
    account: valid ? account : undefined,
  };
}

export async function saveMembershipForEmailAccount(input: {
  email: string;
  membership: StoredMembership;
}): Promise<StoredMemberAccount | null> {
  const normalized = input.email.trim().toLowerCase();
  const store = await readAccountsStore();
  const idx = store.accounts.findIndex((a) => a.email === normalized);
  if (idx === -1) {
    return null;
  }

  const current = store.accounts[idx];
  const updated: StoredMemberAccount = {
    ...current,
    address: getAddress(input.membership.memberAddress),
    membership: {
      ...input.membership,
      memberAddress: getAddress(input.membership.memberAddress),
      walletAddress: getAddress(input.membership.walletAddress),
    },
    updatedAt: new Date().toISOString(),
  };

  store.accounts[idx] = updated;
  await writeAccountsStore(store);
  return updated;
}
