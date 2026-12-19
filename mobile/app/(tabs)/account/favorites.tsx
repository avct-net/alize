import React from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Bookmark,
  CalendarDays,
  MapPin,
  Megaphone,
} from "lucide-react-native";
import { AlizeImage } from "../../../src/components/AlizeImage";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useDAppData } from "../../../src/context/DAppDataContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import { formatNewsDateRange } from "../../../src/lib/newsTypes";
import { useTheme } from "../../../src/theme/ThemeProvider";

export default function AccountFavoritesScreen() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const { colors, isDark } = useTheme();
  const { favoriteNews, publicNews, removeFavoriteNews } = useDAppData();

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar
        title={t("dapp.account.menu.favoritesTitle")}
        onBack={() => router.back()}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {favoriteNews.length === 0 ? (
          <View style={[styles.emptyBox, { borderColor: colors.border }]}>
            <Bookmark size={30} color={colors.textMuted} strokeWidth={1.6} />
            <Text style={[styles.emptyText, { color: colors.textMuted }]}>
              {t("dapp.account.menu.favoritesEmpty")}
            </Text>
          </View>
        ) : (
          favoriteNews.map((fav) => {
            const live = publicNews.find((n) => n.id === fav.id);
            const title = live?.title ?? fav.title;
            const authorName = live?.authorName ?? fav.authorName;
            const locationLabel = live?.locationLabel ?? fav.locationLabel;
            const coverUrl =
              live?.images?.[0]?.url ?? live?.imageUrl ?? fav.imageUrl;
            const newsType = live?.newsType ?? fav.newsType;
            const startDate = live?.startDate ?? fav.startDate;
            const endDate = live?.endDate ?? fav.endDate;

            const openDetail = () =>
              router.push(
                {
                  pathname: "/(tabs)/ecosystem/news-detail",
                  params: { id: fav.id },
                },
                { withAnchor: true },
              );

            return (
              <Pressable
                key={fav.id}
                onPress={openDetail}
                style={({ pressed }) => [
                  styles.card,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: pressed ? 0.92 : 1,
                    shadowOpacity: isDark ? 0 : 0.05,
                  },
                ]}
              >
                <View
                  style={[
                    styles.thumbWrap,
                    { backgroundColor: colors.cardMuted },
                  ]}
                >
                  {coverUrl ? (
                    <AlizeImage uri={coverUrl} style={styles.thumbImg} />
                  ) : (
                    <View style={styles.thumbFallback}>
                      <Megaphone size={20} color="#A3A3A3" />
                    </View>
                  )}
                </View>

                <View style={styles.cardBody}>
                  <View style={styles.topRow}>
                    <View
                      style={[
                        styles.typeBadge,
                        { backgroundColor: colors.cardMuted },
                      ]}
                    >
                      <Text
                        style={[
                          styles.typeBadgeText,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {t(`dapp.ecosystem.news.types.${newsType}`)}
                      </Text>
                    </View>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        Haptics.selectionAsync().catch(() => {});
                        removeFavoriteNews(fav.id);
                      }}
                      hitSlop={8}
                      accessibilityLabel={t("dapp.account.menu.removeFavorite")}
                    >
                      <Bookmark
                        size={18}
                        color={colors.accent}
                        fill={colors.accent}
                        strokeWidth={1.9}
                      />
                    </Pressable>
                  </View>

                  <Text
                    style={[styles.title, { color: colors.text }]}
                    numberOfLines={2}
                  >
                    {title}
                  </Text>

                  <Text
                    style={[styles.author, { color: colors.textSecondary }]}
                    numberOfLines={1}
                  >
                    {authorName}
                  </Text>

                  <View style={styles.metaRow}>
                    <View style={styles.metaItem}>
                      <CalendarDays size={11.5} color={colors.textMuted} />
                      <Text
                        style={[styles.metaText, { color: colors.textMuted }]}
                      >
                        {formatNewsDateRange(startDate, endDate, locale)}
                      </Text>
                    </View>
                    <View style={styles.metaItem}>
                      <MapPin size={11.5} color={colors.textMuted} />
                      <Text
                        style={[styles.metaText, { color: colors.textMuted }]}
                      >
                        {locationLabel}
                      </Text>
                    </View>
                  </View>
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 20, gap: 12 },
  emptyBox: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 18,
    padding: 32,
    alignItems: "center",
    gap: 10,
  },
  emptyText: { fontSize: 13, textAlign: "center", lineHeight: 19 },
  card: {
    flexDirection: "row",
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    shadowColor: "#000000",
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  thumbWrap: {
    width: 84,
    height: 84,
    borderRadius: 12,
    overflow: "hidden",
  },
  thumbImg: { width: "100%", height: "100%" },
  thumbFallback: {
    width: "100%",
    height: "100%",
    backgroundColor: "#262626",
    alignItems: "center",
    justifyContent: "center",
  },
  cardBody: { flex: 1, minWidth: 0, gap: 4 },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  typeBadge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  typeBadgeText: { fontSize: 10.5, fontWeight: "600" },
  title: { fontSize: 14, fontWeight: "700", lineHeight: 18 },
  author: { fontSize: 12, fontWeight: "500" },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 2 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 3 },
  metaText: { fontSize: 11 },
});
