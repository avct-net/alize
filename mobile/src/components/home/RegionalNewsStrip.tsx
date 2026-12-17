import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import {
  CalendarDays,
  CircleArrowRight,
  MapPin,
  Megaphone,
  QrCode,
  X,
} from "lucide-react-native";
import { useI18n } from "../../i18n/I18nProvider";
import { resolveRegionCode } from "../../lib/geo";
import {
  formatNewsDateRange,
  formatNewsShortDate,
  type NewsItem,
} from "../../lib/newsTypes";
import { buildNewsActionQrPayload } from "../../lib/qrPayload";
import type { StoredMembership } from "../../lib/types";
import { useTheme } from "../../theme/ThemeProvider";
import { AlizeImage } from "../AlizeImage";

const MAX_HOME_NEWS = 6;

interface RegionalNewsStripProps {
  membership: StoredMembership;
  items: NewsItem[];
  loading: boolean;
  onSeeAll: () => void;
}

export function RegionalNewsStrip({
  membership,
  items,
  loading,
  onSeeAll,
}: RegionalNewsStripProps) {
  const { locale, t } = useI18n();
  const { colors, isDark } = useTheme();
  const [selectedNews, setSelectedNews] = useState<NewsItem | null>(null);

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

    const sortByIrcDesc = (a: NewsItem, b: NewsItem) => {
      const diff = (b.authorIrcScore ?? 0) - (a.authorIrcScore ?? 0);
      if (diff !== 0) return diff;
      return (
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    };

    const pool = sameRegion.length >= MAX_HOME_NEWS ? sameRegion : items;
    return [...pool].sort(sortByIrcDesc).slice(0, MAX_HOME_NEWS);
  }, [items, userRegionCode, membership.location.countryCode]);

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
            const ircDisplay = (item.authorIrcScore ?? 50).toFixed(1);

            return (
              <Pressable
                onPress={() => setSelectedNews(item)}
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
                  {item.imageUrl ? (
                    <AlizeImage uri={item.imageUrl} style={styles.bannerImg} />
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
                    <Text
                      style={[styles.ircScore, { color: colors.text }]}
                    >
                      {ircDisplay}
                    </Text>
                    <View style={styles.miniQrBox}>
                      <QrCode size={22} color="#0A0A0A" strokeWidth={2} />
                    </View>
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      )}

      {/* Detail + enlarged QR Modal */}
      <Modal
        visible={Boolean(selectedNews)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedNews(null)}
      >
        {selectedNews ? (
          <View style={styles.modalRoot}>
            <Pressable
              style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}
              onPress={() => setSelectedNews(null)}
            />
            <View
              style={[
                styles.modalCard,
                {
                  backgroundColor: colors.background,
                  borderColor: colors.border,
                },
              ]}
            >
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.modalHero}>
                  {selectedNews.imageUrl ? (
                    <AlizeImage
                      uri={selectedNews.imageUrl}
                      style={styles.bannerImg}
                    />
                  ) : (
                    <View style={styles.bannerFallback}>
                      <Megaphone size={36} color="#D4D4D4" />
                    </View>
                  )}
                  <Pressable
                    onPress={() => setSelectedNews(null)}
                    style={styles.modalCloseBtn}
                    hitSlop={8}
                  >
                    <X size={18} color="#FFFFFF" />
                  </Pressable>
                  <View style={styles.modalIrcPill}>
                    <Text style={styles.modalIrcText}>
                      IRC {(selectedNews.authorIrcScore ?? 50).toFixed(1)}
                    </Text>
                  </View>
                </View>

                <View style={styles.modalBody}>
                  <Text style={[styles.modalTitle, { color: colors.text }]}>
                    {selectedNews.title}
                  </Text>
                  <Text
                    style={[
                      styles.modalAuthor,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {selectedNews.authorName}
                  </Text>

                  <View style={styles.modalMetaRow}>
                    <View style={styles.modalMetaItem}>
                      <CalendarDays size={13} color={colors.textMuted} />
                      <Text
                        style={[
                          styles.modalMetaText,
                          { color: colors.textMuted },
                        ]}
                      >
                        {formatNewsDateRange(
                          selectedNews.startDate,
                          selectedNews.endDate,
                          locale,
                        )}
                      </Text>
                    </View>
                    <View style={styles.modalMetaItem}>
                      <MapPin size={13} color={colors.textMuted} />
                      <Text
                        style={[
                          styles.modalMetaText,
                          { color: colors.textMuted },
                        ]}
                      >
                        {selectedNews.locationLabel}
                      </Text>
                    </View>
                  </View>

                  <Text
                    style={[
                      styles.modalSummary,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {selectedNews.summary}
                  </Text>

                  <View
                    style={[
                      styles.qrSection,
                      {
                        backgroundColor: colors.cardMuted,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.largeQrBox}>
                      <QRCode
                        value={buildNewsActionQrPayload(selectedNews)}
                        size={164}
                        ecl="L"
                        backgroundColor="#FFFFFF"
                        color="#0A0A0A"
                      />
                    </View>
                    <Text
                      style={[styles.qrHint, { color: colors.textMuted }]}
                    >
                      {t("dapp.home.regionalNews.qrHint")}
                    </Text>
                  </View>

                  <Pressable
                    onPress={() => {
                      setSelectedNews(null);
                      onSeeAll();
                    }}
                    style={({ pressed }) => [
                      styles.modalCta,
                      {
                        backgroundColor: colors.primaryBg,
                        opacity: pressed ? 0.88 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.modalCtaText,
                        { color: colors.primaryText },
                      ]}
                    >
                      {t("dapp.home.regionalNews.openInEcosystem")}
                    </Text>
                  </Pressable>
                </View>
              </ScrollView>
            </View>
          </View>
        ) : null}
      </Modal>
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
  miniQrBox: {
    backgroundColor: "#FFFFFF",
    padding: 4,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  modalRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  modalCard: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    maxHeight: "88%",
    overflow: "hidden",
  },
  modalHero: {
    height: 180,
    width: "100%",
    position: "relative",
  },
  modalCloseBtn: {
    position: "absolute",
    top: 12,
    right: 12,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(0,0,0,0.72)",
    alignItems: "center",
    justifyContent: "center",
  },
  modalIrcPill: {
    position: "absolute",
    bottom: 12,
    left: 12,
    backgroundColor: "rgba(0,0,0,0.8)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  modalIrcText: {
    color: "#14C0EB",
    fontSize: 11.5,
    fontWeight: "700",
  },
  modalBody: {
    padding: 20,
    paddingBottom: 32,
    gap: 10,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "700",
    lineHeight: 22,
  },
  modalAuthor: {
    fontSize: 13,
    fontWeight: "600",
  },
  modalMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  modalMetaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  modalMetaText: {
    fontSize: 12,
  },
  modalSummary: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  qrSection: {
    marginTop: 6,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    alignItems: "center",
    gap: 10,
  },
  largeQrBox: {
    backgroundColor: "#FFFFFF",
    padding: 12,
    borderRadius: 14,
  },
  qrHint: {
    fontSize: 11.5,
    textAlign: "center",
    lineHeight: 16,
  },
  modalCta: {
    marginTop: 6,
    borderRadius: 13,
    paddingVertical: 14,
    alignItems: "center",
  },
  modalCtaText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
