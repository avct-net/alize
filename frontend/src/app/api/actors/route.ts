import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, getAddress, http, isAddress } from "viem";
import {
  listPublicActors,
  savePublicActor,
  type PublicActorRecord,
} from "@/lib/actors";
import { CONTRACT_ADDRESSES, MEMBERSHIP_REGISTRY_ABI } from "@/lib/contracts";
import { haversineDistanceKm } from "@/lib/geo";
import {
  MemberTypeId,
  requiresFoundationValidation,
} from "@/lib/memberTypes";

export const dynamic = "force-dynamic";

const BOOSTABLE_TYPES = new Set<MemberTypeId>([
  MemberTypeId.EXHIBITION_VENUE,
  MemberTypeId.ARTIST_RUN_SPACE,
  MemberTypeId.CONTEMPORARY_ART_NETWORK,
]);

async function resolveEffectiveActiveStates(
  actors: PublicActorRecord[],
): Promise<Map<string, boolean>> {
  const result = new Map<string, boolean>();
  for (const actor of actors) {
    result.set(actor.id, actor.isActive !== false);
  }

  const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL?.trim();
  if (!rpcUrl || actors.length === 0) return result;

  try {
    const client = createPublicClient({
      transport: http(rpcUrl, { timeout: 1500 }),
    });
    const uniqueAddresses = Array.from(
      new Set(actors.map((a) => a.address.toLowerCase())),
    );
    const onChainStates = new Map<string, boolean>();

    await Promise.all(
      uniqueAddresses.map(async (lowerAddr) => {
        try {
          const checksum = getAddress(lowerAddr);
          const registered = await client.readContract({
            address: CONTRACT_ADDRESSES.MembershipRegistry,
            abi: MEMBERSHIP_REGISTRY_ABI,
            functionName: "isRegistered",
            args: [checksum],
          });
          if (registered) {
            const active = await client.readContract({
              address: CONTRACT_ADDRESSES.MembershipRegistry,
              abi: MEMBERSHIP_REGISTRY_ABI,
              functionName: "isActive",
              args: [checksum],
            });
            onChainStates.set(lowerAddr, Boolean(active));
          }
        } catch {
          // Ignore individual read failures
        }
      }),
    );

    for (const actor of actors) {
      const onChainActive = onChainStates.get(actor.address.toLowerCase());
      if (onChainActive !== undefined) {
        result.set(actor.id, onChainActive);
      }
    }
  } catch {
    // RPC offline in PoC mode — fall back to JSON isActive state
  }

  return result;
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const department = searchParams.get("department")?.trim().toUpperCase() || "";
    const country = searchParams.get("country")?.trim().toUpperCase() || "";
    const boostableOnly = searchParams.get("boostableOnly") === "true";
    const includeInactive = searchParams.get("includeInactive") === "true";
    const lngParam = searchParams.get("lng");
    const latParam = searchParams.get("lat");

    const userCoords: [number, number] | null =
      lngParam !== null &&
      latParam !== null &&
      !Number.isNaN(Number(lngParam)) &&
      !Number.isNaN(Number(latParam))
        ? [Number(lngParam), Number(latParam)]
        : null;

    const rawActors = await listPublicActors();
    const activeMap = await resolveEffectiveActiveStates(rawActors);

    let actors = rawActors.map((actor) => ({
      ...actor,
      isActive: activeMap.get(actor.id) ?? actor.isActive !== false,
    }));

    // By default (Annuaire, Parrainage, etc.), only return active members (isActive === true)
    if (!includeInactive) {
      actors = actors.filter((a) => a.isActive === true);
    }

    if (boostableOnly) {
      actors = actors.filter((a) => a.isBoostable);
    }

    const enriched = actors.map((actor) => {
      const distanceKm =
        userCoords && actor.coordinates
          ? haversineDistanceKm(userCoords, actor.coordinates)
          : null;
      const sameDepartment =
        Boolean(department) &&
        actor.departmentCode.toUpperCase() === department;
      const sameCountry =
        Boolean(country) && actor.countryCode.toUpperCase() === country;

      return {
        ...actor,
        distanceKm,
        sameDepartment,
        sameCountry,
      };
    });

    const sortByDistanceThenName = (
      a: (typeof enriched)[number],
      b: (typeof enriched)[number],
    ) => {
      if (a.distanceKm !== null && b.distanceKm !== null) {
        return a.distanceKm - b.distanceKm;
      }
      if (a.distanceKm !== null) return -1;
      if (b.distanceKm !== null) return 1;
      return a.name.localeCompare(b.name, "fr");
    };

    // Dynamic filter & sort strictly by department when a department is selected
    const departmentActors = department
      ? enriched.filter((a) => a.sameDepartment).sort(sortByDistanceThenName)
      : enriched.slice().sort(sortByDistanceThenName);

    const otherActors = department
      ? enriched.filter((a) => !a.sameDepartment).sort(sortByDistanceThenName)
      : [];

    const nearbyCount = departmentActors.filter((a) => a.isBoostable).length;

    return NextResponse.json({
      actors: departmentActors,
      otherActors,
      nearbyCount,
    });
  } catch (error) {
    console.error("GET /api/actors error:", error);
    return NextResponse.json(
      { error: "Impossible de charger les acteurs publics." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as Partial<PublicActorRecord>;

    if (!body.address || !isAddress(body.address)) {
      return NextResponse.json(
        { error: "Adresse Ethereum invalide." },
        { status: 400 },
      );
    }
    if (!body.name || body.name.trim().length < 2) {
      return NextResponse.json(
        { error: "Le nom doit contenir au moins 2 caractères." },
        { status: 400 },
      );
    }
    const memberType = Number(body.memberType) as MemberTypeId;
    if (
      !Number.isInteger(memberType) ||
      memberType < MemberTypeId.ARTIST ||
      memberType > MemberTypeId.CONTEMPORARY_ART_NETWORK
    ) {
      return NextResponse.json(
        { error: "MemberType invalide (1..11)." },
        { status: 400 },
      );
    }

    const existingActors = await listPublicActors();
    const existingSameAddr = existingActors.find(
      (a) => a.address.toLowerCase() === body.address!.toLowerCase(),
    );
    const id = existingSameAddr
      ? existingSameAddr.id
      : `member-${body.address.toLowerCase().slice(2, 14)}`;

    const record: PublicActorRecord = {
      id,
      address: body.address,
      cardId: body.cardId,
      memberType,
      name: body.name.trim(),
      sigle: (body.sigle || "").trim().toUpperCase().slice(0, 12),
      countryCode: (body.countryCode || "FR").trim().toUpperCase(),
      departmentCode: (body.departmentCode || "").trim().toUpperCase(),
      departmentName: (body.departmentName || "").trim(),
      regionName: (body.regionName || "").trim(),
      postalCode: (body.postalCode || "").trim(),
      communeName: (body.communeName || "").trim(),
      coordinates:
        Array.isArray(body.coordinates) && body.coordinates.length === 2
          ? [Number(body.coordinates[0]), Number(body.coordinates[1])]
          : null,
      images:
        Array.isArray(body.images) && body.images.length > 0
          ? body.images
          : ["/venues/cacn-1.jpg"],
      description: body.description?.trim() || "",
      isBoostable: BOOSTABLE_TYPES.has(memberType),
      isActive: !requiresFoundationValidation(memberType),
      createdAt: new Date().toISOString(),
    };

    const saved = await savePublicActor(record);
    return NextResponse.json({ actor: saved }, { status: 201 });
  } catch (error) {
    console.error("POST /api/actors error:", error);
    return NextResponse.json(
      { error: "Impossible d'enregistrer le fichier JSON de l'acteur." },
      { status: 500 },
    );
  }
}
