import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeFunctionData, parseUnits, type Address } from "viem";
import { CONTRACT_ADDRESSES } from "../src/config/env.ts";
import {
  ALIZE_STAKING_ABI,
  ALIZE_TOKEN_ABI,
  ALIZE_WALLET_ABI,
} from "../src/lib/contracts.ts";
import {
  isSponsorableMemberType,
  isStructureMemberType,
  MEMBER_TYPES,
  MemberTypeId,
} from "../src/lib/memberTypes.ts";
import {
  computeNewsShareNonce,
  parseScannedQr,
} from "../src/lib/qrPayload.ts";
import {
  buildInviteUrl,
  buildSoutenirBatchCalls,
  extractSponsorAddressFromInput,
} from "../src/lib/sponsorshipHelpers.ts";
import { computeVaultBalanceSummary } from "../src/lib/vaultBalances.ts";

const SENDER = "0x1111111111111111111111111111111111111111" as Address;
const VAULT = "0x2222222222222222222222222222222222222222" as Address;
const ARTIST = "0x3333333333333333333333333333333333333333" as Address;

describe("Lot C — News Share Service #2 & Campaign Support Coupon QR", () => {
  it("parses campaign-coupon-series QR payloads (with or without accent)", () => {
    const raw = JSON.stringify({
      protocol: "alizé-chain",
      type: "campaign-coupon-series",
      campaignId: 1,
      seriesId: 1,
      minEur: 5,
      maxEur: 5000,
      split: "80/10/10",
    });
    const parsed = parseScannedQr(raw);
    assert.equal(parsed.kind, "campaign_coupon_series");
    assert.equal(parsed.couponSeries?.campaignId, 1);
    assert.equal(parsed.couponSeries?.seriesId, 1);
    assert.equal(parsed.couponSeries?.minEur, 5);
    assert.equal(parsed.couponSeries?.maxEur, 5000);
    assert.equal(parsed.couponSeries?.split, "80/10/10");
  });

  it("derives deterministic unique ActionValidator nonces per newsId", () => {
    const n1a = computeNewsShareNonce("news-gard-001");
    const n1b = computeNewsShareNonce("  news-gard-001 ");
    const n2 = computeNewsShareNonce("news-gard-002");
    assert.equal(n1a, n1b);
    assert.notEqual(n1a, n2);
    assert.ok(n1a > 0n);
  });
});

describe("Lot D — Friend Invitation Links & Referral Parsing", () => {
  it("builds canonical web invite URL and parses web, deep-link, raw address, and full share text", () => {
    const url = buildInviteUrl(SENDER);
    assert.equal(url, `https://alize.network/?sponsor=${SENDER}`);

    assert.equal(extractSponsorAddressFromInput(url), SENDER);
    assert.equal(
      extractSponsorAddressFromInput(`https://alize.network/?ref=${SENDER}`),
      SENDER,
    );
    assert.equal(
      extractSponsorAddressFromInput(`alize://invite?sponsor=${SENDER}`),
      SENDER,
    );
    assert.equal(extractSponsorAddressFromInput(SENDER.toLowerCase()), SENDER);
    assert.equal(
      extractSponsorAddressFromInput(
        `Rejoins Alize Chain : https://alize.network/?sponsor=${SENDER} (+5 ALZE)`,
      ),
      SENDER,
    );
    assert.equal(extractSponsorAddressFromInput("not-a-valid-sponsor"), null);
  });
});

