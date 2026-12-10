import { ethers } from "ethers";
import type { MembershipRegistry } from "../types/ethers-contracts/index.js";

export const APP_LOCALE = "fr_FR";
export const APP_DEFAULT_COUNTRY = "FR";
export const GEOGRAPHY_BATCH_SIZE = 50;

export interface RegionSpec {
  regionCode: string;
  subdivisions: string[];
}

export interface CountrySpec {
  countryCode: string;
  requiresSubdivision: boolean;
  regions: RegionSpec[];
  subdivisions: string[];
}

export function encodeCountryCode(code: string): string {
  const buf = Buffer.from(code, "ascii");
  if (buf.length !== 2) {
    throw new Error(`Invalid country code length: ${code}`);
  }
  return ethers.hexlify(buf);
}

export function encodeSubdivisionCode(code: string): string {
  if (code.length === 0) {
    return "0x000000";
  }
  const buf = Buffer.alloc(3, 0);
  const src = Buffer.from(code, "ascii");
  if (src.length > 3) {
    throw new Error(`Invalid subdivision code length: ${code}`);
  }
  src.copy(buf, 0);
  return ethers.hexlify(buf);
}

export function encodeRegionCode(code: string): string {
  return encodeSubdivisionCode(code);
}

/**
 * 18 official French INSEE regions (13 metropolitan + 5 DROM) mapped to all 101 French departments.
 */
export const FR_REGIONS: Record<string, string[]> = {
  "01": ["971"], // Guadeloupe
  "02": ["972"], // Martinique
  "03": ["973"], // Guyane
  "04": ["974"], // La Réunion
  "06": ["976"], // Mayotte
  "11": ["75", "77", "78", "91", "92", "93", "94", "95"], // Île-de-France
  "24": ["18", "28", "36", "37", "41", "45"], // Centre-Val de Loire
  "27": ["21", "25", "39", "58", "70", "71", "89", "90"], // Bourgogne-Franche-Comté
  "28": ["14", "27", "50", "61", "76"], // Normandie
  "32": ["02", "59", "60", "62", "80"], // Hauts-de-France
  "44": ["08", "10", "51", "52", "54", "55", "57", "67", "68", "88"], // Grand Est
  "52": ["44", "49", "53", "72", "85"], // Pays de la Loire
  "53": ["22", "29", "35", "56"], // Bretagne
  "75": ["16", "17", "19", "23", "24", "33", "40", "47", "64", "79", "86", "87"], // Nouvelle-Aquitaine
  "76": ["09", "11", "12", "30", "31", "32", "34", "46", "48", "65", "66", "81", "82"], // Occitanie
  "84": ["01", "03", "07", "15", "26", "38", "42", "43", "63", "69", "73", "74"], // Auvergne-Rhône-Alpes
  "93": ["04", "05", "06", "13", "83", "84"], // Provence-Alpes-Côte d'Azur
  "94": ["2A", "2B"], // Corse
};

export const FR_DEPARTMENT_TO_REGION: Record<string, string> = Object.fromEntries(
  Object.entries(FR_REGIONS).flatMap(([regionCode, depts]) => depts.map((dept) => [dept, regionCode])),
);

export function resolveRegionCode(countryCode: string, subdivisionCode: string): string {
  const sub = subdivisionCode.trim().toUpperCase();
  if (sub.length === 0) {
    return "";
  }
  const country = countryCode.trim().toUpperCase();
  if (country === "FR") {
    const region = FR_DEPARTMENT_TO_REGION[sub];
    if (!region) {
      throw new Error(`Unknown French department for region lookup: ${sub}`);
    }
    return region;
  }
  // For BE, DE, ES, IT, NL, PT, level-1 subdivisions are the regional level
  return sub;
}

export function makeGeoLocation(countryCode: string, subdivisionCode: string, explicitRegionCode?: string) {
  const regionCode = explicitRegionCode !== undefined ? explicitRegionCode : resolveRegionCode(countryCode, subdivisionCode);
  return {
    countryCode: encodeCountryCode(countryCode),
    regionCode: encodeRegionCode(regionCode),
    subdivisionCode: encodeSubdivisionCode(subdivisionCode),
  };
}

export function computeGeoKey(countryCode: string, subdivisionCode: string, explicitRegionCode?: string): string {
  const regionCode = explicitRegionCode !== undefined ? explicitRegionCode : resolveRegionCode(countryCode, subdivisionCode);
  return ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["bytes2", "bytes3", "bytes3"],
      [encodeCountryCode(countryCode), encodeRegionCode(regionCode), encodeSubdivisionCode(subdivisionCode)],
    ),
  );
}

export function computeRegionKey(countryCode: string, regionCode: string): string {
  return ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["bytes2", "bytes3"],
      [encodeCountryCode(countryCode), encodeRegionCode(regionCode)],
    ),
  );
}

export function computeCountryKey(countryCode: string): string {
  return ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(["bytes2"], [encodeCountryCode(countryCode)]),
  );
}

function makeFlatCountryRegions(subdivisions: string[]): RegionSpec[] {
  return subdivisions.map((code) => ({ regionCode: code, subdivisions: [code] }));
}

