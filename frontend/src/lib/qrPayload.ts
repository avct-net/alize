import { isAddress, zeroAddress, type Address, type Hex } from "viem";
import { resolveRegionCode } from "./geo";
import type { NewsItem, NewsType } from "./newsTypes";

export type CulturalActionKind =
  | "EXHIBITION_VISIT"
  | "PRESS_ARTICLE"
  | "CONFERENCE"
  | "WORKSHOP"
  | "CAMPAIGN_GAME"
  | "NEWS_SHARE"
  | "NEWS_PUBLISH"
  | "OTHER";

export interface CulturalActionQrPayload {
  protocol: "alize-chain";
  type: "cultural-action";
  serviceId: number;
  actionKind: CulturalActionKind;
  title: string;
  venueName: string;
  venue: Address;
  location: {
    countryCode: string;
    regionCode?: string;
    subdivisionCode: string;
  };
  newsId?: string;
  url?: string;
}

export interface SignedActionRequestQrPayload {
  protocol: "alize-chain";
  type: "action-request-eip712";
  request: {
    member: Address;
    cardId: string;
    serviceId: string;
    venue: Address;
    location: {
      countryCode: Hex;
      regionCode: Hex;
      subdivisionCode: Hex;
    };
    nonce: string;
    deadline: string;
  };
  signature: Hex;
  meta?: {
    memberName?: string;
    serviceLabel?: string;
    locationLabel?: string;
  };
}

export interface CampaignCouponSeriesQrPayload {
  protocol: "alize-chain";
  type: "campaign-coupon-series";
  campaignId: number;
  seriesId: number;
  minEur: number;
  maxEur: number;
  split: string;
}

export interface ParsedQrScan {
  raw: string;
  kind:
    | "cultural_action"
    | "signed_action_request"
    | "campaign_coupon_series"
    | "membership_card"
    | "url"
    | "text";
  action?: CulturalActionQrPayload;
  signedRequest?: SignedActionRequestQrPayload;
  couponSeries?: CampaignCouponSeriesQrPayload;
  cardInfo?: {
    cardId: string;
    member: string;
    memberType?: string;
    geo?: string;
  };
  url?: string;
}

/**
 * Official service catalog configured on ActionValidator (deploy.ts).
 */
export const ACTION_SERVICE_OPTIONS: ReadonlyArray<{
  serviceId: number;
  actionKind: CulturalActionKind;
  labelFr: string;
  labelEn: string;
}> = [
  {
    serviceId: 1,
    actionKind: "EXHIBITION_VISIT",
    labelFr: "Exposition / Visite sur site (#1)",
    labelEn: "Exhibition / On-site visit (#1)",
  },
  {
    serviceId: 2,
    actionKind: "PRESS_ARTICLE",
    labelFr: "Article / Presse / Hors-site (#2)",
    labelEn: "Article / Press / Off-site (#2)",
  },
  {
    serviceId: 10,
    actionKind: "WORKSHOP",
    labelFr: "Atelier sensibilisation — Campagne #1 (#10)",
    labelEn: "Awareness workshop — Campaign #1 (#10)",
  },
  {
    serviceId: 11,
    actionKind: "CONFERENCE",
    labelFr: "Conférence — Campagne #1 (#11)",
    labelEn: "Conference — Campaign #1 (#11)",
  },
  {
    serviceId: 12,
    actionKind: "CAMPAIGN_GAME",
    labelFr: "Jeu pédagogique Web3 — Campagne #1 (#12)",
    labelEn: "Web3 educational game — Campaign #1 (#12)",
  },
];

export function mapNewsTypeToAction(newsType: NewsType): {
  serviceId: number;
  actionKind: CulturalActionKind;
} {
  switch (newsType) {
    case "exhibition":
    case "residency_output":
    case "fair":
      return { serviceId: 1, actionKind: "EXHIBITION_VISIT" };
    case "workshop":
      return { serviceId: 10, actionKind: "WORKSHOP" };
    case "conference":
      return { serviceId: 11, actionKind: "CONFERENCE" };
    case "press_article":
    case "network":
    case "other":
    default:
      return { serviceId: 2, actionKind: "PRESS_ARTICLE" };
  }
}

