import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Address } from "viem";
import { MemberTypeId } from "./memberTypes";
import {
  computeNewsSubIrc,
  DEFAULT_EDITORIAL_SCORING_CONFIG,
  evaluateEditorialQuality,
  evaluateNewsQuality,
  getNewsGallery,
  isArchivedUnvalidatedNews,
  isRecentUnvalidatedNews,
  isValidNewsType,
  MAX_NEWS_IMAGES,
  NEWS_TYPE_VALUES,
  type EditorialScoringConfig,
  type NewsImageItem,
  type NewsItem,
  type NewsPracticalInfo,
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
export type { NewsImageItem, NewsItem, NewsPracticalInfo, NewsStatus, NewsType };

interface NewsStoreFile {
  items: NewsItem[];
}

const DEFAULT_NEWS_FILE = path.join(process.cwd(), "data", "news.json");

function getNewsFilePath(): string {
  const custom = process.env.ALIZE_NEWS_FILE?.trim();
  return custom ? path.resolve(custom) : DEFAULT_NEWS_FILE;
}

function normalizeImages(
  images?: NewsImageItem[],
  fallbackImageUrl?: string,
  fallbackAlt?: string,
): { images: NewsImageItem[]; imageUrl?: string } {
  const normalized: NewsImageItem[] = [];
  if (Array.isArray(images)) {
    for (const img of images) {
      const url = img?.url?.trim();
      if (!url) continue;
      if (normalized.some((existing) => existing.url === url)) continue;
      normalized.push({
        url,
        caption: img.caption?.trim() || undefined,
        alt: img.alt?.trim() || fallbackAlt || undefined,
      });
      if (normalized.length >= MAX_NEWS_IMAGES) break;
    }
  }
  if (normalized.length === 0 && fallbackImageUrl?.trim()) {
    normalized.push({
      url: fallbackImageUrl.trim(),
      alt: fallbackAlt || undefined,
    });
  }
  return {
    images: normalized,
    imageUrl: normalized[0]?.url,
  };
}

function normalizePracticalInfo(
  input?: NewsPracticalInfo,
): NewsPracticalInfo | undefined {
  if (!input) return undefined;
  const venueAddress = input.venueAddress?.trim() || undefined;
  const openingHours = input.openingHours?.trim() || undefined;
  const admission = input.admission?.trim() || undefined;
  const externalUrl = input.externalUrl?.trim() || undefined;
  if (!venueAddress && !openingHours && !admission && !externalUrl) {
    return undefined;
  }
  return { venueAddress, openingHours, admission, externalUrl };
}

/**
 * Recomputes server-side editorial completeness, LATENT multiplier (never credited
 * alone on publish) and usage-driven News Sub-IRC.
 */
export function applyServerEditorialScoring(
  item: NewsItem,
  config: EditorialScoringConfig = DEFAULT_EDITORIAL_SCORING_CONFIG,
): NewsItem {
  const gallery = getNewsGallery(item);
  const editorial = evaluateEditorialQuality(
    {
      summary: item.summary,
      content: item.content,
      imageUrl: gallery[0]?.url ?? item.imageUrl,
      images: gallery,
      startDate: item.startDate,
      endDate: item.endDate,
      practicalInfo: item.practicalInfo,
      needsReview: item.needsReview,
      status: item.status,
    },
    config,
  );
  const scanCount = Math.max(
    item.scanCount ?? 0,
    Array.isArray(item.scannedBy) ? item.scannedBy.length : 0,
  );
  const shareCount = Math.max(
    item.shareCount ?? 0,
    Array.isArray(item.sharedBy) ? item.sharedBy.length : 0,
  );
  const breakdown = computeNewsSubIrc(
    {
      scanCount,
      shareCount,
      editorial,
      status: item.status,
    },
    config,
  );

  return {
    ...item,
    imageUrl: gallery[0]?.url ?? item.imageUrl,
    images: gallery.length > 0 ? gallery : undefined,
    scanCount,
    scannedBy: Array.isArray(item.scannedBy) ? item.scannedBy : [],
    scanTxHashes: Array.isArray(item.scanTxHashes) ? item.scanTxHashes : [],
    shareCount,
    sharedBy: Array.isArray(item.sharedBy) ? item.sharedBy : [],
    editorialQualityBps: editorial.qualityBps,
    editorialQualityPercent: editorial.qualityPercent,
    editorialMultiplierBps: editorial.multiplierBps,
    editorialMultiplier: editorial.multiplier,
    editorialQualityFlags: editorial.qualityFlagsMask,
    editorialChecks: editorial.checks,
    newsIrcScore: breakdown.newsIrcScore,
    newsIrcBreakdown: breakdown,
    scoringConfigVersion: config.configVersion,
  };
}

const SEED_NEWS: NewsItem[] = [
  applyServerEditorialScoring({
    id: "news-cacn-horizons",
    title: "Horizons Minéraux — Cycle d'hiver au CACN",
    newsType: "exhibition",
    startDate: "2026-12-12",
    endDate: "2027-02-28",
    summary:
      "Exposition collective réunissant six artistes plasticiens autour des matières géologiques méditerranéennes. QR IRC disponible sur place.",
    content:
      "Pour son cycle d'hiver, le Centre d'Art Contemporain de Nîmes invite six artistes plasticiens et sculpteurs à explorer les strates calcaires, argiles et pigments minéraux du bassin méditerranéen.\n\nConçue en dialogue avec des géologues et artisans locaux, l'exposition déploie trois salles immersives mêlant installations monumentales, éditions expérimentales et archives sonores captées dans les garrigues du Gard.\n\nDes visites commentées et ateliers de médiation ouverts aux publics scolaires, étudiants et adhérents Alize sont organisés chaque samedi après-midi. Scannez le QR Code présent à l'accueil du centre d'art pour attester votre visite on-chain et faire progresser le sous-IRC de l'exposition.",
    imageUrl: "/venues/cacn-1.jpg",
    images: [
      {
        url: "/venues/cacn-1.jpg",
        caption: "Salle principale — Installation calcaire et lumière zénithale",
        alt: "Vue principale de l'exposition Horizons Minéraux au CACN",
      },
      {
        url: "/venues/cacn-2.jpg",
        caption: "Parcours sculptural et matières brutes du Gard",
        alt: "Détail des sculptures minérales au CACN",
      },
      {
        url: "/venues/cacn-3.jpg",
        caption: "Espace de médiation et cabinet d'éditions",
        alt: "Espace médiation du CACN",
      },
    ],
    practicalInfo: {
      venueAddress: "25 rue Saint-Rémy, 30000 Nîmes",
      openingHours: "Mar–Dim • 11h00 – 18h30",
      admission: "Entrée libre (visite guidée samedi 15h)",
      externalUrl: "https://alize.network",
    },
    authorAddress: "0x7a5BFA9A303cB73aCeeE545e1E5a53f394458277",
    authorName: "Centre d'Art Contemporain de Nîmes",
    authorSigle: "CACN",
    authorMemberType: MemberTypeId.EXHIBITION_VENUE,
    locationLabel: "Nîmes (30)",
    status: "published",
    needsReview: false,
    scanCount: 8,
    scannedBy: [],
    scanTxHashes: [],
    shareCount: 14,
    sharedBy: [],
    createdAt: "2026-12-01T10:30:00.000Z",
    updatedAt: "2026-12-01T10:30:00.000Z",
  }),
  applyServerEditorialScoring({
    id: "news-adc-residence",
    title: "Sortie de résidence printemps — Atelier des Cévennes",
    newsType: "residency_output",
    startDate: "2027-01-15",
    endDate: "2027-01-18",
    summary:
      "Restitution publique de la résidence de recherche et micro-édition avec rencontres d'artistes et atelier d'impression ouvert au public.",
    content:
      "Après six semaines d'immersion en vallée cévenole, les trois artistes en résidence ouvrent les portes de l'Atelier des Cévennes pour quatre journées de restitution, d'échanges et de tirages en risographie.\n\nLe projet documente les savoir-faire textiles et papetiers du territoire à travers une série de cahiers d'artistes tirés en édition limitée, accompagnés de lectures et d'une table ronde consacrée aux espaces indépendants en milieu rural.\n\nL'entrée est libre tout au long du week-end. Chaque visite validée sur place et chaque partage vérifié active le multiplicateur éditorial de cette restitution dans le réseau Alize.",
    imageUrl: "/venues/adc-2.jpg",
    images: [
      {
        url: "/venues/adc-2.jpg",
        caption: "Atelier de micro-édition et presses ouvertes au public",
        alt: "Atelier des Cévennes — espace d'impression",
      },
      {
        url: "/venues/adc-1.jpg",
        caption: "Accrochage des recherches et prototypes en résidence",
        alt: "Salle d'exposition de l'Atelier des Cévennes",
      },
    ],
    practicalInfo: {
      venueAddress: "14 plan de Brie, 30140 Anduze",
      openingHours: "Ven–Lun • 14h00 – 19h00",
      admission: "Entrée libre • Atelier riso sur inscription sur place",
    },
    authorAddress: "0xF77762F2A5EF528bC497a14aC4591BDCD60f96be",
    authorName: "Atelier des Cévennes",
    authorSigle: "ADC",
    authorMemberType: MemberTypeId.ARTIST_RUN_SPACE,
    locationLabel: "Anduze (30)",
    status: "published",
    needsReview: false,
    scanCount: 5,
    scannedBy: [],
    scanTxHashes: [],
    shareCount: 9,
    sharedBy: [],
    createdAt: "2026-12-02T14:00:00.000Z",
    updatedAt: "2026-12-02T14:00:00.000Z",
  }),
  applyServerEditorialScoring({
    id: "news-raco-bilan",
    title: "Publication du bilan territorial IRC Occitanie",
    newsType: "network",
    startDate: "2026-12-04",
    summary:
      "Première synthèse trimestrielle des actions culturelles validées et des parrainages déployés dans le Gard et les départements voisins.",
    content:
      "Le Réseau Art Contemporain Occitanie publie sa première note d'observation territoriale issue des preuves d'usage (Proof of Culture) enregistrées sur Alize Chain.\n\nCe bilan met en lumière la complémentarité entre centres d'art, artist-run spaces ruraux, collectifs d'artistes et adhérents citoyens dans la vitalité culturelle de proximité.\n\nLes indicateurs IRC et ICE agrégés permettent aux collectivités et mécènes de suivre l'impact réel des programmations tout au long de l'année.",
    imageUrl: "/venues/raco-2.jpg",
    images: [
      {
        url: "/venues/raco-2.jpg",
        caption: "Rencontre inter-structures du réseau RACO à Uzès",
        alt: "Réseau Art Contemporain Occitanie — rencontre",
      },
      {
        url: "/venues/raco-1.jpg",
        caption: "Cartographie des lieux et coopérations territoriales",
        alt: "RACO — espace de documentation",
      },
    ],
    practicalInfo: {
      venueAddress: "Place aux Herbes, 30700 Uzès",
      admission: "Synthèse accessible en ligne et lors des rencontres RACO",
    },
    authorAddress: "0x9eAaeFfc1E1bc83438f7Cb7c3dC4491Eae4aBa9f",
    authorName: "Réseau Art Contemporain Occitanie",
    authorSigle: "RACO",
    authorMemberType: MemberTypeId.CONTEMPORARY_ART_NETWORK,
    locationLabel: "Uzès (30)",
    status: "published",
    needsReview: false,
    scanCount: 3,
    scannedBy: [],
    scanTxHashes: [],
    shareCount: 7,
    sharedBy: [],
    createdAt: "2026-12-04T09:00:00.000Z",
    updatedAt: "2026-12-04T09:00:00.000Z",
  }),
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
  return store.items
    .map((item) => applyServerEditorialScoring(item))
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
}

export async function getNewsItemById(id: string): Promise<NewsItem | null> {
  const store = await readNewsStore();
  const found = store.items.find((item) => item.id === id);
  return found ? applyServerEditorialScoring(found) : null;
}

export async function createNewsItem(input: {
  title: string;
  newsType: NewsType;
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

  const trimmedTitle = input.title.trim();
  const { images, imageUrl } = normalizeImages(
    input.images,
    input.imageUrl,
    trimmedTitle,
  );
  const practicalInfo = normalizePracticalInfo(input.practicalInfo);

  // Anti-editorial-farming: publication alone credits 0 IRC; editorial quality
  // produces a latent multiplier (1.00x .. 1.25x) unlocked on verified scans & shares.
  const baseItem: NewsItem = {
    id: `news-${nowMs}-${crypto.randomBytes(4).toString("hex")}`,
    title: trimmedTitle,
    newsType: input.newsType,
    startDate: input.startDate.trim(),
    endDate: input.endDate?.trim() || undefined,
    summary: input.summary.trim(),
    content: input.content?.trim() || undefined,
    imageUrl,
    images: images.length > 0 ? images : undefined,
    practicalInfo,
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
    ircCredited: false,
    ircDelta: 0,
    onChainRecorded: false,
    scanCount: 0,
    scannedBy: [],
    scanTxHashes: [],
    shareCount: 0,
    sharedBy: [],
    createdAt: now,
    updatedAt: now,
  };

  const item = applyServerEditorialScoring(baseItem);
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
  const updated = applyServerEditorialScoring({
    ...store.items[idx],
    onChainRecorded: true,
    onChainTxHash: input.txHash,
    updatedAt: new Date().toISOString(),
  });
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

  const scored = applyServerEditorialScoring(next);
  store.items[idx] = scored;
  await writeNewsStore(store);
  return { item: scored };
}

export async function reviseOwnNewsItem(input: {
  id: string;
  authorAddress: Address;
  title: string;
  newsType: NewsType;
  startDate: string;
  endDate?: string;
  summary: string;
  content?: string;
  imageUrl?: string;
  images?: NewsImageItem[];
  practicalInfo?: NewsPracticalInfo;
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
  const trimmedTitle = input.title.trim();
  const hasExplicitImages = input.images !== undefined;
  const normalizedGallery = hasExplicitImages
    ? normalizeImages(input.images, input.imageUrl, trimmedTitle)
    : normalizeImages(
        current.images,
        input.imageUrl?.trim() || current.imageUrl,
        trimmedTitle,
      );

  const updated = applyServerEditorialScoring({
    ...current,
    title: trimmedTitle,
    newsType: input.newsType,
    startDate: input.startDate.trim(),
    endDate: input.endDate?.trim() || undefined,
    summary: input.summary.trim(),
    content:
      input.content !== undefined
        ? input.content.trim() || undefined
        : current.content,
    imageUrl: normalizedGallery.imageUrl,
    images:
      normalizedGallery.images.length > 0
        ? normalizedGallery.images
        : undefined,
    practicalInfo:
      input.practicalInfo !== undefined
        ? normalizePracticalInfo(input.practicalInfo)
        : current.practicalInfo,
    status: "published",
    needsReview: true,
    moderationNote: undefined,
    updatedAt: now,
  });

  store.items[idx] = updated;
  await writeNewsStore(store);
  return updated;
}

export async function recordNewsShare(input: {
  newsId: string;
  memberAddress: Address;
}): Promise<{
  item: NewsItem | null;
  newlyCredited: boolean;
  subIrcDelta: number;
}> {
  const store = await readNewsStore();
  const idx = store.items.findIndex((i) => i.id === input.newsId);
  if (idx === -1) return { item: null, newlyCredited: false, subIrcDelta: 0 };

  const current = applyServerEditorialScoring(store.items[idx]);
  if (current.status !== "published") {
    return { item: null, newlyCredited: false, subIrcDelta: 0 };
  }

  const normalized = input.memberAddress.toLowerCase();
  const sharedBy = Array.isArray(current.sharedBy) ? current.sharedBy : [];
  const alreadyShared = sharedBy.some((a) => a.toLowerCase() === normalized);

  if (alreadyShared) {
    return { item: current, newlyCredited: false, subIrcDelta: 0 };
  }

  const prevSubIrc = current.newsIrcScore ?? 0;
  const updated = applyServerEditorialScoring({
    ...current,
    shareCount: (current.shareCount ?? 0) + 1,
    sharedBy: [...sharedBy, normalized],
    updatedAt: new Date().toISOString(),
  });
  const subIrcDelta = Math.max(
    0,
    Math.round(((updated.newsIrcScore ?? 0) - prevSubIrc) * 10) / 10,
  );

  store.items[idx] = updated;
  await writeNewsStore(store);
  return { item: updated, newlyCredited: true, subIrcDelta };
}

export async function recordNewsScan(input: {
  newsId: string;
  memberAddress: Address;
  txHash?: string;
}): Promise<{
  item: NewsItem | null;
  newlyCredited: boolean;
  subIrcDelta: number;
}> {
  const store = await readNewsStore();
  const idx = store.items.findIndex((i) => i.id === input.newsId);
  if (idx === -1) return { item: null, newlyCredited: false, subIrcDelta: 0 };

  const current = applyServerEditorialScoring(store.items[idx]);
  if (current.status !== "published") {
    return { item: null, newlyCredited: false, subIrcDelta: 0 };
  }

  const normalized = input.memberAddress.toLowerCase();
  const scannedBy = Array.isArray(current.scannedBy) ? current.scannedBy : [];
  const txHashes = Array.isArray(current.scanTxHashes)
    ? current.scanTxHashes
    : [];

  const alreadyScanned = scannedBy.some((a) => a.toLowerCase() === normalized);
  if (alreadyScanned) {
    return { item: current, newlyCredited: false, subIrcDelta: 0 };
  }

  const prevSubIrc = current.newsIrcScore ?? 0;
  const nextTxHashes =
    input.txHash && !txHashes.includes(input.txHash)
      ? [...txHashes, input.txHash]
      : txHashes;

  const updated = applyServerEditorialScoring({
    ...current,
    scanCount: (current.scanCount ?? 0) + 1,
    scannedBy: [...scannedBy, normalized],
    scanTxHashes: nextTxHashes,
    updatedAt: new Date().toISOString(),
  });
  const subIrcDelta = Math.max(
    0,
    Math.round(((updated.newsIrcScore ?? 0) - prevSubIrc) * 10) / 10,
  );

  store.items[idx] = updated;
  await writeNewsStore(store);
  return { item: updated, newlyCredited: true, subIrcDelta };
}

export async function attachNewsEditorialAnchor(input: {
  id: string;
  contentHash?: string;
  anchorTxHash?: string;
  lastSyncTxHash?: string;
}): Promise<NewsItem | null> {
  const store = await readNewsStore();
  const idx = store.items.findIndex((i) => i.id === input.id);
  if (idx === -1) return null;

  const updated: NewsItem = {
    ...store.items[idx],
    contentHash: input.contentHash ?? store.items[idx].contentHash,
    editorialAnchoredOnChain:
      Boolean(input.anchorTxHash) ||
      Boolean(store.items[idx].editorialAnchoredOnChain),
    editorialAnchorTxHash:
      input.anchorTxHash ?? store.items[idx].editorialAnchorTxHash,
    editorialLastSyncTxHash:
      input.lastSyncTxHash ??
      input.anchorTxHash ??
      store.items[idx].editorialLastSyncTxHash,
    onChainRecorded:
      Boolean(store.items[idx].onChainRecorded) ||
      Boolean(input.anchorTxHash),
    onChainTxHash:
      store.items[idx].onChainTxHash ?? input.anchorTxHash,
  };
  store.items[idx] = updated;
  await writeNewsStore(store);
  return updated;
}
