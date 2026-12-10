"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import jsQR from "jsqr";
import {
  Camera,
  CameraOff,
  CheckCircle2,
  ExternalLink,
  ImageUp,
  Loader2,
  Newspaper,
  ScanLine,
  Sparkles,
} from "lucide-react";
import { useAccount, useSignTypedData, useWriteContract } from "wagmi";
import { useI18n } from "@/i18n/I18nProvider";
import type { AuthSession, StoredMembership } from "@/lib/authAccount";
import {
  ACTION_VALIDATOR_ABI,
  ACTION_VALIDATOR_TYPES,
  CONTRACT_ADDRESSES,
} from "@/lib/contracts";
import {
  encodeCountryCode,
  encodeRegionCode,
  encodeSubdivisionCode,
  resolveRegionCode,
} from "@/lib/geo";
import {
  DEMO_EXHIBITION_QR,
  DEMO_PRESS_ARTICLE_QR,
  parseScannedQr,
  type CulturalActionKind,
  type ParsedQrScan,
} from "@/lib/qrPayload";
import { activeChainId, ensureActiveChainInWallet } from "@/lib/wagmi";

export interface RecordedActivityItem {
  id: string;
  title: string;
  venueName: string;
  actionKind: CulturalActionKind;
  serviceId: number;
  locationLabel: string;
  mode: "onchain" | "poc_simulated";
  txHash?: string;
  ircDelta?: number;
  newsId?: string;
  timestamp: string;
}

interface QrScannerPanelProps {
  session: AuthSession;
  membership: StoredMembership;
  onActionRecorded: (item: RecordedActivityItem) => void;
}

