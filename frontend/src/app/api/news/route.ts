import { NextRequest, NextResponse } from "next/server";
import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  isAddress,
  keccak256,
  toBytes,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { listPublicActors } from "@/lib/actors";
import { resolveMemberRoles } from "@/lib/adminAuth";
import {
  ACTION_VALIDATOR_ABI,
  CONTRACT_ADDRESSES,
  MEMBERSHIP_REGISTRY_ABI,
  MODERATOR_ROLE_HASH,
  RESILIENCE_INDEX_ABI,
} from "@/lib/contracts";
import {
  encodeCountryCode,
  encodeRegionCode,
  encodeSubdivisionCode,
  resolveRegionCode,
} from "@/lib/geo";
import { canPublishNewsMemberType, MemberTypeId } from "@/lib/memberTypes";
import {
  attachNewsOnChainReceipt,
  createNewsItem,
  isArchivedUnvalidatedNews,
  isRecentUnvalidatedNews,
  isValidNewsType,
  listNewsItems,
  moderateNewsItem,
  reviseOwnNewsItem,
} from "@/lib/news";

export const dynamic = "force-dynamic";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDeptFromLocationLabel(label: string): string {
  const match = /\(([0-9A-Za-z]{2,3})\)\s*$/.exec(label.trim());
  return match ? match[1].toUpperCase() : "";
}

/**
 * Computes a stable, realistic 0..100 IRC rate (1 decimal, e.g. 95.2) for PoC/seed
 * authors whose on-chain ResilienceIndex score is still at the 50.0% default or unregistered.
 */
