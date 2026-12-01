/** Server-synced UI preferences: watchlist, theme, saved screens.
 *
 *  The backend stores one small JSON document per installation, so the
 *  desktop app and any browser pointed at the same backend share state.
 *  Model: pull once at boot (server wins), push on local mutations
 *  (debounced, fire-and-forget). Last write wins; conflicts are not
 *  worth more machinery at this scale. */
import { api } from "../api";
import { KEYS, loadJSON, saveJSON, saveStr } from "./storage";
import { getTheme, setTheme } from "../theme";

export const PREFS_EVENT = "ashare:prefs-applied";

let pushing = false;
let pending: Record<string, unknown> = {};
let timer: ReturnType<typeof setTimeout> | null = null;

/** Queue a partial prefs update; flushed to the backend after a short
 *  debounce so rapid toggles coalesce into one write. */
export function pushPrefs(patch: Record<string, unknown>) {
  pending = { ...pending, ...patch };
  if (timer) clearTimeout(timer);
  timer = setTimeout(flush, 800);
}

async function flush() {
  if (pushing || !Object.keys(pending).length) return;
  const body = pending;
  pending = {};
  pushing = true;
  try {
    await api.prefsPut(body);
  } catch { /* offline — local copy is authoritative anyway */ }
  finally {
    pushing = false;
    if (Object.keys(pending).length) flush();
  }
}

/** Pull prefs once at startup and apply them locally.
 *  Dispatches PREFS_EVENT afterwards so mounted pages re-read. */
export async function pullPrefs(): Promise<void> {
  let data: Record<string, unknown>;
  try {
    data = (await api.prefsGet()).data ?? {};
  } catch {
    return; // backend older than this feature or offline
  }
  let changed = false;

  if (Array.isArray(data.watch)) {
    const local = loadJSON<string[]>(KEYS.watch, []);
    if (JSON.stringify(local) !== JSON.stringify(data.watch)) {
      saveJSON(KEYS.watch, data.watch);
      changed = true;
    }
  } else if (!("watch" in data)) {
    // bootstrap: server has nothing yet — upload the local list instead of
    // wiping it, so the first device to connect seeds the shared state
    const local = loadJSON<string[]>(KEYS.watch, []);
    if (local.length) pushPrefs({ watch: local });
  }
  if (data.watchSort && typeof data.watchSort === "object") {
    saveJSON(KEYS.watchSort, data.watchSort);
    changed = true;
  }
  if (data.screens && typeof data.screens === "object") {
    saveJSON(KEYS.screens, data.screens);
    changed = true;
  }
  if ((data.theme === "light" || data.theme === "dark") && data.theme !== getTheme()) {
    saveStr(KEYS.theme, data.theme);
    setTheme(data.theme, false);
  }
  if (changed) window.dispatchEvent(new Event(PREFS_EVENT));
}
