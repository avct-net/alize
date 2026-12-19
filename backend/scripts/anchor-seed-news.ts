/**
 * Ancre les actualités publiées existantes de `frontend/data/news.json` sur le contrat
 * `EditorialImpactIndex` déployé et enregistre des preuves d'usage (scans QR + partages)
 * on-chain à partir des comptes fixtures afin que `getLiveNewsMetrics` soit la source de vérité live.
 *
 * Usage :
 *   npx hardhat run scripts/anchor-seed-news.ts --network alize
 */
import fs from "node:fs";
import path from "node:path";
import { network } from "hardhat";

const FLAG_HAS_IMAGE = 1 << 0;
const FLAG_HAS_CAROUSEL = 1 << 1;
const FLAG_CALIBRATED_SUMMARY = 1 << 2;
const FLAG_LONG_CONTENT = 1 << 3;
const FLAG_DATE_RANGE = 1 << 4;
const FLAG_PRACTICAL_INFO = 1 << 5;
const FLAG_MODERATOR_VALIDATED = 1 << 6;

interface StoredNewsItem {
  id: string;
  title: string;
  newsType: string;
  startDate: string;
  endDate?: string;
  summary: string;
  content?: string;
  imageUrl?: string;
  images?: Array<{ url: string; caption?: string; alt?: string }>;
  practicalInfo?: {
    venueAddress?: string;
    openingHours?: string;
    admission?: string;
  };
  authorAddress: string;
  authorSigle?: string;
  status: "published" | "on_hold" | "disabled";
  needsReview: boolean;
  scanCount?: number;
  scannedBy?: string[];
  shareCount: number;
  sharedBy: string[];
  contentHash?: string;
  editorialAnchoredOnChain?: boolean;
  editorialAnchorTxHash?: string;
  editorialLastSyncTxHash?: string;
  onChainRecorded?: boolean;
  onChainTxHash?: string;
}

function loadDotEnvIfPresent(): void {
  const envPath = path.resolve(".env");
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    } else {
      const commentIdx = val.indexOf("#");
      if (commentIdx >= 0) val = val.slice(0, commentIdx).trim();
    }
    if (process.env[key] === undefined || process.env[key] === "") {
      process.env[key] = val;
    }
  }
}

function computeQualityFlags(item: StoredNewsItem): number {
  const gallery =
    Array.isArray(item.images) && item.images.length > 0
      ? item.images.filter((img) => Boolean(img?.url?.trim()))
      : item.imageUrl?.trim()
        ? [{ url: item.imageUrl.trim() }]
        : [];
  const hasImage = gallery.length >= 1;
  const hasCarousel = gallery.length >= 2;
  const wellCalibratedSummary = item.summary.trim().length >= 80;
  const hasLongContent = (item.content?.trim().length ?? 0) >= 200;
  const hasDateRange = Boolean(
    item.endDate?.trim() && item.endDate.trim() > item.startDate.trim(),
  );
  const hasPracticalInfo = Boolean(
    item.practicalInfo?.venueAddress?.trim() ||
      item.practicalInfo?.openingHours?.trim() ||
      item.practicalInfo?.admission?.trim(),
  );
  const moderatorValidated = !item.needsReview;

  return (
    (hasImage ? FLAG_HAS_IMAGE : 0) |
    (hasCarousel ? FLAG_HAS_CAROUSEL : 0) |
    (wellCalibratedSummary ? FLAG_CALIBRATED_SUMMARY : 0) |
    (hasLongContent ? FLAG_LONG_CONTENT : 0) |
    (hasDateRange ? FLAG_DATE_RANGE : 0) |
    (hasPracticalInfo ? FLAG_PRACTICAL_INFO : 0) |
    (moderatorValidated ? FLAG_MODERATOR_VALIDATED : 0)
  );
}

