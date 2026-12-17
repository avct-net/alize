import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import QRCode from "react-native-qrcode-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import { Flag, QrCode, Target, Ticket, X } from "lucide-react-native";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useAuth } from "../../../src/context/AuthContext";
import { useDAppData } from "../../../src/context/DAppDataContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import {
  buildCampaignHighlightCards,
  type CampaignHighlightCard,
} from "../../../src/lib/campaignTypes";
import { useTheme } from "../../../src/theme/ThemeProvider";

export default function EcosystemCampaignScreen() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const { colors } = useTheme();
  const { membership } = useAuth();
  const { activeCampaign, loadingCampaign, refreshing, refreshAll } =
    useDAppData();

  const [qrCard, setQrCard] = useState<CampaignHighlightCard | null>(null);

  const cards = useMemo(() => {
    if (!activeCampaign || !membership) return [];
    return buildCampaignHighlightCards(activeCampaign, {
      countryCode: membership.location.countryCode,
      regionCode: membership.location.regionCode,
      departmentCode: membership.location.departmentCode,
    });
  }, [activeCampaign, membership]);

  if (!membership) return null;

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar
        title={t("dapp.ecosystem.menu.campaignTitle")}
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
        {loadingCampaign && !activeCampaign ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>
              {t("common.loading")}
            </Text>
          </View>
        ) : activeCampaign ? (
          <>
            {/* Dark Hero */}
            <View style={styles.heroCard}>
              <View style={styles.heroBadge}>
                <Flag size={13} color="#14C0EB" />
                <Text style={styles.heroBadgeText}>
                  {t("dapp.ecosystem.campaign.badgeActive", {
                    id: activeCampaign.campaignId,
                  })}
                </Text>
              </View>
              <Text style={styles.heroTitle}>
                {t("dapp.ecosystem.campaign.heroTitle")}
              </Text>
              <Text style={styles.heroSub}>
                {t("dapp.ecosystem.campaign.heroSubtitle")}
              </Text>

              <View style={styles.kpiGrid}>
                <View style={styles.kpiBox}>
                  <Text style={styles.kpiLabel}>
                    {t("dapp.ecosystem.campaign.metricEurRaised")}
                  </Text>
                  <Text style={styles.kpiVal}>
                    {Math.round(activeCampaign.eurRaised)} €
                  </Text>
                </View>
                <View style={styles.kpiBox}>
                  <Text style={styles.kpiLabel}>
                    {t("dapp.ecosystem.campaign.metricAlzeStaked")}
                  </Text>
                  <Text style={styles.kpiVal}>
                    {Math.round(activeCampaign.alzeStakedTotal)} ALZE
                  </Text>
                </View>
                <View style={styles.kpiBox}>
                  <Text style={styles.kpiLabel}>
                    {t("dapp.ecosystem.campaign.metricCouponsSold")}
                  </Text>
                  <Text style={styles.kpiVal}>
                    {activeCampaign.metrics.couponsSold}
                  </Text>
                </View>
                <View style={styles.kpiBox}>
                  <Text style={styles.kpiLabel}>
                    {t("dapp.ecosystem.campaign.metricDaoReady")}
                  </Text>
                  <Text style={styles.kpiVal}>
                    {activeCampaign.metrics.daoReadyStructuresCount}
                  </Text>
                </View>
              </View>
            </View>

            {/* Objectives */}
            <View
              style={[
                styles.sectionCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <View style={styles.sectionHeader}>
                <Target size={16} color={colors.accent} />
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  {t("dapp.ecosystem.campaign.objectivesTitle")}
                </Text>
              </View>
              <View style={styles.goalItem}>
                <Text style={[styles.goalTitle, { color: colors.text }]}>
                  {t("dapp.ecosystem.campaign.goal1Title")}
                </Text>
                <Text style={[styles.goalDesc, { color: colors.textMuted }]}>
                  {t("dapp.ecosystem.campaign.goal1Desc")}
                </Text>
              </View>
              <View style={styles.goalItem}>
                <Text style={[styles.goalTitle, { color: colors.text }]}>
                  {t("dapp.ecosystem.campaign.goal2Title")}
                </Text>
                <Text style={[styles.goalDesc, { color: colors.textMuted }]}>
                  {t("dapp.ecosystem.campaign.goal2Desc")}
                </Text>
              </View>
            </View>

            {/* Split Model B */}
            <View
              style={[
                styles.sectionCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <View style={styles.sectionHeader}>
                <Ticket size={16} color={colors.accent} />
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  {t("dapp.ecosystem.campaign.splitTitle")}
                </Text>
              </View>
              <Text style={[styles.splitLine, { color: colors.textSecondary }]}>
                •{" "}
                {t("dapp.ecosystem.campaign.splitCampaign", {
                  pct: activeCampaign.split.campaignShareBps / 100,
                })}
              </Text>
              <Text style={[styles.splitLine, { color: colors.textSecondary }]}>
                •{" "}
                {t("dapp.ecosystem.campaign.splitFoundation", {
                  pct: activeCampaign.split.foundationShareBps / 100,
                })}
              </Text>
              <Text style={[styles.splitLine, { color: colors.textSecondary }]}>
                •{" "}
                {t("dapp.ecosystem.campaign.splitStaking", {
                  pct: activeCampaign.split.stakingShareBps / 100,
                })}
              </Text>
              <Text style={[styles.noteText, { color: colors.textMuted }]}>
                {t("dapp.ecosystem.campaign.option2bDesc")}
              </Text>
            </View>

            {/* Campaign Actions & QR */}
            <View style={styles.actionsSection}>
              <Text style={[styles.actionsHeading, { color: colors.text }]}>
                {t("dapp.ecosystem.campaign.actionsTitle")}
              </Text>
              <Text style={[styles.actionsSub, { color: colors.textMuted }]}>
                {t("dapp.ecosystem.campaign.actionsSubtitle")}
              </Text>

              {cards.map((card) => (
                <Pressable
                  key={card.id}
                  onPress={() => setQrCard(card)}
                  style={[
                    styles.actionCard,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.actionCardText}>
                    <Text
                      style={[styles.actionTitle, { color: colors.text }]}
                    >
                      {locale === "fr" ? card.titleFr : card.titleEn}
                    </Text>
                    <Text
                      style={[styles.actionMeta, { color: colors.textMuted }]}
                    >
                      {locale === "fr" ? card.metaFr : card.metaEn}
                    </Text>
                    <Text
                      style={[
                        styles.actionDesc,
                        { color: colors.textSecondary },
                      ]}
                      numberOfLines={3}
                    >
                      {locale === "fr"
                        ? card.descriptionFr
                        : card.descriptionEn}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.qrBtn,
                      { backgroundColor: colors.cardMuted },
                    ]}
                  >
                    <QrCode size={22} color={colors.accent} />
                  </View>
                </Pressable>
              ))}
            </View>
          </>
        ) : (
          <View style={[styles.emptyBox, { borderColor: colors.border }]}>
            <Text style={[styles.emptyText, { color: colors.textMuted }]}>
              {t("dapp.home.activeCampaign.empty")}
            </Text>
          </View>
        )}
      </ScrollView>

      <Modal
        visible={Boolean(qrCard)}
        transparent
        animationType="fade"
        onRequestClose={() => setQrCard(null)}
      >
        {qrCard ? (
          <View style={styles.modalRoot}>
            <Pressable
              style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}
              onPress={() => setQrCard(null)}
            />
            <View
              style={[
                styles.modalCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <View style={styles.modalHeader}>
                <Text
                  style={[styles.modalTitle, { color: colors.text }]}
                  numberOfLines={2}
                >
                  {locale === "fr" ? qrCard.titleFr : qrCard.titleEn}
                </Text>
                <Pressable onPress={() => setQrCard(null)} hitSlop={8}>
                  <X size={20} color={colors.textMuted} />
                </Pressable>
              </View>
              <View style={styles.qrWhiteBox}>
                <QRCode
                  value={qrCard.qrPayload}
                  size={200}
                  ecl="L"
                  backgroundColor="#FFFFFF"
                  color="#0A0A0A"
                />
              </View>
              <Text style={[styles.qrHint, { color: colors.textMuted }]}>
                {qrCard.kind === "coupon_series"
                  ? t("dapp.home.activeCampaign.couponQrHint")
                  : t("dapp.home.activeCampaign.actionQrHint")}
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
  content: { padding: 20, paddingBottom: 36, gap: 16 },
  loadingWrap: { paddingVertical: 36, alignItems: "center", gap: 8 },
  loadingText: { fontSize: 12.5 },
  heroCard: {
    backgroundColor: "#0A0A0A",
    borderRadius: 20,
    padding: 18,
    gap: 10,
  },
  heroBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: "rgba(255,255,255,0.12)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  heroBadgeText: { color: "#FFFFFF", fontSize: 11, fontWeight: "600" },
  heroTitle: { color: "#FFFFFF", fontSize: 18, fontWeight: "700", lineHeight: 24 },
  heroSub: { color: "#A3A3A3", fontSize: 12.5, lineHeight: 18 },
  kpiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 6,
  },
  kpiBox: {
    width: "47.5%",
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 12,
    padding: 11,
  },
  kpiLabel: { color: "#A3A3A3", fontSize: 11 },
  kpiVal: { color: "#FFFFFF", fontSize: 17, fontWeight: "800", marginTop: 3 },
  sectionCard: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 10,
  },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  sectionTitle: { fontSize: 15, fontWeight: "700" },
  goalItem: { gap: 3 },
  goalTitle: { fontSize: 13.5, fontWeight: "700" },
  goalDesc: { fontSize: 12.5, lineHeight: 18 },
  splitLine: { fontSize: 12.5, lineHeight: 18 },
  noteText: { fontSize: 11.5, lineHeight: 17, marginTop: 4 },
  actionsSection: { gap: 10 },
  actionsHeading: { fontSize: 16, fontWeight: "700" },
  actionsSub: { fontSize: 12.5, lineHeight: 18 },
  actionCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  actionCardText: { flex: 1, gap: 4 },
  actionTitle: { fontSize: 14.5, fontWeight: "700" },
  actionMeta: { fontSize: 11.5, fontWeight: "500" },
  actionDesc: { fontSize: 12.5, lineHeight: 17 },
  qrBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyBox: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 16,
    padding: 22,
    alignItems: "center",
  },
  emptyText: { fontSize: 13 },
  modalRoot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  modalBackdrop: { ...StyleSheet.absoluteFill },
  modalCard: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 22,
    borderWidth: 1,
    padding: 20,
    alignItems: "center",
    gap: 14,
  },
  modalHeader: {
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  modalTitle: { flex: 1, fontSize: 15, fontWeight: "700" },
  qrWhiteBox: {
    backgroundColor: "#FFFFFF",
    padding: 14,
    borderRadius: 16,
  },
  qrHint: { fontSize: 12, textAlign: "center", lineHeight: 17 },
});
