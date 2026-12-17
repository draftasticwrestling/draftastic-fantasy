"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

const PENDING = "is-nav-pending";
const START_EVENT = "draftastic:navigation-start";

type StartDetail = { source?: Element | null };

function locationKey() {
  return `${window.location.pathname}${window.location.search}`;
}

function navigableAnchor(target: EventTarget | null): HTMLAnchorElement | null {
  if (!(target instanceof Element)) return null;
  const anchor = target.closest("a[href]");
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if (anchor.target && anchor.target !== "_self") return null;
  if (anchor.hasAttribute("download")) return null;
  const raw = anchor.getAttribute("href");
  if (!raw || raw.startsWith("#") || raw.startsWith("mailto:") || raw.startsWith("tel:")) return null;
  let url: URL;
  try {
    url = new URL(anchor.href, window.location.href);
  } catch {
    return null;
  }
  if (url.origin !== window.location.origin) return null;
  if (url.pathname === window.location.pathname && url.search === window.location.search) return null;
  return anchor;
}

function releaseControl(el: Element | null) {
  if (!el) return;
  el.classList.remove(PENDING);
  el.removeAttribute("aria-busy");
  el.removeAttribute("data-nav-pending");
}

function clearPendingMarks() {
  document.querySelectorAll("[data-nav-pending]").forEach((el) => releaseControl(el));
}

function markPending(source: Element | null) {
  document.querySelectorAll("[data-nav-pending]").forEach((el) => releaseControl(el));
  if (!source) return;
  source.classList.add(PENDING);
  source.setAttribute("aria-busy", "true");
  source.setAttribute("data-nav-pending", "true");
}

function routeStillLoading() {
  return document.querySelector(".route-loading") != null;
}

/** Show the navigation indicator for a click that is not an `<a>` (selects, router.push). */
export function notifyNavigationStart(source?: Element | null) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<StartDetail>(START_EVENT, { detail: { source: source ?? null } }));
}

/**
 * Immediate feedback for slow App Router navigations. The clicked control is marked
 * right away and ignores repeat clicks until the next page replaces its loading state.
 */
export default function NavigationProgress() {
  const pathname = usePathname();
  const [pending, setPending] = useState(false);
  const startedKey = useRef("");
  const pendingHref = useRef("");
  const pendingEl = useRef<Element | null>(null);
  const timers = useRef({ giveUp: 0, watch: 0 });
  const pendingRef = useRef(false);

  const finish = () => {
    window.clearTimeout(timers.current.giveUp);
    window.clearInterval(timers.current.watch);
    releaseControl(pendingEl.current);
    pendingEl.current = null;
    pendingHref.current = "";
    clearPendingMarks();
    pendingRef.current = false;
    setPending(false);
  };

  const finishRef = useRef(finish);
  finishRef.current = finish;

  useEffect(() => {
    if (!pendingRef.current) return;
    if (locationKey() === startedKey.current) return;

    let cancelled = false;
    const settle = () => {
      if (cancelled || routeStillLoading()) return;
      finishRef.current();
    };
    const frame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(settle);
    });
    const observer = new MutationObserver(settle);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [pathname, pending]);

  useEffect(() => {
    const start = (source: Element | null) => {
      startedKey.current = locationKey();
      pendingHref.current = source instanceof HTMLAnchorElement ? source.href : "";
      pendingEl.current = source;
      markPending(source);
      pendingRef.current = true;
      setPending(true);
      window.clearTimeout(timers.current.giveUp);
      window.clearInterval(timers.current.watch);
      let urlChangedAt = 0;
      timers.current.watch = window.setInterval(() => {
        if (!pendingRef.current) return;
        if (locationKey() === startedKey.current) return;
        if (routeStillLoading()) {
          urlChangedAt = 0;
          return;
        }
        if (!urlChangedAt) urlChangedAt = Date.now();
        if (Date.now() - urlChangedAt > 200) finishRef.current();
      }, 120);
      timers.current.giveUp = window.setTimeout(() => finishRef.current(), 20000);
    };

    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = navigableAnchor(event.target);
      if (!anchor) return;
      if (pendingRef.current && pendingHref.current && anchor.href === pendingHref.current) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      start(anchor);
    };

    const onStart = (event: Event) => {
      const detail = (event as CustomEvent<StartDetail>).detail;
      const source = detail?.source instanceof Element ? detail.source : null;
      start(source);
    };

    document.addEventListener("click", onClick, true);
    window.addEventListener(START_EVENT, onStart);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener(START_EVENT, onStart);
      window.clearTimeout(timers.current.giveUp);
      window.clearInterval(timers.current.watch);
    };
  }, []);

  return null;
}
