import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Address } from "viem";
import { MemberTypeId } from "./memberTypes";
import {
  evaluateNewsQuality,
  isArchivedUnvalidatedNews,
  isRecentUnvalidatedNews,
  isValidNewsType,
  NEWS_TYPE_VALUES,
  type NewsItem,
  type NewsStatus,
  type NewsType,
} from "./newsTypes";

export {
  evaluateNewsQuality,
  isArchivedUnvalidatedNews,
  isRecentUnvalidatedNews,
  isValidNewsType,
  NEWS_TYPE_VALUES,
};
export type { NewsItem, NewsStatus, NewsType };

const MAX_CREDITED_NEWS_PER_30D = 10;

interface NewsStoreFile {
  items: NewsItem[];
}

const DEFAULT_NEWS_FILE = path.join(process.cwd(), "data", "news.json");

function getNewsFilePath(): string {
  const custom = process.env.ALIZE_NEWS_FILE?.trim();
  return custom ? path.resolve(custom) : DEFAULT_NEWS_FILE;
}

const SEED_NEWS: NewsItem[] = [
  {
    id: "news-cacn-horizons",
    title: "Horizons Minéraux — Cycle d'hiver au CACN",
    newsType: "exhibition",
    startDate: "2026-12-12",
    endDate: "2027-02-28",
    summary:
      "Exposition collective réunissant six artistes plasticiens autour des matières géologiques méditerranéennes. QR IRC disponible sur place.",
    imageUrl: "/venues/cacn-1.svg",
    authorAddress: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
    authorName: "Centre d'Art Contemporain de Nîmes",
    authorSigle: "CACN",
    authorMemberType: MemberTypeId.EXHIBITION_VENUE,
    locationLabel: "Nîmes (30)",
    status: "published",
    needsReview: false,
    shareCount: 14,
    sharedBy: [],
    createdAt: "2026-12-01T10:30:00.000Z",
    updatedAt: "2026-12-01T10:30:00.000Z",
  },
  {
    id: "news-adc-residence",
    title: "Sortie de résidence printemps — Atelier des Cévennes",
    newsType: "residency_output",
    startDate: "2027-01-15",
    endDate: "2027-01-18",
    summary:
      "Restitution publique de la résidence de recherche et micro-édition avec rencontres d'artistes et atelier d'impression ouvert au public.",
    imageUrl: "/venues/adc-1.svg",
    authorAddress: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
    authorName: "Atelier des Cévennes",
    authorSigle: "ADC",
    authorMemberType: MemberTypeId.ARTIST_RUN_SPACE,
    locationLabel: "Anduze (30)",
    status: "published",
    needsReview: false,
    shareCount: 9,
    sharedBy: [],
    createdAt: "2026-12-02T14:00:00.000Z",
    updatedAt: "2026-12-02T14:00:00.000Z",
  },
  {
    id: "news-raco-bilan",
    title: "Publication du bilan territorial IRC Occitanie",
    newsType: "network",
    startDate: "2026-12-04",
    summary:
      "Première synthèse trimestrielle des actions culturelles validées et des parrainages déployés dans le Gard et les départements voisins.",
    imageUrl: "/venues/raco-1.svg",
    authorAddress: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
    authorName: "Réseau Art Contemporain Occitanie",
    authorSigle: "RACO",
    authorMemberType: MemberTypeId.CONTEMPORARY_ART_NETWORK,
    locationLabel: "Uzès (30)",
    status: "published",
    needsReview: false,
    shareCount: 7,
    sharedBy: [],
    createdAt: "2026-12-04T09:00:00.000Z",
    updatedAt: "2026-12-04T09:00:00.000Z",
  },
];

async function readNewsStore(): Promise<NewsStoreFile> {
  const filePath = getNewsFilePath();
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<NewsStoreFile>;
    if (Array.isArray(parsed.items)) {
      return { items: parsed.items };
    }
  } catch {
    // Seed initial file below
  }

  const initial: NewsStoreFile = { items: SEED_NEWS };
  await writeNewsStore(initial);
  return initial;
}