const FR_REGION_SPECS: RegionSpec[] = Object.entries(FR_REGIONS).map(([regionCode, subdivisions]) => ({
  regionCode,
  subdivisions,
}));

const FR_DEPARTMENTS: string[] = FR_REGION_SPECS.flatMap((r) => r.subdivisions);

const BE_SUBDIVISIONS = ["BRU", "VLG", "WAL"];
const DE_SUBDIVISIONS = [
  "BW",
  "BY",
  "BE",
  "BB",
  "HB",
  "HH",
  "HE",
  "MV",
  "NI",
  "NW",
  "RP",
  "SL",
  "SN",
  "ST",
  "SH",
  "TH",
];
const ES_SUBDIVISIONS = [
  "AN",
  "AR",
  "AS",
  "CN",
  "CB",
  "CL",
  "CM",
  "CT",
  "EX",
  "GA",
  "IB",
  "RI",
  "MD",
  "MC",
  "NC",
  "PV",
  "VC",
  "CE",
  "ML",
];
const IT_SUBDIVISIONS = [
  "21",
  "23",
  "25",
  "32",
  "34",
  "36",
  "42",
  "45",
  "52",
  "55",
  "57",
  "62",
  "65",
  "67",
  "72",
  "75",
  "77",
  "78",
  "82",
  "88",
];
const NL_SUBDIVISIONS = ["DR", "FL", "FR", "GE", "GR", "LI", "NB", "NH", "OV", "UT", "ZE", "ZH"];
const PT_SUBDIVISIONS = [
  "01",
  "02",
  "03",
  "04",
  "05",
  "06",
  "07",
  "08",
  "09",
  "10",
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
  "17",
  "18",
  "20",
  "30",
];

export const INITIAL_GEOGRAPHY_SPEC: CountrySpec[] = [
  {
    countryCode: "FR",
    requiresSubdivision: true,
    regions: FR_REGION_SPECS,
    subdivisions: FR_DEPARTMENTS,
  },
  {
    countryCode: "BE",
    requiresSubdivision: true,
    regions: makeFlatCountryRegions(BE_SUBDIVISIONS),
    subdivisions: BE_SUBDIVISIONS,
  },
  {
    countryCode: "DE",
    requiresSubdivision: true,
    regions: makeFlatCountryRegions(DE_SUBDIVISIONS),
    subdivisions: DE_SUBDIVISIONS,
  },
  {
    countryCode: "ES",
    requiresSubdivision: true,
    regions: makeFlatCountryRegions(ES_SUBDIVISIONS),
    subdivisions: ES_SUBDIVISIONS,
  },
  {
    countryCode: "IT",
    requiresSubdivision: true,
    regions: makeFlatCountryRegions(IT_SUBDIVISIONS),
    subdivisions: IT_SUBDIVISIONS,
  },
  {
    countryCode: "NL",
    requiresSubdivision: true,
    regions: makeFlatCountryRegions(NL_SUBDIVISIONS),
    subdivisions: NL_SUBDIVISIONS,
  },
  {
    countryCode: "PT",
    requiresSubdivision: false,
    regions: makeFlatCountryRegions(PT_SUBDIVISIONS),
    subdivisions: PT_SUBDIVISIONS,
  },
];

export async function configureInitialGeography(
  registry: MembershipRegistry,
  adminSigner: ethers.Signer,
  specs: CountrySpec[] = INITIAL_GEOGRAPHY_SPEC,
): Promise<void> {
  if (GEOGRAPHY_BATCH_SIZE < 1 || GEOGRAPHY_BATCH_SIZE > 100) {
    throw new Error(`Invalid GEOGRAPHY_BATCH_SIZE: ${GEOGRAPHY_BATCH_SIZE}`);
  }
  const connected = registry.connect(adminSigner);
  for (const spec of specs) {
    const cBytes = encodeCountryCode(spec.countryCode);
    await (await connected.setCountrySupport(cBytes, true, spec.requiresSubdivision)).wait();

    // 1. Enable all regions for this country in bounded batches
    const regionCodes = spec.regions.map((r) => encodeRegionCode(r.regionCode));
    for (let i = 0; i < regionCodes.length; i += GEOGRAPHY_BATCH_SIZE) {
      const batch = regionCodes.slice(i, i + GEOGRAPHY_BATCH_SIZE);
      await (await connected.setRegionSupportBatch(cBytes, batch, true)).wait();
    }

    // 2. Enable all subdivisions bound to their parent region in bounded parallel batches
    const pairs: Array<{ region: string; subdivision: string }> = spec.regions.flatMap((r) =>
      r.subdivisions.map((sub) => ({
        region: encodeRegionCode(r.regionCode),
        subdivision: encodeSubdivisionCode(sub),
      })),
    );
    for (let i = 0; i < pairs.length; i += GEOGRAPHY_BATCH_SIZE) {
      const slice = pairs.slice(i, i + GEOGRAPHY_BATCH_SIZE);
      await (
        await connected.setSubdivisionSupportBatch(
          cBytes,
          slice.map((p) => p.region),
          slice.map((p) => p.subdivision),
          true,
        )
      ).wait();
    }
  }
}
