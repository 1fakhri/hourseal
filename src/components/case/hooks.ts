"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { getCase, saveCase, type LocalCase } from "@/lib/store/db";

export { useHydrated, useTouch } from "@/ui/client";

/**
 * One shared ticker per interval, aligned to the wall clock so every clock on the page ticks together.
 * `value` is the time of the last tick: stable between ticks, as useSyncExternalStore needs.
 */
type Ticker = { subs: Set<() => void>; value: number; timer?: ReturnType<typeof setTimeout> };
const tickers = new Map<number, Ticker>();
function ticker(interval: number): Ticker {
  let tk = tickers.get(interval);
  if (!tk) tickers.set(interval, (tk = { subs: new Set(), value: Date.now() }));
  return tk;
}
function subscribe(interval: number, cb: () => void) {
  const tk = ticker(interval);
  tk.subs.add(cb);
  if (tk.subs.size === 1) {
    const schedule = () => {
      tk.timer = setTimeout(() => {
        tk.value = Date.now();
        tk.subs.forEach((f) => f());
        schedule();
      }, interval - (Date.now() % interval) + 5);
    };
    tk.value = Date.now();
    schedule();
  }
  return () => {
    tk.subs.delete(cb);
    if (!tk.subs.size) {
      clearTimeout(tk.timer);
      tickers.delete(interval);
    }
  };
}

/** The current time (ms), refreshed every `interval` ms. 0 on the server and during hydration. */
export function useNow(interval = 1000): number {
  return useSyncExternalStore(
    useCallback((cb: () => void) => subscribe(interval, cb), [interval]),
    () => ticker(interval).value,
    () => 0,
  );
}

export type CaseState =
  | { state: "loading" }
  | { state: "missing" }
  | { state: "error" }
  | { state: "ready"; c: LocalCase };

/** Every case screen on display (the router's hidden screens unsubscribe, and load again when shown): a save from one
 *  reaches the others for the same case (V3 final fix F1: "sealed" saved by the Seal screen after the user went home). */
const saved = new Set<(c: LocalCase) => void>();

/** The case stored on this device (IndexedDB), with a saver that keeps the screen and the store in step. */
export function useLocalCase(id: string) {
  const [s, setS] = useState<CaseState>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    getCase(id).then(
      (c) => live && setS(c ? { state: "ready", c } : { state: "missing" }),
      () => live && setS({ state: "error" }),
    );
    const onSaved = (c: LocalCase) => {
      if (live && c.id === id) setS({ state: "ready", c });
    };
    saved.add(onSaved);
    return () => {
      live = false;
      saved.delete(onSaved);
    };
  }, [id, attempt]);

  const retry = useCallback(() => {
    setS({ state: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  /** Saves the next version of the case; throws if the device store refuses (the screen is unchanged). */
  const update = useCallback(async (next: LocalCase) => {
    await saveCase(next);
    setS({ state: "ready", c: next });
    for (const f of saved) f(next);
  }, []);

  return { ...s, retry, update } as CaseState & { retry: () => void; update: (next: LocalCase) => Promise<void> };
}