async function writeNewsStore(store: NewsStoreFile): Promise<void> {
  const filePath = getNewsFilePath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(store, null, 2), "utf8");
}

export async function listNewsItems(): Promise<NewsItem[]> {
  const store = await readNewsStore();
  return [...store.items].sort(
    (a, b) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export async function createNewsItem(input: {
  title: string;
  newsType: NewsType;
  startDate: string;
  endDate?: string;
  summary: string;
  imageUrl?: string;
  authorAddress: Address;
  authorName: string;
  authorSigle?: string;
  authorMemberType: MemberTypeId;
  locationLabel: string;
  countryCode?: string;
  departmentCode?: string;
  regionCode?: string;
  skipReviewAlert?: boolean;
}): Promise<NewsItem> {
  const store = await readNewsStore();
  const now = new Date().toISOString();
  const nowMs = Date.now();
  const thirtyDaysAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;
  const authorLower = input.authorAddress.toLowerCase();

  const recentCreditedCount = store.items.filter((existing) => {
    if (existing.authorAddress.toLowerCase() !== authorLower) return false;
    if (existing.status !== "published" || existing.ircCredited === false) {
      return false;
    }
    const ts = new Date(existing.createdAt).getTime();
    return Number.isFinite(ts) && ts >= thirtyDaysAgoMs;
  }).length;

  const quality = evaluateNewsQuality({
    summary: input.summary,
    imageUrl: input.imageUrl,
    startDate: input.startDate,
    endDate: input.endDate,
  });

  const canCreditIrc = recentCreditedCount < MAX_CREDITED_NEWS_PER_30D;

  const item: NewsItem = {
    id: `news-${nowMs}-${crypto.randomBytes(4).toString("hex")}`,
    title: input.title.trim(),
    newsType: input.newsType,
    startDate: input.startDate.trim(),
    endDate: input.endDate?.trim() || undefined,
    summary: input.summary.trim(),
    imageUrl: input.imageUrl?.trim() || undefined,
    authorAddress: input.authorAddress,
    authorName: input.authorName.trim(),
    authorSigle: input.authorSigle?.trim() || undefined,
    authorMemberType: input.authorMemberType,
    locationLabel: input.locationLabel.trim(),
    countryCode: input.countryCode?.trim().toUpperCase() || undefined,
    departmentCode: input.departmentCode?.trim().toUpperCase() || undefined,
    regionCode: input.regionCode?.trim().toUpperCase() || undefined,
    status: "published",
    needsReview: !input.skipReviewAlert,
    validatedAt: input.skipReviewAlert ? now : undefined,
    validatedBy: input.skipReviewAlert ? input.authorAddress : undefined,
    ircCredited: canCreditIrc,
    ircDelta: canCreditIrc ? quality.ircDelta : 0,
    ircQualityChecks: quality.checks,
    onChainRecorded: false,
    shareCount: 0,
    sharedBy: [],
    createdAt: now,
    updatedAt: now,
  };

  store.items.unshift(item);
  await writeNewsStore(store);
  return item;
}

export async function attachNewsOnChainReceipt(input: {
  id: string;
  txHash: string;
}): Promise<NewsItem | null> {
  const store = await readNewsStore();
  const idx = store.items.findIndex((i) => i.id === input.id);
  if (idx === -1) return null;
  const updated: NewsItem = {
    ...store.items[idx],
    onChainRecorded: true,
    onChainTxHash: input.txHash,
    updatedAt: new Date().toISOString(),
  };
  store.items[idx] = updated;
  await writeNewsStore(store);
  return updated;
}

export async function moderateNewsItem(input: {
  id: string;
  action: "acknowledge" | "hold" | "disable" | "publish" | "delete";
  moderatorAddress: Address;
  moderationNote?: string;
}): Promise<{ item: NewsItem | null; deleted?: boolean }> {
  const store = await readNewsStore();
  const idx = store.items.findIndex((i) => i.id === input.id);
  if (idx === -1) return { item: null };

  if (input.action === "delete") {
    const [removed] = store.items.splice(idx, 1);
    await writeNewsStore(store);
    return { item: removed, deleted: true };
  }

  const now = new Date().toISOString();
  const current = store.items[idx];

  let next: NewsItem;
  if (input.action === "hold") {
    next = {
      ...current,
      status: "on_hold",
      needsReview: !current.validatedAt,
      moderationNote: input.moderationNote?.trim() || undefined,
      moderatedBy: input.moderatorAddress,
      moderatedAt: now,
      updatedAt: now,
    };
  } else if (input.action === "disable") {
    next = {
      ...current,
      status: "disabled",
      needsReview: !current.validatedAt,
      moderationNote:
        input.moderationNote?.trim() || current.moderationNote || undefined,
      moderatedBy: input.moderatorAddress,
      moderatedAt: now,
      updatedAt: now,
    };
  } else if (input.action === "publish") {
    next = {
      ...current,
      status: "published",
      needsReview: false,
      moderationNote: undefined,
      moderatedBy: input.moderatorAddress,
      moderatedAt: now,
      validatedBy: current.validatedBy ?? input.moderatorAddress,
      validatedAt: current.validatedAt ?? now,
      updatedAt: now,
    };
  } else {
    // acknowledge alert while keeping published
    next = {
      ...current,
      needsReview: false,
      moderatedBy: input.moderatorAddress,
      moderatedAt: now,
      validatedBy: input.moderatorAddress,
      validatedAt: now,
      updatedAt: now,
    };
  }

  store.items[idx] = next;
  await writeNewsStore(store);
  return { item: next };
}

export async function reviseOwnNewsItem(input: {
  id: string;
  authorAddress: Address;
  title: string;
  newsType: NewsType;
  startDate: string;
  endDate?: string;
  summary: string;
  imageUrl?: string;
}): Promise<NewsItem | null> {
  const store = await readNewsStore();
  const idx = store.items.findIndex((i) => i.id === input.id);
  if (idx === -1) return null;

  const current = store.items[idx];
  if (
    current.authorAddress.toLowerCase() !== input.authorAddress.toLowerCase()
  ) {
    return null;
  }

  const now = new Date().toISOString();
  const updated: NewsItem = {
    ...current,
    title: input.title.trim(),
    newsType: input.newsType,
    startDate: input.startDate.trim(),
    endDate: input.endDate?.trim() || undefined,
    summary: input.summary.trim(),
    imageUrl: input.imageUrl?.trim() || current.imageUrl,
    // Re-publishing after clarification raises a review alert for moderators
    status: "published",
    needsReview: true,
    moderationNote: undefined,
    updatedAt: now,
  };

  store.items[idx] = updated;
  await writeNewsStore(store);
  return updated;
}

export async function recordNewsShare(input: {
  newsId: string;
  memberAddress: Address;
}): Promise<{ item: NewsItem | null; newlyCredited: boolean }> {
  const store = await readNewsStore();
  const idx = store.items.findIndex((i) => i.id === input.newsId);
  if (idx === -1) return { item: null, newlyCredited: false };

  const current = store.items[idx];
  if (current.status !== "published") {
    return { item: null, newlyCredited: false };
  }

  const normalized = input.memberAddress.toLowerCase();
  const sharedBy = Array.isArray(current.sharedBy) ? current.sharedBy : [];
  const alreadyShared = sharedBy.some((a) => a.toLowerCase() === normalized);

  if (alreadyShared) {
    return { item: current, newlyCredited: false };
  }

  const updated: NewsItem = {
    ...current,
    shareCount: (current.shareCount ?? 0) + 1,
    sharedBy: [...sharedBy, normalized],
  };

  store.items[idx] = updated;
  await writeNewsStore(store);
  return { item: updated, newlyCredited: true };
}
