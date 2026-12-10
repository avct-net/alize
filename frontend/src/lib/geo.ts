import { encodeAbiParameters, keccak256, type Hex } from "viem";

export interface CountryOption {
  code: string;
  label: string;
  requiresSubdivision: boolean;
  usesFrenchGeoApi: boolean;
  subdivisions?: { code: string; label: string; coordinates: [number, number] }[];
}

export interface CommuneResult {
  nom: string;
  code: string;
  codeDepartement: string;
  departement?: { code: string; nom: string };
  region?: { code: string; nom: string };
  codesPostaux: string[];
  /** GeoJSON order from geo.api.gouv.fr: [longitude, latitude] */
  centre?: {
    type: "Point";
    coordinates: [number, number];
  };
}

export interface SelectedLocation {
  countryCode: string;
  countryLabel: string;
  postalCode: string;
  communeName: string;
  departmentCode: string;
  departmentName: string;
  regionCode?: string;
  regionName: string;
  /** [longitude, latitude] from geo.api.gouv.fr centre.coordinates */
  coordinates: [number, number] | null;
}

/**
 * Countries enabled by ../backend/scripts/geography.ts (INITIAL_GEOGRAPHY_SPEC).
 */
export const SUPPORTED_COUNTRIES: CountryOption[] = [
  {
    code: "FR",
    label: "France",
    requiresSubdivision: true,
    usesFrenchGeoApi: true,
  },
  {
    code: "BE",
    label: "Belgique",
    requiresSubdivision: true,
    usesFrenchGeoApi: false,
    subdivisions: [
      { code: "BRU", label: "Bruxelles-Capitale", coordinates: [4.3517, 50.8503] },
      { code: "VLG", label: "Région flamande", coordinates: [4.4025, 51.2194] },
      { code: "WAL", label: "Région wallonne", coordinates: [4.8675, 50.4674] },
    ],
  },
  {
    code: "DE",
    label: "Allemagne",
    requiresSubdivision: true,
    usesFrenchGeoApi: false,
    subdivisions: [
      { code: "BE", label: "Berlin", coordinates: [13.405, 52.52] },
      { code: "BY", label: "Bavière", coordinates: [11.582, 48.1351] },
      { code: "NW", label: "Rhénanie-du-Nord-Westphalie", coordinates: [6.7735, 51.2277] },
      { code: "HH", label: "Hambourg", coordinates: [9.9937, 53.5511] },
      { code: "BW", label: "Bade-Wurtemberg", coordinates: [9.1829, 48.7758] },
    ],
  },
  {
    code: "ES",
    label: "Espagne",
    requiresSubdivision: true,
    usesFrenchGeoApi: false,
    subdivisions: [
      { code: "MD", label: "Madrid", coordinates: [-3.7038, 40.4168] },
      { code: "CT", label: "Catalogne", coordinates: [2.1734, 41.3851] },
      { code: "AN", label: "Andalousie", coordinates: [-5.9845, 37.3891] },
      { code: "PV", label: "Pays basque", coordinates: [-2.935, 43.263] },
    ],
  },
  {
    code: "IT",
    label: "Italie",
    requiresSubdivision: true,
    usesFrenchGeoApi: false,
    subdivisions: [
      { code: "25", label: "Lombardie (Milan)", coordinates: [9.19, 45.4642] },
      { code: "62", label: "Latium (Rome)", coordinates: [12.4964, 41.9028] },
      { code: "34", label: "Vénétie (Venise)", coordinates: [12.3155, 45.4408] },
      { code: "52", label: "Toscane (Florence)", coordinates: [11.2558, 43.7696] },
    ],
  },
  {
    code: "NL",
    label: "Pays-Bas",
    requiresSubdivision: true,
    usesFrenchGeoApi: false,
    subdivisions: [
      { code: "NH", label: "Hollande-Septentrionale (Amsterdam)", coordinates: [4.9041, 52.3676] },
      { code: "ZH", label: "Hollande-Méridionale (Rotterdam)", coordinates: [4.4777, 51.9244] },
      { code: "UT", label: "Utrecht", coordinates: [5.1214, 52.0907] },
    ],
  },
  {
    code: "PT",
    label: "Portugal",
    requiresSubdivision: false,
    usesFrenchGeoApi: false,
    subdivisions: [
      { code: "", label: "National (Portugal)", coordinates: [-9.1393, 38.7223] },
      { code: "11", label: "Lisbonne", coordinates: [-9.1393, 38.7223] },
      { code: "13", label: "Porto", coordinates: [-8.6291, 41.1579] },
    ],
  },
];

/**
 * Encodes an ISO 3166-1 alpha-2 country code (e.g. "FR") as bytes2 hex ("0x4652").
 */
export function encodeCountryCode(code: string): Hex {
  const normalized = code.trim().toUpperCase();
  if (normalized.length !== 2) {
    throw new Error(`Code pays ISO invalide : "${code}"`);
  }
  const hex = Array.from(normalized)
    .map((ch) => ch.charCodeAt(0).toString(16).padStart(2, "0"))
    .join("");
  return `0x${hex}` as Hex;
}