function parseSubdivisionFromLocationLabel(label: string): string {
  const match = /\(([0-9A-Za-z]{2,3})\)\s*$/.exec(label.trim());
  return match ? match[1].toUpperCase() : "30";
}

/**
 * Builds a canonical `cultural-action` QR payload for any published news item
 * so scanning the mini QR or modal QR directly triggers `ActionValidator.validateAction`.
 */
export function buildNewsActionQrPayload(item: NewsItem): string {
  const { serviceId, actionKind } = mapNewsTypeToAction(item.newsType);
  const countryCode = (item.countryCode || "FR").toUpperCase();
  const subdivisionCode = (
    item.departmentCode || parseSubdivisionFromLocationLabel(item.locationLabel)
  ).toUpperCase();
  const regionCode =
    item.regionCode || resolveRegionCode(countryCode, subdivisionCode);

  const payload: CulturalActionQrPayload = {
    protocol: "alize-chain",
    type: "cultural-action",
    serviceId,
    actionKind,
    title: item.title,
    venueName: item.authorName,
    venue: isAddress(item.authorAddress) ? item.authorAddress : zeroAddress,
    location: {
      countryCode,
      regionCode,
      subdivisionCode,
    },
    newsId: item.id,
  };
  return JSON.stringify(payload);
}

export const DEMO_EXHIBITION_QR: CulturalActionQrPayload = {
  protocol: "alize-chain",
  type: "cultural-action",
  serviceId: 1,
  actionKind: "EXHIBITION_VISIT",
  title: "Exposition — Lumières du Vidourle",
  venueName: "Centre d'Art Contemporain de Nîmes (CACN)",
  venue: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
  location: {
    countryCode: "FR",
    regionCode: "76",
    subdivisionCode: "30",
  },
};

export const DEMO_PRESS_ARTICLE_QR: CulturalActionQrPayload = {
  protocol: "alize-chain",
  type: "cultural-action",
  serviceId: 2,
  actionKind: "PRESS_ARTICLE",
  title: "Article — L'art contemporain en Occitanie",
  venueName: "Revue Alizé Critique",
  venue: "0xa0Ee7A142d267C1f36714E4a8F75612F20a79720",
  location: {
    countryCode: "FR",
    regionCode: "76",
    subdivisionCode: "30",
  },
  url: "https://alize.network/articles/art-contemporain-occitanie",
};

function isHexString(value: unknown): value is Hex {
  return typeof value === "string" && /^0x[0-9a-fA-F]+$/.test(value);
}

/**
 * Translates common on-chain ActionValidator / ERC-4337 reverts into readable French messages.
 */
export function formatActionValidatorError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  if (raw.includes("MemberNotActive")) {
    return "Votre profil n'est pas encore actif on-chain (isActive = false). Attendez la validation par la Fondation.";
  }
  if (raw.includes("InvalidCardId")) {
    return "Carte membre SBT introuvable ou invalide on-chain pour cette adresse (ex. compte admin ou profil non inscrit on-chain).";
  }
  if (raw.includes("DeadlineExpired")) {
    return "Ce QR Code dynamique a expiré (délai de 5 min dépassé). Demandez au membre d'en régénérer un.";
  }
  if (raw.includes("NonceAlreadyUsed")) {
    return "Ce QR Code dynamique a déjà été utilisé (nonce consommé).";
  }
  if (raw.includes("InvalidSignature")) {
    return "Signature EIP-712 / ERC-1271 invalide pour ce membre.";
  }
  if (raw.includes("LocationMismatch")) {
    return "La localisation du QR ne correspond pas au territoire enregistré pour ce lieu.";
  }
  if (
    raw.includes("UnsupportedCountry") ||
    raw.includes("UnsupportedSubdivision")
  ) {
    return "Territoire non pris en charge dans MembershipRegistry.";
  }
  if (raw.includes("InsufficientRewardReserve")) {
    return "Réserve de récompenses ALZE d'ActionValidator insuffisante.";
  }
  if (raw.includes("User rejected") || raw.includes("rejected")) {
    return "Signature ou transaction annulée par l'utilisateur.";
  }
  return raw || "Validation on-chain impossible.";
}

