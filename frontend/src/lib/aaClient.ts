import {
  concatHex,
  decodeErrorResult,
  decodeEventLog,
  encodeFunctionData,
  http,
  keccak256,
  pad,
  toBytes,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import {
  createBundlerClient,
  entryPoint07Abi,
  getUserOperationHash,
  type UserOperation,
} from "viem/account-abstraction";
import { privateKeyToAccount } from "viem/accounts";
import {
  AA_CONFIG,
  ALIZE_SMART_ACCOUNT_ABI,
  ALIZE_SMART_ACCOUNT_FACTORY_ABI,
} from "./contracts";

/**
 * Derives a deterministic session ECDSA signer for the AA Smart Account owner.
 * Note: In full production with Privy / WebAuthn / Passkeys, replace this helper
 * with the embedded wallet's signer while keeping the exact same ERC-4337 v0.7 flow below.
 */
export function deriveAASessionOwner(identifier: string) {
  const privateKey = keccak256(
    toBytes(`alize-erc4337-owner-v1:${identifier.trim().toLowerCase()}`),
  );
  return privateKeyToAccount(privateKey);
}

/**
 * Resolves the real counterfactual ERC-4337 AlizeSmartAccount address via
 * `AlizeSmartAccountFactory.getAccountAddress(owner, 0)`.
 */
export async function resolveRealSmartAccountAddress(
  publicClient: PublicClient,
  identifier: string,
  salt: bigint = 0n,
): Promise<{ ownerAddress: Address; smartAccountAddress: Address }> {
  const owner = deriveAASessionOwner(identifier);
  const smartAccountAddress = await publicClient.readContract({
    address: AA_CONFIG.factoryAddress,
    abi: ALIZE_SMART_ACCOUNT_FACTORY_ABI,
    functionName: "getAccountAddress",
    args: [owner.address, salt],
  });
  return {
    ownerAddress: owner.address,
    smartAccountAddress,
  };
}

const ALIZE_REVERT_ERRORS_ABI = [
  { type: "error", name: "ExecutionFailed", inputs: [{ name: "reason", type: "bytes" }] },
  { type: "error", name: "MemberNotActive", inputs: [{ name: "member", type: "address" }] },
  { type: "error", name: "AlreadyRegistered", inputs: [{ name: "member", type: "address" }] },
  { type: "error", name: "NotRegistered", inputs: [{ name: "member", type: "address" }] },
  { type: "error", name: "MemberTypeNotBoostable", inputs: [{ name: "memberType", type: "uint8" }] },
  { type: "error", name: "InvalidCardId", inputs: [{ name: "cardId", type: "uint256" }] },
  { type: "error", name: "NonceAlreadyUsed", inputs: [{ name: "member", type: "address" }, { name: "nonce", type: "uint256" }] },
  { type: "error", name: "DeadlineExpired", inputs: [{ name: "deadline", type: "uint256" }, { name: "current", type: "uint256" }] },
  { type: "error", name: "InvalidSignature", inputs: [] },
  { type: "error", name: "LocationMismatch", inputs: [{ name: "expected", type: "bytes32" }, { name: "provided", type: "bytes32" }] },
  { type: "error", name: "FundsLocked", inputs: [{ name: "locked", type: "uint256" }, { name: "unlockTimestamp", type: "uint64" }] },
  { type: "error", name: "SoutienBelowMinimum", inputs: [{ name: "amount", type: "uint256" }, { name: "minimum", type: "uint256" }] },
  { type: "error", name: "MemberTypeNotSponsorable", inputs: [{ name: "memberType", type: "uint8" }] },
  { type: "error", name: "InvalidSoutienBeneficiary", inputs: [{ name: "beneficiary", type: "address" }] },
  { type: "error", name: "InsufficientRewardReserve", inputs: [{ name: "available", type: "uint256" }, { name: "required", type: "uint256" }] },
  { type: "error", name: "InsufficientTreasuryReserve", inputs: [{ name: "available", type: "uint256" }, { name: "required", type: "uint256" }] },
  { type: "error", name: "StaleOraclePrice", inputs: [{ name: "updatedAt", type: "uint256" }, { name: "maxAge", type: "uint256" }] },
  { type: "error", name: "PaymentRefAlreadyUsed", inputs: [{ name: "paymentRef", type: "bytes32" }] },
  { type: "error", name: "InvalidPaymentSignature", inputs: [] },
] as const;

function decodeRevertHex(raw: Hex | undefined): string {
  if (!raw || raw === "0x") return "ExecutionFailed(out of gas ou revert interne)";
  try {
    const decoded = decodeErrorResult({
      abi: ALIZE_REVERT_ERRORS_ABI,
      data: raw,
    });
    if (decoded.errorName === "ExecutionFailed") {
      const inner = decoded.args?.[0] as Hex | undefined;
      if (!inner || inner === "0x") {
        return "ExecutionFailed(out of gas ou revert interne)";
      }
      return decodeRevertHex(inner);
    }
    return decoded.errorName;
  } catch {
    return raw.slice(0, 20);
  }
}

function extractRevertReasonFromReceipt(receipt: {
  reason?: string;
  logs?: readonly { address?: string; data: Hex; topics: readonly Hex[] }[];
}): string {
  if (receipt.reason && receipt.reason.startsWith("0x")) {
    return decodeRevertHex(receipt.reason as Hex);
  }
  for (const log of receipt.logs ?? []) {
    try {
      const decoded = decodeEventLog({
        abi: entryPoint07Abi,
        data: log.data,
        topics: log.topics as [Hex, ...Hex[]],
      });
      if (decoded.eventName === "UserOperationRevertReason") {
        return decodeRevertHex(decoded.args.revertReason);
      }
    } catch {
      // Ignore unrelated logs
    }
  }
  return "UserOperation reverted on-chain";
}

function packUint128Pair(high: bigint, low: bigint): Hex {
  return concatHex([
    pad(toHex(high), { size: 16 }),
    pad(toHex(low), { size: 16 }),
  ]);
}

export interface SponsoredUserOpResult {
  sender: Address;
  userOpHash: Hex;
  txHash: Hex;
}

export interface BatchCallItem {
  target: Address;
  value?: bigint;
  data: Hex;
}

async function submitSponsoredCallData(params: {
  publicClient: PublicClient;
  chainId: number;
  identifier: string;
  callData: Hex;
  callGasLimit?: bigint;
  salt?: bigint;
}): Promise<SponsoredUserOpResult> {
  if (!AA_CONFIG.isConfigured) {
    throw new Error(
      "ERC-4337 non configuré (NEXT_PUBLIC_ENTRYPOINT_ADDRESS / FACTORY / PAYMASTER / BUNDLER_URL requis).",
    );
  }

  const salt = params.salt ?? 0n;
  const owner = deriveAASessionOwner(params.identifier);
  const { smartAccountAddress: sender } = await resolveRealSmartAccountAddress(
    params.publicClient,
    params.identifier,
    salt,
  );

  // 1. Check whether Smart Account is already deployed
  const bytecode = await params.publicClient.getCode({ address: sender });
  const isDeployed = Boolean(bytecode && bytecode !== "0x");

  const factory: Address | undefined = isDeployed
    ? undefined
    : AA_CONFIG.factoryAddress;
  const factoryData: Hex | undefined = isDeployed
    ? undefined
    : encodeFunctionData({
        abi: ALIZE_SMART_ACCOUNT_FACTORY_ABI,
        functionName: "createAccount",
        args: [owner.address, salt],
      });
  const initCode: Hex =
    factory && factoryData ? concatHex([factory, factoryData]) : "0x";

  // 2. Fetch EntryPoint v0.7 nonce
  const nonce = await params.publicClient.readContract({
    address: AA_CONFIG.entryPointAddress,
    abi: entryPoint07Abi,
    functionName: "getNonce",
    args: [sender, 0n],
  });

  const callData = params.callData;

  // 4. Gas prices tuned for Avalanche L1 (minBaseFee = 1 wei)
  let maxFeePerGas = 1_000_000_000n;
  let maxPriorityFeePerGas = 1n;
  try {
    const liveGasPrice = await params.publicClient.getGasPrice();
    maxFeePerGas = liveGasPrice > 1n ? liveGasPrice * 2n : 10n;
    maxPriorityFeePerGas = 1n;
  } catch {
    // Keep safe defaults
  }

  const verificationGasLimit = isDeployed ? 250_000n : 450_000n;
  const callGasLimit = params.callGasLimit ?? 2_800_000n;
  const preVerificationGas = 60_000n;
  const paymasterVerificationGasLimit = 150_000n;
  const paymasterPostOpGasLimit = 80_000n;

  const accountGasLimits = packUint128Pair(verificationGasLimit, callGasLimit);
  const gasFees = packUint128Pair(maxPriorityFeePerGas, maxFeePerGas);

  // 5. Request gas sponsorship from our backend Verifying Paymaster endpoint
  const pmRes = await fetch("/api/aa/paymaster", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sender,
      nonce: nonce.toString(),
      initCode,
      callData,
      accountGasLimits,
      preVerificationGas: preVerificationGas.toString(),
      gasFees,
      paymasterVerificationGasLimit: paymasterVerificationGasLimit.toString(),
      paymasterPostOpGasLimit: paymasterPostOpGasLimit.toString(),
    }),
  });

  const pmJson = (await pmRes.json()) as {
    paymaster?: Address;
    paymasterData?: Hex;
    paymasterVerificationGasLimit?: string;
    paymasterPostOpGasLimit?: string;
    error?: string;
  };
  if (!pmRes.ok || !pmJson.paymaster || !pmJson.paymasterData) {
    throw new Error(
      pmJson.error || "Sponsorisation Paymaster refusée par le serveur.",
    );
  }

  // 6. Build ERC-4337 v0.7 UserOperation & sign its canonical EntryPoint v0.7 hash
  const unsignedUserOp: UserOperation<"0.7"> = {
    sender,
    nonce,
    ...(factory && factoryData ? { factory, factoryData } : {}),
    callData,
    callGasLimit,
    verificationGasLimit,
    preVerificationGas,
    maxFeePerGas,
    maxPriorityFeePerGas,
    paymaster: pmJson.paymaster,
    paymasterVerificationGasLimit: BigInt(
      pmJson.paymasterVerificationGasLimit ?? paymasterVerificationGasLimit,
    ),
    paymasterPostOpGasLimit: BigInt(
      pmJson.paymasterPostOpGasLimit ?? paymasterPostOpGasLimit,
    ),
    paymasterData: pmJson.paymasterData,
    signature: "0x",
  };

  const userOpHash = getUserOperationHash({
    chainId: params.chainId,
    entryPointAddress: AA_CONFIG.entryPointAddress,
    entryPointVersion: "0.7",
    userOperation: unsignedUserOp,
  });

  const signature = await owner.signMessage({
    message: { raw: userOpHash },
  });

  const signedUserOp: UserOperation<"0.7"> = {
    ...unsignedUserOp,
    signature,
  };

  // 7. Submit via Pimlico Alto / Alchemy Rundler Bundler RPC
  const bundlerClient = createBundlerClient({
    client: params.publicClient,
    transport: http(AA_CONFIG.bundlerUrl),
  });

  const submittedHash = (await bundlerClient.request({
    method: "eth_sendUserOperation",
    params: [
      {
        sender: signedUserOp.sender,
        nonce: toHex(signedUserOp.nonce),
        ...(signedUserOp.factory ? { factory: signedUserOp.factory } : {}),
        ...(signedUserOp.factoryData
          ? { factoryData: signedUserOp.factoryData }
          : {}),
        callData: signedUserOp.callData,
        callGasLimit: toHex(signedUserOp.callGasLimit),
        verificationGasLimit: toHex(signedUserOp.verificationGasLimit),
        preVerificationGas: toHex(signedUserOp.preVerificationGas),
        maxFeePerGas: toHex(signedUserOp.maxFeePerGas),
        maxPriorityFeePerGas: toHex(signedUserOp.maxPriorityFeePerGas),
        paymaster: signedUserOp.paymaster,
        paymasterVerificationGasLimit: toHex(
          signedUserOp.paymasterVerificationGasLimit ??
            paymasterVerificationGasLimit,
        ),
        paymasterPostOpGasLimit: toHex(
          signedUserOp.paymasterPostOpGasLimit ?? paymasterPostOpGasLimit,
        ),
        paymasterData: signedUserOp.paymasterData,
        signature: signedUserOp.signature,
      },
      AA_CONFIG.entryPointAddress,
    ],
  })) as Hex;

  const receipt = await bundlerClient.waitForUserOperationReceipt({
    hash: submittedHash,
    timeout: 45_000,
  });

  if (!receipt.success) {
    const reason = extractRevertReasonFromReceipt(receipt);
    throw new Error(`Opération ERC-4337 rejetée on-chain : ${reason}`);
  }

  return {
    sender,
    userOpHash: submittedHash,
    txHash: receipt.receipt.transactionHash,
  };
}

