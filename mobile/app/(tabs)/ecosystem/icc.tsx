import React from "react";
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Award, Sparkles } from "lucide-react-native";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useAuth } from "../../../src/context/AuthContext";
import { useDAppData } from "../../../src/context/DAppDataContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import { useTheme } from "../../../src/theme/ThemeProvider";

export default function EcosystemIccScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { membership } = useAuth();
  const { icePercent, scannedActivities, refreshing, refreshAll } =
    useDAppData();

  if (!membership) return null;

  const activityBoost = Math.min(25, scannedActivities.length * 4);
  const supportBoost = membership.boostBeneficiaryName ? 8 : 0;

  const pillars = [
    {
      label: t("dapp.ecosystem.icc.pillarFinancial"),
      weight: 25,
      score: 50,
    },
    {
      label: t("dapp.ecosystem.icc.pillarSupport"),
      weight: 25,
      score: Math.min(100, 50 + supportBoost),
    },
    {
      label: t("dapp.ecosystem.icc.pillarParticipation"),
      weight: 30,
      score: Math.min(100, 50 + activityBoost),
    },
    {
      label: t("dapp.ecosystem.icc.pillarReliability"),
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
        title={t("dapp.home.iceLabel")}
        onBack={() => router.back()}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refreshAll()}
            tintColor={colors.accent}
          />
        }
      >
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <Award size={16} color="#14C0EB" />
            <Text style={styles.heroLabel}>
              {t("dapp.ecosystem.icc.heroTitle")}
            </Text>
          </View>
          <Text style={styles.heroScore}>{icePercent}%</Text>
          <Text style={styles.heroSub}>
            {t("dapp.ecosystem.icc.heroSubtitle")}
          </Text>
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.desc, { color: colors.textSecondary }]}>
            {t("dapp.ecosystem.icc.explanation")}
          </Text>
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>
            {t("dapp.ecosystem.icc.breakdownTitle")}
          </Text>
          {pillars.map((p) => (
            <View key={p.label} style={styles.barGroup}>
              <View style={styles.barHeader}>
                <Text style={[styles.barLabel, { color: colors.text }]}>
                  {p.label}{" "}
                  <Text style={{ color: colors.textMuted }}>({p.weight}%)</Text>
                </Text>
                <Text style={[styles.barVal, { color: colors.text }]}>
                  {p.score}%
                </Text>
              </View>
              <View
                style={[styles.track, { backgroundColor: colors.cardMuted }]}
              >
                <View
                  style={[
                    styles.fill,
                    { width: `${p.score}%`, backgroundColor: colors.accent },
                  ]}
                />
              </View>
            </View>
          ))}
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: colors.cardMuted, borderColor: colors.border },
          ]}
        >
          <View style={styles.tipsHeader}>
            <Sparkles size={15} color={colors.accent} />
            <Text style={[styles.tipsTitle, { color: colors.text }]}>
              {t("dapp.ecosystem.icc.tipsTitle")}
            </Text>
          </View>
          <Text style={[styles.tipItem, { color: colors.textSecondary }]}>
            • {t("dapp.ecosystem.icc.tipScan")}
          </Text>
          <Text style={[styles.tipItem, { color: colors.textSecondary }]}>
            • {t("dapp.ecosystem.icc.tipSponsor")}
          </Text>
          <Text style={[styles.tipItem, { color: colors.textSecondary }]}>
            • {t("dapp.ecosystem.icc.tipShare")}
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 20, gap: 14 },
  heroCard: {
    backgroundColor: "#0A0A0A",
    borderRadius: 20,
    padding: 20,
    gap: 6,
  },
  heroTop: { flexDirection: "row", alignItems: "center", gap: 7 },
  heroLabel: { color: "#14C0EB", fontSize: 12.5, fontWeight: "700" },
  heroScore: { color: "#FFFFFF", fontSize: 36, fontWeight: "800", marginTop: 4 },
  heroSub: { color: "#A3A3A3", fontSize: 12 },
  card: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 12,
  },
  desc: { fontSize: 13, lineHeight: 20 },
  sectionTitle: { fontSize: 12, fontWeight: "700", textTransform: "uppercase" },
  barGroup: { gap: 6 },
  barHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  barLabel: { flex: 1, fontSize: 13, fontWeight: "500" },
  barVal: { fontSize: 13, fontWeight: "700" },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 4 },
  tipsHeader: { flexDirection: "row", alignItems: "center", gap: 7 },
  tipsTitle: { fontSize: 13.5, fontWeight: "700" },
  tipItem: { fontSize: 12.5, lineHeight: 19 },
});
