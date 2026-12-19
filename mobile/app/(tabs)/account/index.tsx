import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Bookmark,
  ChevronRight,
  HeartHandshake,
  Newspaper,
  Settings,
  TrendingUp,
  Vault,
} from "lucide-react-native";
import { AlizeImage } from "../../../src/components/AlizeImage";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useAuth } from "../../../src/context/AuthContext";
import { useDAppData } from "../../../src/context/DAppDataContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import { useTheme } from "../../../src/theme/ThemeProvider";

function getInitials(name: string, sigle?: string): string {
  if (sigle && sigle.trim().length > 0 && sigle.trim().length <= 3) {
    return sigle.trim().toUpperCase();
  }
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return name.trim().slice(0, 2).toUpperCase() || "AL";
}

export default function AccountIndexScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors, isDark } = useTheme();
  const { session, membership } = useAuth();
  const { icePercent, scannedActivities, favoriteNews } = useDAppData();

  if (!session || !membership) return null;

  const initials = getInitials(membership.name, membership.sigle);

  const menuRows = [
    {
      key: "activity",
      href: "/(tabs)/account/activity" as const,
      icon: Newspaper,
      title: t("dapp.account.menu.activityTitle"),
      subtitle: t("dapp.account.menu.activitySubtitle"),
      badge:
        scannedActivities.length > 0
          ? String(scannedActivities.length + 1)
          : undefined,
    },
    {
      key: "favorites",
      href: "/(tabs)/account/favorites" as const,
      icon: Bookmark,
      title: t("dapp.account.menu.favoritesTitle"),
      subtitle: t("dapp.account.menu.favoritesSubtitle"),
      badge: favoriteNews.length > 0 ? String(favoriteNews.length) : undefined,
    },
    {
      key: "sponsorship",
      href: "/(tabs)/account/sponsorship" as const,
      icon: HeartHandshake,
      title: t("dapp.account.menu.sponsorshipTitle"),
      subtitle: membership.boostBeneficiaryName
        ? `${membership.boostBeneficiaryName} • ${
            membership.donationShareBps === 0
              ? t("boost.zeroPercentLoan")
              : `${(membership.donationShareBps ?? 0) / 100}%`
          }`
        : t("dapp.account.menu.sponsorshipSubtitle"),
      badge: membership.boostBeneficiaryName ? "35%" : undefined,
    },
    {
      key: "ice",
      href: "/(tabs)/account/ice" as const,
      icon: TrendingUp,
      title: t("dapp.account.menu.iceTitle"),
      subtitle: t("dapp.account.menu.iceSubtitle"),
      badge: `${icePercent}%`,
    },
    {
      key: "vault",
      href: "/(tabs)/account/vault" as const,
      icon: Vault,
      title: t("dapp.account.menu.vaultTitle"),
      subtitle: t("dapp.account.menu.vaultSubtitle"),
      badge: "ALZE",
    },
  ];

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar title={t("dapp.nav.account")} />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Top settings shortcut row */}
        <View style={styles.settingsRow}>
          <Pressable
            onPress={() => router.push("/(tabs)/account/settings")}
            style={({ pressed }) => [
              styles.settingsBtn,
              {
                backgroundColor: colors.cardMuted,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Settings size={16} color={colors.textSecondary} />
            <Text
              style={[styles.settingsBtnText, { color: colors.textSecondary }]}
            >
              {t("dapp.settings.title")}
            </Text>
          </Pressable>
        </View>

        {/* Profile Card -> Manage Account */}
        <Pressable
          onPress={() => router.push("/(tabs)/account/manage")}
          style={({ pressed }) => [
            styles.profileCard,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              opacity: pressed ? 0.92 : 1,
              shadowOpacity: isDark ? 0 : 0.07,
            },
          ]}
        >
          {membership.avatarUrl ? (
            <AlizeImage uri={membership.avatarUrl} style={styles.avatarImg} />
          ) : (
            <View
              style={[
                styles.avatarFallback,
                { backgroundColor: colors.primaryBg },
              ]}
            >
              <Text
                style={[styles.avatarInitials, { color: colors.primaryText }]}
              >
                {initials}
              </Text>
            </View>
          )}
          <View style={styles.profileText}>
            <Text
              style={[styles.profileName, { color: colors.text }]}
              numberOfLines={1}
            >
              {membership.name}
            </Text>
            <Text style={[styles.profileSub, { color: colors.textMuted }]}>
              {t("dapp.account.manageAccount")}
            </Text>
          </View>
          <ChevronRight size={20} color={colors.textSecondary} />
        </Pressable>

        {/* 4 Account Sub-views */}
        <View
          style={[
            styles.menuCard,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              shadowOpacity: isDark ? 0 : 0.05,
            },
          ]}
        >
          {menuRows.map((row, idx) => {
            const Icon = row.icon;
            return (
              <Pressable
                key={row.key}
                onPress={() => router.push(row.href)}
                style={({ pressed }) => [
                  styles.menuRow,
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
                    {row.title}
                  </Text>
                  <Text
                    style={[styles.rowSub, { color: colors.textMuted }]}
                    numberOfLines={1}
                  >
                    {row.subtitle}
                  </Text>
                </View>
                <View style={styles.rowRight}>
                  {row.badge ? (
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
                        {row.badge}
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
  settingsRow: { flexDirection: "row", justifyContent: "flex-end" },
  settingsBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  settingsBtnText: { fontSize: 12.5, fontWeight: "600" },
  profileCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    shadowColor: "#000000",
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  avatarImg: { width: 56, height: 56, borderRadius: 28 },
  avatarFallback: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitials: { fontSize: 20, fontWeight: "700" },
  profileText: { flex: 1, minWidth: 0 },
  profileName: { fontSize: 19, fontWeight: "700" },
  profileSub: { marginTop: 2, fontSize: 13.5 },
  menuCard: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 15,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 15, fontWeight: "600" },
  rowSub: { fontSize: 12, marginTop: 2 },
  rowRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  badgePill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: { fontSize: 11, fontWeight: "600" },
});
