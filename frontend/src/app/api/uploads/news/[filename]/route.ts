import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const SAFE_FILENAME_RE = /^news-[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif)$/;

const EXT_TO_CONTENT_TYPE: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

function getUploadsDir(): string {
  const custom = process.env.ALIZE_UPLOADS_DIR?.trim();
  return custom
    ? path.resolve(custom)
    : path.join(process.cwd(), "data", "uploads");
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ filename: string }> },
) {
  const { filename } = await context.params;

  if (!SAFE_FILENAME_RE.test(filename)) {
    return NextResponse.json({ error: "Fichier invalide." }, { status: 400 });
  }

  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  const contentType = EXT_TO_CONTENT_TYPE[ext];
  if (!contentType) {
    return NextResponse.json({ error: "Format invalide." }, { status: 400 });
  }

  try {
    const filePath = path.join(getUploadsDir(), filename);
    const data = await fs.readFile(filePath);
    return new NextResponse(data, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json({ error: "Image introuvable." }, { status: 404 });
  }
}
