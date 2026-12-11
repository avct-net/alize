import { NextResponse } from "next/server";
import { createPublicClient, formatUnits, http } from "viem";
import type {
  ActiveCampaignData,
  CampaignCadenceLabel,
  CampaignStatusLabel,
} from "@/lib/campaignTypes";
import {
  CAMPAIGN_MANAGER_ABI,
  CONTRACT_ADDRESSES,
  SUPPORT_COUPON_ABI,
} from "@/lib/contracts";

export const dynamic = "force-dynamic";

const FALLBACK_CAMPAIGN: ActiveCampaignData = {
  onChain: false,
  campaignId: 1,
  status: "ACTIVE",
  cadence: "GENESIS",
  openForCoupons: true,
  startAt: Math.floor(Date.now() / 1000),
  endAt: 0,
  tracksCommunityGoal: true,
  tracksDaoThresholdGoal: true,
  eurTarget: 0,
  eurRaised: 0,
  eurCampaignBudget: 0,
  eurFoundationShare: 0,
  eurStabilityReserve: 0,
  eurDisbursed: 0,
  alzeStakedTotal: 0,
  alzeUsageBudget: 250_000,
  alzeUsageDisbursed: 0,
  ircScore: 50.0,
  iceScore: 50.0,
  metrics: {
    distinctCouponBuyers: 0,
    couponsSold: 0,
    activatedMembersCount: 0,
    convertedReferralsCount: 0,
    daoReadyStructuresCount: 0,
    educationActionsCount: 0,
    educationHostingCount: 0,
  },
  split: {
    campaignShareBps: 8000,
    foundationShareBps: 1000,
    stakingShareBps: 1000,
  },
  series: [
    {
      seriesId: 1,
      campaignId: 1,
      active: true,
      minEur: 5,
      maxEur: 5000,
      maxSupply: 0,
      mintedCount: 0,
      metadataURI: "https://alize.network/api/metadata/coupons/series-1.json",
    },
  ],
  metadataURI: "https://alize.network/api/metadata/campaigns/1.json",
};

function mapStatus(code: number): CampaignStatusLabel {
  if (code === 1) return "FUNDING";
  if (code === 2) return "ACTIVE";
  return "CLOSED";
}

function mapCadence(code: number): CampaignCadenceLabel {
  if (code === 0) return "GENESIS";
  if (code === 1) return "SEMI_ANNUAL";
  return "ANNUAL";
}

function toNumber18(val: bigint): number {
  const n = Number(formatUnits(val, 18));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export async function GET() {
  const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL?.trim();
  if (!rpcUrl) {
    return NextResponse.json({ campaign: FALLBACK_CAMPAIGN });
  }

  try {
    const client = createPublicClient({
      transport: http(rpcUrl, { timeout: 3000 }),
    });

    const activeIdRaw = await client.readContract({
      address: CONTRACT_ADDRESSES.CampaignManager,
      abi: CAMPAIGN_MANAGER_ABI,
      functionName: "activeCampaignId",
    });

    const campaignId = activeIdRaw > 0n ? activeIdRaw : 1n;

    const [
      campaign,
      metrics,
      ircRaw,
      iceRaw,
      openForCoupons,
      split,
      series1Result,
    ] = await Promise.all([
      client.readContract({
        address: CONTRACT_ADDRESSES.CampaignManager,
        abi: CAMPAIGN_MANAGER_ABI,
        functionName: "getCampaign",
        args: [campaignId],
      }),
      client.readContract({
        address: CONTRACT_ADDRESSES.CampaignManager,
        abi: CAMPAIGN_MANAGER_ABI,
        functionName: "getCampaignMetrics",
        args: [campaignId],
      }),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.CampaignManager,
          abi: CAMPAIGN_MANAGER_ABI,
          functionName: "getCampaignIrcScore",
          args: [campaignId],
        })
        .catch(() => 5000n),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.CampaignManager,
          abi: CAMPAIGN_MANAGER_ABI,
          functionName: "getCampaignIceScore",
          args: [campaignId],
        })
        .catch(() => 5000n),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.CampaignManager,
          abi: CAMPAIGN_MANAGER_ABI,
          functionName: "isOpenForCoupons",
          args: [campaignId],
        })
        .catch(() => true),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.SupportCoupon,
          abi: SUPPORT_COUPON_ABI,
          functionName: "campaignSplitConfig",
        })
        .catch(() => ({
          campaignShareBps: 8000,
          foundationShareBps: 1000,
          stakingShareBps: 1000,
        })),
      client
        .readContract({
          address: CONTRACT_ADDRESSES.SupportCoupon,
          abi: SUPPORT_COUPON_ABI,
          functionName: "getCouponSeries",
          args: [1n],
        })
        .catch(() => null),
    ]);

    const series = series1Result
      ? [
          {
            seriesId: Number(series1Result.seriesId),
            campaignId: Number(series1Result.campaignId),
            active: Boolean(series1Result.active),
            minEur: toNumber18(series1Result.minEur),
            maxEur: toNumber18(series1Result.maxEur),
            maxSupply: Number(series1Result.maxSupply),
            mintedCount: Number(series1Result.mintedCount),
            metadataURI: series1Result.metadataURI,
          },
        ]
      : FALLBACK_CAMPAIGN.series;

    const payload: ActiveCampaignData = {
      onChain: true,
      campaignId: Number(campaign.id),
      status: mapStatus(Number(campaign.status)),
      cadence: mapCadence(Number(campaign.cadence)),
      openForCoupons: Boolean(openForCoupons),
      startAt: Number(campaign.startAt),
      endAt: Number(campaign.endAt),
      tracksCommunityGoal: Boolean(campaign.tracksCommunityGoal),
      tracksDaoThresholdGoal: Boolean(campaign.tracksDaoThresholdGoal),
      eurTarget: toNumber18(campaign.eurTarget),
      eurRaised: toNumber18(campaign.eurRaised),
      eurCampaignBudget: toNumber18(campaign.eurCampaignBudget),
      eurFoundationShare: toNumber18(campaign.eurFoundationShare),
      eurStabilityReserve: toNumber18(campaign.eurStabilityReserve),
      eurDisbursed: toNumber18(campaign.eurDisbursed),
      alzeStakedTotal: toNumber18(campaign.alzeStakedTotal),
      alzeUsageBudget: toNumber18(campaign.alzeUsageBudget),
      alzeUsageDisbursed: toNumber18(campaign.alzeUsageDisbursed),
      ircScore: Math.round((Number(ircRaw) / 100) * 10) / 10,
      iceScore: Math.round((Number(iceRaw) / 100) * 10) / 10,
      metrics: {
        distinctCouponBuyers: Number(metrics.distinctCouponBuyers),
        couponsSold: Number(metrics.couponsSold),
        activatedMembersCount: Number(metrics.activatedMembersCount),
        convertedReferralsCount: Number(metrics.convertedReferralsCount),
        daoReadyStructuresCount: Number(metrics.daoReadyStructuresCount),
        educationActionsCount: Number(metrics.educationActionsCount),
        educationHostingCount: Number(metrics.educationHostingCount),
      },
      split: {
        campaignShareBps: Number(split.campaignShareBps),
        foundationShareBps: Number(split.foundationShareBps),
        stakingShareBps: Number(split.stakingShareBps),
      },
      series,
      metadataURI: campaign.metadataURI,
    };

    return NextResponse.json({ campaign: payload });
  } catch (error) {
    console.error("GET /api/campaign error:", error);
    return NextResponse.json({ campaign: FALLBACK_CAMPAIGN });
  }
}
