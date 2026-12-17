import React from "react";
import { Redirect, Tabs } from "expo-router";
import { CustomTabBar } from "../../src/components/CustomTabBar";
import { useAuth } from "../../src/context/AuthContext";
import { useTheme } from "../../src/theme/ThemeProvider";

export default function TabsLayout() {
  const { session, membership, isHydrated } = useAuth();
  const { colors } = useTheme();

  if (isHydrated && (!session || !membership)) {
    return (
      <Redirect
        href={session ? "/(onboarding)/country" : "/(auth)/login"}
      />
    );
  }

  return (
    <Tabs
      tabBar={(props) => <CustomTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="ecosystem" />
      <Tabs.Screen name="qr" />
      <Tabs.Screen name="activity" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}
