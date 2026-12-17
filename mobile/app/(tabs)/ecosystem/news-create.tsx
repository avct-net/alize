import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ImageUp,
  PencilLine,
  Sparkles,
  Trash2,
} from "lucide-react-native";
import { AlizeImage } from "../../../src/components/AlizeImage";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useAuth } from "../../../src/context/AuthContext";
import { useDAppData } from "../../../src/context/DAppDataContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import {
  fetchMyNews,
  publishNewsItem,
  reviseNewsItem,
  uploadNewsImage,
} from "../../../src/lib/api";
import { resolveRegionCode } from "../../../src/lib/geo";
import {
  evaluateNewsQuality,
  NEWS_TYPE_VALUES,
  type NewsItem,
  type NewsType,
} from "../../../src/lib/newsTypes";
import { useTheme } from "../../../src/theme/ThemeProvider";

export default function EcosystemNewsCreateScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { membership } = useAuth();
  const { canCreateNews, recordActivity, refreshAll } = useDAppData();

  const todayIso = new Date().toISOString().slice(0, 10);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [newsType, setNewsType] = useState<NewsType>("exhibition");
  const [typePickerOpen, setTypePickerOpen] = useState(false);
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState("");
  const [summary, setSummary] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [myNews, setMyNews] = useState<NewsItem[]>([]);
  const [loadingMine, setLoadingMine] = useState(true);

  const loadMine = useCallback(async () => {
    if (!membership) return;
    setLoadingMine(true);
    try {
      const items = await fetchMyNews(membership.memberAddress);
      setMyNews(items);
    } catch {
      // Ignore
    } finally {
      setLoadingMine(false);
    }
  }, [membership]);

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  if (!membership) return null;

  const quality = evaluateNewsQuality({
    summary,
    imageUrl: imageUrl || undefined,
    startDate,
    endDate: endDate || undefined,
  });

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setNewsType("exhibition");
    setStartDate(todayIso);
    setEndDate("");
    setSummary("");
    setImageUrl("");
    setLocalPreview(null);
  };

  const handlePickImage = async () => {
    setError(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError(t("dapp.home.news.uploadError"));
      return;
    }

    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [16, 9],
      quality: 0.82,
      base64: true,
    });

    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    setLocalPreview(asset.uri);
    setUploadingImage(true);
    try {
      const uploaded = await uploadNewsImage({
        uri: asset.uri,
        mimeType: asset.mimeType ?? undefined,
        fileName: asset.fileName ?? `news-${Date.now()}.jpg`,
        base64: asset.base64,
      });
      setImageUrl(uploaded.url);
    } catch (err) {
      setLocalPreview(null);
      setError(
        err instanceof Error ? err.message : t("dapp.home.news.uploadError"),
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSubmit = async () => {
    setError(null);
    setFeedback(null);

    if (!canCreateNews) {
      setError(t("dapp.home.news.createRowLocked"));
      return;
    }

    const trimmedTitle = title.trim();
    const trimmedSummary = summary.trim();
    if (trimmedTitle.length < 3 || trimmedTitle.length > 140) {
      setError("Le titre doit contenir entre 3 et 140 caractères.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate.trim())) {
      setError("Date de début invalide (format AAAA-MM-JJ requis).");
      return;
    }
    if (
      endDate.trim() &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(endDate.trim()) ||
        endDate.trim() < startDate.trim())
    ) {
      setError("Date de fin invalide (AAAA-MM-JJ, postérieure à la date de début).");
      return;
    }
    if (trimmedSummary.length < 10 || trimmedSummary.length > 500) {
      setError("Le descriptif court doit contenir entre 10 et 500 caractères.");
      return;
    }

    setSubmitting(true);
    try {
      if (editingId) {
        await reviseNewsItem({
          id: editingId,
          actorAddress: membership.memberAddress,
          title: trimmedTitle,
          newsType,
          startDate: startDate.trim(),
          endDate: endDate.trim() || undefined,
          summary: trimmedSummary,
          imageUrl: imageUrl || undefined,
        });
        setFeedback(t("dapp.home.news.updatedSuccess"));
      } else {
        const regionCode =
          membership.location.regionCode ||
          resolveRegionCode(
            membership.location.countryCode,
            membership.location.departmentCode,
          );
        const result = await publishNewsItem({
          title: trimmedTitle,
          newsType,
          startDate: startDate.trim(),
          endDate: endDate.trim() || undefined,
          summary: trimmedSummary,
          imageUrl: imageUrl || undefined,
          authorAddress: membership.memberAddress,
          authorName: membership.name,
          authorSigle: membership.sigle || undefined,
          authorMemberType: membership.memberType,
          locationLabel: `${membership.location.communeName} (${membership.location.departmentCode || membership.location.countryCode})`,
          countryCode: membership.location.countryCode,
          regionCode: regionCode || undefined,
          departmentCode: membership.location.departmentCode || undefined,
        });

        if (result.ircCredited) {
          recordActivity({
            id: `news-publish-${result.item.id}`,
            title: t("dapp.home.news.publishedActivityTitle", {
              title: result.item.title,
            }),
            venueName: result.item.authorName,
            actionKind: "NEWS_PUBLISH",
            serviceId: 3,
            locationLabel: result.item.locationLabel,
            mode: result.onChainRecorded ? "onchain" : "poc_simulated",
            txHash: result.onChainTxHash,
            ircDelta: result.ircDelta,
            newsId: result.item.id,
            timestamp: result.item.createdAt,
          });
        }

        setFeedback(
          result.onChainRecorded
            ? t("dapp.home.news.createdSuccessOnChain", {
                delta: result.ircDelta.toFixed(1),
              })
            : result.ircCredited
              ? t("dapp.home.news.createdSuccessWithIrc", {
                  delta: result.ircDelta.toFixed(1),
                })
              : t("dapp.home.news.createdSuccess"),
        );
      }

      Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
      resetForm();
      await Promise.all([loadMine(), refreshAll()]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Impossible de publier l'actualité.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const startEditItem = (item: NewsItem) => {
    setEditingId(item.id);
    setTitle(item.title);
    setNewsType(item.newsType);
    setStartDate(item.startDate);
    setEndDate(item.endDate ?? "");
    setSummary(item.summary);
    setImageUrl(item.imageUrl ?? "");
    setLocalPreview(null);
    setError(null);
    setFeedback(null);
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar
        title={
          editingId
            ? t("dapp.home.news.editTitle")
            : t("dapp.home.news.createTitle")
        }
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
          {/* Quality / IRC preview */}
          <View
            style={[
              styles.ircBox,
              { backgroundColor: colors.cardMuted, borderColor: colors.border },
            ]}
          >
            <View style={styles.ircHeader}>
              <Sparkles size={15} color={colors.accent} />
              <Text style={[styles.ircTitle, { color: colors.text }]}>
                {t("dapp.home.news.ircPreviewTitle")}
              </Text>
              <Text style={[styles.ircValue, { color: colors.accent }]}>
                +{quality.ircDelta.toFixed(1)} %
              </Text>
            </View>
            <View style={styles.criteriaRow}>
              <Text style={[styles.critChip, { color: "#059669" }]}>
                ✓ {t("dapp.home.news.ircCriterionBase")}
              </Text>
              <Text
                style={[
                  styles.critChip,
                  {
                    color: quality.checks.hasImage
                      ? "#059669"
                      : colors.textMuted,
                  },
                ]}
              >
                {quality.checks.hasImage ? "✓" : "○"}{" "}
                {t("dapp.home.news.ircCriterionImage")}
              </Text>
              <Text
                style={[
                  styles.critChip,
                  {
                    color: quality.checks.wellCalibratedSummary
                      ? "#059669"
                      : colors.textMuted,
                  },
                ]}
              >
                {quality.checks.wellCalibratedSummary ? "✓" : "○"}{" "}
                {t("dapp.home.news.ircCriterionSummary")}
              </Text>
              <Text
                style={[
                  styles.critChip,
                  {
                    color: quality.checks.hasDateRange
                      ? "#059669"
                      : colors.textMuted,
                  },
                ]}
              >
                {quality.checks.hasDateRange ? "✓" : "○"}{" "}
                {t("dapp.home.news.ircCriterionDates")}
              </Text>
            </View>
          </View>

          {/* Form fields */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>
              {t("dapp.home.news.fieldTitle")} *
            </Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              maxLength={140}
              placeholder={t("dapp.home.news.fieldTitlePlaceholder")}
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

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>
              {t("dapp.home.news.fieldType")} *
            </Text>
            <Pressable
              onPress={() => setTypePickerOpen(true)}
              style={[
                styles.selector,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.selectorText, { color: colors.text }]}>
                {t(`dapp.ecosystem.news.types.${newsType}`)}
              </Text>
              <ChevronDown size={17} color={colors.textMuted} />
            </Pressable>
          </View>

          <View style={styles.dateRow}>
            <View style={[styles.field, styles.flex]}>
              <Text style={[styles.label, { color: colors.text }]}>
                {t("dapp.home.news.fieldStartDate")} *
              </Text>
              <TextInput
                value={startDate}
                onChangeText={setStartDate}
                placeholder="AAAA-MM-JJ"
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
            <View style={[styles.field, styles.flex]}>
              <Text style={[styles.label, { color: colors.text }]}>
                {t("dapp.home.news.fieldEndDate")}
              </Text>
              <TextInput
                value={endDate}
                onChangeText={setEndDate}
                placeholder="AAAA-MM-JJ"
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
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>
              {t("dapp.home.news.fieldSummary")} * ({summary.trim().length}/500)
            </Text>
            <TextInput
              value={summary}
              onChangeText={setSummary}
              maxLength={500}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              placeholder={t("dapp.home.news.fieldSummaryPlaceholder")}
              placeholderTextColor={colors.textMuted}
              style={[
                styles.textarea,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
          </View>

          {/* Image uploader */}
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>
              {t("dapp.home.news.fieldImage")}
            </Text>
            {localPreview || imageUrl ? (
              <View
                style={[
                  styles.imgPreviewCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <AlizeImage
                  uri={localPreview || imageUrl}
                  style={styles.imgPreview}
                />
                <View style={styles.imgActions}>
                  <Pressable
                    disabled={uploadingImage}
                    onPress={handlePickImage}
                    style={[
                      styles.smallBtn,
                      { backgroundColor: colors.cardMuted },
                    ]}
                  >
                    <Text style={[styles.smallBtnText, { color: colors.text }]}>
                      {t("dapp.home.news.changeImage")}
                    </Text>
                  </Pressable>
                  <Pressable
                    disabled={uploadingImage}
                    onPress={() => {
                      setImageUrl("");
                      setLocalPreview(null);
                    }}
                    style={[
                      styles.smallBtn,
                      { backgroundColor: colors.dangerBg },
                    ]}
                  >
                    <Trash2 size={13} color={colors.dangerText} />
                    <Text
                      style={[
                        styles.smallBtnText,
                        { color: colors.dangerText },
                      ]}
                    >
                      {t("dapp.home.news.removeImage")}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <Pressable
                disabled={uploadingImage}
                onPress={handlePickImage}
                style={[
                  styles.uploadBtn,
                  {
                    backgroundColor: colors.cardMuted,
                    borderColor: colors.border,
                  },
                ]}
              >
                {uploadingImage ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : (
                  <ImageUp size={18} color={colors.textSecondary} />
                )}
                <Text
                  style={[styles.uploadBtnText, { color: colors.textSecondary }]}
                >
                  {uploadingImage
                    ? t("dapp.home.news.uploadingImage")
                    : t("dapp.home.news.uploadImageCta")}
                </Text>
              </Pressable>
            )}
          </View>

          {error ? (
            <View
              style={[
                styles.alertBox,
                {
                  backgroundColor: colors.dangerBg,
                  borderColor: colors.dangerBorder,
                },
              ]}
            >
              <Text style={[styles.alertText, { color: colors.dangerText }]}>
                {error}
              </Text>
            </View>
          ) : null}

          {feedback ? (
            <View style={styles.successBox}>
              <CheckCircle2 size={16} color="#059669" />
              <Text style={styles.successText}>{feedback}</Text>
            </View>
          ) : null}

          <View style={styles.submitRow}>
            {editingId ? (
              <Pressable
                onPress={resetForm}
                style={[
                  styles.cancelBtn,
                  { borderColor: colors.border, backgroundColor: colors.card },
                ]}
              >
                <Text style={[styles.cancelBtnText, { color: colors.text }]}>
                  {t("common.cancel")}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              disabled={submitting || uploadingImage || !canCreateNews}
              onPress={handleSubmit}
              style={({ pressed }) => [
                styles.submitBtn,
                {
                  backgroundColor: colors.primaryBg,
                  opacity:
                    submitting || uploadingImage || !canCreateNews
                      ? 0.55
                      : pressed
                        ? 0.88
                        : 1,
                },
              ]}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={colors.primaryText} />
              ) : null}
              <Text
                style={[styles.submitBtnText, { color: colors.primaryText }]}
              >
                {editingId
                  ? t("dapp.home.news.saveRevisionBtn")
                  : t("dapp.home.news.publishBtn")}
              </Text>
            </Pressable>
          </View>

          {/* My published news */}
          <View style={styles.mineSection}>
            <Text style={[styles.mineHeading, { color: colors.text }]}>
              {t("dapp.home.news.myPublicationsTitle")}
            </Text>
            {loadingMine ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : myNews.length === 0 ? (
              <Text style={[styles.mineEmpty, { color: colors.textMuted }]}>
                {t("dapp.home.news.myPublicationsEmpty")}
              </Text>
            ) : (
              myNews.map((item) => (
                <View
                  key={item.id}
                  style={[
                    styles.mineCard,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.mineTop}>
                    <Text
                      style={[styles.mineTitle, { color: colors.text }]}
                      numberOfLines={2}
                    >
                      {item.title}
                    </Text>
                    <Pressable
                      onPress={() => startEditItem(item)}
                      style={[
                        styles.editBtn,
                        { backgroundColor: colors.cardMuted },
                      ]}
                    >
                      <PencilLine size={14} color={colors.text} />
                    </Pressable>
                  </View>
                  <Text style={[styles.mineMeta, { color: colors.textMuted }]}>
                    {t(`dapp.ecosystem.news.types.${item.newsType}`)} •{" "}
                    {item.startDate} •{" "}
                    {item.status === "on_hold"
                      ? t("dapp.home.news.statusOnHold")
                      : item.status === "disabled"
                        ? t("dapp.home.news.statusDisabled")
                        : t("dapp.home.news.statusPublished")}
                  </Text>
                  {item.moderationNote ? (
                    <Text
                      style={[styles.holdNote, { color: colors.warningText }]}
                    >
                      {t("dapp.home.news.moderationNoteLabel")} :{" "}
                      {item.moderationNote}
                    </Text>
                  ) : null}
                </View>
              ))
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Type Picker Modal */}
      <Modal
        visible={typePickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setTypePickerOpen(false)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}
            onPress={() => setTypePickerOpen(false)}
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.background,
                borderTopColor: colors.border,
              },
            ]}
          >
            <View style={styles.sheetHandle} />
            <Text style={[styles.sheetTitle, { color: colors.text }]}>
              {t("dapp.home.news.fieldType")}
            </Text>
            <ScrollView style={styles.sheetList}>
              {NEWS_TYPE_VALUES.map((val) => {
                const active = val === newsType;
                return (
                  <Pressable
                    key={val}
                    onPress={() => {
                      setNewsType(val);
                      setTypePickerOpen(false);
                    }}
                    style={[
                      styles.sheetRow,
                      {
                        borderBottomColor: colors.border,
                        backgroundColor: active
                          ? colors.cardMuted
                          : "transparent",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.sheetRowText,
                        {
                          color: colors.text,
                          fontWeight: active ? "700" : "400",
                        },
                      ]}
                    >
                      {t(`dapp.ecosystem.news.types.${val}`)}
                    </Text>
                    {active ? (
                      <Check size={17} color={colors.accent} strokeWidth={2.5} />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  content: { padding: 20, paddingBottom: 40, gap: 14 },
  ircBox: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 13,
    gap: 8,
  },
  ircHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  ircTitle: { flex: 1, fontSize: 12, fontWeight: "600" },
  ircValue: { fontSize: 13.5, fontWeight: "800" },
  criteriaRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  critChip: { fontSize: 11.5, fontWeight: "500" },
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: "600" },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14.5,
  },
  textarea: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    minHeight: 100,
  },
  dateRow: { flexDirection: "row", gap: 10 },
  selector: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  selectorText: { fontSize: 14.5, fontWeight: "500" },
  uploadBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 13,
    paddingVertical: 15,
  },
  uploadBtnText: { fontSize: 13, fontWeight: "600" },
  imgPreviewCard: {
    borderWidth: 1,
    borderRadius: 14,
    overflow: "hidden",
  },
  imgPreview: { width: "100%", height: 150 },
  imgActions: {
    flexDirection: "row",
    gap: 8,
    padding: 10,
  },
  smallBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 9,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  smallBtnText: { fontSize: 12, fontWeight: "600" },
  alertBox: { borderWidth: 1, borderRadius: 12, padding: 12 },
  alertText: { fontSize: 12.5, lineHeight: 18 },
  successBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(5, 150, 105, 0.12)",
    borderRadius: 12,
    padding: 12,
  },
  successText: { flex: 1, color: "#059669", fontSize: 12.5, fontWeight: "600" },
  submitRow: { flexDirection: "row", gap: 10 },
  cancelBtn: {
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 16,
    paddingVertical: 14,
    justifyContent: "center",
  },
  cancelBtnText: { fontSize: 14, fontWeight: "600" },
  submitBtn: {
    flex: 1,
    borderRadius: 13,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  submitBtnText: { fontSize: 14.5, fontWeight: "600" },
  mineSection: { marginTop: 12, gap: 10 },
  mineHeading: { fontSize: 16, fontWeight: "700" },
  mineEmpty: { fontSize: 13 },
  mineCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
    gap: 5,
  },
  mineTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 10,
  },
  mineTitle: { flex: 1, fontSize: 14, fontWeight: "700" },
  editBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  mineMeta: { fontSize: 11.5 },
  holdNote: { fontSize: 12, fontWeight: "500" },
  modalRoot: { flex: 1, justifyContent: "flex-end" },
  modalBackdrop: { ...StyleSheet.absoluteFill },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingTop: 10,
    paddingBottom: 32,
    maxHeight: "65%",
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#A3A3A3",
    alignSelf: "center",
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
    paddingBottom: 12,
  },
  sheetList: { paddingHorizontal: 16 },
  sheetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
  },
  sheetRowText: { fontSize: 15 },
});
