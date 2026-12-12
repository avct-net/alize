import { NextRequest, NextResponse } from "next/server";
import {
  concatHex,
  createPublicClient,
  decodeFunctionData,
  encodeAbiParameters,
  getAddress,
  http,
  isAddress,
  keccak256,
  pad,
  toBytes,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  AA_CONFIG,
  ALIZE_SMART_ACCOUNT_ABI,
  ALIZE_VERIFYING_PAYMASTER_ABI,
  CONTRACT_ADDRESSES,
  WALLET_FACTORY_ABI,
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

const FALLBACK_CORE_TARGETS = new Set<string>(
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

const WALLET_ALLOWED_SELECTORS = new Set<string>([
  keccak256(toBytes("send(address,uint256)")).slice(0, 10).toLowerCase(),
  keccak256(toBytes("approveSpender(address,address,uint256)"))
    .slice(0, 10)
    .toLowerCase(),
]);

// Lightweight per-sender rate limiter protecting the Paymaster gas deposit
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 20;
const senderHits = new Map<string, { count: number; windowStart: number }>();

function checkRateLimit(sender: Address): boolean {
  const key = sender.toLowerCase();
  const now = Date.now();
  const entry = senderHits.get(key);
  if (!entry || now - entry.windowStart >= RATE_WINDOW_MS) {
    senderHits.set(key, { count: 1, windowStart: now });
    return true;
  }
  if (entry.count >= RATE_MAX_REQUESTS) {
    return false;
  }
  entry.count += 1;
  return true;
}

/**
 * Fallback local validation used ONLY if the deployed Paymaster predates Option B's
 * `isCallAllowed(sender, callData)` view or if the RPC is momentarily unreachable.
 */
async function fallbackIsCallDataAllowed(
  sender: Address,
  callData: Hex,
  rpcUrl: string | undefined,
): Promise<boolean> {
  try {
    const decoded = decodeFunctionData({
      abi: ALIZE_SMART_ACCOUNT_ABI,
      data: callData,
    });

    let pairs: Array<{ target: Address; data: Hex }> = [];
    if (decoded.functionName === "execute") {
      pairs = [
        {
          target: decoded.args[0] as Address,
          data: decoded.args[2] as Hex,
        },
      ];
    } else if (decoded.functionName === "executeBatch") {
      const targets = decoded.args[0] as readonly Address[];
      const datas = decoded.args[2] as readonly Hex[];
      if (targets.length === 0 || targets.length !== datas.length) {
        return false;
      }
      pairs = targets.map((t, i) => ({ target: t, data: datas[i] }));
    } else {
      return false;
    }

    let senderWallet: string | null | undefined = undefined;
    const resolveSenderWallet = async (): Promise<string | null> => {
      if (senderWallet !== undefined) return senderWallet;
      if (!rpcUrl) {
        senderWallet = null;
        return null;
      }
      try {
        const client = createPublicClient({
          transport: http(rpcUrl, { timeout: 2500 }),
        });
        const w = await client.readContract({
          address: CONTRACT_ADDRESSES.WalletFactory,
          abi: WALLET_FACTORY_ABI,
          functionName: "walletOf",
          args: [sender],
        });
        senderWallet =
          w && w.toLowerCase() !== zeroAddress.toLowerCase()
            ? w.toLowerCase()
            : null;
      } catch {
        senderWallet = null;
      }
      return senderWallet;
    };

    for (const { target, data } of pairs) {
      const lower = target.toLowerCase();
      if (FALLBACK_CORE_TARGETS.has(lower)) {
        continue;
      }
      const ownWallet = await resolveSenderWallet();
      if (
        ownWallet &&
        lower === ownWallet &&
        data.length >= 10 &&
        WALLET_ALLOWED_SELECTORS.has(data.slice(0, 10).toLowerCase())
      ) {
        continue;
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Queries `AlizeVerifyingPaymaster.isCallAllowed(sender, callData)` on-chain as the
 * single source of truth (Option B: core contracts + sender's own AlizeWallet for
 * `send`/`approveSpender`). Falls back cleanly if the L1 Paymaster hasn't been
 * redeployed with `isCallAllowed` yet.
 */
async function verifyCallAllowedByPaymaster(
  paymasterAddress: Address,
  sender: Address,
  callData: Hex,
): Promise<boolean> {
  const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL?.trim();
  if (rpcUrl) {
    try {
      const client = createPublicClient({
        transport: http(rpcUrl, { timeout: 2500 }),
      });
      const allowed = await client.readContract({
        address: paymasterAddress,
        abi: ALIZE_VERIFYING_PAYMASTER_ABI,
        functionName: "isCallAllowed",
        args: [sender, callData],
      });
      return Boolean(allowed);
    } catch {
      // Fall back to local verification if deployed Paymaster predates `isCallAllowed`
    }
  }
  return fallbackIsCallDataAllowed(sender, callData, rpcUrl);
}

/**
 * ERC-4337 v0.7 Verifying Paymaster Sponsoring Endpoint.
 * Delegates whitelist validation to the on-chain `AlizeVerifyingPaymaster.isCallAllowed`
 * view (zero duplication) and signs `AlizeVerifyingPaymaster.getHash(userOp, validUntil, validAfter)`.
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

    const checksummedSender = getAddress(body.sender);
    const checksummedPaymaster = getAddress(paymasterAddress);

    if (!checkRateLimit(checksummedSender)) {
      return NextResponse.json(
        {
          error:
            "Trop de requêtes de sponsorisation en peu de temps. Réessayez dans une minute.",
        },
        { status: 429 },
      );
    }

    const allowed =
      Boolean(body.callData) &&
      (await verifyCallAllowedByPaymaster(
        checksummedPaymaster,
        checksummedSender,
        body.callData,
      ));

    if (!allowed) {
      return NextResponse.json(
        {
          error:
            "Opération refusée par le Paymaster : seuls les contrats Alize et votre Coffre (send / approveSpender) sont sponsorisés.",
        },
        { status: 403 },
      );
    }

    const chainId = BigInt(process.env.NEXT_PUBLIC_CHAIN_ID || "31337");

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
