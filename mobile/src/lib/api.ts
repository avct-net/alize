import { Platform } from "react-native";
import type { Address, Hex } from "viem";
import { apiUrl } from "../config/env";
import {
  base64ToUint8Array,
  detectImageMimeFromBytes,
} from "./imageUpload";
import type { ActiveCampaignData } from "./campaignTypes";
import type {
  NewsImageItem,
  NewsItem,
  NewsPracticalInfo,
  NewsSortMode,
} from "./newsTypes";
import type { EnrichedActor, PublicActorRecord, StoredMembership } from "./types";

export interface VerifyAuthResponse {
  isAdminEmail?: boolean;
  isDemoMember?: boolean;
  isRegisteredAccount?: boolean;
  isNewAccount?: boolean;
  valid?: boolean;
  errorCode?: string;
  error?: string;
  address?: Address;
  hasMembership?: boolean;
  membership?: StoredMembership | null;
  member?: {
    memberTypeId: number;
    name: string;
    sigle: string;
    address: Address;
    wallet: Address;
    cardId: string;
    countryCode: string;
    departmentCode: string;
    departmentName: string;
    region: string;
    regionName: string;
    postalCode: string;
    communeName: string;
    registeredAt: string;
    boostBeneficiaryName?: string;
    donationShareBps?: number;
  };
}

export interface PaymentAttestResponse {
  simulatedFiatStatus: string;
  signer: Address;
  payment: {
    member: Address;
    fiatAmountEur: string;
    paymentRef: Hex;
    locationHash: Hex;
    deadline: string;
    nonce: string;
  };
  signature: Hex;
}

