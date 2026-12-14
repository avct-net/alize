import { NextRequest, NextResponse } from "next/server";
import {
  concatHex,
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  getAddress,
  http,
  pad,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { entryPoint07Abi } from "viem/account-abstraction";
import { privateKeyToAccount } from "viem/accounts";
import { AA_CONFIG } from "@/lib/contracts";
import { activeChain, activeChainId, activeRpcUrl } from "@/lib/wagmi";

export const dynamic = "force-dynamic";

interface RpcUserOperationV07 {
  sender: Address;
  nonce: Hex;
  factory?: Address;
  factoryData?: Hex;
  callData: Hex;
  callGasLimit: Hex;
  verificationGasLimit: Hex;
  preVerificationGas: Hex;
  maxFeePerGas: Hex;
  maxPriorityFeePerGas: Hex;
  paymaster?: Address;
  paymasterVerificationGasLimit?: Hex;
  paymasterPostOpGasLimit?: Hex;
  paymasterData?: Hex;
  signature: Hex;
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: unknown[];
}

interface StoredOpRecord {
  txHash: Hex;
  sender: Address;
  nonce: Hex;
  paymaster: Address;
}

// Keep recent UserOperation -> txHash mappings across hot reloads in dev mode
const globalStore = globalThis as unknown as {
  __alizeBundlerOps?: Map<string, StoredOpRecord>;
};
const submittedOps =
  globalStore.__alizeBundlerOps ??
  (globalStore.__alizeBundlerOps = new Map<string, StoredOpRecord>());

function packUint128Pair(high: bigint, low: bigint): Hex {
  return concatHex([
    pad(toHex(high), { size: 16 }),
    pad(toHex(low), { size: 16 }),
  ]);
}

function packUserOpV07(op: RpcUserOperationV07) {
  const initCode: Hex =
    op.factory && op.factoryData
      ? concatHex([getAddress(op.factory), op.factoryData])
      : "0x";

  const accountGasLimits = packUint128Pair(
    BigInt(op.verificationGasLimit),
    BigInt(op.callGasLimit),
  );
  const gasFees = packUint128Pair(
    BigInt(op.maxPriorityFeePerGas),
    BigInt(op.maxFeePerGas),
  );

  const paymasterAndData: Hex = op.paymaster
    ? concatHex([
        getAddress(op.paymaster),
        pad(toHex(BigInt(op.paymasterVerificationGasLimit ?? "0x0")), {
          size: 16,
        }),
        pad(toHex(BigInt(op.paymasterPostOpGasLimit ?? "0x0")), { size: 16 }),
        op.paymasterData ?? "0x",
      ])
    : "0x";

  return {
    sender: getAddress(op.sender),
    nonce: BigInt(op.nonce),
    initCode,
    callData: op.callData,
    accountGasLimits,
    preVerificationGas: BigInt(op.preVerificationGas),
    gasFees,
    paymasterAndData,
    signature: op.signature,
  };
}

function rpcOk(id: JsonRpcRequest["id"], result: unknown) {
  return NextResponse.json({
    jsonrpc: "2.0",
    id: id ?? 1,
    result,
  });
}

function rpcError(
  id: JsonRpcRequest["id"],
  code: number,
  message: string,
  status = 200,
) {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id: id ?? 1,
      error: { code, message },
    },
    { status },
  );
}

/**
 * Built-in ERC-4337 v0.7 Bundler JSON-RPC endpoint for local / single-node
 * Avalanche L1 setups without Docker (relays `EntryPointV07.handleOps` directly).
 * Can be swapped at any time for Pimlico Alto by setting `NEXT_PUBLIC_BUNDLER_URL`.
 */
