/** Central localStorage keys + tiny safe accessors.
 *  All keys the app uses are declared here so they never diverge. */
export const KEYS = {
  watch: "ashare.watch",
  watchSort: "ashare.watchsort",
  account: "ashare.account",
  theme: "ashare.theme",
  intros: "ashare.intros",
  btParams: "ashare.btparams",
  factorJob: "ashare.factorjob", // sessionStorage actually; documented here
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
