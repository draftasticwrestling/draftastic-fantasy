"use client";

import { useEffect } from "react";

const RELOAD_KEY = "draftastic_error_reload_at";
const RELOAD_COOLDOWN_MS = 20000;

function shouldReload(message: string): boolean {
  return /Failed to load chunk|Loading chunk|ChunkLoadError|insertBefore|removeChild/i.test(message);
}

/** Reload once after a stale deploy chunk or a browser-translated DOM crash. */
export function RecoverSiteError({ message }: { message: string }) {
  useEffect(() => {
    if (!shouldReload(message)) return;
    try {
      const last = Number(window.sessionStorage.getItem(RELOAD_KEY) ?? "0");
      if (Number.isFinite(last) && Date.now() - last < RELOAD_COOLDOWN_MS) return;
      window.sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    } catch {
      /* still try a reload if session storage is blocked */
    }
    window.location.reload();
  }, [message]);

  return null;
}
