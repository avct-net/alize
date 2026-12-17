import React, { useCallback, useEffect, useState } from "react";
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Lock,
  Vault,
} from "lucide-react-native";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useAuth } from "../../../src/context/AuthContext";
import { useDAppData } from "../../../src/context/DAppDataContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import {
  fetchMemberSponsorships,
  type MemberSponsorshipsData,
} from "../../../src/lib/sponsorship";
import {
  ACTION_REWARD_ALZE,
  computeVaultBalanceSummary,
  MEMBERSHIP_BOOST_ALZE,
  MEMBERSHIP_RETURN_ALZE,
} from "../../../src/lib/vaultBalances";
import { useTheme } from "../../../src/theme/ThemeProvider";

export default function AccountVaultScreen() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const { colors } = useTheme();
  const { membership } = useAuth();
  const { scannedActivities } = useDAppData();

  const [spData, setSpData] = useState<MemberSponsorshipsData | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadVaultBalances = useCallback(async () => {
    if (!membership) return;
    try {
      const res = await fetchMemberSponsorships({
        memberAddress: membership.memberAddress,
        walletAddressHint: membership.walletAddress,
        boostBeneficiaryHint: membership.boostBeneficiaryName,
      });
      setSpData(res);
    } catch {
      // Keep previous data
    } finally {
      setRefreshing(false);
    }
  }, [membership]);

  useEffect(() => {
    void loadVaultBalances();
  }, [loadVaultBalances, scannedActivities.length]);

  useFocusEffect(
    useCallback(() => {
      void loadVaultBalances();
    }, [loadVaultBalances]),
  );

  if (!membership) return null;

  const { summary, rewardedActivities } = computeVaultBalanceSummary({
    membershipCreatedAt: membership.createdAt,
    sponsorshipData: spData,
    scannedActivities,
  });

  const {
    hasOnChainData,
    accountAlze: accountAlzeNum,
    vaultUnlockedAlze: vaultUnlockedNum,
    availableAlze: availableNum,
    lockedAlze: lockedNum,
    totalAlze: totalNum,
    probationDaysLeft,
  } = summary;

  const availableAlze = availableNum.toFixed(2);
  const lockedAlze = lockedNum.toFixed(2);
  const totalAlze = totalNum.toFixed(2);
  const isMembershipReturnLocked = lockedNum > 0;
  const bonusAlze = spData?.rules.parrainageBonusAlze ?? 5;

  const invitedFriendTxs = (spData?.invitedFriends ?? []).map((f) => ({
    id: `tx-ref-sponsor-${f.memberAddress}`,
    direction: "in" as const,
    label: `Prime parrainage • ${f.name}`,
    amount: `+${bonusAlze.toFixed(2)} ALZE`,
    badge: "Disponible" as string | undefined,
    date: new Date(f.registeredAtTs * 1000).toISOString(),
  }));

  const mySponsorBonusTx = spData?.mySponsor
    ? [
        {
          id: `tx-ref-received-${spData.mySponsor}`,
          direction: "in" as const,
          label: spData.mySponsorName
            ? `Prime parrainage reçue • ${spData.mySponsorName}`
            : "Prime de parrainage reçue",
          amount: `+${bonusAlze.toFixed(2)} ALZE`,
          badge: "Disponible" as string | undefined,
          date: membership.createdAt,
        },
      ]
    : [];

  const transactions = [
    ...rewardedActivities.map((act) => ({
      id: act.id,
      direction: "in" as const,
      label: t("dapp.account.sections.vaultTxActivity", { title: act.title }),
      amount: `+${ACTION_REWARD_ALZE.toFixed(2)} ALZE`,
      badge: undefined as string | undefined,
      date: act.timestamp,
    })),
    ...invitedFriendTxs,
    ...mySponsorBonusTx,
    ...(membership.boostBeneficiaryName
      ? [
          {
            id: "tx-boost",
            direction: "out" as const,
            label: `${t("dapp.account.sections.vaultTxBoost")} • ${membership.boostBeneficiaryName}`,
            amount: `${MEMBERSHIP_BOOST_ALZE.toFixed(2)} ALZE`,
            badge: undefined as string | undefined,
            date: membership.createdAt,
          },
        ]
      : []),
    {
      id: "tx-membership",
      direction: "in" as const,
      label: t("dapp.account.sections.vaultTxMembership"),
      amount: `+${MEMBERSHIP_RETURN_ALZE.toFixed(2)} ALZE`,
      badge: isMembershipReturnLocked
        ? t("dapp.account.sections.vaultTxProbationBadge")
        : undefined,
      date: membership.createdAt,
    },
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar
        title={t("dapp.account.menu.vaultTitle")}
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
              void loadVaultBalances();
            }}
            tintColor={colors.accent}
          />
        }
      >
        {/* Vault Balance Hero */}
        <View style={styles.heroCard}>
          <View style={styles.heroHeader}>
            <Vault size={16} color="#14C0EB" />
            <Text style={styles.heroLabel}>
              {t("dapp.account.sections.vaultAvailable")}
            </Text>
          </View>
          <View style={styles.balanceRow}>
            <Text style={styles.balanceVal}>{availableAlze}</Text>
            <Text style={styles.balanceUnit}>ALZE</Text>
          </View>
          {hasOnChainData ? (
            <Text style={styles.breakdownLine}>
              Compte actif : {accountAlzeNum.toFixed(2)} ALZE • Coffre
              déverrouillé : {vaultUnlockedNum.toFixed(2)} ALZE
            </Text>
          ) : null}

          {lockedNum > 0 ? (
            <View style={styles.lockedWrap}>
              <View style={styles.lockedPill}>
                <Lock size={12} color="#E5E5E5" />
                <Text style={styles.lockedPillText}>
                  {t("dapp.account.sections.vaultLocked")} : {lockedAlze} ALZE
                  {probationDaysLeft > 0
                    ? ` (${t("dapp.account.sections.vaultProbationDays", { days: probationDaysLeft })})`
                    : ""}
                </Text>
              </View>
              <Text style={styles.totalLine}>
                {t("dapp.account.sections.vaultTotal")} :{" "}
                <Text style={styles.totalBold}>{totalAlze} ALZE</Text>
              </Text>
            </View>
          ) : null}
        </View>

        {/* Transactions list */}
        <View style={styles.txSection}>
          <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>
            {t("dapp.account.sections.vaultTransactions")}
          </Text>

          <View
            style={[
              styles.txCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            {transactions.map((tx, idx) => (
              <View
                key={tx.id}
                style={[
                  styles.txRow,
                  idx > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: colors.border,
                  },
                ]}
              >
                <View
                  style={[
                    styles.txIcon,
                    {
                      backgroundColor:
                        tx.direction === "in"
                          ? "rgba(5, 150, 105, 0.14)"
                          : colors.cardMuted,
                    },
                  ]}
                >
                  {tx.direction === "in" ? (
                    <ArrowDownLeft size={16} color="#059669" />
                  ) : (
                    <ArrowUpRight size={16} color={colors.textSecondary} />
                  )}
                </View>

                <View style={styles.txMeta}>
                  <Text
                    style={[styles.txLabel, { color: colors.text }]}
                    numberOfLines={2}
                  >
                    {tx.label}
                  </Text>
                  <View style={styles.txSubRow}>
                    <Text style={[styles.txDate, { color: colors.textMuted }]}>
                      {new Date(tx.date).toLocaleDateString(
                        locale === "fr" ? "fr-FR" : "en-US",
                      )}
                    </Text>
                    {tx.badge ? (
                      <View
                        style={[
                          styles.probBadge,
                          { backgroundColor: colors.warningBg },
                        ]}
                      >
                        <Text
                          style={[
                            styles.probBadgeText,
                            { color: colors.warningText },
                          ]}
                        >
                          {tx.badge}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                <Text
                  style={[
                    styles.txAmount,
                    {
                      color:
                        tx.direction === "in"
                          ? "#059669"
                          : colors.textSecondary,
                    },
                  ]}
                >
                  {tx.amount}
                </Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 20, gap: 18 },
  heroCard: {
    backgroundColor: "#0A0A0A",
    borderRadius: 20,
    padding: 20,
    gap: 8,
  },
  heroHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  heroLabel: { color: "#A3A3A3", fontSize: 12.5, fontWeight: "600" },
  balanceRow: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  balanceVal: {
    color: "#FFFFFF",
    fontSize: 34,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  balanceUnit: { color: "#A3A3A3", fontSize: 14, fontWeight: "600" },
  breakdownLine: { color: "#A3A3A3", fontSize: 11.5 },
  lockedWrap: { marginTop: 6, gap: 6 },
  lockedPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  lockedPillText: { color: "#E5E5E5", fontSize: 11.5 },
  totalLine: { color: "#A3A3A3", fontSize: 11.5 },
  totalBold: { color: "#FFFFFF", fontWeight: "700" },
  txSection: { gap: 10 },
  sectionTitle: { fontSize: 12, fontWeight: "700", textTransform: "uppercase" },
  txCard: {
    borderWidth: 1,
    borderRadius: 18,
    overflow: "hidden",
  },
  txRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  txIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  txMeta: { flex: 1, minWidth: 0, gap: 3 },
  txLabel: { fontSize: 13, fontWeight: "600" },
  txSubRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  txDate: { fontSize: 11 },
  probBadge: { borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  probBadgeText: { fontSize: 10, fontWeight: "700" },
  txAmount: { fontSize: 12.5, fontWeight: "700" },
});
