import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { AlizeWordmark } from "../../src/components/AlizeWordmark";
import { TopAppBar } from "../../src/components/TopAppBar";
import { useAuth } from "../../src/context/AuthContext";
import { useI18n } from "../../src/i18n/I18nProvider";
import { verifyEmailCredentials } from "../../src/lib/api";
import { SUPPORTED_COUNTRIES } from "../../src/lib/geo";
import type { MemberTypeId } from "../../src/lib/memberTypes";
import type { StoredMembership } from "../../src/lib/types";
import { useTheme } from "../../src/theme/ThemeProvider";

function AppleIcon({ color }: { color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path
        fill={color}
        d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z"
      />
    </Svg>
  );
}

function GoogleIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <Path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <Path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
      />
      <Path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </Svg>
  );
}

export default function LoginScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { signInWithEmail, signInWithOAuth } = useAuth();

  const [mode, setMode] = useState<"signup" | "signin">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const navigateAfterAuth = (hasMembership: boolean) => {
    if (hasMembership) {
      router.replace("/(tabs)/home");
    } else {
      router.replace("/(onboarding)/country");
    }
  };

  const handleEmailSubmit = async () => {
    setError(null);
    setErrorCode(null);
    const trimmed = email.trim();

    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError(t("auth.invalidEmail"));
      return;
    }
    if (password.length < 6) {
      setError(t("auth.passwordTooShort"));
      return;
    }

    setSubmitting(true);
    try {
      const { ok, data } = await verifyEmailCredentials({
        email: trimmed,
        password,
        mode,
      });

      if (!ok || data.valid === false) {
        const code = data.errorCode ?? null;
        setErrorCode(code);
        if (code === "ACCOUNT_NOT_FOUND") {
          setError(t("auth.accountNotFound"));
        } else if (code === "EMAIL_ALREADY_EXISTS") {
          setError(t("auth.emailAlreadyExists"));
        } else if (code === "INVALID_PASSWORD") {
          setError(
            data.isAdminEmail
              ? t("auth.invalidAdminPassword")
              : t("auth.invalidCredentials"),
          );
        } else {
          setError(data.error || t("auth.invalidCredentials"));
        }
        return;
      }

      if (data.isDemoMember && data.valid && data.member) {
        const m = data.member;
        const countryInfo = SUPPORTED_COUNTRIES.find(
          (c) => c.code.toUpperCase() === m.countryCode.toUpperCase(),
        );
        const preloadedMembership: StoredMembership = {
          memberAddress: m.address,
          walletAddress: m.wallet,
          cardId: m.cardId,
          memberType: m.memberTypeId as MemberTypeId,
          name: m.name,
          sigle: m.sigle,
          location: {
            countryCode: m.countryCode,
            countryLabel: countryInfo?.label ?? m.countryCode,
            departmentCode: m.departmentCode,
            departmentName: m.departmentName,
            regionCode: m.region || undefined,
            regionName: m.regionName,
            postalCode: m.postalCode,
            communeName: m.communeName,
            coordinates: null,
          },
          mode: "onchain",
          isActive: true,
          boostBeneficiaryName: m.boostBeneficiaryName,
          donationShareBps: m.donationShareBps,
          createdAt: m.registeredAt,
        };
        const result = await signInWithEmail(trimmed, {
          overrideAddress: m.address,
          preloadedMembership,
        });
        navigateAfterAuth(Boolean(result.membership));
        return;
      }

      if (data.isRegisteredAccount && data.valid) {
        const result = await signInWithEmail(trimmed, {
          overrideAddress: data.address,
          preloadedMembership: data.membership ?? undefined,
        });
        navigateAfterAuth(Boolean(result.membership));
        return;
      }

      const result = await signInWithEmail(trimmed, {
        overrideAddress: data.address,
        autoProvisionAdmin: Boolean(data.isAdminEmail && data.valid),
      });
      navigateAfterAuth(Boolean(result.membership));
    } catch {
      setError(t("auth.serverError"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleOAuth = async (provider: "apple" | "google") => {
    setError(null);
    setErrorCode(null);
    const result = await signInWithOAuth(provider);
    navigateAfterAuth(Boolean(result.membership));
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top", "bottom"]}
    >
      <TopAppBar showBorder={false} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.mainBlock}>
            <View style={styles.wordmarkWrap}>
              <AlizeWordmark />
            </View>

            <Text style={[styles.heading, { color: colors.text }]}>
              {mode === "signup" ? t("auth.createAccount") : t("auth.signIn")}
            </Text>

            <View style={styles.form}>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder={t("auth.emailPlaceholder")}
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                returnKeyType="next"
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
              />

              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder={t("auth.passwordPlaceholder")}
                placeholderTextColor={colors.textMuted}
                secureTextEntry
                textContentType={
                  mode === "signup" ? "newPassword" : "password"
                }
                returnKeyType="done"
                onSubmitEditing={handleEmailSubmit}
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
              />

              {error ? (
                <View
                  style={[
                    styles.errorBox,
                    {
                      backgroundColor: colors.dangerBg,
                      borderColor: colors.dangerBorder,
                    },
                  ]}
                >
                  <Text style={[styles.errorText, { color: colors.dangerText }]}>
                    {error}
                  </Text>
                  {errorCode === "EMAIL_ALREADY_EXISTS" && mode === "signup" && (
                    <Pressable
                      onPress={() => {
                        setMode("signin");
                        setError(null);
                        setErrorCode(null);
                      }}
                    >
                      <Text
                        style={[styles.switchLink, { color: colors.accent }]}
                      >
                        {t("auth.switchToSignIn")}
                      </Text>
                    </Pressable>
                  )}
                  {errorCode === "ACCOUNT_NOT_FOUND" && mode === "signin" && (
                    <Pressable
                      onPress={() => {
                        setMode("signup");
                        setError(null);
                        setErrorCode(null);
                      }}
                    >
                      <Text
                        style={[styles.switchLink, { color: colors.accent }]}
                      >
                        {t("auth.switchToSignUp")}
                      </Text>
                    </Pressable>
                  )}
                </View>
              ) : null}

              <Pressable
                onPress={handleEmailSubmit}
                disabled={submitting}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  {
                    backgroundColor: colors.primaryBg,
                    opacity: submitting ? 0.6 : pressed ? 0.88 : 1,
                  },
                ]}
              >
                {submitting && (
                  <ActivityIndicator
                    size="small"
                    color={colors.primaryText}
                    style={styles.spinner}
                  />
                )}
                <Text
                  style={[styles.primaryBtnText, { color: colors.primaryText }]}
                >
                  {t("common.continue")}
                </Text>
              </Pressable>
            </View>

            <View
              style={[styles.divider, { backgroundColor: colors.border }]}
            />

            <View style={styles.oauthStack}>
              <Pressable
                onPress={() => handleOAuth("apple")}
                style={({ pressed }) => [
                  styles.oauthBtn,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.borderStrong,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <AppleIcon color={colors.text} />
                <Text style={[styles.oauthText, { color: colors.text }]}>
                  {t("auth.continueWithApple")}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => handleOAuth("google")}
                style={({ pressed }) => [
                  styles.oauthBtn,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.borderStrong,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <GoogleIcon />
                <Text style={[styles.oauthText, { color: colors.text }]}>
                  {t("auth.continueWithGoogle")}
                </Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.footer}>
            <Text style={[styles.footerText, { color: colors.textMuted }]}>
              {mode === "signup"
                ? t("auth.alreadyHaveAccount")
                : t("auth.noAccountYet")}{" "}
              <Text
                onPress={() => {
                  setMode(mode === "signup" ? "signin" : "signup");
                  setError(null);
                  setErrorCode(null);
                }}
                style={[styles.footerLink, { color: colors.accent }]}
              >
                {mode === "signup"
                  ? t("auth.signInLink")
                  : t("auth.createAccountLink")}
              </Text>
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "space-between",
    paddingHorizontal: 26,
    paddingTop: 22,
    paddingBottom: 28,
  },
  mainBlock: {
    flex: 1,
  },
  wordmarkWrap: {
    marginBottom: 42,
  },
  heading: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.4,
    marginBottom: 20,
  },
  form: {
    gap: 13,
  },
  input: {
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
  },
  errorBox: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
  },
  errorText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  switchLink: {
    fontSize: 12.5,
    fontWeight: "600",
    textDecorationLine: "underline",
  },
  primaryBtn: {
    marginTop: 4,
    borderRadius: 13,
    paddingVertical: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  spinner: {
    marginRight: 8,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: "600",
  },
  divider: {
    height: 1,
    marginVertical: 26,
  },
  oauthStack: {
    gap: 12,
  },
  oauthBtn: {
    borderWidth: 1.5,
    borderRadius: 13,
    paddingVertical: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  oauthText: {
    fontSize: 15,
    fontWeight: "500",
  },
  footer: {
    paddingTop: 24,
    alignItems: "center",
  },
  footerText: {
    fontSize: 13.5,
    textAlign: "center",
  },
  footerLink: {
    fontWeight: "600",
  },
});
