import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { MapPin, Search, ShieldCheck, Star } from "lucide-react-native";
import { AlizeImage } from "../../../src/components/AlizeImage";
import { TopAppBar } from "../../../src/components/TopAppBar";
import { useAuth } from "../../../src/context/AuthContext";
import { useI18n } from "../../../src/i18n/I18nProvider";
import { fetchActors } from "../../../src/lib/api";
import { getMemberTypeMeta, MemberTypeId } from "../../../src/lib/memberTypes";
import { generateSimulatedRating } from "../../../src/lib/rating";
import type { EnrichedActor } from "../../../src/lib/types";
import { useTheme } from "../../../src/theme/ThemeProvider";

type DirectoryFilter = "all" | "dept" | "venues" | "artists" | "networks";

export default function EcosystemDirectoryScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { colors } = useTheme();
  const { membership } = useAuth();

  const [actors, setActors] = useState<EnrichedActor[]>([]);
  const [otherActors, setOtherActors] = useState<EnrichedActor[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DirectoryFilter>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadActors = useCallback(async () => {
    if (!membership) return;
    try {
      const data = await fetchActors({
        country: membership.location.countryCode,
        department: membership.location.departmentCode,
        coordinates: membership.location.coordinates,
      });
      setActors(data.actors.filter((a) => a.isActive !== false));
      setOtherActors(data.otherActors.filter((a) => a.isActive !== false));
    } catch {
      // Keep current list gracefully
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [membership]);

  useEffect(() => {
    void loadActors();
  }, [loadActors]);

  const allActors = useMemo(
    () => [...actors, ...otherActors],
    [actors, otherActors],
  );

  const filteredActors = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allActors.filter((a) => {
      if (filter === "dept" && !a.sameDepartment) return false;
      if (
        filter === "venues" &&
        a.memberType !== MemberTypeId.EXHIBITION_VENUE &&
        a.memberType !== MemberTypeId.ARTIST_RUN_SPACE
      ) {
        return false;
      }
      if (filter === "artists" && a.memberType !== MemberTypeId.ARTIST) {
        return false;
      }
      if (
        filter === "networks" &&
        a.memberType !== MemberTypeId.CONTEMPORARY_ART_NETWORK
      ) {
        return false;
      }
      if (q) {
        const hay = `${a.name} ${a.sigle} ${a.communeName} ${a.departmentName}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [allActors, filter, query]);

  if (!membership) return null;

  const filters: { id: DirectoryFilter; label: string }[] = [
    { id: "all", label: t("dapp.ecosystem.directory.filterAll") },
    { id: "dept", label: t("dapp.ecosystem.directory.filterDept") },
    { id: "venues", label: t("dapp.ecosystem.directory.filterVenues") },
    { id: "artists", label: t("dapp.ecosystem.directory.filterArtists") },
    { id: "networks", label: t("dapp.ecosystem.directory.filterNetworks") },
  ];

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top"]}
    >
      <TopAppBar
        title={t("dapp.ecosystem.menu.directoryTitle")}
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
              void loadActors();
            }}
            tintColor={colors.accent}
          />
        }
      >
        {/* Search bar */}
        <View
          style={[
            styles.searchWrap,
            { backgroundColor: colors.cardMuted, borderColor: colors.border },
          ]}
        >
          <Search size={17} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t("dapp.ecosystem.directory.searchPlaceholder")}
            placeholderTextColor={colors.textMuted}
            style={[styles.searchInput, { color: colors.text }]}
          />
        </View>

        {/* Horizontal filter chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {filters.map((f) => {
            const active = filter === f.id;
            return (
              <Pressable
                key={f.id}
                onPress={() => setFilter(f.id)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active
                      ? colors.primaryBg
                      : colors.cardMuted,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    {
                      color: active
                        ? colors.primaryText
                        : colors.textSecondary,
                    },
                  ]}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {loading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>
              {t("common.loading")}
            </Text>
          </View>
        ) : filteredActors.length === 0 ? (
          <View style={[styles.emptyBox, { borderColor: colors.border }]}>
            <Text style={[styles.emptyText, { color: colors.textMuted }]}>
              {t("dapp.ecosystem.directory.empty")}
            </Text>
          </View>
        ) : (
          filteredActors.map((actor) => {
            const typeMeta = getMemberTypeMeta(actor.memberType);
            const { rating, votes } = generateSimulatedRating(
              `${actor.id}-${actor.name}`,
            );
            const isExpanded = expandedId === actor.id;
            const thumb = actor.images?.[0] || "/venues/cacn-1.jpg";

            return (
              <Pressable
                key={actor.id}
                onPress={() =>
                  setExpandedId(isExpanded ? null : actor.id)
                }
                style={[
                  styles.actorCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <View style={styles.actorTopRow}>
                  <AlizeImage uri={thumb} style={styles.actorThumb} />
                  <View style={styles.actorMeta}>
                    <View style={styles.titleRow}>
                      <Text
                        style={[styles.actorName, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {actor.name}
                      </Text>
                      {actor.sigle ? (
                        <Text
                          style={[
                            styles.actorSigle,
                            { color: colors.textMuted },
                          ]}
                        >
                          {actor.sigle}
                        </Text>
                      ) : null}
                    </View>
                    <Text
                      style={[styles.actorType, { color: colors.textSecondary }]}
                    >
                      {t(`memberTypes.${typeMeta.key}.title`)}
                    </Text>
                    <View style={styles.metaStats}>
                      <View style={styles.metaItem}>
                        <MapPin size={12} color={colors.textMuted} />
                        <Text
                          style={[
                            styles.metaText,
                            { color: colors.textMuted },
                          ]}
                        >
                          {actor.communeName} ({actor.departmentCode})
                          {actor.distanceKm !== null
                            ? ` • ${t("dapp.ecosystem.directory.kmAway", { km: actor.distanceKm.toFixed(1) })}`
                            : ""}
                        </Text>
                      </View>
                    </View>
                  </View>
                </View>

                <View style={styles.badgesRow}>
                  <View style={styles.metaItem}>
                    <Star size={12} color={colors.textMuted} />
                    <Text
                      style={[styles.ratingText, { color: colors.textSecondary }]}
                    >
                      {rating.toFixed(1)} ({votes}{" "}
                      {t("dapp.ecosystem.directory.votesLabel")})
                    </Text>
                  </View>
                  {actor.isBoostable ? (
                    <View
                      style={[
                        styles.boostBadge,
                        { backgroundColor: colors.cardMuted },
                      ]}
                    >
                      <ShieldCheck size={12} color={colors.accent} />
                      <Text
                        style={[styles.boostText, { color: colors.accent }]}
                      >
                        {t("dapp.ecosystem.directory.boostableBadge")}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {isExpanded && actor.description ? (
                  <View
                    style={[
                      styles.expandedBox,
                      { borderTopColor: colors.border },
                    ]}
                  >
                    <Text
                      style={[
                        styles.descText,
                        { color: colors.textSecondary },
                      ]}
                    >
                      {actor.description}
                    </Text>
                  </View>
                ) : null}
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
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  searchInput: { flex: 1, fontSize: 14.5, padding: 0 },
  chipsRow: { gap: 8, paddingVertical: 2 },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  chipText: { fontSize: 12.5, fontWeight: "600" },
  loadingWrap: {
    paddingVertical: 36,
    alignItems: "center",
    gap: 8,
  },
  loadingText: { fontSize: 12.5 },
  emptyBox: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 16,
    padding: 22,
    alignItems: "center",
  },
  emptyText: { fontSize: 13, textAlign: "center" },
  actorCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 13,
    gap: 10,
  },
  actorTopRow: { flexDirection: "row", gap: 12, alignItems: "center" },
  actorThumb: { width: 58, height: 58, borderRadius: 12 },
  actorMeta: { flex: 1, minWidth: 0, gap: 3 },
  titleRow: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  actorName: { fontSize: 14.5, fontWeight: "700", flexShrink: 1 },
  actorSigle: { fontSize: 12 },
  actorType: { fontSize: 12, fontWeight: "500" },
  metaStats: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontSize: 11.5 },
  badgesRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  ratingText: { fontSize: 11.5, fontWeight: "500" },
  boostBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  boostText: { fontSize: 11, fontWeight: "600" },
  expandedBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
  },
  descText: { fontSize: 12.5, lineHeight: 19 },
});
