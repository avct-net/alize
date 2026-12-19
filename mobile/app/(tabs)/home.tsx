import React from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Clock } from "lucide-react-native";
import { TopAppBar } from "../../src/components/TopAppBar";
import { ActiveCampaignStrip } from "../../src/components/home/ActiveCampaignStrip";
import { RegionalNewsStrip } from "../../src/components/home/RegionalNewsStrip";
import { useAuth } from "../../src/context/AuthContext";
import { useDAppData } from "../../src/context/DAppDataContext";
import { useI18n } from "../../src/i18n/I18nProvider";
import { useTheme } from "../../src/theme/ThemeProvider";

export default function HomeScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors, isDark } = useTheme();
  const { membership } = useAuth();
  const {
    ircPercent,
    icePercent,
    nearbyVenuesCount,
    publicNews,
    loadingNews,
    activeCampaign,
    loadingCampaign,
    isCurrentMemberPendingValidation,
    refreshing,
    refreshAll,
  } = useDAppData();

  if (!membership) {
    return null;
  }

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar title="Alize Chain" showBorder={false} />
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
        {/* Welcome block */}
        <View style={styles.padded}>
          <Text style={[styles.welcomeTitle, { color: colors.text }]}>
            {t("dapp.home.welcome", { name: membership.name })}
          </Text>
          <Text style={[styles.welcomeSub, { color: colors.textMuted }]}>
            {t("dapp.home.subtitle")}
          </Text>
        </View>

        {/* Pending Foundation validation alert */}
        {isCurrentMemberPendingValidation ? (
          <View style={styles.padded}>
            <View
              style={[
                styles.pendingBox,
                {
                  backgroundColor: colors.warningBg,
                  borderColor: colors.warningBorder,
                },
              ]}
            >
              <Clock size={17} color={colors.warningText} />
              <View style={styles.pendingTextWrap}>
                <Text
                  style={[styles.pendingTitle, { color: colors.warningText }]}
                >
                  {t("dapp.home.pendingValidationTitle")}
                </Text>
                <Text
                  style={[styles.pendingDesc, { color: colors.warningText }]}
                >
                  {t("dapp.home.pendingValidationDesc")}
                </Text>
              </View>
            </View>
          </View>
        ) : null}

        {/* IRC / ICE 2-column score cards */}
        <View style={[styles.padded, styles.scoreGrid]}>
          <Pressable
            onPress={() =>
              router.push("/(tabs)/ecosystem/irc", { withAnchor: true })
            }
            style={({ pressed }) => [
              styles.scoreCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: pressed ? 0.88 : 1,
                shadowOpacity: isDark ? 0 : 0.06,
              },
            ]}
          >
            <Text style={[styles.scoreLabel, { color: colors.textMuted }]}>
              {t("dapp.home.ircLabel")}
            </Text>
            <Text style={[styles.scoreValue, { color: colors.text }]}>
              {ircPercent}%
            </Text>
          </Pressable>

          <Pressable
            onPress={() =>
              router.push("/(tabs)/ecosystem/icc", { withAnchor: true })
            }
            style={({ pressed }) => [
              styles.scoreCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: pressed ? 0.88 : 1,
                shadowOpacity: isDark ? 0 : 0.06,
              },
            ]}
          >
            <Text style={[styles.scoreLabel, { color: colors.textMuted }]}>
              {t("dapp.home.iceLabel")}
            </Text>
            <Text style={[styles.scoreValue, { color: colors.text }]}>
              {icePercent}%
            </Text>
          </Pressable>
        </View>

        {/* Active Territory Card */}
        <View style={styles.padded}>
          <View
            style={[
              styles.territoryCard,
              {
                backgroundColor: colors.cardMuted,
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[styles.territoryLabel, { color: colors.textMuted }]}>
              {t("dapp.home.territoryCard")}
            </Text>
            <Text style={[styles.territoryName, { color: colors.text }]}>
              {membership.location.communeName}{" "}
              <Text style={[styles.territoryPostal, { color: colors.textMuted }]}>
                {membership.location.postalCode}
              </Text>
            </Text>
            <Pressable
              onPress={() =>
                router.push("/(tabs)/ecosystem/directory", { withAnchor: true })
              }
              hitSlop={6}
            >
              <Text style={[styles.nearbyLink, { color: colors.accent }]}>
                {t("dapp.home.nearbyVenues")} : {nearbyVenuesCount}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Regional News horizontal strip */}
        <RegionalNewsStrip
          membership={membership}
          items={publicNews}
          loading={loadingNews}
          onSeeAll={() =>
            router.push("/(tabs)/ecosystem/news", { withAnchor: true })
          }
          onOpenNews={(item) =>
            router.push(
              {
                pathname: "/(tabs)/ecosystem/news-detail",
                params: { id: item.id },
              },
              { withAnchor: true },
            )
          }
        />

        {/* Active Campaign horizontal strip */}
        <ActiveCampaignStrip
          membership={membership}
          campaign={activeCampaign}
          loading={loadingCampaign}
          onSeeAll={() =>
            router.push("/(tabs)/ecosystem/campaign", { withAnchor: true })
          }
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: {
    paddingTop: 6,
    paddingBottom: 32,
    gap: 16,
  },
  padded: {
    paddingHorizontal: 20,
  },
  welcomeTitle: {
    fontSize: 23,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  welcomeSub: {
    marginTop: 4,
    fontSize: 14,
  },
  pendingBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
  },
  pendingTextWrap: { flex: 1, gap: 3 },
  pendingTitle: { fontSize: 12.5, fontWeight: "700" },
  pendingDesc: { fontSize: 11.5, lineHeight: 16, opacity: 0.9 },
  scoreGrid: {
    flexDirection: "row",
    gap: 12,
  },
  scoreCard: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    shadowColor: "#000000",
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  scoreLabel: {
    fontSize: 12,
    fontWeight: "500",
  },
  scoreValue: {
    marginTop: 6,
    fontSize: 26,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  territoryCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 4,
  },
  territoryLabel: { fontSize: 12, fontWeight: "500" },
  territoryName: { fontSize: 16.5, fontWeight: "700" },
  territoryPostal: { fontWeight: "400" },
  nearbyLink: {
    marginTop: 2,
    fontSize: 12.5,
    fontWeight: "600",
  },
});
