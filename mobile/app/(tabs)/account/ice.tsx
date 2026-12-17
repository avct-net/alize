import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { TrendingUp } from "lucide-react-native";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useAuth } from "../../../src/context/AuthContext";
import { useDAppData } from "../../../src/context/DAppDataContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import { useTheme } from "../../../src/theme/ThemeProvider";

export default function AccountIceScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { membership } = useAuth();
  const { icePercent, scannedActivities } = useDAppData();

  if (!membership) return null;

  const activityBoost = Math.min(25, scannedActivities.length * 4);
  const supportBoost = membership.boostBeneficiaryName ? 8 : 0;

  const pillars = [
    {
      label: t("dapp.account.sections.icePillarFinancial"),
      weight: 25,
      score: 50,
    },
    {
      label: t("dapp.account.sections.icePillarSupport"),
      weight: 25,
      score: Math.min(100, 50 + supportBoost),
    },
    {
      label: t("dapp.account.sections.icePillarParticipation"),
      weight: 30,
      score: Math.min(100, 50 + activityBoost),
    },
    {
      label: t("dapp.account.sections.icePillarReliability"),
      weight: 20,
      score: 50,
    },
  ];

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar
        title={t("dapp.account.menu.iceTitle")}
        onBack={() => router.back()}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heroCard}>
          <View style={styles.heroHeader}>
            <TrendingUp size={16} color="#14C0EB" />
            <Text style={styles.heroLabel}>
              {t("dapp.account.sections.iceScoreTitle")}
            </Text>
          </View>
          <Text style={styles.heroScore}>{icePercent}%</Text>
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>
            {t("dapp.account.sections.iceBreakdownTitle")}
          </Text>
          {pillars.map((pillar) => (
            <View key={pillar.label} style={styles.pillarGroup}>
              <View style={styles.pillarTop}>
                <Text style={[styles.pillarLabel, { color: colors.text }]}>
                  {pillar.label}{" "}
                  <Text style={{ color: colors.textMuted }}>
                    ({pillar.weight}%)
                  </Text>
                </Text>
                <Text style={[styles.pillarVal, { color: colors.text }]}>
                  {pillar.score}%
                </Text>
              </View>
              <View
                style={[styles.track, { backgroundColor: colors.cardMuted }]}
              >
                <View
                  style={[
                    styles.fill,
                    { width: `${pillar.score}%`, backgroundColor: colors.accent },
                  ]}
                />
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 20, gap: 16 },
  heroCard: {
    backgroundColor: "#0A0A0A",
    borderRadius: 20,
    padding: 20,
    gap: 8,
  },
  heroHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  heroLabel: { color: "#A3A3A3", fontSize: 12.5, fontWeight: "600" },
  heroScore: { color: "#FFFFFF", fontSize: 34, fontWeight: "800" },
  card: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 14,
  },
  sectionTitle: { fontSize: 12, fontWeight: "700", textTransform: "uppercase" },
  pillarGroup: { gap: 6 },
  pillarTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  pillarLabel: { flex: 1, fontSize: 13, fontWeight: "500" },
  pillarVal: { fontSize: 13, fontWeight: "700" },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 4 },
});