export function QrScannerPanel({
  session,
  membership,
  onActionRecorded,
}: QrScannerPanelProps) {
  const { t } = useI18n();
  const { isConnected } = useAccount();
  const { signTypedDataAsync } = useSignTypedData();
  const { writeContractAsync } = useWriteContract();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanned, setScanned] = useState<ParsedQrScan | null>(null);
  const [validating, setValidating] = useState(false);
  const [validatedSuccess, setValidatedSuccess] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const handleDecodedString = useCallback(
    (raw: string) => {
      stopCamera();
      setCameraError(null);
      setValidatedSuccess(false);
      setValidationError(null);
      setScanned(parseScannedQr(raw));
    },
    [stopCamera],
  );

  const scanFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;

    if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: "dontInvert",
        });
        if (code && code.data) {
          handleDecodedString(code.data);
          return;
        }
      }
    }

    rafRef.current = requestAnimationFrame(scanFrame);
  }, [handleDecodedString]);

  const startCamera = async () => {
    setCameraError(null);
    setScanned(null);
    setValidatedSuccess(false);
    setValidationError(null);

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setCameraError(t("dapp.qr.scanner.cameraDenied"));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      // Attach stream once <video> mounts
      requestAnimationFrame(() => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        video
          .play()
          .then(() => {
            rafRef.current = requestAnimationFrame(scanFrame);
          })
          .catch(() => {
            setCameraError(t("dapp.qr.scanner.cameraDenied"));
            stopCamera();
          });
      });
    } catch {
      setCameraError(t("dapp.qr.scanner.cameraDenied"));
      stopCamera();
    }
  };

  const handleImageUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setCameraError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (code && code.data) {
          handleDecodedString(code.data);
        } else {
          setCameraError(t("dapp.qr.scanner.noQrInImage"));
        }
      };
      if (typeof reader.result === "string") {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleValidateScannedAction = async () => {
    if (!scanned?.action) return;
    setValidating(true);
    setValidationError(null);

    const action = scanned.action;
    const nowSec = Math.floor(Date.now() / 1000);
    const deadline = BigInt(nowSec + 300);
    const nonce = BigInt(nowSec * 1000 + Math.floor(Math.random() * 999));

    const request = {
      member: membership.memberAddress,
      cardId: BigInt(membership.cardId),
      serviceId: BigInt(action.serviceId),
      venue: action.venue,
      location: {
        countryCode: encodeCountryCode(action.location.countryCode),
        regionCode: encodeRegionCode(
          action.location.regionCode ??
            resolveRegionCode(
              action.location.countryCode,
              action.location.subdivisionCode,
            ),
        ),
        subdivisionCode: encodeSubdivisionCode(action.location.subdivisionCode),
      },
      nonce,
      deadline,
    };

    try {
      let txHash: string | undefined;
      let mode: "onchain" | "poc_simulated" = "poc_simulated";

      if (
        session.authMethod === "metamask" &&
        isConnected &&
        membership.mode === "onchain"
      ) {
        await ensureActiveChainInWallet();
        const signature = await signTypedDataAsync({
          domain: {
            name: "AlizeActionValidator",
            version: "1",
            chainId: activeChainId,
            verifyingContract: CONTRACT_ADDRESSES.ActionValidator,
          },
          types: ACTION_VALIDATOR_TYPES,
          primaryType: "AccessRequest",
          message: request,
        });

        txHash = await writeContractAsync({
          chainId: activeChainId,
          address: CONTRACT_ADDRESSES.ActionValidator,
          abi: ACTION_VALIDATOR_ABI,
          functionName: "validateAction",
          args: [request, signature],
        });
        mode = "onchain";
      }

      const item: RecordedActivityItem = {
        id: `act-${Date.now()}`,
        title: action.title,
        venueName: action.venueName,
        actionKind: action.actionKind,
        serviceId: action.serviceId,
        locationLabel: `${action.location.countryCode}-${action.location.subdivisionCode}`,
        mode,
        txHash,
        timestamp: new Date().toISOString(),
      };

      onActionRecorded(item);
      setValidatedSuccess(true);
    } catch (err) {
      setValidationError(
        err instanceof Error ? err.message : "Validation annulée.",
      );
    } finally {
      setValidating(false);
    }
  };

  const badgeLabel = (kind: CulturalActionKind) => {
    switch (kind) {
      case "EXHIBITION_VISIT":
        return t("dapp.qr.scanner.exhibitionBadge");
      case "PRESS_ARTICLE":
        return t("dapp.qr.scanner.pressBadge");
      case "CONFERENCE":
        return t("dapp.qr.scanner.conferenceBadge");
      default:
        return t("dapp.qr.scanner.otherBadge");
    }
  };

  return (
    <div className="space-y-4">
      {/* Hidden canvas for jsQR frame extraction & file input */}
      <canvas ref={canvasRef} className="hidden" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleImageUpload}
        className="hidden"
      />

      {/* Active Camera Viewfinder or Idle Scanner Card */}
      {!scanned && (
        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
          {cameraActive ? (
            <div className="relative aspect-[4/3] w-full bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              {/* Scanning reticle */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-44 w-44 rounded-2xl border-2 border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
              </div>
              <button
                type="button"
                onClick={stopCamera}
                className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-full bg-black/75 px-3.5 py-2 text-xs font-medium text-white backdrop-blur-sm transition hover:bg-black"
              >
                <CameraOff className="h-3.5 w-3.5" />
                <span>{t("dapp.qr.scanner.stopCamera")}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center px-5 py-7 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-900 dark:bg-neutral-800 dark:text-white">
                <ScanLine className="h-7 w-7" strokeWidth={1.8} />
              </div>
              <p className="mt-3 max-w-[260px] text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                {t("dapp.qr.scanner.pointingHint")}
              </p>

              <div className="mt-4 flex w-full flex-col gap-2">
                <button
                  type="button"
                  onClick={startCamera}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-black py-3 text-sm font-medium text-white transition hover:bg-neutral-800 active:scale-[0.99] dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                >
                  <Camera className="h-4 w-4" />
                  <span>{t("dapp.qr.scanner.startCamera")}</span>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-white py-2.5 text-xs font-medium text-neutral-700 transition hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <ImageUp className="h-4 w-4" />
                  <span>{t("dapp.qr.scanner.uploadImage")}</span>
                </button>
              </div>
            </div>
          )}

          {cameraError && (
            <div className="border-t border-neutral-100 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-800 dark:border-neutral-800 dark:bg-amber-950/40 dark:text-amber-300">
              {cameraError}
            </div>
          )}
        </div>
      )}

      {/* Scanned result card */}
      {scanned && (
        <div className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
          {scanned.kind === "cultural_action" && scanned.action && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                  {scanned.action.actionKind === "PRESS_ARTICLE" ? (
                    <Newspaper className="h-3 w-3" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  {badgeLabel(scanned.action.actionKind)}
                </span>
                <span className="text-[11px] text-neutral-400">
                  {scanned.action.location.countryCode}-
                  {scanned.action.location.subdivisionCode}
                </span>
              </div>

              <div>
                <h3 className="text-[15px] font-bold text-neutral-950 dark:text-white">
                  {scanned.action.title}
                </h3>
                <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                  {scanned.action.venueName}
                </p>
              </div>

              {scanned.action.url && (
                <a
                  href={scanned.action.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#00A4EB] hover:underline dark:text-[#14C0EB]"
                >
                  <span>{t("dapp.qr.scanner.openLink")}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}

              {validatedSuccess ? (
                <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-3 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{t("dapp.qr.scanner.validated")}</span>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={validating}
                  onClick={handleValidateScannedAction}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-black py-3 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-black"
                >
                  {validating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  <span>
                    {validating
                      ? t("dapp.qr.scanner.validating")
                      : t("dapp.qr.scanner.validateAction")}
                  </span>
                </button>
              )}

              {validationError && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {validationError}
                </p>
              )}
            </>
          )}

          {scanned.kind === "membership_card" && scanned.cardInfo && (
            <div className="space-y-1">
              <div className="text-sm font-bold text-neutral-950 dark:text-white">
                {t("dapp.qr.scanner.memberCardDetected", {
                  id: scanned.cardInfo.cardId,
                })}
              </div>
              <div className="font-mono text-xs text-neutral-500">
                {scanned.cardInfo.member}
              </div>
              {scanned.cardInfo.geo && (
                <div className="text-xs text-neutral-400">
                  {scanned.cardInfo.geo}
                </div>
              )}
            </div>
          )}

          {scanned.kind === "url" && scanned.url && (
            <div className="space-y-2">
              <div className="break-all text-xs text-neutral-700 dark:text-neutral-300">
                {scanned.url}
              </div>
              <a
                href={scanned.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-black px-4 py-2 text-xs font-medium text-white dark:bg-white dark:text-black"
              >
                <span>{t("dapp.qr.scanner.openLink")}</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}

          {scanned.kind === "text" && (
            <div className="break-words rounded-xl bg-neutral-50 p-3 text-xs text-neutral-700 dark:bg-neutral-950 dark:text-neutral-300">
              {scanned.raw}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setScanned(null);
              setValidatedSuccess(false);
              setValidationError(null);
            }}
            className="w-full rounded-xl border border-neutral-200 py-2.5 text-xs font-medium text-neutral-700 transition hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            {t("dapp.qr.scanner.scanAnother")}
          </button>
        </div>
      )}

      {/* Quick PoC demo scan buttons (Exhibition & Press Article) */}
      {!scanned && (
        <div className="rounded-2xl border border-dashed border-neutral-200 p-3.5 dark:border-neutral-800">
          <div className="text-[11px] font-medium text-neutral-400">
            {t("dapp.qr.scanner.demoTitle")}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                handleDecodedString(JSON.stringify(DEMO_EXHIBITION_QR))
              }
              className="rounded-xl bg-neutral-100 px-3 py-2 text-xs font-medium text-neutral-800 transition hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
            >
              {t("dapp.qr.scanner.demoExhibition")}
            </button>
            <button
              type="button"
              onClick={() =>
                handleDecodedString(JSON.stringify(DEMO_PRESS_ARTICLE_QR))
              }
              className="rounded-xl bg-neutral-100 px-3 py-2 text-xs font-medium text-neutral-800 transition hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
            >
              {t("dapp.qr.scanner.demoPress")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
