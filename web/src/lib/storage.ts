/** Central storage keys + tiny safe accessors.
 *  All keys the app uses are declared here so they never diverge —
 *  the watchlist key is shared between Home and Screener. */
export const KEYS = {
  apiKey: "ashare.key",
  account: "ashare.account",
  theme: "ashare.theme",
  watch: "ashare_watchlist",
  watchSort: "ashare_watch_sort",
  screens: "ashare.screens",
  welcome: "ashare.welcome.dismissed",
  eventsSince: "ashare.events.since",
  factorJob: "ashare.factorjob", // sessionStorage; documented here
  introsPrefix: "ashare.intro.",
} as const;

export function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function saveJSON(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch { /* private mode / quota — non-fatal */ }
}

export function loadStr(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function saveStr(key: string, value: string) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch { /* non-fatal */ }
}
