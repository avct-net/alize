import "../src/lib/polyfills";
import React from "react";
import { StyleSheet, View } from "react-native";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { BrandSplashOverlay } from "../src/components/BrandSplashOverlay";
import { BurgerMenuProvider } from "../src/components/BurgerMenuModal";
import { AuthProvider, useAuth } from "../src/context/AuthContext";
import { DAppDataProvider } from "../src/context/DAppDataContext";
import { OnboardingProvider } from "../src/context/OnboardingContext";
import { I18nProvider } from "../src/i18n/I18nProvider";
import { ThemeProvider, useTheme } from "../src/theme/ThemeProvider";

void SplashScreen.preventAutoHideAsync().catch(() => {
  // Ignore if already prevented or running in an environment without native splash.
});

function RootNavigator() {
  const { isDark, colors } = useTheme();
  const { isHydrated } = useAuth();

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
          animation: "fade",
        }}
      />
      <BrandSplashOverlay ready={isHydrated} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <I18nProvider>
          <AuthProvider>
            <DAppDataProvider>
              <OnboardingProvider>
                <BurgerMenuProvider>
                  <RootNavigator />
                </BurgerMenuProvider>
              </OnboardingProvider>
            </DAppDataProvider>
          </AuthProvider>
        </I18nProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
