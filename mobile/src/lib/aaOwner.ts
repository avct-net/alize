import { keccak256, toBytes } from "viem";
import { privateKeyToAccount } from "viem/accounts";

/**
 * Derives the exact deterministic ECDSA session owner used by the Alize web app
 * so a member logging in with the same email on mobile gets the exact same
 * ERC-4337 AlizeSmartAccount address on Avalanche L1 (69331).
 */
export function deriveAASessionOwner(identifier: string) {
  const privateKey = keccak256(
    toBytes(`alize-erc4337-owner-v1:${identifier.trim().toLowerCase()}`),
  );
  return privateKeyToAccount(privateKey);
}
