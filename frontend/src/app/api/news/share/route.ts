import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";
import { recordNewsShare } from "@/lib/news";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      newsId?: string;
      memberAddress?: string;
    };

    if (!body.newsId) {
      return NextResponse.json(
        { error: "Identifiant d'actualité manquant." },
        { status: 400 },
      );
    }

    if (!body.memberAddress || !isAddress(body.memberAddress)) {
      return NextResponse.json(
        { error: "Adresse de membre invalide." },
        { status: 400 },
      );
    }

    const result = await recordNewsShare({
      newsId: body.newsId,
      memberAddress: getAddress(body.memberAddress),
    });

    if (!result.item) {
      return NextResponse.json(
        { error: "Actualité introuvable ou non publiée." },
        { status: 404 },
      );
    }

    return NextResponse.json({
      item: result.item,
      newlyCredited: result.newlyCredited,
      ircDelta: result.newlyCredited ? 0.8 : 0,
      iceDelta: result.newlyCredited ? 1.2 : 0,
    });
  } catch (error) {
    console.error("POST /api/news/share error:", error);
    return NextResponse.json(
      { error: "Impossible d'enregistrer le partage." },
      { status: 500 },
    );
  }
}
