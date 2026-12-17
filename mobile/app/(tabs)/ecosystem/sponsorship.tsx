import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Coins,
  HeartHandshake,
  Lock,
  MapPin,
  Newspaper,
  QrCode,
  UserPlus,
  X,
} from "lucide-react-native";
import { AlizeImage } from "../../../src/components/AlizeImage";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useAuth } from "../../../src/context/AuthContext";
import { useDAppData } from "../../../src/context/DAppDataContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import { fetchActors } from "../../../src/lib/api";
import {
  getMemberTypeMeta,
  isSponsorableMemberType,
  isStructureMemberType,
} from "../../../src/lib/memberTypes";
import {
  buildInviteShareMessage,
  buildInviteUrl,
  executeSponsoredSoutien,
  fetchMemberSponsorships,
  formatSponsorshipError,
  type DelegationItem,
  type MemberSponsorshipsData,
} from "../../../src/lib/sponsorship";
import { computeVaultBalanceSummary } from "../../../src/lib/vaultBalances";
import type { EnrichedActor } from "../../../src/lib/types";
import { useTheme } from "../../../src/theme/ThemeProvider";

type CategoryFilter = "all" | "persons" | "structures";

const DONATION_OPTIONS = [
  { bps: 0, label: "0 % Prêt" },
  { bps: 2500, label: "25 %" },
  { bps: 5000, label: "50 %" },
  { bps: 10000, label: "100 % Don" },
] as const;