/**
 * Builds, sponsors (via `/api/aa/paymaster`), signs, and submits a single-call ERC-4337 v0.7
 * UserOperation through the configured Bundler.
 */
export async function sendSponsoredAlizeUserOp(params: {
  publicClient: PublicClient;
  chainId: number;
  identifier: string;
  target: Address;
  data: Hex;
  value?: bigint;
  callGasLimit?: bigint;
  salt?: bigint;
}): Promise<SponsoredUserOpResult> {
  const callData = encodeFunctionData({
    abi: ALIZE_SMART_ACCOUNT_ABI,
    functionName: "execute",
    args: [params.target, params.value ?? 0n, params.data],
  });

  return submitSponsoredCallData({
    publicClient: params.publicClient,
    chainId: params.chainId,
    identifier: params.identifier,
    callData,
    callGasLimit: params.callGasLimit,
    salt: params.salt,
  });
}

/**
 * Builds, sponsors, signs, and submits an atomic multi-call `executeBatch` ERC-4337 v0.7
 * UserOperation (e.g. `AlizeWallet.send` -> `Alize.approve` -> `AlizeStaking.soutenir`) at 0 gas.
 */
export async function sendSponsoredAlizeBatchUserOp(params: {
  publicClient: PublicClient;
  chainId: number;
  identifier: string;
  calls: BatchCallItem[];
  callGasLimit?: bigint;
  salt?: bigint;
}): Promise<SponsoredUserOpResult> {
  if (params.calls.length === 0) {
    throw new Error("Aucune opération à exécuter dans le batch ERC-4337.");
  }

  const callData = encodeFunctionData({
    abi: ALIZE_SMART_ACCOUNT_ABI,
    functionName: "executeBatch",
    args: [
      params.calls.map((c) => c.target),
      params.calls.map((c) => c.value ?? 0n),
      params.calls.map((c) => c.data),
    ],
  });

  return submitSponsoredCallData({
    publicClient: params.publicClient,
    chainId: params.chainId,
    identifier: params.identifier,
    callData,
    callGasLimit: params.callGasLimit ?? 1_200_000n,
    salt: params.salt,
  });
}
