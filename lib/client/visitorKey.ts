/** Same browser key articles already use, so a reader stays one visitor across pages. */
export const VISITOR_STORAGE_KEY = "draftastic_analytics_visitor_v1";

/** Older Safari has `crypto` without `randomUUID`. Never throw from that gap. */
export function createBrowserId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return cryptoObj.randomUUID();
  }
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function getOrCreateVisitorKey(): string {
  try {
    let key = window.localStorage.getItem(VISITOR_STORAGE_KEY)?.trim();
    if (!key) {
      key = createBrowserId();
      window.localStorage.setItem(VISITOR_STORAGE_KEY, key);
    }
    return key;
  } catch {
    return createBrowserId();
  }
}
