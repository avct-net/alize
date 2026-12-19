import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";
import { recordVerifiedShareOnEditorialIndex } from "@/lib/editorialChain";
import { attachNewsEditorialAnchor, recordNewsShare } from "@/lib/news";
import { enrichPublicNewsItems } from "@/lib/newsEnrichment";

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

    const checksummedMember = getAddress(body.memberAddress);
    const result = await recordNewsShare({
      newsId: body.newsId,
      memberAddress: checksummedMember,
    });

    if (!result.item) {
      return NextResponse.json(
        { error: "Actualité introuvable ou non publiée." },
        { status: 404 },
      );
    }

    let editorialTxHash: string | undefined;
    if (result.newlyCredited) {
      const syncRes = await recordVerifiedShareOnEditorialIndex(
        result.item,
        checksummedMember,
      );
      if (syncRes) {
        editorialTxHash = syncRes.txHash;
        await attachNewsEditorialAnchor({
          id: result.item.id,
          lastSyncTxHash: syncRes.txHash,
        });
      }
    }

    const { items } = await enrichPublicNewsItems([result.item]);
    const enrichedItem = items[0] ?? result.item;

    return NextResponse.json({
      item: enrichedItem,
      newlyCredited: result.newlyCredited,
      subIrcDelta: result.subIrcDelta,
      editorialMultiplier: enrichedItem.editorialMultiplier ?? 1,
      editorialTxHash,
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
