import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ArrowRight,
  HeartHandshake,
  UserCheck,
} from "lucide-react-native";
import { InviteFriendCard } from "../../../src/components/InviteFriendCard";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useAuth } from "../../../src/context/AuthContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import {
  fetchMemberSponsorships,
  type MemberSponsorshipsData,
} from "../../../src/lib/sponsorship";
import { useTheme } from "../../../src/theme/ThemeProvider";

export default function AccountSponsorshipScreen() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const { colors } = useTheme();
  const { membership } = useAuth();

  const [data, setData] = useState<MemberSponsorshipsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    if (!membership) return;
    try {
      const res = await fetchMemberSponsorships({
        memberAddress: membership.memberAddress,
        boostBeneficiaryHint: membership.boostBeneficiaryName,
      });
      setData(res);
    } catch {
      // Keep previous data
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [membership]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (!membership) return null;

  const shareLabel =
    membership.donationShareBps === 0
      ? t("boost.zeroPercentLoan")
      : `${(membership.donationShareBps ?? 0) / 100}%`;

  const delegations = data?.delegations ?? [];
  const invitedFriends = data?.invitedFriends ?? [];
  const boostDelegation = delegations.find((d) => d.kind === "boost");
  const directSoutiens = delegations.filter((d) => d.kind !== "boost");
  const bonusAlze = data?.rules.parrainageBonusAlze ?? 5;
  const dateLocale = locale === "fr" ? "fr-FR" : "en-US";

  const totalCount =
    (membership.boostBeneficiaryName || boostDelegation ? 1 : 0) +
    directSoutiens.length +
    invitedFriends.length;

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar
        title={t("dapp.account.menu.sponsorshipTitle")}
        onBack={() => router.back()}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadData();
            }}
            tintColor={colors.accent}
          />
        }
      >
        {/* 1.1 Invite Friend Card (above all active sponsorships) */}
        <InviteFriendCard
          variant="full"
          memberAddress={membership.memberAddress}
          bonusAlze={bonusAlze}
          usedQuota={data?.quota.usedInCurrentWindow}
          capQuota={data?.rules.sponsorshipCap ?? 10}
          isMemberActive={
            data?.onChain
              ? data.isMemberActive
              : membership.isActive !== false
          }
        />

        {/* Consolidated Active Sponsorships Header */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Parrainages en cours ({totalCount})
          </Text>
          {loading ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : null}
        </View>

        {/* Membership Boost Sponsorship */}
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={styles.heroRow}>
              <HeartHandshake size={15} color="#14C0EB" />
              <Text style={styles.heroLabel}>
                {t("dapp.account.sections.boostRowTitle")}
              </Text>
            </View>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>
                {t("dapp.account.sections.boostRowBadge")}
              </Text>
            </View>
          </View>

          {boostDelegation || membership.boostBeneficiaryName ? (
            <View style={styles.beneficiaryBlock}>
              <Text style={styles.beneficiaryName}>
                {boostDelegation?.beneficiaryName ||
                  membership.boostBeneficiaryName}
              </Text>
              <View style={styles.subRow}>
                <Text style={styles.subText}>
                  {t("dapp.account.sections.boostRowSub", {
                    share: boostDelegation
                      ? boostDelegation.donationShareBps === 0
                        ? t("boost.zeroPercentLoan")
                        : `${boostDelegation.donationShareBps / 100}%`
                      : shareLabel,
                  })}
                </Text>
                <Text style={styles.alzeText}>
                  {boostDelegation
                    ? `${boostDelegation.totalAlze.toFixed(1)} ALZE`
                    : "11.2 ALZE"}
                </Text>
              </View>
            </View>
          ) : (
            <Text style={styles.emptyText}>
              {t("dapp.account.sections.boostEmpty")}
            </Text>
          )}
        </View>

        {/* Direct Soutiens + Invited Friends (all consolidated) */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.cardHeadRow}>
            <Text style={[styles.cardTitle, { color: colors.textMuted }]}>
              Soutiens directs & amis parrainés
            </Text>
            <Pressable
              onPress={() =>
                router.push("/(tabs)/ecosystem/sponsorship", {
                  withAnchor: true,
                })
              }
              style={styles.ecoLink}
            >
              <Text style={[styles.ecoLinkText, { color: colors.accent }]}>
                Soutenir
              </Text>
              <ArrowRight size={13} color={colors.accent} />
            </Pressable>
          </View>

          {directSoutiens.length === 0 && invitedFriends.length === 0 ? (
            <Text style={[styles.cardDesc, { color: colors.textMuted }]}>
              {t("dapp.account.sections.otherSponsorshipsEmpty")}
            </Text>
          ) : (
            <View style={styles.list}>
              {directSoutiens.map((item) => (
                <View
                  key={`soutien-${item.beneficiaryAddress}`}
                  style={[
                    styles.itemRow,
                    {
                      backgroundColor: colors.cardMuted,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.itemLeft}>
                    <View style={styles.itemTitleRow}>
                      <Text
                        style={[styles.itemName, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {item.beneficiaryName}
                      </Text>
                      <View style={styles.soutienPill}>
                        <Text style={styles.soutienPillText}>Soutien</Text>
                      </View>
                    </View>
                    <Text style={[styles.itemMeta, { color: colors.textMuted }]}>
                      Don {item.donationShareBps / 100}% •{" "}
                      {item.lockEndTs > 0
                        ? `déblocage ${new Date(item.lockEndTs * 1000).toLocaleDateString(dateLocale)}`
                        : `${data?.rules.soutienLockDays ?? 321} j`}
                    </Text>
                  </View>
                  <Text style={[styles.itemAmount, { color: colors.text }]}>
                    {item.totalAlze.toFixed(1)} ALZE
                  </Text>
                </View>
              ))}

              {invitedFriends.map((friend) => (
                <View
                  key={`friend-${friend.memberAddress}`}
                  style={[
                    styles.itemRow,
                    {
                      backgroundColor: colors.cardMuted,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.itemLeft}>
                    <View style={styles.itemTitleRow}>
                      <UserCheck size={14} color={colors.accent} />
                      <Text
                        style={[styles.itemName, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {friend.name}
                      </Text>
                      <View style={styles.friendPill}>
                        <Text style={styles.friendPillText}>Ami invité</Text>
                      </View>
                    </View>
                    <Text style={[styles.itemMeta, { color: colors.textMuted }]}>
                      Adhésion le{" "}
                      {new Date(friend.registeredAtTs * 1000).toLocaleDateString(
                        dateLocale,
                      )}
                    </Text>
                  </View>
                  <Text style={styles.friendBonus}>+{bonusAlze} ALZE</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 20, paddingBottom: 36, gap: 15 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "700",
  },
  heroCard: {
    backgroundColor: "#0A0A0A",
    borderRadius: 18,
    padding: 18,
    gap: 12,
  },
  heroTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  heroRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  heroLabel: { color: "#14C0EB", fontSize: 12, fontWeight: "700" },
  badge: {
    backgroundColor: "rgba(255,255,255,0.14)",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  badgeText: { color: "#FFFFFF", fontSize: 10.5, fontWeight: "600" },
  beneficiaryBlock: { gap: 4 },
  beneficiaryName: { color: "#FFFFFF", fontSize: 18, fontWeight: "700" },
  subRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  subText: { color: "#D4D4D4", fontSize: 12 },
  alzeText: { color: "#FFFFFF", fontSize: 12.5, fontWeight: "700" },
  emptyText: { color: "#D4D4D4", fontSize: 12.5, lineHeight: 18 },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  cardHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  cardTitle: { fontSize: 12.5, fontWeight: "700" },
  ecoLink: { flexDirection: "row", alignItems: "center", gap: 4 },
  ecoLinkText: { fontSize: 12.5, fontWeight: "700" },
  cardDesc: { fontSize: 12.5, lineHeight: 18 },
  list: { gap: 9 },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  itemLeft: { flex: 1, minWidth: 0, gap: 3 },
  itemTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  itemName: { fontSize: 13.5, fontWeight: "700", flexShrink: 1 },
  itemMeta: { fontSize: 11.5 },
  itemAmount: { fontSize: 13, fontWeight: "700" },
  soutienPill: {
    backgroundColor: "#059669",
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  soutienPillText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" },
  friendPill: {
    backgroundColor: "#0284C7",
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  friendPillText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" },
  friendBonus: { fontSize: 13, fontWeight: "700", color: "#059669" },
});
