"use client";

import { useState, type FormEvent } from "react";
import type { Address } from "viem";
import { Loader2, Wallet } from "lucide-react";
import { AlizeWordmark } from "@/components/onboarding/TerritorialHeader";
import { useI18n } from "@/i18n/I18nProvider";
import { useAuthAccount, type StoredMembership } from "@/lib/authAccount";
import { SUPPORTED_COUNTRIES } from "@/lib/geo";
import type { MemberTypeId } from "@/lib/memberTypes";

interface AuthStepProps {
  onAuthenticated: (hasMembership: boolean) => void;
}

function AppleIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 fill-current"
      aria-hidden="true"
    >
      <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

/**
 * Screen 08: Mainstream Account Abstraction entry screen
 * (Email + Password, Continue with Apple, Continue with Google,
 * plus discreet Sign-In toggle & optional Classic Web3 Wallet link).
 */
export function AuthStep({ onAuthenticated }: AuthStepProps) {
  const { t } = useI18n();
  const {
    signInWithEmail,
    signInWithOAuth,
    signInWithClassicWallet,
    isConnectingWallet,
  } = useAuthAccount();

  const [mode, setMode] = useState<"signup" | "signin">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submittingEmail, setSubmittingEmail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorCode(null);
    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError(t("auth.invalidEmail"));
      return;
    }
    if (password.length < 6) {
      setError(t("auth.passwordTooShort"));
      return;
    }

    setSubmittingEmail(true);
    try {
      const res = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed, password, mode }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        isAdminEmail?: boolean;
        isDemoMember?: boolean;
        isRegisteredAccount?: boolean;
        valid?: boolean;
        errorCode?: string;
        error?: string;
        address?: Address;
        hasMembership?: boolean;
        membership?: StoredMembership | null;
        member?: {
          memberTypeId: number;
          name: string;
          sigle: string;
          address: Address;
          wallet: Address;
          cardId: string;
          countryCode: string;
          departmentCode: string;
          departmentName: string;
          region: string;
          regionName: string;
          postalCode: string;
          communeName: string;
          registeredAt: string;
          boostBeneficiaryName?: string;
          donationShareBps?: number;
        };
      };

      if (!res.ok || data.valid === false) {
        const code = data.errorCode ?? null;
        setErrorCode(code);
        if (code === "ACCOUNT_NOT_FOUND") {
          setError(t("auth.accountNotFound"));
        } else if (code === "EMAIL_ALREADY_EXISTS") {
          setError(t("auth.emailAlreadyExists"));
        } else if (code === "INVALID_PASSWORD") {
          setError(
            data.isAdminEmail
              ? t("auth.invalidAdminPassword")
              : t("auth.invalidCredentials"),
          );
        } else {
          setError(data.error || t("auth.invalidCredentials"));
        }
        return;
      }

      if (data.isDemoMember && data.valid && data.member) {
        const m = data.member;
        const countryInfo = SUPPORTED_COUNTRIES.find(
          (c) => c.code.toUpperCase() === m.countryCode.toUpperCase(),
        );
        const preloadedMembership: StoredMembership = {
          memberAddress: m.address,
          walletAddress: m.wallet,
          cardId: m.cardId,
          memberType: m.memberTypeId as MemberTypeId,
          name: m.name,
          sigle: m.sigle,
          location: {
            countryCode: m.countryCode,
            countryLabel: countryInfo?.label ?? m.countryCode,
            departmentCode: m.departmentCode,
            departmentName: m.departmentName,
            regionCode: m.region || undefined,
            regionName: m.regionName,
            postalCode: m.postalCode,
            communeName: m.communeName,
            coordinates: null,
          },
          mode: "onchain",
          isActive: true,
          boostBeneficiaryName: m.boostBeneficiaryName,
          donationShareBps: m.donationShareBps,
          createdAt: m.registeredAt,
        };

        const result = signInWithEmail(trimmed, {
          overrideAddress: m.address,
          preloadedMembership,
        });
        onAuthenticated(Boolean(result.membership));
        return;
      }

      if (data.isRegisteredAccount && data.valid) {
        const result = signInWithEmail(trimmed, {
          overrideAddress: data.address,
          preloadedMembership: data.membership ?? undefined,
        });
        onAuthenticated(Boolean(result.membership));
        return;
      }

      const result = signInWithEmail(trimmed, {
        overrideAddress: data.address,
        autoProvisionAdmin: Boolean(data.isAdminEmail && data.valid),
      });
      onAuthenticated(Boolean(result.membership));
    } catch {
      setError(t("auth.serverError"));
    } finally {
      setSubmittingEmail(false);
    }
  };

  const handleOAuth = (provider: "apple" | "google") => {
    setError(null);
    setErrorCode(null);
    const result = signInWithOAuth(provider);
    onAuthenticated(Boolean(result.membership));
  };

  const handleClassicWallet = async () => {
    setError(null);
    setErrorCode(null);
    try {
      const result = await signInWithClassicWallet();
      onAuthenticated(Boolean(result.membership));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg === "NO_WALLET" || msg.toLowerCase().includes("provider")) {
        setError(t("auth.noWalletDetected"));
      } else {
        setError(msg || t("auth.noWalletDetected"));
      }
    }
  };

  return (
    <div className="flex flex-1 flex-col justify-between px-7 pt-14 pb-8">
      <div className="flex flex-col">
        <div className="mb-12">
          <AlizeWordmark />
        </div>

        <h1 className="mb-6 text-[24px] font-bold tracking-tight text-neutral-950 dark:text-white">
          {mode === "signup" ? t("auth.createAccount") : t("auth.signIn")}
        </h1>

        <form onSubmit={handleEmailSubmit} className="space-y-3.5">
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("auth.emailPlaceholder")}
            aria-label={t("auth.emailPlaceholder")}
            className="w-full rounded-xl border border-neutral-200 bg-white px-4 py-3.5 text-[15px] text-neutral-900 placeholder:text-neutral-400 outline-none transition focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white dark:focus:border-white"
          />

          <input
            type="password"
            autoComplete={
              mode === "signup" ? "new-password" : "current-password"
            }
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t("auth.passwordPlaceholder")}
            aria-label={t("auth.passwordPlaceholder")}
            className="w-full rounded-xl border border-neutral-200 bg-white px-4 py-3.5 text-[15px] text-neutral-900 placeholder:text-neutral-400 outline-none transition focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white dark:focus:border-white"
          />

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs leading-relaxed text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              <p>{error}</p>
              {errorCode === "EMAIL_ALREADY_EXISTS" && mode === "signup" && (
                <button
                  type="button"
                  onClick={() => {
                    setMode("signin");
                    setError(null);
                    setErrorCode(null);
                  }}
                  className="mt-1.5 font-semibold text-[#00A4EB] underline underline-offset-2 dark:text-[#14C0EB]"
                >
                  {t("auth.switchToSignIn")}
                </button>
              )}
              {errorCode === "ACCOUNT_NOT_FOUND" && mode === "signin" && (
                <button
                  type="button"
                  onClick={() => {
                    setMode("signup");
                    setError(null);
                    setErrorCode(null);
                  }}
                  className="mt-1.5 font-semibold text-[#00A4EB] underline underline-offset-2 dark:text-[#14C0EB]"
                >
                  {t("auth.switchToSignUp")}
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={submittingEmail}
            className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-black py-3.5 text-[15px] font-medium text-white transition hover:bg-neutral-800 active:scale-[0.99] disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
          >
            {submittingEmail && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{t("common.continue")}</span>
          </button>
        </form>

        {/* Subtle divider */}
        <div className="my-7 border-t border-neutral-200 dark:border-neutral-800" />

        {/* OAuth AA buttons matching Screen 08 */}
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => handleOAuth("apple")}
            className="flex w-full items-center justify-center gap-3 rounded-xl border-[1.5px] border-black bg-white py-3 text-[15px] font-medium text-neutral-950 transition hover:bg-neutral-50 active:scale-[0.99] dark:border-neutral-600 dark:bg-neutral-900 dark:text-white dark:hover:bg-neutral-800"
          >
            <AppleIcon />
            <span>{t("auth.continueWithApple")}</span>
          </button>

          <button
            type="button"
            onClick={() => handleOAuth("google")}
            className="flex w-full items-center justify-center gap-3 rounded-xl border-[1.5px] border-black bg-white py-3 text-[15px] font-medium text-neutral-950 transition hover:bg-neutral-50 active:scale-[0.99] dark:border-neutral-600 dark:bg-neutral-900 dark:text-white dark:hover:bg-neutral-800"
          >
            <GoogleIcon />
            <span>{t("auth.continueWithGoogle")}</span>
          </button>
        </div>
      </div>

      {/* Discreet footer links: Sign-in toggle + optional Classic Web3 Wallet */}
      <div className="space-y-3 pt-6 text-center">
        <div className="text-[13px] text-neutral-500 dark:text-neutral-400">
          {mode === "signup"
            ? t("auth.alreadyHaveAccount")
            : t("auth.noAccountYet")}{" "}
          <button
            type="button"
            onClick={() => {
              setMode(mode === "signup" ? "signin" : "signup");
              setError(null);
              setErrorCode(null);
            }}
            className="font-semibold text-[#00A4EB] underline-offset-2 hover:underline dark:text-[#14C0EB]"
          >
            {mode === "signup"
              ? t("auth.signInLink")
              : t("auth.createAccountLink")}
          </button>
        </div>

        <button
          type="button"
          disabled={isConnectingWallet}
          onClick={handleClassicWallet}
          className="inline-flex items-center justify-center gap-1.5 text-[12px] text-neutral-400 transition hover:text-neutral-700 disabled:opacity-50 dark:text-neutral-500 dark:hover:text-neutral-300"
        >
          {isConnectingWallet ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Wallet className="h-3.5 w-3.5" />
          )}
          <span>
            {isConnectingWallet
              ? t("auth.connectingWallet")
              : t("auth.classicWalletLink")}
          </span>
        </button>
      </div>
    </div>
  );
}
