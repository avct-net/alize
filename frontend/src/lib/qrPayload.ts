import { isAddress, zeroAddress, type Address } from "viem";

export type CulturalActionKind =
  | "EXHIBITION_VISIT"
  | "PRESS_ARTICLE"
  | "CONFERENCE"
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
  url?: string;
}

export interface ParsedQrScan {
  raw: string;
  kind: "cultural_action" | "membership_card" | "url" | "text";
  action?: CulturalActionQrPayload;
  cardInfo?: {
    cardId: string;
    member: string;
    memberType?: string;
    geo?: string;
  };
  url?: string;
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
  url: "https://alizechain.org/articles/art-contemporain-occitanie",
};

/**
 * Parses a scanned QR string into a structured Alize cultural action,
 * membership card, URL, or raw text payload.
 */
export function parseScannedQr(raw: string): ParsedQrScan {
  const trimmed = raw.trim();

  // 1. JSON payload (Alize cultural-action or membership-card)
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (
        parsed.protocol === "alize-chain" &&
        parsed.type === "cultural-action"
      ) {
        const venueRaw =
          typeof parsed.venue === "string" && isAddress(parsed.venue)
            ? (parsed.venue as Address)
            : zeroAddress;
        const loc = (parsed.location ?? {}) as Record<string, unknown>;
        const rawKind = String(parsed.actionKind || "OTHER");
        const actionKind: CulturalActionKind =
          rawKind === "EXHIBITION_VISIT" ||
          rawKind === "PRESS_ARTICLE" ||
          rawKind === "CONFERENCE"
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
              countryCode: String(loc.countryCode || "FR").toUpperCase(),
              subdivisionCode: String(loc.subdivisionCode || "30").toUpperCase(),
            },
            url: typeof parsed.url === "string" ? parsed.url : undefined,
          },
        };
      }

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
              countryCode: (
                url.searchParams.get("country") || "FR"
              ).toUpperCase(),
              subdivisionCode: (
                url.searchParams.get("dept") || "30"
              ).toUpperCase(),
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
