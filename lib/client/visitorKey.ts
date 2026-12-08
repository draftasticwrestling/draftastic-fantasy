/** Same browser key articles already use, so a reader stays one visitor across pages. */
export const VISITOR_STORAGE_KEY = "draftastic_analytics_visitor_v1";

export function getOrCreateVisitorKey(): string {
  try {
    let key = window.localStorage.getItem(VISITOR_STORAGE_KEY)?.trim();
    if (!key) {
      key = crypto.randomUUID();
      window.localStorage.setItem(VISITOR_STORAGE_KEY, key);
    }
    return key;
  } catch {
    return crypto.randomUUID();
  }
}
