import { NextRequest, NextResponse } from "next/server";
import {
  concatHex,
  decodeFunctionData,
  encodeAbiParameters,
  getAddress,
  isAddress,
  keccak256,
  pad,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  AA_CONFIG,
  ALIZE_SMART_ACCOUNT_ABI,
  CONTRACT_ADDRESSES,
} from "@/lib/contracts";

export const dynamic = "force-dynamic";

interface PaymasterSponsorRequest {
  sender: string;
  nonce: string;
  initCode: Hex;
  callData: Hex;
  accountGasLimits: Hex;
  preVerificationGas: string;
  gasFees: Hex;
  paymasterVerificationGasLimit?: string;
  paymasterPostOpGasLimit?: string;
}

const ALLOWED_TARGETS = new Set<string>(
  [
    CONTRACT_ADDRESSES.MembershipRegistry,
    CONTRACT_ADDRESSES.ActionValidator,
    CONTRACT_ADDRESSES.AlizeStaking,
    CONTRACT_ADDRESSES.Alize,
    CONTRACT_ADDRESSES.AlizeTreasury,
    CONTRACT_ADDRESSES.CampaignManager,
    CONTRACT_ADDRESSES.SupportCoupon,
  ].map((a) => a.toLowerCase()),
);

function isCallDataTargetingAlize(callData: Hex): boolean {
  try {
    const decoded = decodeFunctionData({
      abi: ALIZE_SMART_ACCOUNT_ABI,
      data: callData,
    });
    if (decoded.functionName === "execute") {
      const target = decoded.args[0] as Address;
      return ALLOWED_TARGETS.has(target.toLowerCase());
    }
    if (decoded.functionName === "executeBatch") {
      const targets = decoded.args[0] as readonly Address[];
      return (
        targets.length > 0 &&
        targets.every((t) => ALLOWED_TARGETS.has(t.toLowerCase()))
      );
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * ERC-4337 v0.7 Verifying Paymaster Sponsoring Endpoint.
 * Computes the exact `AlizeVerifyingPaymaster.getHash(userOp, validUntil, validAfter)`
 * digest and signs it with PAYMASTER_SIGNER_PRIVATE_KEY so the user pays 0 gas
 * (sponsored on the Avalanche L1 at minBaseFee = 1 wei).
 */
export async function POST(request: NextRequest) {
  try {
    const paymasterAddress =
      process.env.NEXT_PUBLIC_PAYMASTER_ADDRESS?.trim() ||
      AA_CONFIG.paymasterAddress;
    if (!paymasterAddress || !isAddress(paymasterAddress)) {
      return NextResponse.json(
        { error: "NEXT_PUBLIC_PAYMASTER_ADDRESS non configurée." },
        { status: 500 },
      );
    }

    const rawKey = (
      process.env.PAYMASTER_SIGNER_PRIVATE_KEY ||
      process.env.FOUNDATION_PAYMENT_SIGNER_PRIVATE_KEY
    )?.trim();
    if (!rawKey || !rawKey.startsWith("0x")) {
      return NextResponse.json(
        { error: "PAYMASTER_SIGNER_PRIVATE_KEY non configurée côté serveur." },
        { status: 500 },
      );
    }

    const body = (await request.json()) as PaymasterSponsorRequest;
    if (!body.sender || !isAddress(body.sender)) {
      return NextResponse.json(
        { error: "Adresse sender invalide." },
        { status: 400 },
      );
    }

    if (!body.callData || !isCallDataTargetingAlize(body.callData)) {
      return NextResponse.json(
        {
          error:
            "Opération refusée par le Paymaster : seul l'appel aux contrats Alize est sponsorisé.",
        },
        { status: 403 },
      );
    }

    const chainId = BigInt(process.env.NEXT_PUBLIC_CHAIN_ID || "31337");
    const checksummedSender = getAddress(body.sender);
    const checksummedPaymaster = getAddress(paymasterAddress);

    const nowSec = Math.floor(Date.now() / 1000);
    // validAfter = 0 avoids ERC-4337 AA32 ("paymaster not due") during eth_estimateGas
    // on on-demand Avalanche L1 chains where the latest block.timestamp can lag wall-clock time.
    const validAfter = 0;
    const validUntil = nowSec + 15 * 60; // 15 minutes validity window

    const pmVerifGas = BigInt(body.paymasterVerificationGasLimit ?? "150000");
    const pmPostOpGas = BigInt(body.paymasterPostOpGasLimit ?? "80000");

    // Matches AlizeVerifyingPaymaster.getHash(userOp, validUntil, validAfter) exactly
    const hash = keccak256(
      encodeAbiParameters(
        [
          { type: "address" },
          { type: "uint256" },
          { type: "bytes32" },
          { type: "bytes32" },
          { type: "bytes32" },
          { type: "uint256" },
          { type: "bytes32" },
          { type: "uint256" },
          { type: "address" },
          { type: "uint48" },
          { type: "uint48" },
        ],
        [
          checksummedSender,
          BigInt(body.nonce),
          keccak256(body.initCode),
          keccak256(body.callData),
          body.accountGasLimits,
          BigInt(body.preVerificationGas),
          body.gasFees,
          chainId,
          checksummedPaymaster,
          validUntil,
          validAfter,
        ],
      ),
    );

    const signer = privateKeyToAccount(rawKey as Hex);
    const signature = await signer.signMessage({ message: { raw: hash } });

    const validUntilHex = pad(toHex(BigInt(validUntil)), { size: 6 });
    const validAfterHex = pad(toHex(BigInt(validAfter)), { size: 6 });
    const paymasterData = concatHex([validUntilHex, validAfterHex, signature]);

    const paymasterAndData = concatHex([
      checksummedPaymaster,
      pad(toHex(pmVerifGas), { size: 16 }),
      pad(toHex(pmPostOpGas), { size: 16 }),
      paymasterData,
    ]);

    return NextResponse.json({
      paymaster: checksummedPaymaster,
      paymasterVerificationGasLimit: pmVerifGas.toString(),
      paymasterPostOpGasLimit: pmPostOpGas.toString(),
      paymasterData,
      paymasterAndData,
      validUntil,
      validAfter,
    });
  } catch (error) {
    console.error("POST /api/aa/paymaster error:", error);
    return NextResponse.json(
      { error: "Impossible de signer la sponsorisation Paymaster." },
      { status: 500 },
    );
  }
}
