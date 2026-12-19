import { redirect } from "next/navigation";
import { OnboardingFlow } from "@/components/onboarding/OnboardingFlow";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ news?: string | string[] }>;
}) {
  const resolved = await searchParams;
  const legacyNewsId =
    typeof resolved?.news === "string" ? resolved.news.trim() : "";
  if (legacyNewsId) {
    redirect(`/news/${encodeURIComponent(legacyNewsId)}`);
  }

  return <OnboardingFlow />;
}
