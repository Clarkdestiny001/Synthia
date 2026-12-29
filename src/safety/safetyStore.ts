import { useSyncExternalStore } from "react";
import { EMPTY_SAFETY, safetyRepository, type SafetyStatus } from "./safety.repository";

/**
 * A tiny shared store so the chat screen and the notice popup always agree.
 * The app only displays this. The real enforcement is a database rule on messages and a check in the reply API.
 */

let state: SafetyStatus = EMPTY_SAFETY;
const listeners = new Set<() => void>();

function set(next: SafetyStatus) {
  state = next;
  listeners.forEach((listener) => listener());
}

/** Asks the database again. A failed lookup keeps what we already know and never blocks anyone by itself. */
export async function refreshSafety(): Promise<SafetyStatus> {
  try {
    set(await safetyRepository.mine());
  } catch {
    /* keep the last known status */
  }
  return state;
}

export function resetSafety() {
  set(EMPTY_SAFETY);
}

export async function acknowledgeNotice(id: string): Promise<void> {
  // Hide it right away. If the database call fails it simply comes back on the next refresh.
  set({ ...state, notices: state.notices.filter((notice) => notice.id !== id) });
  try {
    await safetyRepository.acknowledge(id);
  } catch {
    /* it will show again next time, which is the safe direction */
  }
}

export function useSafetyStatus(): SafetyStatus {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => EMPTY_SAFETY
  );
}
