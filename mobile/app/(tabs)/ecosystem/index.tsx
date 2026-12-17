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
import {
  Activity,
  Award,
  BookOpen,
  ChevronRight,
  Flag,
  HeartHandshake,
  MapPin,
  Megaphone,
  PlusCircle,
} from "lucide-react-native";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useAuth } from "../../../src/context/AuthContext";
import { useDAppData } from "../../../src/context/DAppDataContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import { useTheme } from "../../../src/theme/ThemeProvider";

export default function EcosystemHubScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { membership } = useAuth();
  const {
    ircPercent,
    icePercent,
    nearbyVenuesCount,
    publicNews,
    canCreateNews,
    refreshing,
    refreshAll,
  } = useDAppData();

  if (!membership) return null;

  const entries = [
    {
      key: "directory",
      href: "/(tabs)/ecosystem/directory" as const,
      icon: BookOpen,
      title: t("dapp.ecosystem.menu.directoryTitle"),
      subtitle: t("dapp.ecosystem.menu.directorySubtitle"),
      badge: String(nearbyVenuesCount),
    },
    {
      key: "news",
      href: "/(tabs)/ecosystem/news" as const,
      icon: Megaphone,
      title: t("dapp.ecosystem.menu.newsTitle"),
      subtitle: t("dapp.ecosystem.menu.newsSubtitle"),
      badge: String(publicNews.length),
    },
    {
      key: "campaign",
      href: "/(tabs)/ecosystem/campaign" as const,
      icon: Flag,
      title: t("dapp.ecosystem.menu.campaignTitle"),
      subtitle: t("dapp.ecosystem.menu.campaignSubtitle"),
      badge: "#1",
    },
    {
      key: "sponsorship",
      href: "/(tabs)/ecosystem/sponsorship" as const,
      icon: HeartHandshake,
      title: t("dapp.ecosystem.menu.sponsorshipTitle"),
      subtitle: t("dapp.ecosystem.menu.sponsorshipSubtitle"),
      badge: membership.boostBeneficiaryName ? "35%" : undefined,
    },
    {
      key: "irc",
      href: "/(tabs)/ecosystem/irc" as const,
      icon: Activity,
      title: t("dapp.ecosystem.menu.ircTitle"),
      subtitle: t("dapp.ecosystem.menu.ircSubtitle"),
      badge: `${ircPercent}%`,
    },
    {
      key: "icc",
      href: "/(tabs)/ecosystem/icc" as const,
      icon: Award,
      title: t("dapp.ecosystem.menu.iccTitle"),
      subtitle: t("dapp.ecosystem.menu.iccSubtitle"),
      badge: `${icePercent}%`,
    },
  ];

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar title={t("dapp.ecosystem.title")} />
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
        {/* Territory chip + intro */}
        <View style={styles.introBlock}>
          <View
            style={[styles.territoryChip, { backgroundColor: colors.cardMuted }]}
          >
            <MapPin size={13} color={colors.accent} />
            <Text style={[styles.territoryText, { color: colors.textSecondary }]}>
              {t("dapp.ecosystem.territoryChip", {
                commune: membership.location.communeName,
                country: membership.location.countryCode,
                dept: membership.location.departmentCode || "NAT",
              })}
            </Text>
          </View>
          <Text style={[styles.subtitle, { color: colors.textMuted }]}>
            {t("dapp.ecosystem.subtitle")}
          </Text>
        </View>

        {/* Quick publish CTA for authorized active Phase 1 publishers */}
        {canCreateNews ? (
          <Pressable
            onPress={() => router.push("/(tabs)/ecosystem/news-create")}
            style={({ pressed }) => [
              styles.publishBanner,
              {
                backgroundColor: colors.primaryBg,
                opacity: pressed ? 0.88 : 1,
              },
            ]}
          >
            <PlusCircle size={18} color={colors.primaryText} />
            <View style={styles.publishTextWrap}>
              <Text
                style={[styles.publishTitle, { color: colors.primaryText }]}
              >
                {t("dapp.home.news.createRowTitle")}
              </Text>
              <Text
                style={[
                  styles.publishSub,
                  { color: colors.primaryText, opacity: 0.78 },
                ]}
                numberOfLines={1}
              >
                {t("dapp.home.news.createRowSubtitle")}
              </Text>
            </View>
            <ChevronRight size={17} color={colors.primaryText} />
          </Pressable>
        ) : null}

        {/* 6 Ecosystem Sections */}
        <View
          style={[
            styles.listCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          {entries.map((entry, idx) => {
            const Icon = entry.icon;
            return (
              <Pressable
                key={entry.key}
                onPress={() => router.push(entry.href)}
                style={({ pressed }) => [
                  styles.row,
                  idx > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: colors.border,
                  },
                  {
                    backgroundColor: pressed ? colors.cardMuted : "transparent",
                  },
                ]}
              >
                <View
                  style={[
                    styles.iconWrap,
                    { backgroundColor: colors.cardMuted },
                  ]}
                >
                  <Icon size={19} color={colors.text} strokeWidth={1.8} />
                </View>
                <View style={styles.rowBody}>
                  <Text style={[styles.rowTitle, { color: colors.text }]}>
                    {entry.title}
                  </Text>
                  <Text
                    style={[styles.rowSub, { color: colors.textMuted }]}
                    numberOfLines={1}
                  >
                    {entry.subtitle}
                  </Text>
                </View>
                <View style={styles.rowRight}>
                  {entry.badge ? (
                    <View
                      style={[
                        styles.badgePill,
                        { backgroundColor: colors.cardMuted },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {entry.badge}
                      </Text>
                    </View>
                  ) : null}
                  <ChevronRight size={16} color={colors.textMuted} />
                </View>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 20, gap: 16 },
  introBlock: { gap: 8 },
  territoryChip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  territoryText: { fontSize: 12, fontWeight: "600" },
  subtitle: { fontSize: 13.5, lineHeight: 19 },
  publishBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  publishTextWrap: { flex: 1, minWidth: 0 },
  publishTitle: { fontSize: 14, fontWeight: "700" },
  publishSub: { fontSize: 11.5, marginTop: 2 },
  listCard: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 14.5, fontWeight: "600" },
  rowSub: { fontSize: 12, marginTop: 2 },
  rowRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  badgePill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: { fontSize: 11, fontWeight: "600" },
});
