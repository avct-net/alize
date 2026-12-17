import React, { useEffect, useState } from "react";
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Activity } from "lucide-react-native";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useAuth } from "../../../src/context/AuthContext";
import { useDAppData } from "../../../src/context/DAppDataContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import {
  CONTRACT_ADDRESSES,
  RESILIENCE_INDEX_ABI,
} from "../../../src/lib/contracts";
import {
  encodeCountryCode,
  encodeRegionCode,
  resolveRegionCode,
} from "../../../src/lib/geo";
import { alizePublicClient } from "../../../src/lib/publicClient";
import { useTheme } from "../../../src/theme/ThemeProvider";

export default function EcosystemIrcScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { membership } = useAuth();
  const {
    ircPercent,
    nearbyVenuesCount,
    scannedActivities,
    refreshing,
    refreshAll,
  } = useDAppData();

  const [regionStocks, setRegionStocks] = useState<{
    registered: number;
    counted: number;
  } | null>(null);

  useEffect(() => {
    if (!membership) return;
    let cancelled = false;
    const regionCode =
      membership.location.regionCode ||
      resolveRegionCode(
        membership.location.countryCode,
        membership.location.departmentCode,
      );
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.ResilienceIndex,
        abi: RESILIENCE_INDEX_ABI,
        functionName: "getRegionStocks",
        args: [
          encodeCountryCode(membership.location.countryCode),
          encodeRegionCode(regionCode),
        ],
      })
      .then(([registered, counted]) => {
        if (!cancelled) {
          setRegionStocks({
            registered: Number(registered),
            counted: Number(counted),
          });
        }
      })
      .catch(() => {
        // Fallback smoothly
      });
    return () => {
      cancelled = true;
    };
  }, [membership]);

  if (!membership) return null;

  const baseScore = Number(ircPercent) || 50;
  const pillars = [
    {
      label: t("dapp.ecosystem.irc.pillarDensity"),
      score: Math.min(100, Math.round(50 + (regionStocks?.registered ?? nearbyVenuesCount) * 4)),
    },
    {
      label: t("dapp.ecosystem.irc.pillarProgramming"),
      score: Math.min(100, Math.round(50 + nearbyVenuesCount * 8)),
    },
    {
      label: t("dapp.ecosystem.irc.pillarSponsorship"),
      score: membership.boostBeneficiaryName ? 68 : 52,
    },
    {
      label: t("dapp.ecosystem.irc.pillarAttendance"),
      score: Math.min(100, Math.round(baseScore + scannedActivities.length * 3)),
    },
  ];

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar
        title={t("dapp.home.ircLabel")}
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
            <Activity size={16} color="#14C0EB" />
            <Text style={styles.heroLabel}>
              {t("dapp.ecosystem.irc.heroTitle")}
            </Text>
          </View>
          <Text style={styles.heroScore}>{ircPercent}%</Text>
          <Text style={styles.heroSub}>
            {t("dapp.ecosystem.irc.heroSubtitle", {
              country: membership.location.countryCode,
              dept: membership.location.departmentCode || "NAT",
            })}
          </Text>
          <View style={styles.heroChips}>
            {regionStocks ? (
              <View style={styles.heroChip}>
                <Text style={styles.heroChipText}>
                  {t("dapp.ecosystem.irc.actorsCount", {
                    count: regionStocks.registered,
                  })}
                </Text>
              </View>
            ) : null}
            <View style={styles.heroChip}>
              <Text style={styles.heroChipText}>
                {t("dapp.ecosystem.irc.venuesCount", {
                  count: nearbyVenuesCount,
                })}
              </Text>
            </View>
          </View>
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.desc, { color: colors.textSecondary }]}>
            {t("dapp.ecosystem.irc.explanation")}
          </Text>
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>
            {t("dapp.ecosystem.irc.breakdownTitle")}
          </Text>
          {pillars.map((p) => (
            <View key={p.label} style={styles.barGroup}>
              <View style={styles.barHeader}>
                <Text style={[styles.barLabel, { color: colors.text }]}>
                  {p.label}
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
  heroChips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  heroChip: {
    backgroundColor: "rgba(255,255,255,0.12)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  heroChipText: { color: "#FFFFFF", fontSize: 11, fontWeight: "600" },
  card: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 14,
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
});
