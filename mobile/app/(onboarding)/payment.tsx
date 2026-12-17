import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { CheckCircle2, CreditCard, UserPlus } from "lucide-react-native";
import {
  decodeEventLog,
  encodeFunctionData,
  formatUnits,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { TopAppBar } from "../../src/components/TopAppBar";
import { CHAIN_ID } from "../../src/config/env";
import { useAuth } from "../../src/context/AuthContext";
import { useOnboarding } from "../../src/context/OnboardingContext";
import { useI18n } from "../../src/i18n/I18nProvider";
import {
  resolveRealSmartAccountAddress,
  sendSponsoredAlizeUserOp,
} from "../../src/lib/aaClient";
import {
  createPublicActor,
  requestPaymentAttestation,
} from "../../src/lib/api";
import {
  CONTRACT_ADDRESSES,
  MEMBERSHIP_REGISTRY_ABI,
} from "../../src/lib/contracts";
import {
  encodeCountryCode,
  encodeRegionCode,
  encodeSubdivisionCode,
  resolveRegionCode,
} from "../../src/lib/geo";
import {
  getMemberTypeMeta,
  requiresFoundationValidation,
} from "../../src/lib/memberTypes";
import { alizePublicClient } from "../../src/lib/publicClient";
import { extractSponsorAddressFromInput } from "../../src/lib/sponsorship";
import { useTheme } from "../../src/theme/ThemeProvider";

export default function PaymentScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { session, saveMembership } = useAuth();
  const {
    location,
    memberType,
    name,
    sigle,
    profileImageUrl,
    boostBeneficiary,
    donationShareBps,
    sponsorAddress,
    setSponsorAddress,
  } = useOnboarding();

  const [sponsorInput, setSponsorInput] = useState(sponsorAddress ?? "");
  const parsedSponsor = extractSponsorAddressFromInput(sponsorInput);
  const [sponsorActiveOnChain, setSponsorActiveOnChain] = useState<
    boolean | null
  >(null);

  useEffect(() => {
    if (!parsedSponsor) {
      setSponsorActiveOnChain(null);
      return;
    }
    let cancelled = false;
    setSponsorActiveOnChain(null);
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "isActive",
        args: [parsedSponsor],
      })
      .then((active) => {
        if (!cancelled) setSponsorActiveOnChain(Boolean(active));
      })
      .catch(() => {
        if (!cancelled) setSponsorActiveOnChain(null);
      });
    return () => {
      cancelled = true;
    };
  }, [parsedSponsor]);

  const [feeEurWei, setFeeEurWei] = useState<bigint>(8n * 10n ** 18n);
  const [memberSharePct, setMemberSharePct] = useState(30);
  const [boostSharePct, setBoostSharePct] = useState(35);
  const [foundationSharePct, setFoundationSharePct] = useState(35);

  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "feeConfig",
      })
      .then((cfg) => {
        if (cancelled || !cfg) return;
        setFeeEurWei(cfg.registrationFeeEur);
        setMemberSharePct(Number(cfg.memberShareBps) / 100);
        setBoostSharePct(Number(cfg.collectivelyBoostShareBps) / 100);
        setFoundationSharePct(Number(cfg.foundationShareBps) / 100);
      })
      .catch(() => {
        // Keep defaults matching deployed Alize L1 config
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!location || memberType === null || !session) {
    return null;
  }

  const typeMeta = getMemberTypeMeta(memberType);
  const registrationFeeEur = Number(formatUnits(feeEurWei, 18));

  const runRegistration = async (simulateOnly: boolean) => {
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const aaIdentifier = `${session.authMethod}:${session.email || session.address}`;
      let targetAddress: Address = session.address;

      if (!simulateOnly) {
        const resolved = await resolveRealSmartAccountAddress(
          alizePublicClient,
          aaIdentifier,
        );
        targetAddress = resolved.smartAccountAddress;
      }

      const resolvedRegionCode =
        location.regionCode ??
        resolveRegionCode(location.countryCode, location.departmentCode);

      setStatusMessage("1/3 • Validation du paiement…");
      const attestData = await requestPaymentAttestation({
        member: targetAddress,
        countryCode: location.countryCode,
        regionCode: resolvedRegionCode,
        subdivisionCode: location.departmentCode,
        fiatAmountEur: feeEurWei.toString(),
      });

      let cardId = String(Math.floor(100 + Math.random() * 900));
      let walletAddress: Address = targetAddress;
      let txHash: Hex | undefined;

      if (!simulateOnly) {
        // Validate optional sponsor on-chain so an invalid/inactive referral never blocks registration
        let effectiveSponsor: Address = zeroAddress;
        const candidateSponsor = parsedSponsor ?? sponsorAddress;
        if (
          candidateSponsor &&
          candidateSponsor.toLowerCase() !== targetAddress.toLowerCase()
        ) {
          try {
            const isSponsorActive = await alizePublicClient.readContract({
              address: CONTRACT_ADDRESSES.MembershipRegistry,
              abi: MEMBERSHIP_REGISTRY_ABI,
              functionName: "isActive",
              args: [candidateSponsor],
            });
            if (isSponsorActive) {
              effectiveSponsor = candidateSponsor;
            }
          } catch {
            effectiveSponsor = zeroAddress;
          }
        }

        // Validate optional boostBeneficiary on-chain so off-chain seed venues never revert registration
        let effectiveBoostBeneficiary: Address = zeroAddress;
        let effectiveDonationShareBps = 0;
        if (
          boostBeneficiary &&
          boostBeneficiary.address.toLowerCase() !== targetAddress.toLowerCase()
        ) {
          try {
            const canBoost = await alizePublicClient.readContract({
              address: CONTRACT_ADDRESSES.MembershipRegistry,
              abi: MEMBERSHIP_REGISTRY_ABI,
              functionName: "isBoostable",
              args: [boostBeneficiary.address],
            });
            if (canBoost) {
              effectiveBoostBeneficiary = boostBeneficiary.address;
              effectiveDonationShareBps = donationShareBps;
            }
          } catch {
            effectiveBoostBeneficiary = zeroAddress;
            effectiveDonationShareBps = 0;
          }
        }

        setStatusMessage("2/3 • Envoi ERC-4337 sponsorisé (0 gas)…");
        const registerCalldata = encodeFunctionData({
          abi: MEMBERSHIP_REGISTRY_ABI,
          functionName: "registerMember",
          args: [
            memberType,
            "",
            {
              countryCode: encodeCountryCode(location.countryCode),
              regionCode: encodeRegionCode(resolvedRegionCode),
              subdivisionCode: encodeSubdivisionCode(location.departmentCode),
            },
            effectiveSponsor,
            effectiveBoostBeneficiary,
            effectiveDonationShareBps,
            {
              member: attestData.payment.member,
              fiatAmountEur: BigInt(attestData.payment.fiatAmountEur),
              paymentRef: attestData.payment.paymentRef,
              locationHash: attestData.payment.locationHash,
              deadline: BigInt(attestData.payment.deadline),
              nonce: BigInt(attestData.payment.nonce),
            },
            attestData.signature,
          ],
        });

        const aaResult = await sendSponsoredAlizeUserOp({
          publicClient: alizePublicClient,
          chainId: CHAIN_ID,
          identifier: aaIdentifier,
          target: CONTRACT_ADDRESSES.MembershipRegistry,
          data: registerCalldata,
        });

        txHash = aaResult.txHash;
        targetAddress = aaResult.sender;

        setStatusMessage("2/3 • Attente de confirmation on-chain…");
        const receipt = await alizePublicClient.waitForTransactionReceipt({
          hash: txHash,
        });

        let foundRegistered = false;
        for (const log of receipt.logs) {
          try {
            const decoded = decodeEventLog({
              abi: MEMBERSHIP_REGISTRY_ABI,
              data: log.data,
              topics: log.topics,
            });
            if (decoded.eventName === "MemberRegistered") {
              walletAddress = decoded.args.wallet;
              cardId = decoded.args.cardId.toString();
              foundRegistered = true;
              break;
            }
          } catch {
            // Ignore unrelated logs
          }
        }
        if (!foundRegistered) {
          throw new Error(
            "L'inscription on-chain n'a pas émis MemberRegistered. Vérifiez le bundler et réessayez.",
          );
        }
      }

      setStatusMessage("3/3 • Création de votre fiche profil…");
      await createPublicActor({
        address: targetAddress,
        cardId,
        memberType,
        name: name.trim(),
        sigle: sigle.trim().toUpperCase(),
        countryCode: location.countryCode,
        departmentCode: location.departmentCode,
        departmentName: location.departmentName,
        regionName: location.regionName,
        postalCode: location.postalCode,
        communeName: location.communeName,
        coordinates: location.coordinates,
        images: profileImageUrl ? [profileImageUrl] : ["/venues/cacn-1.jpg"],
      });

      await saveMembership({
        memberAddress: targetAddress,
        walletAddress,
        cardId,
        memberType,
        name: name.trim(),
        sigle: sigle.trim().toUpperCase(),
        avatarUrl: profileImageUrl ?? undefined,
        location,
        mode: simulateOnly ? "poc_simulated" : "onchain",
        isActive: !requiresFoundationValidation(memberType),
        txHash,
        paymentRef: attestData.payment.paymentRef,
        boostBeneficiaryName: boostBeneficiary
          ? boostBeneficiary.sigle || boostBeneficiary.name
          : undefined,
        donationShareBps: boostBeneficiary ? donationShareBps : undefined,
        createdAt: new Date().toISOString(),
      });
      setSponsorAddress(null);

      Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
      router.replace("/(tabs)/home");
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Une erreur est survenue pendant l'adhésion.",
      );
    } finally {
      setSubmitting(false);
      setStatusMessage(null);
    }
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top", "bottom"]}
    >
      <TopAppBar
        title={t("payment.headerTitle")}
        onBack={submitting ? undefined : () => router.back()}
      />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Dark Fee Breakdown Card */}
        <View style={styles.feeCard}>
          <View style={styles.feeTopRow}>
            <Text style={styles.feeLabel}>{t("payment.membershipLabel")}</Text>
            <View style={styles.pocPill}>
              <Text style={styles.pocPillText}>{t("payment.pocBadge")}</Text>
            </View>
          </View>
          <Text style={styles.feeAmount}>{registrationFeeEur} €</Text>

          <View style={styles.splitRow}>
            <View style={styles.splitCol}>
              <Text style={styles.splitLabel}>{t("payment.shareMember")}</Text>
              <Text style={styles.splitValue}>{memberSharePct}%</Text>
            </View>
            <View style={styles.splitCol}>
              <Text style={styles.splitLabel}>{t("payment.shareBoost")}</Text>
              <Text style={styles.splitValue}>{boostSharePct}%</Text>
            </View>
            <View style={styles.splitCol}>
              <Text style={styles.splitLabel}>
                {t("payment.shareNetwork")}
              </Text>
              <Text style={styles.splitValue}>{foundationSharePct}%</Text>
            </View>
          </View>
        </View>

        {/* Summary Card */}
        <View
          style={[
            styles.summaryCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.summaryRow}>
            <Text style={[styles.summaryKey, { color: colors.textMuted }]}>
              {t("payment.summaryProfile")}
            </Text>
            <Text style={[styles.summaryVal, { color: colors.text }]}>
              {t(`memberTypes.${typeMeta.key}.title`)}
            </Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={[styles.summaryKey, { color: colors.textMuted }]}>
              {t("payment.summaryName")}
            </Text>
            <Text style={[styles.summaryVal, { color: colors.text }]}>
              {name}
              {sigle ? ` (${sigle})` : ""}
            </Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={[styles.summaryKey, { color: colors.textMuted }]}>
              {t("payment.summaryLocation")}
            </Text>
            <Text style={[styles.summaryVal, { color: colors.text }]}>
              {location.communeName} (
              {location.departmentCode || location.countryCode})
            </Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={[styles.summaryKey, { color: colors.textMuted }]}>
              {t("payment.summarySponsor")}
            </Text>
            <Text style={[styles.summaryVal, { color: colors.text }]}>
              {boostBeneficiary
                ? `${boostBeneficiary.sigle || boostBeneficiary.name} (${
                    donationShareBps === 0
                      ? t("boost.zeroPercentLoan")
                      : `${donationShareBps / 100}%`
                  })`
                : t("payment.summarySponsorDefault")}
            </Text>
          </View>
        </View>

        {/* Optional Friend Referral Link / Code */}
        <View
          style={[
            styles.referralCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.referralHead}>
            <UserPlus size={15} color={colors.accent} />
            <Text style={[styles.referralTitle, { color: colors.text }]}>
              Lien ou adresse de parrainage (optionnel)
            </Text>
          </View>
          <TextInput
            value={sponsorInput}
            onChangeText={(txt) => {
              setSponsorInput(txt);
              setSponsorAddress(extractSponsorAddressFromInput(txt));
            }}
            placeholder="Collez un lien d'invitation ou une adresse 0x…"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              styles.referralInput,
              {
                backgroundColor: colors.cardMuted,
                borderColor: parsedSponsor ? "#059669" : colors.border,
                color: colors.text,
              },
            ]}
          />
          {parsedSponsor ? (
            <Text
              style={
                sponsorActiveOnChain === false
                  ? [styles.referralOk, { color: "#D97706" }]
                  : styles.referralOk
              }
            >
              {sponsorActiveOnChain === false
                ? `Parrain non actif on-chain (${parsedSponsor.slice(0, 6)}…${parsedSponsor.slice(-4)}) • prime +5 ALZE indisponible`
                : `Parrain détecté (${parsedSponsor.slice(0, 6)}…${parsedSponsor.slice(-4)}) • +5 ALZE chacun à l'adhésion`}
            </Text>
          ) : null}
        </View>

        {/* PoC Fiat Notice */}
        <View
          style={[styles.noticeBox, { backgroundColor: colors.cardMuted }]}
        >
          <CreditCard size={16} color={colors.textSecondary} />
          <Text style={[styles.noticeText, { color: colors.textMuted }]}>
            {t("payment.pocNotice")}
          </Text>
        </View>

        {statusMessage ? (
          <View
            style={[
              styles.statusBox,
              { borderColor: colors.accent, backgroundColor: colors.cardMuted },
            ]}
          >
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={[styles.statusText, { color: colors.accent }]}>
              {statusMessage}
            </Text>
          </View>
        ) : null}

        {errorMessage ? (
          <View
            style={[
              styles.errorBox,
              {
                backgroundColor: colors.dangerBg,
                borderColor: colors.dangerBorder,
              },
            ]}
          >
            <Text style={[styles.errorText, { color: colors.dangerText }]}>
              {errorMessage}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {/* Bottom CTAs */}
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
          disabled={submitting}
          onPress={() => runRegistration(false)}
          style={({ pressed }) => [
            styles.primaryBtn,
            {
              backgroundColor: colors.primaryBg,
              opacity: submitting ? 0.55 : pressed ? 0.88 : 1,
            },
          ]}
        >
          {submitting ? (
            <ActivityIndicator size="small" color={colors.primaryText} />
          ) : (
            <CheckCircle2 size={17} color={colors.primaryText} />
          )}
          <Text
            style={[styles.primaryBtnText, { color: colors.primaryText }]}
          >
            {t("payment.ctaAA", { fee: registrationFeeEur })}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  content: {
    paddingHorizontal: 20,
    paddingVertical: 18,
    gap: 14,
  },
  feeCard: {
    backgroundColor: "#0A0A0A",
    borderRadius: 18,
    padding: 18,
  },
  feeTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  feeLabel: { color: "#A3A3A3", fontSize: 12 },
  pocPill: {
    backgroundColor: "rgba(255,255,255,0.12)",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  pocPillText: { color: "#FFFFFF", fontSize: 10.5, fontWeight: "600" },
  feeAmount: {
    color: "#FFFFFF",
    fontSize: 30,
    fontWeight: "800",
    marginTop: 8,
  },
  splitRow: {
    flexDirection: "row",
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.12)",
  },
  splitCol: { flex: 1 },
  splitLabel: { color: "#A3A3A3", fontSize: 11 },
  splitValue: { color: "#FFFFFF", fontSize: 13, fontWeight: "700", marginTop: 2 },
  summaryCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 11,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
  summaryKey: { fontSize: 13 },
  summaryVal: { fontSize: 13, fontWeight: "600", flexShrink: 1, textAlign: "right" },
  noticeBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderRadius: 13,
    padding: 13,
  },
  noticeText: { flex: 1, fontSize: 12, lineHeight: 17 },
  statusBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 13,
    padding: 12,
  },
  statusText: { flex: 1, fontSize: 12.5, fontWeight: "600" },
  errorBox: {
    borderWidth: 1,
    borderRadius: 13,
    padding: 12,
  },
  errorText: { fontSize: 12.5, lineHeight: 18 },
  footer: {
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 8,
  },
  primaryBtn: {
    borderRadius: 13,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryBtnText: { fontSize: 14, fontWeight: "600" },
  secondaryBtn: {
    borderWidth: 1,
    borderRadius: 13,
    paddingVertical: 11,
    alignItems: "center",
  },
  secondaryBtnText: { fontSize: 13, fontWeight: "500" },
  referralCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  referralHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  referralTitle: {
    fontSize: 13,
    fontWeight: "700",
  },
  referralInput: {
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 12.5,
  },
  referralOk: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#059669",
  },
});
