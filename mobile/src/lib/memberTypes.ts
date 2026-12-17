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
  isBoostableDefault: boolean;
  sigleRecommended: boolean;
}

export const MEMBER_TYPES: MemberTypeMeta[] = [
  { id: MemberTypeId.ARTIST, key: "ARTIST", isBoostableDefault: false, sigleRecommended: false },
  { id: MemberTypeId.EXHIBITION_VENUE, key: "EXHIBITION_VENUE", isBoostableDefault: true, sigleRecommended: true },
  { id: MemberTypeId.MEMBER, key: "MEMBER", isBoostableDefault: false, sigleRecommended: false },
  { id: MemberTypeId.INSTITUTIONAL_OPERATOR, key: "INSTITUTIONAL_OPERATOR", isBoostableDefault: false, sigleRecommended: true },
  { id: MemberTypeId.PRIVATE_OPERATOR, key: "PRIVATE_OPERATOR", isBoostableDefault: false, sigleRecommended: true },
  { id: MemberTypeId.CONTEMPORARY_ART_NETWORK, key: "CONTEMPORARY_ART_NETWORK", isBoostableDefault: true, sigleRecommended: true },
  { id: MemberTypeId.ARTIST_RUN_SPACE, key: "ARTIST_RUN_SPACE", isBoostableDefault: true, sigleRecommended: true },
  { id: MemberTypeId.CULTURAL_MEDIATOR, key: "CULTURAL_MEDIATOR", isBoostableDefault: false, sigleRecommended: false },
  { id: MemberTypeId.CURATOR, key: "CURATOR", isBoostableDefault: false, sigleRecommended: false },
  { id: MemberTypeId.JOURNALIST, key: "JOURNALIST", isBoostableDefault: false, sigleRecommended: false },
  { id: MemberTypeId.RESEARCHER, key: "RESEARCHER", isBoostableDefault: false, sigleRecommended: false },
];

export function getMemberTypeMeta(id: MemberTypeId): MemberTypeMeta {
  return MEMBER_TYPES.find((m) => m.id === id) ?? MEMBER_TYPES[0];
}

const IMMEDIATELY_ACTIVE_TYPES = new Set<MemberTypeId>([
  MemberTypeId.INSTITUTIONAL_OPERATOR,
  MemberTypeId.MEMBER,
  MemberTypeId.PRIVATE_OPERATOR,
]);

export function requiresFoundationValidation(id: MemberTypeId): boolean {
  return !IMMEDIATELY_ACTIVE_TYPES.has(id);
}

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
 * Includes 3 cultural structures + 5 individual cultural profiles.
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
