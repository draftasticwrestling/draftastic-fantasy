"use client";

let currentPath: string | null = null;
let previousPath: string | null = null;

/** Remember the last in-app path. Client navigations do not set document.referrer. */
export function notePath(path: string): void {
  if (typeof window === "undefined") return;
  if (!path || path === currentPath) return;
  previousPath = currentPath;
  currentPath = path;
}

export function getPreviousPath(): string | null {
  if (typeof window === "undefined") return null;
  return previousPath;
}
