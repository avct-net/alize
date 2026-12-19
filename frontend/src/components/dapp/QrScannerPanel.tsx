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
  Lock,
  Newspaper,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Ticket,
} from "lucide-react";
import {
  encodeFunctionData,
  keccak256,
  toBytes,
  type Address,
  type Hex,
} from "viem";
import {
  useAccount,
  usePublicClient,
  useSignTypedData,
  useWriteContract,
} from "wagmi";
import { useI18n } from "@/i18n/I18nProvider";
import {
  deriveAASessionOwner,
  resolveRealSmartAccountAddress,
  sendSponsoredAlizeUserOp,
} from "@/lib/aaClient";
import type { AuthSession, StoredMembership } from "@/lib/authAccount";
import {
  AA_CONFIG,
  ACTION_VALIDATOR_ABI,
  ACTION_VALIDATOR_TYPES,
  CONTRACT_ADDRESSES,
  MEMBERSHIP_CARD_ABI,
} from "@/lib/contracts";
import {
  encodeCountryCode,
  encodeRegionCode,
  encodeSubdivisionCode,
  resolveRegionCode,
} from "@/lib/geo";
import {
  ACTION_SERVICE_OPTIONS,
  DEMO_EXHIBITION_QR,
  DEMO_PRESS_ARTICLE_QR,
  formatActionValidatorError,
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

function shortenHash(hash: string): string {
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`;
}

export function QrScannerPanel({
  session,
  membership,
  onActionRecorded,
}: QrScannerPanelProps) {
  const { locale, t } = useI18n();
  const { isConnected } = useAccount();
  const publicClient = usePublicClient({ chainId: activeChainId });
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
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [validatedTxHash, setValidatedTxHash] = useState<string | null>(null);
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
      setValidatedTxHash(null);
      setStatusMessage(null);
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
    setValidatedTxHash(null);
    setStatusMessage(null);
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

  /**
   * Submits `ActionValidator.validateAction(request, signature)` via:
   * - ERC-4337 sponsored UserOperation (0 gas) for AA accounts (email / Google / Apple)
   * - Direct MetaMask `writeContractAsync` for classic EOA accounts
   */
  const submitValidateActionOnChain = async (
    request: {
      member: Address;
      cardId: bigint;
      serviceId: bigint;
      venue: Address;
      location: {
        countryCode: Hex;
        regionCode: Hex;
        subdivisionCode: Hex;
      };
      nonce: bigint;
      deadline: bigint;
    },
    signature: Hex,
    newsId?: string,
  ): Promise<Hex> => {
    const trimmedNewsId = newsId?.trim();
    const newsKey = trimmedNewsId ? keccak256(toBytes(trimmedNewsId)) : null;

    if (session.authMethod === "metamask") {
      if (!isConnected) {
        throw new Error(
          "Connectez votre portefeuille MetaMask pour soumettre la transaction on-chain.",
        );
      }
      setStatusMessage("Envoi de la transaction sur Alize L1…");
      await ensureActiveChainInWallet();
      const txHash = newsKey
        ? await writeContractAsync({
            chainId: activeChainId,
            address: CONTRACT_ADDRESSES.ActionValidator,
            abi: ACTION_VALIDATOR_ABI,
            functionName: "validateNewsAction",
            args: [request, signature, newsKey],
          })
        : await writeContractAsync({
            chainId: activeChainId,
            address: CONTRACT_ADDRESSES.ActionValidator,
            abi: ACTION_VALIDATOR_ABI,
            functionName: "validateAction",
            args: [request, signature],
          });
      if (publicClient) {
        setStatusMessage("Attente de confirmation on-chain…");
        await publicClient.waitForTransactionReceipt({ hash: txHash });
      }
      return txHash;
    }

    // Account Abstraction (ERC-4337 v0.7) sponsored path (0 gas via AlizeVerifyingPaymaster)
    if (!AA_CONFIG.isConfigured || !publicClient) {
      throw new Error(
        "Infrastructure ERC-4337 non configurée : impossible d'envoyer validateAction on-chain.",
      );
    }

    const aaIdentifier = `${session.authMethod}:${session.email || session.address}`;
    setStatusMessage("Envoi ERC-4337 sponsorisé (0 gas)…");
    const callData = newsKey
      ? encodeFunctionData({
          abi: ACTION_VALIDATOR_ABI,
          functionName: "validateNewsAction",
          args: [request, signature, newsKey],
        })
      : encodeFunctionData({
          abi: ACTION_VALIDATOR_ABI,
          functionName: "validateAction",
          args: [request, signature],
        });
    const aaResult = await sendSponsoredAlizeUserOp({
      publicClient,
      chainId: activeChainId,
      identifier: aaIdentifier,
      target: CONTRACT_ADDRESSES.ActionValidator,
      data: callData,
      callGasLimit: 1_800_000n,
    });
    return aaResult.txHash;
  };

  /**
   * Flux A: Member scans a venue / exhibition / article / news / campaign action QR.
   * Signs the EIP-712 AccessRequest (ECDSA for MetaMask or ERC-1271 owner for AlizeSmartAccount)
   * and submits `ActionValidator.validateAction` on-chain.
   */
  const handleValidateScannedAction = async () => {
    if (!scanned?.action) return;
    setValidating(true);
    setValidationError(null);
    setValidatedTxHash(null);

    const action = scanned.action;
    const nowSec = Math.floor(Date.now() / 1000);
    const deadline = BigInt(nowSec + 300);
    const nonce = BigInt(nowSec * 1000 + Math.floor(Math.random() * 999));

    try {
      const aaIdentifier = `${session.authMethod}:${session.email || session.address}`;
      let memberAddress: Address = membership.memberAddress;

      // Resolve canonical on-chain Smart Account address for AA sessions
      if (
        session.authMethod !== "metamask" &&
        AA_CONFIG.isConfigured &&
        publicClient
      ) {
        const resolved = await resolveRealSmartAccountAddress(
          publicClient,
          aaIdentifier,
        );
        memberAddress = resolved.smartAccountAddress;
      }

      // Resolve real on-chain cardId when available so `ActionValidator` never rejects stale local cardId
      let cardId = BigInt(membership.cardId || "0");
      if (publicClient) {
        try {
          const onChainCardId = await publicClient.readContract({
            address: CONTRACT_ADDRESSES.MembershipCard,
            abi: MEMBERSHIP_CARD_ABI,
            functionName: "cardOf",
            args: [memberAddress],
          });
          if (onChainCardId > 0n) {
            cardId = onChainCardId;
          }
        } catch {
          // Keep stored cardId if read fails
        }
      }

      const request = {
        member: memberAddress,
        cardId,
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
          subdivisionCode: encodeSubdivisionCode(
            action.location.subdivisionCode,
          ),
        },
        nonce,
        deadline,
      };

      const domain = {
        name: "AlizeActionValidator",
        version: "1",
        chainId: activeChainId,
        verifyingContract: CONTRACT_ADDRESSES.ActionValidator,
      } as const;

      setStatusMessage("Signature EIP-712 de la preuve d'action…");
      let signature: Hex;
      if (session.authMethod === "metamask") {
        await ensureActiveChainInWallet();
        signature = await signTypedDataAsync({
          domain,
          types: ACTION_VALIDATOR_TYPES,
          primaryType: "AccessRequest",
          message: request,
        });
      } else {
        const owner = deriveAASessionOwner(aaIdentifier);
        signature = await owner.signTypedData({
          domain,
          types: ACTION_VALIDATOR_TYPES,
          primaryType: "AccessRequest",
          message: request,
        });
      }

      const txHash = await submitValidateActionOnChain(
        request,
        signature,
        action.newsId,
      );

      // Link verified on-chain QR scan to the news item's Sub-IRC (activates latent editorial multiplier)
      if (action.newsId) {
        fetch("/api/news/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            newsId: action.newsId,
            memberAddress,
            txHash,
          }),
        }).catch(() => {
          // Non-blocking: on-chain validation already succeeded
        });
      }

      const item: RecordedActivityItem = {
        id: `act-${Date.now()}`,
        title: action.title,
        venueName: action.venueName,
        actionKind: action.actionKind,
        serviceId: action.serviceId,
        locationLabel: `${action.location.countryCode}-${action.location.subdivisionCode}`,
        mode: "onchain",
        txHash,
        newsId: action.newsId,
        timestamp: new Date().toISOString(),
      };

      onActionRecorded(item);
      setValidatedTxHash(txHash);
      setValidatedSuccess(true);
    } catch (err) {
      setValidationError(formatActionValidatorError(err));
    } finally {
      setValidating(false);
      setStatusMessage(null);
    }
  };

  /**
   * Flux B: Venue / operator scans a member's dynamic EIP-712 signed QR code
   * and submits `ActionValidator.validateAction(request, signature)` directly on-chain.
   */
  const handleValidateSignedRequest = async () => {
    if (!scanned?.signedRequest) return;
    setValidating(true);
    setValidationError(null);
    setValidatedTxHash(null);

    const payload = scanned.signedRequest;
    try {
      const request = {
        member: payload.request.member,
        cardId: BigInt(payload.request.cardId),
        serviceId: BigInt(payload.request.serviceId),
        venue: payload.request.venue,
        location: {
          countryCode: payload.request.location.countryCode,
          regionCode: payload.request.location.regionCode,
          subdivisionCode: payload.request.location.subdivisionCode,
        },
        nonce: BigInt(payload.request.nonce),
        deadline: BigInt(payload.request.deadline),
      };

      const txHash = await submitValidateActionOnChain(
        request,
        payload.signature,
      );

      const svcId = Number(payload.request.serviceId) || 1;
      const svcOption = ACTION_SERVICE_OPTIONS.find(
        (s) => s.serviceId === svcId,
      );

      const item: RecordedActivityItem = {
        id: `act-op-${Date.now()}`,
        title:
          payload.meta?.serviceLabel ||
          (locale === "fr" ? svcOption?.labelFr : svcOption?.labelEn) ||
          `Validation QR #${payload.request.cardId}`,
        venueName: payload.meta?.memberName || payload.request.member,
        actionKind: svcOption?.actionKind ?? "OTHER",
        serviceId: svcId,
        locationLabel: payload.meta?.locationLabel || "On-chain",
        mode: "onchain",
        txHash,
        timestamp: new Date().toISOString(),
      };

      onActionRecorded(item);
      setValidatedTxHash(txHash);
      setValidatedSuccess(true);
    } catch (err) {
      setValidationError(formatActionValidatorError(err));
    } finally {
      setValidating(false);
      setStatusMessage(null);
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
      case "WORKSHOP":
        return t("dapp.qr.scanner.workshopBadge");
      case "CAMPAIGN_GAME":
        return t("dapp.qr.scanner.campaignGameBadge");
      default:
        return t("dapp.qr.scanner.otherBadge");
    }
  };

  const isSignedReqExpired =
    scanned?.kind === "signed_action_request" &&
    scanned.signedRequest &&
    Number(scanned.signedRequest.request.deadline) <
      Math.floor(Date.now() / 1000);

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
          {/* FLUX A: Venue / exhibition / article / news / campaign QR */}
          {scanned.kind === "cultural_action" && scanned.action && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                  {scanned.action.actionKind === "PRESS_ARTICLE" ? (
                    <Newspaper className="h-3 w-3" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  {badgeLabel(scanned.action.actionKind)} • #{scanned.action.serviceId}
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
                <div className="space-y-1 rounded-xl bg-emerald-50 px-3.5 py-3 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{t("dapp.qr.scanner.validated")}</span>
                  </div>
                  {validatedTxHash && (
                    <div className="font-mono text-[10px] font-normal text-emerald-700/80 dark:text-emerald-400/80">
                      {t("dapp.qr.scanner.txConfirmed", {
                        hash: shortenHash(validatedTxHash),
                      })}
                    </div>
                  )}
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
                      ? statusMessage || t("dapp.qr.scanner.validating")
                      : t("dapp.qr.scanner.validateAction")}
                  </span>
                </button>
              )}

              {validationError && (
                <p
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                >
                  {validationError}
                </p>
              )}
            </>
          )}

          {/* FLUX B: Operator scanning a member's signed EIP-712 dynamic QR */}
          {scanned.kind === "signed_action_request" &&
            scanned.signedRequest && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#00A4EB]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#00A4EB] dark:bg-[#14C0EB]/15 dark:text-[#14C0EB]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {t("dapp.qr.scanner.signedRequestBadge")}
                  </span>
                  <span className="text-[11px] text-neutral-400">
                    #{scanned.signedRequest.request.cardId} • Service #
                    {scanned.signedRequest.request.serviceId}
                  </span>
                </div>

                <div className="space-y-1">
                  <h3 className="text-[15px] font-bold text-neutral-950 dark:text-white">
                    {scanned.signedRequest.meta?.serviceLabel ||
                      t("dapp.qr.scanner.signedRequestTitle")}
                  </h3>
                  {scanned.signedRequest.meta?.memberName && (
                    <div className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {scanned.signedRequest.meta.memberName}
                    </div>
                  )}
                  <div className="break-all font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                    {scanned.signedRequest.request.member}
                  </div>
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    {t("dapp.qr.validUntil", {
                      time: new Date(
                        Number(scanned.signedRequest.request.deadline) * 1000,
                      ).toLocaleTimeString(locale === "fr" ? "fr-FR" : "en-US"),
                    })}
                  </div>
                </div>

                {isSignedReqExpired && !validatedSuccess && (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                    {t("dapp.qr.scanner.expiredNotice")}
                  </p>
                )}

                {validatedSuccess ? (
                  <div className="space-y-1 rounded-xl bg-emerald-50 px-3.5 py-3 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{t("dapp.qr.scanner.validated")}</span>
                    </div>
                    {validatedTxHash && (
                      <div className="font-mono text-[10px] font-normal text-emerald-700/80 dark:text-emerald-400/80">
                        {t("dapp.qr.scanner.txConfirmed", {
                          hash: shortenHash(validatedTxHash),
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={validating || Boolean(isSignedReqExpired)}
                    onClick={handleValidateSignedRequest}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-black py-3 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-black"
                  >
                    {validating ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4" />
                    )}
                    <span>
                      {validating
                        ? statusMessage || t("dapp.qr.scanner.validating")
                        : t("dapp.qr.scanner.validateSignedRequest")}
                    </span>
                  </button>
                )}

                {validationError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    {validationError}
                  </p>
                )}
              </>
            )}

          {scanned.kind === "campaign_coupon_series" && scanned.couponSeries && (() => {
            const cs = scanned.couponSeries;
            const parts = cs.split.split("/").map((v) => Number(v) || 0);
            const campaignPct = parts[0] || 80;
            const foundationPct = parts[1] || 10;
            const stakingPct = parts[2] || 10;
            return (
              <div className="space-y-3">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-neutral-100 px-2.5 py-1 text-[11px] font-bold text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                  <Ticket className="h-3.5 w-3.5 text-[#00A4EB]" />
                  <span>
                    Campagne #{cs.campaignId} • Série #{cs.seriesId}
                  </span>
                </div>
                <div>
                  <div className="text-sm font-bold text-neutral-950 dark:text-white">
                    Bon de soutien libre
                  </div>
                  <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                    De {cs.minEur} € à {cs.maxEur.toLocaleString("fr-FR")} € •
                    Répartition {cs.split}
                  </div>
                </div>
                <div className="space-y-1.5 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs dark:border-neutral-800 dark:bg-neutral-950">
                  <div className="flex h-2 overflow-hidden rounded-full gap-0.5">
                    <div
                      style={{ width: `${campaignPct}%` }}
                      className="bg-[#00A4EB]"
                    />
                    <div
                      style={{ width: `${foundationPct}%` }}
                      className="bg-neutral-600"
                    />
                    <div
                      style={{ width: `${stakingPct}%` }}
                      className="bg-emerald-600"
                    />
                  </div>
                  <div className="flex justify-between">
                    <span>{campaignPct} % Budget actions campagne</span>
                    <span className="font-semibold">EUR</span>
                  </div>
                  <div className="flex justify-between text-neutral-600 dark:text-neutral-400">
                    <span>{foundationPct} % Fondation Alize</span>
                    <span className="font-semibold">EUR</span>
                  </div>
                  <div className="flex justify-between text-neutral-600 dark:text-neutral-400">
                    <span>{stakingPct} % Staking ALZE (bloqué 321 j)</span>
                    <span className="font-semibold">ALZE</span>
                  </div>
                </div>
                <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                  Conformité utility token : ce bon de soutien ne distribue pas
                  d&apos;ALZE liquides à l&apos;acheteur ; la part de{" "}
                  {stakingPct} % est stakée 321 jours pour l&apos;écosystème.
                </p>
                <button
                  type="button"
                  disabled
                  className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-neutral-200 py-2.5 text-xs font-semibold text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Paiement en euros bientôt disponible</span>
                </button>
              </div>
            );
          })()}

          {scanned.kind === "membership_card" && scanned.cardInfo && (
            <div className="space-y-1">
              <div className="text-sm font-bold text-neutral-950 dark:text-white">
                {t("dapp.qr.scanner.memberCardDetected", {
                  id: scanned.cardInfo.cardId,
                })}
              </div>
              <div className="break-all font-mono text-xs text-neutral-500">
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
              setValidatedTxHash(null);
              setStatusMessage(null);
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
