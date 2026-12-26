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
  /** A full screen viewer (the file viewer) is open on top of the current screen. */
  overlay?: boolean;
  /**
   * The sign-in page is open. Holds the depth of the screen underneath it, so a finished sign-in can remove every
   * sign-in entry in one step and a back action returns exactly one screen at a time.
   */
  authBase?: number;
  /** Which sign-in form is open. Missing means the first sign-in page (the choice between the two). */
  authStep?: AuthStep;
}

/**
 * The sign-in page's steps. "signup" is the first sign-up step (date of birth), then the country step, then the account
 * step (email, password, agreements). "verify" is the check-your-email page.
 */
export type AuthStep = "signin" | "signup" | "signup-country" | "signup-account" | "verify";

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

/** True while the current entry belongs to the sign-in page. */
export function inAuth(history: HistoryLike = window.history): boolean {
  return typeof currentState(history)?.authBase === "number";
}

/** Which sign-in form the current entry is, or null for the first sign-in page. */
export function authStepOf(history: HistoryLike = window.history): AuthStep | null {
  return currentState(history)?.authStep ?? null;
}

/**
 * The sign-in page (or one of its two forms) gets its own entry, on the same address, so the phone's back action
 * and the left-edge swipe go back one step: form to first page, first page to the screen underneath.
 */
export function pushAuthEntry(step?: AuthStep, history: HistoryLike = window.history): void {
  const idx = depthOf(history.state);
  const authBase = currentState(history)?.authBase ?? idx;
  const next: NavState = { synthia: true, idx: idx + 1, authBase, ...(step ? { authStep: step } : {}) };
  history.pushState(next, "");
}

/** Switching between the sign-in and sign-up forms stays on the same step: the entry is renamed, not stacked. */
export function replaceAuthStep(step: AuthStep, history: HistoryLike = window.history): void {
  const state = currentState(history);
  if (!state || typeof state.authBase !== "number") return;
  history.replaceState({ ...state, authStep: step }, "");
}

/**
 * Sign-in finished: removes every sign-in entry at once, so back then leads to where the person came from instead
 * of into a sign-in page that no longer applies. Returns how many entries were removed.
 */
export function leaveAuth(history: HistoryLike & { go(delta: number): void } = window.history): number {
  const state = currentState(history);
  if (typeof state?.authBase !== "number") return 0;
  const steps = state.idx - state.authBase;
  if (steps > 0) history.go(-steps);
  return steps;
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

// ---------------------------------------------------------------------------
// Overlays. A full screen viewer opened over the chat gets its own history entry, so the phone's back action
// closes the viewer and leaves the chat exactly as it was (the chat is never unmounted).
// ---------------------------------------------------------------------------
let overlayClose: (() => void) | null = null;
let skipNextPop = false;

/** Opens an overlay entry. `close` is called when the person goes back with the phone's own back action. */
export function openOverlayEntry(close: () => void, history: HistoryLike = window.history): void {
  const next: NavState = { synthia: true, idx: depthOf(history.state) + 1, overlay: true };
  history.pushState(next, "");
  overlayClose = close;
}

/** Closes the open overlay from the screen itself (its own back arrow): the entry is removed again. */
export function closeOverlayEntry(history: HistoryLike = window.history): void {
  const close = overlayClose;
  if (!close) return;
  overlayClose = null;
  skipNextPop = true;
  close();
  history.back();
}

/** The overlay went away for another reason (its screen unmounted). Removes its entry quietly. */
export function dropOverlayEntry(history: HistoryLike = window.history): void {
  if (!overlayClose) return;
  overlayClose = null;
  skipNextPop = true;
  history.back();
}

/** Called first by the popstate listener. True means the overlay handled this step and nothing else should. */
export function handleOverlayPop(): boolean {
  if (skipNextPop) {
    skipNextPop = false;
    return true;
  }
  if (overlayClose) {
    const close = overlayClose;
    overlayClose = null;
    close();
    return true;
  }
  return false;
}

export type AppPath =
  | { kind: "profile-page" }
  | { kind: "character"; characterId: string; chat: boolean }
  | { kind: "legal"; doc: "terms" | "privacy" }
  | { kind: "home" };

/** The one place that turns an address into a screen. */
export function parsePath(pathname: string): AppPath {
  if (/^\/profile(\/[a-z-]+)?\/?$/.test(pathname)) return { kind: "profile-page" };
  const legal = pathname.match(/^\/(terms|privacy)\/?$/);
  if (legal) return { kind: "legal", doc: legal[1] as "terms" | "privacy" };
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
