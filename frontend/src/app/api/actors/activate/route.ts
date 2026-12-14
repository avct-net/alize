import { NextRequest, NextResponse } from "next/server";
import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  isAddress,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { updateActorActiveState } from "@/lib/actors";
import { resolveMemberRoles } from "@/lib/adminAuth";
import { CONTRACT_ADDRESSES, MEMBERSHIP_REGISTRY_ABI } from "@/lib/contracts";
import { activeChain, activeRpcUrl } from "@/lib/wagmi";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      actorAddress?: string;
      memberAddress?: string;
      isActive?: boolean;
      txHash?: Hex;
    };

    const roles = await resolveMemberRoles(body.actorAddress ?? "");
    if (!roles.canManageActions) {
      return NextResponse.json(
        {
          error:
            "Accès refusé : seuls DEFAULT_ADMIN_ROLE et MODERATOR_ROLE peuvent activer ou désactiver un adhérent.",
        },
        { status: 403 },
      );
    }

    if (!body.memberAddress || !isAddress(body.memberAddress)) {
      return NextResponse.json(
        { error: "Adresse de l'adhérent invalide." },
        { status: 400 },
      );
    }

    if (typeof body.isActive !== "boolean") {
      return NextResponse.json(
        { error: "Le statut isActive (booléen) est requis." },
        { status: 400 },
      );
    }

    const memberAddress = getAddress(body.memberAddress);
    let txHash: Hex | undefined = body.txHash;

    // When admin signs in via email (Web or React Native) without MetaMask,
    // relay `MembershipRegistry.setMemberActiveState` on-chain via the server admin/moderator key.
    if (!txHash && activeRpcUrl) {
      const publicClient = createPublicClient({
        chain: activeChain,
        transport: http(activeRpcUrl, { timeout: 15_000 }),
      });

      const isRegisteredOnChain = await publicClient
        .readContract({
          address: CONTRACT_ADDRESSES.MembershipRegistry,
          abi: MEMBERSHIP_REGISTRY_ABI,
          functionName: "isRegistered",
          args: [memberAddress],
        })
        .catch(() => false);

      if (isRegisteredOnChain) {
        const rawAdminKey = (
          process.env.ADMIN_MULTISIG_PRIVATE_KEY ||
          process.env.FOUNDATION_PAYMENT_SIGNER_PRIVATE_KEY ||
          process.env.PAYMASTER_SIGNER_PRIVATE_KEY ||
          process.env.ALTO_EXECUTOR_PRIVATE_KEY
        )?.trim();

        if (!rawAdminKey || !rawAdminKey.startsWith("0x")) {
          return NextResponse.json(
            {
              error:
                "Clé administrateur/modérateur manquante côté serveur pour exécuter setMemberActiveState on-chain.",
            },
            { status: 500 },
          );
        }

        const adminAccount = privateKeyToAccount(rawAdminKey as Hex);
        const walletClient = createWalletClient({
          account: adminAccount,
          chain: activeChain,
          transport: http(activeRpcUrl, { timeout: 20_000 }),
        });

        txHash = await walletClient.writeContract({
          address: CONTRACT_ADDRESSES.MembershipRegistry,
          abi: MEMBERSHIP_REGISTRY_ABI,
          functionName: "setMemberActiveState",
          args: [memberAddress, body.isActive],
        });

        const receipt = await publicClient.waitForTransactionReceipt({
          hash: txHash,
        });
        if (receipt.status !== "success") {
          return NextResponse.json(
            {
              error:
                "La transaction on-chain setMemberActiveState a échoué (revert).",
            },
            { status: 500 },
          );
        }
      }
    }

    const updated = await updateActorActiveState({
      memberAddress,
      isActive: body.isActive,
      validatedBy: getAddress(body.actorAddress as `0x${string}`),
      activationTxHash: txHash,
    });

    if (!updated) {
      return NextResponse.json({
        updated: null,
        txHash,
        onChainOnly: Boolean(txHash),
      });
    }

    return NextResponse.json({ actor: updated, txHash });
  } catch (error) {
    console.error("PATCH /api/actors/activate error:", error);
    const detail =
      error instanceof Error && error.message
        ? error.message
        : "Impossible de mettre à jour le statut d'activation.";
    return NextResponse.json({ error: detail }, { status: 500 });
  }
}
