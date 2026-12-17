import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Redirect } from "expo-router";
import { AlizeLogo } from "../src/components/AlizeLogo";
import { useAuth } from "../src/context/AuthContext";
import { useTheme } from "../src/theme/ThemeProvider";

export default function IndexScreen() {
  const { session, membership, isHydrated } = useAuth();
  const { colors } = useTheme();

  if (!isHydrated) {
    return (
      <View
        style={[styles.loading, { backgroundColor: colors.background }]}
      >
        <View style={styles.brandStack}>
          <AlizeLogo size={96} color={colors.text} />
          <View style={styles.wordmarkRow}>
            <Text style={[styles.brand, { color: colors.text }]}>Alize</Text>
            <Text style={[styles.token, { color: colors.textSecondary }]}>
              ALZE
            </Text>
          </View>
        </View>
        <ActivityIndicator
          size="small"
          color={colors.accent}
          style={styles.spinner}
        />
      </View>
    );
  }

  if (session && membership) {
    return <Redirect href="/(tabs)/home" />;
  }

  if (session) {
    return <Redirect href="/(onboarding)/country" />;
  }

  return <Redirect href="/(auth)/login" />;
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 28,
  },
  brandStack: {
    alignItems: "center",
    gap: 16,
  },
  wordmarkRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  brand: {
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.6,
  },
  token: {
    fontSize: 20,
    fontWeight: "300",
    letterSpacing: 1,
  },
  spinner: {
    marginTop: 8,
  },
});
