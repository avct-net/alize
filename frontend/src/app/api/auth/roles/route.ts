import { NextRequest, NextResponse } from "next/server";
import { resolveMemberRoles } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const address = searchParams.get("address")?.trim() ?? "";

  const roles = await resolveMemberRoles(address);
  return NextResponse.json(roles);
}
