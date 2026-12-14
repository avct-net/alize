import { NextRequest, NextResponse } from "next/server";
import {
  createPublicClient,
  getAddress,
  http,
  zeroAddress,
  type Address,
} from "viem";
import { listPublicActors } from "@/lib/actors";
import {
  deriveAASessionOwner,
  resolveRealSmartAccountAddress,
} from "@/lib/aaClient";
import {
  verifyAdminEmailPassword,
  verifyDemoMemberEmailPassword,
} from "@/lib/adminAuth";
import {
  AA_CONFIG,
  CONTRACT_ADDRESSES,
  MEMBERSHIP_CARD_ABI,
  MEMBERSHIP_REGISTRY_ABI,
  WALLET_FACTORY_ABI,
} from "@/lib/contracts";
import {
  createMemberAccount,
  findMemberAccountByEmail,
  verifyMemberAccountCredentials,
} from "@/lib/memberAccounts";
import { activeChain, activeRpcUrl } from "@/lib/wagmi";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function resolveOnChainSmartAccountForEmail(
  email: string,
): Promise<{ smartAccountAddress: Address | null; isRegistered: boolean }> {
  if (!activeRpcUrl || !AA_CONFIG.factoryAddress) {
    return { smartAccountAddress: null, isRegistered: false };
  }
  try {
    const publicClient = createPublicClient({
      chain: activeChain,
      transport: http(activeRpcUrl, { timeout: 6_000 }),
    });
    // Ensure owner derivation matches client exactly (`email:<email>`)
    const aaIdentifier = `email:${email.trim().toLowerCase()}`;
    deriveAASessionOwner(aaIdentifier);
    const { smartAccountAddress } = await resolveRealSmartAccountAddress(
      publicClient,
      aaIdentifier,
    );
    const isRegistered = await publicClient
      .readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "isRegistered",
        args: [smartAccountAddress],
      })
      .catch(() => false);
    return { smartAccountAddress, isRegistered: Boolean(isRegistered) };
  } catch {
    return { smartAccountAddress: null, isRegistered: false };
  }
}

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

      // Sync latest on-chain state (isActive, walletAddress, cardId) + public actors JSON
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
        if (activeRpcUrl) {
          try {
            const publicClient = createPublicClient({
              chain: activeChain,
              transport: http(activeRpcUrl, { timeout: 6_000 }),
            });
            const [onChainRegistered, onChainActive, onChainWallet, onChainCard] =
              await Promise.all([
                publicClient
                  .readContract({
                    address: CONTRACT_ADDRESSES.MembershipRegistry,
                    abi: MEMBERSHIP_REGISTRY_ABI,
                    functionName: "isRegistered",
                    args: [membership.memberAddress],
                  })
                  .catch(() => false),
                publicClient
                  .readContract({
                    address: CONTRACT_ADDRESSES.MembershipRegistry,
                    abi: MEMBERSHIP_REGISTRY_ABI,
                    functionName: "isActive",
                    args: [membership.memberAddress],
                  })
                  .catch(() => undefined),
                publicClient
                  .readContract({
                    address: CONTRACT_ADDRESSES.WalletFactory,
                    abi: WALLET_FACTORY_ABI,
                    functionName: "walletOf",
                    args: [membership.memberAddress],
                  })
                  .catch(() => zeroAddress),
                publicClient
                  .readContract({
                    address: CONTRACT_ADDRESSES.MembershipCard,
                    abi: MEMBERSHIP_CARD_ABI,
                    functionName: "cardOf",
                    args: [membership.memberAddress],
                  })
                  .catch(() => 0n),
              ]);
            if (onChainRegistered) {
              membership = {
                ...membership,
                mode: "onchain",
                isActive:
                  typeof onChainActive === "boolean"
                    ? onChainActive
                    : membership.isActive,
                walletAddress:
                  onChainWallet &&
                  onChainWallet.toLowerCase() !== zeroAddress.toLowerCase()
                    ? getAddress(onChainWallet)
                    : membership.walletAddress,
                cardId:
                  onChainCard > 0n ? onChainCard.toString() : membership.cardId,
              };
            }
          } catch {
            // Keep JSON state gracefully if RPC unreachable
          }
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

    // mode === "signup" — Chain-First uniqueness check (off-chain JSON + on-chain MembershipRegistry)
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

    const onChainCheck = await resolveOnChainSmartAccountForEmail(email);
    if (onChainCheck.isRegistered) {
      return NextResponse.json(
        {
          valid: false,
          errorCode: "EMAIL_ALREADY_EXISTS",
          error:
            "Cette adresse email est déjà enregistrée on-chain sur Alize Chain. Utilisez « Se connecter » ou une autre adresse email.",
        },
        { status: 409 },
      );
    }

    const { account } = await createMemberAccount({
      email,
      password,
      address: onChainCheck.smartAccountAddress ?? undefined,
    });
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
