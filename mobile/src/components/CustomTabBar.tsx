import React, { type ComponentProps } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { usePathname, useRouter, type Tabs } from "expo-router";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Home, Newspaper, Orbit, QrCode, User } from "lucide-react-native";
import { useI18n } from "../i18n/I18nProvider";
import { useTheme } from "../theme/ThemeProvider";

type TabBarProps = Parameters<
  NonNullable<ComponentProps<typeof Tabs>["tabBar"]>
>[0];

const STACK_TAB_ROOTS: Record<
  string,
  { pathname: string; href: "/(tabs)/ecosystem" | "/(tabs)/account" }
> = {
  ecosystem: { pathname: "/ecosystem", href: "/(tabs)/ecosystem" },
  account: { pathname: "/account", href: "/(tabs)/account" },
};

export function CustomTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets: tabInsets,
}: TabBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const safeInsets = useSafeAreaInsets();
  const bottomInset = Math.max(tabInsets?.bottom ?? 0, safeInsets.bottom, 10);
  const { t } = useI18n();
  const { isDark, colors } = useTheme();

  const tabMeta: Record<
    string,
    { label: string; isCenterQr?: boolean }
  > = {
    home: { label: t("dapp.nav.home") },
    ecosystem: { label: t("dapp.nav.ecosystem") },
    qr: { label: t("dapp.nav.ircIce"), isCenterQr: true },
    activity: { label: t("dapp.nav.activity") },
    account: { label: t("dapp.nav.account") },
  };

  const renderIcon = (routeName: string, focused: boolean) => {
    const color = focused ? colors.accent : colors.textMuted;
    switch (routeName) {
      case "home":
        return <Home size={21} color={color} strokeWidth={1.9} />;
      case "ecosystem":
        return <Orbit size={21} color={color} strokeWidth={1.9} />;
      case "activity":
        return <Newspaper size={21} color={color} strokeWidth={1.9} />;
      case "account":
        return <User size={21} color={color} strokeWidth={1.9} />;
      default:
        return null;
    }
  };

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: isDark ? "#000000" : "#FFFFFF",
          borderTopColor: colors.border,
          paddingBottom: bottomInset,
        },
      ]}
    >
      {state.routes.map((route, index) => {
        const meta = tabMeta[route.name];
        if (!meta) return null;

        const isFocused = state.index === index;
        const { options } = descriptors[route.key];

        const onPress = () => {
          const event = emitter.emit({
            type: "tabPress",
            target: route.key,
            canPreventDefault: true,
          });

          if (event.defaultPrevented) {
            return;
          }

          if (!isFocused) {
            if (meta.isCenterQr) {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
                () => {},
              );
            } else {
              Haptics.selectionAsync().catch(() => {});
            }
            navigateToTab(route.key);
            return;
          }

          const stackRoot = STACK_TAB_ROOTS[route.name];
          const normalizedPath = pathname.replace(/\/+$/, "") || "/";
          if (stackRoot && normalizedPath !== stackRoot.pathname) {
            Haptics.selectionAsync().catch(() => {});
            router.dismissTo(stackRoot.href);
          }
        };

        if (meta.isCenterQr) {
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={isFocused ? { selected: true } : {}}
              accessibilityLabel={options.tabBarAccessibilityLabel ?? meta.label}
              onPress={onPress}
              style={styles.tabItem}
            >
              {({ pressed }) => (
                <>
                  <View
                    style={[
                      styles.qrCircle,
                      {
                        backgroundColor: colors.accent,
                        transform: [{ scale: pressed ? 0.94 : 1 }],
                      },
                    ]}
                  >
                    <QrCode
                      size={27}
                      color={colors.accentText}
                      strokeWidth={2}
                    />
                  </View>
                  <Text
                    style={[
                      styles.label,
                      {
                        color: isFocused ? colors.accent : colors.textMuted,
                        fontWeight: isFocused ? "700" : "500",
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {meta.label}
                  </Text>
                </>
              )}
            </Pressable>
          );
        }

        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={isFocused ? { selected: true } : {}}
            accessibilityLabel={options.tabBarAccessibilityLabel ?? meta.label}
            onPress={onPress}
            style={styles.tabItem}
          >
            {renderIcon(route.name, isFocused)}
            <Text
              style={[
                styles.label,
                {
                  color: isFocused ? colors.accent : colors.textMuted,
                  fontWeight: isFocused ? "700" : "500",
                },
              ]}
              numberOfLines={1}
            >
              {meta.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "flex-end",
    borderTopWidth: 1,
    paddingTop: 8,
    paddingHorizontal: 6,
    shadowColor: "#000000",
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
    elevation: 10,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    paddingVertical: 2,
  },
  qrCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    marginTop: -30,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#00A4EB",
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 8,
  },
  label: {
    fontSize: 11,
  },
});
