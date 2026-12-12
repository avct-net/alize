import { keccak256, toBytes, zeroHash, type Address, type Hex } from "viem";

export const DEFAULT_ADMIN_ROLE_HASH: Hex = zeroHash;
export const MODERATOR_ROLE_HASH: Hex = keccak256(toBytes("MODERATOR_ROLE"));

export const CONTRACT_ADDRESSES = {
  Alize: (process.env.NEXT_PUBLIC_ALIZE_ADDRESS?.trim() ||
    "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0") as Address,
  AlizeTreasury: (process.env.NEXT_PUBLIC_ALIZE_TREASURY_ADDRESS?.trim() ||
    "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9") as Address,
  WalletFactory: (process.env.NEXT_PUBLIC_WALLET_FACTORY_ADDRESS?.trim() ||
    "0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9") as Address,
  ResilienceIndex: (process.env.NEXT_PUBLIC_RESILIENCE_INDEX_ADDRESS?.trim() ||
    "0x5FC8d32690cc91D4c39d9d3abcBD16989F875707") as Address,
  MembershipCard: (process.env.NEXT_PUBLIC_MEMBERSHIP_CARD_ADDRESS?.trim() ||
    "0x0165878A594ca255338adfa4d48449f69242Eb8F") as Address,
  MembershipRegistry: (process.env.NEXT_PUBLIC_MEMBERSHIP_REGISTRY_ADDRESS?.trim() ||
    "0xa513E6E4b8f2a923D98304ec87F64353C4D5C853") as Address,
  AlizeStaking: (process.env.NEXT_PUBLIC_ALIZE_STAKING_ADDRESS?.trim() ||
    "0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6") as Address,
  ImpactCertificate: (process.env.NEXT_PUBLIC_IMPACT_CERTIFICATE_ADDRESS?.trim() ||
    "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318") as Address,
  ActionValidator: (process.env.NEXT_PUBLIC_ACTION_VALIDATOR_ADDRESS?.trim() ||
    "0x610178dA211FEF7D417bC0e6FeD39F05609AD788") as Address,
  SupportCoupon: (process.env.NEXT_PUBLIC_SUPPORT_COUPON_ADDRESS?.trim() ||
    "0xB7f8BC63BbcaD18155201308C8f3540b07f84F5e") as Address,
  CampaignManager: (process.env.NEXT_PUBLIC_CAMPAIGN_MANAGER_ADDRESS?.trim() ||
    "0x0000000000000000000000000000000000000000") as Address,
  PriceOracle: (process.env.NEXT_PUBLIC_PRICE_ORACLE_ADDRESS?.trim() ||
    "0x5FbDB2315678afecb367f032d93F642f64180aa3") as Address,
} as const;

const envEntryPoint = process.env.NEXT_PUBLIC_ENTRYPOINT_ADDRESS?.trim();
const envFactory = process.env.NEXT_PUBLIC_AA_FACTORY_ADDRESS?.trim();
const envPaymaster = process.env.NEXT_PUBLIC_PAYMASTER_ADDRESS?.trim();
const envBundlerUrl = process.env.NEXT_PUBLIC_BUNDLER_URL?.trim();

export const AA_CONFIG = {
  entryPointAddress: (envEntryPoint ||
    "0x0000000071727De22E5E9d8BAf0edAc6f37da032") as Address,
  factoryAddress: (envFactory || "") as Address,
  paymasterAddress: (envPaymaster || "") as Address,
  bundlerUrl: envBundlerUrl || "",
  isConfigured: Boolean(
    envEntryPoint && envFactory && envPaymaster && envBundlerUrl,
  ),
} as const;

