import type { Address } from "viem";
import { zeroAddress } from "viem";
import type { CulturalActionKind, CulturalActionQrPayload } from "./qrPayload";

export type CampaignStatusLabel = "FUNDING" | "ACTIVE" | "CLOSED";
export type CampaignCadenceLabel = "GENESIS" | "SEMI_ANNUAL" | "ANNUAL";

export interface CampaignSeriesSnapshot {
  seriesId: number;
  campaignId: number;
  active: boolean;
  minEur: number;
  maxEur: number;
  maxSupply: number;
  mintedCount: number;
  metadataURI: string;
}

export interface CampaignSplitSnapshot {
  campaignShareBps: number;
  foundationShareBps: number;
  stakingShareBps: number;
}

export interface ActiveCampaignData {
  onChain: boolean;
  campaignId: number;
  status: CampaignStatusLabel;
  cadence: CampaignCadenceLabel;
  openForCoupons: boolean;
  startAt: number;
  endAt: number; // 0 => active until Phase 2 DAO
  tracksCommunityGoal: boolean;
  tracksDaoThresholdGoal: boolean;
  eurTarget: number;
  eurRaised: number;
  eurCampaignBudget: number;
  eurFoundationShare: number;
  eurStabilityReserve: number;
  eurDisbursed: number;
  alzeStakedTotal: number;
  alzeUsageBudget: number;
  alzeUsageDisbursed: number;
  ircScore: number; // 0..100
  iceScore: number; // 0..100
  metrics: {
    distinctCouponBuyers: number;
    couponsSold: number;
    activatedMembersCount: number;
    convertedReferralsCount: number;
    daoReadyStructuresCount: number;
    educationActionsCount: number;
    educationHostingCount: number;
  };
  split: CampaignSplitSnapshot;
  series: CampaignSeriesSnapshot[];
  metadataURI: string;
}

export interface CampaignHighlightCard {
  id: string;
  kind: "coupon_series" | "campaign_action";
  serviceId?: number;
  actionKind?: CulturalActionKind;
  titleFr: string;
  titleEn: string;
  subtitleFr: string;
  subtitleEn: string;
  metaFr: string;
  metaEn: string;
  descriptionFr: string;
  descriptionEn: string;
  metricDisplay: string;
  imageUrl: string;
  qrPayload: string;
}

/**
 * Builds the 4 cards displayed in the Home horizontal strip ("Campagne en cours")
 * and reused in Ecosystem > Campagne, matching the on-chain Genesis Campaign #1 setup
 * (Series #1 Soutien libre + ActionValidator services #10, #11, #12).
 */