/**
 * Encodes an ISO 3166-2 subdivision code (e.g. "30", "2A", "971", "") as left-aligned bytes3 hex.
 */
export function encodeSubdivisionCode(code: string): Hex {
  const normalized = code.trim().toUpperCase();
  if (normalized.length === 0) {
    return "0x000000";
  }
  if (normalized.length > 3) {
    throw new Error(`Code subdivision ISO invalide : "${code}"`);
  }
  const bytes = [0, 0, 0];
  for (let i = 0; i < normalized.length; i++) {
    bytes[i] = normalized.charCodeAt(i);
  }
  const hex = bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
  return `0x${hex}` as Hex;
}

/**
 * 18 official French INSEE 2-digit region codes mapped from all 101 French departments,
 * matching ../backend/scripts/geography.ts and geo.api.gouv.fr `region.code`.
 */
export const FR_REGIONS: Record<string, string[]> = {
  "01": ["971"],
  "02": ["972"],
  "03": ["973"],
  "04": ["974"],
  "06": ["976"],
  "11": ["75", "77", "78", "91", "92", "93", "94", "95"],
  "24": ["18", "28", "36", "37", "41", "45"],
  "27": ["21", "25", "39", "58", "70", "71", "89", "90"],
  "28": ["14", "27", "50", "61", "76"],
  "32": ["02", "59", "60", "62", "80"],
  "44": ["08", "10", "51", "52", "54", "55", "57", "67", "68", "88"],
  "52": ["44", "49", "53", "72", "85"],
  "53": ["22", "29", "35", "56"],
  "75": ["16", "17", "19", "23", "24", "33", "40", "47", "64", "79", "86", "87"],
  "76": ["09", "11", "12", "30", "31", "32", "34", "46", "48", "65", "66", "81", "82"],
  "84": ["01", "03", "07", "15", "26", "38", "42", "43", "63", "69", "73", "74"],
  "93": ["04", "05", "06", "13", "83", "84"],
  "94": ["2A", "2B"],
};

export const FR_DEPARTMENT_TO_REGION: Record<string, string> = Object.fromEntries(
  Object.entries(FR_REGIONS).flatMap(([regionCode, depts]) =>
    depts.map((dept) => [dept, regionCode]),
  ),
);

/**
 * Resolves the canonical region code for a (countryCode, subdivisionCode) pair.
 * For FR, returns the 2-digit INSEE region code (e.g. "76" for "30", "11" for "75").
 */
export function resolveRegionCode(
  countryCode: string,
  subdivisionCode: string,
): string {
  const sub = subdivisionCode.trim().toUpperCase();
  if (sub.length === 0) return "";
  const country = countryCode.trim().toUpperCase();
  if (country === "FR") {
    return FR_DEPARTMENT_TO_REGION[sub] ?? "";
  }
  return sub;
}

/**
 * Encodes a region code (e.g. "76", "11", "BRU", "") as left-aligned bytes3 hex.
 */
export function encodeRegionCode(code: string): Hex {
  return encodeSubdivisionCode(code);
}

/**
 * Computes canonical locationHash = keccak256(abi.encode(bytes2, bytes3, bytes3))
 * matching MembershipRegistry.sol (countryCode, regionCode, subdivisionCode).
 */
export function computeLocationHash(
  countryCode: string,
  subdivisionCode: string,
  explicitRegionCode?: string,
): Hex {
  const regionCode =
    explicitRegionCode !== undefined
      ? explicitRegionCode
      : resolveRegionCode(countryCode, subdivisionCode);
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes2" }, { type: "bytes3" }, { type: "bytes3" }],
      [
        encodeCountryCode(countryCode),
        encodeRegionCode(regionCode),
        encodeSubdivisionCode(subdivisionCode),
      ],
    ),
  );
}

/**
 * Computes Haversine distance in kilometers between two [lng, lat] points.
 */
export function haversineDistanceKm(
  a: [number, number],
  b: [number, number],
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(R * c * 10) / 10;
}

export interface CommuneSuggestion {
  key: string;
  postalCode: string;
  commune: CommuneResult;
  departmentName: string;
  displayLabel: string;
}

/**
 * Offline fallback communes used ONLY if geo.api.gouv.fr is unreachable.
 */
