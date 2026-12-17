import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronLeft, Menu } from "lucide-react-native";
import { useI18n } from "../i18n/I18nProvider";
import { useTheme } from "../theme/ThemeProvider";
import { useBurgerMenu } from "./BurgerMenuModal";

interface TopAppBarProps {
  title?: string;
  backLabel?: string;
  onBack?: () => void;
  showBorder?: boolean;
}

export function TopAppBar({
  title,
  backLabel,
  onBack,
  showBorder = true,
}: TopAppBarProps) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const { openMenu } = useBurgerMenu();

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.background,
          borderBottomColor: showBorder ? colors.border : "transparent",
          borderBottomWidth: showBorder ? 1 : 0,
        },
      ]}
    >
      <View style={styles.leftSlot}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            accessibilityLabel={t("common.back")}
            style={({ pressed }) => [
              styles.backBtn,
              { opacity: pressed ? 0.65 : 1 },
            ]}
          >
            <ChevronLeft size={21} color={colors.text} strokeWidth={2.2} />
            {backLabel ? (
              <Text
                style={[styles.backLabel, { color: colors.textSecondary }]}
                numberOfLines={1}
              >
                {backLabel}
              </Text>
            ) : null}
          </Pressable>
        ) : null}
      </View>

      <View style={styles.centerSlot}>
        {title ? (
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
            {title}
          </Text>
        ) : null}
      </View>

      <View style={styles.rightSlot}>
        <Pressable
          onPress={openMenu}
          accessibilityLabel={t("mobile.menuTitle")}
          style={({ pressed }) => [
            styles.menuBtn,
            {
              backgroundColor: pressed ? colors.cardMuted : "transparent",
            },
          ]}
        >
          <Menu size={22} color={colors.text} strokeWidth={2} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
  },
  leftSlot: {
    minWidth: 72,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  centerSlot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  rightSlot: {
    minWidth: 72,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingVertical: 6,
    paddingRight: 8,
  },
  backLabel: {
    fontSize: 14,
    fontWeight: "500",
    maxWidth: 110,
  },
  title: {
    fontSize: 15,
    fontWeight: "600",
  },
  menuBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
});
