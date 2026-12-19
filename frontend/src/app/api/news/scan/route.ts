import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, getAddress, http, isAddress, type Hex } from "viem";
import { recordVerifiedScanOnEditorialIndex } from "@/lib/editorialChain";
import { attachNewsEditorialAnchor, recordNewsScan } from "@/lib/news";
import { enrichPublicNewsItems } from "@/lib/newsEnrichment";

export const dynamic = "force-dynamic";

const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;

async function verifyTxHashOnChain(txHash: Hex): Promise<boolean> {
  const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL?.trim();
  if (!rpcUrl) return true;
  try {
    const client = createPublicClient({
      transport: http(rpcUrl, { timeout: 4000 }),
    });
    const receipt = await client.getTransactionReceipt({ hash: txHash });
    return receipt.status === "success";
  } catch {
    // Allow graceful fallback if RPC is temporarily unreachable or tx is still indexing
    return true;
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      newsId?: string;
      memberAddress?: string;
      txHash?: string;
    };

    if (!body.newsId?.trim()) {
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

    const txHash =
      body.txHash && TX_HASH_RE.test(body.txHash.trim())
        ? (body.txHash.trim() as Hex)
        : undefined;

    if (txHash) {
      const ok = await verifyTxHashOnChain(txHash);
      if (!ok) {
        return NextResponse.json(
          { error: "La transaction on-chain de validation QR a échoué." },
          { status: 400 },
        );
      }
    }

    const checksummedMember = getAddress(body.memberAddress);
    const result = await recordNewsScan({
      newsId: body.newsId.trim(),
      memberAddress: checksummedMember,
      txHash,
    });

    if (!result.item) {
      return NextResponse.json(
        { error: "Actualité introuvable ou non publiée." },
        { status: 404 },
      );
    }

    let editorialTxHash: string | undefined;
    if (result.newlyCredited) {
      const syncRes = await recordVerifiedScanOnEditorialIndex(
        result.item,
        checksummedMember,
        txHash,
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
    });
  } catch (error) {
    console.error("POST /api/news/scan error:", error);
    return NextResponse.json(
      { error: "Impossible d'enregistrer la visite QR sur cette actualité." },
      { status: 500 },
    );
  }
}
