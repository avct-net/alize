import fs from "node:fs/promises";
import path from "node:path";
import { MemberTypeId } from "./memberTypes";

export interface PublicActorRecord {
  id: string;
  address: `0x${string}`;
  cardId?: string;
  memberType: MemberTypeId;
  name: string;
  sigle: string;
  countryCode: string;
  departmentCode: string;
  departmentName: string;
  regionName: string;
  postalCode: string;
  communeName: string;
  /** GeoJSON [longitude, latitude] from geo.api.gouv.fr */
  coordinates: [number, number] | null;
  images: string[];
  description?: string;
  isBoostable: boolean;
  /** False for support-eligible MemberTypes until validated & activated by Foundation. */
  isActive?: boolean;
  validatedBy?: `0x${string}`;
  validatedAt?: string;
  activationTxHash?: `0x${string}`;
  createdAt: string;
}

const DEFAULT_DATA_DIR = path.join(process.cwd(), "data", "actors");

export function getActorsDataDir(): string {
  const custom = process.env.ALIZE_ACTORS_DATA_DIR?.trim();
  return custom ? path.resolve(custom) : DEFAULT_DATA_DIR;
}

/**
 * Initial PoC JSON actor files seeded for Debian 13 file-based storage.
 * The first 3 boostable venues use the exact Hardhat addresses seeded in
 * ../backend/deployments/default.json so on-chain `registerMember` with
 * `collectivelyBoost` succeeds directly against the local node.
 */
const SEED_ACTORS: PublicActorRecord[] = [
  {
    id: "card-2",
    address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
    cardId: "2",
    memberType: MemberTypeId.EXHIBITION_VENUE,
    name: "Centre d'Art Contemporain de Nîmes",
    sigle: "CACN",
    countryCode: "FR",
    departmentCode: "30",
    departmentName: "Gard",
    regionName: "Occitanie",
    postalCode: "30000",
    communeName: "Nîmes",
    coordinates: [4.3601, 43.8367],
    images: [
      "/venues/cacn-1.svg",
      "/venues/cacn-2.svg",
      "/venues/cacn-3.svg",
      "/venues/cacn-4.svg",
      "/venues/cacn-5.svg",
    ],
    description:
      "Lieu dédié à la création contemporaine, résidences d'artistes et expositions monographiques au cœur du Gard.",
    isBoostable: true,
    isActive: true,
    createdAt: "2026-12-01T10:00:00.000Z",
  },
  {
    id: "card-3",
    address: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
    cardId: "3",
    memberType: MemberTypeId.ARTIST_RUN_SPACE,
    name: "Atelier des Cévennes",
    sigle: "ADC",
    countryCode: "FR",
    departmentCode: "30",
    departmentName: "Gard",
    regionName: "Occitanie",
    postalCode: "30140",
    communeName: "Anduze",
    coordinates: [3.9856, 44.0544],
    images: [
      "/venues/adc-1.svg",
      "/venues/adc-2.svg",
      "/venues/adc-3.svg",
    ],
    description:
      "Artist-run space indépendant dédié aux pratiques expérimentales, éditions et rencontres publiques.",
    isBoostable: true,
    isActive: true,
    createdAt: "2026-12-01T10:05:00.000Z",
  },
  {
    id: "card-4",
    address: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
    cardId: "4",
    memberType: MemberTypeId.CONTEMPORARY_ART_NETWORK,
    name: "Réseau Art Contemporain Occitanie",
    sigle: "RACO",
    countryCode: "FR",
    departmentCode: "30",
    departmentName: "Gard",
    regionName: "Occitanie",
    postalCode: "30700",
    communeName: "Uzès",
    coordinates: [4.4197, 44.0125],
    images: [
      "/venues/raco-1.svg",
      "/venues/raco-2.svg",
      "/venues/raco-3.svg",
    ],
    description:
      "Réseau fédérant les centres d'art, espaces indépendants et collectifs du territoire.",
    isBoostable: true,
    isActive: true,
    createdAt: "2026-12-01T10:10:00.000Z",
  },
  {
    id: "card-1",
    address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
    cardId: "1",
    memberType: MemberTypeId.ARTIST,
    name: "Collectif Vidourle",
    sigle: "CV",
    countryCode: "FR",
    departmentCode: "30",
    departmentName: "Gard",
    regionName: "Occitanie",
    postalCode: "30610",
    communeName: "Sauve",
    coordinates: [3.9486, 43.9422],
    images: ["/venues/cacn-2.svg"],
    description: "Collectif d'artistes plasticiens implanté à Sauve.",
    isBoostable: false,
    isActive: true,
    createdAt: "2026-12-01T10:15:00.000Z",
  },
  // Adhérents français vétérans (> 30 jours, période de probation expirée) alignés sur deploy.ts (#14..#17)
  {
    id: "card-12",
    address: "0xdF3e18d64BC6A983f673Ab319CCaE4f1a57C7097",
    cardId: "12",
    memberType: MemberTypeId.ARTIST,
    name: "Atelier Lumière Montmartre",
    sigle: "ALM",
    countryCode: "FR",
    departmentCode: "75",
    departmentName: "Paris",
    regionName: "Île-de-France",
    postalCode: "75018",
    communeName: "Paris",
    coordinates: [2.3431, 48.8867],
    images: ["/venues/cacn-3.svg"],
    description:
      "Atelier de création plastique et gravure contemporaine à Montmartre (adhésion > 30 jours, probation expirée).",
    isBoostable: false,
    isActive: true,
    createdAt: "2026-10-15T09:30:00.000Z",
  },
  {
    id: "card-13",
    address: "0xcd3B766CCDd6AE721141F452C550Ca635964ce71",
    cardId: "13",
    memberType: MemberTypeId.EXHIBITION_VENUE,
    name: "La Fabrique Contemporaine",
    sigle: "LFC",
    countryCode: "FR",
    departmentCode: "69",
    departmentName: "Rhône",
    regionName: "Auvergne-Rhône-Alpes",
    postalCode: "69001",
    communeName: "Lyon",
    coordinates: [4.832, 45.7676],
    images: ["/venues/adc-1.svg", "/venues/adc-2.svg"],
    description:
      "Lieu d'exposition et de médiation dédié aux scènes émergentes en Auvergne-Rhône-Alpes (adhésion > 30 jours).",
    isBoostable: true,
    isActive: true,
    createdAt: "2026-10-20T14:00:00.000Z",
  },
  {
    id: "card-14",
    address: "0x2546BcD3c84621e976D8185a91A922aE77ECEc30",
    cardId: "14",
    memberType: MemberTypeId.CURATOR,
    name: "Collectif Garonne Curatorial",
    sigle: "CGC",
    countryCode: "FR",
    departmentCode: "33",
    departmentName: "Gironde",
    regionName: "Nouvelle-Aquitaine",
    postalCode: "33000",
    communeName: "Bordeaux",
    coordinates: [-0.5792, 44.8378],
    images: ["/venues/raco-2.svg"],
    description:
      "Plateforme de commissariat d'exposition et de recherche territoriale en Nouvelle-Aquitaine (adhésion > 30 jours).",
    isBoostable: false,
    isActive: true,
    createdAt: "2026-10-25T11:15:00.000Z",
  },
  {
    id: "card-15",
    address: "0xbDA5747bFD65F08deb54cb465eB87D40e51B197E",
    cardId: "15",
    memberType: MemberTypeId.MEMBER,
    name: "Camille Delacroix",
    sigle: "CD",
    countryCode: "FR",
    departmentCode: "31",
    departmentName: "Haute-Garonne",
    regionName: "Occitanie",
    postalCode: "31000",
    communeName: "Toulouse",
    coordinates: [1.4442, 43.6047],
    images: ["/venues/cacn-4.svg"],
    description:
      "Adhérente culturelle active en Occitanie participant aux expositions et rencontres du réseau Alize (adhésion > 30 jours).",
    isBoostable: false,
    isActive: true,
    createdAt: "2026-10-30T16:45:00.000Z",
  },
];

