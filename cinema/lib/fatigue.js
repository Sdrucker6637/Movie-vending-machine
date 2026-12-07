/* =========================================================
   Pick fatigue: remembers what each list has shown (on this
   device) so the same films don't come back day after day.
   ---------------------------------------------------------
   history = { [listId]: { [id]: { n: days shown, last: "YYYY-MM-DD" } } }
   Within one day a list is stable (no penalty for what was
   shown today), so it stays explainable and doesn't reshuffle
   on every click. From the next day, everything shown before
   is pushed down a little, more for things shown often, and
   the push fades over a couple of weeks.
   ========================================================= */

const DAY = 86400000;
export const FATIGUE = { perShow: 0.2, maxShows: 4, halfLifeDays: 9, keep: 600 };

export function localDay(d) {
  const x = d ? new Date(d) : new Date();
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

export function fatiguePenalty(entry, today) {
  if (!entry || !today || !entry.last || entry.last >= today) return 0;
  const days = Math.max(1, (Date.parse(today) - Date.parse(entry.last)) / DAY);
  return FATIGUE.perShow * Math.min(entry.n || 1, FATIGUE.maxShows) * Math.pow(0.5, (days - 1) / FATIGUE.halfLifeDays);
}

// Returns a new history with `ids` recorded as shown in `list` today.
export function recordShown(history, list, ids, today) {
  const h = { ...(history || {}) };
  const l = { ...(h[list] || {}) };
  for (const id of ids) {
    const e = l[id];
    if (e && e.last === today) continue;
    l[id] = { n: (e ? e.n : 0) + 1, last: today };
  }
  // Trim the oldest entries.
  const entries = Object.entries(l);
  if (entries.length > FATIGUE.keep) {
    entries.sort((a, b) => String(b[1].last).localeCompare(String(a[1].last)));
    h[list] = Object.fromEntries(entries.slice(0, FATIGUE.keep));
  } else h[list] = l;
  return h;
}
