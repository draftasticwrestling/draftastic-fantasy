"use client";

const STACK_KEY = "draftastic_nav_stack";

function currentEntry(): string {
  return `${window.location.pathname}${window.location.search}`;
}

function readStack(): string[] {
  try {
    const raw = window.sessionStorage.getItem(STACK_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function writeStack(stack: string[]): void {
  try {
    window.sessionStorage.setItem(STACK_KEY, JSON.stringify(stack));
  } catch {
    /* ignore quota / private mode */
  }
}

/**
 * Keep a per-tab stack of in-app URLs so Back can follow the pages the user
 * actually visited, including reloads in the same tab.
 */
export function syncNavigationHistory(options?: { replace?: boolean }): void {
  if (typeof window === "undefined") return;
  const entry = currentEntry();

  const stack = readStack();
  if (stack.length === 0) {
    writeStack([entry]);
    return;
  }
  if (stack[stack.length - 1] === entry) return;
  if (options?.replace) {
    stack[stack.length - 1] = entry;
    writeStack(stack);
    return;
  }
  if (stack.length >= 2 && stack[stack.length - 2] === entry) {
    stack.pop();
    writeStack(stack);
    return;
  }
  stack.push(entry);
  writeStack(stack);
}

export function canNavigateBack(): boolean {
  if (typeof window === "undefined") return false;
  syncNavigationHistory();
  return readStack().length > 1;
}

let historyTrackingStarted = false;

/** Record App Router navigations, including query-string changes. */
export function startNavigationHistoryTracking(): void {
  if (typeof window === "undefined" || historyTrackingStarted) return;
  historyTrackingStarted = true;
  syncNavigationHistory();

  const wrap = (method: "pushState" | "replaceState") => {
    const original = window.history[method].bind(window.history);
    window.history[method] = ((data: unknown, unused: string, url?: string | URL | null) => {
      original(data, unused, url);
      syncNavigationHistory({ replace: method === "replaceState" });
    }) as History["pushState"];
  };

  wrap("pushState");
  wrap("replaceState");
  window.addEventListener("popstate", () => {
    syncNavigationHistory();
  });
}
