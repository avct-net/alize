import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEMO_EXHIBITION_QR,
  buildNewsActionQrPayload,
  formatActionValidatorError,
  parseScannedQr,
} from "../src/lib/qrPayload.ts";
import { MemberTypeId } from "../src/lib/memberTypes.ts";

describe("Lot 3 — QR Payload parsing (Flux A, Flux B, Card, URL, Text)", () => {
  it("parses Flux A cultural-action JSON payloads", () => {
    const res = parseScannedQr(JSON.stringify(DEMO_EXHIBITION_QR));
    assert.equal(res.kind, "cultural_action");
    assert.equal(res.action?.serviceId, 1);
    assert.equal(res.action?.actionKind, "EXHIBITION_VISIT");
    assert.equal(res.action?.location.countryCode, "FR");
    assert.equal(res.action?.location.regionCode, "76");
    assert.equal(res.action?.location.subdivisionCode, "30");
  });

  it("parses Flux B signed EIP-712 action-request payloads", () => {
    const fluxB = {
      protocol: "alize-chain",
      type: "action-request-eip712",
      request: {
        member: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
        cardId: "42",
        serviceId: "10",
        venue: "0x0000000000000000000000000000000000000000",
        location: {
          countryCode: "0x4652",
          regionCode: "0x373600",
          subdivisionCode: "0x333000",
        },
        nonce: "1733900000123",
        deadline: "1899999999",
      },
      signature: "0x1234abcd",
      meta: {
        memberName: "Camille Laurent",
        serviceLabel: "Atelier sensibilisation (#10)",
        locationLabel: "FR-30",
      },
    };
    const res = parseScannedQr(JSON.stringify(fluxB));
    assert.equal(res.kind, "signed_action_request");
    assert.equal(res.signedRequest?.request.cardId, "42");
    assert.equal(res.signedRequest?.request.serviceId, "10");
    assert.equal(res.signedRequest?.signature, "0x1234abcd");
    assert.equal(res.signedRequest?.meta?.memberName, "Camille Laurent");
  });

  it("round-trips buildNewsActionQrPayload through parseScannedQr", () => {
    const payload = buildNewsActionQrPayload({
      id: "news-1",
      title: "Vernissage Cévennes",
      newsType: "workshop",
      startDate: "2026-12-20",
      summary: "Atelier de sensibilisation Web3 et résilience culturelle.",
      authorAddress: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      authorName: "CACN",
      authorMemberType: MemberTypeId.EXHIBITION_VENUE,
      locationLabel: "Nîmes (30)",
      countryCode: "FR",
      departmentCode: "30",
      status: "published",
      needsReview: false,
      shareCount: 0,
      sharedBy: [],
      createdAt: "2026-12-11T10:00:00.000Z",
      updatedAt: "2026-12-11T10:00:00.000Z",
    });

    const parsed = parseScannedQr(payload);
    assert.equal(parsed.kind, "cultural_action");
    assert.equal(parsed.action?.serviceId, 10);
    assert.equal(parsed.action?.actionKind, "WORKSHOP");
    assert.equal(parsed.action?.location.regionCode, "76");
    assert.equal(parsed.action?.newsId, "news-1");
  });

  it("parses static membership-card, Alize query URLs, plain URLs, and text", () => {
    const card = parseScannedQr(
      JSON.stringify({
        protocol: "alize-chain",
        type: "membership-card",
        cardId: "7",
        member: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
        memberType: "ARTIST",
        geo: "FR-30",
      }),
    );
    assert.equal(card.kind, "membership_card");
    assert.equal(card.cardInfo?.cardId, "7");

    const alizeUrl = parseScannedQr(
      "https://alize.network/check?serviceId=1&title=Expo%20Nimes&dept=30&kind=EXHIBITION_VISIT",
    );
    assert.equal(alizeUrl.kind, "cultural_action");
    assert.equal(alizeUrl.action?.serviceId, 1);
    assert.equal(alizeUrl.action?.title, "Expo Nimes");

    const plainUrl = parseScannedQr("https://alize.network");
    assert.equal(plainUrl.kind, "url");

    const rawText = parseScannedQr("bonjour alize");
    assert.equal(rawText.kind, "text");
  });

  it("formats Solidity ActionValidator errors into readable French messages", () => {
    assert.match(
      formatActionValidatorError(new Error("revert MemberNotActive()")),
      /isActive = false/,
    );
    assert.match(
      formatActionValidatorError(new Error("InvalidCardId")),
      /Carte membre SBT/,
    );
    assert.match(
      formatActionValidatorError(new Error("DeadlineExpired")),
      /expiré/,
    );
    assert.match(
      formatActionValidatorError(new Error("NonceAlreadyUsed")),
      /déjà été utilisé/,
    );
    assert.match(
      formatActionValidatorError(new Error("InvalidSignature")),
      /EIP-712 \/ ERC-1271/,
    );
  });
});
