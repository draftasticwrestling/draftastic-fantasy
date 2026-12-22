/** Read a localStorage value. Returns null when the browser blocks storage. */
export function readLocalStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Write a localStorage value. No-ops when the browser blocks storage. */
export function writeLocalStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode, iframe, or blocked storage */
  }
}
