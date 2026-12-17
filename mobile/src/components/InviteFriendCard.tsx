import React, { useState } from "react";
import { Pressable, Share, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { Check, Copy, Share2, UserPlus } from "lucide-react-native";
import type { Address } from "viem";
import {
  buildInviteShareMessage,
  buildInviteUrl,
} from "../lib/sponsorship";
import { useTheme } from "../theme/ThemeProvider";

interface InviteFriendCardProps {
  memberAddress: Address;
  variant?: "full" | "compact";
  bonusAlze?: number;
  usedQuota?: number;
  capQuota?: number;
  isMemberActive?: boolean;
}

export function InviteFriendCard({
  memberAddress,
  variant = "full",
  bonusAlze = 5,
  usedQuota,
  capQuota = 10,
  isMemberActive = true,
}: InviteFriendCardProps) {
  const { colors, isDark } = useTheme();
  const [copied, setCopied] = useState(false);

  const inviteUrl = buildInviteUrl(memberAddress);
  const shortUrl = `${inviteUrl.replace(/^https?:\/\//, "").slice(0, 32)}…${memberAddress.slice(-4)}`;

  const handleCopy = async () => {
    if (!isMemberActive) return;
    try {
      await Clipboard.setStringAsync(inviteUrl);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleShare = async () => {
    if (!isMemberActive) return;
    try {
      Haptics.selectionAsync().catch(() => {});
      await Share.share({
        title: "Invitation Alize Chain",
        message: buildInviteShareMessage(memberAddress, bonusAlze),
        url: inviteUrl,
      });
    } catch {
      // Ignore share cancellation
    }
  };

  const cardBg = !isMemberActive
    ? colors.cardMuted
    : isDark
      ? "#0C2230"
      : "#F0F9FF";
  const cardBorder = !isMemberActive
    ? colors.border
    : isDark
      ? "#134E6F"
      : "#BAE6FD";
  const accentLabel = !isMemberActive
    ? colors.textMuted
    : isDark
      ? "#38BDF8"
      : "#0284C7";

  if (variant === "compact") {
    return (
      <View
        style={[
          styles.compactCard,
          {
            backgroundColor: cardBg,
            borderColor: cardBorder,
            opacity: isMemberActive ? 1 : 0.65,
          },
        ]}
      >
        <View style={styles.compactTop}>
          <View style={styles.titleRow}>
            <UserPlus size={15} color={accentLabel} />
            <Text
              style={[
                styles.compactTitle,
                { color: isMemberActive ? colors.text : colors.textMuted },
              ]}
            >
              Inviter un ami
            </Text>
          </View>
          <View
            style={[
              styles.bonusPill,
              {
                backgroundColor: !isMemberActive
                  ? colors.border
                  : isDark
                    ? "#082F49"
                    : "#E0F2FE",
              },
            ]}
          >
            <Text style={[styles.bonusPillText, { color: accentLabel }]}>
              {isMemberActive ? `+${bonusAlze} ALZE` : "Inactif"}
            </Text>
          </View>
        </View>

        <Text style={[styles.compactSub, { color: colors.textSecondary }]}>
          {isMemberActive
            ? `Partagez votre lien d'invitation : vous et votre ami recevez chacun +${bonusAlze} ALZE à son adhésion.`
            : "Compte inactif on-chain : le lien sera activé après validation Fondation."}
        </Text>

        <View style={styles.btnRow}>
          <Pressable
            disabled={!isMemberActive}
            onPress={() => void handleShare()}
            style={({ pressed }) => [
              styles.shareBtn,
              {
                backgroundColor: isMemberActive
                  ? colors.primaryBg
                  : colors.border,
                opacity: !isMemberActive ? 0.7 : pressed ? 0.85 : 1,
              },
            ]}
          >
            <Share2
              size={14}
              color={isMemberActive ? colors.primaryText : colors.textMuted}
            />
            <Text
              style={[
                styles.shareBtnText,
                {
                  color: isMemberActive ? colors.primaryText : colors.textMuted,
                },
              ]}
            >
              Partager
            </Text>
          </Pressable>
          <Pressable
            disabled={!isMemberActive}
            onPress={() => void handleCopy()}
            style={({ pressed }) => [
              styles.copyBtn,
              {
                backgroundColor: isMemberActive
                  ? colors.card
                  : colors.cardMuted,
                borderColor: colors.border,
                opacity: !isMemberActive ? 0.7 : pressed ? 0.8 : 1,
              },
            ]}
          >
            {copied ? (
              <Check size={14} color="#059669" />
            ) : (
              <Copy
                size={14}
                color={isMemberActive ? colors.text : colors.textMuted}
              />
            )}
            <Text
              style={[
                styles.copyBtnText,
                { color: isMemberActive ? colors.text : colors.textMuted },
              ]}
            >
              {copied ? "Copié" : "Copier"}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.fullCard,
        {
          backgroundColor: cardBg,
          borderColor: cardBorder,
          opacity: isMemberActive ? 1 : 0.68,
        },
      ]}
    >
      <View style={styles.fullHeader}>
        <View style={styles.titleRow}>
          <UserPlus size={16} color={accentLabel} />
          <Text style={[styles.fullTitle, { color: accentLabel }]}>
            Inviter un ami sur Alize
          </Text>
        </View>
        <View
          style={[
            styles.bonusPill,
            {
              backgroundColor: !isMemberActive
                ? colors.border
                : isDark
                  ? "#082F49"
                  : "#FFFFFF",
            },
          ]}
        >
          <Text style={[styles.bonusPillText, { color: accentLabel }]}>
            {!isMemberActive
              ? "Compte inactif"
              : `+${bonusAlze} ALZE${usedQuota !== undefined ? ` • ${usedQuota}/${capQuota}` : ""}`}
          </Text>
        </View>
      </View>

      <Text style={[styles.fullDesc, { color: colors.textSecondary }]}>
        {isMemberActive ? (
          <>
            Envoyez votre lien personnel : dès que votre ami finalise son
            adhésion, vous recevez chacun{" "}
            <Text style={{ fontWeight: "700", color: colors.text }}>
              +{bonusAlze} ALZE
            </Text>{" "}
            (jusqu&apos;à {capQuota} invitations par mois).
          </>
        ) : (
          "Votre compte doit être actif on-chain (validation Fondation) pour partager votre lien de parrainage."
        )}
      </Text>

      <Pressable
        disabled={!isMemberActive}
        onPress={() => void handleCopy()}
        style={[
          styles.linkBox,
          {
            backgroundColor: isMemberActive ? colors.card : colors.cardMuted,
            borderColor: colors.border,
          },
        ]}
      >
        <Text
          style={[
            styles.linkText,
            { color: isMemberActive ? colors.textSecondary : colors.textMuted },
          ]}
          numberOfLines={1}
        >
          {isMemberActive ? shortUrl : "Lien désactivé tant que le compte est inactif"}
        </Text>
        {copied ? (
          <Check size={14} color="#059669" />
        ) : (
          <Copy size={14} color={colors.textMuted} />
        )}
      </Pressable>

      <View style={styles.btnRow}>
        <Pressable
          disabled={!isMemberActive}
          onPress={() => void handleShare()}
          style={({ pressed }) => [
            styles.shareBtn,
            {
              backgroundColor: isMemberActive
                ? colors.primaryBg
                : colors.border,
              opacity: !isMemberActive ? 0.7 : pressed ? 0.85 : 1,
            },
          ]}
        >
          <Share2
            size={15}
            color={isMemberActive ? colors.primaryText : colors.textMuted}
          />
          <Text
            style={[
              styles.shareBtnText,
              {
                color: isMemberActive ? colors.primaryText : colors.textMuted,
              },
            ]}
          >
            Envoyer le lien d&apos;invitation
          </Text>
        </Pressable>
        <Pressable
          disabled={!isMemberActive}
          onPress={() => void handleCopy()}
          style={({ pressed }) => [
            styles.copyBtn,
            {
              backgroundColor: isMemberActive ? colors.card : colors.cardMuted,
              borderColor: colors.border,
              opacity: !isMemberActive ? 0.7 : pressed ? 0.8 : 1,
            },
          ]}
        >
          {copied ? (
            <Check size={14} color="#059669" />
          ) : (
            <Copy
              size={14}
              color={isMemberActive ? colors.text : colors.textMuted}
            />
          )}
          <Text
            style={[
              styles.copyBtnText,
              { color: isMemberActive ? colors.text : colors.textMuted },
            ]}
          >
            {copied ? "Copié" : "Copier"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fullCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 11,
  },
  fullHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  fullTitle: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  bonusPill: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  bonusPillText: {
    fontSize: 11,
    fontWeight: "700",
  },
  fullDesc: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  warningNote: {
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: "500",
  },
  linkBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  linkText: {
    flex: 1,
    fontSize: 11.5,
    fontFamily: "Courier",
  },
  btnRow: {
    flexDirection: "row",
    gap: 8,
  },
  shareBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  shareBtnText: {
    fontSize: 13,
    fontWeight: "700",
  },
  copyBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 13,
  },
  copyBtnText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  compactCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 9,
  },
  compactTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  compactTitle: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  compactSub: {
    fontSize: 11.5,
    lineHeight: 16,
  },
});
