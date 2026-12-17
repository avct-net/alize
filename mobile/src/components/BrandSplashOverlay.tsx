import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as SplashScreen from "expo-splash-screen";
import { useTheme } from "../theme/ThemeProvider";
import { AlizeLogo } from "./AlizeLogo";

const MIN_SPLASH_MS = 1150;
const FADE_OUT_MS = 320;

interface BrandSplashOverlayProps {
  /** Becomes true once Auth/session hydration is complete. */
  ready: boolean;
}

/**
 * Full-screen branded Alize splash overlay.
 *
 * - In compiled APK/IPA builds: takes over seamlessly from the native OS splash
 *   (configured via `expo-splash-screen` in `app.json`) on the first frame.
 * - In Expo Go (where native splash config plugins aren't compiled into the binary):
 *   guarantees the Alize logo & wordmark splash is clearly visible at app launch.
 */
export function BrandSplashOverlay({ ready }: BrandSplashOverlayProps) {
  const { colors } = useTheme();
  const [visible, setVisible] = useState(true);
  const [fadingOut, setFadingOut] = useState(false);
  const [minElapsed, setMinElapsed] = useState(false);

  const mountedAtRef = useRef(Date.now());
  const nativeHiddenRef = useRef(false);
  const overlayOpacity = useRef(new Animated.Value(1)).current;
  const logoScale = useRef(new Animated.Value(0.92)).current;
  const wordmarkOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(logoScale, {
        toValue: 1,
        friction: 7,
        tension: 60,
        useNativeDriver: true,
      }),
      Animated.timing(wordmarkOpacity, {
        toValue: 1,
        duration: 380,
        delay: 120,
        useNativeDriver: true,
      }),
    ]).start();

    const remaining = Math.max(0, MIN_SPLASH_MS - (Date.now() - mountedAtRef.current));
    const timer = setTimeout(() => setMinElapsed(true), remaining);
    return () => clearTimeout(timer);
  }, [logoScale, wordmarkOpacity]);

  useEffect(() => {
    if (!ready || !minElapsed || fadingOut) return;
    setFadingOut(true);
    Animated.timing(overlayOpacity, {
      toValue: 0,
      duration: FADE_OUT_MS,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        setVisible(false);
      }
    });
  }, [ready, minElapsed, fadingOut, overlayOpacity]);

  const handleLayout = () => {
    if (nativeHiddenRef.current) return;
    nativeHiddenRef.current = true;
    void SplashScreen.hideAsync().catch(() => {});
  };

  if (!visible) return null;

  return (
    <Animated.View
      onLayout={handleLayout}
      pointerEvents={fadingOut ? "none" : "auto"}
      style={[
        styles.overlay,
        {
          backgroundColor: colors.background,
          opacity: overlayOpacity,
        },
      ]}
    >
      <View style={styles.center}>
        <Animated.View style={{ transform: [{ scale: logoScale }] }}>
          <AlizeLogo size={112} color={colors.text} />
        </Animated.View>

        <Animated.View
          style={[styles.wordmarkRow, { opacity: wordmarkOpacity }]}
        >
          <Text style={[styles.brand, { color: colors.text }]}>Alize</Text>
          <Text style={[styles.token, { color: colors.textSecondary }]}>
            ALZE
          </Text>
        </Animated.View>
      </View>

      <View style={styles.footer}>
        <ActivityIndicator size="small" color={colors.accent} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 9999,
    elevation: 9999,
    alignItems: "center",
    justifyContent: "center",
  },
  center: {
    alignItems: "center",
    gap: 20,
  },
  wordmarkRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 7,
  },
  brand: {
    fontSize: 30,
    fontWeight: "700",
    letterSpacing: -0.6,
  },
  token: {
    fontSize: 21,
    fontWeight: "300",
    letterSpacing: 1.2,
  },
  footer: {
    position: "absolute",
    bottom: 64,
    alignItems: "center",
  },
});
