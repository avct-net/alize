import { keccak256, toBytes, zeroHash, type Hex } from "viem";

export { AA_CONFIG, CONTRACT_ADDRESSES } from "../config/env";

export const DEFAULT_ADMIN_ROLE_HASH: Hex = zeroHash;
export const MODERATOR_ROLE_HASH: Hex = keccak256(toBytes("MODERATOR_ROLE"));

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
    name: "walletOf",
    stateMutability: "view",
    inputs: [{ name: "member", type: "address" }],
    outputs: [{ name: "", type: "address" }],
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
    name: "isBoostable",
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
    name: "hasRole",
    stateMutability: "view",
    inputs: [
      { name: "role", type: "bytes32" },
      { name: "account", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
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
    name: "isValid",
    stateMutability: "view",
    inputs: [{ name: "cardId", type: "uint256" }],
    outputs: [{ name: "", type: "bool" }],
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
    name: "soutienLockPeriod",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint64" }],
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
] as const;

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
