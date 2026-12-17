import React from "react";
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { HeartHandshake, Sparkles } from "lucide-react-native";
import { TopAppBar } from "../../src/components/TopAppBar";
import { useAuth } from "../../src/context/AuthContext";
import { useDAppData } from "../../src/context/DAppDataContext";
import { useI18n } from "../../src/i18n/I18nProvider";
import { getMemberTypeMeta } from "../../src/lib/memberTypes";
import { useTheme } from "../../src/theme/ThemeProvider";

export default function ActivityScreen() {
  const { locale, t } = useI18n();
  const { colors } = useTheme();
  const { membership } = useAuth();
  const { scannedActivities, refreshing, refreshAll } = useDAppData();

  if (!membership) {
    return null;
  }

  const typeMeta = getMemberTypeMeta(membership.memberType);
  const localizedTypeTitle = t(`memberTypes.${typeMeta.key}.title`);

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar title={t("dapp.activity.title")} />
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
        {scannedActivities.map((item) => (
          <View
            key={item.id}
            style={[
              styles.card,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={styles.rowBetween}>
              <Text
                style={[styles.title, { color: colors.text }]}
                numberOfLines={2}
              >
                {item.title}
              </Text>
              <Text style={[styles.badge, { color: colors.textMuted }]}>
                {item.locationLabel}
              </Text>
            </View>
            <Text style={[styles.sub, { color: colors.textMuted }]}>
              {item.venueName} •{" "}
              {new Date(item.timestamp).toLocaleDateString(
                locale === "fr" ? "fr-FR" : "en-US",
              )}{" "}
              {new Date(item.timestamp).toLocaleTimeString(
                locale === "fr" ? "fr-FR" : "en-US",
                { hour: "2-digit", minute: "2-digit" },
              )}
            </Text>
          </View>
        ))}

        {/* Membership registration event */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.iconRow}>
            <Sparkles size={16} color={colors.accent} />
            <Text style={[styles.title, { color: colors.text }]}>
              {t("dapp.activity.registeredEvent")}
            </Text>
          </View>
          <Text style={[styles.sub, { color: colors.textMuted }]}>
            {localizedTypeTitle} • {membership.location.communeName} (
            {membership.location.departmentCode ||
              membership.location.countryCode}
            )
          </Text>
        </View>

        {/* Boost event if chosen */}
        {membership.boostBeneficiaryName ? (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={styles.iconRow}>
              <HeartHandshake size={16} color={colors.accent} />
              <Text style={[styles.title, { color: colors.text }]}>
                {t("dapp.activity.boostEvent", {
                  name: membership.boostBeneficiaryName,
                  percent: (membership.donationShareBps ?? 0) / 100,
                })}
              </Text>
            </View>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: {
    padding: 20,
    gap: 12,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 5,
  },
  rowBetween: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 10,
  },
  iconRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 14,
    fontWeight: "600",
  },
  badge: {
    fontSize: 11,
  },
  sub: {
    fontSize: 12,
  },
});
