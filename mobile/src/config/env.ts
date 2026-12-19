import { defineChain, type Address } from "viem";

const rawApiBase = (
  process.env.EXPO_PUBLIC_API_BASE_URL?.trim() || "https://alize.network"
).replace(/\/+$/, "");

export const API_BASE_URL = rawApiBase;

export const CHAIN_ID = Number(process.env.EXPO_PUBLIC_CHAIN_ID || "69331");
export const CHAIN_NAME =
  process.env.EXPO_PUBLIC_CHAIN_NAME?.trim() || "Alize L1";
export const RPC_URL =
  process.env.EXPO_PUBLIC_RPC_URL?.trim() ||
  "https://163.172.81.125.nip.io/ext/bc/2PqCqXtqc7MVdNB7fTXkapAWVPSfGHjbgekKqnqp1NEbKrApph/rpc";

export const alizeChain = defineChain({
  id: CHAIN_ID,
  name: CHAIN_NAME,
  nativeCurrency: {
    name: process.env.EXPO_PUBLIC_CHAIN_CURRENCY_NAME?.trim() || "Alize",
    symbol: process.env.EXPO_PUBLIC_CHAIN_CURRENCY_SYMBOL?.trim() || "ALIZE",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: [RPC_URL],
    },
  },
});

export const CONTRACT_ADDRESSES = {
  Alize: (process.env.EXPO_PUBLIC_ALIZE_ADDRESS?.trim() ||
    "0x84c9Eb483085725d33492Bc56121a5a3F67AD95a") as Address,
  AlizeTreasury: (process.env.EXPO_PUBLIC_ALIZE_TREASURY_ADDRESS?.trim() ||
    "0x79f3969c19D15f0119dDb58eaF07e1D6eAFeE99a") as Address,
  WalletFactory: (process.env.EXPO_PUBLIC_WALLET_FACTORY_ADDRESS?.trim() ||
    "0xa0A0cc29DBbb06E6B29BdfB2b793c9277a8587a3") as Address,
  ResilienceIndex: (process.env.EXPO_PUBLIC_RESILIENCE_INDEX_ADDRESS?.trim() ||
    "0x604A1045b45f2283AbDC1E6a4dF44e01F53aDee3") as Address,
  MembershipCard: (process.env.EXPO_PUBLIC_MEMBERSHIP_CARD_ADDRESS?.trim() ||
    "0xb61285789F19d6fe0B6ad2EC96547251EAA40165") as Address,
  MembershipRegistry: (process.env.EXPO_PUBLIC_MEMBERSHIP_REGISTRY_ADDRESS?.trim() ||
    "0xA8CEE75f7CF4C04291cFeD906BDC7c39041ee937") as Address,
  AlizeStaking: (process.env.EXPO_PUBLIC_ALIZE_STAKING_ADDRESS?.trim() ||
    "0x275becC3773AC5401d75B34deB23fc0639455691") as Address,
  ImpactCertificate: (process.env.EXPO_PUBLIC_IMPACT_CERTIFICATE_ADDRESS?.trim() ||
    "0x534644De1029380735370B7Fe5C627BEE265e1dd") as Address,
  ActionValidator: (process.env.EXPO_PUBLIC_ACTION_VALIDATOR_ADDRESS?.trim() ||
    "0xFabDd3E2bC780BE19a247999b51be66846A89014") as Address,
  CampaignManager: (process.env.EXPO_PUBLIC_CAMPAIGN_MANAGER_ADDRESS?.trim() ||
    "0xFD7a3eb33e3590F10576CFA2dec879EBA7b8F1A7") as Address,
  SupportCoupon: (process.env.EXPO_PUBLIC_SUPPORT_COUPON_ADDRESS?.trim() ||
    "0xf8eDF3d0f440D99920eA363141B335F96b8eD11e") as Address,
  PriceOracle: (process.env.EXPO_PUBLIC_PRICE_ORACLE_ADDRESS?.trim() ||
    "0xddefffcbDBd281f5e591738546F693703690e437") as Address,
  EditorialImpactIndex: (process.env.EXPO_PUBLIC_EDITORIAL_IMPACT_INDEX_ADDRESS?.trim() ||
    "0xDc8014386BadCe50aC016D2cCCa2CC11E0034644") as Address,
} as const;

export const AA_CONFIG = {
  entryPointAddress: (process.env.EXPO_PUBLIC_ENTRYPOINT_ADDRESS?.trim() ||
    "0xe2D96837cf02A538296406Fe18b8c15119C4Ae27") as Address,
  factoryAddress: (process.env.EXPO_PUBLIC_AA_FACTORY_ADDRESS?.trim() ||
    "0x1552581D82aa166f31b8Ee67e5f0683871Cc1aed") as Address,
  paymasterAddress: (process.env.EXPO_PUBLIC_PAYMASTER_ADDRESS?.trim() ||
    "0x194799C5e88E3B653634b1bd0A2a1E0868c2F806") as Address,
  paymasterUrl: `${API_BASE_URL}/api/aa/paymaster`,
  bundlerUrl: `${API_BASE_URL}/api/aa/bundler`,
  isConfigured: true,
} as const;

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

export function resolveAssetUrl(path: string | null | undefined): string | null {
  if (!path || !path.trim()) return null;
  const trimmed = path.trim();
  if (/^(https?:|file:|content:|data:)/i.test(trimmed)) {
    return trimmed;
  }
  const normalized = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `${API_BASE_URL}${normalized}`;
}
