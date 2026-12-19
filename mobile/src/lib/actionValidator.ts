import {
  encodeFunctionData,
  isAddress,
  keccak256,
  toBytes,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { CHAIN_ID, CONTRACT_ADDRESSES } from "../config/env";
import {
  deriveAASessionOwner,
  resolveRealSmartAccountAddress,
  sendSponsoredAlizeUserOp,
} from "./aaClient";
import {
  ACTION_VALIDATOR_ABI,
  ACTION_VALIDATOR_TYPES,
  MEMBERSHIP_CARD_ABI,
} from "./contracts";
import {
  encodeCountryCode,
  encodeRegionCode,
  encodeSubdivisionCode,
  resolveRegionCode,
} from "./geo";
import { alizePublicClient } from "./publicClient";
import {
  ACTION_SERVICE_OPTIONS,
  computeNewsShareNonce,
  type CulturalActionQrPayload,
  type SignedActionRequestQrPayload,
} from "./qrPayload";
import type { AuthSession, StoredMembership } from "./types";

const ACTION_VALIDATOR_DOMAIN = {
  name: "AlizeActionValidator",
  version: "1",
  chainId: CHAIN_ID,
  verifyingContract: CONTRACT_ADDRESSES.ActionValidator,
} as const;

export function buildAAIdentifier(session: AuthSession): string {
  return `${session.authMethod}:${session.email || session.address}`;
}

async function resolveMemberAndCard(
  session: AuthSession,
  membership: StoredMembership,
): Promise<{ aaIdentifier: string; memberAddress: Address; cardId: bigint }> {
  const aaIdentifier = buildAAIdentifier(session);
  const resolved = await resolveRealSmartAccountAddress(
    alizePublicClient,
    aaIdentifier,
  );
  const memberAddress = resolved.smartAccountAddress;

  let cardId = BigInt(membership.cardId || "0");
  try {
    const onChainCardId = await alizePublicClient.readContract({
      address: CONTRACT_ADDRESSES.MembershipCard,
      abi: MEMBERSHIP_CARD_ABI,
      functionName: "cardOf",
      args: [memberAddress],
    });
    if (onChainCardId > 0n) {
      cardId = onChainCardId;
    }
  } catch {
    // Keep stored cardId if RPC read fails
  }

  return { aaIdentifier, memberAddress, cardId };
}

/**
 * Flux A: Member scans a venue / exhibition / press / news / campaign action QR.
 * Signs EIP-712 AccessRequest with the AA Smart Account owner (verified on-chain via ERC-1271)
 * and submits `ActionValidator.validateAction` via ERC-4337 Paymaster + Bundler (0 gas).
 */
export async function submitFluxAAction(params: {
  session: AuthSession;
  membership: StoredMembership;
  action: CulturalActionQrPayload;
  customNonce?: bigint;
  onStatus?: (msg: string) => void;
}): Promise<{ txHash: Hex; memberAddress: Address; cardId: bigint }> {
  const { session, membership, action, customNonce, onStatus } = params;
  const nowSec = Math.floor(Date.now() / 1000);
  const deadline = BigInt(nowSec + 300);
  const nonce =
    customNonce ?? BigInt(nowSec * 1000 + Math.floor(Math.random() * 999));

  onStatus?.("Résolution du compte ERC-4337 & carte SBT…");
  const { aaIdentifier, memberAddress, cardId } = await resolveMemberAndCard(
    session,
    membership,
  );

  const request = {
    member: memberAddress,
    cardId,
    serviceId: BigInt(action.serviceId),
    venue: action.venue,
    location: {
      countryCode: encodeCountryCode(action.location.countryCode),
      regionCode: encodeRegionCode(
        action.location.regionCode ??
          resolveRegionCode(
            action.location.countryCode,
            action.location.subdivisionCode,
          ),
      ),
      subdivisionCode: encodeSubdivisionCode(action.location.subdivisionCode),
    },
    nonce,
    deadline,
  };

  onStatus?.("Signature EIP-712 / ERC-1271 de la preuve d'action…");
  const owner = deriveAASessionOwner(aaIdentifier);
  const signature = await owner.signTypedData({
    domain: ACTION_VALIDATOR_DOMAIN,
    types: ACTION_VALIDATOR_TYPES,
    primaryType: "AccessRequest",
    message: request,
  });

  onStatus?.("Envoi ERC-4337 sponsorisé (0 gas)…");
  const trimmedNewsId = action.newsId?.trim();
  const callData = trimmedNewsId
    ? encodeFunctionData({
        abi: ACTION_VALIDATOR_ABI,
        functionName: "validateNewsAction",
        args: [request, signature, keccak256(toBytes(trimmedNewsId))],
      })
    : encodeFunctionData({
        abi: ACTION_VALIDATOR_ABI,
        functionName: "validateAction",
        args: [request, signature],
      });

  const aaResult = await sendSponsoredAlizeUserOp({
    publicClient: alizePublicClient,
    chainId: CHAIN_ID,
    identifier: aaIdentifier,
    target: CONTRACT_ADDRESSES.ActionValidator,
    data: callData,
    callGasLimit: 1_800_000n,
  });

  return {
    txHash: aaResult.txHash,
    memberAddress,
    cardId,
  };
}

/**
 * Credits +2 ALZE on-chain (and +1 ALZE to the news author) when a member shares
 * a published news item, via ActionValidator Service #2 (off-site press/content).
 * Uses a deterministic per-news nonce so each member can claim it once per item.
 */
export async function submitNewsShareReward(params: {
  session: AuthSession;
  membership: StoredMembership;
  newsId: string;
  title: string;
  authorName: string;
  authorAddress?: string;
  countryCode?: string;
  regionCode?: string;
  departmentCode?: string;
}): Promise<{ txHash: Hex }> {
  const countryCode = (
    params.countryCode ||
    params.membership.location.countryCode ||
    "FR"
  ).toUpperCase();
  const subdivisionCode = (
    params.departmentCode ||
    params.membership.location.departmentCode ||
    "30"
  ).toUpperCase();
  const regionCode =
    params.regionCode ||
    params.membership.location.regionCode ||
    resolveRegionCode(countryCode, subdivisionCode);

  const venue: Address =
    params.authorAddress && isAddress(params.authorAddress)
      ? params.authorAddress
      : zeroAddress;

  const { txHash } = await submitFluxAAction({
    session: params.session,
    membership: params.membership,
    customNonce: computeNewsShareNonce(params.newsId),
    action: {
      protocol: "alize-chain",
      type: "cultural-action",
      serviceId: 2,
      actionKind: "NEWS_SHARE",
      title: params.title,
      venueName: params.authorName,
      venue,
      location: {
        countryCode,
        regionCode,
        subdivisionCode,
      },
      newsId: params.newsId,
    },
  });

  return { txHash };
}

/**
 * Flux B: Venue / operator scans a member's dynamic EIP-712 signed QR code
 * and submits `ActionValidator.validateAction(request, signature)` via ERC-4337 (0 gas).
 */
export async function submitFluxBSignedRequest(params: {
  session: AuthSession;
  payload: SignedActionRequestQrPayload;
  onStatus?: (msg: string) => void;
}): Promise<{ txHash: Hex }> {
  const { session, payload, onStatus } = params;
  const aaIdentifier = buildAAIdentifier(session);

  const request = {
    member: payload.request.member,
    cardId: BigInt(payload.request.cardId),
    serviceId: BigInt(payload.request.serviceId),
    venue: payload.request.venue,
    location: {
      countryCode: payload.request.location.countryCode,
      regionCode: payload.request.location.regionCode,
      subdivisionCode: payload.request.location.subdivisionCode,
    },
    nonce: BigInt(payload.request.nonce),
    deadline: BigInt(payload.request.deadline),
  };

  onStatus?.("Envoi de la validation ERC-4337 sponsorisée (0 gas)…");
  const callData = encodeFunctionData({
    abi: ACTION_VALIDATOR_ABI,
    functionName: "validateAction",
    args: [request, payload.signature],
  });

  const aaResult = await sendSponsoredAlizeUserOp({
    publicClient: alizePublicClient,
    chainId: CHAIN_ID,
    identifier: aaIdentifier,
    target: CONTRACT_ADDRESSES.ActionValidator,
    data: callData,
    callGasLimit: 1_600_000n,
  });

  return { txHash: aaResult.txHash };
}

/**
 * Generates a single-use EIP-712 / ERC-1271 signed dynamic QR payload (valid 5 min)
 * so any Alize venue or operator can scan it via Flux B.
 */
export async function generateDynamicActionQr(params: {
  session: AuthSession;
  membership: StoredMembership;
  serviceId: number;
  locale: "fr" | "en";
}): Promise<{ payloadJson: string; deadline: number }> {
  const { session, membership, serviceId, locale } = params;
  const nowSec = Math.floor(Date.now() / 1000);
  const deadline = nowSec + 300;
  const nonce = BigInt(nowSec * 1000 + Math.floor(Math.random() * 999));

  const { aaIdentifier, memberAddress, cardId } = await resolveMemberAndCard(
    session,
    membership,
  );

  const requestMessage = {
    member: memberAddress,
    cardId,
    serviceId: BigInt(serviceId),
    venue: zeroAddress,
    location: {
      countryCode: encodeCountryCode(membership.location.countryCode),
      regionCode: encodeRegionCode(
        membership.location.regionCode ??
          resolveRegionCode(
            membership.location.countryCode,
            membership.location.departmentCode,
          ),
      ),
      subdivisionCode: encodeSubdivisionCode(
        membership.location.departmentCode,
      ),
    },
    nonce,
    deadline: BigInt(deadline),
  };

  const owner = deriveAASessionOwner(aaIdentifier);
  const signature = await owner.signTypedData({
    domain: ACTION_VALIDATOR_DOMAIN,
    types: ACTION_VALIDATOR_TYPES,
    primaryType: "AccessRequest",
    message: requestMessage,
  });

  const svcOpt = ACTION_SERVICE_OPTIONS.find((s) => s.serviceId === serviceId);
  const payload: SignedActionRequestQrPayload = {
    protocol: "alize-chain",
    type: "action-request-eip712",
    request: {
      member: requestMessage.member,
      cardId: requestMessage.cardId.toString(),
      serviceId: requestMessage.serviceId.toString(),
      venue: requestMessage.venue,
      location: requestMessage.location,
      nonce: requestMessage.nonce.toString(),
      deadline: requestMessage.deadline.toString(),
    },
    signature,
    meta: {
      memberName: membership.name,
      serviceLabel: svcOpt
        ? locale === "fr"
          ? svcOpt.labelFr
          : svcOpt.labelEn
        : `Service #${serviceId}`,
      locationLabel: `${membership.location.countryCode}-${membership.location.departmentCode || "NAT"}`,
    },
  };

  return {
    payloadJson: JSON.stringify(payload),
    deadline,
  };
}
