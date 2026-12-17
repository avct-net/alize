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
import { CircleArrowRight, Flag, QrCode, X } from "lucide-react-native";
import { useI18n } from "../../i18n/I18nProvider";
import {
  buildCampaignHighlightCards,
  type ActiveCampaignData,
  type CampaignHighlightCard,
} from "../../lib/campaignTypes";
import type { StoredMembership } from "../../lib/types";
import { useTheme } from "../../theme/ThemeProvider";
import { AlizeImage } from "../AlizeImage";

interface ActiveCampaignStripProps {
  membership: StoredMembership;
  campaign: ActiveCampaignData | null;
  loading: boolean;
  onSeeAll: () => void;
}

export function ActiveCampaignStrip({
  membership,
  campaign,
  loading,
  onSeeAll,
}: ActiveCampaignStripProps) {
  const { locale, t } = useI18n();
  const { colors, isDark } = useTheme();
  const [selectedCard, setSelectedCard] =
    useState<CampaignHighlightCard | null>(null);

  const cards = useMemo(() => {
    if (!campaign) return [];
    return buildCampaignHighlightCards(campaign, {
      countryCode: membership.location.countryCode,
      regionCode: membership.location.regionCode,
      departmentCode: membership.location.departmentCode,
    });
  }, [
    campaign,
    membership.location.countryCode,
    membership.location.regionCode,
    membership.location.departmentCode,
  ]);

  return (
    <View style={styles.section}>
      {/* Header */}
      <View style={styles.headerRow}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          {t("dapp.home.activeCampaign.title")}
        </Text>
        <Pressable
          onPress={onSeeAll}
          style={({ pressed }) => [
            styles.seeAllBtn,
            { opacity: pressed ? 0.65 : 1 },
          ]}
        >
          <Text style={[styles.seeAllText, { color: colors.accent }]}>
            {t("dapp.home.activeCampaign.seeAll")}
          </Text>
          <CircleArrowRight size={16} color={colors.accent} strokeWidth={1.9} />
        </Pressable>
      </View>

      {loading && cards.length === 0 ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={[styles.loadingText, { color: colors.textMuted }]}>
            {t("common.loading")}
          </Text>
        </View>
      ) : cards.length === 0 ? (
        <View style={[styles.emptyBox, { borderColor: colors.border }]}>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            {t("dapp.home.activeCampaign.empty")}
          </Text>
        </View>
      ) : (
        <FlatList
          horizontal
          data={cards}
          keyExtractor={(card) => card.id}
          showsHorizontalScrollIndicator={false}
          snapToInterval={188}
          decelerationRate="fast"
          contentContainerStyle={styles.listContent}
          renderItem={({ item: card }) => {
            const title = locale === "fr" ? card.titleFr : card.titleEn;
            const subtitle =
              locale === "fr" ? card.subtitleFr : card.subtitleEn;
            const meta = locale === "fr" ? card.metaFr : card.metaEn;

            return (
              <Pressable
                onPress={() => setSelectedCard(card)}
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
                  <AlizeImage uri={card.imageUrl} style={styles.bannerImg} />
                </View>

                <View style={styles.cardBody}>
                  <View>
                    <Text
                      style={[styles.cardTitle, { color: colors.text }]}
                      numberOfLines={2}
                    >
                      {title}
                    </Text>
                    <Text
                      style={[styles.cardSub, { color: colors.textMuted }]}
                      numberOfLines={1}
                    >
                      {subtitle}
                    </Text>
                    <Text
                      style={[styles.cardMeta, { color: colors.textMuted }]}
                      numberOfLines={1}
                    >
                      {meta}
                    </Text>
                  </View>

                  <View style={styles.cardFooter}>
                    <Text style={[styles.metric, { color: colors.text }]}>
                      {card.metricDisplay}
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

      {/* Detail Modal */}
      <Modal
        visible={Boolean(selectedCard && campaign)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedCard(null)}
      >
        {selectedCard && campaign ? (
          <View style={styles.modalRoot}>
            <Pressable
              style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}
              onPress={() => setSelectedCard(null)}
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
                  <AlizeImage
                    uri={selectedCard.imageUrl}
                    style={styles.bannerImg}
                  />
                  <Pressable
                    onPress={() => setSelectedCard(null)}
                    style={styles.modalCloseBtn}
                    hitSlop={8}
                  >
                    <X size={18} color="#FFFFFF" />
                  </Pressable>
                  <View style={styles.modalBadgePill}>
                    <Flag size={12} color="#14C0EB" />
                    <Text style={styles.modalBadgeText}>
                      {t("dapp.ecosystem.campaign.badgeActive", {
                        id: campaign.campaignId,
                      })}
                    </Text>
                  </View>
                </View>

                <View style={styles.modalBody}>
                  <Text style={[styles.modalTitle, { color: colors.text }]}>
                    {locale === "fr"
                      ? selectedCard.titleFr
                      : selectedCard.titleEn}
                  </Text>
                  <Text
                    style={[styles.modalSub, { color: colors.textSecondary }]}
                  >
                    {locale === "fr"
                      ? selectedCard.subtitleFr
                      : selectedCard.subtitleEn}
                  </Text>
                  <Text style={[styles.modalMeta, { color: colors.textMuted }]}>
                    {locale === "fr" ? selectedCard.metaFr : selectedCard.metaEn}
                  </Text>
                  <Text
                    style={[
                      styles.modalDesc,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {locale === "fr"
                      ? selectedCard.descriptionFr
                      : selectedCard.descriptionEn}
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
                        value={selectedCard.qrPayload}
                        size={164}
                        ecl="L"
                        backgroundColor="#FFFFFF"
                        color="#0A0A0A"
                      />
                    </View>
                    <Text
                      style={[styles.qrHint, { color: colors.textMuted }]}
                    >
                      {selectedCard.kind === "coupon_series"
                        ? t("dapp.home.activeCampaign.couponQrHint")
                        : t("dapp.home.activeCampaign.actionQrHint")}
                    </Text>
                  </View>

                  <Pressable
                    onPress={() => {
                      setSelectedCard(null);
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
                      {t("dapp.home.activeCampaign.openInEcosystem")}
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
  seeAllText: { fontSize: 13, fontWeight: "600" },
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
  bannerImg: { width: "100%", height: "100%" },
  cardBody: {
    flex: 1,
    justifyContent: "space-between",
    padding: 12,
    minHeight: 122,
  },
  cardTitle: { fontSize: 13, fontWeight: "700", lineHeight: 17 },
  cardSub: { marginTop: 3, fontSize: 11 },
  cardMeta: { marginTop: 3, fontSize: 10 },
  cardFooter: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  metric: {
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
  modalRoot: { flex: 1, justifyContent: "flex-end" },
  modalBackdrop: { ...StyleSheet.absoluteFill },
  modalCard: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    maxHeight: "88%",
    overflow: "hidden",
  },
  modalHero: { height: 180, width: "100%", position: "relative" },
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
  modalBadgePill: {
    position: "absolute",
    bottom: 12,
    left: 12,
    backgroundColor: "rgba(0,0,0,0.8)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  modalBadgeText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "600",
  },
  modalBody: { padding: 20, paddingBottom: 32, gap: 8 },
  modalTitle: { fontSize: 17, fontWeight: "700", lineHeight: 22 },
  modalSub: { fontSize: 13, fontWeight: "600" },
  modalMeta: { fontSize: 11.5 },
  modalDesc: { marginTop: 4, fontSize: 13.5, lineHeight: 20 },
  qrSection: {
    marginTop: 8,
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
  qrHint: { fontSize: 11.5, textAlign: "center", lineHeight: 16 },
  modalCta: {
    marginTop: 8,
    borderRadius: 13,
    paddingVertical: 14,
    alignItems: "center",
  },
  modalCtaText: { fontSize: 14, fontWeight: "600" },
});
