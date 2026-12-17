import "react-native-url-polyfill/auto";
import * as ExpoCrypto from "expo-crypto";

// Ensure globalThis.crypto.getRandomValues is available for viem under Hermes / Expo Go
const g = globalThis as unknown as {
  crypto?: {
    getRandomValues?: <T extends ArrayBufferView>(array: T) => T;
  };
};

if (!g.crypto) {
  g.crypto = {};
}

if (typeof g.crypto.getRandomValues !== "function") {
  g.crypto.getRandomValues = <T extends ArrayBufferView>(array: T): T => {
    const bytes = ExpoCrypto.getRandomBytes(array.byteLength);
    const target = new Uint8Array(
      array.buffer,
      array.byteOffset,
      array.byteLength,
    );
    target.set(bytes);
    return array;
  };
}
