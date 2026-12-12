/**
 * Official AlizeTypes.sol MemberType taxonomy (values 1..11 are immutable on-chain).
 */
export enum MemberTypeId {
  NONE = 0,
  ARTIST = 1,
  CULTURAL_MEDIATOR = 2,
  CURATOR = 3,
  INSTITUTIONAL_OPERATOR = 4,
  JOURNALIST = 5,
  MEMBER = 6,
  EXHIBITION_VENUE = 7,
  PRIVATE_OPERATOR = 8,
  RESEARCHER = 9,
  ARTIST_RUN_SPACE = 10,
  CONTEMPORARY_ART_NETWORK = 11,
}

export interface MemberTypeMeta {
  id: MemberTypeId;
  key: keyof typeof MemberTypeId;
  categoryLabel: string;
  title: string;
  description: string;
  isBoostableDefault: boolean;
  nameLabel: string;
  namePlaceholder: string;
  sigleLabel: string;
  siglePlaceholder: string;
  sigleRecommended: boolean;
}

/**
 * All 11 official MemberTypes ordered to match the 2-column profile mockup
 * (Artiste, Lieu de diffusion, Membre, Opérateur institutionnel, Opérateur privé,
 * Réseau d'art contemporain, followed by the remaining 5 types).
 */
export const MEMBER_TYPES: MemberTypeMeta[] = [
  {
    id: MemberTypeId.ARTIST,
    key: "ARTIST",
    categoryLabel: "Création",
    title: "Artiste",
    description: "Faire vivre l'indice de résilience culturelle (IRC)",
    isBoostableDefault: false,
    nameLabel: "Nom d'artiste ou du collectif",
    namePlaceholder: "Ex. Camille Laurent",
    sigleLabel: "Sigle / Monogramme (optionnel)",
    siglePlaceholder: "Ex. CL",
    sigleRecommended: false,
  },
  {
    id: MemberTypeId.EXHIBITION_VENUE,
    key: "EXHIBITION_VENUE",
    categoryLabel: "Diffusion",
    title: "Lieu de diffusion",
    description:
      "Nourrir collectivement l'indice de résilience culturelle (IRC)",
    isBoostableDefault: true,
    nameLabel: "Nom du lieu de diffusion",
    namePlaceholder: "Ex. Centre d'Art Contemporain de Nîmes",
    sigleLabel: "Sigle",
    siglePlaceholder: "Ex. CACN",
    sigleRecommended: true,
  },
  {
    id: MemberTypeId.MEMBER,
    key: "MEMBER",
    categoryLabel: "Public",
    title: "Membre",
    description:
      "Visiteur, amateur d'art, soutenez l'écosystème local et développez votre ICE",
    isBoostableDefault: false,
    nameLabel: "Nom ou pseudonyme",
    namePlaceholder: "Ex. Alex Martin",
    sigleLabel: "Sigle / Initiales (optionnel)",
    siglePlaceholder: "Ex. AM",
    sigleRecommended: false,
  },
  {
    id: MemberTypeId.INSTITUTIONAL_OPERATOR,
    key: "INSTITUTIONAL_OPERATOR",
    categoryLabel: "Institution",
    title: "Opérateur institutionnel",
    description:
      "S'engager pour l'indice de contribution à l'écosystème (ICE)",
    isBoostableDefault: false,
    nameLabel: "Nom de l'institution",
    namePlaceholder: "Ex. Direction Culture Occitanie",
    sigleLabel: "Sigle",
    siglePlaceholder: "Ex. DCO",
    sigleRecommended: true,
  },
  {
    id: MemberTypeId.PRIVATE_OPERATOR,
    key: "PRIVATE_OPERATOR",
    categoryLabel: "Entreprise / Fondation",
    title: "Opérateur privé",
    description:
      "S'engager et recevoir un certificat d'impact vérifiable et horodaté",
    isBoostableDefault: false,
    nameLabel: "Nom de l'opérateur privé",
    namePlaceholder: "Ex. Galerie Méridien",
    sigleLabel: "Sigle",
    siglePlaceholder: "Ex. GM",
    sigleRecommended: true,
  },
  {
    id: MemberTypeId.CONTEMPORARY_ART_NETWORK,
    key: "CONTEMPORARY_ART_NETWORK",
    categoryLabel: "Réseau",
    title: "Réseau d'art contemporain",
    description:
      "Élaborer en commun l'indice de résilience culturelle (IRC)",
    isBoostableDefault: true,
    nameLabel: "Nom du réseau",
    namePlaceholder: "Ex. Réseau Air de Midi",
    sigleLabel: "Sigle",
    siglePlaceholder: "Ex. ADM",
    sigleRecommended: true,
  },
  {
    id: MemberTypeId.ARTIST_RUN_SPACE,
    key: "ARTIST_RUN_SPACE",
    categoryLabel: "Diffusion indépendante",
    title: "Artist-run space",
    description:
      "Animer la création indépendante et renforcer l'IRC du territoire",
    isBoostableDefault: true,
    nameLabel: "Nom de l'artist-run space",
    namePlaceholder: "Ex. Atelier Hors-Champ",
    sigleLabel: "Sigle",
    siglePlaceholder: "Ex. AHC",
    sigleRecommended: true,
  },
  {
    id: MemberTypeId.CULTURAL_MEDIATOR,
    key: "CULTURAL_MEDIATOR",
    categoryLabel: "Médiation",
    title: "Médiateur culturel",
    description:
      "Accompagner les publics et faire rayonner l'activité culturelle (IRC)",
    isBoostableDefault: false,
    nameLabel: "Nom du médiateur ou de la structure",
    namePlaceholder: "Ex. Claire Moreau",
    sigleLabel: "Sigle (optionnel)",
    siglePlaceholder: "Ex. CM",
    sigleRecommended: false,
  },
  {
    id: MemberTypeId.CURATOR,
    key: "CURATOR",
    categoryLabel: "Commissariat",
    title: "Commissaire d'exposition",
    description:
      "Concevoir des expositions et dynamiser l'écosystème local (IRC)",
    isBoostableDefault: false,
    nameLabel: "Nom du commissaire",
    namePlaceholder: "Ex. Julien Delacroix",
    sigleLabel: "Sigle (optionnel)",
    siglePlaceholder: "Ex. JD",
    sigleRecommended: false,
  },
  {
    id: MemberTypeId.JOURNALIST,
    key: "JOURNALIST",
    categoryLabel: "Presse & Médias",
    title: "Journaliste / Média",
    description:
      "Documenter la scène locale et éclairer la résilience culturelle (IRC)",
    isBoostableDefault: false,
    nameLabel: "Nom du journaliste ou média",
    namePlaceholder: "Ex. Revue Alizé Critique",
    sigleLabel: "Sigle (optionnel)",
    siglePlaceholder: "Ex. RAC",
    sigleRecommended: false,
  },
  {
    id: MemberTypeId.RESEARCHER,
    key: "RESEARCHER",
    categoryLabel: "Recherche",
    title: "Chercheur",
    description:
      "Analyser les dynamiques territoriales et nourrir l'IRC et l'ICE",
    isBoostableDefault: false,
    nameLabel: "Nom du chercheur ou laboratoire",
    namePlaceholder: "Ex. Laboratoire Arts & Territoires",
    sigleLabel: "Sigle (optionnel)",
    siglePlaceholder: "Ex. LAT",
    sigleRecommended: false,
  },
];