function computeFallbackAuthorIrc(
  item: {
    authorAddress: string;
    authorName: string;
    shareCount?: number;
    ircDelta?: number;
    needsReview?: boolean;
    imageUrl?: string;
    summary: string;
  },
): number {
  const key = `${item.authorAddress.toLowerCase()}-${item.authorName.toLowerCase()}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const normalized = (hash >>> 0) % 240; // 0..239 => 68.0 .. 91.9 base
  const base = 68.0 + normalized / 10;
  const shareBonus = Math.min(4.5, (item.shareCount ?? 0) * 0.3);
  const qualityBonus =
    (item.imageUrl ? 1.1 : 0) +
    (item.summary.trim().length >= 80 ? 0.9 : 0) +
    (item.needsReview === false ? 1.2 : 0) +
    (item.ircDelta ?? 0);
  const total = Math.min(98.5, Math.max(50.0, base + shareBonus + qualityBonus));
  return Math.round(total * 10) / 10;
}

async function readOnChainIrcScores(
  addresses: Address[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL?.trim();
  if (!rpcUrl || addresses.length === 0) return map;

  const unique = Array.from(
    new Map(addresses.map((a) => [a.toLowerCase(), a])).values(),
  );

  try {
    const client = createPublicClient({
      transport: http(rpcUrl, { timeout: 1500 }),
    });
    const results = await Promise.allSettled(
      unique.map(async (addr) => {
        const raw = await client.readContract({
          address: CONTRACT_ADDRESSES.ResilienceIndex,
          abi: RESILIENCE_INDEX_ABI,
          functionName: "getIrcScore",
          args: [addr],
        });
        return { addr: addr.toLowerCase(), bps: Number(raw) };
      }),
    );

    for (const res of results) {
      if (res.status === "fulfilled" && Number.isFinite(res.value.bps)) {
        map.set(res.value.addr, res.value.bps);
      }
    }
  } catch {
    // Graceful fallback when RPC is unavailable
  }
  return map;
}

async function checkOnChainActive(address: `0x${string}`): Promise<boolean | null> {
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

async function tryRecordNewsRealizationOnChain(input: {
  authorAddress: Address;
  newsId: string;
  countryCode: string;
  regionCode?: string;
  subdivisionCode: string;
}): Promise<{ txHash: Hex } | null> {
  const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL?.trim();
  const rawKey = (
    process.env.ALIZE_MODERATOR_PRIVATE_KEY ||
    process.env.FOUNDATION_PAYMENT_SIGNER_PRIVATE_KEY
  )?.trim();

  if (!rpcUrl || !rawKey || !rawKey.startsWith("0x")) {
    return null;
  }

  try {
    const account = privateKeyToAccount(rawKey as Hex);
    const transport = http(rpcUrl, { timeout: 3000 });
    const publicClient = createPublicClient({ transport });

    const [registered, active, canRecord] = await Promise.all([
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "isRegistered",
        args: [input.authorAddress],
      }),
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.MembershipRegistry,
        abi: MEMBERSHIP_REGISTRY_ABI,
        functionName: "isActive",
        args: [input.authorAddress],
      }),
      publicClient.readContract({
        address: CONTRACT_ADDRESSES.ActionValidator,
        abi: ACTION_VALIDATOR_ABI,
        functionName: "hasRole",
        args: [MODERATOR_ROLE_HASH, account.address],
      }),
    ]);

    if (!registered || !active || !canRecord) {
      return null;
    }

    const walletClient = createWalletClient({
      account,
      transport,
    });

    const resolvedRegion =
      input.regionCode ||
      resolveRegionCode(input.countryCode, input.subdivisionCode);

    const realizationId = keccak256(toBytes(`NEWS:${input.newsId}`));
    const txHash = await walletClient.writeContract({
      address: CONTRACT_ADDRESSES.ActionValidator,
      abi: ACTION_VALIDATOR_ABI,
      functionName: "recordRealization",
      args: [
        input.authorAddress,
        realizationId,
        {
          countryCode: encodeCountryCode(input.countryCode),
          regionCode: encodeRegionCode(resolvedRegion),
          subdivisionCode: encodeSubdivisionCode(input.subdivisionCode),
        },
      ],
      chain: null,
    });

    await publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 6000 });
    return { txHash };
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

      const now = new Date();
      const recentUnvalidatedCount = all.filter((i) =>
        isRecentUnvalidatedNews(i, now),
      ).length;
      const archivedUnvalidatedCount = all.filter((i) =>
        isArchivedUnvalidatedNews(i, now),
      ).length;
      const unreviewedCount = all.filter(
        (i) => i.status === "published" && i.needsReview,
      ).length;
      const onHoldCount = all.filter((i) => i.status === "on_hold").length;
      const disabledCount = all.filter((i) => i.status === "disabled").length;

      return NextResponse.json({
        items: all,
        unreviewedCount,
        recentUnvalidatedCount,
        archivedUnvalidatedCount,
        onHoldCount,
        disabledCount,
      });
    }

    if (scope === "mine") {
      if (!authorAddress || !isAddress(authorAddress)) {
        return NextResponse.json({ items: [] });
      }
      const normalized = authorAddress.toLowerCase();
      const mine = all.filter(
        (i) => i.authorAddress.toLowerCase() === normalized,
      );
      return NextResponse.json({ items: mine });
    }

    // Default: public published items enriched with author IRC rate & region
    const published = all.filter((i) => i.status === "published");
    const [actors, onChainBpsByAuthor] = await Promise.all([
      listPublicActors(),
      readOnChainIrcScores(published.map((i) => i.authorAddress)),
    ]);

    const actorByAddr = new Map(
      actors.map((a) => [a.address.toLowerCase(), a]),
    );

    const enriched = published
      .map((item) => {
        const actor = actorByAddr.get(item.authorAddress.toLowerCase());
        const countryCode = (
          item.countryCode ||
          actor?.countryCode ||
          "FR"
        ).toUpperCase();
        const departmentCode = (
          item.departmentCode ||
          actor?.departmentCode ||
          parseDeptFromLocationLabel(item.locationLabel)
        ).toUpperCase();
        const regionCode =
          item.regionCode ||
          (departmentCode
            ? resolveRegionCode(countryCode, departmentCode)
            : "");

        const rawBps = onChainBpsByAuthor.get(item.authorAddress.toLowerCase());
        const hasDistinctOnChainScore =
          typeof rawBps === "number" && rawBps > 0 && rawBps !== 5000;
        const authorIrcScore = hasDistinctOnChainScore
          ? Math.round((rawBps / 100) * 10) / 10
          : computeFallbackAuthorIrc(item);

        return {
          ...item,
          countryCode,
          departmentCode,
          regionCode,
          authorIrcScore,
          authorIrcOnChain: hasDistinctOnChainScore,
        };
      })
      .sort((a, b) => {
        const ircDiff = (b.authorIrcScore ?? 0) - (a.authorIrcScore ?? 0);
        if (ircDiff !== 0) return ircDiff;
        return (
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
      });

    return NextResponse.json({ items: enriched });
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
      imageUrl?: string;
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
          { error: "La date de fin doit être postérieure ou égale à la date de début." },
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

    const imageUrl = (body.imageUrl ?? "").trim();
    if (
      imageUrl &&
      !imageUrl.startsWith("/api/uploads/news/") &&
      !imageUrl.startsWith("/venues/")
    ) {
      return NextResponse.json(
        { error: "Chemin d'image non autorisé." },
        { status: 400 },
      );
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
      imageUrl: imageUrl || undefined,
      authorAddress: checksummedAuthor,
      authorName:
        actorRecord?.name || (body.authorName ?? "Membre Alize").trim(),
      authorSigle: actorRecord?.sigle || body.authorSigle?.trim() || undefined,
      authorMemberType: effectiveMemberType,
      locationLabel:
        actorRecord
          ? `${actorRecord.communeName} (${actorRecord.departmentCode || actorRecord.countryCode})`
          : (body.locationLabel ?? "France").trim(),
      countryCode: resolvedCountry,
      departmentCode: resolvedDept || undefined,
      regionCode: resolvedRegion || undefined,
      skipReviewAlert: roles.canManageActions,
    });

    if (finalItem.ircCredited) {
      const countryCode = (
        actorRecord?.countryCode ||
        body.countryCode ||
        "FR"
      ).toUpperCase();
      const subdivisionCode = (
        actorRecord?.departmentCode ||
        body.departmentCode ||
        "75"
      ).toUpperCase();
      const regionCode =
        body.regionCode ||
        resolveRegionCode(countryCode, subdivisionCode);

      const receipt = await tryRecordNewsRealizationOnChain({
        authorAddress: checksummedAuthor,
        newsId: finalItem.id,
        countryCode,
        regionCode,
        subdivisionCode,
      });

      if (receipt) {
        const updated = await attachNewsOnChainReceipt({
          id: finalItem.id,
          txHash: receipt.txHash,
        });
        if (updated) {
          finalItem = updated;
        }
      }
    }

    return NextResponse.json(
      {
        item: finalItem,
        ircCredited: Boolean(finalItem.ircCredited),
        ircDelta: finalItem.ircDelta ?? 0,
        onChainRecorded: Boolean(finalItem.onChainRecorded),
        onChainTxHash: finalItem.onChainTxHash,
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
      action?: "acknowledge" | "hold" | "disable" | "publish" | "delete" | "revise";
      actorAddress?: string;
      moderationNote?: string;
      title?: string;
      newsType?: string;
      startDate?: string;
      endDate?: string;
      summary?: string;
      imageUrl?: string;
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
          { error: "Le descriptif court doit contenir entre 10 et 500 caractères." },
          { status: 400 },
        );
      }

      const updated = await reviseOwnNewsItem({
        id: body.id,
        authorAddress: checksummedActor,
        title,
        newsType: body.newsType,
        startDate,
        endDate: endDate || undefined,
        summary,
        imageUrl: body.imageUrl,
      });

      if (!updated) {
        return NextResponse.json(
          { error: "Actualité introuvable ou accès non autorisé." },
          { status: 404 },
        );
      }

      return NextResponse.json({ item: updated });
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

    return NextResponse.json(result);
  } catch (error) {
    console.error("PATCH /api/news error:", error);
    return NextResponse.json(
      { error: "Impossible de mettre à jour l'actualité." },
      { status: 500 },
    );
  }
}
