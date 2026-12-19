import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BPS_DENOMINATOR,
  computeNewsSubIrc,
  computeNewsVisibilityScore,
  DEFAULT_EDITORIAL_SCORING_CONFIG,
  evaluateEditorialQuality,
  sortNewsByMode,
  type EditorialScoringConfig,
} from "../src/lib/editorialScoring.ts";

describe("Lot 1 — Isolated Editorial Scoring, Latent Multiplier & News Sub-IRC", () => {
  it("enforces strict anti-editorial-farming invariant: 0 usage => 0.0 sub-IRC even at 100% editorial quality", () => {
    const perfectEditorial = evaluateEditorialQuality({
      summary:
        "Exposition monographique dédiée aux matières minérales du Gard avec médiation et éditions locales.",
      content: "A".repeat(320),
      images: [
        { url: "/venues/cacn-1.jpg" },
        { url: "/venues/cacn-2.jpg" },
      ],
      startDate: "2026-12-12",
      endDate: "2027-02-28",
      practicalInfo: {
        venueAddress: "25 rue Saint-Rémy, 30000 Nîmes",
        openingHours: "Mar–Dim 11h–18h",
      },
      needsReview: false,
      status: "published",
    });

    assert.equal(perfectEditorial.qualityBps, BPS_DENOMINATOR);
    assert.equal(perfectEditorial.qualityPercent, 100);
    assert.equal(perfectEditorial.multiplierBps, 12_500);
    assert.equal(perfectEditorial.multiplier, 1.25);

    const zeroUsageSubIrc = computeNewsSubIrc({
      scanCount: 0,
      shareCount: 0,
      editorial: perfectEditorial,
      status: "published",
    });

    assert.equal(zeroUsageSubIrc.newsIrcScore, 0);
    assert.equal(zeroUsageSubIrc.editorialBonusPoints, 0);
    assert.equal(zeroUsageSubIrc.multiplier, 1.25);
  });

  it("activates the latent editorial multiplier on verified scans & shares and outperforms bare news", () => {
    const bareEditorial = evaluateEditorialQuality({
      summary: "Exposition courte.",
      startDate: "2026-12-12",
      needsReview: true,
      status: "published",
    });
    const richEditorial = evaluateEditorialQuality({
      summary:
        "Exposition collective complète présentant six artistes plasticiens et un cycle de rencontres publiques.",
      content: "B".repeat(450),
      images: [
        { url: "/venues/adc-1.jpg" },
        { url: "/venues/adc-2.jpg" },
      ],
      startDate: "2026-12-12",
      endDate: "2027-01-30",
      practicalInfo: { admission: "Entrée libre" },
      needsReview: false,
      status: "published",
    });

    assert.equal(bareEditorial.multiplier, 1.0);
    assert.equal(richEditorial.multiplier, 1.25);

    const bareSubIrc = computeNewsSubIrc({
      scanCount: 4,
      shareCount: 5,
      editorial: bareEditorial,
    });
    const richSubIrc = computeNewsSubIrc({
      scanCount: 4,
      shareCount: 5,
      editorial: richEditorial,
    });

    assert.ok(bareSubIrc.newsIrcScore > 0);
    assert.ok(richSubIrc.newsIrcScore > bareSubIrc.newsIrcScore);
    assert.ok(richSubIrc.editorialBonusPoints > 0);
    assert.equal(bareSubIrc.editorialBonusPoints, 0);
  });

  it("neutralizes multiplier and sub-IRC when news is on_hold or disabled", () => {
    const heldEditorial = evaluateEditorialQuality({
      summary: "Description complète de plus de quatre-vingts caractères pour tester la modération.",
      content: "C".repeat(300),
      images: [{ url: "/venues/cacn-1.jpg" }, { url: "/venues/cacn-2.jpg" }],
      startDate: "2026-12-12",
      endDate: "2027-01-30",
      status: "on_hold",
    });
    assert.equal(heldEditorial.multiplierBps, 0);

    const heldSubIrc = computeNewsSubIrc({
      scanCount: 10,
      shareCount: 12,
      editorial: heldEditorial,
      status: "on_hold",
    });
    assert.equal(heldSubIrc.newsIrcScore, 0);
  });

  it("rewards emerging venues with great editorial work in default visibility ranking (solves cold start)", () => {
    const now = new Date("2026-12-17T12:00:00.000Z");
    const geoPref = { countryCode: "FR", regionCode: "76", departmentCode: "30" };

    // Small emerging venue: lower structure IRC (55), 0 scans yet, but fresh & 100% editorial quality
    const emergingVis = computeNewsVisibilityScore(
      {
        editorialQualityPercent: 95,
        newsIrcScore: 0,
        authorIrcScore: 55,
        startDate: "2026-12-16",
        endDate: "2027-01-25",
        createdAt: "2026-12-16T10:00:00.000Z",
        countryCode: "FR",
        regionCode: "76",
        departmentCode: "30",
      },
      geoPref,
      DEFAULT_EDITORIAL_SCORING_CONFIG,
      now,
    );

    // Big structure with high IRC (92), but bare & past event
    const staleBigVis = computeNewsVisibilityScore(
      {
        editorialQualityPercent: 20,
        newsIrcScore: 15,
        authorIrcScore: 92,
        startDate: "2026-11-01",
        endDate: "2026-11-15",
        createdAt: "2026-10-25T10:00:00.000Z",
        countryCode: "FR",
        regionCode: "76",
        departmentCode: "30",
      },
      geoPref,
      DEFAULT_EDITORIAL_SCORING_CONFIG,
      now,
    );

    assert.ok(
      emergingVis.visibilityScore > staleBigVis.visibilityScore,
      `Expected emerging (${emergingVis.visibilityScore}) > stale big (${staleBigVis.visibilityScore})`,
    );

    const sorted = sortNewsByMode(
      [
        {
          id: "stale-big",
          visibilityScore: staleBigVis.visibilityScore,
          newsIrcScore: 15,
          authorIrcScore: 92,
          startDate: "2026-11-01",
          endDate: "2026-11-15",
          createdAt: "2026-10-25T10:00:00.000Z",
        },
        {
          id: "emerging-rich",
          visibilityScore: emergingVis.visibilityScore,
          newsIrcScore: 0,
          authorIrcScore: 55,
          startDate: "2026-12-16",
          endDate: "2027-01-25",
          createdAt: "2026-12-16T10:00:00.000Z",
        },
      ],
      "relevance",
      now,
    );

    assert.equal(sorted[0].id, "emerging-rich");
  });

  it("supports DAO-governable config overrides in BPS", () => {
    const daoV2Config: EditorialScoringConfig = {
      ...DEFAULT_EDITORIAL_SCORING_CONFIG,
      configVersion: 2,
      maxBonusMultiplierBps: 1_500, // DAO votes to lower max bonus to 1.15x
    };

    const evalV2 = evaluateEditorialQuality(
      {
        summary: "D".repeat(120),
        content: "E".repeat(400),
        images: [{ url: "/venues/raco-1.jpg" }, { url: "/venues/raco-2.jpg" }],
        startDate: "2026-12-12",
        endDate: "2027-02-01",
        practicalInfo: { admission: "Gratuit" },
        needsReview: false,
      },
      daoV2Config,
    );

    assert.equal(evalV2.configVersion, 2);
    assert.equal(evalV2.multiplierBps, 11_500);
    assert.equal(evalV2.multiplier, 1.15);
  });
});
