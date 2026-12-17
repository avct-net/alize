import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Globe,
  LogOut,
  Moon,
  Server,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react-native";
import {
  API_BASE_URL,
  CHAIN_ID,
  CHAIN_NAME,
  CONTRACT_ADDRESSES,
} from "../config/env";
import { useAuth } from "../context/AuthContext";
import { useOnboarding } from "../context/OnboardingContext";
import { useI18n } from "../i18n/I18nProvider";
import { MEMBERSHIP_REGISTRY_ABI } from "../lib/contracts";
import { alizePublicClient } from "../lib/publicClient";
import { useTheme } from "../theme/ThemeProvider";
import { AlizeImage } from "./AlizeImage";
import { AlizeLogo } from "./AlizeLogo";
import { InviteFriendCard } from "./InviteFriendCard";

interface BurgerMenuContextValue {
  isOpen: boolean;
  openMenu: () => void;
  closeMenu: () => void;
}

const BurgerMenuContext = createContext<BurgerMenuContextValue | null>(null);

function shortenAddress(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function getInitials(name: string, sigle?: string): string {
  if (sigle && sigle.trim().length > 0 && sigle.trim().length <= 3) {
    return sigle.trim().toUpperCase();
  }
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return name.trim().slice(0, 2).toUpperCase() || "AL";
}

export function BurgerMenuProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);

  const openMenu = useCallback(() => setIsOpen(true), []);
  const closeMenu = useCallback(() => setIsOpen(false), []);

  const value = useMemo(
    () => ({ isOpen, openMenu, closeMenu }),
    [isOpen, openMenu, closeMenu],
  );

  return (
    <BurgerMenuContext.Provider value={value}>
      {children}
      <BurgerMenuDrawer visible={isOpen} onClose={closeMenu} />
    </BurgerMenuContext.Provider>
  );
}

export function useBurgerMenu() {
  const ctx = useContext(BurgerMenuContext);
  if (!ctx) {
    throw new Error("useBurgerMenu must be used within BurgerMenuProvider");
  }
  return ctx;
}

