import type { Metadata } from "next";
import { NewsDetailView } from "@/components/news/NewsDetailView";
import { getNewsItemById } from "@/lib/news";
import { getNewsGallery } from "@/lib/newsTypes";

const SITE_ORIGIN = (
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://alize.network"
).replace(/\/+$/, "");

function toAbsoluteSocialImageUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith("data:")) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${SITE_ORIGIN}${trimmed.startsWith("/") ? trimmed : `/${trimmed}`}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const item = await getNewsItemById(id).catch(() => null);

  if (!item || item.status === "disabled") {
    return {
      title: "Actualité — Alize Chain",
      description:
        "Découvrez les actualités culturelles territoriales sur Alize Chain.",
    };
  }

  const canonicalUrl = `${SITE_ORIGIN}/news/${encodeURIComponent(item.id)}`;
  const title = `${item.title} — ${item.authorName}`;
  const rawDescription = (item.summary || item.content || "")
    .replace(/\s+/g, " ")
    .trim();
  const description =
    rawDescription.length > 200
      ? `${rawDescription.slice(0, 197).trimEnd()}…`
      : rawDescription ||
        `${item.authorName} (${item.locationLabel}) sur Alize Chain.`;

  const gallery = getNewsGallery(item);
  const firstImage = gallery[0];
  const absoluteImage = toAbsoluteSocialImageUrl(
    firstImage?.url ?? item.imageUrl,
  );
  const imageAlt = firstImage?.alt || item.title;

  return {
    title: `${title} | Alize Chain`,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      type: "article",
      locale: "fr_FR",
      siteName: "Alize Chain",
      url: canonicalUrl,
      title,
      description,
      publishedTime: item.createdAt,
      modifiedTime: item.updatedAt,
      authors: [item.authorName],
      ...(absoluteImage
        ? {
            images: [
              {
                url: absoluteImage,
                alt: imageAlt,
              },
            ],
          }
        : {}),
    },
    twitter: {
      card: absoluteImage ? "summary_large_image" : "summary",
      title,
      description,
      ...(absoluteImage ? { images: [absoluteImage] } : {}),
    },
  };
}

export default async function NewsDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <NewsDetailView newsId={id} />;
}
