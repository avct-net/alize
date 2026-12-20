import { keccak256, toBytes, zeroHash, type Address, type Hex } from "viem";

export const DEFAULT_ADMIN_ROLE_HASH: Hex = zeroHash;
export const MODERATOR_ROLE_HASH: Hex = keccak256(toBytes("MODERATOR_ROLE"));
export const RECORDER_ROLE_HASH: Hex = keccak256(toBytes("RECORDER_ROLE"));
export const DAO_ROLE_HASH: Hex = keccak256(toBytes("DAO_ROLE"));

export const CONTRACT_ADDRESSES = {
  Alize: (process.env.NEXT_PUBLIC_ALIZE_ADDRESS?.trim() ||
    "0x55Abd3B14b3C9C6338dac12222d56843f85A1Aef") as Address,
  AlizeTreasury: (process.env.NEXT_PUBLIC_ALIZE_TREASURY_ADDRESS?.trim() ||
    "0x65576A61B9BE3Efaf4FE378349f4e13C3C842a39") as Address,
  WalletFactory: (process.env.NEXT_PUBLIC_WALLET_FACTORY_ADDRESS?.trim() ||
    "0xC72EC023334a8c1Ac1747A4Ce9c0954f49eaF93b") as Address,
  ResilienceIndex: (process.env.NEXT_PUBLIC_RESILIENCE_INDEX_ADDRESS?.trim() ||
    "0xD5C27a6B0A5cc155a0eDDeE6D0A2b603B12bCFC6") as Address,
  MembershipCard: (process.env.NEXT_PUBLIC_MEMBERSHIP_CARD_ADDRESS?.trim() ||
    "0x91be8263f4B9d2d75A2c58066Cec10bDa4D1FB09") as Address,
  MembershipRegistry: (process.env.NEXT_PUBLIC_MEMBERSHIP_REGISTRY_ADDRESS?.trim() ||
    "0x596B3dFc686733d7c02256d65DbCC73B71034FAf") as Address,
  AlizeStaking: (process.env.NEXT_PUBLIC_ALIZE_STAKING_ADDRESS?.trim() ||
    "0x2af33ACA286e49f9d2876ba07E8Cc2746EaD00EF") as Address,
  ImpactCertificate: (process.env.NEXT_PUBLIC_IMPACT_CERTIFICATE_ADDRESS?.trim() ||
    "0x742261a882f0fDf225ef6e3c9f4392164875B130") as Address,
  ActionValidator: (process.env.NEXT_PUBLIC_ACTION_VALIDATOR_ADDRESS?.trim() ||
    "0xB07C083Ae208b9090516Ca32F62234eb47529bb4") as Address,
  SupportCoupon: (process.env.NEXT_PUBLIC_SUPPORT_COUPON_ADDRESS?.trim() ||
    "0x878776af01664B015C34eF28Fc3AFfdB859e4F66") as Address,
  CampaignManager: (process.env.NEXT_PUBLIC_CAMPAIGN_MANAGER_ADDRESS?.trim() ||
    "0x924C369206cB653eB505265B774346029Ab371e4") as Address,
  PriceOracle: (process.env.NEXT_PUBLIC_PRICE_ORACLE_ADDRESS?.trim() ||
    "0x887044C34d5BE48A8FE2b2A1cdcd52F4f1544BAD") as Address,
  EditorialImpactIndex: (process.env.NEXT_PUBLIC_EDITORIAL_IMPACT_INDEX_ADDRESS?.trim() ||
    "0x312046A552b0DE3506F43A812e0e17625471D95E") as Address,
  GenerosityIndex: (process.env.NEXT_PUBLIC_GENEROSITY_INDEX_ADDRESS?.trim() ||
    "0xF678F0dcf702a491DbC285474C9013aBd3d9a254") as Address,
  CampaignImpactModule: (process.env.NEXT_PUBLIC_CAMPAIGN_IMPACT_MODULE_ADDRESS?.trim() ||
    "0xF8c56e88BD31932DF950c0d2128c29EEE883822A") as Address,
  GeographyRegistry: (process.env.NEXT_PUBLIC_GEOGRAPHY_REGISTRY_ADDRESS?.trim() ||
    "0x4473c6230f8C68F43DF21aD570010d0ae8f3726d") as Address,
  ResilienceLifecycleModule: (process.env.NEXT_PUBLIC_RESILIENCE_LIFECYCLE_MODULE_ADDRESS?.trim() ||
    "0xf157A2ecaA0D37CF92Aa666FC70591B0ffE94915") as Address,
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
    name: "validateNewsAction",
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
      { name: "newsId", type: "bytes32" },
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
    name: "totalCampaigns",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "createPermanentFund",
    stateMutability: "nonpayable",
    inputs: [
      { name: "disbursementAuthority", type: "address" },
      { name: "eurTarget", type: "uint256" },
      { name: "metadataURI", type: "string" },
    ],
    outputs: [{ name: "fundId", type: "uint256" }],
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

export const EDITORIAL_IMPACT_INDEX_ABI = [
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
    name: "configVersion",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint32" }],
  },
  {
    type: "function",
    name: "getConfig",
    stateMutability: "view",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "configVersion", type: "uint32" },
          { name: "baseMultiplierBps", type: "uint16" },
          { name: "maxBonusMultiplierBps", type: "uint16" },
          {
            name: "qualityWeights",
            type: "tuple",
            components: [
              { name: "hasImageBps", type: "uint16" },
              { name: "hasCarouselBps", type: "uint16" },
              { name: "hasCalibratedSummaryBps", type: "uint16" },
              { name: "hasLongContentBps", type: "uint16" },
              { name: "hasDateRangeBps", type: "uint16" },
              { name: "hasPracticalInfoBps", type: "uint16" },
              { name: "moderatorValidatedBps", type: "uint16" },
            ],
          },
          {
            name: "subIrcWeights",
            type: "tuple",
            components: [
              { name: "pointsPerScanBps", type: "uint16" },
              { name: "maxScanPointsBps", type: "uint16" },
              { name: "pointsPerShareBps", type: "uint16" },
              { name: "maxSharePointsBps", type: "uint16" },
            ],
          },
          {
            name: "visibilityWeights",
            type: "tuple",
            components: [
              { name: "editorialWeightBps", type: "uint16" },
              { name: "freshnessWeightBps", type: "uint16" },
              { name: "dynamicsWeightBps", type: "uint16" },
              { name: "proximityWeightBps", type: "uint16" },
              { name: "discoveryWindowDays", type: "uint16" },
            ],
          },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "getNewsRecord",
    stateMutability: "view",
    inputs: [{ name: "newsId", type: "bytes32" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "author", type: "address" },
          { name: "anchoredAt", type: "uint64" },
          { name: "qualityFlags", type: "uint8" },
          { name: "status", type: "uint8" },
          { name: "cachedMultiplierBps", type: "uint16" },
          { name: "contentHash", type: "bytes32" },
          { name: "uniqueScanCount", type: "uint32" },
          { name: "uniqueShareCount", type: "uint32" },
          { name: "configVersionAtAnchor", type: "uint32" },
          { name: "updatedAt", type: "uint64" },
          { name: "cachedSubIrcBps", type: "uint16" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "getLiveNewsMetrics",
    stateMutability: "view",
    inputs: [{ name: "newsId", type: "bytes32" }],
    outputs: [
      { name: "qualityBps", type: "uint16" },
      { name: "multiplierBps", type: "uint16" },
      { name: "subIrcBps", type: "uint16" },
      { name: "scanPointsBps", type: "uint16" },
      { name: "sharePointsBps", type: "uint16" },
    ],
  },
  {
    type: "function",
    name: "hasScanned",
    stateMutability: "view",
    inputs: [
      { name: "newsId", type: "bytes32" },
      { name: "member", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "hasShared",
    stateMutability: "view",
    inputs: [
      { name: "newsId", type: "bytes32" },
      { name: "member", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "anchorNews",
    stateMutability: "nonpayable",
    inputs: [
      { name: "newsId", type: "bytes32" },
      { name: "author", type: "address" },
      { name: "contentHash", type: "bytes32" },
      { name: "qualityFlags", type: "uint8" },
      { name: "preValidated", type: "bool" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "updateNewsEditorial",
    stateMutability: "nonpayable",
    inputs: [
      { name: "newsId", type: "bytes32" },
      { name: "newContentHash", type: "bytes32" },
      { name: "newQualityFlags", type: "uint8" },
      { name: "resetValidation", type: "bool" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "recordVerifiedScan",
    stateMutability: "nonpayable",
    inputs: [
      { name: "newsId", type: "bytes32" },
      { name: "member", type: "address" },
      { name: "proofRef", type: "bytes32" },
    ],
    outputs: [{ name: "newSubIrcBps", type: "uint16" }],
  },
  {
    type: "function",
    name: "recordVerifiedShare",
    stateMutability: "nonpayable",
    inputs: [
      { name: "newsId", type: "bytes32" },
      { name: "member", type: "address" },
    ],
    outputs: [{ name: "newSubIrcBps", type: "uint16" }],
  },
  {
    type: "function",
    name: "validateNews",
    stateMutability: "nonpayable",
    inputs: [{ name: "newsId", type: "bytes32" }],
    outputs: [],
  },
  {
    type: "function",
    name: "setNewsStatus",
    stateMutability: "nonpayable",
    inputs: [
      { name: "newsId", type: "bytes32" },
      { name: "newStatus", type: "uint8" },
      { name: "reasonHash", type: "bytes32" },
    ],
    outputs: [],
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