function BurgerMenuDrawer({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { locale, setLocale, t } = useI18n();
  const { theme, setTheme, colors } = useTheme();
  const { session, membership, signOut } = useAuth();
  const { resetOnboarding } = useOnboarding();
  const [onChainMemberActive, setOnChainMemberActive] = useState<
    boolean | undefined
  >(undefined);

  useEffect(() => {
    if (!visible || !membership) return;
    let cancelled = false;
    alizePublicClient
      .readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "isActive",
        args: [membership.memberAddress],
      })
      .then((active) => {
        if (!cancelled) setOnChainMemberActive(Boolean(active));
      })
      .catch(() => {
        // Keep fallback
      });
    return () => {
      cancelled = true;
    };
  }, [visible, membership]);

  const canInviteFriend =
    onChainMemberActive !== undefined
      ? onChainMemberActive
      : membership?.isActive !== false;

  const handleSignOutPress = () => {
    Alert.alert(
      t("mobile.signOutConfirmTitle"),
      t("mobile.signOutConfirmMessage"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("dapp.account.signOut"),
          style: "destructive",
          onPress: async () => {
            onClose();
            await signOut();
            resetOnboarding();
            router.replace("/(auth)/login");
          },
        },
      ],
    );
  };

  const displayName = membership?.name || session?.email || t("mobile.notConnected");
  const initials = getInitials(
    membership?.name || session?.email || "AL",
    membership?.sigle,
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.root}>
        <Pressable
          style={[styles.backdrop, { backgroundColor: colors.overlay }]}
          onPress={onClose}
        />
        <View
          style={[
            styles.drawer,
            {
              backgroundColor: colors.background,
              borderLeftColor: colors.border,
              paddingTop: Math.max(insets.top, 16) + 8,
              paddingBottom: Math.max(insets.bottom, 20) + 8,
            },
          ]}
        >
          {/* Drawer Header */}
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <View style={styles.brandRow}>
              <View
                style={[
                  styles.brandBadge,
                  { backgroundColor: colors.primaryBg },
                ]}
              >
                <AlizeLogo size={20} color={colors.primaryText} />
              </View>
              <View>
                <Text style={[styles.brandTitle, { color: colors.text }]}>
                  Alize Chain
                </Text>
                <Text style={[styles.brandSub, { color: colors.textMuted }]}>
                  {t("mobile.menuTitle")}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityLabel={t("common.close")}
              style={({ pressed }) => [
                styles.closeBtn,
                {
                  backgroundColor: pressed ? colors.cardMuted : "transparent",
                },
              ]}
            >
              <X size={20} color={colors.text} strokeWidth={2} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Session card */}
            {session ? (
              <View
                style={[
                  styles.sectionCard,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.profileRow}>
                  {membership?.avatarUrl ? (
                    <AlizeImage
                      uri={membership.avatarUrl}
                      style={styles.avatarImage}
                    />
                  ) : (
                    <View
                      style={[
                        styles.avatarFallback,
                        { backgroundColor: colors.primaryBg },
                      ]}
                    >
                      <Text
                        style={[
                          styles.avatarInitials,
                          { color: colors.primaryText },
                        ]}
                      >
                        {initials}
                      </Text>
                    </View>
                  )}
                  <View style={styles.profileMeta}>
                    <Text
                      style={[styles.profileName, { color: colors.text }]}
                      numberOfLines={1}
                    >
                      {displayName}
                    </Text>
                    {session.email && membership?.name && (
                      <Text
                        style={[styles.profileSub, { color: colors.textMuted }]}
                        numberOfLines={1}
                      >
                        {session.email}
                      </Text>
                    )}
                    <View style={styles.addrRow}>
                      <ShieldCheck size={12} color={colors.accent} />
                      <Text
                        style={[styles.monoText, { color: colors.textMuted }]}
                      >
                        {shortenAddress(membership?.memberAddress || session.address)}
                      </Text>
                    </View>
                  </View>
                </View>
              </View>
            ) : null}

            {/* 1.2 Invite Friend (referral link) in Burger Menu */}
            {membership ? (
              <InviteFriendCard
                variant="compact"
                memberAddress={membership.memberAddress}
                isMemberActive={canInviteFriend}
              />
            ) : null}

            {/* Language Switcher FR / EN */}
            <View
              style={[
                styles.sectionCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={styles.sectionHeader}>
                <Globe size={16} color={colors.textMuted} />
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  {t("dapp.settings.language")}
                </Text>
              </View>
              <View style={styles.toggleRow}>
                {(["fr", "en"] as const).map((code) => {
                  const active = locale === code;
                  return (
                    <Pressable
                      key={code}
                      onPress={() => setLocale(code)}
                      style={[
                        styles.toggleBtn,
                        {
                          backgroundColor: active
                            ? colors.primaryBg
                            : colors.cardMuted,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.toggleBtnText,
                          {
                            color: active
                              ? colors.primaryText
                              : colors.textSecondary,
                          },
                        ]}
                      >
                        {code === "fr" ? "Français" : "English"}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Theme Switcher Light / Dark */}
            <View
              style={[
                styles.sectionCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={styles.sectionHeader}>
                {theme === "dark" ? (
                  <Moon size={16} color={colors.textMuted} />
                ) : (
                  <Sun size={16} color={colors.textMuted} />
                )}
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  {t("dapp.settings.appearance")}
                </Text>
              </View>
              <View style={styles.toggleRow}>
                <Pressable
                  onPress={() => setTheme("light")}
                  style={[
                    styles.toggleBtn,
                    {
                      backgroundColor:
                        theme === "light" ? colors.primaryBg : colors.cardMuted,
                    },
                  ]}
                >
                  <Sun
                    size={15}
                    color={
                      theme === "light"
                        ? colors.primaryText
                        : colors.textSecondary
                    }
                  />
                  <Text
                    style={[
                      styles.toggleBtnText,
                      {
                        color:
                          theme === "light"
                            ? colors.primaryText
                            : colors.textSecondary,
                      },
                    ]}
                  >
                    {t("dapp.settings.lightMode")}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setTheme("dark")}
                  style={[
                    styles.toggleBtn,
                    {
                      backgroundColor:
                        theme === "dark" ? colors.primaryBg : colors.cardMuted,
                    },
                  ]}
                >
                  <Moon
                    size={15}
                    color={
                      theme === "dark"
                        ? colors.primaryText
                        : colors.textSecondary
                    }
                  />
                  <Text
                    style={[
                      styles.toggleBtnText,
                      {
                        color:
                          theme === "dark"
                            ? colors.primaryText
                            : colors.textSecondary,
                      },
                    ]}
                  >
                    {t("dapp.settings.darkMode")}
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Backend & Network Info */}
            <View
              style={[
                styles.sectionCard,
                {
                  backgroundColor: colors.cardMuted,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={styles.sectionHeader}>
                <Server size={15} color={colors.accent} />
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  {t("mobile.networkLabel")}
                </Text>
              </View>
              <Text style={[styles.metaLine, { color: colors.textSecondary }]}>
                {API_BASE_URL.replace(/^https?:\/\//, "")}
              </Text>
              <Text style={[styles.metaLine, { color: colors.textMuted }]}>
                {CHAIN_NAME} • Chain ID {CHAIN_ID} • ERC-4337
              </Text>
            </View>
          </ScrollView>

          {/* Footer Sign Out */}
          {session && (
            <View style={[styles.footer, { borderTopColor: colors.border }]}>
              <Pressable
                onPress={handleSignOutPress}
                style={({ pressed }) => [
                  styles.signOutBtn,
                  {
                    backgroundColor: colors.dangerBg,
                    borderColor: colors.dangerBorder,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <LogOut size={16} color={colors.dangerText} />
                <Text style={[styles.signOutText, { color: colors.dangerText }]}>
                  {t("dapp.account.signOut")}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  drawer: {
    width: "82%",
    maxWidth: 340,
    height: "100%",
    borderLeftWidth: 1,
    justifyContent: "space-between",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  brandBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  brandBadgeText: {
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: -0.3,
  },
  brandTitle: {
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  brandSub: {
    fontSize: 11,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 18,
    gap: 14,
  },
  sectionCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "600",
  },
  toggleRow: {
    flexDirection: "row",
    gap: 8,
  },
  toggleBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 11,
  },
  toggleBtnText: {
    fontSize: 13,
    fontWeight: "600",
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  avatarImage: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  avatarFallback: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitials: {
    fontSize: 15,
    fontWeight: "700",
  },
  profileMeta: {
    flex: 1,
    minWidth: 0,
  },
  profileName: {
    fontSize: 15,
    fontWeight: "700",
  },
  profileSub: {
    fontSize: 12,
    marginTop: 1,
  },
  addrRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
  },
  monoText: {
    fontSize: 11,
    fontFamily: "Courier",
  },
  metaLine: {
    fontSize: 12,
    lineHeight: 17,
  },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 14,
    borderTopWidth: 1,
  },
  signOutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  signOutText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