export function getMemberTypeMeta(id: MemberTypeId): MemberTypeMeta {
  return MEMBER_TYPES.find((m) => m.id === id) ?? MEMBER_TYPES[0];
}

/**
 * Types that do NOT receive support (soutien / boost / coupon) are active immediately on registration.
 * All other 8 support-eligible MemberTypes start with `isActive = false` pending Foundation validation.
 */
const IMMEDIATELY_ACTIVE_TYPES = new Set<MemberTypeId>([
  MemberTypeId.INSTITUTIONAL_OPERATOR,
  MemberTypeId.MEMBER,
  MemberTypeId.PRIVATE_OPERATOR,
]);

export function requiresFoundationValidation(id: MemberTypeId): boolean {
  return !IMMEDIATELY_ACTIVE_TYPES.has(id);
}

/**
 * MemberTypes authorized to create news publications from the Home
 * "Actions de gestion & validation" block once their profile is active.
 */
export const NEWS_PUBLISHER_TYPES = new Set<MemberTypeId>([
  MemberTypeId.CONTEMPORARY_ART_NETWORK,
  MemberTypeId.ARTIST_RUN_SPACE,
  MemberTypeId.EXHIBITION_VENUE,
  MemberTypeId.RESEARCHER,
  MemberTypeId.JOURNALIST,
  MemberTypeId.CURATOR,
  MemberTypeId.CULTURAL_MEDIATOR,
  MemberTypeId.ARTIST,
]);

export function canPublishNewsMemberType(id: MemberTypeId): boolean {
  return NEWS_PUBLISHER_TYPES.has(id);
}

/**
 * Official 8 `sponsorableTypes` in MembershipRegistry.sol eligible for `AlizeStaking.soutenir`.
 */
export const SPONSORABLE_MEMBER_TYPES = new Set<MemberTypeId>([
  MemberTypeId.ARTIST,
  MemberTypeId.CULTURAL_MEDIATOR,
  MemberTypeId.CURATOR,
  MemberTypeId.JOURNALIST,
  MemberTypeId.RESEARCHER,
  MemberTypeId.EXHIBITION_VENUE,
  MemberTypeId.ARTIST_RUN_SPACE,
  MemberTypeId.CONTEMPORARY_ART_NETWORK,
]);

export const STRUCTURE_MEMBER_TYPES = new Set<MemberTypeId>([
  MemberTypeId.EXHIBITION_VENUE,
  MemberTypeId.ARTIST_RUN_SPACE,
  MemberTypeId.CONTEMPORARY_ART_NETWORK,
]);

export function isSponsorableMemberType(id: MemberTypeId): boolean {
  return SPONSORABLE_MEMBER_TYPES.has(id);
}

export function isStructureMemberType(id: MemberTypeId): boolean {
  return STRUCTURE_MEMBER_TYPES.has(id);
}
