import { NextRequest, NextResponse } from "next/server";
import { getNewsItemById } from "@/lib/news";
import { enrichPublicNewsItems } from "@/lib/newsEnrichment";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const trimmedId = decodeURIComponent(id || "").trim();
    if (!trimmedId) {
      return NextResponse.json(
        { error: "Identifiant d'actualité manquant." },
        { status: 400 },
      );
    }

    const raw = await getNewsItemById(trimmedId);
    if (!raw || raw.status !== "published") {
      return NextResponse.json(
        { error: "Actualité introuvable ou non publiée." },
        { status: 404 },
      );
    }

    const { searchParams } = new URL(request.url);
    const { items, actorsByAddress, scoringConfig, scoringConfigSource } =
      await enrichPublicNewsItems([raw], {
        countryCode: searchParams.get("country")?.trim().toUpperCase() || undefined,
        regionCode: searchParams.get("region")?.trim().toUpperCase() || undefined,
        departmentCode:
          searchParams.get("department")?.trim().toUpperCase() || undefined,
      });

    const item = items[0];
    const actor = actorsByAddress.get(item.authorAddress.toLowerCase()) ?? null;

    return NextResponse.json({
      item,
      authorActor: actor
        ? {
            id: actor.id,
            name: actor.name,
            sigle: actor.sigle,
            memberType: actor.memberType,
            communeName: actor.communeName,
            departmentCode: actor.departmentCode,
            regionName: actor.regionName,
            description: actor.description,
            isBoostable: actor.isBoostable,
            avatarUrl: actor.images?.[0],
          }
        : null,
      scoringConfig,
      scoringConfigSource,
    });
  } catch (error) {
    console.error("GET /api/news/[id] error:", error);
    return NextResponse.json(
      { error: "Impossible de charger cette actualité." },
      { status: 500 },
    );
  }
}
