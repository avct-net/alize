import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

function getUploadsDir(): string {
  const custom = process.env.ALIZE_UPLOADS_DIR?.trim();
  return custom
    ? path.resolve(custom)
    : path.join(process.cwd(), "data", "uploads");
}

function matchesImageMagicBytes(buf: Buffer, ext: string): boolean {
  if (buf.length < 12) return false;
  if (ext === "jpg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (ext === "png") {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    );
  }
  if (ext === "gif") {
    return (
      buf[0] === 0x47 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x38
    );
  }
  if (ext === "webp") {
    return (
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Aucun fichier image reçu." },
        { status: 400 },
      );
    }

    const ext = ALLOWED_MIME_TO_EXT[file.type];
    if (!ext) {
      return NextResponse.json(
        {
          error:
            "Format non pris en charge. Utilisez JPG, PNG, WebP ou GIF.",
        },
        { status: 400 },
      );
    }

    if (file.size === 0 || file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: "L'image doit faire moins de 5 Mo." },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (!matchesImageMagicBytes(buffer, ext)) {
      return NextResponse.json(
        { error: "Le contenu du fichier ne correspond pas à une image valide." },
        { status: 400 },
      );
    }

    const uploadsDir = getUploadsDir();
    await fs.mkdir(uploadsDir, { recursive: true });

    const filename = `profile-${Date.now()}-${crypto.randomBytes(6).toString("hex")}.${ext}`;
    await fs.writeFile(path.join(uploadsDir, filename), buffer);

    return NextResponse.json(
      {
        url: `/api/uploads/profile/${filename}`,
        filename,
        size: file.size,
        contentType: file.type,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("POST /api/uploads/profile error:", error);
    return NextResponse.json(
      { error: "Impossible d'enregistrer l'image de profil." },
      { status: 500 },
    );
  }
}