describe("Lot E — 8 Sponsorable MemberTypes & Atomic Soutenir Batch Builder", () => {
  it("matches exact 8 sponsorableTypes (3 structures + 5 individuals)", () => {
    const sponsorables = MEMBER_TYPES.filter((m) =>
      isSponsorableMemberType(m.id),
    );
    const structures = sponsorables.filter((m) => isStructureMemberType(m.id));
    const persons = sponsorables.filter((m) => !isStructureMemberType(m.id));

    assert.equal(sponsorables.length, 8);
    assert.equal(structures.length, 3);
    assert.equal(persons.length, 5);

    assert.equal(isSponsorableMemberType(MemberTypeId.ARTIST), true);
    assert.equal(isSponsorableMemberType(MemberTypeId.JOURNALIST), true);
    assert.equal(isSponsorableMemberType(MemberTypeId.CURATOR), true);
    assert.equal(isSponsorableMemberType(MemberTypeId.EXHIBITION_VENUE), true);
    assert.equal(isSponsorableMemberType(MemberTypeId.MEMBER), false);
    assert.equal(
      isSponsorableMemberType(MemberTypeId.INSTITUTIONAL_OPERATOR),
      false,
    );
    assert.equal(isSponsorableMemberType(MemberTypeId.PRIVATE_OPERATOR), false);
  });

  it("builds 2-call batch (approve + soutenir) when Smart Account has enough liquid ALZE", () => {
    const amountWei = parseUnits("15", 18);
    const { calls, pullsFromVaultWei } = buildSoutenirBatchCalls({
      sender: SENDER,
      beneficiary: ARTIST,
      amountWei,
      donationShareBps: 5000,
      accountBalanceWei: parseUnits("20", 18),
      vaultAddress: VAULT,
      vaultUnlockedWei: parseUnits("30", 18),
    });

    assert.equal(pullsFromVaultWei, 0n);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].target, CONTRACT_ADDRESSES.Alize);
    assert.equal(calls[1].target, CONTRACT_ADDRESSES.AlizeStaking);

    const decApprove = decodeFunctionData({
      abi: ALIZE_TOKEN_ABI,
      data: calls[0].data,
    });
    assert.equal(decApprove.functionName, "approve");
    assert.equal(decApprove.args[1], amountWei);

    const decSoutenir = decodeFunctionData({
      abi: ALIZE_STAKING_ABI,
      data: calls[1].data,
    });
    assert.equal(decSoutenir.functionName, "soutenir");
    assert.equal(decSoutenir.args[0], ARTIST);
    assert.equal(decSoutenir.args[1], amountWei);
    assert.equal(decSoutenir.args[2], 5000);
  });

  it("prepends AlizeWallet.send(sender, deficit) in 3-call atomic batch when pulling unlocked Vault ALZE", () => {
    const amountWei = parseUnits("15", 18);
    const { calls, pullsFromVaultWei } = buildSoutenirBatchCalls({
      sender: SENDER,
      beneficiary: ARTIST,
      amountWei,
      donationShareBps: 10000,
      accountBalanceWei: parseUnits("4", 18),
      vaultAddress: VAULT,
      vaultUnlockedWei: parseUnits("36", 18),
    });

    assert.equal(pullsFromVaultWei, parseUnits("11", 18));
    assert.equal(calls.length, 3);
    assert.equal(calls[0].target, VAULT);

    const decSend = decodeFunctionData({
      abi: ALIZE_WALLET_ABI,
      data: calls[0].data,
    });
    assert.equal(decSend.functionName, "send");
    assert.equal(decSend.args[0], SENDER);
    assert.equal(decSend.args[1], parseUnits("11", 18));
  });

  it("throws when combined Smart Account + unlocked Vault ALZE is insufficient", () => {
    assert.throws(() =>
      buildSoutenirBatchCalls({
        sender: SENDER,
        beneficiary: ARTIST,
        amountWei: parseUnits("10", 18),
        donationShareBps: 5000,
        accountBalanceWei: parseUnits("4", 18),
        vaultAddress: VAULT,
        vaultUnlockedWei: parseUnits("2", 18),
      }),
    );
  });
});

describe("Vault Balance Summary — Coffre Alize & Parrainage coherence", () => {
  const createdAt = "2026-12-10T18:34:41.767Z";
  const nowMs = Date.parse("2026-12-14T09:26:00.000Z"); // ~26.4 days left -> 27 j restants

  it("computes identical PoC fallback balances and dynamic probation days when offline/onChain=false", () => {
    const { summary } = computeVaultBalanceSummary({
      membershipCreatedAt: createdAt,
      sponsorshipData: null,
      scannedActivities: [
        { actionKind: "CONFERENCE" },
        { actionKind: "WORKSHOP" },
      ],
      nowMs,
    });

    assert.equal(summary.hasOnChainData, false);
    assert.equal(summary.availableAlze, 4);
    assert.equal(summary.lockedAlze, 9.6);
    assert.equal(summary.totalAlze, 13.6);
    assert.equal(summary.probationDaysLeft, 27);
    assert.equal(summary.isInProbation, true);
  });

  it("unlocks 9.60 ALZE into availableAlze once 30-day PoC probation expires", () => {
    const after31Days = Date.parse("2027-01-11T10:00:00.000Z");
    const { summary } = computeVaultBalanceSummary({
      membershipCreatedAt: createdAt,
      sponsorshipData: null,
      scannedActivities: [{ actionKind: "CONFERENCE" }],
      nowMs: after31Days,
    });

    assert.equal(summary.isInProbation, false);
    assert.equal(summary.probationDaysLeft, 0);
    assert.equal(summary.lockedAlze, 0);
    assert.equal(summary.availableAlze, 11.6);
    assert.equal(summary.totalAlze, 11.6);
  });

  it("uses live on-chain balances and on-chain unlockTimestamp when onChain=true", () => {
    const unlockTs = Math.floor(
      Date.parse("2027-01-09T18:34:41.000Z") / 1000,
    );
    const { summary } = computeVaultBalanceSummary({
      membershipCreatedAt: createdAt,
      sponsorshipData: {
        onChain: true,
        walletAddress: VAULT,
        balances: {
          accountAlze: 4,
          vaultUnlockedAlze: 0,
          vaultLockedAlze: 9.6,
          totalAvailableAlze: 4,
          vaultUnlockTimestamp: unlockTs,
        },
      },
      scannedActivities: [
        { actionKind: "CONFERENCE" },
        { actionKind: "WORKSHOP" },
      ],
      nowMs,
    });

    assert.equal(summary.hasOnChainData, true);
    assert.equal(summary.hasOnChainVault, true);
    assert.equal(summary.accountAlze, 4);
    assert.equal(summary.vaultUnlockedAlze, 0);
    assert.equal(summary.availableAlze, 4);
    assert.equal(summary.lockedAlze, 9.6);
    assert.equal(summary.totalAlze, 13.6);
    assert.equal(summary.probationDaysLeft, 27);
    assert.equal(summary.vaultUnlockTimestamp, unlockTs);
  });
});
