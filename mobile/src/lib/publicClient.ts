import { createPublicClient, http } from "viem";
import { alizeChain, RPC_URL } from "../config/env";

export const alizePublicClient = createPublicClient({
  chain: alizeChain,
  transport: http(RPC_URL, { timeout: 15_000 }),
});
