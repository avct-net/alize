import { NextResponse } from "next/server";
import { getActorByIdOrCardId } from "@/lib/actors";
import { getMemberTypeMeta } from "@/lib/memberTypes";

/**
 * ERC-721 metadata endpoint aligned with MembershipCard `_baseTokenURI` (Option 1).
 * Serves clean JSON from the Debian 13 filesystem without embedding raw QR SVG.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const cleanId = id.replace(/\.json$/i, "");
  const actor = await getActorByIdOrCardId(cleanId);

  if (!actor) {
    return NextResponse.json(
      { error: "Carte ou acteur introuvable." },
      { status: 404 },
    );
  }

  const typeMeta = getMemberTypeMeta(actor.memberType);

  return NextResponse.json({
    name: `${actor.name}${actor.sigle ? ` (${actor.sigle})` : ""}`,
    description:
      actor.description ||
      `Carte d'adhérent Alize Chain — ${typeMeta.title} (${actor.communeName || actor.departmentCode})`,
    image: actor.images[0] || "/venues/cacn-1.svg",
    attributes: [
      { trait_type: "MemberType", value: typeMeta.key },
      { trait_type: "Profil", value: typeMeta.title },
      { trait_type: "Pays", value: actor.countryCode },
      { trait_type: "Département", value: actor.departmentCode },
      ...(actor.communeName
        ? [{ trait_type: "Commune", value: actor.communeName }]
        : []),
      ...(actor.sigle ? [{ trait_type: "Sigle", value: actor.sigle }] : []),
    ],
    properties: {
      address: actor.address,
      cardId: actor.cardId ?? cleanId,
      sigle: actor.sigle,
      commune: actor.communeName,
      postalCode: actor.postalCode,
      coordinates: actor.coordinates,
      gallery: actor.images,
    },
  });
}
