const BASE64_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const BASE64_LOOKUP = new Uint8Array(128).fill(255);
for (let i = 0; i < BASE64_CHARS.length; i++) {
  BASE64_LOOKUP[BASE64_CHARS.charCodeAt(i)] = i;
}

/**
 * Pure JS base64 -> Uint8Array decoder (works identically in Hermes, Expo Go, Web, and Node).
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  const cleaned = base64.replace(/[^A-Za-z0-9+/=]/g, "");
  if (cleaned.length === 0) return new Uint8Array(0);

  let padding = 0;
  if (cleaned.endsWith("==")) padding = 2;
  else if (cleaned.endsWith("=")) padding = 1;

  const byteLength = Math.floor((cleaned.length * 3) / 4) - padding;
  const output = new Uint8Array(byteLength);

  let outIdx = 0;
  for (let i = 0; i < cleaned.length; i += 4) {
    const c1 = BASE64_LOOKUP[cleaned.charCodeAt(i)] ?? 0;
    const c2 = BASE64_LOOKUP[cleaned.charCodeAt(i + 1)] ?? 0;
    const c3 =
      cleaned[i + 2] === "=" ? 0 : (BASE64_LOOKUP[cleaned.charCodeAt(i + 2)] ?? 0);
    const c4 =
      cleaned[i + 3] === "=" ? 0 : (BASE64_LOOKUP[cleaned.charCodeAt(i + 3)] ?? 0);

    const triple = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
    if (outIdx < byteLength) output[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < byteLength) output[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < byteLength) output[outIdx++] = triple & 0xff;
  }

  return output;
}

export interface DetectedImageType {
  mimeType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  ext: "jpg" | "png" | "webp" | "gif";
}

/**
 * Detects exact image MIME type from magic bytes to match
 * `https://alize.network/api/uploads/*` server-side validation.
 */
export function detectImageMimeFromBytes(
  bytes: Uint8Array,
): DetectedImageType | null {
  if (bytes.length < 12) return null;

  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: "jpg" };
  }
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { mimeType: "image/png", ext: "png" };
  }
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return { mimeType: "image/gif", ext: "gif" };
  }
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: "image/webp", ext: "webp" };
  }

  return null;
}