export async function verifyEmailCredentials(params: {
  email: string;
  password: string;
  mode: "signin" | "signup";
}): Promise<{ ok: boolean; status: number; data: VerifyAuthResponse }> {
  const res = await fetch(apiUrl("/api/auth/verify"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as VerifyAuthResponse;
  return { ok: res.ok, status: res.status, data };
}

export async function syncMembershipToServer(params: {
  email: string;
  membership: StoredMembership;
}): Promise<void> {
  await fetch(apiUrl("/api/auth/membership"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
}

export async function fetchMemberRoles(address: Address): Promise<{
  isDefaultAdmin: boolean;
  isModerator: boolean;
  canManageActions: boolean;
}> {
  const res = await fetch(
    apiUrl(`/api/auth/roles?address=${encodeURIComponent(address)}`),
  );
  if (!res.ok) {
    return { isDefaultAdmin: false, isModerator: false, canManageActions: false };
  }
  const data = (await res.json()) as {
    isDefaultAdmin?: boolean;
    isModerator?: boolean;
    canManageActions?: boolean;
  };
  return {
    isDefaultAdmin: Boolean(data.isDefaultAdmin),
    isModerator: Boolean(data.isModerator),
    canManageActions: Boolean(data.canManageActions),
  };
}

export async function fetchActors(params: {
  boostableOnly?: boolean;
  includeInactive?: boolean;
  country?: string;
  department?: string;
  coordinates?: [number, number] | null;
}): Promise<{
  actors: EnrichedActor[];
  otherActors: EnrichedActor[];
  nearbyCount: number;
}> {
  const qs = new URLSearchParams();
  if (params.boostableOnly) qs.set("boostableOnly", "true");
  if (params.includeInactive) qs.set("includeInactive", "true");
  if (params.country) qs.set("country", params.country);
  if (params.department) qs.set("department", params.department);
  if (params.coordinates) {
    qs.set("lng", String(params.coordinates[0]));
    qs.set("lat", String(params.coordinates[1]));
  }
  const res = await fetch(apiUrl(`/api/actors?${qs.toString()}`));
  if (!res.ok) {
    throw new Error("Impossible de charger les acteurs publics.");
  }
  const data = (await res.json()) as {
    actors?: EnrichedActor[];
    otherActors?: EnrichedActor[];
    nearbyCount?: number;
  };
  return {
    actors: data.actors ?? [],
    otherActors: data.otherActors ?? [],
    nearbyCount: data.nearbyCount ?? (data.actors?.length ?? 0),
  };
}

export async function createPublicActor(
  payload: Partial<PublicActorRecord>,
): Promise<{ actor: PublicActorRecord }> {
  const res = await fetch(apiUrl("/api/actors"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    actor?: PublicActorRecord;
    error?: string;
  };
  if (!res.ok || !data.actor) {
    throw new Error(
      data.error ||
        "Échec de la sauvegarde du fichier JSON public sur le serveur.",
    );
  }
  return { actor: data.actor };
}

export async function requestPaymentAttestation(params: {
  member: Address;
  countryCode: string;
  regionCode?: string;
  subdivisionCode: string;
  fiatAmountEur: string;
}): Promise<PaymentAttestResponse> {
  const res = await fetch(apiUrl("/api/payment/attest"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<
    PaymentAttestResponse & { error?: string }
  >;
  if (!res.ok || !data.payment || !data.signature) {
    throw new Error(
      data.error || "Erreur lors de l'attestation de paiement.",
    );
  }
  return data as PaymentAttestResponse;
}

export async function uploadImageToEndpoint(
  endpoint: "/api/uploads/profile" | "/api/uploads/news",
  params: {
    uri: string;
    mimeType?: string;
    fileName?: string;
    base64?: string | null;
  },
): Promise<{ url: string }> {
  let imageBytes: Uint8Array;
  if (params.base64) {
    imageBytes = base64ToUint8Array(params.base64);
  } else {
    const fileRes = await fetch(params.uri);
    const buffer = await fileRes.arrayBuffer();
    imageBytes = new Uint8Array(buffer);
  }

  const detected = detectImageMimeFromBytes(imageBytes);
  const resolvedMime =
    detected?.mimeType ??
    (params.mimeType &&
    ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(
      params.mimeType,
    )
      ? params.mimeType
      : "image/jpeg");
  const resolvedExt = detected?.ext ?? "jpg";
  const baseName = (params.fileName || `upload-${Date.now()}`)
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeFileName = `${baseName || "image"}.${resolvedExt}`;

  const formData = new FormData();
  if (Platform.OS === "web" && typeof Blob !== "undefined") {
    const copy = new Uint8Array(imageBytes.byteLength);
    copy.set(imageBytes);
    const blob = new Blob([copy], { type: resolvedMime });
    formData.append("file", blob, safeFileName);
  } else {
    // Expo SDK 58 WinterCG fetch expects a part implementing `{ name, type, bytes() }`
    formData.append("file", {
      name: safeFileName,
      type: resolvedMime,
      bytes: async () => imageBytes,
    } as unknown as Blob);
  }

  const res = await fetch(apiUrl(endpoint), {
    method: "POST",
    body: formData,
  });

  const payload = (await res.json().catch(() => ({}))) as {
    url?: string;
    error?: string;
  };

  if (!res.ok || !payload.url) {
    throw new Error(payload.error || "Impossible de téléverser cette image.");
  }
  return { url: payload.url };
}

export async function uploadProfileImage(params: {
  uri: string;
  mimeType?: string;
  fileName?: string;
  base64?: string | null;
}): Promise<{ url: string }> {
  return uploadImageToEndpoint("/api/uploads/profile", params);
}

export async function fetchPublicNews(params?: {
  sort?: NewsSortMode;
  country?: string;
  region?: string;
  department?: string;
}): Promise<NewsItem[]> {
  const qs = new URLSearchParams({ scope: "public" });
  if (params?.sort) qs.set("sort", params.sort);
  if (params?.country) qs.set("country", params.country);
  if (params?.region) qs.set("region", params.region);
  if (params?.department) qs.set("department", params.department);
  const res = await fetch(apiUrl(`/api/news?${qs.toString()}`));
  if (!res.ok) return [];
  const data = (await res.json()) as { items?: NewsItem[] };
  return data.items ?? [];
}

export async function fetchNewsById(
  id: string,
  geo?: { country?: string; region?: string; department?: string },
): Promise<NewsItem | null> {
  const qs = new URLSearchParams();
  if (geo?.country) qs.set("country", geo.country);
  if (geo?.region) qs.set("region", geo.region);
  if (geo?.department) qs.set("department", geo.department);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await fetch(
    apiUrl(`/api/news/${encodeURIComponent(id)}${suffix}`),
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { item?: NewsItem };
  return data.item ?? null;
}

export async function recordNewsScan(params: {
  newsId: string;
  memberAddress: Address;
  txHash?: string;
}): Promise<{
  item: NewsItem | null;
  newlyCredited: boolean;
  subIrcDelta: number;
  editorialMultiplier: number;
}> {
  const res = await fetch(apiUrl("/api/news/scan"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    item?: NewsItem;
    newlyCredited?: boolean;
    subIrcDelta?: number;
    editorialMultiplier?: number;
  };
  if (!res.ok) {
    return {
      item: null,
      newlyCredited: false,
      subIrcDelta: 0,
      editorialMultiplier: 1,
    };
  }
  return {
    item: data.item ?? null,
    newlyCredited: Boolean(data.newlyCredited),
    subIrcDelta: data.subIrcDelta ?? 0,
    editorialMultiplier: data.editorialMultiplier ?? 1,
  };
}

export async function fetchMyNews(authorAddress: Address): Promise<NewsItem[]> {
  const res = await fetch(
    apiUrl(`/api/news?scope=mine&authorAddress=${encodeURIComponent(authorAddress)}`),
  );
  if (!res.ok) return [];
  const data = (await res.json()) as { items?: NewsItem[] };
  return data.items ?? [];
}

export async function fetchActiveCampaign(): Promise<ActiveCampaignData | null> {
  const res = await fetch(apiUrl("/api/campaign"));
  if (!res.ok) return null;
  const data = (await res.json()) as { campaign?: ActiveCampaignData };
  return data.campaign ?? null;
}

export async function uploadNewsImage(params: {
  uri: string;
  mimeType?: string;
  fileName?: string;
  base64?: string | null;
}): Promise<{ url: string }> {
  return uploadImageToEndpoint("/api/uploads/news", params);
}

export async function shareNewsItem(params: {
  newsId: string;
  memberAddress: Address;
}): Promise<{
  item: NewsItem;
  newlyCredited: boolean;
  subIrcDelta: number;
  editorialMultiplier: number;
  ircDelta: number;
  iceDelta: number;
}> {
  const res = await fetch(apiUrl("/api/news/share"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    item?: NewsItem;
    newlyCredited?: boolean;
    subIrcDelta?: number;
    editorialMultiplier?: number;
    ircDelta?: number;
    iceDelta?: number;
    error?: string;
  };
  if (!res.ok || !data.item) {
    throw new Error(data.error || "Impossible d'enregistrer le partage.");
  }
  return {
    item: data.item,
    newlyCredited: Boolean(data.newlyCredited),
    subIrcDelta: data.subIrcDelta ?? 0,
    editorialMultiplier: data.editorialMultiplier ?? 1,
    ircDelta: data.ircDelta ?? 0,
    iceDelta: data.iceDelta ?? 0,
  };
}

export async function publishNewsItem(params: {
  title: string;
  newsType: string;
  startDate: string;
  endDate?: string;
  summary: string;
  content?: string;
  imageUrl?: string;
  images?: NewsImageItem[];
  practicalInfo?: NewsPracticalInfo;
  authorAddress: Address;
  authorName: string;
  authorSigle?: string;
  authorMemberType: number;
  locationLabel: string;
  countryCode: string;
  regionCode?: string;
  departmentCode?: string;
}): Promise<{
  item: NewsItem;
  ircCredited: boolean;
  ircDelta: number;
  editorialQualityPercent: number;
  editorialMultiplier: number;
  onChainRecorded: boolean;
  onChainTxHash?: string;
}> {
  const res = await fetch(apiUrl("/api/news"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    item?: NewsItem;
    ircCredited?: boolean;
    ircDelta?: number;
    editorialQualityPercent?: number;
    editorialMultiplier?: number;
    onChainRecorded?: boolean;
    onChainTxHash?: string;
    error?: string;
  };
  if (!res.ok || !data.item) {
    throw new Error(data.error || "Impossible de publier l'actualité.");
  }
  return {
    item: data.item,
    ircCredited: Boolean(data.ircCredited),
    ircDelta: data.ircDelta ?? 0,
    editorialQualityPercent:
      data.editorialQualityPercent ?? data.item.editorialQualityPercent ?? 0,
    editorialMultiplier:
      data.editorialMultiplier ?? data.item.editorialMultiplier ?? 1,
    onChainRecorded: Boolean(data.onChainRecorded),
    onChainTxHash: data.onChainTxHash,
  };
}

export async function reviseNewsItem(params: {
  id: string;
  actorAddress: Address;
  title: string;
  newsType: string;
  startDate: string;
  endDate?: string;
  summary: string;
  content?: string;
  imageUrl?: string;
  images?: NewsImageItem[];
  practicalInfo?: NewsPracticalInfo | null;
}): Promise<{ item: NewsItem }> {
  const res = await fetch(apiUrl("/api/news"), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...params, action: "revise" }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    item?: NewsItem;
    error?: string;
  };
  if (!res.ok || !data.item) {
    throw new Error(data.error || "Impossible de mettre à jour l'actualité.");
  }
  return { item: data.item };
}