export const ALIZE_SMART_ACCOUNT_ABI = [
  {
    type: "function",
    name: "execute",
    stateMutability: "nonpayable",
    inputs: [
      { name: "target", type: "address" },
      { name: "value", type: "uint256" },
      { name: "data", type: "bytes" },
    ],
    outputs: [{ name: "result", type: "bytes" }],
  },
  {
    type: "function",
    name: "executeBatch",
    stateMutability: "nonpayable",
    inputs: [
      { name: "targets", type: "address[]" },
      { name: "values", type: "uint256[]" },
      { name: "datas", type: "bytes[]" },
    ],
    outputs: [{ name: "results", type: "bytes[]" }],
  },
  {
    type: "function",
    name: "owner",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
] as const;

export const ALIZE_SMART_ACCOUNT_FACTORY_ABI = [
  {
    type: "function",
    name: "createAccount",
    stateMutability: "nonpayable",
    inputs: [
      { name: "owner", type: "address" },
      { name: "salt", type: "uint256" },
    ],
    outputs: [{ name: "account", type: "address" }],
  },
  {
    type: "function",
    name: "getAccountAddress",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "salt", type: "uint256" },
    ],
    outputs: [{ name: "", type: "address" }],
  },
] as const;

export const ALIZE_VERIFYING_PAYMASTER_ABI = [
  {
    type: "function",
    name: "getDeposit",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "walletFactory",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "isCallAllowed",
    stateMutability: "view",
    inputs: [
      { name: "sender", type: "address" },
      { name: "callData", type: "bytes" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "isTargetCallAllowed",
    stateMutability: "view",
    inputs: [
      { name: "sender", type: "address" },
      { name: "target", type: "address" },
      { name: "innerData", type: "bytes" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

export const WALLET_FACTORY_ABI = [
  {
    type: "function",
    name: "walletOf",
    stateMutability: "view",
    inputs: [{ name: "owner", type: "address" }],
    outputs: [{ name: "", type: "address" }],
  },
] as const;

export const MEMBERSHIP_REGISTRY_ABI = [
  {
    type: "function",
    name: "registerMember",
    stateMutability: "nonpayable",
    inputs: [
      { name: "chosenType", type: "uint8" },
      { name: "metadataURI", type: "string" },
      {
        name: "location",
        type: "tuple",
        components: [
          { name: "countryCode", type: "bytes2" },
          { name: "regionCode", type: "bytes3" },
          { name: "subdivisionCode", type: "bytes3" },
        ],
      },
      { name: "sponsor", type: "address" },
      { name: "boostBeneficiary", type: "address" },
      { name: "donationShareBps", type: "uint16" },
      {
        name: "payment",
        type: "tuple",
        components: [
          { name: "member", type: "address" },
          { name: "fiatAmountEur", type: "uint256" },
          { name: "paymentRef", type: "bytes32" },
          { name: "locationHash", type: "bytes32" },
          { name: "deadline", type: "uint256" },
          { name: "nonce", type: "uint256" },
        ],
      },
      { name: "paymentSignature", type: "bytes" },
    ],
    outputs: [
      { name: "wallet", type: "address" },
      { name: "cardId", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "supportedCountries",
    stateMutability: "view",
    inputs: [{ name: "countryCode", type: "bytes2" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "subdivisionRequired",
    stateMutability: "view",
    inputs: [{ name: "countryCode", type: "bytes2" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "isSupportedRegion",
    stateMutability: "view",
    inputs: [
      { name: "countryCode", type: "bytes2" },
      { name: "regionCode", type: "bytes3" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "parentRegionOf",
    stateMutability: "view",
    inputs: [
      { name: "countryCode", type: "bytes2" },
      { name: "subdivisionCode", type: "bytes3" },
    ],
    outputs: [{ name: "", type: "bytes3" }],
  },
  {
    type: "function",
    name: "isSupportedLocation",
    stateMutability: "view",
    inputs: [
      { name: "countryCode", type: "bytes2" },
      { name: "regionCode", type: "bytes3" },
      { name: "subdivisionCode", type: "bytes3" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "feeConfig",
    stateMutability: "view",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "registrationFeeEur", type: "uint256" },
          { name: "foundationShareBps", type: "uint16" },
          { name: "memberShareBps", type: "uint16" },
          { name: "collectivelyBoostShareBps", type: "uint16" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "isRegistered",
    stateMutability: "view",
    inputs: [{ name: "member", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "isActive",
    stateMutability: "view",
    inputs: [{ name: "member", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "isBoostable",
    stateMutability: "view",
    inputs: [{ name: "member", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "isSponsorable",
    stateMutability: "view",
    inputs: [{ name: "member", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "sponsorOf",
    stateMutability: "view",
    inputs: [{ name: "member", type: "address" }],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "walletOf",
    stateMutability: "view",
    inputs: [{ name: "member", type: "address" }],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "registeredAt",
    stateMutability: "view",
    inputs: [{ name: "member", type: "address" }],
    outputs: [{ name: "", type: "uint64" }],
  },
  {
    type: "function",
    name: "sponsorshipCap",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint32" }],
  },
  {
    type: "function",
    name: "sponsorshipPeriodDuration",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint64" }],
  },
  {
    type: "function",
    name: "parrainageBonusAmount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "boostableTypes",
    stateMutability: "view",
    inputs: [{ name: "memberType", type: "uint8" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "probationPeriod",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint64" }],
  },
  {
    type: "function",
    name: "priceOracle",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "maxOracleStaleness",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint64" }],
  },
  {
    type: "function",
    name: "foundationPaymentSigner",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "getProfile",
    stateMutability: "view",
    inputs: [{ name: "member", type: "address" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "memberType", type: "uint8" },
          { name: "status", type: "uint8" },
          { name: "isActive", type: "bool" },
          { name: "registeredAt", type: "uint64" },
          { name: "lastRenewedAt", type: "uint64" },
          { name: "countryCode", type: "bytes2" },
          { name: "regionCode", type: "bytes3" },
          { name: "subdivisionCode", type: "bytes3" },
          { name: "wallet", type: "address" },
          { name: "cardId", type: "uint256" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "hasRole",
    stateMutability: "view",
    inputs: [
      { name: "role", type: "bytes32" },
      { name: "account", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "setMemberActiveState",
    stateMutability: "nonpayable",
    inputs: [
      { name: "member", type: "address" },
      { name: "active", type: "bool" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "setVerificationLevel",
    stateMutability: "nonpayable",
    inputs: [
      { name: "member", type: "address" },
      { name: "level", type: "uint8" },
      { name: "verificationRef", type: "bytes32" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "verificationLevelOf",
    stateMutability: "view",
    inputs: [{ name: "member", type: "address" }],
    outputs: [{ name: "", type: "uint8" }],
  },
  {
    type: "event",
    name: "MemberActiveStateUpdated",
    inputs: [
      { indexed: true, name: "member", type: "address" },
      { indexed: false, name: "isActive", type: "bool" },
    ],
  },
  {
    type: "event",
    name: "MemberRegistered",
    inputs: [
      { indexed: true, name: "member", type: "address" },
      { indexed: true, name: "memberType", type: "uint8" },
      { indexed: false, name: "wallet", type: "address" },
      { indexed: false, name: "cardId", type: "uint256" },
      { indexed: false, name: "geoKey", type: "bytes32" },
    ],
  },
] as const;

export const MEMBERSHIP_CARD_ABI = [
  {
    type: "function",
    name: "cardOf",
    stateMutability: "view",
    inputs: [{ name: "holder", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "tokenURI",
    stateMutability: "view",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [{ name: "", type: "string" }],
  },
  {
    type: "function",
    name: "isValid",
    stateMutability: "view",
    inputs: [{ name: "cardId", type: "uint256" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "cardTypeOf",
    stateMutability: "view",
    inputs: [{ name: "cardId", type: "uint256" }],
    outputs: [{ name: "", type: "uint8" }],
  },
] as const;

export const ALIZE_TOKEN_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

export const ALIZE_WALLET_ABI = [
  {
    type: "function",
    name: "lockedBalance",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "unlockedBalance",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "unlockTimestamp",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint64" }],
  },
  {
    type: "function",
    name: "send",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "approveSpender",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
  },
] as const;

export const ALIZE_STAKING_ABI = [
  {
    type: "function",
    name: "soutenir",
    stateMutability: "nonpayable",
    inputs: [
      { name: "beneficiary", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "donationShareBps", type: "uint16" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "minSoutienAmount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "getDelegation",
    stateMutability: "view",
    inputs: [
      { name: "patron", type: "address" },
      { name: "beneficiary", type: "address" },
    ],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "donatedAmount", type: "uint256" },
          { name: "retainedAmount", type: "uint256" },
          { name: "lockEnd", type: "uint64" },
          { name: "lastDonationShareBps", type: "uint16" },
          { name: "exists", type: "bool" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "soutienCountOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "delegatedStakeOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "soutienLockPeriod",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint64" }],
  },
] as const;

export const RESILIENCE_INDEX_ABI = [
  {
    type: "function",
    name: "getIrcScore",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "getIceScore",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "getIrcRegionScore",
    stateMutability: "view",
    inputs: [
      { name: "snapshotId", type: "uint256" },
      { name: "countryCode", type: "bytes2" },
      { name: "regionCode", type: "bytes3" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "getIceRegionScore",
    stateMutability: "view",
    inputs: [
      { name: "snapshotId", type: "uint256" },
      { name: "countryCode", type: "bytes2" },
      { name: "regionCode", type: "bytes3" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "getRegionStocks",
    stateMutability: "view",
    inputs: [
      { name: "countryCode", type: "bytes2" },
      { name: "regionCode", type: "bytes3" },
    ],
    outputs: [
      { name: "registered", type: "uint256" },
      { name: "counted", type: "uint256" },
    ],
  },
] as const;

export const PRICE_ORACLE_ABI = [
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
  {
    type: "function",
    name: "latestRoundData",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { name: "roundId", type: "uint80" },
      { name: "answer", type: "int256" },
      { name: "startedAt", type: "uint256" },
      { name: "updatedAt", type: "uint256" },
      { name: "answeredInRound", type: "uint80" },
    ],
  },
  {
    type: "function",
    name: "heartbeat",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [],
  },
] as const;

export const PAYMENT_ATTESTATION_TYPES = {
  PaymentAttestation: [
    { name: "member", type: "address" },
    { name: "fiatAmountEur", type: "uint256" },
    { name: "paymentRef", type: "bytes32" },
    { name: "locationHash", type: "bytes32" },
    { name: "deadline", type: "uint256" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

export const ACTION_VALIDATOR_ABI = [
  {
    type: "function",
    name: "validateAction",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "request",
        type: "tuple",
        components: [
          { name: "member", type: "address" },
          { name: "cardId", type: "uint256" },
          { name: "serviceId", type: "uint256" },
          { name: "venue", type: "address" },
          {
            name: "location",
            type: "tuple",
            components: [
              { name: "countryCode", type: "bytes2" },
              { name: "regionCode", type: "bytes3" },
              { name: "subdivisionCode", type: "bytes3" },
            ],
          },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
      { name: "signature", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "recordRealization",
    stateMutability: "nonpayable",
    inputs: [
      { name: "member", type: "address" },
      { name: "realizationId", type: "bytes32" },
      {
        name: "location",
        type: "tuple",
        components: [
          { name: "countryCode", type: "bytes2" },
          { name: "regionCode", type: "bytes3" },
          { name: "subdivisionCode", type: "bytes3" },
        ],
      },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "recordCampaignHosting",
    stateMutability: "nonpayable",
    inputs: [
      { name: "host", type: "address" },
      { name: "campaignId", type: "uint256" },
      { name: "actionId", type: "bytes32" },
      {
        name: "location",
        type: "tuple",
        components: [
          { name: "countryCode", type: "bytes2" },
          { name: "regionCode", type: "bytes3" },
          { name: "subdivisionCode", type: "bytes3" },
        ],
      },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "hasRole",
    stateMutability: "view",
    inputs: [
      { name: "role", type: "bytes32" },
      { name: "account", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

export const CAMPAIGN_MANAGER_ABI = [
  {
    type: "function",
    name: "activeCampaignId",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "getCampaign",
    stateMutability: "view",
    inputs: [{ name: "campaignId", type: "uint256" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "id", type: "uint256" },
          { name: "cadence", type: "uint8" },
          { name: "status", type: "uint8" },
          { name: "fundingStartAt", type: "uint64" },
          { name: "startAt", type: "uint64" },
          { name: "endAt", type: "uint64" },
          { name: "disbursementAuthority", type: "address" },
          { name: "couponsAllowedWhileActive", type: "bool" },
          { name: "tracksCommunityGoal", type: "bool" },
          { name: "tracksDaoThresholdGoal", type: "bool" },
          { name: "eurTarget", type: "uint256" },
          { name: "eurRaised", type: "uint256" },
          { name: "eurCampaignBudget", type: "uint256" },
          { name: "eurFoundationShare", type: "uint256" },
          { name: "eurStabilityReserve", type: "uint256" },
          { name: "eurDisbursed", type: "uint256" },
          { name: "alzeStakedTotal", type: "uint256" },
          { name: "alzeUsageBudget", type: "uint256" },
          { name: "alzeUsageDisbursed", type: "uint256" },
          { name: "startSnapshotId", type: "uint256" },
          { name: "endSnapshotId", type: "uint256" },
          { name: "metadataURI", type: "string" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "getCampaignMetrics",
    stateMutability: "view",
    inputs: [{ name: "campaignId", type: "uint256" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "distinctCouponBuyers", type: "uint256" },
          { name: "couponsSold", type: "uint256" },
          { name: "activatedMembersCount", type: "uint256" },
          { name: "convertedReferralsCount", type: "uint256" },
          { name: "daoReadyStructuresCount", type: "uint256" },
          { name: "educationActionsCount", type: "uint256" },
          { name: "educationHostingCount", type: "uint256" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "getCampaignIrcScore",
    stateMutability: "view",
    inputs: [{ name: "campaignId", type: "uint256" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "getCampaignIceScore",
    stateMutability: "view",
    inputs: [{ name: "campaignId", type: "uint256" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "isOpenForCoupons",
    stateMutability: "view",
    inputs: [{ name: "campaignId", type: "uint256" }],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

export const SUPPORT_COUPON_ABI = [
  {
    type: "function",
    name: "getCouponSeries",
    stateMutability: "view",
    inputs: [{ name: "seriesId", type: "uint256" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "seriesId", type: "uint256" },
          { name: "campaignId", type: "uint256" },
          { name: "active", type: "bool" },
          { name: "minEur", type: "uint256" },
          { name: "maxEur", type: "uint256" },
          { name: "maxSupply", type: "uint32" },
          { name: "mintedCount", type: "uint32" },
          { name: "metadataURI", type: "string" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "campaignSplitConfig",
    stateMutability: "view",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "campaignShareBps", type: "uint16" },
          { name: "foundationShareBps", type: "uint16" },
          { name: "stakingShareBps", type: "uint16" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "buyCampaignCoupon",
    stateMutability: "nonpayable",
    inputs: [
      { name: "seriesId", type: "uint256" },
      { name: "optionalBoostTarget", type: "address" },
      {
        name: "payment",
        type: "tuple",
        components: [
          { name: "buyer", type: "address" },
          { name: "fiatAmountEur", type: "uint256" },
          { name: "paymentRef", type: "bytes32" },
          { name: "targetHash", type: "bytes32" },
          { name: "deadline", type: "uint256" },
          { name: "nonce", type: "uint256" },
        ],
      },
      { name: "paymentSignature", type: "bytes" },
    ],
    outputs: [{ name: "couponId", type: "bytes32" }],
  },
] as const;

export const ACTION_VALIDATOR_TYPES = {
  GeoLocation: [
    { name: "countryCode", type: "bytes2" },
    { name: "regionCode", type: "bytes3" },
    { name: "subdivisionCode", type: "bytes3" },
  ],
  AccessRequest: [
    { name: "member", type: "address" },
    { name: "cardId", type: "uint256" },
    { name: "serviceId", type: "uint256" },
    { name: "venue", type: "address" },
    { name: "location", type: "GeoLocation" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;
