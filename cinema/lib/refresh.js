/* =========================================================
   Keeping the taste profile and picks fresh - cheaply.
   ---------------------------------------------------------
   Two version stamps decide when anything is recalculated:

   - dataVersion: a hash of what the sync job produced that the
     profile depends on (every film's rating / like / TMDB id,
     the diary size, which films have metadata, and when the
     candidates were gathered). A sync that changes nothing
     keeps the same stamp.
   - localVersion: a hash of this device's own signals - Hall of
     Fame, 👍/👎 on picks, films marked watched, the in-app
     watchlist.

   Results are memoised under (dataVersion, localVersion), so a
   page visit never recomputes something already computed for
   the same data, and any change to either stamp makes the next
   read recompute (the "dirty flag" is simply a stamp mismatch).

   A plain-JSON snapshot of the last good profile is persisted
   (taste.json from the sync job; this device's copy in
   localStorage). A snapshot is only replaced by one computed
   from data that passes profileDataQuality(), so a failed or
   half-finished sync can't overwrite a good profile.
   ========================================================= */
import { hash } from "./util.js";

export function dataVersion(db, meta, candidatesInfo) {
  if (!db) return "none";
  const films = Object.values(db.films || {}).map((f) => `${f.key}:${f.rating ?? ""}:${f.liked ? 1 : 0}:${f.tmdbId || ""}:${f.tmdbId && meta && meta[f.tmdbId] ? 1 : 0}`).sort();
  // Diary entries: rating and review text (by hash), so an edited review or
  // re-rated diary entry invalidates the review-language analysis too.
  const views = (db.viewings || []).map((v) => `${v.id}:${v.rating ?? ""}:${v.reviewHash || ""}`).sort();
  return hash(films.join("|") + "#" + views.join("|") + `#${(candidatesInfo && candidatesInfo.generatedAt) || ""}`);
}

export function localVersion(sig) {
  const s = sig || {};
  const fb = Object.entries(s.feedback || {}).filter(([, v]) => v).sort(([a], [b]) => String(a).localeCompare(String(b)));
  return hash(JSON.stringify([[...(s.favorites || [])].sort(), fb, [...(s.watched || [])].map(Number).sort((a, b) => a - b), [...(s.watchlist || [])].map(Number).sort((a, b) => a - b)]));
}

// Is this library complete enough to (re)build a profile from? prev is the
// last persisted snapshot summary (or null).
export function profileDataQuality(lib, prev, opts) {
  const o = opts || {};
  if (!lib || !lib.films) return { ok: false, reason: "no library" };
  const withId = lib.films.filter((f) => f.tmdbId).length;
  const withMeta = lib.films.filter((f) => f.meta).length;
  const coverage = withId ? withMeta / withId : 0;
  if (lib.films.length && coverage < (o.minCoverage ?? 0.6)) return { ok: false, reason: `only ${Math.round(coverage * 100)}% of films have TMDB details` };
  const rated = lib.films.filter((f) => f.rating !== null).length;
  if (prev && prev.enough && prev.rated && rated < prev.rated * (o.maxDrop ?? 0.8)) return { ok: false, reason: `rated films dropped from ${prev.rated} to ${rated}` };
  return { ok: true, coverage, rated };
}

// Memo keyed by version stamps. get(kind, versionKey, compute) runs compute
// at most once per (kind, versionKey); entries for older stamps are dropped.
export class VersionedMemo {
  constructor() { this.store = new Map(); this.computed = 0; }
  get(kind, versionKey, compute) {
    const e = this.store.get(kind);
    if (e && e.v === versionKey) return e.value;
    const value = compute();
    this.computed++;
    this.store.set(kind, { v: versionKey, value });
    return value;
  }
  clear() { this.store.clear(); }
}

// Persisted snapshot of the taste profile. storage is anything with
// getItem/setItem (localStorage in the browser, a Map-backed stub in tests).
export const SNAPSHOT_KEY = "cinema-taste-snapshot";

export function loadSnapshot(storage) {
  try {
    const raw = storage.getItem(SNAPSHOT_KEY);
    const s = raw ? JSON.parse(raw) : null;
    return s && s.summary ? s : null;
  } catch { return null; }
}

// Writes a snapshot unless the data behind it failed the quality check.
// Returns { saved, reason }.
export function saveSnapshot(storage, snap, quality) {
  if (!snap || !snap.summary || !snap.summary.enough) return { saved: false, reason: "profile not ready" };
  if (quality && !quality.ok) return { saved: false, reason: quality.reason };
  const prev = loadSnapshot(storage);
  if (prev && prev.version === snap.version && prev.local === snap.local) return { saved: false, reason: "unchanged" };
  try { storage.setItem(SNAPSHOT_KEY, JSON.stringify(snap)); return { saved: true }; } catch (e) { return { saved: false, reason: e.message }; }
}

// Did the sync job produce something new since `loaded` (status.json)?
export function syncAdvanced(loaded, latest) {
  if (!latest) return false;
  if (!loaded) return true;
  return (latest.lastChangeAt || "") !== (loaded.lastChangeAt || "") ||
    (latest.candidatesAt || "") !== (loaded.candidatesAt || "") ||
    ((latest.lastSuccessAt || "") > (loaded.lastSuccessAt || "") && JSON.stringify(latest.counts || {}) !== JSON.stringify(loaded.counts || {}));
}
