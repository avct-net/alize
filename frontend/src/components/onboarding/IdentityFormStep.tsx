"use client";

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import {
  Camera,
  ChevronLeft,
  Loader2,
  ShieldCheck,
  Trash2,
  Upload,
  Wallet,
} from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { AuthSession } from "@/lib/authAccount";
import type { SelectedLocation } from "@/lib/geo";
import { getMemberTypeMeta, type MemberTypeId } from "@/lib/memberTypes";

interface IdentityFormStepProps {
  session: AuthSession;
  location: SelectedLocation;
  memberType: MemberTypeId;
  name: string;
  sigle: string;
  profileImageUrl: string | null;
  onChangeName: (v: string) => void;
  onChangeSigle: (v: string) => void;
  onChangeProfileImageUrl: (url: string | null) => void;
  onBack: () => void;
  onContinue: () => void;
}

const ACCEPTED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * V1 profile form before simulated fiat payment.
 * Web2-friendly: zero Web3 wallet friction when authenticated via Account Abstraction.
 */
export function IdentityFormStep({
  session,
  location,
  memberType,
  name,
  sigle,
  profileImageUrl,
  onChangeName,
  onChangeSigle,
  onChangeProfileImageUrl,
  onBack,
  onContinue,
}: IdentityFormStepProps) {
  const { t } = useI18n();
  const typeMeta = getMemberTypeMeta(memberType);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [uploadingImage, setUploadingImage] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl);
      }
    };
  }, [localPreviewUrl]);

  const previewSrc = localPreviewUrl ?? profileImageUrl;
  const canContinue = name.trim().length >= 2 && !uploadingImage;

  const handleImageFile = async (file: File) => {
    setUploadError(null);

    if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
      setUploadError(t("identity.imageInvalidType"));
      return;
    }

    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      setUploadError(t("identity.imageTooLarge"));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    setLocalPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return objectUrl;
    });

    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/uploads/profile", {
        method: "POST",
        body: formData,
      });

      const payload = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };

      if (!res.ok || !payload.url) {
        throw new Error(payload.error || t("identity.imageUploadError"));
      }

      onChangeProfileImageUrl(payload.url);
    } catch (err) {
      setLocalPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setUploadError(
        err instanceof Error ? err.message : t("identity.imageUploadError"),
      );
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleImageFile(file);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleImageFile(file);
    }
  };

  const handleRemoveImage = () => {
    setUploadError(null);
    setLocalPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    onChangeProfileImageUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="relative flex h-12 shrink-0 items-center justify-center border-b border-neutral-100 px-4 dark:border-neutral-800">
        <button
          type="button"
          onClick={onBack}
          aria-label={t("common.back")}
          className="absolute left-3 flex h-9 w-9 items-center justify-center rounded-full text-neutral-900 transition hover:bg-neutral-100 dark:text-white dark:hover:bg-neutral-800"
        >
          <ChevronLeft className="h-5 w-5" strokeWidth={2.2} />
        </button>
        <span className="text-[15px] font-semibold text-neutral-950 dark:text-white">
          {t("identity.headerTitle")}
        </span>
      </div>

      <div className="alize-scroll min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
        <div>
          <span className="inline-flex rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
            {t(`memberTypes.${typeMeta.key}.title`)} • {location.communeName} (
            {location.departmentCode})
          </span>
          <h1 className="mt-2.5 text-[18px] font-bold tracking-tight text-neutral-950 dark:text-white">
            {t("identity.title")}
          </h1>
          <p className="mt-1 text-[13px] text-neutral-600 dark:text-neutral-400">
            {t("identity.subtitle")}
          </p>
        </div>

        <div className="space-y-4">
          <div>
            <label
              htmlFor="actor-name"
              className="mb-1.5 block text-[13px] font-semibold text-neutral-900 dark:text-neutral-200"
            >
              {t(`memberTypes.${typeMeta.key}.nameLabel`)}{" "}
              <span className="text-red-500">*</span>
            </label>
            <input
              id="actor-name"
              type="text"
              value={name}
              onChange={(e) => onChangeName(e.target.value)}
              placeholder={t(`memberTypes.${typeMeta.key}.namePlaceholder`)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-4 py-3 text-[15px] text-neutral-900 placeholder:text-neutral-400 outline-none transition focus:border-neutral-950 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white dark:focus:border-white"
            />
          </div>

          <div>
            <label
              htmlFor="actor-sigle"
              className="mb-1.5 block text-[13px] font-semibold text-neutral-900 dark:text-neutral-200"
            >
              {t(`memberTypes.${typeMeta.key}.sigleLabel`)}
            </label>
            <input
              id="actor-sigle"
              type="text"
              maxLength={12}
              value={sigle}
              onChange={(e) => onChangeSigle(e.target.value.toUpperCase())}
              placeholder={t(`memberTypes.${typeMeta.key}.siglePlaceholder`)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-4 py-3 text-[15px] uppercase text-neutral-900 placeholder:normal-case placeholder:text-neutral-400 outline-none transition focus:border-neutral-950 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white dark:focus:border-white"
            />
            <p className="mt-1 text-[11px] text-neutral-400">
              {t("identity.sigleHint")}
            </p>
          </div>

          {/* Optional Profile Image Upload */}
          <div>
            <label
              htmlFor="actor-profile-image"
              className="mb-1.5 block text-[13px] font-semibold text-neutral-900 dark:text-neutral-200"
            >
              {t("identity.imageLabel")}{" "}
              <span className="font-normal text-neutral-400">
                ({t("common.optional")})
              </span>
            </label>

            <input
              ref={fileInputRef}
              id="actor-profile-image"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={handleFileInputChange}
              className="hidden"
            />

            {previewSrc ? (
              <div className="flex items-center gap-3.5 rounded-2xl border border-neutral-200 bg-white p-3 dark:border-neutral-700 dark:bg-neutral-900">
                <img
                  src={previewSrc}
                  alt={name || t("identity.imageLabel")}
                  className="h-16 w-16 shrink-0 rounded-xl bg-neutral-100 object-cover dark:bg-neutral-800"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                    {t("identity.imageUploaded")}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-lg bg-neutral-100 px-2.5 py-1.5 text-xs font-medium text-neutral-800 transition hover:bg-neutral-200 disabled:opacity-50 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
                    >
                      {uploadingImage ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Camera className="h-3.5 w-3.5" />
                      )}
                      <span>{t("identity.imageChange")}</span>
                    </button>
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={handleRemoveImage}
                      className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-100 disabled:opacity-50 dark:bg-red-950/40 dark:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t("identity.imageRemove")}</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
              >
                <button
                  type="button"
                  disabled={uploadingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className={`flex w-full items-center gap-3.5 rounded-2xl border border-dashed px-4 py-3.5 text-left transition ${
                    isDragging
                      ? "border-black bg-neutral-100 dark:border-white dark:bg-neutral-800"
                      : "border-neutral-300 bg-neutral-50/70 hover:border-neutral-400 hover:bg-neutral-100/70 dark:border-neutral-700 dark:bg-neutral-900/70 dark:hover:border-neutral-500"
                  }`}
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-neutral-700 shadow-xs dark:bg-neutral-800 dark:text-neutral-200">
                    {uploadingImage ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Upload className="h-5 w-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-neutral-900 dark:text-white">
                      {uploadingImage
                        ? t("identity.imageUploading")
                        : t("identity.imageUploadCta")}
                    </div>
                    <div className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                      {t("identity.imageHint")}
                    </div>
                  </div>
                </button>
              </div>
            )}

            {uploadError && (
              <p className="mt-1.5 text-xs text-red-500">{uploadError}</p>
            )}
          </div>
        </div>

        {/* Clean, reassuring account summary (no scary crypto jargon for Web2 users) */}
        <div className="rounded-2xl border border-neutral-200 bg-neutral-50/80 p-4 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex items-center gap-2 text-xs font-semibold text-neutral-800 dark:text-neutral-200">
            {session.accountKind === "smart_account" ? (
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
            ) : (
              <Wallet className="h-4 w-4 text-neutral-700 dark:text-neutral-300" />
            )}
            <span>{t("identity.accountSectionTitle")}</span>
          </div>
          <div className="mt-1.5 text-xs text-neutral-600 dark:text-neutral-400">
            {session.accountKind === "smart_account"
              ? `${t("identity.accountAA")}${session.email ? ` • ${session.email}` : ""}`
              : `${t("identity.accountClassic")} • ${session.address.slice(0, 6)}…${session.address.slice(-4)}`}
          </div>
        </div>
      </div>

      <div className="shrink-0 border-t border-neutral-100 bg-white px-5 pt-3 pb-6 dark:border-neutral-800 dark:bg-neutral-950">
        <button
          type="button"
          onClick={onContinue}
          disabled={!canContinue}
          className="w-full rounded-xl bg-black py-3.5 text-[15px] font-medium text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:bg-neutral-300 dark:bg-white dark:text-black dark:hover:bg-neutral-200 dark:disabled:bg-neutral-800 dark:disabled:text-neutral-500"
        >
          {t("identity.continueToPayment")}
        </button>
      </div>
    </div>
  );
}
