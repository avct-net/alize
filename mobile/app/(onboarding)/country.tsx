import React, { useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Check, ChevronDown } from "lucide-react-native";
import { AlizeWordmark } from "../../src/components/AlizeWordmark";
import { TopAppBar } from "../../src/components/TopAppBar";
import { useAuth } from "../../src/context/AuthContext";
import { useOnboarding } from "../../src/context/OnboardingContext";
import { useI18n } from "../../src/i18n/I18nProvider";
import {
  CONTRACT_ADDRESSES,
  MEMBERSHIP_REGISTRY_ABI,
} from "../../src/lib/contracts";
import { encodeCountryCode, SUPPORTED_COUNTRIES } from "../../src/lib/geo";
import { alizePublicClient } from "../../src/lib/publicClient";
import { useTheme } from "../../src/theme/ThemeProvider";

export default function CountryScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { signOut } = useAuth();
  const { countryCode, setCountryCode, resetOnboarding } = useOnboarding();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [onChainSupported, setOnChainSupported] = useState<boolean | null>(
    null,
  );

  const selectedCountry =
    SUPPORTED_COUNTRIES.find((c) => c.code === countryCode) ??
    SUPPORTED_COUNTRIES[0];

  useEffect(() => {
    let cancelled = false;
    setOnChainSupported(null);
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "supportedCountries",
        args: [encodeCountryCode(countryCode)],
      })
      .then((res) => {
        if (!cancelled) setOnChainSupported(Boolean(res));
      })
      .catch(() => {
        if (!cancelled) setOnChainSupported(null);
      });
    return () => {
      cancelled = true;
    };
  }, [countryCode]);

  const isUnsupportedOnChain = onChainSupported === false;

  const handleBack = async () => {
    await signOut();
    resetOnboarding();
    router.replace("/(auth)/login");
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top", "bottom"]}
    >
      <TopAppBar
        backLabel={t("common.back")}
        onBack={handleBack}
        showBorder={false}
      />

      <View style={styles.body}>
        <View style={styles.topBlock}>
          <View style={styles.wordmarkWrap}>
            <AlizeWordmark />
          </View>

          <View style={styles.titleBlock}>
            <Text style={[styles.title, { color: colors.text }]}>
              {t("country.title")}
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              {t("country.subtitle")}
            </Text>
          </View>

          <Pressable
            onPress={() => setPickerOpen(true)}
            style={[
              styles.selector,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[styles.selectorText, { color: colors.text }]}>
              {selectedCountry.label}
            </Text>
            <ChevronDown size={18} color={colors.textMuted} />
          </Pressable>

          {isUnsupportedOnChain ? (
            <Text style={[styles.errorText, { color: colors.dangerText }]}>
              {t("country.unsupported")}
            </Text>
          ) : null}

          <Pressable
            disabled={isUnsupportedOnChain}
            onPress={() => router.push("/(onboarding)/postal")}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: isUnsupportedOnChain
                  ? colors.disabledBg
                  : colors.primaryBg,
                opacity: pressed ? 0.88 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.primaryBtnText,
                {
                  color: isUnsupportedOnChain
                    ? colors.disabledText
                    : colors.primaryText,
                },
              ]}
            >
              {t("common.continue")}
            </Text>
          </Pressable>

          <Text style={[styles.helper, { color: colors.textMuted }]}>
            {t("country.helper")}
          </Text>
        </View>

        <Text style={[styles.stepLabel, { color: colors.textMuted }]}>
          {t("country.stepLabel")}
        </Text>
      </View>

      <Modal
        visible={pickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerOpen(false)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}
            onPress={() => setPickerOpen(false)}
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.background,
                borderTopColor: colors.border,
              },
            ]}
          >
            <View style={styles.sheetHandle} />
            <Text style={[styles.sheetTitle, { color: colors.text }]}>
              {t("mobile.selectCountryTitle")}
            </Text>
            <ScrollView style={styles.sheetList}>
              {SUPPORTED_COUNTRIES.map((country) => {
                const selected = country.code === countryCode;
                return (
                  <Pressable
                    key={country.code}
                    onPress={() => {
                      setCountryCode(country.code);
                      setPickerOpen(false);
                    }}
                    style={[
                      styles.sheetRow,
                      {
                        borderBottomColor: colors.border,
                        backgroundColor: selected
                          ? colors.cardMuted
                          : "transparent",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.sheetRowText,
                        {
                          color: colors.text,
                          fontWeight: selected ? "700" : "400",
                        },
                      ]}
                    >
                      {country.label}
                    </Text>
                    {selected ? (
                      <Check size={18} color={colors.accent} strokeWidth={2.5} />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  body: {
    flex: 1,
    justifyContent: "space-between",
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 24,
  },
  topBlock: {
    flex: 1,
  },
  wordmarkWrap: {
    marginBottom: 42,
  },
  titleBlock: {
    alignItems: "center",
    marginBottom: 24,
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  subtitle: {
    marginTop: 6,
    fontSize: 14,
  },
  selector: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 16,
    paddingVertical: 15,
  },
  selectorText: {
    fontSize: 15,
    fontWeight: "500",
  },
  errorText: {
    marginTop: 8,
    fontSize: 12,
  },
  primaryBtn: {
    marginTop: 16,
    borderRadius: 13,
    paddingVertical: 15,
    alignItems: "center",
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: "600",
  },
  helper: {
    marginTop: 32,
    fontSize: 13,
    lineHeight: 20,
    paddingHorizontal: 4,
  },
  stepLabel: {
    textAlign: "center",
    fontSize: 11,
    paddingTop: 12,
  },
  modalRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingTop: 10,
    paddingBottom: 32,
    maxHeight: "65%",
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#A3A3A3",
    alignSelf: "center",
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
    paddingBottom: 12,
  },
  sheetList: {
    paddingHorizontal: 16,
  },
  sheetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
  },
  sheetRowText: {
    fontSize: 15,
  },
});
