import test from "node:test";
import assert from "node:assert/strict";
import { buildLibrary } from "../../../cinema/lib/stats.js";
import { buildWrapped, wrappedYears, catchphrase, blurbs } from "../../../cinema/lib/wrapped.js";
import { reviewCorpus } from "../../../cinema/lib/reviewlang.js";
import { slides } from "../../../cinema/ui/wrapped.js";
import { slimMovie } from "../../../cinema/lib/meta.js";
import { detail } from "./helpers.mjs";

// rows: { t, y, date, r, liked, review, rewatch, spoilers, ...TMDB detail }
function makeLib(rows) {
  const films = {}, viewings = [], meta = {};
  const ids = new Map();
  rows.forEach((x, i) => {
    const key = `${x.t.toLowerCase()}|${x.y}`;
    if (!ids.has(key)) ids.set(key, 100 + ids.size);
    const id = ids.get(key);
    films[key] = { key, title: x.t, year: x.y, tmdbId: id, rating: x.r ?? null, liked: !!x.liked };
    if (!x.noMeta) meta[id] = slimMovie(detail(id, { title: x.t, year: x.y, ...x }), "2026-01-01");
    viewings.push({ id: "v" + i, film: key, date: x.date, rating: x.r ?? null, rewatch: !!x.rewatch, liked: !!x.liked, review: x.review || null, spoilers: !!x.spoilers });
  });
  return buildLibrary({ films, viewings, watchlist: {} }, meta);
}
const year = (o) => [1, 2, 3, 4, 5, 6].map((n) => ({ t: "Film " + n, y: 2000 + n, date: `2026-0${n}-10`, r: 3 + (n % 3) / 2, genres: ["Drama"], runtime: 100, ...(o ? o(n) : {}) }));

test("wrapped: a year needs five entries, and the current one waits for December", () => {
  const lib = makeLib([...year(), { t: "Old", y: 1990, date: "2025-03-01", r: 4 }]);
  assert.deepEqual(wrappedYears(lib, "2026-07-01T12:00:00Z"), []);
  assert.deepEqual(wrappedYears(lib, "2026-12-15T12:00:00Z"), [2026]);
  assert.deepEqual(wrappedYears(lib, "2027-02-15T12:00:00Z"), [2026]);
  assert.equal(buildWrapped(lib, 2025), null);
});

test("wrapped: counts only the chosen year, including a film's own-year rating", () => {
  const rows = [{ t: "Film 1", y: 2001, date: "2025-05-01", r: 1, runtime: 100, genres: ["Drama"] }, ...year()];
  const lib = makeLib(rows);
  lib.filmByKey.get("film 1|2001").rating = 1; // the film's overall rating differs
  const w = buildWrapped(lib, 2026, "2026-12-31T12:00:00Z");
  assert.equal(w.viewings, 6);
  assert.equal(w.hours, 10);
  assert.equal(w.months.reduce((a, b) => a + b, 0), 6);
  assert.equal(w.ratings.find((r) => r.key === 1).count, 0);
});

test("wrapped: leaders break ties by rating and name who they tied with", () => {
  const lib = makeLib(year((n) => ({ directors: n < 3 ? [[1, "Low Rated"]] : n < 5 ? [[2, "High Rated"]] : [], r: n < 3 ? 2 : 4.5 })));
  const w = buildWrapped(lib, 2026);
  assert.equal(w.director.label, "High Rated");
  assert.deepEqual(w.director.tied.map((x) => x.label), ["Low Rated"]);
});

test("wrapped: a low rating with a heart gets the award and isn't repeated as a hot take", () => {
  const lib = makeLib(year((n) => (n === 1 ? { r: 0.5, liked: true, va: 7 } : n === 2 ? { r: 1, va: 8 } : { r: 5, va: 6 })));
  const w = buildWrapped(lib, 2026);
  assert.equal(w.guilty.title, "Film 1");
  assert.deepEqual(w.below.map((f) => f.title), ["Film 2"]);
});

test("wrapped: review quotes skip spoilers; the catchphrase needs three reviews", () => {
  const lib = makeLib(year((n) => ({ review: n === 1 ? "The butler did it!" : n < 5 ? "What a joy! The score was top notch." : "Fine.", spoilers: n === 1 })));
  const corpus = reviewCorpus(lib);
  assert.deepEqual(catchphrase(corpus), { phrase: "top notch", reviews: 3 });
  assert.ok(!blurbs(corpus, 3).some((b) => /butler/.test(b.text)));
  assert.equal(catchphrase(corpus.slice(0, 2)), null);
});

test("wrapped: the story drops cards the year can't support and escapes titles", () => {
  const bare = makeLib(year(() => ({ noMeta: true, r: null })).map((x) => ({ ...x, t: x.t + " <img src=x>" })));
  const ids = slides(buildWrapped(bare, 2026), [2026]).map((s) => s.id);
  assert.deepEqual(ids, ["title", "films", "calendar", "persona", "end"]);
  for (const s of slides(buildWrapped(bare, 2026), [2026])) assert.ok(!/<img src=x>|undefined|NaN|\bnull\b/.test(s.html), s.id);
});
