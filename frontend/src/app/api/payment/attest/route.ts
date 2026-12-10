import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  createPublicClient,
  createWalletClient,
  http,
  isAddress,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  CONTRACT_ADDRESSES,
  MEMBERSHIP_REGISTRY_ABI,
  PAYMENT_ATTESTATION_TYPES,
  PRICE_ORACLE_ABI,
} from "@/lib/contracts";
import { computeLocationHash } from "@/lib/geo";
import { activeChain, activeRpcUrl } from "@/lib/wagmi";

interface AttestBody {
  member: string;
  countryCode: string;
  regionCode?: string;
  subdivisionCode: string;
  fiatAmountEur?: string;
}

/**
 * PoC minimal fiat payment simulator.
 * Generates an EIP-712 PaymentAttestation signed by FOUNDATION_PAYMENT_SIGNER_PRIVATE_KEY
 * matching MembershipRegistry._verifyPaymentAttestation().
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as AttestBody;

    if (!body.member || !isAddress(body.member)) {
      return NextResponse.json(
        { error: "Adresse de membre invalide." },
        { status: 400 },
      );
    }

    const privateKey = process.env.FOUNDATION_PAYMENT_SIGNER_PRIVATE_KEY as
      | Hex
      | undefined;
    if (!privateKey || !privateKey.startsWith("0x")) {
      return NextResponse.json(
        {
          error:
            "FOUNDATION_PAYMENT_SIGNER_PRIVATE_KEY non configurée côté serveur.",
        },
        { status: 500 },
      );
    }

    const chainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID || "31337");
    const account = privateKeyToAccount(privateKey);

    // Keep AlizePriceOracle fresh (heartbeat) if older than half of maxOracleStaleness
    // so MembershipRegistry.registerMember never reverts with StaleOraclePrice.
    try {
      const publicClient = createPublicClient({
        chain: activeChain,
        transport: http(activeRpcUrl, { timeout: 10_000 }),
      });
      const [round, maxStaleness] = await Promise.all([
        publicClient.readContract({
          address: CONTRACT_ADDRESSES.PriceOracle,
          abi: PRICE_ORACLE_ABI,
          functionName: "latestRoundData",
        }),
        publicClient.readContract({
          address: CONTRACT_ADDRESSES.MembershipRegistry,
          abi: MEMBERSHIP_REGISTRY_ABI,
          functionName: "maxOracleStaleness",
        }),
      ]);
      const nowBig = BigInt(Math.floor(Date.now() / 1000));
      const updatedAt = round[3];
      const maxAge = BigInt(maxStaleness);
      if (maxAge > 0n && nowBig - updatedAt > maxAge / 2n) {
        const walletClient = createWalletClient({
          account,
          chain: activeChain,
          transport: http(activeRpcUrl, { timeout: 10_000 }),
        });
        const hbHash = await walletClient.writeContract({
          address: CONTRACT_ADDRESSES.PriceOracle,
          abi: PRICE_ORACLE_ABI,
          functionName: "heartbeat",
        });
        await publicClient.waitForTransactionReceipt({
          hash: hbHash,
          timeout: 15_000,
        });
      }
    } catch (oracleErr) {
      // Non-fatal in offline/PoC mode or if signer lacks ORACLE_UPDATER_ROLE
      console.warn("Oracle heartbeat check skipped:", oracleErr);
    }

    // Default 30 EUR (18 decimals) matching ../backend/scripts/deploy.ts
    const fiatAmountEur = body.fiatAmountEur
      ? BigInt(body.fiatAmountEur)
      : 30n * 10n ** 18n;
    const locationHash = computeLocationHash(
      body.countryCode || "FR",
      body.subdivisionCode || "",
      body.regionCode,
    );

    const paymentRef = `0x${crypto.randomBytes(32).toString("hex")}` as Hex;
    const nonce = BigInt(`0x${crypto.randomBytes(8).toString("hex")}`);
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 15 * 60); // 15 min

    const payment = {
      member: body.member as `0x${string}`,
      fiatAmountEur,
      paymentRef,
      locationHash,
      deadline,
      nonce,
    };

    const signature = await account.signTypedData({
      domain: {
        name: "AlizeMembershipRegistry",
        version: "1",
        chainId,
        verifyingContract: CONTRACT_ADDRESSES.MembershipRegistry,
      },
      types: PAYMENT_ATTESTATION_TYPES,
      primaryType: "PaymentAttestation",
      message: payment,
    });

    return NextResponse.json({
      simulatedFiatStatus: "PAID_POC",
      signer: account.address,
      payment: {
        member: payment.member,
        fiatAmountEur: payment.fiatAmountEur.toString(),
        paymentRef: payment.paymentRef,
        locationHash: payment.locationHash,
        deadline: payment.deadline.toString(),
        nonce: payment.nonce.toString(),
      },
      signature,
    });
  } catch (error) {
    console.error("POST /api/payment/attest error:", error);
    return NextResponse.json(
      { error: "Échec de la simulation de paiement et signature EIP-712." },
      { status: 500 },
    );
  }
}
