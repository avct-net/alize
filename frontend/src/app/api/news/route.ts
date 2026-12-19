import { NextRequest, NextResponse } from "next/server";
import {
  createPublicClient,
  getAddress,
  http,
  isAddress,
} from "viem";
import { listPublicActors } from "@/lib/actors";
import { resolveMemberRoles } from "@/lib/adminAuth";
import {
  CONTRACT_ADDRESSES,
  MEMBERSHIP_REGISTRY_ABI,
} from "@/lib/contracts";
import {
  anchorNewsOnEditorialIndex,
  getLiveEditorialScoringConfig,
  moderateNewsOnEditorialIndex,
  updateNewsEditorialOnChain,
} from "@/lib/editorialChain";
import {
  sortNewsByMode,
  type NewsSortMode,
} from "@/lib/editorialScoring";
import { resolveRegionCode } from "@/lib/geo";
import { canPublishNewsMemberType, MemberTypeId } from "@/lib/memberTypes";
import {
  applyServerEditorialScoring,
  attachNewsEditorialAnchor,
  createNewsItem,
  isArchivedUnvalidatedNews,
  isRecentUnvalidatedNews,
  isValidNewsType,
  listNewsItems,
  moderateNewsItem,
  reviseOwnNewsItem,
} from "@/lib/news";
import { enrichPublicNewsItems } from "@/lib/newsEnrichment";
import {
  isValidNewsSortMode,
  MAX_NEWS_CONTENT_LENGTH,
  MAX_NEWS_IMAGES,
  type NewsImageItem,
  type NewsPracticalInfo,
} from "@/lib/newsTypes";

export const dynamic = "force-dynamic";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isAllowedNewsImagePath(url: string): boolean {
  return url.startsWith("/api/uploads/news/") || url.startsWith("/venues/");
}

function validateAndSanitizeImages(
  rawImages: unknown,
  fallbackImageUrl?: string,
): { images?: NewsImageItem[]; error?: string } {
  if (rawImages === undefined) {
    if (fallbackImageUrl) {
      if (!isAllowedNewsImagePath(fallbackImageUrl)) {
        return { error: "Chemin d'image non autorisé." };
      }
      return { images: [{ url: fallbackImageUrl }] };
    }
    return { images: undefined };
  }

  if (!Array.isArray(rawImages)) {
    return { error: "Format de galerie d'images invalide." };
  }
  if (rawImages.length > MAX_NEWS_IMAGES) {
    return {
      error: `Vous pouvez joindre au maximum ${MAX_NEWS_IMAGES} images par actualité.`,
    };
  }

  const sanitized: NewsImageItem[] = [];
  for (const entry of rawImages) {
    if (!entry || typeof entry !== "object") {
      return { error: "Élément d'image invalide." };
    }
    const obj = entry as { url?: unknown; caption?: unknown; alt?: unknown };
    const url = typeof obj.url === "string" ? obj.url.trim() : "";
    if (!url) continue;
    if (!isAllowedNewsImagePath(url)) {
      return { error: "Chemin d'image non autorisé." };
    }
    const caption =
      typeof obj.caption === "string"
        ? obj.caption.trim().slice(0, 180) || undefined
        : undefined;
    const alt =
      typeof obj.alt === "string"
        ? obj.alt.trim().slice(0, 140) || undefined
        : undefined;
    sanitized.push({ url, caption, alt });
  }

  return { images: sanitized };
}

function validateAndSanitizePracticalInfo(raw: unknown): {
  practicalInfo?: NewsPracticalInfo;
  error?: string;
} {
  if (raw === undefined || raw === null) {
    return { practicalInfo: undefined };
  }
  if (typeof raw !== "object") {
    return { error: "Format d'informations pratiques invalide." };
  }
  const obj = raw as Record<string, unknown>;
  const venueAddress =
    typeof obj.venueAddress === "string"
      ? obj.venueAddress.trim().slice(0, 200) || undefined
      : undefined;
  const openingHours =
    typeof obj.openingHours === "string"
      ? obj.openingHours.trim().slice(0, 180) || undefined
      : undefined;
  const admission =
    typeof obj.admission === "string"
      ? obj.admission.trim().slice(0, 180) || undefined
      : undefined;
  const externalUrl =
    typeof obj.externalUrl === "string"
      ? obj.externalUrl.trim().slice(0, 400) || undefined
      : undefined;

  if (externalUrl) {
    try {
      const parsed = new URL(externalUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return {
          error: "Le lien externe doit commencer par http:// ou https://.",
        };
      }
    } catch {
      return { error: "Lien externe invalide." };
    }
  }

  if (!venueAddress && !openingHours && !admission && !externalUrl) {
    return { practicalInfo: undefined };
  }

  return {
    practicalInfo: { venueAddress, openingHours, admission, externalUrl },
  };
}

