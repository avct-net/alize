import { defineChain, toHex } from "viem";
import { createConfig, http, injected } from "wagmi";
import { getAccount, switchChain } from "wagmi/actions";
import { hardhat, sepolia } from "wagmi/chains";

export const activeRpcUrl =
  process.env.NEXT_PUBLIC_RPC_URL?.trim() || "http://127.0.0.1:8545";

export const activeChainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID || "31337");

const isCustomL1 = activeChainId !== hardhat.id && activeChainId !== sepolia.id;

const nativeCurrencyName =
  process.env.NEXT_PUBLIC_CHAIN_CURRENCY_NAME?.trim() || "Alize";
const nativeCurrencySymbol =
  process.env.NEXT_PUBLIC_CHAIN_CURRENCY_SYMBOL?.trim() || "ALIZE";
const nativeCurrencyDecimals =
  Number(process.env.NEXT_PUBLIC_CHAIN_CURRENCY_DECIMALS || "18") || 18;

export const alizeL1Chain = defineChain({
  id: isCustomL1 ? activeChainId : 69331,
  name: process.env.NEXT_PUBLIC_CHAIN_NAME?.trim() || "Alize L1",
  nativeCurrency: {
    name: nativeCurrencyName,
    symbol: nativeCurrencySymbol,
    decimals: nativeCurrencyDecimals,
  },
  rpcUrls: {
    default: {
      http: [activeRpcUrl],
    },
  },
});

export const activeChain = isCustomL1
  ? alizeL1Chain
  : activeChainId === sepolia.id
    ? sepolia
    : hardhat;

export const wagmiConfig = isCustomL1
  ? createConfig({
      chains: [alizeL1Chain, hardhat, sepolia],
      connectors: [injected()],
      transports: {
        [alizeL1Chain.id]: http(activeRpcUrl),
        [hardhat.id]: http("http://127.0.0.1:8545"),
        [sepolia.id]: http(),
      },
      ssr: true,
    })
  : createConfig({
      chains: [hardhat, sepolia],
      connectors: [injected()],
      transports: {
        [hardhat.id]: http(activeRpcUrl),
        [sepolia.id]: http(),
      },
      ssr: true,
    });

interface Eip1193Provider {
  request: (args: {
    method: string;
    params?: unknown[];
  }) => Promise<unknown>;
}

function getErrorCode(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  const record = err as { code?: unknown; cause?: unknown };
  if (typeof record.code === "number") return record.code;
  if (record.cause) return getErrorCode(record.cause);
  return undefined;
}

/**
 * Ensures the connected injected wallet (MetaMask, Rabby, Core, etc.) is on
 * `activeChainId` (e.g. Avalanche L1 69331). Automatically triggers
 * `wallet_addEthereumChain` when the custom L1 is not yet registered in the wallet.
 */
export async function ensureActiveChainInWallet(): Promise<void> {
  const account = getAccount(wagmiConfig);
  if (!account.isConnected) return;
  if (account.chainId === activeChainId) return;

  const addParams = {
    chainName: activeChain.name,
    nativeCurrency: activeChain.nativeCurrency,
    rpcUrls: [...activeChain.rpcUrls.default.http],
  };

  try {
    await switchChain(wagmiConfig, {
      chainId: activeChainId as (typeof wagmiConfig)["chains"][number]["id"],
      addEthereumChainParameter: addParams,
    });
    return;
  } catch (err) {
    const code = getErrorCode(err);
    // 4001 = User rejected request — propagate immediately
    if (code === 4001) {
      throw err;
    }

    // Fallback directly via EIP-1193 provider for wallets that do not surface
    // standard 4902 errors through wagmi's switchChain
    const provider =
      ((await account.connector?.getProvider?.()) as
        | Eip1193Provider
        | undefined) ??
      (typeof window !== "undefined"
        ? ((window as unknown as { ethereum?: Eip1193Provider }).ethereum ??
          undefined)
        : undefined);

    if (!provider?.request) {
      throw err;
    }

    const hexChainId = toHex(activeChainId);
    try {
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: hexChainId }],
      });
    } catch (switchErr) {
      const switchCode = getErrorCode(switchErr);
      if (switchCode === 4001) {
        throw switchErr;
      }
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: hexChainId,
            chainName: addParams.chainName,
            nativeCurrency: addParams.nativeCurrency,
            rpcUrls: addParams.rpcUrls,
          },
        ],
      });
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: hexChainId }],
      });
    }
  }
}
