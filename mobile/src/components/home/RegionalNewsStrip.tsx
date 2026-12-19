import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  Check,
  CircleArrowRight,
  Megaphone,
  Share2,
} from "lucide-react-native";
import { API_BASE_URL } from "../../config/env";
import { useI18n } from "../../i18n/I18nProvider";
import { shareNewsItem } from "../../lib/api";
import { resolveRegionCode } from "../../lib/geo";
import {
  formatNewsShortDate,
  getNewsGallery,
  sortNewsByMode,
  type NewsItem,
} from "../../lib/newsTypes";
import type { StoredMembership } from "../../lib/types";
import { useTheme } from "../../theme/ThemeProvider";
import { AlizeImage } from "../AlizeImage";

const MAX_HOME_NEWS = 6;

interface RegionalNewsStripProps {
  membership: StoredMembership;
  items: NewsItem[];
  loading: boolean;
  onSeeAll: () => void;
  onOpenNews?: (item: NewsItem) => void;
}

export function RegionalNewsStrip({
  membership,
  items,
  loading,
  onSeeAll,
  onOpenNews,
}: RegionalNewsStripProps) {
  const { locale, t } = useI18n();
  const { colors, isDark } = useTheme();
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [justSharedId, setJustSharedId] = useState<string | null>(null);

  const userRegionCode = useMemo(
    () =>
      membership.location.regionCode ||
      resolveRegionCode(
        membership.location.countryCode,
        membership.location.departmentCode,
      ),
    [
      membership.location.countryCode,
      membership.location.departmentCode,
      membership.location.regionCode,
    ],
  );

  const filteredItems = useMemo(() => {
    const sameRegion = items.filter(
      (item) =>
        Boolean(userRegionCode) &&
        Boolean(item.regionCode) &&
        item.regionCode === userRegionCode &&
        (item.countryCode || "FR") === membership.location.countryCode,
    );

    const pool = sameRegion.length >= MAX_HOME_NEWS ? sameRegion : items;
    return sortNewsByMode(pool, "relevance").slice(0, MAX_HOME_NEWS);
  }, [items, userRegionCode, membership.location.countryCode]);

  const handleQuickShare = async (item: NewsItem) => {
    setSharingId(item.id);
    try {
      const shareUrl = `${API_BASE_URL}/news/${encodeURIComponent(item.id)}`;
      const res = await Share.share({
        title: item.title,
        message: `${item.title} — ${item.authorName} (${item.locationLabel})\n${item.summary}\n${shareUrl}`,
        url: shareUrl,
      });
      if (res.action === Share.dismissedAction) return;

      try {
        await shareNewsItem({
          newsId: item.id,
          memberAddress: membership.memberAddress,
        });
      } catch {
        // Keep graceful share flow
      }

      setJustSharedId(item.id);
      setTimeout(() => {
        setJustSharedId((curr) => (curr === item.id ? null : curr));
      }, 2200);
    } catch {
      // Ignore share cancellation
    } finally {
      setSharingId(null);
    }
  };

  return (
    <View style={styles.section}>
      {/* Header */}
      <View style={styles.headerRow}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          {t("dapp.home.regionalNews.title")}
        </Text>
        <Pressable
          onPress={onSeeAll}
          style={({ pressed }) => [
            styles.seeAllBtn,
            { opacity: pressed ? 0.65 : 1 },
          ]}
        >
          <Text style={[styles.seeAllText, { color: colors.accent }]}>
            {t("dapp.home.regionalNews.seeAll")}
          </Text>
          <CircleArrowRight size={16} color={colors.accent} strokeWidth={1.9} />
        </Pressable>
      </View>

      {loading && filteredItems.length === 0 ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={[styles.loadingText, { color: colors.textMuted }]}>
            {t("common.loading")}
          </Text>
        </View>
      ) : filteredItems.length === 0 ? (
        <View style={[styles.emptyBox, { borderColor: colors.border }]}>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            {t("dapp.home.regionalNews.emptyForFilter")}
          </Text>
        </View>
      ) : (
        <FlatList
          horizontal
          data={filteredItems}
          keyExtractor={(item) => item.id}
          showsHorizontalScrollIndicator={false}
          snapToInterval={188}
          decelerationRate="fast"
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => {
            const subIrcDisplay = (item.newsIrcScore ?? 0).toFixed(1);
            const authorIrcDisplay = (item.authorIrcScore ?? 50).toFixed(1);
            const gallery = getNewsGallery(item);
            const coverUrl = gallery[0]?.url ?? item.imageUrl;
            const isSharing = sharingId === item.id;
            const isJustShared = justSharedId === item.id;

            return (
              <Pressable
                onPress={() => {
                  if (onOpenNews) onOpenNews(item);
                  else onSeeAll();
                }}
                style={({ pressed }) => [
                  styles.card,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: pressed ? 0.92 : 1,
                    shadowOpacity: isDark ? 0 : 0.08,
                  },
                ]}
              >
                <View
                  style={[
                    styles.bannerWrap,
                    { backgroundColor: colors.cardMuted },
                  ]}
                >
                  {coverUrl ? (
                    <AlizeImage uri={coverUrl} style={styles.bannerImg} />
                  ) : (
                    <View style={styles.bannerFallback}>
                      <Megaphone size={26} color="#D4D4D4" strokeWidth={1.6} />
                    </View>
                  )}
                </View>

                <View style={styles.cardBody}>
                  <View>
                    <Text
                      style={[styles.cardTitle, { color: colors.text }]}
                      numberOfLines={2}
                    >
                      {item.title}
                    </Text>
                    <Text
                      style={[styles.cardAuthor, { color: colors.textMuted }]}
                      numberOfLines={1}
                    >
                      {item.authorName}
                    </Text>
                    <Text
                      style={[styles.cardDate, { color: colors.textMuted }]}
                    >
                      {formatNewsShortDate(item.startDate, locale)}
                    </Text>
                  </View>

                  <View style={styles.cardFooter}>
                    <View>
                      <Text style={[styles.subIrcTiny, { color: colors.accent }]}>
                        {t("dapp.newsDetail.subIrcShort")}
                      </Text>
                      <View style={styles.ircScoresRow}>
                        <Text
                          style={[styles.ircScore, { color: colors.text }]}
                        >
                          {subIrcDisplay}
                        </Text>
                        <Text
                          style={[
                            styles.structureIrcSub,
                            { color: colors.textMuted },
                          ]}
                        >
                          {authorIrcDisplay}
                        </Text>
                      </View>
                    </View>
                    <Pressable
                      disabled={isSharing}
                      onPress={(e) => {
                        e.stopPropagation();
                        void handleQuickShare(item);
                      }}
                      hitSlop={6}
                      style={[
                        styles.shareIconBox,
                        {
                          backgroundColor: isJustShared
                            ? "rgba(5,150,105,0.12)"
                            : colors.cardMuted,
                          borderColor: isJustShared
                            ? "rgba(5,150,105,0.35)"
                            : colors.border,
                        },
                      ]}
                    >
                      {isSharing ? (
                        <ActivityIndicator size="small" color={colors.accent} />
                      ) : isJustShared ? (
                        <Check size={16} color="#059669" strokeWidth={2.2} />
                      ) : (
                        <Share2
                          size={16}
                          color={colors.textSecondary}
                          strokeWidth={2}
                        />
                      )}
                    </Pressable>
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  seeAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  seeAllText: {
    fontSize: 13,
    fontWeight: "600",
  },
  loadingWrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 28,
  },
  loadingText: { fontSize: 12.5 },
  emptyBox: {
    marginHorizontal: 20,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 16,
    padding: 18,
    alignItems: "center",
  },
  emptyText: { fontSize: 12.5, textAlign: "center" },
  listContent: {
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 10,
    gap: 12,
  },
  card: {
    width: 176,
    borderRadius: 18,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  bannerWrap: {
    width: "100%",
    height: 104,
    overflow: "hidden",
    position: "relative",
  },
  subIrcTiny: {
    fontSize: 9,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.3,
  },
  ircScoresRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  structureIrcSub: {
    fontSize: 11,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  bannerImg: {
    width: "100%",
    height: "100%",
  },
  bannerFallback: {
    width: "100%",
    height: "100%",
    backgroundColor: "#262626",
    alignItems: "center",
    justifyContent: "center",
  },
  cardBody: {
    flex: 1,
    justifyContent: "space-between",
    padding: 12,
    minHeight: 122,
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 17,
  },
  cardAuthor: {
    marginTop: 3,
    fontSize: 11,
  },
  cardDate: {
    marginTop: 3,
    fontSize: 10,
  },
  cardFooter: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  ircScore: {
    fontSize: 15,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  shareIconBox: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
