import { NextRequest, NextResponse } from "next/server";
import { listPublicActors } from "@/lib/actors";
import {
  verifyAdminEmailPassword,
  verifyDemoMemberEmailPassword,
} from "@/lib/adminAuth";
import {
  createMemberAccount,
  findMemberAccountByEmail,
  verifyMemberAccountCredentials,
} from "@/lib/memberAccounts";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      email?: string;
      password?: string;
      mode?: "signin" | "signup";
    };

    const email = body.email?.trim().toLowerCase() ?? "";
    const password = body.password ?? "";
    const mode = body.mode === "signin" ? "signin" : "signup";

    if (!email || !EMAIL_RE.test(email)) {
      return NextResponse.json(
        {
          valid: false,
          errorCode: "INVALID_EMAIL",
          error: "Veuillez saisir une adresse email valide.",
        },
        { status: 400 },
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        {
          valid: false,
          errorCode: "PASSWORD_TOO_SHORT",
          error: "Le mot de passe doit contenir au moins 6 caractères.",
        },
        { status: 400 },
      );
    }

    // 1. Admin account verification
    const adminResult = await verifyAdminEmailPassword(email, password);
    if (adminResult.isAdminEmail) {
      if (!adminResult.valid) {
        return NextResponse.json(
          {
            isAdminEmail: true,
            valid: false,
            errorCode: "INVALID_PASSWORD",
            error: "Mot de passe administrateur incorrect.",
          },
          { status: 401 },
        );
      }
      return NextResponse.json({
        ...adminResult,
        hasMembership: true,
      });
    }

    // 2. Seeded demo member verification
    const demoResult = await verifyDemoMemberEmailPassword(email, password);
    if (demoResult.isDemoMember) {
      if (!demoResult.valid) {
        return NextResponse.json(
          {
            isDemoMember: true,
            valid: false,
            errorCode: "INVALID_PASSWORD",
            error: "Mot de passe incorrect pour ce compte adhérent.",
          },
          { status: 401 },
        );
      }
      return NextResponse.json({
        ...demoResult,
        hasMembership: true,
      });
    }

    // 3. Regular registered member accounts (data/member-accounts.json)
    if (mode === "signin") {
      const check = await verifyMemberAccountCredentials(email, password);
      if (!check.found) {
        return NextResponse.json(
          {
            valid: false,
            errorCode: "ACCOUNT_NOT_FOUND",
            error:
              "Aucun compte n'est associé à cette adresse email. Veuillez créer un compte.",
          },
          { status: 404 },
        );
      }

      if (!check.valid || !check.account) {
        return NextResponse.json(
          {
            valid: false,
            errorCode: "INVALID_PASSWORD",
            error: "Email ou mot de passe incorrect.",
          },
          { status: 401 },
        );
      }

      // Sync latest isActive status from public actors JSON if available
      let membership = check.account.membership ?? null;
      if (membership) {
        const actors = await listPublicActors().catch(() => []);
        const actorMatch = actors.find(
          (a) =>
            a.address.toLowerCase() ===
            membership!.memberAddress.toLowerCase(),
        );
        if (actorMatch && typeof actorMatch.isActive === "boolean") {
          membership = {
            ...membership,
            isActive: actorMatch.isActive,
          };
        }
      }

      return NextResponse.json({
        valid: true,
        isRegisteredAccount: true,
        address: check.account.address,
        hasMembership: Boolean(membership),
        membership,
      });
    }

    // mode === "signup"
    const existing = await findMemberAccountByEmail(email);
    if (existing) {
      return NextResponse.json(
        {
          valid: false,
          errorCode: "EMAIL_ALREADY_EXISTS",
          error:
            "Un compte existe déjà avec cette adresse email. Utilisez « Se connecter ».",
        },
        { status: 409 },
      );
    }

    const { account } = await createMemberAccount({ email, password });
    return NextResponse.json(
      {
        valid: true,
        isNewAccount: true,
        address: account.address,
        hasMembership: false,
        membership: null,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("POST /api/auth/verify error:", error);
    return NextResponse.json(
      {
        valid: false,
        errorCode: "SERVER_ERROR",
        error: "Erreur lors de la vérification du compte.",
      },
      { status: 500 },
    );
  }
}
