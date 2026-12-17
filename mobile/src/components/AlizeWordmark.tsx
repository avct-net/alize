import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { AlizeLogo } from "./AlizeLogo";

export function AlizeWordmark() {
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <AlizeLogo size={26} color={colors.text} />
      <View style={styles.textRow}>
        <Text style={[styles.brand, { color: colors.text }]}>Alize</Text>
        <Text style={[styles.token, { color: colors.textSecondary }]}>ALZE</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  textRow: {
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
});
