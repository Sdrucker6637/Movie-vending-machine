// The synthetic Letterboxd history shared by the engine and personalization tests.
import { emptyDb, applyRss } from "../../../cinema/lib/db.js";
import { slimMovie } from "../../../cinema/lib/meta.js";
import { detail } from "./helpers.mjs";

// Synthetic history: the viewer loves Director A's character dramas and
// dislikes Director B's action films, even though B's films are more frequent.
export const NOW = "2025-06-01T00:00:00.000Z";
export const SPEC = [];
for (let i = 0; i < 6; i++) SPEC.push({ id: 100 + i, title: `Drama ${i}`, year: 1970 + i * 3, genres: ["Drama"], directors: [[1, "Director A"]], cast: [[11, "Actor Warm"], [12 + i, `Extra ${i}`]], keywords: ["grief", "character study"], runtime: 130 + i, rating: i % 2 ? 4.5 : 5, review: "Moving and heartbreaking performances." });
for (let i = 0; i < 10; i++) SPEC.push({ id: 200 + i, title: `Action ${i}`, year: 2005 + i, genres: ["Action"], directors: [[2, "Director B"]], cast: [[21, "Actor Loud"]], keywords: ["explosion", "heist"], runtime: 95 + i, rating: i % 3 ? 2 : 2.5, review: i < 4 ? "Boring plot, silly twist." : null });
for (let i = 0; i < 4; i++) SPEC.push({ id: 300 + i, title: `Comedy ${i}`, year: 1995 + i, genres: ["Comedy"], directors: [[3, "Director C"]], cast: [[31, "Actor Funny"]], keywords: ["satire"], runtime: 85, rating: 3.5, countries: ["France"], lang: "fr", langName: "French" });

export function fixture() {
  const db = emptyDb("t", NOW);
  const meta = {};
  const items = SPEC.map((s, i) => {
    meta[s.id] = slimMovie(detail(s.id, s), NOW);
    return { guid: `letterboxd-review-${s.id}`, kind: "review", title: s.title, year: s.year, tmdbId: s.id, rating: s.rating, rewatch: false, liked: s.rating === 5, watchedDate: `2024-${String((i % 12) + 1).padStart(2, "0")}-0${(i % 9) + 1}`, publishedAt: `2024-${String((i % 12) + 1).padStart(2, "0")}-10T12:00:00Z`, postedHour: i === 0 ? 2 : 20, review: s.review || null };
  });
  // A rewatch of Drama 0.
  items.push({ ...items[0], guid: "letterboxd-review-9999", rewatch: true, watchedDate: "2025-01-05", publishedAt: "2025-01-05T10:00:00Z", postedHour: 10 });
  applyRss(db, items, NOW);
  // Candidates
  const cands = [
    { id: 500, title: "Unseen A", year: 1978, genres: ["Drama"], directors: [[1, "Director A"]], cast: [[11, "Actor Warm"]], keywords: ["grief"], runtime: 120, va: 7.8, vc: 3000, src: [{ type: "fav", from: 100 }] },
    { id: 501, title: "Unseen B", year: 2015, genres: ["Action"], directors: [[2, "Director B"]], cast: [[21, "Actor Loud"]], keywords: ["explosion"], runtime: 110, va: 7.8, vc: 3000, src: [{ type: "fav", from: 200 }] },
    { id: 502, title: "New Director Drama", year: 1972, genres: ["Drama"], directors: [[7, "Director New"]], cast: [[11, "Actor Warm"]], keywords: ["character study", "grief"], runtime: 95, va: 7.4, vc: 600, src: [{ type: "gem" }, { type: "actor", person: 11, name: "Actor Warm" }] },
    { id: 503, title: "A Western", year: 1956, genres: ["Western"], directors: [[1, "Director A"]], cast: [[40, "Cowboy"]], keywords: ["grief"], runtime: 90, va: 7.9, vc: 900, src: [{ type: "stretch" }, { type: "classic" }] },
    { id: 504, title: "Already Seen", year: 1970, genres: ["Drama"], directors: [[1, "Director A"]], cast: [], keywords: [], runtime: 100, va: 8, vc: 100, src: [{ type: "fav", from: 100 }] },
    { id: 505, title: "On Watchlist", year: 1980, genres: ["Drama"], directors: [[1, "Director A"]], cast: [], keywords: ["grief"], runtime: 100, va: 8, vc: 5000, src: [{ type: "fav", from: 100 }] }
  ];
  for (const c of cands) meta[c.id] = slimMovie(detail(c.id, c), NOW);
  meta[504] = meta[100]; // "Already Seen" is Drama 0's id below
  const candidates = cands.map((c) => ({ id: c.id === 504 ? 100 : c.id, sources: c.src }));
  db.watchlist["on watchlist|1980"] = { key: "on watchlist|1980", title: "On Watchlist", year: 1980, tmdbId: 505 };
  return { db, meta, candidates };
}

