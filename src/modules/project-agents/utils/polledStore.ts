import { useSyncExternalStore } from 'react';

const POLL_MS = 20_000;

/**
 * One server answer shared by every component that shows it: a single poll,
 * running only while something is subscribed and the page is visible.
 */
export function createPolledStore<T>(load: () => Promise<T>, empty: T): { use: () => T; refresh: () => void } {
  let value = empty;
  let timer: number | undefined;
  const listeners = new Set<() => void>();

  const refresh = () => {
    load().then((next) => {
      // Unchanged answers keep the same object, so nothing re-renders on every poll.
      if (JSON.stringify(next) === JSON.stringify(value)) return;
      value = next;
      listeners.forEach((listener) => listener());
    }).catch(() => undefined);
  };
  const refreshIfVisible = () => { if (document.visibilityState === 'visible') refresh(); };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    if (listeners.size === 1) {
      refresh();
      timer = window.setInterval(refreshIfVisible, POLL_MS);
      // Coming back to the tab or the phone app shows what happened meanwhile at once.
      document.addEventListener('visibilitychange', refreshIfVisible);
    }
    return () => {
      listeners.delete(listener);
      if (listeners.size > 0) return;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  };

  return { use: () => useSyncExternalStore(subscribe, () => value), refresh };
}
