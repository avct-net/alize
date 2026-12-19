"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Link2, Mail, Share2, X } from "lucide-react";
import { getNewsGallery, type NewsItem } from "@/lib/newsTypes";

export function shouldUseNativeShare(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  if (typeof navigator.share !== "function") {
    return false;
  }
  const isCoarsePointer =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches;
  return isCoarsePointer;
}

export function buildNewsSharePayload(item: NewsItem): {
  shareUrl: string;
  shareText: string;
  shortText: string;
  previewImage?: string;
} {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://alize.network";
  const shareUrl = `${origin}/news/${encodeURIComponent(item.id)}`;
  const shortText = `${item.title} — ${item.authorName} (${item.locationLabel})`;
  const shareText = item.summary ? `${shortText}\n${item.summary}` : shortText;
  const gallery = getNewsGallery(item);
  const previewImage = gallery[0]?.url ?? item.imageUrl;
  return { shareUrl, shareText, shortText, previewImage };
}

interface SocialShareModalProps {
  item: NewsItem | null;
  onClose: () => void;
  onShareTriggered: (item: NewsItem) => void | Promise<void>;
}

export function SocialShareModal({
  item,
  onClose,
  onShareTriggered,
}: SocialShareModalProps) {
  const [copiedMode, setCopiedMode] = useState<"link" | "full" | null>(null);
  const [creditedId, setCreditedId] = useState<string | null>(null);

  useEffect(() => {
    setCopiedMode(null);
    setCreditedId(null);
  }, [item?.id]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  const { shareUrl, shareText, shortText, previewImage } =
    buildNewsSharePayload(item);

  const triggerCreditOnce = () => {
    if (creditedId === item.id) return;
    setCreditedId(item.id);
    void onShareTriggered(item);
  };

  const openShareWindow = (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer,width=640,height=600");
    triggerCreditOnce();
  };

  const handleCopy = async (mode: "link" | "full") => {
    const textToCopy = mode === "link" ? shareUrl : `${shareText}\n${shareUrl}`;
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      await navigator.clipboard.writeText(textToCopy).catch(() => {});
    }
    setCopiedMode(mode);
    triggerCreditOnce();
    window.setTimeout(() => {
      setCopiedMode((curr) => (curr === mode ? null : curr));
    }, 2200);
  };

  const handleNativeFallback = async () => {
    if (typeof navigator === "undefined" || typeof navigator.share !== "function") {
      return;
    }
    try {
      await navigator.share({
        title: item.title,
        text: shareText,
        url: shareUrl,
      });
      triggerCreditOnce();
      onClose();
    } catch {
      // User aborted native share
    }
  };

  const encUrl = encodeURIComponent(shareUrl);
  const encShort = encodeURIComponent(shortText);
  const encFull = encodeURIComponent(`${shortText}\n${shareUrl}`);
  const encMailBody = encodeURIComponent(`${shareText}\n\n${shareUrl}`);

  const channels = [
    {
      id: "linkedin",
      label: "LinkedIn",
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encUrl}`,
      badgeClass: "bg-[#0A66C2] text-white",
      icon: (
        <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
          <path d="M19 3A2 2 0 0 1 21 5V19A2 2 0 0 1 19 21H5A2 2 0 0 1 3 19V5A2 2 0 0 1 5 3H19M8.34 17V10.67H6.24V17H8.34M7.29 9.81A1.22 1.22 0 1 0 7.29 7.37A1.22 1.22 0 0 0 7.29 9.81M17.76 17V13.43C17.76 11.52 16.74 10.63 15.38 10.63C14.28 10.63 13.79 11.24 13.52 11.67V10.67H11.42C11.45 11.29 11.42 17 11.42 17H13.52V13.46C13.52 13.27 13.54 13.08 13.59 12.95C13.75 12.57 14.11 12.18 14.71 12.18C15.5 12.18 15.82 12.78 15.82 13.66V17H17.76Z" />
        </svg>
      ),
    },
    {
      id: "facebook",
      label: "Facebook",
      href: `https://www.facebook.com/sharer/sharer.php?u=${encUrl}`,
      badgeClass: "bg-[#1877F2] text-white",
      icon: (
        <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
          <path d="M13.5 21V12.79H16.25L16.67 9.59H13.5V7.55C13.5 6.62 13.76 5.99 15.09 5.99H16.79V3.13C16.5 3.09 15.49 3 14.32 3C11.88 3 10.21 4.49 10.21 7.22V9.59H7.44V12.79H10.21V21H13.5Z" />
        </svg>
      ),
    },
    {
      id: "x",
      label: "X",
      href: `https://twitter.com/intent/tweet?text=${encShort}&url=${encUrl}`,
      badgeClass: "bg-black text-white dark:bg-white dark:text-black",
      icon: (
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      ),
    },
    {
      id: "bluesky",
      label: "Bluesky",
      href: `https://bsky.app/intent/compose?text=${encFull}`,
      badgeClass: "bg-[#0085FF] text-white",
      icon: (
        <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
          <path d="M12 10.8C10.9 8.6 7.8 4.6 4.9 3.2C2.8 2.2 2 3.8 2 5.4C2 6.8 2.7 11.4 3.2 12.6C4 14.7 6.3 15.3 8.4 15C5.2 15.5 3.9 17.3 5.5 19.6C7.6 22.6 10.7 20.4 12 17.4C13.3 20.4 16.4 22.6 18.5 19.6C20.1 17.3 18.8 15.5 15.6 15C17.7 15.3 20 14.7 20.8 12.6C21.3 11.4 22 6.8 22 5.4C22 3.8 21.2 2.2 19.1 3.2C16.2 4.6 13.1 8.6 12 10.8Z" />
        </svg>
      ),
    },
    {
      id: "whatsapp",
      label: "WhatsApp",
      href: `https://wa.me/?text=${encFull}`,
      badgeClass: "bg-[#25D366] text-white",
      icon: (
        <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
          <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91C2.13 13.66 2.59 15.36 3.45 16.86L2.05 22L7.3 20.62C8.75 21.41 10.38 21.83 12.04 21.83C17.5 21.83 21.95 17.38 21.95 11.92C21.95 9.27 20.92 6.78 19.05 4.91C17.18 3.04 14.69 2 12.04 2M17.85 16.12C17.61 16.8 16.45 17.42 15.88 17.5C15.38 17.58 14.75 17.61 14.06 17.39C13.64 17.26 13.1 17.08 12.42 16.78C9.53 15.53 7.64 12.62 7.5 12.43C7.36 12.24 6.33 10.88 6.33 9.47C6.33 8.06 7.07 7.37 7.33 7.08C7.59 6.79 7.9 6.72 8.09 6.72H8.64C8.82 6.72 9.05 6.65 9.29 7.22C9.53 7.8 10.1 9.21 10.17 9.35C10.24 9.5 10.29 9.67 10.19 9.86C10.1 10.05 10.05 10.17 9.91 10.33C9.76 10.5 9.6 10.7 9.47 10.83C9.32 10.97 9.17 11.13 9.34 11.42C9.51 11.71 10.1 12.67 10.97 13.45C12.09 14.45 13.04 14.76 13.33 14.9C13.62 15.05 13.79 15.02 13.96 14.83C14.13 14.64 14.69 13.98 14.88 13.69C15.07 13.4 15.26 13.45 15.52 13.55C15.79 13.64 17.2 14.34 17.48 14.48C17.77 14.62 17.96 14.69 18.03 14.81C18.1 14.93 18.1 15.45 17.85 16.12Z" />
        </svg>
      ),
    },
    {
      id: "email",
      label: "E-mail",
      href: `mailto:?subject=${encShort}&body=${encMailBody}`,
      badgeClass: "bg-neutral-700 text-white dark:bg-neutral-300 dark:text-neutral-950",
      icon: <Mail className="h-4 w-4" />,
      isDirectLink: true,
    },
  ];

  const hasNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Partager l'actualité"
    >
      <div
        className="w-full max-w-md space-y-4 rounded-3xl border border-neutral-200 bg-white p-5 text-left shadow-2xl dark:border-neutral-800 dark:bg-neutral-950"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-neutral-950 dark:text-white">
            <Share2 className="h-4 w-4 text-[#00A4EB] dark:text-[#14C0EB]" />
            <span>Partager l’actualité</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="rounded-full p-1.5 text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Open Graph preview strip */}
        <div className="flex items-center gap-3 rounded-2xl border border-neutral-100 bg-neutral-50 p-2.5 dark:border-neutral-800 dark:bg-neutral-900">
          {previewImage && (
            <img
              src={previewImage}
              alt={item.title}
              className="h-14 w-20 shrink-0 rounded-xl object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-bold text-neutral-950 dark:text-white">
              {item.title}
            </div>
            <div className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
              {item.authorName} · {item.locationLabel}
            </div>
            <div className="mt-0.5 truncate text-[10px] text-[#00A4EB] dark:text-[#14C0EB]">
              {shareUrl}
            </div>
          </div>
        </div>

        {/* Social networks grid */}
        <div className="grid grid-cols-3 gap-2">
          {channels.map((ch) =>
            ch.isDirectLink ? (
              <a
                key={ch.id}
                href={ch.href}
                onClick={() => triggerCreditOnce()}
                className="flex flex-col items-center gap-1.5 rounded-2xl border border-neutral-200/80 bg-white px-2 py-3 text-xs font-medium text-neutral-800 transition hover:border-neutral-300 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:border-neutral-700 dark:hover:bg-neutral-800"
              >
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-full ${ch.badgeClass}`}
                >
                  {ch.icon}
                </span>
                <span>{ch.label}</span>
              </a>
            ) : (
              <button
                key={ch.id}
                type="button"
                onClick={() => openShareWindow(ch.href)}
                className="flex flex-col items-center gap-1.5 rounded-2xl border border-neutral-200/80 bg-white px-2 py-3 text-xs font-medium text-neutral-800 transition hover:border-neutral-300 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:border-neutral-700 dark:hover:bg-neutral-800"
              >
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-full ${ch.badgeClass}`}
                >
                  {ch.icon}
                </span>
                <span>{ch.label}</span>
              </button>
            ),
          )}
        </div>

        {/* Direct copy actions (ideal for Instagram / newsletter) */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => void handleCopy("link")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
              copiedMode === "link"
                ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                : "border-neutral-200 bg-neutral-50 text-neutral-900 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-white dark:hover:bg-neutral-800"
            }`}
          >
            {copiedMode === "link" ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Link2 className="h-3.5 w-3.5" />
            )}
            <span>{copiedMode === "link" ? "Lien copié" : "Copier le lien"}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopy("full")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
              copiedMode === "full"
                ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                : "border-neutral-200 bg-neutral-50 text-neutral-900 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-white dark:hover:bg-neutral-800"
            }`}
          >
            {copiedMode === "full" ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>
              {copiedMode === "full" ? "Texte copié" : "Copier texte + lien"}
            </span>
          </button>
        </div>

        {hasNativeShare && (
          <button
            type="button"
            onClick={() => void handleNativeFallback()}
            className="w-full rounded-xl py-1.5 text-center text-[11px] font-medium text-neutral-500 transition hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
          >
            Autres applications du système…
          </button>
        )}
      </div>
    </div>
  );
}
