/** Shared data-fetching hook.
 *
 *  - identical keys share one in-flight request (e.g. PrewarmLine ×3)
 *  - last result is cached per key: remounting a page shows it instantly
 *    and revalidates in the background (stale-while-revalidate)
 *  - polling pauses while the tab is hidden and refreshes on return
 *  - with `marketAware` (default) the cadence slows to closedMs once the
 *    market is closed — quotes don't move at 20:00
 *  - responses for a stale key (page/param changed) are discarded */
import { useCallback, useEffect, useRef, useState } from "react";
import { marketPhase } from "../lib/market";

interface Entry {
  data: unknown;
  error: unknown;
  inflight: Promise<unknown> | null;
  at: number;
}
const cache = new Map<string, Entry>();

function entry(key: string): Entry {
  let e = cache.get(key);
  if (!e) {
    e = { data: null, error: null, inflight: null, at: 0 };
    cache.set(key, e);
  }
  return e;
}

function fetchShared<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const e = entry(key);
  if (e.inflight) return e.inflight as Promise<T>;
  const p = fetcher().then(
    (d) => { e.data = d; e.error = null; e.at = Date.now(); return d; },
    (err) => { e.error = err; throw err; },
  ).finally(() => { e.inflight = null; });
  e.inflight = p;
  return p;
}

/** Test/maintenance helper: drop all cached entries. */
export function clearApiCache() {
  cache.clear();
}

export function useApi<T>(key: string, fetcher: () => Promise<T>, opts: {
  interval?: number;    // ms between polls while market live; 0 = fetch once
  closedMs?: number;    // ms between polls while closed (default max(10x, 5min))
  marketAware?: boolean;
  enabled?: boolean;
} = {}) {
  const { interval = 0, closedMs, marketAware = true, enabled = true } = opts;
  const ent = entry(key);
  const [data, setData] = useState<T | null>((ent.data as T) ?? null);
  const [error, setError] = useState<unknown>(ent.error ?? null);
  const [loading, setLoading] = useState<boolean>(ent.data == null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const keyRef = useRef(key);
  keyRef.current = key;

  const reload = useCallback(async () => {
    try {
      const d = await fetchShared(key, () => fetcherRef.current());
      if (keyRef.current !== key) return;
      setData(d);
      setError(null);
    } catch (err) {
      if (keyRef.current !== key) return;
      setError(err);
    } finally {
      if (keyRef.current === key) setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      if (stop) return;
      await reload();
      if (!stop) schedule();
    };
    const schedule = () => {
      if (!interval) return;
      const live = !marketAware || marketPhase().live;
      const ms = live ? interval : (closedMs ?? Math.max(interval * 10, 300_000));
      timer = setTimeout(tick, ms);
    };
    const onVis = () => {
      if (document.hidden) {
        if (timer) clearTimeout(timer);
      } else {
        if (timer) clearTimeout(timer);
        tick();
      }
    };
    setLoading(entry(key).data == null);
    tick();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [key, interval, closedMs, marketAware, enabled, reload]);

  return { data, error, loading, reload };
}
