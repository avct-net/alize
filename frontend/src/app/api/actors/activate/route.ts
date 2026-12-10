import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress, type Hex } from "viem";
import { updateActorActiveState } from "@/lib/actors";
import { resolveMemberRoles } from "@/lib/adminAuth";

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

    const updated = await updateActorActiveState({
      memberAddress: getAddress(body.memberAddress),
      isActive: body.isActive,
      validatedBy: getAddress(body.actorAddress as `0x${string}`),
      activationTxHash: body.txHash,
    });

    if (!updated) {
      return NextResponse.json({
        updated: null,
        onChainOnly: Boolean(body.txHash),
      });
    }

    return NextResponse.json({ actor: updated });
  } catch (error) {
    console.error("PATCH /api/actors/activate error:", error);
    return NextResponse.json(
      { error: "Impossible de mettre à jour le statut d'activation." },
      { status: 500 },
    );
  }
}
