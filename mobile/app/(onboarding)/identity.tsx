import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Camera, ShieldCheck, Trash2, Upload } from "lucide-react-native";
import { AlizeImage } from "../../src/components/AlizeImage";
import { TopAppBar } from "../../src/components/TopAppBar";
import { useAuth } from "../../src/context/AuthContext";
import { useOnboarding } from "../../src/context/OnboardingContext";
import { useI18n } from "../../src/i18n/I18nProvider";
import { uploadProfileImage } from "../../src/lib/api";
import { getMemberTypeMeta } from "../../src/lib/memberTypes";
import { useTheme } from "../../src/theme/ThemeProvider";

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

function guessMimeType(uri: string, provided?: string | null): string {
  if (
    provided &&
    ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(provided)
  ) {
    return provided;
  }
  const lower = uri.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}

export default function IdentityScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { session } = useAuth();
  const {
    location,
    memberType,
    name,
    setName,
    sigle,
    setSigle,
    profileImageUrl,
    setProfileImageUrl,
  } = useOnboarding();

  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  if (!location || memberType === null || !session) {
    return null;
  }

  const typeMeta = getMemberTypeMeta(memberType);
  const previewSrc = localPreview ?? profileImageUrl;
  const canContinue = name.trim().length >= 2 && !uploading;

  const handlePickImage = async () => {
    setUploadError(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setUploadError(t("identity.imageUploadError"));
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.82,
      base64: true,
    });

    if (result.canceled || !result.assets?.[0]) {
      return;
    }

    const asset = result.assets[0];
    if (asset.fileSize && asset.fileSize > MAX_IMAGE_SIZE_BYTES) {
      setUploadError(t("identity.imageTooLarge"));
      return;
    }

    const mimeType = guessMimeType(asset.uri, asset.mimeType);
    const ext = mimeType.split("/")[1] || "jpg";
    const fileName = asset.fileName || `profile-${Date.now()}.${ext}`;

    setLocalPreview(asset.uri);
    setUploading(true);
    try {
      const uploaded = await uploadProfileImage({
        uri: asset.uri,
        mimeType,
        fileName,
        base64: asset.base64,
      });
      setProfileImageUrl(uploaded.url);
    } catch (err) {
      setLocalPreview(null);
      setUploadError(
        err instanceof Error ? err.message : t("identity.imageUploadError"),
      );
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveImage = () => {
    setUploadError(null);
    setLocalPreview(null);
    setProfileImageUrl(null);
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top", "bottom"]}
    >
      <TopAppBar
        title={t("identity.headerTitle")}
        onBack={() => router.back()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View>
            <View
              style={[styles.pill, { backgroundColor: colors.cardMuted }]}
            >
              <Text
                style={[styles.pillText, { color: colors.textSecondary }]}
              >
                {t(`memberTypes.${typeMeta.key}.title`)} •{" "}
                {location.communeName} (
                {location.departmentCode || location.countryCode})
              </Text>
            </View>

            <Text style={[styles.title, { color: colors.text }]}>
              {t("identity.title")}
            </Text>
            <Text style={[styles.subtitle, { color: colors.textMuted }]}>
              {t("identity.subtitle")}
            </Text>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: colors.text }]}>
              {t(`memberTypes.${typeMeta.key}.nameLabel`)}{" "}
              <Text style={{ color: colors.dangerText }}>*</Text>
            </Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder={t(`memberTypes.${typeMeta.key}.namePlaceholder`)}
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: colors.text }]}>
              {t(`memberTypes.${typeMeta.key}.sigleLabel`)}
            </Text>
            <TextInput
              value={sigle}
              onChangeText={(v) => setSigle(v.toUpperCase())}
              maxLength={12}
              autoCapitalize="characters"
              placeholder={t(`memberTypes.${typeMeta.key}.siglePlaceholder`)}
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
            <Text style={[styles.hint, { color: colors.textMuted }]}>
              {t("identity.sigleHint")}
            </Text>
          </View>

          {/* Optional Profile Image Upload */}
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: colors.text }]}>
              {t("identity.imageLabel")}{" "}
              <Text style={[styles.optional, { color: colors.textMuted }]}>
                ({t("common.optional")})
              </Text>
            </Text>

            {previewSrc ? (
              <View
                style={[
                  styles.previewCard,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                  },
                ]}
              >
                <AlizeImage uri={previewSrc} style={styles.previewImg} />
                <View style={styles.previewMeta}>
                  <Text style={[styles.previewTitle, { color: colors.text }]}>
                    {uploading
                      ? t("identity.imageUploading")
                      : t("identity.imageUploaded")}
                  </Text>
                  <View style={styles.previewActions}>
                    <Pressable
                      disabled={uploading}
                      onPress={handlePickImage}
                      style={[
                        styles.smallBtn,
                        { backgroundColor: colors.cardMuted },
                      ]}
                    >
                      {uploading ? (
                        <ActivityIndicator
                          size="small"
                          color={colors.text}
                        />
                      ) : (
                        <Camera size={14} color={colors.text} />
                      )}
                      <Text
                        style={[styles.smallBtnText, { color: colors.text }]}
                      >
                        {t("identity.imageChange")}
                      </Text>
                    </Pressable>

                    <Pressable
                      disabled={uploading}
                      onPress={handleRemoveImage}
                      style={[
                        styles.smallBtn,
                        { backgroundColor: colors.dangerBg },
                      ]}
                    >
                      <Trash2 size={14} color={colors.dangerText} />
                      <Text
                        style={[
                          styles.smallBtnText,
                          { color: colors.dangerText },
                        ]}
                      >
                        {t("identity.imageRemove")}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            ) : (
              <Pressable
                disabled={uploading}
                onPress={handlePickImage}
                style={({ pressed }) => [
                  styles.uploadBox,
                  {
                    backgroundColor: colors.cardMuted,
                    borderColor: colors.border,
                    opacity: pressed ? 0.82 : 1,
                  },
                ]}
              >
                <View
                  style={[
                    styles.uploadIconWrap,
                    { backgroundColor: colors.card },
                  ]}
                >
                  {uploading ? (
                    <ActivityIndicator size="small" color={colors.accent} />
                  ) : (
                    <Upload size={20} color={colors.textSecondary} />
                  )}
                </View>
                <View style={styles.uploadMeta}>
                  <Text style={[styles.uploadCta, { color: colors.text }]}>
                    {uploading
                      ? t("identity.imageUploading")
                      : t("identity.imageUploadCta")}
                  </Text>
                  <Text
                    style={[styles.uploadHint, { color: colors.textMuted }]}
                  >
                    {t("identity.imageHint")}
                  </Text>
                </View>
              </Pressable>
            )}

            {uploadError ? (
              <Text style={[styles.errText, { color: colors.dangerText }]}>
                {uploadError}
              </Text>
            ) : null}
          </View>

          {/* Active AA Account card */}
          <View
            style={[
              styles.accountCard,
              {
                backgroundColor: colors.cardMuted,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.accountRow}>
              <ShieldCheck size={16} color="#059669" />
              <Text style={[styles.accountTitle, { color: colors.text }]}>
                {t("identity.accountSectionTitle")}
              </Text>
            </View>
            <Text style={[styles.accountSub, { color: colors.textMuted }]}>
              {t("identity.accountAA")}
              {session.email ? ` • ${session.email}` : ""}
            </Text>
          </View>
        </ScrollView>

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
            disabled={!canContinue}
            onPress={() => router.push("/(onboarding)/payment")}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: canContinue
                  ? colors.primaryBg
                  : colors.disabledBg,
                opacity: pressed ? 0.88 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.primaryBtnText,
                {
                  color: canContinue ? colors.primaryText : colors.disabledText,
                },
              ]}
            >
              {t("identity.continueToPayment")}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  content: {
    paddingHorizontal: 20,
    paddingVertical: 18,
    gap: 18,
  },
  pill: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pillText: { fontSize: 12, fontWeight: "500" },
  title: { marginTop: 10, fontSize: 19, fontWeight: "700" },
  subtitle: { marginTop: 4, fontSize: 13, lineHeight: 19 },
  fieldGroup: { gap: 6 },
  label: { fontSize: 13, fontWeight: "600" },
  optional: { fontWeight: "400" },
  input: {
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 15,
    paddingVertical: 13,
    fontSize: 15,
  },
  hint: { fontSize: 11.5 },
  uploadBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 16,
    padding: 14,
  },
  uploadIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  uploadMeta: { flex: 1 },
  uploadCta: { fontSize: 13.5, fontWeight: "600" },
  uploadHint: { fontSize: 11.5, marginTop: 2 },
  previewCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
  },
  previewImg: {
    width: 64,
    height: 64,
    borderRadius: 12,
  },
  previewMeta: { flex: 1, gap: 8 },
  previewTitle: { fontSize: 12.5, fontWeight: "600" },
  previewActions: { flexDirection: "row", gap: 8 },
  smallBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
  },
  smallBtnText: { fontSize: 12, fontWeight: "500" },
  errText: { fontSize: 12 },
  accountCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 5,
  },
  accountRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  accountTitle: { fontSize: 12.5, fontWeight: "600" },
  accountSub: { fontSize: 12 },
  footer: {
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
  },
  primaryBtn: {
    borderRadius: 13,
    paddingVertical: 15,
    alignItems: "center",
  },
  primaryBtnText: { fontSize: 15, fontWeight: "600" },
});