/**
 * Parses a scanned QR string into a structured Alize cultural action,
 * signed EIP-712 dynamic request, membership card, URL, or raw text payload.
 */
export function parseScannedQr(raw: string): ParsedQrScan {
  const trimmed = raw.trim();

  // 1. JSON payload
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;

      // 1a. Flux B: Member-signed EIP-712 dynamic AccessRequest
      if (
        parsed.protocol === "alize-chain" &&
        parsed.type === "action-request-eip712" &&
        parsed.request &&
        typeof parsed.request === "object" &&
        isHexString(parsed.signature)
      ) {
        const req = parsed.request as Record<string, unknown>;
        const loc = (req.location ?? {}) as Record<string, unknown>;
        if (
          typeof req.member === "string" &&
          isAddress(req.member) &&
          typeof req.venue === "string" &&
          isAddress(req.venue) &&
          req.cardId !== undefined &&
          req.serviceId !== undefined &&
          req.nonce !== undefined &&
          req.deadline !== undefined &&
          isHexString(loc.countryCode) &&
          isHexString(loc.regionCode) &&
          isHexString(loc.subdivisionCode)
        ) {
          const metaObj =
            parsed.meta && typeof parsed.meta === "object"
              ? (parsed.meta as Record<string, unknown>)
              : undefined;
          return {
            raw: trimmed,
            kind: "signed_action_request",
            signedRequest: {
              protocol: "alize-chain",
              type: "action-request-eip712",
              request: {
                member: req.member as Address,
                cardId: String(req.cardId),
                serviceId: String(req.serviceId),
                venue: req.venue as Address,
                location: {
                  countryCode: loc.countryCode,
                  regionCode: loc.regionCode,
                  subdivisionCode: loc.subdivisionCode,
                },
                nonce: String(req.nonce),
                deadline: String(req.deadline),
              },
              signature: parsed.signature,
              meta: metaObj
                ? {
                    memberName:
                      typeof metaObj.memberName === "string"
                        ? metaObj.memberName
                        : undefined,
                    serviceLabel:
                      typeof metaObj.serviceLabel === "string"
                        ? metaObj.serviceLabel
                        : undefined,
                    locationLabel:
                      typeof metaObj.locationLabel === "string"
                        ? metaObj.locationLabel
                        : undefined,
                  }
                : undefined,
            },
          };
        }
      }

      // 1a-bis. Campaign Support Coupon Series QR
      if (
        (parsed.protocol === "alize-chain" ||
          parsed.protocol === "alizé-chain") &&
        parsed.type === "campaign-coupon-series"
      ) {
        return {
          raw: trimmed,
          kind: "campaign_coupon_series",
          couponSeries: {
            protocol: "alize-chain",
            type: "campaign-coupon-series",
            campaignId: Math.max(1, Number(parsed.campaignId) || 1),
            seriesId: Math.max(1, Number(parsed.seriesId) || 1),
            minEur: Math.max(1, Number(parsed.minEur) || 5),
            maxEur: Math.max(5, Number(parsed.maxEur) || 5000),
            split:
              typeof parsed.split === "string" && parsed.split.trim()
                ? parsed.split.trim()
                : "80/10/10",
          },
        };
      }

      // 1b. Flux A: Venue / exhibition / article / news cultural action QR
      if (
        parsed.protocol === "alize-chain" &&
        parsed.type === "cultural-action"
      ) {
        const venueRaw =
          typeof parsed.venue === "string" && isAddress(parsed.venue)
            ? (parsed.venue as Address)
            : zeroAddress;
        const loc = (parsed.location ?? {}) as Record<string, unknown>;
        const countryCode = String(loc.countryCode || "FR").toUpperCase();
        const subdivisionCode = String(
          loc.subdivisionCode || "30",
        ).toUpperCase();
        const regionCode =
          typeof loc.regionCode === "string" && loc.regionCode.trim()
            ? loc.regionCode.trim().toUpperCase()
            : resolveRegionCode(countryCode, subdivisionCode);

        const rawKind = String(parsed.actionKind || "OTHER");
        const actionKind: CulturalActionKind =
          rawKind === "EXHIBITION_VISIT" ||
          rawKind === "PRESS_ARTICLE" ||
          rawKind === "CONFERENCE" ||
          rawKind === "WORKSHOP" ||
          rawKind === "CAMPAIGN_GAME"
            ? rawKind
            : "OTHER";

        return {
          raw: trimmed,
          kind: "cultural_action",
          action: {
            protocol: "alize-chain",
            type: "cultural-action",
            serviceId: Number(parsed.serviceId) || 1,
            actionKind,
            title: String(parsed.title || "Action culturelle Alize"),
            venueName: String(parsed.venueName || "Partenaire Alize"),
            venue: venueRaw,
            location: {
              countryCode,
              regionCode,
              subdivisionCode,
            },
            newsId:
              typeof parsed.newsId === "string" ? parsed.newsId : undefined,
            url: typeof parsed.url === "string" ? parsed.url : undefined,
          },
        };
      }

      // 1c. Legacy news QR format backward compatibility (`{ kind: "alize_news", ... }`)
      if (parsed.kind === "alize_news") {
        const venueRaw =
          typeof parsed.venue === "string" && isAddress(parsed.venue)
            ? (parsed.venue as Address)
            : zeroAddress;
        return {
          raw: trimmed,
          kind: "cultural_action",
          action: {
            protocol: "alize-chain",
            type: "cultural-action",
            serviceId: 2,
            actionKind: "PRESS_ARTICLE",
            title: String(parsed.title || "Actualité Alize"),
            venueName: String(parsed.venueName || "Partenaire Alize"),
            venue: venueRaw,
            location: {
              countryCode: "FR",
              regionCode: "76",
              subdivisionCode: "30",
            },
            newsId:
              typeof parsed.newsId === "string" ? parsed.newsId : undefined,
          },
        };
      }

      // 1d. Static membership card QR
      if (
        parsed.protocol === "alize-chain" &&
        parsed.type === "membership-card"
      ) {
        return {
          raw: trimmed,
          kind: "membership_card",
          cardInfo: {
            cardId: String(parsed.cardId ?? ""),
            member: String(parsed.member ?? ""),
            memberType:
              typeof parsed.memberType === "string"
                ? parsed.memberType
                : undefined,
            geo: typeof parsed.geo === "string" ? parsed.geo : undefined,
          },
        };
      }
    } catch {
      // Fall through to URL/text detection
    }
  }

  // 2. URL (supports Alize query params e.g. ?serviceId=1&venue=0x...&title=...)
  try {
    const url = new URL(trimmed);
    if (url.protocol === "http:" || url.protocol === "https:") {
      const serviceIdParam = url.searchParams.get("serviceId");
      const titleParam = url.searchParams.get("title");
      const venueParam = url.searchParams.get("venue");
      if (serviceIdParam || titleParam) {
        const countryCode = (
          url.searchParams.get("country") || "FR"
        ).toUpperCase();
        const subdivisionCode = (
          url.searchParams.get("dept") || "30"
        ).toUpperCase();
        return {
          raw: trimmed,
          kind: "cultural_action",
          action: {
            protocol: "alize-chain",
            type: "cultural-action",
            serviceId: Number(serviceIdParam) || 2,
            actionKind:
              url.searchParams.get("kind") === "EXHIBITION_VISIT"
                ? "EXHIBITION_VISIT"
                : "PRESS_ARTICLE",
            title: titleParam || url.hostname,
            venueName: url.searchParams.get("venueName") || url.hostname,
            venue:
              venueParam && isAddress(venueParam)
                ? (venueParam as Address)
                : zeroAddress,
            location: {
              countryCode,
              regionCode: resolveRegionCode(countryCode, subdivisionCode),
              subdivisionCode,
            },
            url: trimmed,
          },
        };
      }

      return {
        raw: trimmed,
        kind: "url",
        url: trimmed,
      };
    }
  } catch {
    // Not a URL
  }

  return {
    raw: trimmed,
    kind: "text",
  };
}
