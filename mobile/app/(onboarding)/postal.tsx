import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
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
import { Check, ChevronDown, X } from "lucide-react-native";
import { AlizeWordmark } from "../../src/components/AlizeWordmark";
import { TopAppBar } from "../../src/components/TopAppBar";
import { useOnboarding } from "../../src/context/OnboardingContext";
import { useI18n } from "../../src/i18n/I18nProvider";
import {
  CONTRACT_ADDRESSES,
  MEMBERSHIP_REGISTRY_ABI,
} from "../../src/lib/contracts";
import {
  encodeCountryCode,
  encodeRegionCode,
  encodeSubdivisionCode,
  resolveRegionCode,
  searchFrenchCommunesByPostalPrefix,
  SUPPORTED_COUNTRIES,
  type CommuneSuggestion,
  type SelectedLocation,
} from "../../src/lib/geo";
import { alizePublicClient } from "../../src/lib/publicClient";
import { useTheme } from "../../src/theme/ThemeProvider";

export default function PostalScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { countryCode, location, setLocation, setBoostBeneficiary } =
    useOnboarding();

  const country =
    SUPPORTED_COUNTRIES.find((c) => c.code === countryCode) ??
    SUPPORTED_COUNTRIES[0];

  const hasInitialFrSelection =
    country.usesFrenchGeoApi &&
    location?.countryCode === countryCode &&
    Boolean(location.communeName);

  const [inputValue, setInputValue] = useState(() => {
    if (hasInitialFrSelection && location) {
      return `${location.postalCode} ${location.communeName} ${location.departmentName}`.trim();
    }
    return location?.countryCode === countryCode ? location.postalCode : "";
  });

  const [selectedFrLocation, setSelectedFrLocation] =
    useState<SelectedLocation | null>(hasInitialFrSelection ? location : null);
  const [suggestions, setSuggestions] = useState<CommuneSuggestion[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [usedFallback, setUsedFallback] = useState(false);
  const [networkError, setNetworkError] = useState(false);

  const [subdivisionCode, setSubdivisionCode] = useState(
    country.subdivisions?.[0]?.code ?? "",
  );
  const [subPickerOpen, setSubPickerOpen] = useState(false);
  const [onChainLocationSupported, setOnChainLocationSupported] = useState<
    boolean | null
  >(null);

  useEffect(() => {
    if (!country.usesFrenchGeoApi) return;

    if (selectedFrLocation) {
      setSuggestions([]);
      setDropdownOpen(false);
      setHasSearched(false);
      return;
    }

    const digits = inputValue.replace(/[^\d]/g, "");
    if (digits.length < 3) {
      setSuggestions([]);
      setDropdownOpen(false);
      setHasSearched(false);
      setNetworkError(false);
      setUsedFallback(false);
      return;
    }

    let cancelled = false;
    const prefix = digits.slice(0, 5);
    setLoading(true);
    setHasSearched(false);

    searchFrenchCommunesByPostalPrefix(prefix)
      .then(({ suggestions: results, fromFallback, networkError: err }) => {
        if (cancelled) return;
        setSuggestions(results);
        setUsedFallback(fromFallback);
        setNetworkError(err);
        setHasSearched(true);
        setDropdownOpen(results.length > 0);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [inputValue, selectedFrLocation, country.usesFrenchGeoApi]);

  const activeSubdivisionCode = country.usesFrenchGeoApi
    ? selectedFrLocation?.departmentCode ?? ""
    : subdivisionCode;

  const activeRegionCode = country.usesFrenchGeoApi
    ? selectedFrLocation?.regionCode ||
      resolveRegionCode(country.code, activeSubdivisionCode)
    : subdivisionCode;

  const shouldCheckOnChain = country.usesFrenchGeoApi
    ? Boolean(activeSubdivisionCode)
    : true;

  useEffect(() => {
    if (!shouldCheckOnChain) {
      setOnChainLocationSupported(null);
      return;
    }
    let cancelled = false;
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "isSupportedLocation",
        args: [
          encodeCountryCode(country.code),
          encodeRegionCode(activeRegionCode),
          encodeSubdivisionCode(activeSubdivisionCode),
        ],
      })
      .then((res) => {
        if (!cancelled) setOnChainLocationSupported(Boolean(res));
      })
      .catch(() => {
        if (!cancelled) setOnChainLocationSupported(null);
      });
    return () => {
      cancelled = true;
    };
  }, [shouldCheckOnChain, country.code, activeRegionCode, activeSubdivisionCode]);

  const handleInputChange = (raw: string) => {
    if (selectedFrLocation) {
      setSelectedFrLocation(null);
    }
    const digitsOnly = raw.replace(/[^\d]/g, "").slice(0, 5);
    setInputValue(digitsOnly);
  };

  const handleClearSelection = () => {
    setSelectedFrLocation(null);
    setInputValue("");
    setSuggestions([]);
    setDropdownOpen(false);
    setHasSearched(false);
  };

  const handlePickSuggestion = (suggestion: CommuneSuggestion) => {
    const { commune, postalCode, departmentName, displayLabel } = suggestion;
    setSelectedFrLocation({
      countryCode: country.code,
      countryLabel: country.label,
      postalCode,
      communeName: commune.nom,
      departmentCode: commune.codeDepartement,
      departmentName,
      regionCode:
        commune.region?.code ||
        resolveRegionCode(country.code, commune.codeDepartement),
      regionName: commune.region?.nom || "",
      coordinates: commune.centre?.coordinates ?? null,
    });
    setInputValue(displayLabel);
    setDropdownOpen(false);
    setSuggestions([]);
  };

  const handleContinue = () => {
    if (country.usesFrenchGeoApi) {
      if (!selectedFrLocation) return;
      setLocation(selectedFrLocation);
      setBoostBeneficiary(null);
      router.push("/(onboarding)/profile");
      return;
    }

    const sub = country.subdivisions?.find((s) => s.code === subdivisionCode);
    setLocation({
      countryCode: country.code,
      countryLabel: country.label,
      postalCode: inputValue.trim(),
      communeName: sub?.label || country.label,
      departmentCode: subdivisionCode,
      departmentName: sub?.label || country.label,
      regionCode: subdivisionCode,
      regionName: sub?.label || country.label,
      coordinates: sub?.coordinates ?? null,
    });
    setBoostBeneficiary(null);
    router.push("/(onboarding)/profile");
  };

  const showDropdown =
    country.usesFrenchGeoApi &&
    dropdownOpen &&
    suggestions.length > 0 &&
    !loading;

  const canContinue = country.usesFrenchGeoApi
    ? Boolean(selectedFrLocation) && onChainLocationSupported !== false
    : onChainLocationSupported !== false;

  const selectedSub = country.subdivisions?.find(
    (s) => s.code === subdivisionCode,
  );

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top", "bottom"]}
    >
      <TopAppBar
        backLabel={country.label}
        onBack={() => router.back()}
        showBorder={false}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.topBlock}>
            <View style={styles.wordmarkWrap}>
              <AlizeWordmark />
            </View>

            <View style={styles.titleBlock}>
              <Text style={[styles.title, { color: colors.text }]}>
                {t("postal.title")}
              </Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                {country.usesFrenchGeoApi
                  ? t("postal.subtitleFr")
                  : t("postal.subtitleOther")}
              </Text>
            </View>

            {country.usesFrenchGeoApi ? (
              <View>
                <View style={styles.inputWrapper}>
                  {selectedFrLocation ? (
                    <Pressable
                      onPress={handleClearSelection}
                      style={[
                        styles.selectedBox,
                        {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[styles.selectedText, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        <Text style={styles.bold}>
                          {selectedFrLocation.postalCode}
                        </Text>{" "}
                        {selectedFrLocation.communeName}{" "}
                        <Text style={{ color: colors.textMuted }}>
                          {selectedFrLocation.departmentName}
                        </Text>
                      </Text>
                    </Pressable>
                  ) : (
                    <TextInput
                      value={inputValue}
                      onChangeText={handleInputChange}
                      placeholder={t("postal.placeholder")}
                      placeholderTextColor={colors.textMuted}
                      keyboardType="number-pad"
                      maxLength={5}
                      style={[
                        styles.input,
                        showDropdown && styles.inputWithDropdown,
                        {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                          color: colors.text,
                        },
                      ]}
                    />
                  )}

                  {loading ? (
                    <ActivityIndicator
                      size="small"
                      color={colors.textMuted}
                      style={styles.rightIcon}
                    />
                  ) : inputValue.length > 0 ? (
                    <Pressable
                      onPress={handleClearSelection}
                      style={styles.rightIcon}
                      hitSlop={8}
                    >
                      <X size={16} color={colors.textMuted} />
                    </Pressable>
                  ) : null}
                </View>

                {showDropdown ? (
                  <View
                    style={[
                      styles.dropdown,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <ScrollView
                      nestedScrollEnabled
                      keyboardShouldPersistTaps="handled"
                      style={styles.dropdownScroll}
                    >
                      {suggestions.map((suggestion) => (
                        <Pressable
                          key={suggestion.key}
                          onPress={() => handlePickSuggestion(suggestion)}
                          style={({ pressed }) => [
                            styles.suggestionRow,
                            {
                              borderBottomColor: colors.border,
                              backgroundColor: pressed
                                ? colors.cardMuted
                                : "transparent",
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.suggestionMain,
                              { color: colors.text },
                            ]}
                            numberOfLines={1}
                          >
                            <Text style={styles.bold}>
                              {suggestion.postalCode}
                            </Text>{" "}
                            {suggestion.commune.nom}
                          </Text>
                          <Text
                            style={[
                              styles.suggestionDept,
                              { color: colors.textMuted },
                            ]}
                          >
                            {suggestion.departmentName}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}

                {hasSearched && suggestions.length === 0 && !loading ? (
                  <Text style={[styles.warnText, { color: colors.warningText }]}>
                    {networkError
                      ? t("postal.networkError")
                      : t("postal.noResult", { query: inputValue })}
                  </Text>
                ) : null}

                {usedFallback && showDropdown ? (
                  <Text style={[styles.hintSmall, { color: colors.textMuted }]}>
                    {t("postal.fallbackNotice")}
                  </Text>
                ) : null}

                {onChainLocationSupported === false && selectedFrLocation ? (
                  <Text style={[styles.errText, { color: colors.dangerText }]}>
                    {t("postal.unsupportedDept", {
                      dept: selectedFrLocation.departmentCode,
                    })}
                  </Text>
                ) : null}
              </View>
            ) : (
              <View style={styles.otherStack}>
                <Pressable
                  onPress={() => setSubPickerOpen(true)}
                  style={[
                    styles.selector,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.selectorText, { color: colors.text }]}>
                    {selectedSub?.label || country.label}
                  </Text>
                  <ChevronDown size={18} color={colors.textMuted} />
                </Pressable>

                <TextInput
                  value={inputValue}
                  onChangeText={setInputValue}
                  placeholder={t("postal.optionalPlaceholder")}
                  placeholderTextColor={colors.textMuted}
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                />
              </View>
            )}

            <Pressable
              disabled={!canContinue}
              onPress={handleContinue}
              style={({ pressed }) => [
                styles.primaryBtn,
                {
                  backgroundColor: canContinue
                    ? colors.primaryBg
                    : colors.disabledBg,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.primaryBtnText,
                  {
                    color: canContinue
                      ? colors.primaryText
                      : colors.disabledText,
                  },
                ]}
              >
                {t("common.continue")}
              </Text>
            </Pressable>

            <Text style={[styles.helper, { color: colors.textMuted }]}>
              {t("postal.helper")}
            </Text>
          </View>

          <Text style={[styles.stepLabel, { color: colors.textMuted }]}>
            {t("postal.stepLabel")}
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Non-FR subdivision picker modal */}
      <Modal
        visible={subPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSubPickerOpen(false)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}
            onPress={() => setSubPickerOpen(false)}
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
              {t("mobile.selectSubdivisionTitle")}
            </Text>
            <ScrollView style={styles.sheetList}>
              {(country.subdivisions ?? []).map((sub) => {
                const selected = sub.code === subdivisionCode;
                return (
                  <Pressable
                    key={sub.code || "national"}
                    onPress={() => {
                      setSubdivisionCode(sub.code);
                      setSubPickerOpen(false);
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
                      {sub.label}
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
  safe: { flex: 1 },
  flex: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "space-between",
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 24,
  },
  topBlock: { flex: 1 },
  wordmarkWrap: { marginBottom: 40 },
  titleBlock: { alignItems: "center", marginBottom: 24 },
  title: { fontSize: 20, fontWeight: "700", letterSpacing: -0.3 },
  subtitle: { marginTop: 6, fontSize: 14 },
  inputWrapper: { position: "relative" },
  input: {
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 16,
    paddingRight: 40,
    paddingVertical: 14,
    fontSize: 15,
  },
  inputWithDropdown: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  selectedBox: {
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 16,
    paddingRight: 40,
    paddingVertical: 15,
  },
  selectedText: { fontSize: 15 },
  bold: { fontWeight: "700" },
  rightIcon: {
    position: "absolute",
    right: 14,
    top: 0,
    bottom: 0,
    justifyContent: "center",
  },
  dropdown: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderBottomLeftRadius: 13,
    borderBottomRightRadius: 13,
    overflow: "hidden",
  },
  dropdownScroll: {
    maxHeight: 220,
  },
  suggestionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  suggestionMain: { flex: 1, fontSize: 14 },
  suggestionDept: { fontSize: 12 },
  warnText: { marginTop: 8, fontSize: 12 },
  hintSmall: { marginTop: 6, fontSize: 11 },
  errText: { marginTop: 8, fontSize: 12 },
  otherStack: { gap: 12 },
  selector: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 16,
    paddingVertical: 15,
  },
  selectorText: { fontSize: 15, fontWeight: "500" },
  primaryBtn: {
    marginTop: 16,
    borderRadius: 13,
    paddingVertical: 15,
    alignItems: "center",
  },
  primaryBtnText: { fontSize: 15, fontWeight: "600" },
  helper: {
    marginTop: 28,
    fontSize: 13,
    lineHeight: 20,
    paddingHorizontal: 4,
  },
  stepLabel: { textAlign: "center", fontSize: 11, paddingTop: 14 },
  modalRoot: { flex: 1, justifyContent: "flex-end" },
  modalBackdrop: { ...StyleSheet.absoluteFill },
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
  sheetList: { paddingHorizontal: 16 },
  sheetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
  },
  sheetRowText: { fontSize: 15 },
});
