import React from "react";
import { Stack } from "expo-router";
import { useTheme } from "../../../src/theme/ThemeProvider";

export const unstable_settings = {
  anchor: "index",
};

export default function EcosystemStackLayout() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
        animation: "slide_from_right",
      }}
    />
  );
}