const FALLBACK_COMMUNES_BY_DEPT: Record<string, CommuneResult[]> = {
  "30": [
    {
      nom: "Logrian-Florian",
      code: "30150",
      codeDepartement: "30",
      departement: { code: "30", nom: "Gard" },
      region: { code: "76", nom: "Occitanie" },
      codesPostaux: ["30610"],
      centre: { type: "Point", coordinates: [4.0221, 43.9483] },
    },
    {
      nom: "Nîmes",
      code: "30189",
      codeDepartement: "30",
      departement: { code: "30", nom: "Gard" },
      region: { code: "76", nom: "Occitanie" },
      codesPostaux: ["30000", "30900"],
      centre: { type: "Point", coordinates: [4.3601, 43.8367] },
    },
    {
      nom: "Puechredon",
      code: "30208",
      codeDepartement: "30",
      departement: { code: "30", nom: "Gard" },
      region: { code: "76", nom: "Occitanie" },
      codesPostaux: ["30610"],
      centre: { type: "Point", coordinates: [4.055, 43.9434] },
    },
    {
      nom: "Sauve",
      code: "30311",
      codeDepartement: "30",
      departement: { code: "30", nom: "Gard" },
      region: { code: "76", nom: "Occitanie" },
      codesPostaux: ["30610"],
      centre: { type: "Point", coordinates: [3.9626, 43.9354] },
    },
  ],
  "34": [
    {
      nom: "Montpellier",
      code: "34172",
      codeDepartement: "34",
      departement: { code: "34", nom: "Hérault" },
      region: { code: "76", nom: "Occitanie" },
      codesPostaux: ["34000", "34070", "34080", "34090"],
      centre: { type: "Point", coordinates: [3.8742, 43.6108] },
    },
  ],
  "75": [
    {
      nom: "Paris",
      code: "75056",
      codeDepartement: "75",
      departement: { code: "75", nom: "Paris" },
      region: { code: "11", nom: "Île-de-France" },
      codesPostaux: ["75001", "75011"],
      centre: { type: "Point", coordinates: [2.347, 48.859] },
    },
  ],
};

const departmentCache = new Map<string, CommuneResult[]>();

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 7000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function resolveDepartmentCodesFromPrefix(prefix: string): string[] {
  if (prefix.startsWith("20")) {
    return ["2A", "2B"];
  }
  if (prefix.startsWith("97") && prefix.length >= 3) {
    return [prefix.slice(0, 3)];
  }
  return [prefix.slice(0, 2)];
}

async function fetchCommunesForDepartment(deptCode: string): Promise<CommuneResult[]> {
  const cached = departmentCache.get(deptCode);
  if (cached) {
    return cached;
  }
  const url = `https://geo.api.gouv.fr/communes?codeDepartement=${encodeURIComponent(
    deptCode,
  )}&fields=nom,code,codeDepartement,departement,region,codesPostaux,centre&format=json`;
  const data = await fetchJsonWithTimeout<CommuneResult[]>(url);
  departmentCache.set(deptCode, data);
  return data;
}

function buildSuggestionsFromCommunes(
  communes: CommuneResult[],
  prefix: string,
): CommuneSuggestion[] {
  const suggestions: CommuneSuggestion[] = [];
  const seen = new Set<string>();

  for (const commune of communes) {
    const deptName = commune.departement?.nom || commune.codeDepartement;
    const matchingCps = (commune.codesPostaux ?? []).filter((cp) =>
      cp.startsWith(prefix),
    );
    for (const cp of matchingCps) {
      const key = `${cp}-${commune.code}`;
      if (seen.has(key)) continue;
      seen.add(key);
      suggestions.push({
        key,
        postalCode: cp,
        commune,
        departmentName: deptName,
        displayLabel: `${cp} ${commune.nom} ${deptName}`,
      });
    }
  }

  suggestions.sort((a, b) => {
    const cpCmp = a.postalCode.localeCompare(b.postalCode, "fr");
    if (cpCmp !== 0) return cpCmp;
    return a.commune.nom.localeCompare(b.commune.nom, "fr");
  });

  return suggestions;
}

/**
 * Searches French communes starting from the 3rd postal code digit by querying
 * geo.api.gouv.fr by department (`?codeDepartement=...`), cached in memory,
 * with a 5-digit `?codePostal=` fallback for border communes.
 */
export async function searchFrenchCommunesByPostalPrefix(
  rawPrefix: string,
): Promise<{
  suggestions: CommuneSuggestion[];
  fromFallback: boolean;
  networkError: boolean;
}> {
  const prefix = rawPrefix.trim();
  if (!/^\d{3,5}$/.test(prefix)) {
    return { suggestions: [], fromFallback: false, networkError: false };
  }

  const deptCodes = resolveDepartmentCodesFromPrefix(prefix);

  try {
    const batches = await Promise.all(
      deptCodes.map((code) => fetchCommunesForDepartment(code)),
    );
    const merged = batches.flat();
    let suggestions = buildSuggestionsFromCommunes(merged, prefix);

    // Safety net at 5 digits for border communes whose postal code belongs to a neighboring department
    if (suggestions.length === 0 && prefix.length === 5) {
      const exactUrl = `https://geo.api.gouv.fr/communes?codePostal=${encodeURIComponent(
        prefix,
      )}&fields=nom,code,codeDepartement,departement,region,codesPostaux,centre&format=json`;
      const exactData = await fetchJsonWithTimeout<CommuneResult[]>(exactUrl);
      suggestions = buildSuggestionsFromCommunes(exactData, prefix);
    }

    return {
      suggestions: suggestions.slice(0, 40),
      fromFallback: false,
      networkError: false,
    };
  } catch {
    const fallbackCommunes = deptCodes.flatMap(
      (code) => FALLBACK_COMMUNES_BY_DEPT[code] ?? [],
    );
    const suggestions = buildSuggestionsFromCommunes(fallbackCommunes, prefix);
    return {
      suggestions,
      fromFallback: suggestions.length > 0,
      networkError: true,
    };
  }
}