export async function POST(request: NextRequest) {
  let body: JsonRpcRequest;
  try {
    body = (await request.json()) as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "Invalid JSON-RPC payload", 400);
  }

  const entryPointAddress = getAddress(AA_CONFIG.entryPointAddress);
  const id = body.id ?? 1;

  try {
    if (body.method === "eth_supportedEntryPoints") {
      return rpcOk(id, [entryPointAddress]);
    }

    if (body.method === "eth_chainId") {
      return rpcOk(id, toHex(activeChainId));
    }

    const publicClient = createPublicClient({
      chain: activeChain,
      transport: http(activeRpcUrl, { timeout: 20_000 }),
    });

    if (body.method === "eth_sendUserOperation") {
      const [rawOp, rawEntryPoint] = (body.params ?? []) as [
        RpcUserOperationV07 | undefined,
        Address | undefined,
      ];

      if (!rawOp || !rawEntryPoint) {
        return rpcError(id, -32602, "Missing UserOperation or EntryPoint param");
      }

      if (getAddress(rawEntryPoint) !== entryPointAddress) {
        return rpcError(
          id,
          -32602,
          `Unsupported EntryPoint ${rawEntryPoint} (expected ${entryPointAddress})`,
        );
      }

      const rawKey = (
        process.env.ALTO_EXECUTOR_PRIVATE_KEY ||
        process.env.PAYMASTER_SIGNER_PRIVATE_KEY ||
        process.env.FOUNDATION_PAYMENT_SIGNER_PRIVATE_KEY
      )?.trim();
      if (!rawKey || !rawKey.startsWith("0x")) {
        return rpcError(
          id,
          -32000,
          "Clé relayer bundler non configurée côté serveur.",
        );
      }

      const relayerAccount = privateKeyToAccount(rawKey as Hex);
      const packedOp = packUserOpV07(rawOp);

      const userOpHash = await publicClient.readContract({
        address: entryPointAddress,
        abi: entryPoint07Abi,
        functionName: "getUserOpHash",
        args: [packedOp],
      });

      const walletClient = createWalletClient({
        account: relayerAccount,
        chain: activeChain,
        transport: http(activeRpcUrl, { timeout: 20_000 }),
      });

      const requiredGas =
        BigInt(rawOp.verificationGasLimit) +
        BigInt(rawOp.callGasLimit) +
        BigInt(rawOp.preVerificationGas) +
        BigInt(rawOp.paymasterVerificationGasLimit ?? "0x0") +
        BigInt(rawOp.paymasterPostOpGasLimit ?? "0x0") +
        350_000n;
      const handleOpsGas = (requiredGas * 115n) / 100n;

      const txHash = await walletClient.writeContract({
        address: entryPointAddress,
        abi: entryPoint07Abi,
        functionName: "handleOps",
        args: [[packedOp], relayerAccount.address],
        gas: handleOpsGas,
      });

      submittedOps.set(userOpHash.toLowerCase(), {
        txHash,
        sender: packedOp.sender,
        nonce: rawOp.nonce,
        paymaster: rawOp.paymaster
          ? getAddress(rawOp.paymaster)
          : "0x0000000000000000000000000000000000000000",
      });

      return rpcOk(id, userOpHash);
    }

    if (body.method === "eth_getUserOperationReceipt") {
      const [userOpHash] = (body.params ?? []) as [Hex | undefined];
      if (!userOpHash) {
        return rpcError(id, -32602, "Missing userOpHash");
      }

      const record = submittedOps.get(userOpHash.toLowerCase());
      if (!record) {
        return rpcOk(id, null);
      }

      const rawReceipt = await publicClient.request({
        method: "eth_getTransactionReceipt",
        params: [record.txHash],
      });

      if (!rawReceipt) {
        return rpcOk(id, null);
      }

      let success = rawReceipt.status === "0x1";
      let actualGasCost: Hex = "0x0";
      let actualGasUsed: Hex = rawReceipt.gasUsed ?? "0x0";
      let reason: Hex | undefined;

      for (const log of rawReceipt.logs ?? []) {
        if (log.address?.toLowerCase() !== entryPointAddress.toLowerCase()) {
          continue;
        }
        try {
          const decoded = decodeEventLog({
            abi: entryPoint07Abi,
            data: log.data,
            topics: log.topics as [Hex, ...Hex[]],
          });
          if (
            decoded.eventName === "UserOperationRevertReason" &&
            decoded.args.userOpHash.toLowerCase() === userOpHash.toLowerCase()
          ) {
            reason = decoded.args.revertReason;
          } else if (
            decoded.eventName === "UserOperationEvent" &&
            decoded.args.userOpHash.toLowerCase() === userOpHash.toLowerCase()
          ) {
            success = Boolean(decoded.args.success);
            actualGasCost = toHex(decoded.args.actualGasCost);
            actualGasUsed = toHex(decoded.args.actualGasUsed);
          }
        } catch {
          // Ignore non-matching logs
        }
      }

      return rpcOk(id, {
        userOpHash,
        entryPoint: entryPointAddress,
        sender: record.sender,
        nonce: record.nonce,
        paymaster: record.paymaster,
        actualGasCost,
        actualGasUsed,
        success,
        ...(reason ? { reason } : {}),
        logs: rawReceipt.logs ?? [],
        receipt: rawReceipt,
      });
    }

    return rpcError(id, -32601, `Method not supported: ${body.method}`);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Bundler execution failed";
    console.error(`[bundler ${body.method}]`, err);
    return rpcError(id, -32500, message);
  }
}
