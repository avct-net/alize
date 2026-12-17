import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Globe, LogOut, Moon, Sun } from "lucide-react-native";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useAuth } from "../../../src/context/AuthContext";
import { useOnboarding } from "../../../src/context/OnboardingContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import { useTheme } from "../../../src/theme/ThemeProvider";

export default function AccountSettingsScreen() {
  const router = useRouter();
  const { locale, setLocale, t } = useI18n();
  const { theme, setTheme, colors } = useTheme();
  const { signOut } = useAuth();
  const { resetOnboarding } = useOnboarding();

  const handleSignOut = async () => {
    await signOut();
    resetOnboarding();
    router.replace("/(auth)/login");
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar
        title={t("dapp.settings.title")}
        onBack={() => router.back()}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.headerRow}>
            <Globe size={16} color={colors.textMuted} />
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              {t("dapp.settings.language")}
            </Text>
          </View>
          <View style={styles.toggleRow}>
            {(["fr", "en"] as const).map((code) => {
              const active = locale === code;
              return (
                <Pressable
                  key={code}
                  onPress={() => setLocale(code)}
                  style={[
                    styles.toggleBtn,
                    {
                      backgroundColor: active
                        ? colors.primaryBg
                        : colors.cardMuted,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.toggleText,
                      {
                        color: active
                          ? colors.primaryText
                          : colors.textSecondary,
                      },
                    ]}
                  >
                    {code === "fr" ? "Français" : "English"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.headerRow}>
            {theme === "dark" ? (
              <Moon size={16} color={colors.textMuted} />
            ) : (
              <Sun size={16} color={colors.textMuted} />
            )}
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              {t("dapp.settings.appearance")}
            </Text>
          </View>
          <View style={styles.toggleRow}>
            <Pressable
              onPress={() => setTheme("light")}
              style={[
                styles.toggleBtn,
                {
                  backgroundColor:
                    theme === "light" ? colors.primaryBg : colors.cardMuted,
                },
              ]}
            >
              <Sun
                size={15}
                color={
                  theme === "light" ? colors.primaryText : colors.textSecondary
                }
              />
              <Text
                style={[
                  styles.toggleText,
                  {
                    color:
                      theme === "light"
                        ? colors.primaryText
                        : colors.textSecondary,
                  },
                ]}
              >
                {t("dapp.settings.lightMode")}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setTheme("dark")}
              style={[
                styles.toggleBtn,
                {
                  backgroundColor:
                    theme === "dark" ? colors.primaryBg : colors.cardMuted,
                },
              ]}
            >
              <Moon
                size={15}
                color={
                  theme === "dark" ? colors.primaryText : colors.textSecondary
                }
              />
              <Text
                style={[
                  styles.toggleText,
                  {
                    color:
                      theme === "dark"
                        ? colors.primaryText
                        : colors.textSecondary,
                  },
                ]}
              >
                {t("dapp.settings.darkMode")}
              </Text>
            </Pressable>
          </View>
        </View>

        <Text style={[styles.comingSoon, { color: colors.textMuted }]}>
          {t("dapp.settings.comingSoon")}
        </Text>

        <Pressable
          onPress={handleSignOut}
          style={[
            styles.signOutBtn,
            {
              backgroundColor: colors.dangerBg,
              borderColor: colors.dangerBorder,
            },
          ]}
        >
          <LogOut size={16} color={colors.dangerText} />
          <Text style={[styles.signOutText, { color: colors.dangerText }]}>
            {t("dapp.account.signOut")}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 20, gap: 16 },
  card: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 12,
  },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  sectionTitle: { fontSize: 14, fontWeight: "700" },
  toggleRow: { flexDirection: "row", gap: 10 },
  toggleBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 11,
    paddingVertical: 11,
  },
  toggleText: { fontSize: 13.5, fontWeight: "600" },
  comingSoon: { fontSize: 12, lineHeight: 18, paddingHorizontal: 4 },
  signOutBtn: {
    borderWidth: 1,
    borderRadius: 13,
    paddingVertical: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  signOutText: { fontSize: 14, fontWeight: "600" },
});
