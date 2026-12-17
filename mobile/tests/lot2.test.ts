import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCampaignHighlightCards,
  type ActiveCampaignData,
} from "../src/lib/campaignTypes.ts";
import {
  computeNewsGeoScopeCounts,
  evaluateNewsQuality,
  filterAndSortNews,
  formatNewsShortDate,
  type NewsItem,
} from "../src/lib/newsTypes.ts";
import { MemberTypeId } from "../src/lib/memberTypes.ts";

describe("Lot 2 — News quality & date formatting", () => {
  it("computes IRC quality delta between 1.0 and 2.0", () => {
    const minimal = evaluateNewsQuality({
      summary: "Court descriptif de l'exposition.",
      startDate: "2026-12-15",
    });
    assert.equal(minimal.ircDelta, 1.0);
    assert.deepEqual(minimal.checks, {
      hasImage: false,
      wellCalibratedSummary: false,
      hasDateRange: false,
    });

    const full = evaluateNewsQuality({
      summary:
        "Exposition monographique dédiée aux pratiques contemporaines en Occitanie, vernissage vendredi soir à 18h30 avec visite commentée.",
      imageUrl: "/api/uploads/news/demo.jpg",
      startDate: "2026-12-15",
      endDate: "2027-01-20",
    });
    assert.equal(full.ircDelta, 2.0);
    assert.deepEqual(full.checks, {
      hasImage: true,
      wellCalibratedSummary: true,
      hasDateRange: true,
    });
  });

  it("formats short dates for FR and EN locales", () => {
    assert.equal(formatNewsShortDate("2026-12-15", "fr"), "15/12/2026");
    assert.equal(formatNewsShortDate("2026-12-15", "en"), "12/15/2026");
  });

  it("computes territorial counts (dept / region / country) and sorts strictly by IRC descending", () => {
    const base: Omit<
      NewsItem,
      "id" | "departmentCode" | "regionCode" | "countryCode" | "authorIrcScore" | "newsType"
    > = {
      title: "Actu",
      startDate: "2026-12-15",
      summary: "Descriptif culturel.",
      authorAddress: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      authorName: "CACN",
      authorMemberType: MemberTypeId.EXHIBITION_VENUE,
      locationLabel: "Nîmes (30)",
      status: "published",
      needsReview: false,
      shareCount: 0,
      sharedBy: [],
      createdAt: "2026-12-10T10:00:00.000Z",
      updatedAt: "2026-12-10T10:00:00.000Z",
    };

    const items: NewsItem[] = [
      {
        ...base,
        id: "n-paris",
        newsType: "exhibition",
        countryCode: "FR",
        regionCode: "11",
        departmentCode: "75",
        authorIrcScore: 92.4,
      },
      {
        ...base,
        id: "n-herault",
        newsType: "exhibition",
        countryCode: "FR",
        regionCode: "76",
        departmentCode: "34",
        authorIrcScore: 81.2,
      },
      {
        ...base,
        id: "n-gard",
        newsType: "workshop",
        countryCode: "FR",
        regionCode: "76",
        departmentCode: "30",
        authorIrcScore: 95.8,
      },
    ];

    const geo = { countryCode: "FR", regionCode: "76", departmentCode: "30" };

    const allCounts = computeNewsGeoScopeCounts(items, "all", geo);
    assert.deepEqual(allCounts, { dept: 1, region: 2, country: 3 });

    // For exhibitions only, Gard (dept 30) has 0 items -> disabled chip
    const expoCounts = computeNewsGeoScopeCounts(items, "exhibition", geo);
    assert.deepEqual(expoCounts, { dept: 0, region: 1, country: 2 });

    // Country view sorted strictly by IRC highest -> lowest
    const sorted = filterAndSortNews(items, "all", "country", geo);
    assert.deepEqual(
      sorted.map((i) => i.id),
      ["n-gard", "n-paris", "n-herault"],
    );
  });
});

describe("Lot 2 — Active Campaign highlight cards", () => {
  it("builds 4 Genesis Campaign #1 cards (Series #1 + Services #10, #11, #12)", () => {
    const sampleCampaign: ActiveCampaignData = {
      onChain: true,
      campaignId: 1,
      status: "ACTIVE",
      cadence: "GENESIS",
      openForCoupons: true,
      startAt: 1700000000,
      endAt: 0,
      tracksCommunityGoal: true,
      tracksDaoThresholdGoal: true,
      eurTarget: 0,
      eurRaised: 420,
      eurCampaignBudget: 336,
      eurFoundationShare: 42,
      eurStabilityReserve: 42,
      eurDisbursed: 0,
      alzeStakedTotal: 168,
      alzeUsageBudget: 250000,
      alzeUsageDisbursed: 0,
      ircScore: 62.5,
      iceScore: 58.0,
      metrics: {
        distinctCouponBuyers: 5,
        couponsSold: 6,
        activatedMembersCount: 12,
        convertedReferralsCount: 4,
        daoReadyStructuresCount: 2,
        educationActionsCount: 8,
        educationHostingCount: 3,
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
          mintedCount: 6,
          metadataURI: "https://alize.network/api/metadata/coupons/series-1.json",
        },
      ],
      metadataURI: "https://alize.network/api/metadata/campaigns/1.json",
    };

    const cards = buildCampaignHighlightCards(sampleCampaign, {
      countryCode: "FR",
      regionCode: "76",
      departmentCode: "30",
    });

    assert.equal(cards.length, 4);
    assert.equal(cards[0].kind, "coupon_series");
    assert.equal(cards[0].metricDisplay, "420 €");
    assert.deepEqual(
      cards.slice(1).map((c) => c.serviceId),
      [10, 11, 12],
    );
    const parsedAction = JSON.parse(cards[1].qrPayload) as {
      protocol: string;
      type: string;
      serviceId: number;
      location: { countryCode: string; subdivisionCode: string };
    };
    assert.equal(parsedAction.protocol, "alize-chain");
    assert.equal(parsedAction.type, "cultural-action");
    assert.equal(parsedAction.serviceId, 10);
    assert.equal(parsedAction.location.countryCode, "FR");
    assert.equal(parsedAction.location.subdivisionCode, "30");
  });
});
