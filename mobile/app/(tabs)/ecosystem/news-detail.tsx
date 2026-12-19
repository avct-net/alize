import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  PanResponder,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Bookmark,
  Check,
  ChevronLeft,
  Megaphone,
  ScanLine,
  Share2,
  ShieldCheck,
} from "lucide-react-native";
import { AlizeImage } from "../../../src/components/AlizeImage";
import { API_BASE_URL } from "../../../src/config/env";
import { useAuth } from "../../../src/context/AuthContext";
import {
  MAX_READER_TEXT_SCALE,
  MIN_READER_TEXT_SCALE,
  useDAppData,
} from "../../../src/context/DAppDataContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import { submitNewsShareReward } from "../../../src/lib/actionValidator";
import { fetchNewsById, shareNewsItem } from "../../../src/lib/api";
import { resolveRegionCode } from "../../../src/lib/geo";
import {
  formatNewsDateRange,
  getNewsGallery,
  type NewsItem,
} from "../../../src/lib/newsTypes";
import { useTheme } from "../../../src/theme/ThemeProvider";

const SCREEN_WIDTH = Dimensions.get("window").width;
const CAROUSEL_HEIGHT = Math.round((SCREEN_WIDTH * 9) / 20);

export default function EcosystemNewsDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { locale, t } = useI18n();
  const { colors, isDark } = useTheme();
  const { session, membership } = useAuth();
  const {
    publicNews,
    recordActivity,
    refreshAll,
    isFavoriteNews,
    toggleFavoriteNews,
    readerTextScale,
    setReaderTextScale,
  } = useDAppData();

  const cachedItem = useMemo(
    () => publicNews.find((n) => n.id === id) ?? null,
    [publicNews, id],
  );

  const [item, setItem] = useState<NewsItem | null>(cachedItem);
  const [loading, setLoading] = useState(!cachedItem);
  const [refreshing, setRefreshing] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);
  const [textSizeOpen, setTextSizeOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  const sliderWidthRef = useRef<number>(200);
  const sliderStartXRef = useRef<number>(0);

  const updateScaleFromLocalX = useCallback(
    (localX: number) => {
      const width = sliderWidthRef.current;
      if (width <= 0) return;
      const ratio = Math.min(1, Math.max(0, localX / width));
      const next =
        MIN_READER_TEXT_SCALE +
        ratio * (MAX_READER_TEXT_SCALE - MIN_READER_TEXT_SCALE);
      const snapped = Math.round(next * 20) / 20;
      setReaderTextScale(snapped);
    },
    [setReaderTextScale],
  );

  const sliderPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt: GestureResponderEvent) => {
          sliderStartXRef.current = evt.nativeEvent.locationX;
          updateScaleFromLocalX(evt.nativeEvent.locationX);
        },
        onPanResponderMove: (_evt, gestureState) => {
          updateScaleFromLocalX(sliderStartXRef.current + gestureState.dx);
        },
      }),
    [updateScaleFromLocalX],
  );

  const handleTrackLayout = (e: LayoutChangeEvent) => {
    sliderWidthRef.current = e.nativeEvent.layout.width;
  };

  const loadDetail = useCallback(
    async (isRefresh = false) => {
      if (!id) return;
      if (isRefresh) setRefreshing(true);
      else if (!cachedItem) setLoading(true);
      try {
        const country = (membership?.location.countryCode || "FR").toUpperCase();
        const department = (
          membership?.location.departmentCode || ""
        ).toUpperCase();
        const region = (
          membership?.location.regionCode ||
          resolveRegionCode(country, department)
        ).toUpperCase();
        const fresh = await fetchNewsById(id, { country, region, department });
        if (fresh) setItem(fresh);
      } catch {
        // Keep cached item gracefully
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [id, cachedItem, membership],
  );

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const gallery = useMemo(() => (item ? getNewsGallery(item) : []), [item]);
  const paragraphs = useMemo(() => {
    const raw = (item?.content ?? "").trim();
    if (!raw) return [];
    return raw
      .split(/\n\s*\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
  }, [item?.content]);

  const handleScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offsetX = e.nativeEvent.contentOffset.x;
    const idx = Math.round(offsetX / SCREEN_WIDTH);
    if (idx >= 0 && idx < gallery.length) {
      setActiveSlide(idx);
    }
  };

  const handleToggleFavorite = () => {
    if (!item) return;
    Haptics.selectionAsync().catch(() => {});
    toggleFavoriteNews(item);
  };

  const handleShare = async () => {
    if (!item || !membership) return;
    setSharing(true);
    setShareFeedback(null);
    try {
      const shareUrl = `${API_BASE_URL}/news/${encodeURIComponent(item.id)}`;
      const shareResult = await Share.share({
        title: item.title,
        message: `${item.title} — ${item.authorName} (${item.locationLabel})\n${item.summary}\n${shareUrl}`,
        url: shareUrl,
      });

      if (shareResult.action === Share.dismissedAction) return;

      const res = await shareNewsItem({
        newsId: item.id,
        memberAddress: membership.memberAddress,
      });
      setItem(res.item);

      if (res.newlyCredited) {
        let onChainTxHash: string | undefined;
        if (session && membership.mode === "onchain") {
          try {
            const rewardRes = await submitNewsShareReward({
              session,
              membership,
              newsId: item.id,
              title: item.title,
              authorName: item.authorName,
              authorAddress: item.authorAddress,
              countryCode: item.countryCode,
              regionCode: item.regionCode,
              departmentCode: item.departmentCode,
            });
            onChainTxHash = rewardRes.txHash;
          } catch {
            // Keep off-chain IRC credit
          }
        }

        recordActivity({
          id: `share-${item.id}-${Date.now()}`,
          title: t("dapp.ecosystem.news.sharedActivityTitle", {
            title: item.title,
          }),
          venueName: item.authorName,
          actionKind: "NEWS_SHARE",
          serviceId: 2,
          locationLabel: item.locationLabel,
          mode: onChainTxHash ? "onchain" : "poc_simulated",
          txHash: onChainTxHash,
          newsId: item.id,
          timestamp: new Date().toISOString(),
        });
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});

        const subDeltaStr = res.subIrcDelta.toFixed(1).replace(".", ",");
        setShareFeedback(
          onChainTxHash
            ? t("dapp.newsDetail.shareSuccessOnChain", {
                subDelta: subDeltaStr,
              })
            : t("dapp.newsDetail.shareSuccess", {
                subDelta: subDeltaStr,
              }),
        );
      } else {
        setShareFeedback(t("dapp.ecosystem.news.sharedAlreadyCredited"));
      }
      void refreshAll();
    } catch {
      // Ignore share cancellation
    } finally {
      setSharing(false);
    }
  };

  if (loading && !item) {
    return (
      <SafeAreaView
        style={[styles.safe, { backgroundColor: colors.background }]}
        edges={["top"]}
      >
        <View style={[styles.topHeader, { borderBottomColor: colors.border }]}>
          <Pressable
            onPress={() => router.back()}
            style={styles.headerIconBtn}
            hitSlop={8}
          >
            <ChevronLeft size={22} color={colors.text} strokeWidth={2.2} />
          </Pressable>
        </View>
        <View style={styles.centerWrap}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={[styles.mutedText, { color: colors.textMuted }]}>
            {t("common.loading")}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!item) {
    return (
      <SafeAreaView
        style={[styles.safe, { backgroundColor: colors.background }]}
        edges={["top"]}
      >
        <View style={[styles.topHeader, { borderBottomColor: colors.border }]}>
          <Pressable
            onPress={() => router.back()}
            style={styles.headerIconBtn}
            hitSlop={8}
          >
            <ChevronLeft size={22} color={colors.text} strokeWidth={2.2} />
          </Pressable>
        </View>
        <View style={styles.centerWrap}>
          <Megaphone size={34} color={colors.textMuted} />
          <Text style={[styles.notFoundTitle, { color: colors.text }]}>
            {t("dapp.newsDetail.notFoundTitle")}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const alreadyShared = Boolean(
    membership &&
      item.sharedBy?.some(
        (a) => a.toLowerCase() === membership.memberAddress.toLowerCase(),
      ),
  );
  const favorited = isFavoriteNews(item.id);
  const subIrcDisplay = (item.newsIrcScore ?? 0).toFixed(1);
  const breakdown = item.newsIrcBreakdown;
  const currentSlide = gallery[activeSlide] ?? gallery[0];

  const territoryLine = (item.locationLabel || "").trim().toUpperCase();
  const hasPracticalInfo = Boolean(
    item.practicalInfo?.venueAddress?.trim() ||
      item.practicalInfo?.openingHours?.trim() ||
      item.practicalInfo?.admission?.trim(),
  );

  const sliderProgressPct =
    ((readerTextScale - MIN_READER_TEXT_SCALE) /
      (MAX_READER_TEXT_SCALE - MIN_READER_TEXT_SCALE)) *
    100;

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      {/* Minimalist Top Bar: Back + AA + Bookmark + Share */}
      <View style={[styles.topHeader, { borderBottomColor: colors.border }]}>
        <Pressable
          onPress={() => router.back()}
          style={styles.headerIconBtn}
          hitSlop={8}
        >
          <ChevronLeft size={22} color={colors.text} strokeWidth={2.2} />
        </Pressable>

        <View style={styles.headerRightGroup}>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setTextSizeOpen((prev) => !prev);
            }}
            style={styles.headerIconBtn}
            hitSlop={6}
            accessibilityLabel={t("dapp.newsDetail.textSizeLabel")}
          >
            <View style={styles.aaIconRow}>
              <Text style={[styles.aaSmall, { color: colors.text }]}>A</Text>
              <Text style={[styles.aaLarge, { color: colors.text }]}>A</Text>
            </View>
          </Pressable>

          <Pressable
            onPress={handleToggleFavorite}
            style={styles.headerIconBtn}
            hitSlop={6}
            accessibilityLabel={
              favorited
                ? t("dapp.newsDetail.removeFavorite")
                : t("dapp.newsDetail.addFavorite")
            }
          >
            <Bookmark
              size={20}
              color={favorited ? colors.accent : colors.text}
              fill={favorited ? colors.accent : "transparent"}
              strokeWidth={1.9}
            />
          </Pressable>

          <Pressable
            disabled={sharing}
            onPress={() => void handleShare()}
            style={styles.headerIconBtn}
            hitSlop={6}
            accessibilityLabel={t("dapp.ecosystem.news.shareBtn")}
          >
            {sharing ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : alreadyShared ? (
              <Check size={20} color="#059669" strokeWidth={2.2} />
            ) : (
              <Share2 size={20} color={colors.text} strokeWidth={1.9} />
            )}
          </Pressable>
        </View>
      </View>

      {/* Theme-adaptive Text Size Slider Bar */}
      {textSizeOpen ? (
        <View
          style={[
            styles.textSizeBar,
            {
              backgroundColor: colors.background,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setReaderTextScale(readerTextScale - 0.1);
            }}
            style={styles.textSizeStepBtn}
            hitSlop={8}
            accessibilityLabel={t("dapp.newsDetail.decreaseTextSize")}
          >
            <Text style={[styles.sliderSmallA, { color: colors.text }]}>A</Text>
          </Pressable>

          <View
            onLayout={handleTrackLayout}
            style={styles.sliderTouchArea}
            {...sliderPanResponder.panHandlers}
          >
            <View
              style={[
                styles.sliderTrack,
                { backgroundColor: isDark ? "#404040" : "#E5E5E5" },
              ]}
            >
              <View
                style={[
                  styles.sliderFill,
                  {
                    backgroundColor: colors.accent,
                    width: `${sliderProgressPct}%`,
                  },
                ]}
              />
              <View
                style={[
                  styles.sliderThumb,
                  {
                    backgroundColor: colors.accent,
                    left: `${sliderProgressPct}%`,
                  },
                ]}
              />
            </View>
          </View>

          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setReaderTextScale(readerTextScale + 0.1);
            }}
            style={styles.textSizeStepBtn}
            hitSlop={8}
            accessibilityLabel={t("dapp.newsDetail.increaseTextSize")}
          >
            <Text style={[styles.sliderLargeA, { color: colors.text }]}>A</Text>
          </Pressable>
        </View>
      ) : null}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadDetail(true)}
            tintColor={colors.accent}
          />
        }
      >
        {/* Swipeable Image Carousel (no arrows, no 1/3, no zoom) */}
        <View style={styles.carouselWrap}>
          {gallery.length > 0 ? (
            <FlatList
              data={gallery}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              keyExtractor={(img, idx) => `${img.url}-${idx}`}
              onMomentumScrollEnd={handleScrollEnd}
              renderItem={({ item: img }) => (
                <AlizeImage
                  uri={img.url}
                  style={{ width: SCREEN_WIDTH, height: CAROUSEL_HEIGHT }}
                />
              )}
            />
          ) : (
            <View style={styles.heroFallback}>
              <Megaphone size={40} color="#A3A3A3" />
            </View>
          )}

          {/* Bottom-center overlaid dots */}
          {gallery.length > 1 ? (
            <View style={styles.dotsOverlayRow}>
              {gallery.map((_, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.dot,
                    {
                      backgroundColor:
                        idx === activeSlide
                          ? "#FFFFFF"
                          : "rgba(255,255,255,0.45)",
                    },
                  ]}
                />
              ))}
            </View>
          ) : null}
        </View>

        {currentSlide?.caption ? (
          <Text style={[styles.captionText, { color: colors.textMuted }]}>
            {currentSlide.caption}
          </Text>
        ) : null}

        <View style={styles.bodyPad}>
          {/* Territory uppercase kicker + Bold Title tightly grouped */}
          <View style={styles.headerBlock}>
            {territoryLine ? (
              <Text style={[styles.territoryLine, { color: colors.textMuted }]}>
                {territoryLine}
              </Text>
            ) : null}

            <Text
              style={[
                styles.title,
                {
                  color: colors.text,
                  fontSize: Math.round(23 * readerTextScale),
                  lineHeight: Math.round(27 * readerTextScale),
                },
              ]}
            >
              {item.title}
            </Text>
          </View>

          {/* Chapô */}
          <Text
            style={[
              styles.chapoText,
              {
                color: colors.text,
                fontSize: Math.round(15 * readerTextScale),
                lineHeight: Math.round(20.5 * readerTextScale),
              },
            ]}
          >
            {item.summary}
          </Text>

          {/* Date | Author line + Multi-paragraph plain editorial text tightly grouped */}
          <View style={styles.articleBodyBlock}>
            <Text style={[styles.dateAuthorLine, { color: colors.textMuted }]}>
              {formatNewsDateRange(item.startDate, item.endDate, locale)} |{" "}
              {item.authorName}
              {item.authorSigle ? ` (${item.authorSigle})` : ""}
            </Text>

            {paragraphs.length > 0 ? (
              <View style={styles.paragraphsWrap}>
                {paragraphs.map((p, idx) => (
                  <Text
                    key={idx}
                    style={[
                      styles.bodyText,
                      {
                        color: colors.textSecondary,
                        fontSize: Math.round(14.5 * readerTextScale),
                        lineHeight: Math.round(20.5 * readerTextScale),
                      },
                    ]}
                  >
                    {p}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>

          {/* Practical info: plain text, no box, no icons, no external link */}
          {hasPracticalInfo ? (
            <View style={styles.practicalPlainWrap}>
              <Text
                style={[
                  styles.practicalTitle,
                  {
                    color: colors.text,
                    fontSize: Math.round(14 * readerTextScale),
                  },
                ]}
              >
                {t("dapp.newsDetail.practicalInfoTitle")}
              </Text>
              {item.practicalInfo?.venueAddress?.trim() ? (
                <Text
                  style={[
                    styles.practicalLine,
                    {
                      color: colors.textSecondary,
                      fontSize: Math.round(13.5 * readerTextScale),
                      lineHeight: Math.round(19 * readerTextScale),
                    },
                  ]}
                >
                  <Text style={[styles.practicalLabel, { color: colors.text }]}>
                    {t("dapp.newsDetail.addressLabel")} :{" "}
                  </Text>
                  {item.practicalInfo.venueAddress}
                </Text>
              ) : null}
              {item.practicalInfo?.openingHours?.trim() ? (
                <Text
                  style={[
                    styles.practicalLine,
                    {
                      color: colors.textSecondary,
                      fontSize: Math.round(13.5 * readerTextScale),
                      lineHeight: Math.round(19 * readerTextScale),
                    },
                  ]}
                >
                  <Text style={[styles.practicalLabel, { color: colors.text }]}>
                    {t("dapp.newsDetail.hoursLabel")} :{" "}
                  </Text>
                  {item.practicalInfo.openingHours}
                </Text>
              ) : null}
              {item.practicalInfo?.admission?.trim() ? (
                <Text
                  style={[
                    styles.practicalLine,
                    {
                      color: colors.textSecondary,
                      fontSize: Math.round(13.5 * readerTextScale),
                      lineHeight: Math.round(19 * readerTextScale),
                    },
                  ]}
                >
                  <Text style={[styles.practicalLabel, { color: colors.text }]}>
                    {t("dapp.newsDetail.admissionLabel")} :{" "}
                  </Text>
                  {item.practicalInfo.admission}
                </Text>
              ) : null}
            </View>
          ) : null}

          {/* IRC ACTU card: white background with subtle shadow, no sparkle icon, no QR block */}
          <View
            style={[
              styles.ircActuCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                shadowOpacity: isDark ? 0 : 0.08,
              },
            ]}
          >
            <View style={styles.ircActuHead}>
              <Text style={[styles.ircActuTitle, { color: colors.text }]}>
                {t("dapp.newsDetail.subIrcTitle")}
              </Text>
              <View
                style={[styles.daoTag, { backgroundColor: colors.cardMuted }]}
              >
                <Text style={[styles.daoTagText, { color: colors.textMuted }]}>
                  DAO v{item.scoringConfigVersion ?? 1}
                </Text>
              </View>
            </View>

            <Text style={[styles.ircActuBigScore, { color: colors.text }]}>
              {subIrcDisplay}
            </Text>

            <View
              style={[
                styles.progressTrack,
                { backgroundColor: colors.cardMuted },
              ]}
            >
              <View
                style={[
                  styles.progressFill,
                  {
                    backgroundColor: colors.accent,
                    width: `${Math.min(100, Math.max(2, item.newsIrcScore ?? 0))}%`,
                  },
                ]}
              />
            </View>

            <View
              style={[
                styles.breakdownList,
                { borderTopColor: colors.border },
              ]}
            >
              <View style={styles.breakdownRow}>
                <View style={styles.breakdownLabelWrap}>
                  <ScanLine size={13} color={colors.accent} />
                  <Text
                    style={[
                      styles.breakdownLabel,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t("dapp.newsDetail.verifiedScans")}
                  </Text>
                </View>
                <Text style={[styles.breakdownVal, { color: colors.text }]}>
                  {breakdown?.scanCount ?? item.scanCount ?? 0}
                </Text>
              </View>

              <View style={styles.breakdownRow}>
                <View style={styles.breakdownLabelWrap}>
                  <Share2 size={13} color={colors.accent} />
                  <Text
                    style={[
                      styles.breakdownLabel,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t("dapp.newsDetail.verifiedShares")}
                  </Text>
                </View>
                <Text style={[styles.breakdownVal, { color: colors.text }]}>
                  {breakdown?.shareCount ?? item.shareCount ?? 0}
                </Text>
              </View>
            </View>

            <Text style={[styles.latentHint, { color: colors.textMuted }]}>
              {t("dapp.newsDetail.latentMultiplierHint")}
            </Text>

            <View style={styles.statusChipRow}>
              <View
                style={[
                  styles.statusChip,
                  { backgroundColor: colors.cardMuted },
                ]}
              >
                <ShieldCheck size={12} color="#059669" />
                <Text
                  style={[
                    styles.statusChipText,
                    { color: colors.textSecondary },
                  ]}
                >
                  {item.needsReview
                    ? t("dapp.home.news.statusUnvalidated")
                    : t("dapp.home.news.statusValidated")}
                </Text>
              </View>
            </View>
          </View>

          {shareFeedback ? (
            <Text style={styles.feedbackText}>{shareFeedback}</Text>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topHeader: {
    height: 48,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerRightGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  aaIconRow: {
    flexDirection: "row",
    alignItems: "baseline",
  },
  aaSmall: {
    fontSize: 12,
    fontWeight: "600",
  },
  aaLarge: {
    fontSize: 17,
    fontWeight: "600",
  },
  textSizeBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  textSizeStepBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  sliderSmallA: {
    fontSize: 15,
    fontWeight: "500",
  },
  sliderLargeA: {
    fontSize: 24,
    fontWeight: "500",
  },
  sliderTouchArea: {
    flex: 1,
    height: 32,
    justifyContent: "center",
  },
  sliderTrack: {
    height: 3,
    borderRadius: 2,
    position: "relative",
    justifyContent: "center",
  },
  sliderFill: {
    height: "100%",
    borderRadius: 2,
  },
  sliderThumb: {
    position: "absolute",
    top: -8,
    marginLeft: -9,
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  scroll: { flex: 1 },
  content: { paddingBottom: 40 },
  centerWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 24,
  },
  mutedText: { fontSize: 13 },
  notFoundTitle: { fontSize: 16, fontWeight: "700", textAlign: "center" },
  carouselWrap: {
    position: "relative",
    width: "100%",
    height: CAROUSEL_HEIGHT,
    overflow: "hidden",
  },
  heroFallback: {
    width: "100%",
    height: CAROUSEL_HEIGHT,
    backgroundColor: "#262626",
    alignItems: "center",
    justifyContent: "center",
  },
  dotsOverlayRow: {
    position: "absolute",
    bottom: 12,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  captionText: {
    fontSize: 11.5,
    fontStyle: "italic",
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  bodyPad: { padding: 20, gap: 12 },
  headerBlock: { gap: 4 },
  articleBodyBlock: { marginTop: 10, gap: 14 },
  territoryLine: {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.5,
  },
  title: {
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  chapoText: {
    fontWeight: "400",
  },
  dateAuthorLine: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  paragraphsWrap: { gap: 10 },
  bodyText: {},
  practicalPlainWrap: {
    paddingTop: 6,
    gap: 4,
  },
  practicalTitle: {
    fontWeight: "700",
    marginBottom: 2,
  },
  practicalLine: {},
  practicalLabel: {
    fontWeight: "600",
  },
  ircActuCard: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 18,
    gap: 12,
    shadowColor: "#000000",
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  ircActuHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  ircActuTitle: {
    fontSize: 12.5,
    fontWeight: "800",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  daoTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  daoTagText: {
    fontSize: 10.5,
    fontWeight: "600",
  },
  ircActuBigScore: {
    fontSize: 34,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  progressTrack: {
    height: 7,
    borderRadius: 4,
    overflow: "hidden",
  },
  progressFill: { height: "100%", borderRadius: 4 },
  breakdownList: {
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  breakdownRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  breakdownLabelWrap: { flexDirection: "row", alignItems: "center", gap: 6 },
  breakdownLabel: { fontSize: 12 },
  breakdownVal: {
    fontSize: 12.5,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  latentHint: { fontSize: 11.5, lineHeight: 17 },
  statusChipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  statusChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusChipText: { fontSize: 10.5, fontWeight: "600" },
  feedbackText: { color: "#059669", fontSize: 12.5, fontWeight: "600" },
});