export function buildCampaignHighlightCards(
  data: ActiveCampaignData,
  location: {
    countryCode: string;
    regionCode?: string;
    departmentCode: string;
  },
): CampaignHighlightCard[] {
  const series1 = data.series[0];
  const countryCode = (location.countryCode || "FR").toUpperCase();
  const subdivisionCode = (location.departmentCode || "30").toUpperCase();
  const regionCode = location.regionCode || undefined;

  const makeActionQr = (params: {
    serviceId: number;
    actionKind: CulturalActionKind;
    title: string;
    venueName: string;
    venue?: Address;
  }): string => {
    const payload: CulturalActionQrPayload = {
      protocol: "alize-chain",
      type: "cultural-action",
      serviceId: params.serviceId,
      actionKind: params.actionKind,
      title: params.title,
      venueName: params.venueName,
      venue: params.venue ?? zeroAddress,
      location: {
        countryCode,
        regionCode,
        subdivisionCode,
      },
    };
    return JSON.stringify(payload);
  };

  const couponQr = JSON.stringify({
    protocol: "alize-chain",
    type: "campaign-coupon-series",
    campaignId: data.campaignId,
    seriesId: series1?.seriesId ?? 1,
    minEur: series1?.minEur ?? 5,
    maxEur: series1?.maxEur ?? 5000,
    split: `${data.split.campaignShareBps / 100}/${data.split.foundationShareBps / 100}/${data.split.stakingShareBps / 100}`,
  });

  return [
    {
      id: `campaign-${data.campaignId}-series-1`,
      kind: "coupon_series",
      titleFr: "Bon de soutien — Campagne #1",
      titleEn: "Support coupon — Campaign #1",
      subtitleFr: "Soutien libre • 5 € à 5 000 €",
      subtitleEn: "Open support • €5 to €5,000",
      metaFr: `${data.split.campaignShareBps / 100}% campagne • ${data.split.stakingShareBps / 100}% staké 321j`,
      metaEn: `${data.split.campaignShareBps / 100}% campaign • ${data.split.stakingShareBps / 100}% staked 321d`,
      descriptionFr:
        "Alimentez l'enveloppe budgétaire de la Campagne #1 (80 % EUR dédiés aux actions, 10 % Fondation, 10 % stabilité ALZE verrouillé 321 jours au profit d'un des 8 profils culturels ou de la réserve collective).",
      descriptionEn:
        "Fund Campaign #1's budget envelope (80% EUR for actions, 10% Foundation, 10% ALZE stability locked 321 days for any of the 8 cultural profiles or the collective reserve).",
      metricDisplay:
        data.eurRaised > 0
          ? `${Math.round(data.eurRaised)} €`
          : `${series1?.minEur ?? 5} €+`,
      imageUrl: "/venues/cacn-2.jpg",
      qrPayload: couponQr,
    },
    {
      id: `campaign-${data.campaignId}-service-10`,
      kind: "campaign_action",
      serviceId: 10,
      actionKind: "WORKSHOP",
      titleFr: "Atelier sensibilisation Web3",
      titleEn: "Web3 awareness workshop",
      subtitleFr: "Campagne #1 • Formation communauté",
      subtitleEn: "Campaign #1 • Community training",
      metaFr: "Service #10 • +2 ALZE • +IRC/ICE",
      metaEn: "Service #10 • +2 ALZE • +IRC/ICE",
      descriptionFr:
        "Participez ou animez un atelier d'initiation Web3 & gouvernance culturelle. Scannez ce QR Code pour valider votre présence on-chain sur ActionValidator (#10).",
      descriptionEn:
        "Join or host a Web3 & cultural governance introductory workshop. Scan this QR code to validate attendance on-chain via ActionValidator (#10).",
      metricDisplay:
        data.ircScore > 0 ? data.ircScore.toFixed(1) : "+2 ALZE",
      imageUrl: "/venues/adc-1.jpg",
      qrPayload: makeActionQr({
        serviceId: 10,
        actionKind: "WORKSHOP",
        title: "Atelier sensibilisation Web3 — Campagne #1",
        venueName: "Campagne Alize #1",
      }),
    },
    {
      id: `campaign-${data.campaignId}-service-11`,
      kind: "campaign_action",
      serviceId: 11,
      actionKind: "CONFERENCE",
      titleFr: "Conférence — Enjeux DAO & IRC",
      titleEn: "Conference — DAO & IRC stakes",
      subtitleFr: "Campagne #1 • Seuils DAO Phase 2",
      subtitleEn: "Campaign #1 • Phase 2 DAO thresholds",
      metaFr: "Service #11 • +2 ALZE • +IRC/ICE",
      metaEn: "Service #11 • +2 ALZE • +IRC/ICE",
      descriptionFr:
        "Rencontre publique dédiée au développement de la communauté et à l'atteinte des seuils de staking DAO des lieux, artist-run spaces, réseaux et institutions (#11).",
      descriptionEn:
        "Public conference focused on community growth and reaching Phase 2 DAO staking thresholds for venues, artist-run spaces, networks and institutions (#11).",
      metricDisplay:
        data.ircScore > 0 ? data.ircScore.toFixed(1) : "+2 ALZE",
      imageUrl: "/venues/raco-1.jpg",
      qrPayload: makeActionQr({
        serviceId: 11,
        actionKind: "CONFERENCE",
        title: "Conférence — Enjeux DAO & IRC (Campagne #1)",
        venueName: "Campagne Alize #1",
      }),
    },
    {
      id: `campaign-${data.campaignId}-service-12`,
      kind: "campaign_action",
      serviceId: 12,
      actionKind: "CAMPAIGN_GAME",
      titleFr: "Jeu pédagogique Web3 Alize",
      titleEn: "Alize Web3 educational game",
      subtitleFr: "Campagne #1 • Médiation ludique",
      subtitleEn: "Campaign #1 • Playful mediation",
      metaFr: "Service #12 • +2 ALZE • +IRC/ICE",
      metaEn: "Service #12 • +2 ALZE • +IRC/ICE",
      descriptionFr:
        "Session de jeu pédagogique conçue pour sensibiliser des publics éloignés du Web3 à la résilience culturelle et aux mécanismes coopératifs d'Alize Chain (#12).",
      descriptionEn:
        "Educational game session designed to introduce non-Web3 audiences to cultural resilience and Alize Chain's cooperative mechanisms (#12).",
      metricDisplay:
        data.iceScore > 0 ? data.iceScore.toFixed(1) : "+2 ALZE",
      imageUrl: "/venues/actor-garonne.jpg",
      qrPayload: makeActionQr({
        serviceId: 12,
        actionKind: "CAMPAIGN_GAME",
        title: "Jeu pédagogique Web3 — Campagne #1",
        venueName: "Campagne Alize #1",
      }),
    },
  ];
}
