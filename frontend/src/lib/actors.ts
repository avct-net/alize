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
    id: "member-7a5bfa9a303c",
    address: "0x7a5BFA9A303cB73aCeeE545e1E5a53f394458277",
    cardId: "1",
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
      "/venues/cacn-1.jpg",
      "/venues/cacn-2.jpg",
      "/venues/cacn-3.jpg",
    ],
    description:
      "Lieu dédié à la création contemporaine, résidences d'artistes et expositions monographiques au cœur du Gard.",
    isBoostable: true,
    isActive: true,
    createdAt: "2026-12-01T10:00:00.000Z",
  },
  {
    id: "member-f77762f2a5ef",
    address: "0xF77762F2A5EF528bC497a14aC4591BDCD60f96be",
    cardId: "2",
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
      "/venues/adc-1.jpg",
      "/venues/adc-2.jpg",
    ],
    description:
      "Artist-run space indépendant dédié aux pratiques expérimentales, éditions et rencontres publiques.",
    isBoostable: true,
    isActive: true,
    createdAt: "2026-12-01T10:05:00.000Z",
  },
  {
    id: "member-9eaaeffc1e1b",
    address: "0x9eAaeFfc1E1bc83438f7Cb7c3dC4491Eae4aBa9f",
    cardId: "3",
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
      "/venues/raco-1.jpg",
      "/venues/raco-2.jpg",
    ],
    description:
      "Réseau fédérant les centres d'art, espaces indépendants et collectifs du territoire.",
    isBoostable: true,
    isActive: true,
    createdAt: "2026-12-01T10:10:00.000Z",
  },
  {
    id: "member-8747a91a84af",
    address: "0x8747A91A84AF7977C690B6E81F3520B44f0B8240",
    cardId: "4",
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
    images: ["/venues/actor-vidourle.jpg"],
    description: "Collectif d'artistes plasticiens implanté à Sauve.",
    isBoostable: false,
    isActive: true,
    createdAt: "2026-12-01T10:15:00.000Z",
  },
  // Adhérents français vétérans (> 30 jours, période de probation expirée) alignés sur deploy.ts (#14..#17)
  {
    id: "member-2a79a3e509d0",
    address: "0x2A79a3e509D038E10F236F19DDe1357Dc079FF75",
    cardId: "5",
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
    images: ["/venues/actor-montmartre.jpg"],
    description:
      "Atelier de création plastique et gravure contemporaine à Montmartre (adhésion > 30 jours, probation expirée).",
    isBoostable: false,
    isActive: true,
    createdAt: "2026-10-15T09:30:00.000Z",
  },
  {
    id: "member-dd286491e664",
    address: "0xdD286491E6643DDEfE81AE7c3BB71682c85B819F",
    cardId: "6",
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
    images: ["/venues/actor-fabrique.jpg"],
    description:
      "Lieu d'exposition et de médiation dédié aux scènes émergentes en Auvergne-Rhône-Alpes (adhésion > 30 jours).",
    isBoostable: true,
    isActive: true,
    createdAt: "2026-10-20T14:00:00.000Z",
  },
  {
    id: "member-798fb72fe05e",
    address: "0x798Fb72Fe05EC2174ee5e961Ed99BBcaA3d4CB03",
    cardId: "7",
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
    images: ["/venues/actor-garonne.jpg"],
    description:
      "Plateforme de commissariat d'exposition et de recherche territoriale en Nouvelle-Aquitaine (adhésion > 30 jours).",
    isBoostable: false,
    isActive: true,
    createdAt: "2026-10-25T11:15:00.000Z",
  },
  {
    id: "member-a2739dad886e",
    address: "0xa2739DAD886e5390Eb99a12ca74A2D057e79878B",
    cardId: "8",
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
    images: ["/venues/actor-camille.jpg"],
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
