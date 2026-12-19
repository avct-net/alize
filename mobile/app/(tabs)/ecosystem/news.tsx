import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import QRCode from "react-native-qrcode-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  CalendarDays,
  MapPin,
  Megaphone,
  PlusCircle,
  QrCode,
  Share2,
  X,
} from "lucide-react-native";
import { AlizeImage } from "../../../src/components/AlizeImage";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { API_BASE_URL } from "../../../src/config/env";
import { useAuth } from "../../../src/context/AuthContext";
import { useDAppData } from "../../../src/context/DAppDataContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import { submitNewsShareReward } from "../../../src/lib/actionValidator";
import { shareNewsItem } from "../../../src/lib/api";
import { resolveRegionCode } from "../../../src/lib/geo";
import {
  computeNewsGeoScopeCounts,
  filterAndSortNews,
  formatNewsDateRange,
  getNewsGallery,
  NEWS_TYPE_VALUES,
  type NewsGeoScope,
  type NewsItem,
  type NewsType,
} from "../../../src/lib/newsTypes";
import { buildNewsActionQrPayload } from "../../../src/lib/qrPayload";
import { useTheme } from "../../../src/theme/ThemeProvider";

type NewsFilter = "all" | NewsType;

export default function EcosystemNewsScreen() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const { colors } = useTheme();
  const { session, membership } = useAuth();
  const {
    publicNews,
    loadingNews,
    canCreateNews,
    recordActivity,
    refreshing,
    refreshAll,
  } = useDAppData();

  const [typeFilter, setTypeFilter] = useState<NewsFilter>("all");
  const [geoScope, setGeoScope] = useState<NewsGeoScope>("country");
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: string; msg: string } | null>(null);
  const [qrModalNews, setQrModalNews] = useState<NewsItem | null>(null);

  const geoContext = useMemo(() => {
    const countryCode = (membership?.location.countryCode || "FR").toUpperCase();
    const departmentCode = (membership?.location.departmentCode || "").toUpperCase();
    const regionCode = (
      membership?.location.regionCode ||
      resolveRegionCode(countryCode, departmentCode)
    ).toUpperCase();
    return { countryCode, regionCode, departmentCode };
  }, [membership]);

  const availableNewsTypes = useMemo(() => {
    const present = new Set(publicNews.map((item) => item.newsType));
    return NEWS_TYPE_VALUES.filter((val) => present.has(val));
  }, [publicNews]);

  const effectiveTypeFilter: NewsFilter =
    typeFilter === "all" || availableNewsTypes.includes(typeFilter)
      ? typeFilter
      : "all";

  const geoCounts = useMemo(
    () => computeNewsGeoScopeCounts(publicNews, effectiveTypeFilter, geoContext),
    [publicNews, effectiveTypeFilter, geoContext],
  );

  // If the currently active territorial scope becomes empty (e.g. after switching newsType),
  // automatically fall back to the next non-empty broader scope.
  useEffect(() => {
    if (geoCounts[geoScope] > 0) return;
    if (geoScope === "dept") {
      if (geoCounts.region > 0) setGeoScope("region");
      else if (geoCounts.country > 0) setGeoScope("country");
    } else if (geoScope === "region" && geoCounts.country > 0) {
      setGeoScope("country");
    }
  }, [geoCounts, geoScope]);

  const filteredNews = useMemo(
    () =>
      filterAndSortNews(
        publicNews,
        effectiveTypeFilter,
        geoScope,
        geoContext,
        "relevance",
      ),
    [publicNews, effectiveTypeFilter, geoScope, geoContext],
  );

  if (!membership) return null;

  const countryLabel =
    geoContext.countryCode === "FR"
      ? t("dapp.ecosystem.news.inFrance")
      : t("dapp.ecosystem.news.inCountry", {
          country: membership.location.countryLabel || geoContext.countryCode,
        });

  const geoScopeOptions: { id: NewsGeoScope; label: string; count: number }[] = [
    {
      id: "country",
      label: countryLabel,
      count: geoCounts.country,
    },
    {
      id: "region",
      label: t("dapp.ecosystem.news.myRegionOnly"),
      count: geoCounts.region,
    },
    {
      id: "dept",
      label: t("dapp.ecosystem.news.myDepartment"),
      count: geoCounts.dept,
    },
  ];

  const handleShare = async (item: NewsItem) => {
    setSharingId(item.id);
    setToast(null);
    try {
      const shareUrl = `${API_BASE_URL}/news/${encodeURIComponent(item.id)}`;
      const shareResult = await Share.share({
        title: item.title,
        message: `${item.title} — ${item.authorName} (${item.locationLabel})\n${item.summary}\n${shareUrl}`,
        url: shareUrl,
      });

      if (shareResult.action === Share.dismissedAction) {
        return;
      }

      const res = await shareNewsItem({
        newsId: item.id,
        memberAddress: membership.memberAddress,
      });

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
            // Keep off-chain IRC/ICE credit if member isn't active on-chain or already claimed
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
        setToast({
          id: item.id,
          msg: onChainTxHash
            ? "Actualité partagée ! +2 ALZE • +0,8 % IRC • +1,2 % ICE crédités on-chain."
            : t("dapp.ecosystem.news.sharedBoostSuccess"),
        });
      } else {
        setToast({
          id: item.id,
          msg: t("dapp.ecosystem.news.sharedAlreadyCredited"),
        });
      }
      void refreshAll();
    } catch {
      // Ignore share cancellation/errors
    } finally {
      setSharingId(null);
    }
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar
        title={t("dapp.ecosystem.menu.newsTitle")}
        onBack={() => router.back()}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refreshAll()}
            tintColor={colors.accent}
          />
        }
      >
        {/* Phase 1 Create News CTA (gated by memberType + isActive / roles) */}
        {canCreateNews ? (
          <Pressable
            onPress={() => router.push("/(tabs)/ecosystem/news-create")}
            style={({ pressed }) => [
              styles.createBtn,
              {
                backgroundColor: colors.primaryBg,
                opacity: pressed ? 0.88 : 1,
              },
            ]}
          >
            <PlusCircle size={17} color={colors.primaryText} />
            <Text style={[styles.createBtnText, { color: colors.primaryText }]}>
              {t("dapp.home.news.createRowTitle")}
            </Text>
          </Pressable>
        ) : null}

        {/* Filter strip 1: News Type (only types with at least 1 news item) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {(["all", ...availableNewsTypes] as const).map((val) => {
            const active = effectiveTypeFilter === val;
            const label =
              val === "all"
                ? t("dapp.ecosystem.news.filterAll")
                : t(`dapp.ecosystem.news.types.${val}`);
            return (
              <Pressable
                key={val}
                onPress={() => setTypeFilter(val)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active
                      ? colors.primaryBg
                      : colors.cardMuted,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    {
                      color: active
                        ? colors.primaryText
                        : colors.textSecondary,
                    },
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Filter strip 2: Territorial scope (Mon département, Ma région, En France) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {geoScopeOptions.map((opt) => {
            const isEmpty = opt.count === 0;
            const active = !isEmpty && geoScope === opt.id;
            return (
              <Pressable
                key={opt.id}
                disabled={isEmpty}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setGeoScope(opt.id);
                }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: isEmpty
                      ? colors.cardMuted
                      : active
                        ? colors.accent
                        : colors.cardMuted,
                    opacity: isEmpty ? 0.42 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    {
                      color: isEmpty
                        ? colors.textMuted
                        : active
                          ? colors.accentText
                          : colors.textSecondary,
                    },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {loadingNews && filteredNews.length === 0 ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>
              {t("common.loading")}
            </Text>
          </View>
        ) : filteredNews.length === 0 ? (
          <View style={[styles.emptyBox, { borderColor: colors.border }]}>
            <Text style={[styles.emptyText, { color: colors.textMuted }]}>
              {t("dapp.ecosystem.news.empty")}
            </Text>
          </View>
        ) : (
          filteredNews.map((item) => {
            const alreadyShared = item.sharedBy?.some(
              (a) => a.toLowerCase() === membership.memberAddress.toLowerCase(),
            );
            const gallery = getNewsGallery(item);
            const coverUrl = gallery[0]?.url ?? item.imageUrl;
            const openDetail = () =>
              router.push({
                pathname: "/(tabs)/ecosystem/news-detail",
                params: { id: item.id },
              });

            return (
              <View
                key={item.id}
                style={[
                  styles.newsCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <Pressable onPress={openDetail} style={styles.heroWrap}>
                  {coverUrl ? (
                    <AlizeImage uri={coverUrl} style={styles.newsHero} />
                  ) : (
                    <View style={styles.newsHeroFallback}>
                      <Megaphone size={28} color="#A3A3A3" />
                    </View>
                  )}
                </Pressable>

                <View style={styles.newsBody}>
                  <View style={styles.newsMetaTop}>
                    <View
                      style={[
                        styles.typeBadge,
                        { backgroundColor: colors.cardMuted },
                      ]}
                    >
                      <Text
                        style={[
                          styles.typeBadgeText,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {t(`dapp.ecosystem.news.types.${item.newsType}`)}
                      </Text>
                    </View>
                    <Text style={[styles.ircTag, { color: colors.accent }]}>
                      {t("dapp.newsDetail.subIrcBadge", {
                        score: (item.newsIrcScore ?? 0).toFixed(1),
                      })}
                    </Text>
                  </View>

                  <Pressable onPress={openDetail}>
                    <Text style={[styles.newsTitle, { color: colors.text }]}>
                      {item.title}
                    </Text>
                  </Pressable>

                  <Text
                    style={[styles.newsAuthor, { color: colors.textSecondary }]}
                  >
                    {item.authorName}
                  </Text>

                  <View style={styles.metaRow}>
                    <View style={styles.metaItem}>
                      <CalendarDays size={12} color={colors.textMuted} />
                      <Text
                        style={[styles.metaText, { color: colors.textMuted }]}
                      >
                        {formatNewsDateRange(
                          item.startDate,
                          item.endDate,
                          locale,
                        )}
                      </Text>
                    </View>
                    <View style={styles.metaItem}>
                      <MapPin size={12} color={colors.textMuted} />
                      <Text
                        style={[styles.metaText, { color: colors.textMuted }]}
                      >
                        {item.locationLabel}
                      </Text>
                    </View>
                  </View>

                  <Pressable onPress={openDetail}>
                    <Text
                      style={[styles.summary, { color: colors.textSecondary }]}
                      numberOfLines={3}
                    >
                      {item.summary}
                    </Text>
                  </Pressable>

                  <View
                    style={[
                      styles.actionsRow,
                      { borderTopColor: colors.border },
                    ]}
                  >
                    <Pressable
                      disabled={sharingId === item.id}
                      onPress={() => void handleShare(item)}
                      style={[
                        styles.actionPill,
                        { backgroundColor: colors.cardMuted },
                      ]}
                    >
                      {sharingId === item.id ? (
                        <ActivityIndicator size="small" color={colors.accent} />
                      ) : (
                        <Share2 size={14} color={colors.text} />
                      )}
                      <Text
                        style={[styles.actionPillText, { color: colors.text }]}
                      >
                        {alreadyShared
                          ? t("dapp.ecosystem.news.sharedBtn")
                          : t("dapp.ecosystem.news.shareBtn")}
                        {item.shareCount > 0 ? ` (${item.shareCount})` : ""}
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => setQrModalNews(item)}
                      style={[
                        styles.actionPill,
                        { backgroundColor: colors.cardMuted },
                      ]}
                    >
                      <QrCode size={14} color={colors.accent} />
                      <Text
                        style={[
                          styles.actionPillText,
                          { color: colors.accent },
                        ]}
                      >
                        QR IRC/ICE
                      </Text>
                    </Pressable>
                  </View>

                  {toast?.id === item.id ? (
                    <Text style={[styles.toastText, { color: "#059669" }]}>
                      {toast.msg}
                    </Text>
                  ) : null}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* QR Modal */}
      <Modal
        visible={Boolean(qrModalNews)}
        transparent
        animationType="fade"
        onRequestClose={() => setQrModalNews(null)}
      >
        {qrModalNews ? (
          <View style={styles.modalRoot}>
            <Pressable
              style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}
              onPress={() => setQrModalNews(null)}
            />
            <View
              style={[
                styles.qrModalCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <View style={styles.qrModalHeader}>
                <Text
                  style={[styles.qrModalTitle, { color: colors.text }]}
                  numberOfLines={2}
                >
                  {qrModalNews.title}
                </Text>
                <Pressable onPress={() => setQrModalNews(null)} hitSlop={8}>
                  <X size={20} color={colors.textMuted} />
                </Pressable>
              </View>
              <View style={styles.qrWhiteBox}>
                <QRCode
                  value={buildNewsActionQrPayload(qrModalNews)}
                  size={200}
                  ecl="L"
                  backgroundColor="#FFFFFF"
                  color="#0A0A0A"
                />
              </View>
              <Text style={[styles.qrHint, { color: colors.textMuted }]}>
                {t("dapp.home.regionalNews.qrHint")}
              </Text>
            </View>
          </View>
        ) : null}
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 20, gap: 12 },
  createBtn: {
    borderRadius: 13,
    paddingVertical: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  createBtnText: { fontSize: 14, fontWeight: "600" },
  chipsRow: { gap: 8, paddingVertical: 2 },
  chip: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  chipText: { fontSize: 12, fontWeight: "600" },
  loadingWrap: { paddingVertical: 32, alignItems: "center", gap: 8 },
  loadingText: { fontSize: 12.5 },
  emptyBox: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 16,
    padding: 22,
    alignItems: "center",
  },
  emptyText: { fontSize: 13, textAlign: "center" },
  newsCard: {
    borderWidth: 1,
    borderRadius: 18,
    overflow: "hidden",
  },
  heroWrap: { position: "relative" },
  carouselBadge: {
    position: "absolute",
    right: 10,
    bottom: 10,
    backgroundColor: "rgba(0,0,0,0.75)",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  carouselBadgeText: { color: "#FFFFFF", fontSize: 10.5, fontWeight: "700" },
  subIrcPill: { flexDirection: "row", alignItems: "center", gap: 4 },
  authorMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  structureIrcSmall: { fontSize: 11, fontWeight: "600" },
  readMoreRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 2,
  },
  multBadge: { fontSize: 11, fontWeight: "700" },
  readMoreLink: { fontSize: 12, fontWeight: "700" },
  newsHero: { width: "100%", height: 150 },
  newsHeroFallback: {
    width: "100%",
    height: 110,
    backgroundColor: "#262626",
    alignItems: "center",
    justifyContent: "center",
  },
  newsBody: { padding: 15, gap: 8 },
  newsMetaTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  typeBadge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  typeBadgeText: { fontSize: 11, fontWeight: "600" },
  ircTag: { fontSize: 12, fontWeight: "700" },
  newsTitle: { fontSize: 16, fontWeight: "700", lineHeight: 21 },
  newsAuthor: { fontSize: 12.5, fontWeight: "600" },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontSize: 11.5 },
  summary: { fontSize: 13, lineHeight: 19 },
  actionsRow: {
    marginTop: 6,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
  },
  actionPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 11,
    paddingVertical: 9,
    paddingHorizontal: 10,
  },
  actionPillText: { fontSize: 12.5, fontWeight: "600" },
  toastText: { fontSize: 12, fontWeight: "600" },
  modalRoot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  modalBackdrop: { ...StyleSheet.absoluteFill },
  qrModalCard: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 22,
    borderWidth: 1,
    padding: 20,
    alignItems: "center",
    gap: 14,
  },
  qrModalHeader: {
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  qrModalTitle: { flex: 1, fontSize: 15, fontWeight: "700" },
  qrWhiteBox: {
    backgroundColor: "#FFFFFF",
    padding: 14,
    borderRadius: 16,
  },
  qrHint: { fontSize: 12, textAlign: "center", lineHeight: 17 },
});