export default function EcosystemSponsorshipScreen() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const { colors, isDark } = useTheme();
  const { session, membership } = useAuth();
  const { scannedActivities } = useDAppData();

  const [deptActors, setDeptActors] = useState<EnrichedActor[]>([]);
  const [otherActors, setOtherActors] = useState<EnrichedActor[]>([]);
  const [sponsorshipData, setSponsorshipData] =
    useState<MemberSponsorshipsData | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Active modal state for supporting an actor or explaining how to earn ALZE
  const [selectedActor, setSelectedActor] = useState<EnrichedActor | null>(
    null,
  );
  const [amountInput, setAmountInput] = useState("10");
  const [donationShareBps, setDonationShareBps] = useState<number>(5000);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [txSuccessHash, setTxSuccessHash] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!membership) return;
    try {
      const myAddr = membership.memberAddress.toLowerCase();
      const [actorsRes, spRes] = await Promise.all([
        fetchActors({
          boostableOnly: false,
          country: membership.location.countryCode,
          department: membership.location.departmentCode,
          coordinates: membership.location.coordinates,
        }),
        fetchMemberSponsorships({
          memberAddress: membership.memberAddress,
          walletAddressHint: membership.walletAddress,
          boostBeneficiaryHint: membership.boostBeneficiaryName,
        }),
      ]);

      const filterEligible = (list: EnrichedActor[]) =>
        list.filter(
          (a) =>
            a.isActive !== false &&
            isSponsorableMemberType(a.memberType) &&
            a.address.toLowerCase() !== myAddr,
        );

      setDeptActors(filterEligible(actorsRes.actors));
      setOtherActors(filterEligible(actorsRes.otherActors));
      setSponsorshipData(spRes);
    } catch {
      // Keep previous data
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [membership]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, scannedActivities.length]);

  useFocusEffect(
    useCallback(() => {
      void loadAll();
    }, [loadAll]),
  );

  const delegationByAddr = useMemo(() => {
    const map = new Map<string, DelegationItem>();
    for (const d of sponsorshipData?.delegations ?? []) {
      map.set(d.beneficiaryAddress.toLowerCase(), d);
    }
    return map;
  }, [sponsorshipData]);

  const filterByCategory = useCallback(
    (list: EnrichedActor[]) => {
      if (categoryFilter === "all") return list;
      if (categoryFilter === "structures") {
        return list.filter((a) => isStructureMemberType(a.memberType));
      }
      return list.filter((a) => !isStructureMemberType(a.memberType));
    },
    [categoryFilter],
  );

  const visibleDeptActors = useMemo(
    () => filterByCategory(deptActors),
    [deptActors, filterByCategory],
  );
  const visibleOtherActors = useMemo(
    () => filterByCategory(otherActors),
    [otherActors, filterByCategory],
  );

  if (!membership) return null;

  const minSoutienAlze = sponsorshipData?.rules.minSoutienAlze ?? 10;
  const lockDays = sponsorshipData?.rules.soutienLockDays ?? 321;
  const bonusAlze = sponsorshipData?.rules.parrainageBonusAlze ?? 5;

  const { summary: vaultSummary } = computeVaultBalanceSummary({
    membershipCreatedAt: membership.createdAt,
    sponsorshipData,
    scannedActivities,
  });

  const {
    hasOnChainData,
    accountAlze,
    vaultUnlockedAlze,
    availableAlze: totalAvailableAlze,
    lockedAlze: vaultLockedAlze,
    totalAlze: totalCombinedAlze,
    probationDaysLeft,
    vaultUnlockTimestamp: vaultUnlockTs,
  } = vaultSummary;

  const hasEnoughAlze = totalAvailableAlze >= minSoutienAlze;
  const missingAlze = Math.max(0, minSoutienAlze - totalAvailableAlze);
  const canInviteFriend = sponsorshipData?.onChain
    ? sponsorshipData.isMemberActive
    : membership.isActive !== false;
  const dateLocale = locale === "fr" ? "fr-FR" : "en-US";

  const openSupportModal = (actor: EnrichedActor) => {
    Haptics.selectionAsync().catch(() => {});
    setSelectedActor(actor);
    setAmountInput(String(minSoutienAlze));
    setDonationShareBps(5000);
    setTxError(null);
    setTxSuccessHash(null);
    setStatusMessage(null);
  };

  const closeSupportModal = () => {
    if (submitting) return;
    setSelectedActor(null);
    setTxError(null);
    setTxSuccessHash(null);
    setStatusMessage(null);
  };

  const handleConfirmSupport = async () => {
    if (!selectedActor || !session) return;
    const parsedAmt = Number(amountInput.replace(",", "."));
    if (!Number.isFinite(parsedAmt) || parsedAmt < minSoutienAlze) {
      setTxError(
        `Le montant minimum pour un parrainage de soutien est de ${minSoutienAlze} ALZE.`,
      );
      return;
    }
    if (parsedAmt > totalAvailableAlze) {
      setTxError(
        `Montant supérieur à vos ALZE disponibles (${totalAvailableAlze.toFixed(1)} ALZE).`,
      );
      return;
    }

    setSubmitting(true);
    setTxError(null);
    setTxSuccessHash(null);
    try {
      const res = await executeSponsoredSoutien({
        session,
        beneficiary: selectedActor.address,
        amountAlze: parsedAmt,
        donationShareBps,
        onStatus: setStatusMessage,
      });
      setTxSuccessHash(res.txHash);
      Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
      void loadAll();
    } catch (err) {
      setTxError(formatSponsorshipError(err));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
        () => {},
      );
    } finally {
      setSubmitting(false);
      setStatusMessage(null);
    }
  };

  const handleQuickInviteFriend = async () => {
    if (!canInviteFriend) return;
    try {
      await Share.share({
        title: "Invitation Alize Chain",
        message: buildInviteShareMessage(membership.memberAddress, bonusAlze),
        url: buildInviteUrl(membership.memberAddress),
      });
    } catch {
      // Ignore cancel
    }
  };

  const renderActor = (actor: EnrichedActor) => {
    const existing = delegationByAddr.get(actor.address.toLowerCase());
    const typeMeta = getMemberTypeMeta(actor.memberType);
    const typeLabel = t(`memberTypes.${typeMeta.key}.title`);

    return (
      <View
        key={actor.id}
        style={[
          styles.actorCard,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <AlizeImage
          uri={actor.images?.[0] || "/venues/cacn-1.jpg"}
          style={styles.thumb}
        />
        <View style={styles.actorBody}>
          <Text
            style={[styles.actorName, { color: colors.text }]}
            numberOfLines={1}
          >
            {actor.name}{" "}
            {actor.sigle ? (
              <Text style={{ color: colors.textMuted, fontWeight: "400" }}>
                {actor.sigle}
              </Text>
            ) : null}
          </Text>
          <Text
            style={[styles.actorType, { color: colors.accent }]}
            numberOfLines={1}
          >
            {typeLabel}
          </Text>
          <View style={styles.metaRow}>
            <MapPin size={12} color={colors.textMuted} />
            <Text style={[styles.metaText, { color: colors.textMuted }]}>
              {actor.communeName} ({actor.departmentCode})
            </Text>
          </View>
          <View style={styles.btnRow}>
            {existing ? (
              <View style={styles.sponsoredPill}>
                <Check size={12} color="#FFFFFF" />
                <Text style={styles.sponsoredText}>
                  Soutenu ({existing.totalAlze.toFixed(0)} ALZE)
                </Text>
              </View>
            ) : null}
            <Pressable
              onPress={() => openSupportModal(actor)}
              style={({ pressed }) => [
                styles.supportBtn,
                {
                  backgroundColor: colors.primaryBg,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <HeartHandshake size={13} color={colors.primaryText} />
              <Text
                style={[styles.supportBtnText, { color: colors.primaryText }]}
              >
                {existing ? "Soutenir +" : "Soutenir"}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  };

  const parsedModalAmt = Number(amountInput.replace(",", ".")) || 0;
  const modalDonated = (parsedModalAmt * donationShareBps) / 10000;
  const modalRetained = Math.max(0, parsedModalAmt - modalDonated);
  const modalNeedsVaultPull =
    parsedModalAmt > accountAlze &&
    accountAlze + vaultUnlockedAlze >= parsedModalAmt;

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar
        title={t("dapp.ecosystem.menu.sponsorshipTitle")}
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
              void loadAll();
            }}
            tintColor={colors.accent}
          />
        }
      >
        {/* ALZE Balance Readiness Hero Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={styles.heroHeader}>
              <Coins size={16} color="#14C0EB" />
              <Text style={styles.heroLabel}>ALZE disponibles pour soutenir</Text>
            </View>
            <View
              style={[
                styles.statusPill,
                {
                  backgroundColor: hasEnoughAlze
                    ? "rgba(5, 150, 105, 0.28)"
                    : "rgba(245, 158, 11, 0.25)",
                },
              ]}
            >
              <Text
                style={[
                  styles.statusPillText,
                  { color: hasEnoughAlze ? "#34D399" : "#FBBF24" },
                ]}
              >
                {hasEnoughAlze
                  ? `Prêt (≥ ${minSoutienAlze} ALZE)`
                  : `Min. ${minSoutienAlze} ALZE`}
              </Text>
            </View>
          </View>

          <Text style={styles.heroBalance}>
            {totalAvailableAlze.toFixed(2)} ALZE
          </Text>
          {hasOnChainData ? (
            <Text style={styles.heroMeta}>
              Compte actif : {accountAlze.toFixed(2)} ALZE • Coffre
              déverrouillé : {vaultUnlockedAlze.toFixed(2)} ALZE
            </Text>
          ) : null}
          {vaultLockedAlze > 0 ? (
            <View style={styles.heroLockedPill}>
              <Lock size={12} color="#E5E5E5" />
              <Text style={styles.heroLockedPillText}>
                {t("dapp.account.sections.vaultLocked")} :{" "}
                {vaultLockedAlze.toFixed(2)} ALZE
                {probationDaysLeft > 0
                  ? ` (${t("dapp.account.sections.vaultProbationDays", { days: probationDaysLeft })})`
                  : ""}
              </Text>
            </View>
          ) : null}
          {vaultLockedAlze > 0 ? (
            <View style={styles.heroTotalRow}>
              <Text style={styles.heroTotalLabel}>
                {t("dapp.account.sections.vaultTotal")}
              </Text>
              <Text style={styles.heroTotalValue}>
                {totalCombinedAlze.toFixed(2)} ALZE
              </Text>
            </View>
          ) : null}
        </View>

        {/* Category Filter: Tous / Personnes / Structures */}
        <View style={styles.sectionHead}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Soutenir une personne ou une structure
          </Text>
          <Text style={[styles.sectionSub, { color: colors.textMuted }]}>
            Artistes, curateurs, médiateurs, journalistes, chercheurs, lieux
            d&apos;exposition, artist-run spaces et réseaux (min.{" "}
            {minSoutienAlze} ALZE • blocage {lockDays} j).
          </Text>
        </View>

        <View style={styles.filterRow}>
          {(
            [
              { id: "all", label: `Tous (${deptActors.length + otherActors.length})` },
              {
                id: "persons",
                label: `Personnes (${
                  [...deptActors, ...otherActors].filter(
                    (a) => !isStructureMemberType(a.memberType),
                  ).length
                })`,
              },
              {
                id: "structures",
                label: `Structures (${
                  [...deptActors, ...otherActors].filter((a) =>
                    isStructureMemberType(a.memberType),
                  ).length
                })`,
              },
            ] as const
          ).map((tab) => {
            const active = categoryFilter === tab.id;
            return (
              <Pressable
                key={tab.id}
                onPress={() => setCategoryFilter(tab.id)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active
                      ? colors.primaryBg
                      : colors.cardMuted,
                    borderColor: active ? colors.primaryBg : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    {
                      color: active
                        ? colors.primaryText
                        : colors.textSecondary,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {loading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="small" color={colors.accent} />
          </View>
        ) : visibleDeptActors.length === 0 && visibleOtherActors.length === 0 ? (
          <View style={[styles.emptyBox, { borderColor: colors.border }]}>
            <Text style={[styles.emptyText, { color: colors.textMuted }]}>
              Aucun acteur éligible trouvé dans cette catégorie.
            </Text>
          </View>
        ) : (
          <>
            {visibleDeptActors.length > 0 ? (
              <View style={styles.group}>
                <Text style={[styles.groupTitle, { color: colors.textMuted }]}>
                  {t("dapp.ecosystem.sponsorship.inYourDept")}
                </Text>
                {visibleDeptActors.map(renderActor)}
              </View>
            ) : null}

            {visibleOtherActors.length > 0 ? (
              <View style={styles.group}>
                <Text style={[styles.groupTitle, { color: colors.textMuted }]}>
                  {t("dapp.ecosystem.sponsorship.otherDepts")}
                </Text>
                {visibleOtherActors.map(renderActor)}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      {/* Support / Insufficient ALZE Modal */}
      <Modal
        visible={Boolean(selectedActor)}
        transparent
        animationType="slide"
        onRequestClose={closeSupportModal}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeSupportModal} />
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: colors.background, borderColor: colors.border },
            ]}
          >
            <View style={styles.modalHead}>
              <View style={styles.modalHeadLeft}>
                <HeartHandshake size={18} color={colors.accent} />
                <Text
                  style={[styles.modalTitle, { color: colors.text }]}
                  numberOfLines={1}
                >
                  {selectedActor?.name}
                </Text>
              </View>
              <Pressable onPress={closeSupportModal} style={styles.closeBtn}>
                <X size={20} color={colors.text} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.modalBody}
            >
              {hasEnoughAlze ? (
                /* CASE 1: SUFFICIENT ALZE -> REAL ON-CHAIN SOUTENIR FLOW */
                txSuccessHash ? (
                  <View style={styles.successBox}>
                    <CheckCircle2 size={34} color="#059669" />
                    <Text
                      style={[styles.successTitle, { color: colors.text }]}
                    >
                      Parrainage validé on-chain !
                    </Text>
                    <Text
                      style={[styles.successSub, { color: colors.textSecondary }]}
                    >
                      Votre soutien de {parsedModalAmt} ALZE envers{" "}
                      {selectedActor?.name} est enregistré dans AlizeStaking (0
                      gas).
                    </Text>
                    <Text
                      style={[styles.txMono, { color: colors.textMuted }]}
                      numberOfLines={1}
                    >
                      Tx : {txSuccessHash.slice(0, 14)}…
                      {txSuccessHash.slice(-8)}
                    </Text>
                    <Pressable
                      onPress={closeSupportModal}
                      style={[
                        styles.confirmBtn,
                        { backgroundColor: colors.primaryBg },
                      ]}
                    >
                      <Text
                        style={[
                          styles.confirmBtnText,
                          { color: colors.primaryText },
                        ]}
                      >
                        Fermer
                      </Text>
                    </Pressable>
                  </View>
                ) : (
                  <>
                    <Text
                      style={[styles.fieldLabel, { color: colors.textMuted }]}
                    >
                      Montant en ALZE (disponibles :{" "}
                      {totalAvailableAlze.toFixed(1)} ALZE)
                    </Text>
                    <TextInput
                      value={amountInput}
                      onChangeText={setAmountInput}
                      keyboardType="decimal-pad"
                      style={[
                        styles.amountInput,
                        {
                          backgroundColor: colors.cardMuted,
                          borderColor: colors.border,
                          color: colors.text,
                        },
                      ]}
                    />

                    <View style={styles.presetRow}>
                      {[10, 25, 50].map((v) => {
                        const disabled = v > totalAvailableAlze;
                        return (
                          <Pressable
                            key={v}
                            disabled={disabled}
                            onPress={() => setAmountInput(String(v))}
                            style={[
                              styles.presetChip,
                              {
                                backgroundColor: colors.cardMuted,
                                borderColor: colors.border,
                                opacity: disabled ? 0.4 : 1,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.presetText,
                                { color: colors.text },
                              ]}
                            >
                              {v} ALZE
                            </Text>
                          </Pressable>
                        );
                      })}
                      <Pressable
                        onPress={() =>
                          setAmountInput(
                            String(Math.floor(totalAvailableAlze * 10) / 10),
                          )
                        }
                        style={[
                          styles.presetChip,
                          {
                            backgroundColor: colors.cardMuted,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[styles.presetText, { color: colors.accent }]}
                        >
                          Max
                        </Text>
                      </Pressable>
                    </View>

                    <Text
                      style={[styles.fieldLabel, { color: colors.textMuted }]}
                    >
                      Quote-part de don au bénéficiaire (blocage {lockDays} j)
                    </Text>
                    <View style={styles.presetRow}>
                      {DONATION_OPTIONS.map((opt) => {
                        const active = donationShareBps === opt.bps;
                        return (
                          <Pressable
                            key={opt.bps}
                            onPress={() => setDonationShareBps(opt.bps)}
                            style={[
                              styles.presetChip,
                              {
                                backgroundColor: active
                                  ? colors.primaryBg
                                  : colors.cardMuted,
                                borderColor: active
                                  ? colors.primaryBg
                                  : colors.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.presetText,
                                {
                                  color: active
                                    ? colors.primaryText
                                    : colors.text,
                                },
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <View
                      style={[
                        styles.recapBox,
                        {
                          backgroundColor: colors.cardMuted,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[styles.recapLine, { color: colors.text }]}
                      >
                        • Don définitif à l&apos;échéance :{" "}
                        <Text style={{ fontWeight: "700" }}>
                          {modalDonated.toFixed(1)} ALZE
                        </Text>
                      </Text>
                      <Text
                        style={[
                          styles.recapLine,
                          { color: colors.textSecondary },
                        ]}
                      >
                        • Part récupérable après {lockDays} j :{" "}
                        <Text style={{ fontWeight: "700" }}>
                          {modalRetained.toFixed(1)} ALZE
                        </Text>
                      </Text>
                      {modalNeedsVaultPull ? (
                        <Text
                          style={[styles.recapLine, { color: colors.accent }]}
                        >
                          • Rapatriement automatique depuis votre Coffre inclus
                          en 1 opération (0 gas).
                        </Text>
                      ) : null}
                    </View>

                    {statusMessage ? (
                      <View style={styles.statusRow}>
                        <ActivityIndicator
                          size="small"
                          color={colors.accent}
                        />
                        <Text
                          style={[styles.statusText, { color: colors.text }]}
                        >
                          {statusMessage}
                        </Text>
                      </View>
                    ) : null}

                    {txError ? (
                      <View
                        style={[
                          styles.errorBox,
                          {
                            backgroundColor: colors.dangerBg,
                            borderColor: colors.dangerBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.errorText,
                            { color: colors.dangerText },
                          ]}
                        >
                          {txError}
                        </Text>
                      </View>
                    ) : null}

                    <Pressable
                      disabled={submitting}
                      onPress={() => void handleConfirmSupport()}
                      style={({ pressed }) => [
                        styles.confirmBtn,
                        {
                          backgroundColor: colors.primaryBg,
                          opacity: submitting ? 0.65 : pressed ? 0.88 : 1,
                        },
                      ]}
                    >
                      {submitting ? (
                        <ActivityIndicator
                          size="small"
                          color={colors.primaryText}
                        />
                      ) : (
                        <HeartHandshake
                          size={16}
                          color={colors.primaryText}
                        />
                      )}
                      <Text
                        style={[
                          styles.confirmBtnText,
                          { color: colors.primaryText },
                        ]}
                      >
                        {submitting
                          ? "Validation on-chain…"
                          : `Confirmer le soutien (${parsedModalAmt || minSoutienAlze} ALZE • 0 gas)`}
                      </Text>
                    </Pressable>
                  </>
                )
              ) : (
                /* CASE 2: INSUFFICIENT ALZE -> EXPLAIN HOW TO EARN ALZE */
                <>
                  <View
                    style={[
                      styles.insufficientBanner,
                      {
                        backgroundColor: isDark ? "#291D0A" : "#FFFBEB",
                        borderColor: isDark ? "#78350F" : "#FDE68A",
                      },
                    ]}
                  >
                    <AlertCircle size={18} color={colors.warningText} />
                    <View style={styles.insufficientBody}>
                      <Text
                        style={[
                          styles.insufficientTitle,
                          { color: colors.warningText },
                        ]}
                      >
                        Solde ALZE insuffisant ({totalAvailableAlze.toFixed(1)}{" "}
                        / {minSoutienAlze} ALZE)
                      </Text>
                      <Text
                        style={[
                          styles.insufficientSub,
                          { color: colors.warningText },
                        ]}
                      >
                        Il vous manque{" "}
                        <Text style={{ fontWeight: "700" }}>
                          {missingAlze.toFixed(1)} ALZE
                        </Text>{" "}
                        pour lancer un parrainage de soutien envers{" "}
                        {selectedActor?.name}.
                      </Text>
                    </View>
                  </View>

                  {vaultLockedAlze > 0 ? (
                    <View
                      style={[
                        styles.probationRow,
                        {
                          backgroundColor: colors.cardMuted,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Lock size={15} color={colors.textMuted} />
                      <Text
                        style={[
                          styles.probationText,
                          { color: colors.textSecondary },
                        ]}
                      >
                        Vous disposez de{" "}
                        <Text style={{ fontWeight: "700", color: colors.text }}>
                          {vaultLockedAlze.toFixed(1)} ALZE
                        </Text>{" "}
                        en période de probation dans votre Coffre
                        {vaultUnlockTs > 0
                          ? ` (déblocage le ${new Date(vaultUnlockTs * 1000).toLocaleDateString(dateLocale)})`
                          : " (30 jours)"}
                        .
                      </Text>
                    </View>
                  ) : null}

                  <Text style={[styles.earnHeading, { color: colors.text }]}>
                    Comment récupérer des ALZE dès maintenant ?
                  </Text>

                  <Pressable
                    onPress={() => {
                      closeSupportModal();
                      router.push("/(tabs)/ecosystem/news");
                    }}
                    style={[
                      styles.earnRow,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.earnIcon,
                        { backgroundColor: colors.cardMuted },
                      ]}
                    >
                      <Newspaper size={18} color={colors.accent} />
                    </View>
                    <View style={styles.earnBody}>
                      <Text style={[styles.earnTitle, { color: colors.text }]}>
                        Partager des actualités culturelles
                      </Text>
                      <Text
                        style={[styles.earnSub, { color: colors.textMuted }]}
                      >
                        +2 ALZE liquides (+0,8 % IRC / +1,2 % ICE) par actualité
                        partagée.
                      </Text>
                    </View>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      closeSupportModal();
                      router.push("/(tabs)/qr");
                    }}
                    style={[
                      styles.earnRow,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.earnIcon,
                        { backgroundColor: colors.cardMuted },
                      ]}
                    >
                      <QrCode size={18} color={colors.accent} />
                    </View>
                    <View style={styles.earnBody}>
                      <Text style={[styles.earnTitle, { color: colors.text }]}>
                        Visiter une exposition, un atelier ou une conférence
                      </Text>
                      <Text
                        style={[styles.earnSub, { color: colors.textMuted }]}
                      >
                        +2 ALZE liquides crédités immédiatement à chaque scan QR
                        validé.
                      </Text>
                    </View>
                  </Pressable>

                  <Pressable
                    disabled={!canInviteFriend}
                    onPress={() => void handleQuickInviteFriend()}
                    style={[
                      styles.earnRow,
                      {
                        backgroundColor: canInviteFriend
                          ? colors.card
                          : colors.cardMuted,
                        borderColor: colors.border,
                        opacity: canInviteFriend ? 1 : 0.6,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.earnIcon,
                        { backgroundColor: colors.cardMuted },
                      ]}
                    >
                      <UserPlus
                        size={18}
                        color={canInviteFriend ? colors.accent : colors.textMuted}
                      />
                    </View>
                    <View style={styles.earnBody}>
                      <Text
                        style={[
                          styles.earnTitle,
                          {
                            color: canInviteFriend
                              ? colors.text
                              : colors.textMuted,
                          },
                        ]}
                      >
                        {canInviteFriend
                          ? "Inviter un ami sur Alize"
                          : "Inviter un ami (compte inactif)"}
                      </Text>
                      <Text
                        style={[styles.earnSub, { color: colors.textMuted }]}
                      >
                        {canInviteFriend
                          ? `+${bonusAlze} ALZE crédités à son adhésion via votre lien d'invitation.`
                          : "Disponible dès que votre compte est actif on-chain (validation Fondation)."}
                      </Text>
                    </View>
                  </Pressable>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 20, paddingBottom: 36, gap: 15 },
  heroCard: {
    backgroundColor: "#0A0A0A",
    borderRadius: 18,
    padding: 18,
    gap: 8,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  heroHeader: { flexDirection: "row", alignItems: "center", gap: 7 },
  heroLabel: { color: "#14C0EB", fontSize: 12, fontWeight: "700" },
  statusPill: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  statusPillText: { fontSize: 10.5, fontWeight: "700" },
  heroBalance: { color: "#FFFFFF", fontSize: 26, fontWeight: "800" },
  heroMeta: { color: "#A3A3A3", fontSize: 11.5, lineHeight: 17 },
  heroLockedPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginTop: 2,
  },
  heroLockedPillText: { color: "#E5E5E5", fontSize: 11.5 },
  heroTotalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.12)",
    marginTop: 4,
    paddingTop: 8,
    gap: 8,
  },
  heroTotalLabel: { color: "#D4D4D4", fontSize: 12 },
  heroTotalValue: { color: "#FFFFFF", fontSize: 12.5, fontWeight: "700" },
  sectionHead: { gap: 3 },
  sectionTitle: { fontSize: 16, fontWeight: "700" },
  sectionSub: { fontSize: 12.5, lineHeight: 18 },
  filterRow: { flexDirection: "row", gap: 8 },
  filterChip: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 11,
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: "center",
  },
  filterChipText: { fontSize: 11.5, fontWeight: "700" },
  loadingWrap: { paddingVertical: 28, alignItems: "center" },
  emptyBox: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 16,
    padding: 20,
    alignItems: "center",
  },
  emptyText: { fontSize: 13 },
  group: { gap: 10 },
  groupTitle: { fontSize: 12, fontWeight: "700", textTransform: "uppercase" },
  actorCard: {
    flexDirection: "row",
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    alignItems: "center",
  },
  thumb: { width: 64, height: 64, borderRadius: 12 },
  actorBody: { flex: 1, minWidth: 0, gap: 3 },
  actorName: { fontSize: 14, fontWeight: "700" },
  actorType: { fontSize: 11.5, fontWeight: "600" },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontSize: 11.5 },
  btnRow: { marginTop: 5, flexDirection: "row", flexWrap: "wrap", gap: 7 },
  sponsoredPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#059669",
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  sponsoredText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  supportBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  supportBtnText: { fontSize: 12, fontWeight: "700" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    maxHeight: "88%",
    paddingBottom: 28,
  },
  modalHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 12,
  },
  modalHeadLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingRight: 8,
  },
  modalTitle: { fontSize: 17, fontWeight: "700", flexShrink: 1 },
  closeBtn: { padding: 6 },
  modalBody: { paddingHorizontal: 20, paddingBottom: 12, gap: 13 },
  fieldLabel: { fontSize: 12, fontWeight: "700" },
  amountInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 18,
    fontWeight: "700",
  },
  presetRow: { flexDirection: "row", gap: 7 },
  presetChip: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: "center",
  },
  presetText: { fontSize: 11.5, fontWeight: "700" },
  recapBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 5,
  },
  recapLine: { fontSize: 12, lineHeight: 17 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  statusText: { fontSize: 12.5, fontWeight: "600" },
  errorBox: { borderWidth: 1, borderRadius: 12, padding: 11 },
  errorText: { fontSize: 12, lineHeight: 17 },
  confirmBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 13,
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  confirmBtnText: { fontSize: 13.5, fontWeight: "700" },
  successBox: { alignItems: "center", gap: 10, paddingVertical: 12 },
  successTitle: { fontSize: 17, fontWeight: "700" },
  successSub: { fontSize: 13, lineHeight: 19, textAlign: "center" },
  txMono: { fontSize: 11.5, fontFamily: "Courier" },
  insufficientBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
  },
  insufficientBody: { flex: 1, gap: 3 },
  insufficientTitle: { fontSize: 13.5, fontWeight: "700" },
  insufficientSub: { fontSize: 12, lineHeight: 17 },
  probationRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
  },
  probationText: { flex: 1, fontSize: 12, lineHeight: 17 },
  earnHeading: { fontSize: 14, fontWeight: "700", marginTop: 2 },
  earnRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  earnIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  earnBody: { flex: 1, gap: 2 },
  earnTitle: { fontSize: 13.5, fontWeight: "700" },
  earnSub: { fontSize: 12, lineHeight: 16 },
});
