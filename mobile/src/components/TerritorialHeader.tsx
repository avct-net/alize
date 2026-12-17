import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Search } from "lucide-react-native";
import { useI18n } from "../i18n/I18nProvider";
import type { SelectedLocation } from "../lib/geo";
import { useTheme } from "../theme/ThemeProvider";

interface TerritorialBannerProps {
  location: SelectedLocation;
  nearbyVenuesCount: number;
}

export function TerritorialBanner({
  location,
  nearbyVenuesCount,
}: TerritorialBannerProps) {
  const { t } = useI18n();
  const { colors } = useTheme();

  const venueLabel =
    nearbyVenuesCount > 1
      ? t("header.venuePlural", { count: nearbyVenuesCount })
      : t("header.venueSingular", { count: nearbyVenuesCount });

  return (
    <View style={styles.wrapper}>
      <View style={[styles.card, { backgroundColor: colors.cardMuted }]}>
        <Search size={19} color={colors.text} strokeWidth={1.8} />
        <View style={styles.textBlock}>
          <Text
            style={[styles.lineOne, { color: colors.text }]}
            numberOfLines={1}
          >
            {location.communeName || location.departmentName}{" "}
            <Text style={[styles.postal, { color: colors.textMuted }]}>
              {location.postalCode || location.departmentCode}
            </Text>
          </Text>
          <Text
            style={[styles.lineTwo, { color: colors.textMuted }]}
            numberOfLines={1}
          >
            {t("header.nearby")} •{" "}
            <Text style={[styles.accent, { color: colors.accent }]}>
              {venueLabel}
            </Text>
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 6,
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  textBlock: {
    flex: 1,
    minWidth: 0,
  },
  lineOne: {
    fontSize: 14,
    fontWeight: "600",
  },
  postal: {
    fontWeight: "400",
  },
  lineTwo: {
    marginTop: 2,
    fontSize: 13,
  },
  accent: {
    fontWeight: "600",
  },
});
