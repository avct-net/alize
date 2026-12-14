"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  Globe,
  LogOut,
  Moon,
  Share2,
  ShieldCheck,
  Sun,
  UserPlus,
  X,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { useI18n } from "@/i18n/I18nProvider";
import type { AuthSession, StoredMembership } from "@/lib/authAccount";

const ALIZE_WING_PATH =
  "M 20.51 50.45 L 48.48 2 A 4 4 0 0 1 55.41 2 L 103.57 85.42 A 4.3 4.3 0 0 1 99.84 91.87 L 77.12 91.87 A 18.7 18.7 0 0 1 60.92 82.52 L 48.73 61.39 A 24.15 24.15 0 0 0 20.51 50.45 Z";
const ALIZE_DROPLET_PATH =
  "M 0.62 84.89 L 12.05 65.09 A 17.85 17.85 0 1 1 27.51 91.87 L 4.65 91.87 A 4.65 4.65 0 0 1 0.62 84.89 Z";

export function AlizeLogoMark({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 104.14 91.87"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path d={ALIZE_WING_PATH} fill="currentColor" />
      <path d={ALIZE_DROPLET_PATH} fill="currentColor" />
    </svg>
  );
}

export function InviteFriendCompactCard({
  memberAddress,
  bonusAlze = 5,
  isMemberActive = true,
}: {
  memberAddress: string;
  bonusAlze?: number;
  isMemberActive?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://alize.network";
  const inviteUrl = `${origin}/?sponsor=${memberAddress}`;

  const handleCopy = async () => {
    if (!isMemberActive) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleShare = async () => {
    if (!isMemberActive) return;
    const text = `Rejoins-moi sur Alize Chain ! En utilisant mon lien d'invitation, nous recevons chacun +${bonusAlze} ALZE à ton adhésion : ${inviteUrl}`;
    if (typeof navigator !== "undefined" && "share" in navigator) {
      try {
        await navigator.share({
          title: "Invitation Alize Chain",
          text,
          url: inviteUrl,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    await handleCopy();
  };

  return (
    <div
      className={
        isMemberActive
          ? "rounded-2xl border border-sky-200 bg-sky-50/80 p-3 dark:border-sky-900/60 dark:bg-sky-950/30"
          : "rounded-2xl border border-neutral-200 bg-neutral-100/80 p-3 opacity-65 dark:border-neutral-800 dark:bg-neutral-900/60"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-bold ${
            isMemberActive
              ? "text-neutral-900 dark:text-white"
              : "text-neutral-500 dark:text-neutral-400"
          }`}
        >
          <UserPlus
            className={`h-3.5 w-3.5 ${
              isMemberActive
                ? "text-[#00A4EB] dark:text-[#14C0EB]"
                : "text-neutral-400 dark:text-neutral-500"
            }`}
          />
          Inviter un ami
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            isMemberActive
              ? "bg-white text-[#0082BA] dark:bg-sky-950 dark:text-[#14C0EB]"
              : "bg-neutral-200 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400"
          }`}
        >
          {isMemberActive ? `+${bonusAlze} ALZE` : "Inactif"}
        </span>
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-neutral-600 dark:text-neutral-400">
        {isMemberActive
          ? `Partagez votre lien : vous et votre ami recevez chacun +${bonusAlze} ALZE à son adhésion.`
          : "Compte inactif on-chain : le lien d'invitation sera activé après validation Fondation."}
      </p>
      <div className="mt-2.5 flex items-center gap-1.5">
        <button
          type="button"
          disabled={!isMemberActive}
          onClick={() => void handleShare()}
          className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-[11.5px] font-semibold transition ${
            isMemberActive
              ? "bg-neutral-950 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-950"
              : "cursor-not-allowed bg-neutral-300 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-500"
          }`}
        >
          <Share2 className="h-3.5 w-3.5" />
          <span>Partager</span>
        </button>
        <button
          type="button"
          disabled={!isMemberActive}
          onClick={() => void handleCopy()}
          className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2.5 py-2 text-[11.5px] font-semibold transition ${
            isMemberActive
              ? "border-neutral-200 bg-white text-neutral-800 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
              : "cursor-not-allowed border-neutral-200 bg-neutral-100 text-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-500"
          }`}
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-600" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          <span>{copied ? "Copié" : "Copier"}</span>
        </button>
      </div>
    </div>
  );
}

interface WebBurgerMenuProps {
  open: boolean;
  onClose: () => void;
  session: AuthSession;
  membership: StoredMembership;
  initials: string;
  isMemberActive?: boolean;
  onSignOut: () => void;
}

export function WebBurgerMenu({
  open,
  onClose,
  session,
  membership,
  initials,
  isMemberActive = true,
  onSignOut,
}: WebBurgerMenuProps) {
  const { locale, setLocale, t } = useI18n();
  const { theme, setTheme } = useTheme();

  if (!open) return null;

  const shortAddr = `${membership.memberAddress.slice(0, 6)}…${membership.memberAddress.slice(-4)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end lg:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Menu"
    >
      <div
        className="absolute inset-0 bg-black/45 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <div className="relative z-10 flex h-full w-[84%] max-w-[330px] flex-col justify-between border-l border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-950">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-3.5 dark:border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-950 text-white dark:bg-white dark:text-neutral-950">
              <AlizeLogoMark className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-neutral-950 dark:text-white">
                Alize Chain
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Menu
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-600 transition hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="alize-scroll flex-1 space-y-3.5 overflow-y-auto p-4">
          {/* Profile card */}
          <div className="flex items-center gap-3 rounded-2xl border border-neutral-200 bg-neutral-50/70 p-3 dark:border-neutral-800 dark:bg-neutral-900">
            {membership.avatarUrl ? (
              <img
                src={membership.avatarUrl}
                alt={membership.name}
                className="h-11 w-11 shrink-0 rounded-full object-cover"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-xs font-bold text-white dark:bg-white dark:text-neutral-950">
                {initials}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-neutral-950 dark:text-white">
                {membership.name}
              </div>
              {session.email && (
                <div className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                  {session.email}
                </div>
              )}
              <div className="mt-0.5 flex items-center gap-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                <ShieldCheck className="h-3 w-3 text-[#00A4EB]" />
                <span className="font-mono">{shortAddr}</span>
              </div>
            </div>
          </div>

          {/* 1.2 Invite Friend block in Burger Menu */}
          <InviteFriendCompactCard
            memberAddress={membership.memberAddress}
            isMemberActive={isMemberActive}
          />

          {/* Language FR / EN */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-white">
              <Globe className="h-3.5 w-3.5 text-neutral-500" />
              <span>{t("dapp.settings.language")}</span>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              {(["fr", "en"] as const).map((code) => {
                const active = locale === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLocale(code)}
                    className={`rounded-xl py-2 text-xs font-semibold transition ${
                      active
                        ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950"
                        : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
                    }`}
                  >
                    {code === "fr" ? "Français" : "English"}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Theme Light / Dark */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-white">
              {theme === "dark" ? (
                <Moon className="h-3.5 w-3.5 text-neutral-500" />
              ) : (
                <Sun className="h-3.5 w-3.5 text-neutral-500" />
              )}
              <span>{t("dapp.settings.appearance")}</span>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTheme("light")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
                  theme === "light"
                    ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950"
                    : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
                }`}
              >
                <Sun className="h-3.5 w-3.5" />
                <span>{t("dapp.settings.lightMode")}</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme("dark")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
                  theme === "dark"
                    ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950"
                    : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
                }`}
              >
                <Moon className="h-3.5 w-3.5" />
                <span>{t("dapp.settings.darkMode")}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer Sign Out */}
        <div className="border-t border-neutral-100 p-4 dark:border-neutral-800">
          <button
            type="button"
            onClick={() => {
              onClose();
              onSignOut();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 py-2.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
          >
            <LogOut className="h-4 w-4" />
            <span>{t("dapp.account.signOut")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
