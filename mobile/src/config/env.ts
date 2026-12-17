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
    "0x4C9B1e8A2bC0A4d0C33a12882E333b7AB3fc4C4a") as Address,
  AlizeTreasury: (process.env.EXPO_PUBLIC_ALIZE_TREASURY_ADDRESS?.trim() ||
    "0x5DfC1C5b422054AaA9CDAA9FAC86e42c4dD41371") as Address,
  WalletFactory: (process.env.EXPO_PUBLIC_WALLET_FACTORY_ADDRESS?.trim() ||
    "0xD1BF1cF6C5174F2466Ea9C2A09C7A7B95dDa1BbD") as Address,
  ResilienceIndex: (process.env.EXPO_PUBLIC_RESILIENCE_INDEX_ADDRESS?.trim() ||
    "0x4cD9733cf5E6cc91cCC3062790Fdd69D2e666045") as Address,
  MembershipCard: (process.env.EXPO_PUBLIC_MEMBERSHIP_CARD_ADDRESS?.trim() ||
    "0xa31c8A985c08790099943A9B26c258BC8489AD48") as Address,
  MembershipRegistry: (process.env.EXPO_PUBLIC_MEMBERSHIP_REGISTRY_ADDRESS?.trim() ||
    "0x5C36855e89adAe6D582865a028bce7B67FE2BDF0") as Address,
  AlizeStaking: (process.env.EXPO_PUBLIC_ALIZE_STAKING_ADDRESS?.trim() ||
    "0xAf7bd07B97acA714315D4F7a37700709CA98728d") as Address,
  ImpactCertificate: (process.env.EXPO_PUBLIC_IMPACT_CERTIFICATE_ADDRESS?.trim() ||
    "0x2B0914f791670a86743FBeE671B029838Eb6013a") as Address,
  ActionValidator: (process.env.EXPO_PUBLIC_ACTION_VALIDATOR_ADDRESS?.trim() ||
    "0x03cb51F655bF9BBc186dB27343Ee3A22835bf09E") as Address,
  CampaignManager: (process.env.EXPO_PUBLIC_CAMPAIGN_MANAGER_ADDRESS?.trim() ||
    "0x7Ac76E21476406DC5b5d9803cE4E69fa598DD6ec") as Address,
  SupportCoupon: (process.env.EXPO_PUBLIC_SUPPORT_COUPON_ADDRESS?.trim() ||
    "0xD4E326E9799CDbFc0E319168ec88f33F86008c25") as Address,
  PriceOracle: (process.env.EXPO_PUBLIC_PRICE_ORACLE_ADDRESS?.trim() ||
    "0xfE3bD928c4a787EF3EF36728F939881a873fBF98") as Address,
} as const;

export const AA_CONFIG = {
  entryPointAddress: (process.env.EXPO_PUBLIC_ENTRYPOINT_ADDRESS?.trim() ||
    "0xe2D96837cf02A538296406Fe18b8c15119C4Ae27") as Address,
  factoryAddress: (process.env.EXPO_PUBLIC_AA_FACTORY_ADDRESS?.trim() ||
    "0x6651fFbC1893D70B33a0125e4ECf6AFa3318D555") as Address,
  paymasterAddress: (process.env.EXPO_PUBLIC_PAYMASTER_ADDRESS?.trim() ||
    "0xb06B77222Ca5ae0D0806416E6BdEcB6013551D11") as Address,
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
