import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
} from "expo-camera";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import {
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flashlight,
  FlashlightOff,
  Lock,
  Newspaper,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Ticket,
} from "lucide-react-native";
import { useI18n } from "../../i18n/I18nProvider";
import {
  submitFluxAAction,
  submitFluxBSignedRequest,
} from "../../lib/actionValidator";
import { recordNewsScan } from "../../lib/api";
import {
  ACTION_SERVICE_OPTIONS,
  DEMO_EXHIBITION_QR,
  DEMO_PRESS_ARTICLE_QR,
  formatActionValidatorError,
  parseScannedQr,
  type CulturalActionKind,
  type ParsedQrScan,
  type RecordedActivityItem,
} from "../../lib/qrPayload";
import type { AuthSession, StoredMembership } from "../../lib/types";
import { useTheme } from "../../theme/ThemeProvider";

interface NativeQrScannerProps {
  session: AuthSession;
  membership: StoredMembership;
  isScreenActive: boolean;
  onActionRecorded: (item: RecordedActivityItem) => void;
}

function shortenHash(hash: string): string {
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`;
}

export function NativeQrScanner({
  session,
  membership,
  isScreenActive,
  onActionRecorded,
}: NativeQrScannerProps) {
  const { locale, t } = useI18n();
  const { colors } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();

  const [cameraActive, setCameraActive] = useState(true);
  const [torchOn, setTorchOn] = useState(false);
  const [scanned, setScanned] = useState<ParsedQrScan | null>(null);

  const [validating, setValidating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [validatedTxHash, setValidatedTxHash] = useState<string | null>(null);
  const [validatedSuccess, setValidatedSuccess] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [copiedTx, setCopiedTx] = useState(false);
  const [couponPreviewEur, setCouponPreviewEur] = useState(25);

  const scanLockRef = useRef(false);

  // Release camera & torch cleanly when leaving tab/mode
  useEffect(() => {
    if (!isScreenActive) {
      setTorchOn(false);
    }
  }, [isScreenActive]);

  const resetForNextScan = useCallback(() => {
    scanLockRef.current = false;
    setScanned(null);
    setValidatedSuccess(false);
    setValidatedTxHash(null);
    setStatusMessage(null);
    setValidationError(null);
    setCopiedTx(false);
    setCameraActive(true);
  }, []);

  const handleDecodedString = useCallback((raw: string) => {
    if (scanLockRef.current) return;
    scanLockRef.current = true;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
      () => {},
    );
    setCameraActive(false);
    setTorchOn(false);
    setValidatedSuccess(false);
    setValidatedTxHash(null);
    setStatusMessage(null);
    setValidationError(null);
    setCopiedTx(false);
    setScanned(parseScannedQr(raw));
  }, []);

  const handleBarcodeScanned = useCallback(
    (result: BarcodeScanningResult) => {
      if (result?.data) {
        handleDecodedString(result.data);
      }
    },
    [handleDecodedString],
  );

  const badgeLabel = (kind: CulturalActionKind): string => {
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

  /** Flux A: member scans cultural-action QR */
  const handleValidateFluxA = async () => {
    if (!scanned?.action) return;
    setValidating(true);
    setValidationError(null);
    setValidatedTxHash(null);

    const action = scanned.action;
    try {
      const { txHash } = await submitFluxAAction({
        session,
        membership,
        action,
        onStatus: setStatusMessage,
      });

      if (action.newsId) {
        recordNewsScan({
          newsId: action.newsId,
          memberAddress: membership.memberAddress,
          txHash,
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
      Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
    } catch (err) {
      setValidationError(formatActionValidatorError(err));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
        () => {},
      );
    } finally {
      setValidating(false);
      setStatusMessage(null);
    }
  };

  /** Flux B: operator/venue scans member's dynamic EIP-712 QR */
  const handleValidateFluxB = async () => {
    if (!scanned?.signedRequest) return;
    setValidating(true);
    setValidationError(null);
    setValidatedTxHash(null);

    const payload = scanned.signedRequest;
    try {
      const { txHash } = await submitFluxBSignedRequest({
        session,
        payload,
        onStatus: setStatusMessage,
      });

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
      Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
    } catch (err) {
      setValidationError(formatActionValidatorError(err));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
        () => {},
      );
    } finally {
      setValidating(false);
      setStatusMessage(null);
    }
  };

  const handleCopyTx = async () => {
    if (!validatedTxHash) return;
    await Clipboard.setStringAsync(validatedTxHash);
    setCopiedTx(true);
    setTimeout(() => setCopiedTx(false), 2000);
  };

  const signedReqExpired = Boolean(
    scanned?.signedRequest &&
      Number(scanned.signedRequest.request.deadline) <=
        Math.floor(Date.now() / 1000),
  );

  const showLiveCamera =
    isScreenActive && cameraActive && !scanned && permission?.granted;

  return (
    <View style={styles.container}>
      {/* Camera viewport or permission card */}
      {!scanned ? (
        <View
          style={[
            styles.viewportCard,
            { backgroundColor: "#0A0A0A", borderColor: colors.border },
          ]}
        >
          {!permission ? (
            <View style={styles.centeredPane}>
              <ActivityIndicator size="small" color="#14C0EB" />
            </View>
          ) : !permission.granted ? (
            <View style={styles.centeredPane}>
              <Camera size={32} color="#14C0EB" strokeWidth={1.7} />
              <Text style={styles.permTitle}>
                {t("dapp.qr.scanner.startCamera")}
              </Text>
              <Text style={styles.permDesc}>
                {t("dapp.qr.scanner.pointingHint")}
              </Text>
              <Pressable
                onPress={() => void requestPermission()}
                style={({ pressed }) => [
                  styles.permBtn,
                  { opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Camera size={16} color="#0A0A0A" />
                <Text style={styles.permBtnText}>
                  {t("dapp.qr.scanner.startCamera")}
                </Text>
              </Pressable>
            </View>
          ) : showLiveCamera ? (
            <View style={styles.cameraWrap}>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                enableTorch={torchOn}
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={handleBarcodeScanned}
              />

              {/* Reticle overlay */}
              <View style={styles.overlayWrap} pointerEvents="none">
                <View style={styles.reticle}>
                  <View style={[styles.corner, styles.tl]} />
                  <View style={[styles.corner, styles.tr]} />
                  <View style={[styles.corner, styles.bl]} />
                  <View style={[styles.corner, styles.br]} />
                </View>
                <Text style={styles.pointingHint}>
                  {t("dapp.qr.scanner.pointingHint")}
                </Text>
              </View>

              {/* Top camera controls (Torch + Pause) */}
              <View style={styles.cameraControls}>
                <Pressable
                  onPress={() => setTorchOn((v) => !v)}
                  style={styles.camCtrlBtn}
                  hitSlop={8}
                >
                  {torchOn ? (
                    <FlashlightOff size={18} color="#14C0EB" />
                  ) : (
                    <Flashlight size={18} color="#FFFFFF" />
                  )}
                </Pressable>
                <Pressable
                  onPress={() => {
                    setTorchOn(false);
                    setCameraActive(false);
                  }}
                  style={styles.camCtrlBtn}
                  hitSlop={8}
                >
                  <CameraOff size={18} color="#FFFFFF" />
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.centeredPane}>
              <ScanLine size={30} color="#A3A3A3" />
              <Text style={styles.permDesc}>
                {t("dapp.qr.scanner.pointingHint")}
              </Text>
              <Pressable
                onPress={() => {
                  scanLockRef.current = false;
                  setCameraActive(true);
                }}
                style={styles.permBtn}
              >
                <Camera size={16} color="#0A0A0A" />
                <Text style={styles.permBtnText}>
                  {t("dapp.qr.scanner.startCamera")}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      ) : null}

      {/* Scanned QR Result Panel */}
      {scanned ? (
        <View
          style={[
            styles.resultCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          {/* FLUX A: Cultural Action QR */}
          {scanned.kind === "cultural_action" && scanned.action ? (
            <View style={styles.resultInner}>
              <View style={styles.badgeRow}>
                <View
                  style={[
                    styles.actionBadge,
                    { backgroundColor: colors.cardMuted },
                  ]}
                >
                  <Sparkles size={13} color={colors.accent} />
                  <Text
                    style={[styles.actionBadgeText, { color: colors.accent }]}
                  >
                    {badgeLabel(scanned.action.actionKind)}
                  </Text>
                </View>
                <Text style={[styles.serviceTag, { color: colors.textMuted }]}>
                  Service #{scanned.action.serviceId} •{" "}
                  {scanned.action.location.countryCode}-
                  {scanned.action.location.subdivisionCode}
                </Text>
              </View>

              <Text style={[styles.resultTitle, { color: colors.text }]}>
                {scanned.action.title}
              </Text>
              <Text style={[styles.resultSub, { color: colors.textMuted }]}>
                {scanned.action.venueName}
              </Text>

              {statusMessage ? (
                <View
                  style={[
                    styles.statusBox,
                    {
                      borderColor: colors.accent,
                      backgroundColor: colors.cardMuted,
                    },
                  ]}
                >
                  <ActivityIndicator size="small" color={colors.accent} />
                  <Text style={[styles.statusText, { color: colors.accent }]}>
                    {statusMessage}
                  </Text>
                </View>
              ) : null}

              {validationError ? (
                <View
                  style={[
                    styles.errorBox,
                    {
                      backgroundColor: colors.dangerBg,
                      borderColor: colors.dangerBorder,
                    },
                  ]}
                >
                  <Text
                    style={[styles.errorText, { color: colors.dangerText }]}
                  >
                    {validationError}
                  </Text>
                </View>
              ) : null}

              {validatedSuccess ? (
                <View style={styles.successBox}>
                  <View style={styles.successHeader}>
                    <CheckCircle2 size={18} color="#059669" />
                    <Text style={styles.successTitle}>
                      {t("dapp.qr.scanner.validated")}
                    </Text>
                  </View>
                  {validatedTxHash ? (
                    <Pressable
                      onPress={handleCopyTx}
                      style={styles.txHashRow}
                    >
                      <Text style={styles.txHashText}>
                        {t("dapp.qr.scanner.txConfirmed", {
                          hash: shortenHash(validatedTxHash),
                        })}
                      </Text>
                      {copiedTx ? (
                        <Check size={14} color="#059669" />
                      ) : (
                        <Copy size={14} color="#047857" />
                      )}
                    </Pressable>
                  ) : null}
                </View>
              ) : (
                <Pressable
                  disabled={validating}
                  onPress={handleValidateFluxA}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    {
                      backgroundColor: colors.primaryBg,
                      opacity: validating ? 0.6 : pressed ? 0.88 : 1,
                    },
                  ]}
                >
                  {validating ? (
                    <ActivityIndicator size="small" color={colors.primaryText} />
                  ) : (
                    <ShieldCheck size={17} color={colors.primaryText} />
                  )}
                  <Text
                    style={[
                      styles.primaryBtnText,
                      { color: colors.primaryText },
                    ]}
                  >
                    {validating
                      ? t("dapp.qr.scanner.validating")
                      : t("dapp.qr.scanner.validateAction")}
                  </Text>
                </Pressable>
              )}

              {scanned.action.url ? (
                <Pressable
                  onPress={() => void Linking.openURL(scanned.action!.url!)}
                  style={[
                    styles.secondaryBtn,
                    { borderColor: colors.border },
                  ]}
                >
                  <ExternalLink size={15} color={colors.accent} />
                  <Text
                    style={[styles.secondaryBtnText, { color: colors.accent }]}
                  >
                    {t("dapp.qr.scanner.openLink")}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* FLUX B: Signed EIP-712 Dynamic Request QR */}
          {scanned.kind === "signed_action_request" && scanned.signedRequest ? (
            <View style={styles.resultInner}>
              <View style={styles.badgeRow}>
                <View
                  style={[
                    styles.actionBadge,
                    { backgroundColor: colors.cardMuted },
                  ]}
                >
                  <ShieldCheck size={13} color={colors.accent} />
                  <Text
                    style={[styles.actionBadgeText, { color: colors.accent }]}
                  >
                    {t("dapp.qr.scanner.signedRequestBadge")}
                  </Text>
                </View>
                <Text style={[styles.serviceTag, { color: colors.textMuted }]}>
                  #{scanned.signedRequest.request.cardId} • Service #
                  {scanned.signedRequest.request.serviceId}
                </Text>
              </View>

              <Text style={[styles.resultTitle, { color: colors.text }]}>
                {scanned.signedRequest.meta?.serviceLabel ||
                  t("dapp.qr.scanner.signedRequestTitle")}
              </Text>
              <Text style={[styles.resultSub, { color: colors.textMuted }]}>
                {scanned.signedRequest.meta?.memberName ||
                  shortenHash(scanned.signedRequest.request.member)}
                {scanned.signedRequest.meta?.locationLabel
                  ? ` • ${scanned.signedRequest.meta.locationLabel}`
                  : ""}
              </Text>

              {signedReqExpired ? (
                <View
                  style={[
                    styles.errorBox,
                    {
                      backgroundColor: colors.warningBg,
                      borderColor: colors.warningBorder,
                    },
                  ]}
                >
                  <Text
                    style={[styles.errorText, { color: colors.warningText }]}
                  >
                    {t("dapp.qr.scanner.expiredNotice")}
                  </Text>
                </View>
              ) : null}

              {statusMessage ? (
                <View
                  style={[
                    styles.statusBox,
                    {
                      borderColor: colors.accent,
                      backgroundColor: colors.cardMuted,
                    },
                  ]}
                >
                  <ActivityIndicator size="small" color={colors.accent} />
                  <Text style={[styles.statusText, { color: colors.accent }]}>
                    {statusMessage}
                  </Text>
                </View>
              ) : null}

              {validationError ? (
                <View
                  style={[
                    styles.errorBox,
                    {
                      backgroundColor: colors.dangerBg,
                      borderColor: colors.dangerBorder,
                    },
                  ]}
                >
                  <Text
                    style={[styles.errorText, { color: colors.dangerText }]}
                  >
                    {validationError}
                  </Text>
                </View>
              ) : null}

              {validatedSuccess ? (
                <View style={styles.successBox}>
                  <View style={styles.successHeader}>
                    <CheckCircle2 size={18} color="#059669" />
                    <Text style={styles.successTitle}>
                      {t("dapp.qr.scanner.validated")}
                    </Text>
                  </View>
                  {validatedTxHash ? (
                    <Pressable onPress={handleCopyTx} style={styles.txHashRow}>
                      <Text style={styles.txHashText}>
                        {t("dapp.qr.scanner.txConfirmed", {
                          hash: shortenHash(validatedTxHash),
                        })}
                      </Text>
                      {copiedTx ? (
                        <Check size={14} color="#059669" />
                      ) : (
                        <Copy size={14} color="#047857" />
                      )}
                    </Pressable>
                  ) : null}
                </View>
              ) : (
                <Pressable
                  disabled={validating || signedReqExpired}
                  onPress={handleValidateFluxB}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    {
                      backgroundColor: signedReqExpired
                        ? colors.disabledBg
                        : colors.primaryBg,
                      opacity: validating ? 0.6 : pressed ? 0.88 : 1,
                    },
                  ]}
                >
                  {validating ? (
                    <ActivityIndicator size="small" color={colors.primaryText} />
                  ) : (
                    <ShieldCheck size={17} color={colors.primaryText} />
                  )}
                  <Text
                    style={[
                      styles.primaryBtnText,
                      {
                        color: signedReqExpired
                          ? colors.disabledText
                          : colors.primaryText,
                      },
                    ]}
                  >
                    {validating
                      ? t("dapp.qr.scanner.validating")
                      : t("dapp.qr.scanner.validateSignedRequest")}
                  </Text>
                </Pressable>
              )}
            </View>
          ) : null}

          {/* Campaign Support Coupon Series QR (preview card; EUR payment disabled until fiat gateway is active) */}
          {scanned.kind === "campaign_coupon_series" && scanned.couponSeries ? (
            (() => {
              const cs = scanned.couponSeries;
              const splitParts = cs.split.split("/").map((v) => Number(v) || 0);
              const campaignPct = splitParts[0] || 80;
              const foundationPct = splitParts[1] || 10;
              const stakingPct = splitParts[2] || 10;
              const presets = [10, 25, 50, 100].filter(
                (amt) => amt >= cs.minEur && amt <= cs.maxEur,
              );
              const selectedEur = Math.min(
                cs.maxEur,
                Math.max(cs.minEur, couponPreviewEur),
              );
              const fmtEur = (n: number) =>
                Number.isInteger(n) ? `${n} €` : `${n.toFixed(2)} €`;

              return (
                <View style={styles.resultInner}>
                  <View style={styles.badgeRow}>
                    <View
                      style={[
                        styles.couponBadge,
                        { backgroundColor: colors.cardMuted },
                      ]}
                    >
                      <Ticket size={13} color={colors.accent} />
                      <Text
                        style={[styles.couponBadgeText, { color: colors.text }]}
                      >
                        Campagne #{cs.campaignId} • Série #{cs.seriesId}
                      </Text>
                    </View>
                  </View>

                  <Text style={[styles.resultTitle, { color: colors.text }]}>
                    Bon de soutien libre
                  </Text>
                  <Text style={[styles.resultSub, { color: colors.textMuted }]}>
                    Montant libre de {cs.minEur} € à{" "}
                    {cs.maxEur.toLocaleString("fr-FR")} € • Répartition{" "}
                    {cs.split}
                  </Text>

                  {presets.length > 0 ? (
                    <View style={styles.couponPresetRow}>
                      {presets.map((amt) => {
                        const active = selectedEur === amt;
                        return (
                          <Pressable
                            key={amt}
                            onPress={() => setCouponPreviewEur(amt)}
                            style={[
                              styles.couponPresetChip,
                              {
                                backgroundColor: active
                                  ? colors.primaryBg
                                  : colors.cardMuted,
                                borderColor: active
                                  ? colors.primaryBg
                                  : colors.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.couponPresetText,
                                {
                                  color: active
                                    ? colors.primaryText
                                    : colors.text,
                                },
                              ]}
                            >
                              {amt} €
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}

                  <View
                    style={[
                      styles.couponSplitCard,
                      {
                        backgroundColor: colors.cardMuted,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.couponBar}>
                      <View
                        style={[
                          styles.couponBarSeg,
                          { flex: campaignPct, backgroundColor: "#00A4EB" },
                        ]}
                      />
                      <View
                        style={[
                          styles.couponBarSeg,
                          { flex: foundationPct, backgroundColor: "#525252" },
                        ]}
                      />
                      <View
                        style={[
                          styles.couponBarSeg,
                          { flex: stakingPct, backgroundColor: "#059669" },
                        ]}
                      />
                    </View>
                    <View style={styles.couponSplitRow}>
                      <Text
                        style={[styles.couponSplitLabel, { color: colors.text }]}
                      >
                        {campaignPct} % Budget actions campagne
                      </Text>
                      <Text
                        style={[styles.couponSplitVal, { color: colors.text }]}
                      >
                        {fmtEur((selectedEur * campaignPct) / 100)}
                      </Text>
                    </View>
                    <View style={styles.couponSplitRow}>
                      <Text
                        style={[
                          styles.couponSplitLabel,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {foundationPct} % Fondation Alize
                      </Text>
                      <Text
                        style={[
                          styles.couponSplitVal,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {fmtEur((selectedEur * foundationPct) / 100)}
                      </Text>
                    </View>
                    <View style={styles.couponSplitRow}>
                      <Text
                        style={[
                          styles.couponSplitLabel,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {stakingPct} % Staking ALZE (bloqué 321 j)
                      </Text>
                      <Text
                        style={[
                          styles.couponSplitVal,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {fmtEur((selectedEur * stakingPct) / 100)}
                      </Text>
                    </View>
                  </View>

                  <Text
                    style={[styles.couponNotice, { color: colors.textMuted }]}
                  >
                    Conformité utility token : ce bon de soutien ne distribue
                    pas d&apos;ALZE liquides à l&apos;acheteur ; la part de{" "}
                    {stakingPct} % est stakée 321 jours au profit de
                    l&apos;écosystème culturel.
                  </Text>

                  <Pressable
                    disabled
                    style={[
                      styles.primaryBtn,
                      {
                        backgroundColor: colors.disabledBg,
                        opacity: 0.78,
                      },
                    ]}
                  >
                    <Lock size={15} color={colors.disabledText} />
                    <Text
                      style={[
                        styles.primaryBtnText,
                        { color: colors.disabledText },
                      ]}
                    >
                      Soutenir ({fmtEur(selectedEur)}) — Paiement € bientôt
                      disponible
                    </Text>
                  </Pressable>
                </View>
              );
            })()
          ) : null}

          {/* Static Membership Card QR */}
          {scanned.kind === "membership_card" && scanned.cardInfo ? (
            <View style={styles.resultInner}>
              <Text style={[styles.resultTitle, { color: colors.text }]}>
                {t("dapp.qr.scanner.memberCardDetected", {
                  id: scanned.cardInfo.cardId,
                })}
              </Text>
              <Text style={[styles.resultSub, { color: colors.textMuted }]}>
                {scanned.cardInfo.memberType || "Member"}{" "}
                {scanned.cardInfo.geo ? `• ${scanned.cardInfo.geo}` : ""}
              </Text>
              <Text style={[styles.monoLine, { color: colors.textSecondary }]}>
                {scanned.cardInfo.member}
              </Text>
            </View>
          ) : null}

          {/* Plain URL */}
          {scanned.kind === "url" && scanned.url ? (
            <View style={styles.resultInner}>
              <Text
                style={[styles.resultTitle, { color: colors.text }]}
                numberOfLines={2}
              >
                {scanned.url}
              </Text>
              <Pressable
                onPress={() => void Linking.openURL(scanned.url!)}
                style={[styles.primaryBtn, { backgroundColor: colors.primaryBg }]}
              >
                <ExternalLink size={16} color={colors.primaryText} />
                <Text
                  style={[styles.primaryBtnText, { color: colors.primaryText }]}
                >
                  {t("dapp.qr.scanner.openLink")}
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* Raw Text */}
          {scanned.kind === "text" ? (
            <View style={styles.resultInner}>
              <Text style={[styles.resultTitle, { color: colors.text }]}>
                QR Code
              </Text>
              <Text style={[styles.resultSub, { color: colors.textSecondary }]}>
                {scanned.raw}
              </Text>
            </View>
          ) : null}

          <Pressable
            onPress={resetForNextScan}
            style={({ pressed }) => [
              styles.rescanBtn,
              {
                borderColor: colors.border,
                backgroundColor: colors.cardMuted,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <ScanLine size={15} color={colors.text} />
            <Text style={[styles.rescanText, { color: colors.text }]}>
              {t("dapp.qr.scanner.scanAnother")}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* Quick PoC demo test triggers */}
      <View
        style={[
          styles.demoBox,
          { backgroundColor: colors.cardMuted, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.demoLabel, { color: colors.textMuted }]}>
          {t("dapp.qr.scanner.demoTitle")}
        </Text>
        <View style={styles.demoRow}>
          <Pressable
            onPress={() => {
              scanLockRef.current = false;
              handleDecodedString(JSON.stringify(DEMO_EXHIBITION_QR));
            }}
            style={({ pressed }) => [
              styles.demoBtn,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Sparkles size={14} color={colors.accent} />
            <Text
              style={[styles.demoBtnText, { color: colors.text }]}
              numberOfLines={1}
            >
              {t("dapp.qr.scanner.demoExhibition")}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              scanLockRef.current = false;
              handleDecodedString(JSON.stringify(DEMO_PRESS_ARTICLE_QR));
            }}
            style={({ pressed }) => [
              styles.demoBtn,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Newspaper size={14} color={colors.accent} />
            <Text
              style={[styles.demoBtnText, { color: colors.text }]}
              numberOfLines={1}
            >
              {t("dapp.qr.scanner.demoPress")}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 14 },
  viewportCard: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: 22,
    borderWidth: 1,
    overflow: "hidden",
  },
  cameraWrap: {
    flex: 1,
    position: "relative",
  },
  overlayWrap: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  reticle: {
    width: 210,
    height: 210,
    position: "relative",
  },
  corner: {
    position: "absolute",
    width: 28,
    height: 28,
    borderColor: "#14C0EB",
  },
  tl: { top: 0, left: 0, borderTopWidth: 3.5, borderLeftWidth: 3.5, borderTopLeftRadius: 10 },
  tr: { top: 0, right: 0, borderTopWidth: 3.5, borderRightWidth: 3.5, borderTopRightRadius: 10 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 3.5, borderLeftWidth: 3.5, borderBottomLeftRadius: 10 },
  br: { bottom: 0, right: 0, borderBottomWidth: 3.5, borderRightWidth: 3.5, borderBottomRightRadius: 10 },
  pointingHint: {
    position: "absolute",
    bottom: 18,
    left: 20,
    right: 20,
    textAlign: "center",
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "500",
    backgroundColor: "rgba(0,0,0,0.55)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    overflow: "hidden",
  },
  cameraControls: {
    position: "absolute",
    top: 12,
    right: 12,
    flexDirection: "row",
    gap: 8,
  },
  camCtrlBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  centeredPane: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 10,
  },
  permTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  permDesc: {
    color: "#A3A3A3",
    fontSize: 12.5,
    textAlign: "center",
    lineHeight: 18,
  },
  permBtn: {
    marginTop: 6,
    backgroundColor: "#14C0EB",
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  permBtnText: {
    color: "#0A0A0A",
    fontSize: 13.5,
    fontWeight: "700",
  },
  resultCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  resultInner: { gap: 10 },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 6,
  },
  actionBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  actionBadgeText: { fontSize: 11.5, fontWeight: "700" },
  serviceTag: { fontSize: 11.5, fontWeight: "500" },
  resultTitle: { fontSize: 16, fontWeight: "700", lineHeight: 22 },
  resultSub: { fontSize: 13, lineHeight: 18 },
  monoLine: { fontSize: 11.5, fontFamily: "Courier" },
  statusBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
  },
  statusText: { flex: 1, fontSize: 12, fontWeight: "600" },
  errorBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
  },
  errorText: { fontSize: 12, lineHeight: 17 },
  successBox: {
    backgroundColor: "rgba(5, 150, 105, 0.12)",
    borderColor: "rgba(5, 150, 105, 0.35)",
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 6,
  },
  successHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  successTitle: {
    flex: 1,
    color: "#059669",
    fontSize: 13,
    fontWeight: "700",
  },
  txHashRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    paddingTop: 2,
  },
  txHashText: {
    color: "#047857",
    fontSize: 11.5,
    fontFamily: "Courier",
  },
  primaryBtn: {
    borderRadius: 13,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryBtnText: { fontSize: 14, fontWeight: "600" },
  secondaryBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  secondaryBtnText: { fontSize: 13, fontWeight: "600" },
  rescanBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  rescanText: { fontSize: 13, fontWeight: "600" },
  demoBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 9,
  },
  demoLabel: { fontSize: 11.5, fontWeight: "600" },
  demoRow: { flexDirection: "row", gap: 8 },
  demoBtn: {
    flex: 1,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  demoBtnText: { fontSize: 12, fontWeight: "600", flexShrink: 1 },
  couponPresetRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 4,
  },
  couponPresetChip: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
  },
  couponPresetText: {
    fontSize: 13,
    fontWeight: "700",
  },
  couponSplitCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 7,
  },
  couponBar: {
    flexDirection: "row",
    height: 7,
    borderRadius: 999,
    overflow: "hidden",
    gap: 2,
    marginBottom: 2,
  },
  couponBarSeg: {
    height: "100%",
  },
  couponSplitRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  couponSplitLabel: {
    fontSize: 12,
  },
  couponSplitVal: {
    fontSize: 12,
    fontWeight: "700",
  },
  couponNotice: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  couponBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  couponBadgeText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
});
