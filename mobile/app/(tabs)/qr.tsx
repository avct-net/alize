import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import * as Haptics from "expo-haptics";
import QRCode from "react-native-qrcode-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Check,
  ChevronDown,
  MapPin,
  RefreshCw,
  ShieldCheck,
} from "lucide-react-native";
import { TopAppBar } from "../../src/components/TopAppBar";
import { NativeQrScanner } from "../../src/components/qr/NativeQrScanner";
import { useAuth } from "../../src/context/AuthContext";
import { useDAppData } from "../../src/context/DAppDataContext";
import { useI18n } from "../../src/i18n/I18nProvider";
import { generateDynamicActionQr } from "../../src/lib/actionValidator";
import { getMemberTypeMeta } from "../../src/lib/memberTypes";
import {
  ACTION_SERVICE_OPTIONS,
  formatActionValidatorError,
} from "../../src/lib/qrPayload";
import { useTheme } from "../../src/theme/ThemeProvider";

type QrMode = "scan" | "static" | "dynamic";

function formatRemaining(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export default function QrScreen() {
  const { locale, t } = useI18n();
  const { colors } = useTheme();
  const { session, membership } = useAuth();
  const { recordActivity } = useDAppData();

  const [qrMode, setQrMode] = useState<QrMode>("scan");
  const [isTabFocused, setIsTabFocused] = useState(true);

  // Dynamic EIP-712 QR state
  const [selectedServiceId, setSelectedServiceId] = useState(1);
  const [servicePickerOpen, setServicePickerOpen] = useState(false);
  const [dynamicQrPayload, setDynamicQrPayload] = useState<string | null>(null);
  const [dynamicDeadline, setDynamicDeadline] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [signingDynamic, setSigningDynamic] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      setIsTabFocused(true);
      return () => {
        setIsTabFocused(false);
      };
    }, []),
  );

  // Live countdown for generated EIP-712 QR
  useEffect(() => {
    if (!dynamicDeadline) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      setSecondsLeft(
        Math.max(0, dynamicDeadline - Math.floor(Date.now() / 1000)),
      );
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [dynamicDeadline]);

  if (!session || !membership) return null;

  const typeMeta = getMemberTypeMeta(membership.memberType);
  const localizedTypeTitle = t(`memberTypes.${typeMeta.key}.title`);

  const staticQrPayload = JSON.stringify({
    protocol: "alize-chain",
    type: "membership-card",
    cardId: membership.cardId,
    member: membership.memberAddress,
    memberType: typeMeta.key,
    geo: `${membership.location.countryCode}-${membership.location.departmentCode || "NAT"}`,
  });

  const selectedService =
    ACTION_SERVICE_OPTIONS.find((s) => s.serviceId === selectedServiceId) ??
    ACTION_SERVICE_OPTIONS[0];

  const handleGenerateDynamicQr = async () => {
    setSignError(null);
    setSigningDynamic(true);
    try {
      const { payloadJson, deadline } = await generateDynamicActionQr({
        session,
        membership,
        serviceId: selectedServiceId,
        locale,
      });
      setDynamicQrPayload(payloadJson);
      setDynamicDeadline(deadline);
      Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
    } catch (err) {
      setSignError(formatActionValidatorError(err));
    } finally {
      setSigningDynamic(false);
    }
  };

  const segments: { key: QrMode; label: string }[] = [
    { key: "scan", label: t("dapp.qr.scanTab") },
    { key: "static", label: t("dapp.qr.staticTab") },
    { key: "dynamic", label: t("dapp.qr.dynamicTab") },
  ];

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar title={t("dapp.qr.title")} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* 3-tab segmented switcher */}
        <View
          style={[
            styles.segmentWrap,
            { backgroundColor: colors.cardMuted, borderColor: colors.border },
          ]}
        >
          {segments.map((seg) => {
            const active = qrMode === seg.key;
            return (
              <Pressable
                key={seg.key}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setQrMode(seg.key);
                }}
                style={[
                  styles.segmentBtn,
                  active && {
                    backgroundColor: colors.card,
                    shadowOpacity: 0.08,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.segmentLabel,
                    {
                      color: active ? colors.text : colors.textMuted,
                      fontWeight: active ? "700" : "500",
                    },
                  ]}
                  numberOfLines={1}
                >
                  {seg.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* MODE 1: NATIVE CAMERA SCANNER */}
        {qrMode === "scan" ? (
          <NativeQrScanner
            session={session}
            membership={membership}
            isScreenActive={isTabFocused && qrMode === "scan"}
            onActionRecorded={recordActivity}
          />
        ) : null}

        {/* MODE 2: MA CARTE (STATIC SBT QR) */}
        {qrMode === "static" ? (
          <View style={styles.cardStack}>
            <View style={styles.sbtHeaderCard}>
              <View style={styles.sbtTopRow}>
                <Text style={styles.sbtNumber}>
                  {t("dapp.account.cardNumber", { id: membership.cardId })}
                </Text>
                <View style={styles.sbtPill}>
                  <Text style={styles.sbtPillText}>{localizedTypeTitle}</Text>
                </View>
              </View>
              <Text style={styles.sbtName}>
                {membership.name}{" "}
                {membership.sigle ? (
                  <Text style={styles.sbtSigle}>{membership.sigle}</Text>
                ) : null}
              </Text>
              <View style={styles.sbtGeoRow}>
                <MapPin size={13} color="#14C0EB" />
                <Text style={styles.sbtGeo}>
                  {membership.location.communeName} (
                  {membership.location.countryCode}-
                  {membership.location.departmentCode || "NAT"})
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.qrCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <View style={styles.qrWhiteBox}>
                <QRCode
                  value={staticQrPayload}
                  size={212}
                  ecl="M"
                  backgroundColor="#FFFFFF"
                  color="#0A0A0A"
                />
              </View>
              <Text style={[styles.qrHint, { color: colors.textMuted }]}>
                {t("dapp.qr.staticHint")}
              </Text>
            </View>
          </View>
        ) : null}

        {/* MODE 3: DYNAMIC EIP-712 / ERC-1271 SIGNED QR */}
        {qrMode === "dynamic" ? (
          <View
            style={[
              styles.qrCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={styles.serviceField}>
              <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
                {t("dapp.qr.dynamicServiceLabel")}
              </Text>
              <Pressable
                onPress={() => setServicePickerOpen(true)}
                style={[
                  styles.serviceSelect,
                  {
                    backgroundColor: colors.cardMuted,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text
                  style={[styles.serviceSelectText, { color: colors.text }]}
                  numberOfLines={1}
                >
                  {locale === "fr"
                    ? selectedService.labelFr
                    : selectedService.labelEn}
                </Text>
                <ChevronDown size={17} color={colors.textMuted} />
              </Pressable>
            </View>

            {dynamicQrPayload ? (
              <View style={styles.dynamicQrWrap}>
                <View style={styles.qrWhiteBox}>
                  <QRCode
                    value={dynamicQrPayload}
                    size={212}
                    ecl="L"
                    backgroundColor="#FFFFFF"
                    color="#0A0A0A"
                  />
                </View>

                <View
                  style={[
                    styles.countdownPill,
                    {
                      backgroundColor:
                        secondsLeft > 0
                          ? "rgba(5, 150, 105, 0.12)"
                          : colors.dangerBg,
                    },
                  ]}
                >
                  <ShieldCheck
                    size={15}
                    color={secondsLeft > 0 ? "#059669" : colors.dangerText}
                  />
                  <Text
                    style={[
                      styles.countdownText,
                      {
                        color:
                          secondsLeft > 0 ? "#059669" : colors.dangerText,
                      },
                    ]}
                  >
                    {secondsLeft > 0 && dynamicDeadline
                      ? `${t("dapp.qr.validUntil", {
                          time: new Date(
                            dynamicDeadline * 1000,
                          ).toLocaleTimeString(
                            locale === "fr" ? "fr-FR" : "en-US",
                            { hour: "2-digit", minute: "2-digit" },
                          ),
                        })} (${formatRemaining(secondsLeft)})`
                      : t("dapp.qr.scanner.expiredNotice")}
                  </Text>
                </View>
              </View>
            ) : (
              <Text style={[styles.dynamicEmpty, { color: colors.textMuted }]}>
                {t("dapp.qr.dynamicHint")}
              </Text>
            )}

            <Pressable
              disabled={signingDynamic}
              onPress={handleGenerateDynamicQr}
              style={({ pressed }) => [
                styles.genBtn,
                {
                  backgroundColor: colors.primaryBg,
                  opacity: signingDynamic ? 0.6 : pressed ? 0.88 : 1,
                },
              ]}
            >
              {signingDynamic ? (
                <ActivityIndicator size="small" color={colors.primaryText} />
              ) : (
                <RefreshCw size={15} color={colors.primaryText} />
              )}
              <Text
                style={[styles.genBtnText, { color: colors.primaryText }]}
              >
                {dynamicQrPayload
                  ? t("dapp.qr.regenerateDynamic")
                  : t("dapp.qr.generateDynamic")}
              </Text>
            </Pressable>

            {signError ? (
              <Text style={[styles.errText, { color: colors.dangerText }]}>
                {signError}
              </Text>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      {/* Service Picker Modal */}
      <Modal
        visible={servicePickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setServicePickerOpen(false)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}
            onPress={() => setServicePickerOpen(false)}
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.background,
                borderTopColor: colors.border,
              },
            ]}
          >
            <View style={styles.sheetHandle} />
            <Text style={[styles.sheetTitle, { color: colors.text }]}>
              {t("dapp.qr.dynamicServiceLabel")}
            </Text>
            <ScrollView style={styles.sheetList}>
              {ACTION_SERVICE_OPTIONS.map((opt) => {
                const active = opt.serviceId === selectedServiceId;
                return (
                  <Pressable
                    key={opt.serviceId}
                    onPress={() => {
                      setSelectedServiceId(opt.serviceId);
                      setDynamicQrPayload(null);
                      setDynamicDeadline(null);
                      setServicePickerOpen(false);
                    }}
                    style={[
                      styles.sheetRow,
                      {
                        borderBottomColor: colors.border,
                        backgroundColor: active
                          ? colors.cardMuted
                          : "transparent",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.sheetRowText,
                        {
                          color: colors.text,
                          fontWeight: active ? "700" : "400",
                        },
                      ]}
                    >
                      {locale === "fr" ? opt.labelFr : opt.labelEn}
                    </Text>
                    {active ? (
                      <Check size={17} color={colors.accent} strokeWidth={2.5} />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
    gap: 16,
  },
  segmentWrap: {
    flexDirection: "row",
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
  },
  segmentLabel: { fontSize: 12.5 },
  cardStack: { gap: 14 },
  sbtHeaderCard: {
    backgroundColor: "#0A0A0A",
    borderRadius: 18,
    padding: 18,
    gap: 8,
  },
  sbtTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sbtNumber: { color: "#A3A3A3", fontSize: 12 },
  sbtPill: {
    backgroundColor: "rgba(255,255,255,0.14)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  sbtPillText: { color: "#FFFFFF", fontSize: 11, fontWeight: "600" },
  sbtName: { color: "#FFFFFF", fontSize: 20, fontWeight: "700" },
  sbtSigle: { color: "#A3A3A3", fontWeight: "400" },
  sbtGeoRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  sbtGeo: { color: "#D4D4D4", fontSize: 12.5 },
  qrCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    alignItems: "center",
    gap: 14,
  },
  qrWhiteBox: {
    backgroundColor: "#FFFFFF",
    padding: 14,
    borderRadius: 16,
  },
  qrHint: { fontSize: 12, textAlign: "center", lineHeight: 18 },
  serviceField: { width: "100%", gap: 6 },
  fieldLabel: { fontSize: 12, fontWeight: "600" },
  serviceSelect: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  serviceSelectText: { flex: 1, fontSize: 13, fontWeight: "500" },
  dynamicQrWrap: { alignItems: "center", gap: 12, width: "100%" },
  countdownPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  countdownText: { fontSize: 12, fontWeight: "600" },
  dynamicEmpty: {
    paddingVertical: 20,
    fontSize: 12.5,
    textAlign: "center",
    lineHeight: 19,
  },
  genBtn: {
    width: "100%",
    borderRadius: 13,
    paddingVertical: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  genBtnText: { fontSize: 13.5, fontWeight: "600" },
  errText: { fontSize: 12, textAlign: "center" },
  modalRoot: { flex: 1, justifyContent: "flex-end" },
  modalBackdrop: { ...StyleSheet.absoluteFill },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingTop: 10,
    paddingBottom: 32,
    maxHeight: "60%",
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#A3A3A3",
    alignSelf: "center",
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
    paddingBottom: 12,
    paddingHorizontal: 16,
  },
  sheetList: { paddingHorizontal: 16 },
  sheetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
  },
  sheetRowText: { flex: 1, fontSize: 14 },
});