function sanitizeId(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9_-]/g, "");
}

export async function ensureActorsStore(): Promise<string> {
  const dir = getActorsDataDir();
  await fs.mkdir(dir, { recursive: true });

  const existing = await fs.readdir(dir);
  const jsonFiles = existing.filter((f) => f.endsWith(".json"));
  if (jsonFiles.length === 0) {
    await Promise.all(
      SEED_ACTORS.map((actor) =>
        fs.writeFile(
          path.join(dir, `${sanitizeId(actor.id)}.json`),
          JSON.stringify(actor, null, 2),
          "utf8",
        ),
      ),
    );
  }
  return dir;
}

export async function listPublicActors(): Promise<PublicActorRecord[]> {
  const dir = await ensureActorsStore();
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json"));
  const records: PublicActorRecord[] = [];

  for (const file of files) {
    try {
      const content = await fs.readFile(path.join(dir, file), "utf8");
      const parsed = JSON.parse(content) as PublicActorRecord;
      if (parsed && parsed.address && parsed.name) {
        records.push(parsed);
      }
    } catch {
      // Skip malformed JSON files gracefully
    }
  }

  return records.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getActorByIdOrCardId(id: string): Promise<PublicActorRecord | null> {
  const clean = sanitizeId(id);
  if (!clean) return null;
  const dir = await ensureActorsStore();

  const candidates = [`${clean}.json`, `card-${clean}.json`];
  for (const filename of candidates) {
    try {
      const content = await fs.readFile(path.join(dir, filename), "utf8");
      return JSON.parse(content) as PublicActorRecord;
    } catch {
      // Try next candidate
    }
  }

  const all = await listPublicActors();
  return (
    all.find(
      (a) =>
        a.cardId === clean ||
        a.id.toLowerCase() === clean ||
        a.address.toLowerCase() === id.toLowerCase(),
    ) ?? null
  );
}

export async function savePublicActor(
  actor: PublicActorRecord,
): Promise<PublicActorRecord> {
  const dir = await ensureActorsStore();
  const safeId = sanitizeId(actor.id || actor.address);
  const filePath = path.join(dir, `${safeId}.json`);
  const record: PublicActorRecord = {
    ...actor,
    id: safeId,
  };
  await fs.writeFile(filePath, JSON.stringify(record, null, 2), "utf8");
  return record;
}

export async function updateActorActiveState(params: {
  memberAddress: `0x${string}`;
  isActive: boolean;
  validatedBy: `0x${string}`;
  activationTxHash?: `0x${string}`;
}): Promise<PublicActorRecord | null> {
  const all = await listPublicActors();
  const target = all.find(
    (a) => a.address.toLowerCase() === params.memberAddress.toLowerCase(),
  );
  if (!target) return null;

  const updated: PublicActorRecord = {
    ...target,
    isActive: params.isActive,
    validatedBy: params.validatedBy,
    validatedAt: new Date().toISOString(),
    activationTxHash: params.activationTxHash ?? target.activationTxHash,
  };

  return savePublicActor(updated);
}
