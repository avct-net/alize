import { NextRequest, NextResponse } from "next/server";
import { isAddress } from "viem";
import type { StoredMembership } from "@/lib/authAccount";
import { saveMembershipForEmailAccount } from "@/lib/memberAccounts";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      email?: string;
      membership?: StoredMembership;
    };

    const email = body.email?.trim().toLowerCase() ?? "";
    const membership = body.membership;

    if (!email || !email.includes("@")) {
      return NextResponse.json(
        { error: "Adresse email invalide." },
        { status: 400 },
      );
    }

    if (
      !membership ||
      !membership.memberAddress ||
      !isAddress(membership.memberAddress) ||
      !membership.walletAddress ||
      !isAddress(membership.walletAddress)
    ) {
      return NextResponse.json(
        { error: "Profil d'adhésion invalide." },
        { status: 400 },
      );
    }

    const updated = await saveMembershipForEmailAccount({
      email,
      membership,
    });

    if (!updated) {
      return NextResponse.json(
        { saved: false, error: "Compte email introuvable." },
        { status: 404 },
      );
    }

    return NextResponse.json({
      saved: true,
      address: updated.address,
    });
  } catch (error) {
    console.error("POST /api/auth/membership error:", error);
    return NextResponse.json(
      { error: "Impossible d'enregistrer le profil sur le compte." },
      { status: 500 },
    );
  }
}