async function checkOnChainActive(
  address: `0x${string}`,
): Promise<boolean | null> {
  const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL?.trim();
  if (!rpcUrl) return null;
  try {
    const client = createPublicClient({
      transport: http(rpcUrl, { timeout: 1500 }),
    });
    const [registered, active] = await Promise.all([
      client.readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "isRegistered",
        args: [address],
      }),
      client.readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "isActive",
        args: [address],
      }),
    ]);
    return registered ? Boolean(active) : null;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const scope = searchParams.get("scope") ?? "public";
    const actorAddress = searchParams.get("actorAddress")?.trim() ?? "";
    const authorAddress = searchParams.get("authorAddress")?.trim() ?? "";
    const rawSort = searchParams.get("sort")?.trim() ?? "relevance";
    const sortMode: NewsSortMode = isValidNewsSortMode(rawSort)
      ? rawSort
      : "relevance";
    const prefCountry = searchParams.get("country")?.trim().toUpperCase() || undefined;
    const prefRegion = searchParams.get("region")?.trim().toUpperCase() || undefined;
    const prefDepartment =
      searchParams.get("department")?.trim().toUpperCase() || undefined;

    const all = await listNewsItems();

    if (scope === "moderation") {
      const roles = await resolveMemberRoles(actorAddress);
      if (!roles.canManageActions) {
        return NextResponse.json(
          {
            error:
              "Accès refusé : seuls DEFAULT_ADMIN_ROLE et MODERATOR_ROLE peuvent modérer les actualités.",
          },
          { status: 403 },
        );
      }

      const { config: liveConfig, source: scoringConfigSource } =
        await getLiveEditorialScoringConfig();
      const scoredAll = all.map((i) =>
        applyServerEditorialScoring(i, liveConfig),
      );
      const now = new Date();
      const recentUnvalidatedCount = scoredAll.filter((i) =>
        isRecentUnvalidatedNews(i, now),
      ).length;
      const archivedUnvalidatedCount = scoredAll.filter((i) =>
        isArchivedUnvalidatedNews(i, now),
      ).length;
      const unreviewedCount = scoredAll.filter(
        (i) => i.status === "published" && i.needsReview,
      ).length;
      const onHoldCount = scoredAll.filter(
        (i) => i.status === "on_hold",
      ).length;
      const disabledCount = scoredAll.filter(
        (i) => i.status === "disabled",
      ).length;

      return NextResponse.json({
        items: scoredAll,
        unreviewedCount,
        recentUnvalidatedCount,
        archivedUnvalidatedCount,
        onHoldCount,
        disabledCount,
        scoringConfig: liveConfig,
        scoringConfigSource,
      });
    }

    if (scope === "mine") {
      const { config: liveConfig, source: scoringConfigSource } =
        await getLiveEditorialScoringConfig();
      if (!authorAddress || !isAddress(authorAddress)) {
        return NextResponse.json({
          items: [],
          scoringConfig: liveConfig,
          scoringConfigSource,
        });
      }
      const normalized = authorAddress.toLowerCase();
      const mine = all
        .filter((i) => i.authorAddress.toLowerCase() === normalized)
        .map((i) => applyServerEditorialScoring(i, liveConfig));
      return NextResponse.json({
        items: mine,
        scoringConfig: liveConfig,
        scoringConfigSource,
      });
    }

    const published = all.filter((i) => i.status === "published");
    const {
      items: enriched,
      scoringConfig,
      scoringConfigSource,
    } = await enrichPublicNewsItems(published, {
      countryCode: prefCountry,
      regionCode: prefRegion,
      departmentCode: prefDepartment,
    });
    const sorted = sortNewsByMode(enriched, sortMode);

    return NextResponse.json({
      items: sorted,
      sortMode,
      scoringConfig,
      scoringConfigSource,
    });
  } catch (error) {
    console.error("GET /api/news error:", error);
    return NextResponse.json(
      { error: "Impossible de charger les actualités." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      title?: string;
      newsType?: string;
      startDate?: string;
      endDate?: string;
      summary?: string;
      content?: string;
      imageUrl?: string;
      images?: NewsImageItem[];
      practicalInfo?: NewsPracticalInfo;
      authorAddress?: string;
      authorName?: string;
      authorSigle?: string;
      authorMemberType?: number;
      locationLabel?: string;
      countryCode?: string;
      regionCode?: string;
      departmentCode?: string;
    };

    if (!body.authorAddress || !isAddress(body.authorAddress)) {
      return NextResponse.json(
        { error: "Adresse d'auteur invalide." },
        { status: 400 },
      );
    }

    const checksummedAuthor = getAddress(body.authorAddress);
    const roles = await resolveMemberRoles(checksummedAuthor);

    const actors = await listPublicActors();
    const actorRecord = actors.find(
      (a) => a.address.toLowerCase() === checksummedAuthor.toLowerCase(),
    );

    const effectiveMemberType = (actorRecord?.memberType ??
      body.authorMemberType ??
      MemberTypeId.NONE) as MemberTypeId;

    if (!roles.canManageActions) {
      if (!canPublishNewsMemberType(effectiveMemberType)) {
        return NextResponse.json(
          {
            error:
              "Votre type de profil n'est pas habilité à publier une actualité.",
          },
          { status: 403 },
        );
      }

      const onChainActive = await checkOnChainActive(checksummedAuthor);
      const isActive =
        onChainActive !== null
          ? onChainActive
          : actorRecord
            ? actorRecord.isActive !== false
            : false;

      if (!isActive) {
        return NextResponse.json(
          {
            error:
              "Votre profil doit être validé (isActive = true) par la Fondation avant de publier une actualité.",
          },
          { status: 403 },
        );
      }
    }

    const title = (body.title ?? "").trim();
    const summary = (body.summary ?? "").trim();
    const content = (body.content ?? "").trim();
    const startDate = (body.startDate ?? "").trim();
    const endDate = (body.endDate ?? "").trim();

    if (title.length < 3 || title.length > 140) {
      return NextResponse.json(
        { error: "Le titre doit contenir entre 3 et 140 caractères." },
        { status: 400 },
      );
    }

    if (!isValidNewsType(body.newsType)) {
      return NextResponse.json(
        { error: "Type d'actualité invalide." },
        { status: 400 },
      );
    }

    if (!ISO_DATE_RE.test(startDate)) {
      return NextResponse.json(
        { error: "Date de début invalide (format AAAA-MM-JJ requis)." },
        { status: 400 },
      );
    }

    if (endDate) {
      if (!ISO_DATE_RE.test(endDate)) {
        return NextResponse.json(
          { error: "Date de fin invalide (format AAAA-MM-JJ requis)." },
          { status: 400 },
        );
      }
      if (endDate < startDate) {
        return NextResponse.json(
          {
            error:
              "La date de fin doit être postérieure ou égale à la date de début.",
          },
          { status: 400 },
        );
      }
    }

    if (summary.length < 10 || summary.length > 500) {
      return NextResponse.json(
        {
          error:
            "Le descriptif court doit contenir entre 10 et 500 caractères.",
        },
        { status: 400 },
      );
    }

    if (content.length > MAX_NEWS_CONTENT_LENGTH) {
      return NextResponse.json(
        {
          error: `Le texte complet ne doit pas dépasser ${MAX_NEWS_CONTENT_LENGTH} caractères.`,
        },
        { status: 400 },
      );
    }

    const fallbackImageUrl = (body.imageUrl ?? "").trim() || undefined;
    const { images, error: imagesError } = validateAndSanitizeImages(
      body.images,
      fallbackImageUrl,
    );
    if (imagesError) {
      return NextResponse.json({ error: imagesError }, { status: 400 });
    }

    const { practicalInfo, error: practicalError } =
      validateAndSanitizePracticalInfo(body.practicalInfo);
    if (practicalError) {
      return NextResponse.json({ error: practicalError }, { status: 400 });
    }

    const resolvedCountry = (
      actorRecord?.countryCode ||
      body.countryCode ||
      "FR"
    ).toUpperCase();
    const resolvedDept = (
      actorRecord?.departmentCode ||
      body.departmentCode ||
      ""
    ).toUpperCase();
    const resolvedRegion =
      body.regionCode?.trim().toUpperCase() ||
      (resolvedDept ? resolveRegionCode(resolvedCountry, resolvedDept) : "");

    let finalItem = await createNewsItem({
      title,
      newsType: body.newsType,
      startDate,
      endDate: endDate || undefined,
      summary,
      content: content || undefined,
      imageUrl: images?.[0]?.url ?? fallbackImageUrl,
      images,
      practicalInfo,
      authorAddress: checksummedAuthor,
      authorName:
        actorRecord?.name || (body.authorName ?? "Membre Alize").trim(),
      authorSigle: actorRecord?.sigle || body.authorSigle?.trim() || undefined,
      authorMemberType: effectiveMemberType,
      locationLabel: actorRecord
        ? `${actorRecord.communeName} (${actorRecord.departmentCode || actorRecord.countryCode})`
        : (body.locationLabel ?? "France").trim(),
      countryCode: resolvedCountry,
      departmentCode: resolvedDept || undefined,
      regionCode: resolvedRegion || undefined,
      skipReviewAlert: roles.canManageActions,
    });

    // Strict anti-farming: anchor ONLY on EditorialImpactIndex (0 IRC credited on publication to both news & structure;
    // structure IRC & news IRC only grow when verified scans/shares execute ActionValidator.validateNewsAction).
    const editorialAnchor = await anchorNewsOnEditorialIndex(finalItem);

    if (editorialAnchor) {
      const anchored = await attachNewsEditorialAnchor({
        id: finalItem.id,
        contentHash: editorialAnchor.contentHash,
        anchorTxHash: editorialAnchor.txHash,
      });
      if (anchored) {
        finalItem = anchored;
      }
    }

    return NextResponse.json(
      {
        item: finalItem,
        ircCredited: false,
        ircDelta: 0,
        editorialQualityPercent: finalItem.editorialQualityPercent ?? 0,
        editorialMultiplier: finalItem.editorialMultiplier ?? 1,
        contentHash: finalItem.contentHash,
        onChainRecorded: Boolean(finalItem.onChainRecorded),
        onChainTxHash: finalItem.onChainTxHash,
        editorialAnchorTxHash: finalItem.editorialAnchorTxHash,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("POST /api/news error:", error);
    return NextResponse.json(
      { error: "Impossible de publier l'actualité." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      id?: string;
      action?:
        | "acknowledge"
        | "hold"
        | "disable"
        | "publish"
        | "delete"
        | "revise";
      actorAddress?: string;
      moderationNote?: string;
      title?: string;
      newsType?: string;
      startDate?: string;
      endDate?: string;
      summary?: string;
      content?: string;
      imageUrl?: string;
      images?: NewsImageItem[];
      practicalInfo?: NewsPracticalInfo;
    };

    if (!body.id || !body.action) {
      return NextResponse.json(
        { error: "Identifiant et action requis." },
        { status: 400 },
      );
    }

    if (!body.actorAddress || !isAddress(body.actorAddress)) {
      return NextResponse.json(
        { error: "Adresse de l'utilisateur invalide." },
        { status: 400 },
      );
    }

    const checksummedActor = getAddress(body.actorAddress);

    if (body.action === "revise") {
      const title = (body.title ?? "").trim();
      const summary = (body.summary ?? "").trim();
      const content =
        body.content !== undefined ? body.content.trim() : undefined;
      const startDate = (body.startDate ?? "").trim();
      const endDate = (body.endDate ?? "").trim();

      if (title.length < 3 || title.length > 140) {
        return NextResponse.json(
          { error: "Le titre doit contenir entre 3 et 140 caractères." },
          { status: 400 },
        );
      }
      if (!isValidNewsType(body.newsType)) {
        return NextResponse.json(
          { error: "Type d'actualité invalide." },
          { status: 400 },
        );
      }
      if (!ISO_DATE_RE.test(startDate)) {
        return NextResponse.json(
          { error: "Date de début invalide." },
          { status: 400 },
        );
      }
      if (endDate && (!ISO_DATE_RE.test(endDate) || endDate < startDate)) {
        return NextResponse.json(
          { error: "Date de fin invalide." },
          { status: 400 },
        );
      }
      if (summary.length < 10 || summary.length > 500) {
        return NextResponse.json(
          {
            error:
              "Le descriptif court doit contenir entre 10 et 500 caractères.",
          },
          { status: 400 },
        );
      }
      if (content && content.length > MAX_NEWS_CONTENT_LENGTH) {
        return NextResponse.json(
          {
            error: `Le texte complet ne doit pas dépasser ${MAX_NEWS_CONTENT_LENGTH} caractères.`,
          },
          { status: 400 },
        );
      }

      const fallbackImageUrl = (body.imageUrl ?? "").trim() || undefined;
      const { images, error: imagesError } = validateAndSanitizeImages(
        body.images,
        fallbackImageUrl,
      );
      if (imagesError) {
        return NextResponse.json({ error: imagesError }, { status: 400 });
      }

      const { practicalInfo, error: practicalError } =
        validateAndSanitizePracticalInfo(body.practicalInfo);
      if (practicalError) {
        return NextResponse.json({ error: practicalError }, { status: 400 });
      }

      const updated = await reviseOwnNewsItem({
        id: body.id,
        authorAddress: checksummedActor,
        title,
        newsType: body.newsType,
        startDate,
        endDate: endDate || undefined,
        summary,
        content,
        imageUrl: images?.[0]?.url ?? fallbackImageUrl,
        images: body.images !== undefined ? images : undefined,
        practicalInfo:
          body.practicalInfo !== undefined ? practicalInfo : undefined,
      });

      if (!updated) {
        return NextResponse.json(
          { error: "Actualité introuvable ou accès non autorisé." },
          { status: 404 },
        );
      }

      let finalRevised = updated;
      const syncRes = await updateNewsEditorialOnChain(updated, true);
      if (syncRes) {
        const persisted = await attachNewsEditorialAnchor({
          id: updated.id,
          contentHash: syncRes.contentHash,
          lastSyncTxHash: syncRes.txHash,
        });
        if (persisted) finalRevised = persisted;
      }

      return NextResponse.json({
        item: finalRevised,
        editorialSyncTxHash: syncRes?.txHash,
      });
    }

    // Moderation actions require DEFAULT_ADMIN_ROLE or MODERATOR_ROLE
    const roles = await resolveMemberRoles(checksummedActor);
    if (!roles.canManageActions) {
      return NextResponse.json(
        {
          error:
            "Accès refusé : seuls DEFAULT_ADMIN_ROLE et MODERATOR_ROLE peuvent modérer une actualité.",
        },
        { status: 403 },
      );
    }

    const result = await moderateNewsItem({
      id: body.id,
      action: body.action,
      moderatorAddress: checksummedActor,
      moderationNote: body.moderationNote,
    });

    if (!result.item) {
      return NextResponse.json(
        { error: "Actualité introuvable." },
        { status: 404 },
      );
    }

    const modSync = await moderateNewsOnEditorialIndex(
      result.item,
      body.action,
      body.moderationNote,
    );
    if (modSync && body.action !== "delete") {
      const persisted = await attachNewsEditorialAnchor({
        id: result.item.id,
        lastSyncTxHash: modSync.txHash,
      });
      if (persisted) {
        result.item = persisted;
      }
    }

    return NextResponse.json({
      ...result,
      editorialSyncTxHash: modSync?.txHash,
    });
  } catch (error) {
    console.error("PATCH /api/news error:", error);
    return NextResponse.json(
      { error: "Impossible de mettre à jour l'actualité." },
      { status: 500 },
    );
  }
}
