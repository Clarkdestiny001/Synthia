/**
 * One place for every browser history change, so the History API always matches the screen.
 *
 * Every entry the app creates carries `{ synthia: true, idx }`. `idx` counts how deep the app is, so:
 *  - a forward move PUSHES an entry (idx + 1),
 *  - a back icon calls history.back() when there is an app entry behind (idx > 0), so one tap is one step
 *    and the entry is removed instead of a new one being stacked (that stacking was the back/forward loop),
 *  - a back icon with nothing behind it (a page opened straight from a link, or after a reload at depth 0)
 *    REPLACES the current entry with the fallback screen, so it never leaves the app or traps the person.
 *
 * Pure functions that take the browser objects, so they can be tested without a browser.
 */

export interface NavState {
  synthia: true;
  idx: number;
  /** The profile was opened from this character's chat, so "Start talking" can simply go back to it. */
  fromChat?: boolean;
}

interface HistoryLike {
  state: unknown;
  pushState(state: unknown, title: string, url?: string): void;
  replaceState(state: unknown, title: string, url?: string): void;
  back(): void;
}

function depthOf(state: unknown): number {
  const idx = (state as Partial<NavState> | null)?.idx;
  return typeof idx === "number" && idx >= 0 ? idx : 0;
}

export function currentState(history: HistoryLike = window.history): NavState | null {
  const s = history.state as Partial<NavState> | null;
  return s && s.synthia === true ? (s as NavState) : null;
}

/** Marks the entry the page loaded on, so later depth counting starts from a known place. */
export function initHistory(history: HistoryLike = window.history): void {
  if (!currentState(history)) {
    const start: NavState = { synthia: true, idx: 0 };
    history.replaceState(start, "");
  }
}

/** Forward move: a new entry one level deeper. Does nothing if the address is already the current one. */
export function pushScreen(path: string, extra: Partial<NavState> = {}, history: HistoryLike = window.history, currentPath?: string): void {
  if (currentPath !== undefined && currentPath === path) return;
  const next: NavState = { ...extra, synthia: true, idx: depthOf(history.state) + 1 };
  history.pushState(next, "", path);
}

/** True when there is an app screen behind this one. */
export function canGoBack(history: HistoryLike = window.history): boolean {
  return depthOf(history.state) > 0;
}

let lastBackAt = 0;

/**
 * Back icon behaviour. Returns "history" when it asked the browser to go back (the popstate listener then
 * updates the screen), or "fallback" when there was nothing behind and the entry was replaced instead.
 * A second call within 450 ms is ignored, so a double tap cannot jump two screens.
 */
export function goBack(
  fallbackPath: string,
  history: HistoryLike = window.history,
  now: number = Date.now()
): "history" | "fallback" | "ignored" {
  if (now - lastBackAt < 450) return "ignored";
  lastBackAt = now;
  if (canGoBack(history)) {
    history.back();
    return "history";
  }
  const start: NavState = { synthia: true, idx: 0 };
  history.replaceState(start, "", fallbackPath);
  return "fallback";
}

/** Test helper: forget the double tap guard. */
export function resetBackGuard(): void {
  lastBackAt = 0;
}

export type AppPath =
  | { kind: "profile-page" }
  | { kind: "character"; characterId: string; chat: boolean }
  | { kind: "home" };

/** The one place that turns an address into a screen. */
export function parsePath(pathname: string): AppPath {
  if (/^\/profile(\/[a-z-]+)?\/?$/.test(pathname)) return { kind: "profile-page" };
  const chat = pathname.match(/^\/characters\/([^/]+)\/chat\/?$/);
  if (chat) return { kind: "character", characterId: decodeURIComponent(chat[1]), chat: true };
  const profile = pathname.match(/^\/characters\/([^/]+)\/?$/);
  if (profile) return { kind: "character", characterId: decodeURIComponent(profile[1]), chat: false };
  return { kind: "home" };
}

/** Which settings page is open inside Profile: "/profile/appearance" gives "appearance", "/profile" gives null. */
export function parseProfileView(pathname: string): string | null {
  const match = pathname.match(/^\/profile\/([a-z-]+)\/?$/);
  return match ? match[1] : null;
}
