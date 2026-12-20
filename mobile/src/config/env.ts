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
    "0x55Abd3B14b3C9C6338dac12222d56843f85A1Aef") as Address,
  AlizeTreasury: (process.env.EXPO_PUBLIC_ALIZE_TREASURY_ADDRESS?.trim() ||
    "0x65576A61B9BE3Efaf4FE378349f4e13C3C842a39") as Address,
  WalletFactory: (process.env.EXPO_PUBLIC_WALLET_FACTORY_ADDRESS?.trim() ||
    "0xC72EC023334a8c1Ac1747A4Ce9c0954f49eaF93b") as Address,
  ResilienceIndex: (process.env.EXPO_PUBLIC_RESILIENCE_INDEX_ADDRESS?.trim() ||
    "0xD5C27a6B0A5cc155a0eDDeE6D0A2b603B12bCFC6") as Address,
  MembershipCard: (process.env.EXPO_PUBLIC_MEMBERSHIP_CARD_ADDRESS?.trim() ||
    "0x91be8263f4B9d2d75A2c58066Cec10bDa4D1FB09") as Address,
  MembershipRegistry: (process.env.EXPO_PUBLIC_MEMBERSHIP_REGISTRY_ADDRESS?.trim() ||
    "0x596B3dFc686733d7c02256d65DbCC73B71034FAf") as Address,
  AlizeStaking: (process.env.EXPO_PUBLIC_ALIZE_STAKING_ADDRESS?.trim() ||
    "0x2af33ACA286e49f9d2876ba07E8Cc2746EaD00EF") as Address,
  ImpactCertificate: (process.env.EXPO_PUBLIC_IMPACT_CERTIFICATE_ADDRESS?.trim() ||
    "0x742261a882f0fDf225ef6e3c9f4392164875B130") as Address,
  ActionValidator: (process.env.EXPO_PUBLIC_ACTION_VALIDATOR_ADDRESS?.trim() ||
    "0xB07C083Ae208b9090516Ca32F62234eb47529bb4") as Address,
  CampaignManager: (process.env.EXPO_PUBLIC_CAMPAIGN_MANAGER_ADDRESS?.trim() ||
    "0x924C369206cB653eB505265B774346029Ab371e4") as Address,
  SupportCoupon: (process.env.EXPO_PUBLIC_SUPPORT_COUPON_ADDRESS?.trim() ||
    "0x878776af01664B015C34eF28Fc3AFfdB859e4F66") as Address,
  PriceOracle: (process.env.EXPO_PUBLIC_PRICE_ORACLE_ADDRESS?.trim() ||
    "0x887044C34d5BE48A8FE2b2A1cdcd52F4f1544BAD") as Address,
  EditorialImpactIndex: (process.env.EXPO_PUBLIC_EDITORIAL_IMPACT_INDEX_ADDRESS?.trim() ||
    "0x312046A552b0DE3506F43A812e0e17625471D95E") as Address,
  GenerosityIndex: (process.env.EXPO_PUBLIC_GENEROSITY_INDEX_ADDRESS?.trim() ||
    "0xF678F0dcf702a491DbC285474C9013aBd3d9a254") as Address,
  CampaignImpactModule: (process.env.EXPO_PUBLIC_CAMPAIGN_IMPACT_MODULE_ADDRESS?.trim() ||
    "0xF8c56e88BD31932DF950c0d2128c29EEE883822A") as Address,
  GeographyRegistry: (process.env.EXPO_PUBLIC_GEOGRAPHY_REGISTRY_ADDRESS?.trim() ||
    "0x4473c6230f8C68F43DF21aD570010d0ae8f3726d") as Address,
  ResilienceLifecycleModule: (process.env.EXPO_PUBLIC_RESILIENCE_LIFECYCLE_MODULE_ADDRESS?.trim() ||
    "0xf157A2ecaA0D37CF92Aa666FC70591B0ffE94915") as Address,
} as const;

export const AA_CONFIG = {
  entryPointAddress: (process.env.EXPO_PUBLIC_ENTRYPOINT_ADDRESS?.trim() ||
    "0x67FD49b2f23c75813692C14E77AfAAe306d0a529") as Address,
  factoryAddress: (process.env.EXPO_PUBLIC_AA_FACTORY_ADDRESS?.trim() ||
    "0x7F76e7A2f3c78292E39aAE5bf702bB59a0751086") as Address,
  paymasterAddress: (process.env.EXPO_PUBLIC_PAYMASTER_ADDRESS?.trim() ||
    "0xBED7E9Ba1B5D9DA0441C73526718975f5a3Be0a3") as Address,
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
