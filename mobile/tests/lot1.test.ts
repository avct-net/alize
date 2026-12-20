import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AA_CONFIG,
  API_BASE_URL,
  CHAIN_ID,
  CONTRACT_ADDRESSES,
  apiUrl,
  resolveAssetUrl,
} from "../src/config/env.ts";
import { deriveAASessionOwner } from "../src/lib/aaOwner.ts";
import {
  computeLocationHash,
  encodeCountryCode,
  encodeRegionCode,
  encodeSubdivisionCode,
  resolveRegionCode,
} from "../src/lib/geo.ts";
import {
  MEMBER_TYPES,
  MemberTypeId,
  canPublishNewsMemberType,
  requiresFoundationValidation,
} from "../src/lib/memberTypes.ts";
import { generateSimulatedRating } from "../src/lib/rating.ts";
import {
  base64ToUint8Array,
  detectImageMimeFromBytes,
} from "../src/lib/imageUpload.ts";

describe("Lot 1 — Production config & URLs", () => {
  it("defaults to https://alize.network and Avalanche L1 69331", () => {
    assert.equal(API_BASE_URL, "https://alize.network");
    assert.equal(CHAIN_ID, 69331);
    assert.equal(
      AA_CONFIG.paymasterUrl,
      "https://alize.network/api/aa/paymaster",
    );
    assert.equal(AA_CONFIG.bundlerUrl, "https://alize.network/api/aa/bundler");
    assert.equal(
      CONTRACT_ADDRESSES.MembershipRegistry,
      "0x596B3dFc686733d7c02256d65DbCC73B71034FAf",
    );
    assert.equal(
      CONTRACT_ADDRESSES.ActionValidator,
      "0xB07C083Ae208b9090516Ca32F62234eb47529bb4",
    );
    assert.equal(
      CONTRACT_ADDRESSES.EditorialImpactIndex,
      "0x312046A552b0DE3506F43A812e0e17625471D95E",
    );
    assert.equal(
      CONTRACT_ADDRESSES.ResilienceLifecycleModule,
      "0xf157A2ecaA0D37CF92Aa666FC70591B0ffE94915",
    );
  });

  it("resolves relative API & asset URLs against https://alize.network", () => {
    assert.equal(apiUrl("/api/actors"), "https://alize.network/api/actors");
    assert.equal(
      resolveAssetUrl("/venues/cacn-1.jpg"),
      "https://alize.network/venues/cacn-1.jpg",
    );
    assert.equal(
      resolveAssetUrl("/api/uploads/profile/test.jpg"),
      "https://alize.network/api/uploads/profile/test.jpg",
    );
    assert.equal(
      resolveAssetUrl("file:///tmp/photo.jpg"),
      "file:///tmp/photo.jpg",
    );
    assert.equal(resolveAssetUrl(null), null);
  });
});

describe("Lot 1 — Geography & on-chain encoding", () => {
  it("encodes ISO country, INSEE region and department codes accurately", () => {
    assert.equal(encodeCountryCode("fr"), "0x4652");
    assert.equal(resolveRegionCode("FR", "30"), "76");
    assert.equal(resolveRegionCode("FR", "75"), "11");
    assert.equal(encodeRegionCode("76"), "0x373600");
    assert.equal(encodeSubdivisionCode("30"), "0x333000");
    assert.equal(encodeSubdivisionCode(""), "0x000000");
  });

  it("produces deterministic locationHash matching MembershipRegistry", () => {
    const h1 = computeLocationHash("FR", "30");
    const h2 = computeLocationHash("FR", "30", "76");
    assert.equal(h1, h2);
    assert.match(h1, /^0x[0-9a-f]{64}$/);
  });
});

describe("Lot 1 — ERC-4337 owner derivation & MemberType Phase 1 rules", () => {
  it("derives identical deterministic AA session owner regardless of email casing", () => {
    const a = deriveAASessionOwner("email:Test@Alize.Network");
    const b = deriveAASessionOwner("  email:test@alize.network  ");
    assert.equal(a.address, b.address);
    assert.match(a.address, /^0x[0-9a-fA-F]{40}$/);
  });

  it("includes all 11 official MemberTypes and Phase 1 validation rules", () => {
    assert.equal(MEMBER_TYPES.length, 11);
    assert.equal(requiresFoundationValidation(MemberTypeId.MEMBER), false);
    assert.equal(
      requiresFoundationValidation(MemberTypeId.INSTITUTIONAL_OPERATOR),
      false,
    );
    assert.equal(
      requiresFoundationValidation(MemberTypeId.PRIVATE_OPERATOR),
      false,
    );
    assert.equal(requiresFoundationValidation(MemberTypeId.ARTIST), true);
    assert.equal(
      requiresFoundationValidation(MemberTypeId.EXHIBITION_VENUE),
      true,
    );
    assert.equal(canPublishNewsMemberType(MemberTypeId.MEMBER), false);
    assert.equal(canPublishNewsMemberType(MemberTypeId.EXHIBITION_VENUE), true);
  });

  it("produces stable simulated ratings within expected bounds", () => {
    const r1 = generateSimulatedRating("card-2-CACN");
    const r2 = generateSimulatedRating("card-2-CACN");
    assert.deepEqual(r1, r2);
    assert.ok(r1.rating >= 4.2 && r1.rating <= 4.9);
    assert.ok(r1.votes >= 42 && r1.votes <= 640);
  });
});

describe("Lot 1 — Image base64 decoding & magic-bytes MIME detection", () => {
  it("decodes PNG base64 and detects image/png magic bytes", () => {
    // 1x1 transparent PNG
    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
    const bytes = base64ToUint8Array(pngBase64);
    assert.equal(bytes[0], 0x89);
    assert.equal(bytes[1], 0x50);
    assert.equal(bytes[2], 0x4e);
    assert.equal(bytes[3], 0x47);
    assert.deepEqual(detectImageMimeFromBytes(bytes), {
      mimeType: "image/png",
      ext: "png",
    });
  });

  it("detects JPEG magic bytes", () => {
    const jpegBytes = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1,
    ]);
    assert.deepEqual(detectImageMimeFromBytes(jpegBytes), {
      mimeType: "image/jpeg",
      ext: "jpg",
    });
  });
});
