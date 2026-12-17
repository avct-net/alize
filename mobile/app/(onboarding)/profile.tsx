import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { TerritorialBanner } from "../../src/components/TerritorialHeader";
import { TopAppBar } from "../../src/components/TopAppBar";
import { useOnboarding } from "../../src/context/OnboardingContext";
import { useI18n } from "../../src/i18n/I18nProvider";
import { MEMBER_TYPES } from "../../src/lib/memberTypes";
import { useTheme } from "../../src/theme/ThemeProvider";

export default function ProfileTypeScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { location, nearbyVenuesCount, memberType, setMemberType } =
    useOnboarding();

  if (!location) {
    return null;
  }

  const isOddCount = MEMBER_TYPES.length % 2 === 1;

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top", "bottom"]}
    >
      <TopAppBar
        title={t("profile.headerTitle")}
        onBack={() => router.back()}
      />

      <TerritorialBanner
        location={location}
        nearbyVenuesCount={nearbyVenuesCount}
      />

      <View style={styles.questionWrap}>
        <Text style={[styles.question, { color: colors.text }]}>
          {t("profile.question")}
        </Text>
      </View>

      {/* Only the 2-column memberType grid scrolls */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.grid}
        showsVerticalScrollIndicator={false}
      >
        {MEMBER_TYPES.map((item, idx) => {
          const isSelected = memberType === item.id;
          const isLastOdd = isOddCount && idx === MEMBER_TYPES.length - 1;
          const category = t(`memberTypes.${item.key}.category`);
          const title = t(`memberTypes.${item.key}.title`);
          const description = t(`memberTypes.${item.key}.description`);

          return (
            <Pressable
              key={item.id}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setMemberType(item.id);
              }}
              style={[
                styles.tile,
                isLastOdd && styles.tileFull,
                {
                  backgroundColor: isSelected ? colors.primaryBg : colors.card,
                  borderColor: isSelected ? colors.primaryBg : colors.border,
                },
              ]}
            >
              {isSelected ? (
                <Text
                  style={[styles.tileDesc, { color: colors.primaryText }]}
                >
                  {description}
                </Text>
              ) : (
                <View style={styles.tileCenter}>
                  <Text
                    style={[
                      styles.tileCategory,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {category}
                  </Text>
                  <Text style={[styles.tileTitle, { color: colors.text }]}>
                    {title}
                  </Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Fixed bottom CTA */}
      <View
        style={[
          styles.footer,
          {
            backgroundColor: colors.background,
            borderTopColor: colors.border,
          },
        ]}
      >
        <Pressable
          disabled={memberType === null}
          onPress={() => router.push("/(onboarding)/boost")}
          style={({ pressed }) => [
            styles.primaryBtn,
            {
              backgroundColor:
                memberType !== null ? colors.primaryBg : colors.disabledBg,
              opacity: pressed ? 0.88 : 1,
            },
          ]}
        >
          <Text
            style={[
              styles.primaryBtnText,
              {
                color:
                  memberType !== null
                    ? colors.primaryText
                    : colors.disabledText,
              },
            ]}
          >
            {t("common.continue")}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  questionWrap: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 10,
  },
  question: {
    fontSize: 16,
    fontWeight: "700",
    lineHeight: 22,
  },
  scroll: { flex: 1 },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 20,
    gap: 12,
  },
  tile: {
    width: "48%",
    minHeight: 114,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  tileFull: {
    width: "100%",
  },
  tileCenter: {
    alignItems: "center",
    justifyContent: "center",
  },
  tileCategory: {
    fontSize: 12.5,
    textAlign: "center",
  },
  tileTitle: {
    marginTop: 4,
    fontSize: 17,
    fontWeight: "700",
    textAlign: "center",
    lineHeight: 21,
  },
  tileDesc: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
  },
  footer: {
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
  },
  primaryBtn: {
    borderRadius: 13,
    paddingVertical: 15,
    alignItems: "center",
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: "600",
  },
});
