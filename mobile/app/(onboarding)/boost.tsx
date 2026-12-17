import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Star,
} from "lucide-react-native";
import { AlizeImage } from "../../src/components/AlizeImage";
import { TerritorialBanner } from "../../src/components/TerritorialHeader";
import { TopAppBar } from "../../src/components/TopAppBar";
import { useOnboarding } from "../../src/context/OnboardingContext";
import { useI18n } from "../../src/i18n/I18nProvider";
import { generateSimulatedRating } from "../../src/lib/rating";
import type { EnrichedActor } from "../../src/lib/types";
import { useTheme } from "../../src/theme/ThemeProvider";

const DONATION_SHARE_OPTIONS = [0, 2500, 5000, 10000] as const;

function ActorCard({
  actor,
  isSelected,
  donationShareBps,
  onToggleSelect,
  onChangeDonationShareBps,
}: {
  actor: EnrichedActor;
  isSelected: boolean;
  donationShareBps: number;
  onToggleSelect: () => void;
  onChangeDonationShareBps: (bps: number) => void;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const [slideIdx, setSlideIdx] = useState(0);

  const images =
    actor.images && actor.images.length > 0
      ? actor.images
      : ["/venues/cacn-1.jpg"];
  const { rating, votes } = generateSimulatedRating(`${actor.id}-${actor.name}`);

  const prevSlide = () =>
    setSlideIdx((i) => (i === 0 ? images.length - 1 : i - 1));
  const nextSlide = () =>
    setSlideIdx((i) => (i === images.length - 1 ? 0 : i + 1));

  return (
    <View
      style={[
        styles.actorCard,
        {
          backgroundColor: colors.card,
          borderColor: isSelected ? colors.borderStrong : colors.border,
          borderWidth: isSelected ? 1.5 : 1,
        },
      ]}
    >
      {/* Image carousel */}
      <View
        style={[styles.imageWrap, { backgroundColor: colors.cardMuted }]}
      >
        <AlizeImage uri={images[slideIdx]} style={styles.imageFill} />
        {images.length > 1 ? (
          <>
            <Pressable
              onPress={prevSlide}
              style={[styles.carouselBtn, styles.carouselLeft]}
              hitSlop={8}
            >
              <ChevronLeft size={16} color="#0A0A0A" />
            </Pressable>
            <Pressable
              onPress={nextSlide}
              style={[styles.carouselBtn, styles.carouselRight]}
              hitSlop={8}
            >
              <ChevronRight size={16} color="#0A0A0A" />
            </Pressable>
            <View style={styles.dotsRow}>
              {images.map((_, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.dot,
                    idx === slideIdx ? styles.dotActive : styles.dotInactive,
                  ]}
                />
              ))}
            </View>
          </>
        ) : null}
      </View>

      {/* Info */}
      <View style={styles.actorBody}>
        <Text style={[styles.actorTitle, { color: colors.text }]}>
          {actor.name}{" "}
          {actor.sigle ? (
            <Text style={[styles.actorSigle, { color: colors.textMuted }]}>
              {actor.sigle}
            </Text>
          ) : null}
        </Text>

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Star size={13} color={colors.textMuted} />
            <Text style={[styles.metaBold, { color: colors.textSecondary }]}>
              {rating.toFixed(1)}
            </Text>
            <Text style={[styles.metaText, { color: colors.textMuted }]}>
              ({votes} {t("boost.votes")})
            </Text>
          </View>
          <View style={styles.metaItem}>
            <MapPin size={13} color={colors.textMuted} />
            <Text style={[styles.metaText, { color: colors.textMuted }]}>
              {actor.distanceKm !== null
                ? `${actor.distanceKm.toFixed(1)} km`
                : actor.communeName || `Dép. ${actor.departmentCode}`}
            </Text>
          </View>
        </View>

        <View style={styles.actionRow}>
          <Text
            style={[styles.communeSmall, { color: colors.textMuted }]}
            numberOfLines={1}
          >
            {actor.communeName} ({actor.departmentCode})
          </Text>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onToggleSelect();
            }}
            style={({ pressed }) => [
              styles.sponsorBtn,
              {
                backgroundColor: isSelected
                  ? colors.successBg
                  : colors.primaryBg,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            {isSelected ? (
              <Check size={15} color={colors.successText} strokeWidth={2.5} />
            ) : null}
            <Text
              style={[
                styles.sponsorBtnText,
                {
                  color: isSelected ? colors.successText : colors.primaryText,
                },
              ]}
            >
              {isSelected ? t("boost.sponsored") : t("boost.sponsorAction")}
            </Text>
          </Pressable>
        </View>

        {isSelected ? (
          <View
            style={[
              styles.donationBox,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.donationTopRow}>
              <Text
                style={[styles.donationLabel, { color: colors.textSecondary }]}
              >
                {t("boost.donationBanner")}
              </Text>
              <Text style={[styles.donationValue, { color: colors.text }]}>
                {donationShareBps === 0
                  ? t("boost.zeroPercentLoan")
                  : `${donationShareBps / 100}%`}
              </Text>
            </View>
            <View style={styles.donationOptions}>
              {DONATION_SHARE_OPTIONS.map((bps) => {
                const active = donationShareBps === bps;
                return (
                  <Pressable
                    key={bps}
                    onPress={() => onChangeDonationShareBps(bps)}
                    style={[
                      styles.donationChip,
                      {
                        backgroundColor: active
                          ? colors.primaryBg
                          : colors.cardMuted,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.donationChipText,
                        {
                          color: active
                            ? colors.primaryText
                            : colors.textSecondary,
                        },
                      ]}
                    >
                      {bps / 100}%
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

export default function BoostScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const {
    location,
    actors,
    otherActors,
    nearbyVenuesCount,
    loadingActors,
    boostBeneficiary,
    setBoostBeneficiary,
    donationShareBps,
    setDonationShareBps,
  } = useOnboarding();

  const [showOtherDepartments, setShowOtherDepartments] = useState(false);

  if (!location) {
    return null;
  }

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top", "bottom"]}
    >
      <TopAppBar
        title={t("boost.headerTitle")}
        onBack={() => router.back()}
      />

      <TerritorialBanner
        location={location}
        nearbyVenuesCount={nearbyVenuesCount}
      />

      <View style={styles.introBlock}>
        <Text style={[styles.title, { color: colors.text }]}>
          {t("boost.title")}
        </Text>
        <Text style={[styles.intro, { color: colors.textMuted }]}>
          {t("boost.intro")}
        </Text>
      </View>

      <ScrollView
        style={[
          styles.sheetScroll,
          {
            backgroundColor: colors.background,
            borderTopColor: colors.border,
          },
        ]}
        contentContainerStyle={styles.sheetContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.handle} />

        {loadingActors ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>
              {t("common.loading")}
            </Text>
          </View>
        ) : (
          <>
            {actors.length === 0 ? (
              <View
                style={[styles.emptyBox, { borderColor: colors.border }]}
              >
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                  {t("boost.emptyDepartment", {
                    dept: `${location.departmentName} (${location.departmentCode})`,
                  })}
                </Text>
                {otherActors.length > 0 && !showOtherDepartments ? (
                  <Pressable
                    onPress={() => setShowOtherDepartments(true)}
                    style={[
                      styles.otherBtn,
                      {
                        borderColor: colors.border,
                        backgroundColor: colors.card,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.otherBtnText,
                        { color: colors.textSecondary },
                      ]}
                    >
                      {t("boost.showOtherDepts", {
                        count: otherActors.length,
                      })}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              actors.map((actor) => {
                const isSelected = boostBeneficiary?.id === actor.id;
                return (
                  <ActorCard
                    key={actor.id}
                    actor={actor}
                    isSelected={isSelected}
                    donationShareBps={donationShareBps}
                    onToggleSelect={() =>
                      setBoostBeneficiary(isSelected ? null : actor)
                    }
                    onChangeDonationShareBps={setDonationShareBps}
                  />
                );
              })
            )}

            {showOtherDepartments && otherActors.length > 0 ? (
              <View style={styles.otherSection}>
                <View style={styles.otherHeader}>
                  <Text style={[styles.otherTitle, { color: colors.textMuted }]}>
                    {t("boost.otherDeptsTitle")}
                  </Text>
                  <Pressable onPress={() => setShowOtherDepartments(false)}>
                    <Text
                      style={[styles.hideLink, { color: colors.textSecondary }]}
                    >
                      {t("boost.hide")}
                    </Text>
                  </Pressable>
                </View>
                {otherActors.map((actor) => {
                  const isSelected = boostBeneficiary?.id === actor.id;
                  return (
                    <ActorCard
                      key={actor.id}
                      actor={actor}
                      isSelected={isSelected}
                      donationShareBps={donationShareBps}
                      onToggleSelect={() =>
                        setBoostBeneficiary(isSelected ? null : actor)
                      }
                      onChangeDonationShareBps={setDonationShareBps}
                    />
                  );
                })}
              </View>
            ) : null}

            {actors.length > 0 &&
            otherActors.length > 0 &&
            !showOtherDepartments ? (
              <Pressable
                onPress={() => setShowOtherDepartments(true)}
                style={[
                  styles.otherBtn,
                  {
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                  },
                ]}
              >
                <Text
                  style={[styles.otherBtnText, { color: colors.textMuted }]}
                >
                  {t("boost.showAlsoOtherDepts", {
                    count: otherActors.length,
                  })}
                </Text>
              </Pressable>
            ) : null}
          </>
        )}
      </ScrollView>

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
          onPress={() => router.push("/(onboarding)/identity")}
          style={({ pressed }) => [
            styles.primaryBtn,
            {
              backgroundColor: colors.primaryBg,
              opacity: pressed ? 0.88 : 1,
            },
          ]}
        >
          <Text
            style={[styles.primaryBtnText, { color: colors.primaryText }]}
          >
            {boostBeneficiary
              ? t("boost.continueWith", {
                  name: boostBeneficiary.sigle || boostBeneficiary.name,
                })
              : t("common.continue")}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  introBlock: {
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 10,
  },
  title: { fontSize: 17, fontWeight: "700", letterSpacing: -0.2 },
  intro: { marginTop: 5, fontSize: 12, lineHeight: 17 },
  sheetScroll: {
    flex: 1,
    borderTopWidth: 1,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  sheetContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 20,
    gap: 14,
  },
  handle: {
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#A3A3A3",
    alignSelf: "center",
    marginBottom: 4,
  },
  loadingWrap: {
    paddingVertical: 32,
    alignItems: "center",
    gap: 8,
  },
  loadingText: { fontSize: 12.5 },
  emptyBox: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 16,
    padding: 18,
    alignItems: "center",
    gap: 12,
  },
  emptyText: { fontSize: 13, textAlign: "center", lineHeight: 19 },
  actorCard: {
    borderRadius: 16,
    padding: 12,
  },
  imageWrap: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: 12,
    overflow: "hidden",
    position: "relative",
  },
  imageFill: {
    width: "100%",
    height: "100%",
  },
  carouselBtn: {
    position: "absolute",
    top: "50%",
    marginTop: -14,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.88)",
    alignItems: "center",
    justifyContent: "center",
  },
  carouselLeft: { left: 8 },
  carouselRight: { right: 8 },
  dotsRow: {
    position: "absolute",
    bottom: 8,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    gap: 5,
  },
  dot: { height: 5, borderRadius: 3 },
  dotActive: { width: 14, backgroundColor: "#FFFFFF" },
  dotInactive: { width: 5, backgroundColor: "rgba(255,255,255,0.55)" },
  actorBody: { marginTop: 11 },
  actorTitle: { fontSize: 15, fontWeight: "700", lineHeight: 20 },
  actorSigle: { fontWeight: "400" },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
    marginTop: 6,
  },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaBold: { fontSize: 13, fontWeight: "600" },
  metaText: { fontSize: 12.5 },
  actionRow: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  communeSmall: { flex: 1, fontSize: 12 },
  sponsorBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 11,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  sponsorBtnText: { fontSize: 13.5, fontWeight: "600" },
  donationBox: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  donationTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  donationLabel: { fontSize: 12, fontWeight: "500" },
  donationValue: { fontSize: 12, fontWeight: "700" },
  donationOptions: {
    flexDirection: "row",
    gap: 6,
  },
  donationChip: {
    flex: 1,
    borderRadius: 8,
    paddingVertical: 7,
    alignItems: "center",
  },
  donationChipText: { fontSize: 11.5, fontWeight: "600" },
  otherSection: { gap: 12, paddingTop: 6 },
  otherHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 4,
  },
  otherTitle: { fontSize: 12, fontWeight: "600" },
  hideLink: { fontSize: 12, fontWeight: "500" },
  otherBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: "center",
  },
  otherBtnText: { fontSize: 12.5, fontWeight: "500" },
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
  primaryBtnText: { fontSize: 15, fontWeight: "600" },
});