async function main() {
  loadDotEnvIfPresent();
  const connection = await network.getOrCreate();
  const { ethers } = connection;
  const [operator] = await ethers.getSigners();
  const networkLabel = connection.networkName || "alize";

  const coreDeployPath = path.resolve("deployments", `${networkLabel}.json`);
  const fallbackDeployPath = path.resolve(
    "deployments",
    `${networkLabel}-editorial-impact.json`,
  );

  let contractAddr: string | undefined;
  if (fs.existsSync(coreDeployPath)) {
    const core = JSON.parse(fs.readFileSync(coreDeployPath, "utf8")) as {
      contracts?: { EditorialImpactIndex?: string };
    };
    contractAddr = core.contracts?.EditorialImpactIndex;
  }
  if (!contractAddr && fs.existsSync(fallbackDeployPath)) {
    const fb = JSON.parse(fs.readFileSync(fallbackDeployPath, "utf8")) as {
      contracts?: { EditorialImpactIndex?: string };
    };
    contractAddr = fb.contracts?.EditorialImpactIndex;
  }
  if (!contractAddr) {
    throw new Error("EditorialImpactIndex address not found in deployments/");
  }

  // Load freshly seeded fixture addresses (so author addresses & demo member usage stay 100% consistent)
  const fixturesPath = path.resolve(
    "deployments",
    `${networkLabel}-fixtures.json`,
  );
  const fixtureBySigle = new Map<string, string>();
  const allFixtureAddresses: string[] = [];
  if (fs.existsSync(fixturesPath)) {
    const fx = JSON.parse(fs.readFileSync(fixturesPath, "utf8")) as {
      fixtures?: Array<{ sigle?: string; address?: string; email?: string }>;
    };
    for (const entry of fx.fixtures ?? []) {
      if (entry.address && ethers.isAddress(entry.address)) {
        const checksum = ethers.getAddress(entry.address);
        allFixtureAddresses.push(checksum);
        if (entry.sigle) fixtureBySigle.set(entry.sigle.toUpperCase(), checksum);
      }
    }
  }

  // Deterministic synthetic member addresses for extra unique scans/shares beyond the 8 fixtures
  const seedMemberPool = [
    ...allFixtureAddresses,
    ...Array.from({ length: 12 }, (_, idx) =>
      ethers.getAddress(
        `0x${ethers.keccak256(ethers.toUtf8Bytes(`alize-testnet-visitor-${idx + 1}`)).slice(-40)}`,
      ),
    ),
  ];

  const contract = await ethers.getContractAt(
    "EditorialImpactIndex",
    contractAddr,
    operator,
  );

  const newsFilePath = path.resolve("..", "frontend", "data", "news.json");
  const store = JSON.parse(fs.readFileSync(newsFilePath, "utf8")) as {
    items: StoredNewsItem[];
  };

  // Desired initial verified on-chain scans & shares per seed news item
  const seedUsageTargets: Record<string, { scans: number; shares: number }> = {
    "news-cacn-horizons": { scans: 8, shares: 14 },
    "news-adc-residence": { scans: 5, shares: 9 },
    "news-raco-bilan": { scans: 3, shares: 7 },
  };

  let anchoredCount = 0;
  for (const item of store.items) {
    if (item.status !== "published") continue;

    // Sync authorAddress with freshly seeded fixture if sigle matches
    if (item.authorSigle) {
      const freshAuthor = fixtureBySigle.get(item.authorSigle.toUpperCase());
      if (freshAuthor) {
        item.authorAddress = freshAuthor;
      }
    }

    const newsKey = ethers.keccak256(ethers.toUtf8Bytes(item.id.trim()));
    const gallery = (item.images ?? []).map((img) => ({
      url: img.url.trim(),
      caption: img.caption?.trim() || "",
    }));
    const canonical = JSON.stringify({
      title: item.title.trim(),
      newsType: item.newsType,
      startDate: item.startDate.trim(),
      endDate: item.endDate?.trim() || "",
      summary: item.summary.trim(),
      content: item.content?.trim() || "",
      gallery,
      practicalInfo: item.practicalInfo
        ? {
            venueAddress: item.practicalInfo.venueAddress?.trim() || "",
            openingHours: item.practicalInfo.openingHours?.trim() || "",
            admission: item.practicalInfo.admission?.trim() || "",
          }
        : null,
    });
    const contentHash = ethers.keccak256(ethers.toUtf8Bytes(canonical));

    const existing = await contract.getNewsRecord(newsKey);
    if (Number(existing.status) === 0) {
      const flags = computeQualityFlags(item);
      const tx = await contract.anchorNews(
        newsKey,
        ethers.getAddress(item.authorAddress),
        contentHash,
        flags,
        !item.needsReview,
      );
      const receipt = await tx.wait();
      item.contentHash = contentHash;
      item.editorialAnchoredOnChain = true;
      item.editorialAnchorTxHash = receipt?.hash ?? tx.hash;
      item.onChainRecorded = true;
      item.onChainTxHash = item.editorialAnchorTxHash;
      anchoredCount += 1;
      console.log(
        `  [anchored] ${item.id} (author=${item.authorAddress}) -> tx ${item.editorialAnchorTxHash}`,
      );
    } else {
      item.contentHash = contentHash;
      item.editorialAnchoredOnChain = true;
      console.log(`  [skip anchor] ${item.id} already anchored`);
    }

    // Seed verified scans & shares on-chain (idempotent)
    const target = seedUsageTargets[item.id];
    if (target) {
      const rec = await contract.getNewsRecord(newsKey);
      let currentScans = Number(rec.uniqueScanCount);
      let currentShares = Number(rec.uniqueShareCount);
      let lastTx: string | undefined;

      // Pick unique addresses excluding camille@alize.app (last fixture) so user can still test scanning/sharing as Camille!
      const usableMembers = seedMemberPool.slice(0, seedMemberPool.length);
      for (const addr of usableMembers) {
        if (currentScans >= target.scans) break;
        if (addr.toLowerCase() === item.authorAddress.toLowerCase()) continue;
        // Keep last fixture (camille) free for interactive demo testing
        if (
          allFixtureAddresses.length > 0 &&
          addr.toLowerCase() ===
            allFixtureAddresses[allFixtureAddresses.length - 1].toLowerCase()
        ) {
          continue;
        }
        if (await contract.hasScanned(newsKey, addr)) continue;
        const proof = ethers.keccak256(
          ethers.toUtf8Bytes(`seed-scan:${item.id}:${addr}`),
        );
        const tx = await contract.recordVerifiedScan(newsKey, addr, proof);
        await tx.wait();
        lastTx = tx.hash;
        currentScans += 1;
      }

      for (const addr of usableMembers) {
        if (currentShares >= target.shares) break;
        if (addr.toLowerCase() === item.authorAddress.toLowerCase()) continue;
        if (
          allFixtureAddresses.length > 0 &&
          addr.toLowerCase() ===
            allFixtureAddresses[allFixtureAddresses.length - 1].toLowerCase()
        ) {
          continue;
        }
        if (await contract.hasShared(newsKey, addr)) continue;
        const tx = await contract.recordVerifiedShare(newsKey, addr);
        await tx.wait();
        lastTx = tx.hash;
        currentShares += 1;
      }

      const [qBps, mBps, subIrcBps] = await contract.getLiveNewsMetrics(newsKey);
      item.scanCount = currentScans;
      item.shareCount = currentShares;
      item.scannedBy = [];
      item.sharedBy = [];
      if (lastTx) item.editorialLastSyncTxHash = lastTx;
      console.log(
        `  [on-chain metrics] ${item.id}: scans=${currentScans}, shares=${currentShares}, quality=${Number(qBps) / 100}%, mult=${(Number(mBps) / 10000).toFixed(2)}x, newsIRC=${(Number(subIrcBps) / 100).toFixed(1)}`,
      );
    }
  }

  fs.writeFileSync(newsFilePath, JSON.stringify(store, null, 2));
  console.log(
    `\nAnchored ${anchoredCount} news item(s) and synced live on-chain usage on EditorialImpactIndex (${contractAddr}).`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
