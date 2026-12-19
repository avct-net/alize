import { NewsDetailView } from "@/components/news/NewsDetailView";

export default async function NewsDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <NewsDetailView newsId={id} />;
}
