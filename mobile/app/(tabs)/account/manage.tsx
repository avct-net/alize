import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import QRCode from "react-native-qrcode-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import { Check, Copy, LogOut, QrCode } from "lucide-react-native";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useAuth } from "../../../src/context/AuthContext";
import { useOnboarding } from "../../../src/context/OnboardingContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import { getMemberTypeMeta } from "../../../src/lib/memberTypes";
import { useTheme } from "../../../src/theme/ThemeProvider";

function shortenAddress(addr: string): string {
  return `${addr.slice(0, 8)}…${addr.slice(-6)}`;
}

export default function AccountManageScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { session, membership, clearMembershipForCurrentSession, signOut } =
    useAuth();
  const { resetOnboarding } = useOnboarding();

  const [showQr, setShowQr] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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

  const handleCopy = async (key: string, value: string) => {
    await Clipboard.setStringAsync(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleNewOnboarding = async () => {
    await clearMembershipForCurrentSession();
    resetOnboarding();
    router.replace("/(onboarding)/country");
  };

  const handleSignOut = async () => {
    await signOut();
    resetOnboarding();
    router.replace("/(auth)/login");
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar
        title={t("dapp.account.manageAccount")}
        onBack={() => router.back()}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Black SBT Member Card with integrated QR toggle */}
        <View style={styles.sbtCard}>
          <View style={styles.sbtTopRow}>
            <Text style={styles.sbtNum}>
              {t("dapp.account.cardNumber", { id: membership.cardId })}
            </Text>
            <View style={styles.sbtPill}>
              <Text style={styles.sbtPillText}>{localizedTypeTitle}</Text>
            </View>
          </View>
          <View style={styles.sbtBottomRow}>
            <View style={styles.sbtInfo}>
              <Text style={styles.sbtName} numberOfLines={1}>
                {membership.name}{" "}
                {membership.sigle ? (
                  <Text style={styles.sbtSigle}>{membership.sigle}</Text>
                ) : null}
              </Text>
              <Text style={styles.sbtGeo}>
                {membership.location.communeName} (
                {membership.location.countryCode}-
                {membership.location.departmentCode || "NAT"})
              </Text>
            </View>
            <Pressable
              onPress={() => setShowQr((v) => !v)}
              style={[
                styles.qrToggleBtn,
                { backgroundColor: showQr ? "#FFFFFF" : "rgba(255,255,255,0.12)" },
              ]}
            >
              <QrCode size={20} color={showQr ? "#0A0A0A" : "#FFFFFF"} />
            </Pressable>
          </View>
        </View>

        {showQr ? (
          <View style={styles.qrSection}>
            <View
              style={[
                styles.qrCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <View style={styles.qrWhiteBox}>
                <QRCode
                  value={staticQrPayload}
                  size={216}
                  ecl="M"
                  backgroundColor="#FFFFFF"
                  color="#0A0A0A"
                />
              </View>
              <Text style={[styles.qrHint, { color: colors.textMuted }]}>
                {t("dapp.qr.staticHint")}
              </Text>
            </View>

            <Pressable
              onPress={() => setShowQr(false)}
              style={[styles.primaryBtn, { backgroundColor: colors.primaryBg }]}
            >
              <Text
                style={[styles.primaryBtnText, { color: colors.primaryText }]}
              >
                {t("common.back")}
              </Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View
              style={[
                styles.detailsCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <View style={styles.row}>
                <Text style={[styles.keyText, { color: colors.textMuted }]}>
                  {t("dapp.account.accountType")}
                </Text>
                <Text style={[styles.valText, { color: colors.text }]}>
                  {t("dapp.account.aaLabel")}
                </Text>
              </View>

              {session.email ? (
                <View style={styles.row}>
                  <Text style={[styles.keyText, { color: colors.textMuted }]}>
                    Email
                  </Text>
                  <Text
                    style={[styles.valText, { color: colors.text }]}
                    numberOfLines={1}
                  >
                    {session.email}
                  </Text>
                </View>
              ) : null}

              <Pressable
                onPress={() =>
                  void handleCopy("member", membership.memberAddress)
                }
                style={styles.row}
              >
                <Text style={[styles.keyText, { color: colors.textMuted }]}>
                  {t("dapp.account.walletAddress")}
                </Text>
                <View style={styles.copyRow}>
                  <Text style={[styles.monoVal, { color: colors.text }]}>
                    {shortenAddress(membership.memberAddress)}
                  </Text>
                  {copiedKey === "member" ? (
                    <Check size={14} color="#059669" />
                  ) : (
                    <Copy size={14} color={colors.textMuted} />
                  )}
                </View>
              </Pressable>

              <Pressable
                onPress={() =>
                  void handleCopy("vault", membership.walletAddress)
                }
                style={styles.row}
              >
                <Text style={[styles.keyText, { color: colors.textMuted }]}>
                  {t("dapp.account.vaultAddress")}
                </Text>
                <View style={styles.copyRow}>
                  <Text style={[styles.monoVal, { color: colors.text }]}>
                    {shortenAddress(membership.walletAddress)}
                  </Text>
                  {copiedKey === "vault" ? (
                    <Check size={14} color="#059669" />
                  ) : (
                    <Copy size={14} color={colors.textMuted} />
                  )}
                </View>
              </Pressable>

              <View style={styles.row}>
                <Text style={[styles.keyText, { color: colors.textMuted }]}>
                  {t("dapp.account.territory")}
                </Text>
                <Text style={[styles.valText, { color: colors.text }]}>
                  {membership.location.postalCode}{" "}
                  {membership.location.communeName}
                </Text>
              </View>
            </View>

            <View style={styles.actions}>
              <Pressable
                onPress={handleNewOnboarding}
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
                  {t("dapp.account.newOnboarding")}
                </Text>
              </Pressable>

              <Pressable
                onPress={handleSignOut}
                style={[
                  styles.signOutBtn,
                  {
                    backgroundColor: colors.dangerBg,
                    borderColor: colors.dangerBorder,
                  },
                ]}
              >
                <LogOut size={16} color={colors.dangerText} />
                <Text
                  style={[styles.signOutText, { color: colors.dangerText }]}
                >
                  {t("dapp.account.signOut")}
                </Text>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 20, gap: 16 },
  sbtCard: {
    backgroundColor: "#0A0A0A",
    borderRadius: 20,
    padding: 18,
    gap: 12,
  },
  sbtTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  sbtNum: { color: "#A3A3A3", fontSize: 12 },
  sbtPill: {
    backgroundColor: "rgba(255,255,255,0.14)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  sbtPillText: { color: "#FFFFFF", fontSize: 11, fontWeight: "600" },
  sbtBottomRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 12,
  },
  sbtInfo: { flex: 1, minWidth: 0 },
  sbtName: { color: "#FFFFFF", fontSize: 20, fontWeight: "700" },
  sbtSigle: { color: "#A3A3A3", fontWeight: "400" },
  sbtGeo: { color: "#D4D4D4", fontSize: 12, marginTop: 4 },
  qrToggleBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  qrSection: { gap: 14 },
  qrCard: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 22,
    alignItems: "center",
    gap: 12,
  },
  qrWhiteBox: {
    backgroundColor: "#FFFFFF",
    padding: 14,
    borderRadius: 16,
  },
  qrHint: { fontSize: 12, textAlign: "center", lineHeight: 18 },
  primaryBtn: {
    borderRadius: 13,
    paddingVertical: 14,
    alignItems: "center",
  },
  primaryBtnText: { fontSize: 15, fontWeight: "600" },
  detailsCard: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 13,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
  keyText: { fontSize: 13 },
  valText: { fontSize: 13, fontWeight: "600", flexShrink: 1, textAlign: "right" },
  copyRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  monoVal: { fontSize: 12, fontFamily: "Courier" },
  actions: { gap: 10 },
  secondaryBtn: {
    borderWidth: 1,
    borderRadius: 13,
    paddingVertical: 13,
    alignItems: "center",
  },
  secondaryBtnText: { fontSize: 14, fontWeight: "600" },
  signOutBtn: {
    borderWidth: 1,
    borderRadius: 13,
    paddingVertical: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  signOutText: { fontSize: 14, fontWeight: "600" },
});
