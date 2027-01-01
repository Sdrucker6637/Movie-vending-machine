/* =========================================================
   Wrapped: one calendar year of the diary, boiled down to the
   facts the story in ui/wrapped.js tells. Pure functions over
   buildLibrary() output. Anything the year can't support (no
   reviews, no runtimes, no clear favourite) comes back null or
   empty, and the story leaves that card out.
   ========================================================= */
import { applyFilters, overview, genreStats, directorStats, actorStats, timeStats, decadeStats, worldStats, rewatchStats, ratingDistribution, contrarian } from "./stats.js";
import { analyzeReviewLanguage, reviewCorpus, termPolarity } from "./reviewlang.js";
import { mean, stdev } from "./util.js";

export const MIN_WRAPPED = 5; // dated diary entries a year needs
const yearOf = (v) => (v.date ? Number(v.date.slice(0, 4)) : null);

// Years with a Wrapped, newest first. The current year joins in December.
export function wrappedYears(lib, now) {
  const d = now ? new Date(now) : new Date();
  const counts = new Map();
  for (const v of lib.viewings) { const y = yearOf(v); if (y) counts.set(y, (counts.get(y) || 0) + 1); }
  return [...counts].filter(([y, n]) => n >= MIN_WRAPPED && (y < d.getFullYear() || (y === d.getFullYear() && d.getMonth() === 11)))
    .map(([y]) => y).sort((a, b) => b - a);
}

/* ---------- Personality ---------- */

const any = (f, list) => list.some((g) => f.genres.includes(g));

// Each type scores (share of the year's films) / (share that would make it
// a defining habit). The highest score wins; `why` states the plain fact.
const TYPES = [
  { id: "time", name: "Time Traveler", art: "hourglass", at: 0.18, hit: (f) => f.year && f.year < 1980, why: (n) => `${n} made before 1980`, line: "New releases can wait. You'd rather see what all the fuss was about the first time round." },
  { id: "globe", name: "Globetrotter", art: "globe", at: 0.25, hit: (f) => f.language && f.language !== "English", why: (n) => `${n} not in English`, line: "You read subtitles faster than most people read menus." },
  { id: "epic", name: "Marathon Sitter", art: "clock", at: 0.22, hit: (f) => f.runtime >= 150, why: (n) => `${n} ran 2½ hours or more`, line: "You see a three-hour runtime and buy the large popcorn." },
  { id: "new", name: "First-Nighter", art: "calendar", at: 0.4, hit: (f, y) => f.year && f.year >= y - 1, why: (n) => `${n} were new releases`, line: "If the paint on the poster is still wet, you've already got a seat." },
  { id: "comic", name: "Front-Row Giggler", art: "encore", at: 0.45, hit: (f) => any(f, ["Comedy"]), why: (n) => `${n} were comedies`, line: "You came to laugh, and you brought the whole row with you." },
  { id: "thrill", name: "Thrill-Seeker", art: "marathon", at: 0.5, hit: (f) => any(f, ["Action", "Thriller", "Horror"]), why: (n) => `${n} were action, thrillers or horror`, line: "A quiet evening, to you, is one with only a single explosion." },
  { id: "dream", name: "Daydreamer", art: "moon", at: 0.45, hit: (f) => any(f, ["Fantasy", "Science Fiction", "Animation"]), why: (n) => `${n} were fantasy, sci-fi or animated`, line: "The real world is fine, but have you seen the other ones?" },
  { id: "romance", name: "Romantic", art: "star", at: 0.32, hit: (f) => any(f, ["Romance"]), why: (n) => `${n} were romances`, line: "You still believe two strangers on a train might just talk all night." },
  { id: "drama", name: "Dramatist", art: "quill", at: 0.65, hit: (f) => any(f, ["Drama"]), why: (n) => `${n} were dramas`, line: "You don't go to the pictures to relax. You go to feel something." }
];

function temperament(L, liked) {
  const r = L.films.filter((f) => f.rating !== null).map((f) => f.rating);
  const avg = mean(r), sd = stdev(r) ?? 0;
  const avgWhy = avg === null ? null : `${avg.toFixed(1)}★ average rating`;
  const likedWhy = `a heart for ${Math.round(liked * 100)}% of them`;
  if (avg === null) return { name: "Mysterious", why: "Not one rating given" };
  if (avg >= 4) return { name: "Starry-Eyed", why: avgWhy };
  if (avg < 2.9) return { name: "Hard-to-Please", why: avgWhy };
  if (sd >= 1.15) return { name: "All-or-Nothing", why: `Ratings from ${Math.min(...r)}★ to ${Math.max(...r)}★` };
  if (avg >= 3.5 && liked >= 0.65) return { name: "Big-Hearted", why: `${avgWhy[0].toUpperCase()}${avgWhy.slice(1)}, and ${likedWhy}` };
  if (avg < 3.45) return { name: "Discerning", why: avgWhy };
  return { name: "Even-Handed", why: avgWhy };
}

export function personality(L, year) {
  const n = L.films.length;
  const scored = TYPES.map((t) => { const c = L.films.filter((f) => t.hit(f, year)).length; return { ...t, count: c, score: n ? c / n / t.at : 0 }; }).sort((a, b) => b.score - a.score);
  const top = scored[0];
  const mood = temperament(L, n ? L.films.filter((f) => f.liked).length / n : 0);
  const facts = scored.slice(0, 2).filter((t) => t.count).map((t) => `${t.why(t.count)}`);
  if (top.score < 0.75) return { id: "omnivore", name: `${mood.name} Omnivore`, art: "compass", line: "No rut, no rules. Whatever's on the marquee, you'll take one ticket.", why: [mood.why, ...facts] };
  return { id: top.id, name: `${mood.name} ${top.name}`, art: top.art, line: top.line, why: [facts[0], mood.why, facts[1]].filter(Boolean) };
}

/* ---------- Review words ---------- */

const GLUE = new Set("a an and are as at be been but by can did do does done for from get gets got had has have he her him his how i i'm i'd i've if in into is it it's its just like me more most my no not of off on one or our out over really she so some such than that that's the their them then there these they this those though to too up us very was we were what when where which who will with would you your you're think feel feels felt movie movies film films scene scenes feeling watch watching ever bit little lot kind pretty quite also because about all only even first second last way thing things makes make made".split(" "));

// The two-word phrase that turns up in the most reviews (at least 3).
export function catchphrase(corpus) {
  const docs = new Map();
  for (const r of corpus) {
    const names = new Set([r.title, ...((r.film.meta && [...r.film.meta.cast, ...r.film.meta.directors].map((p) => p.name)) || [])].join(" ").toLowerCase().match(/[a-zà-ÿ']+/g) || []);
    const seen = new Set();
    for (const clause of r.text.toLowerCase().replace(/[’‘]/g, "'").split(/[^a-zà-ÿ'\s-]+/)) {
      const w = clause.split(/[\s-]+/).filter(Boolean);
      for (let i = 0; i + 1 < w.length; i++) {
        if ([w[i], w[i + 1]].some((x) => x.length < 3 || GLUE.has(x) || names.has(x))) continue;
        seen.add(w[i] + " " + w[i + 1]);
      }
    }
    for (const p of seen) docs.set(p, (docs.get(p) || 0) + 1);
  }
  const best = [...docs].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return best && best[1] >= 3 ? { phrase: best[0], reviews: best[1] } : null;
}

// Short, punchy lines from the reviews, the way a poster quotes its critics.
// One per film; reviews marked as containing spoilers are never quoted.
export function blurbs(corpus, n) {
  const all = [];
  for (const r of corpus) {
    if (r.spoilers || r.rating === null) continue;
    const text = r.text.replace(/\s+/g, " ").trim();
    (text.match(/[^.!?]+[.!?]+/g) || []).forEach((raw, i) => {
      const s = raw.trim();
      const words = s.split(" ").length;
      if (words < 2 || words > 13 || !/^[A-ZÀ-Þ]/.test(s) || /\d|["“”]/.test(s)) return;
      const pol = Math.max(0, ...(s.toLowerCase().match(/[a-zà-ÿ'-]+/g) || []).map((w) => Math.abs(termPolarity(w))));
      const vague = (/^(it|he|she|they|also|but|and|this one|that)\b/i.test(s) ? 1.2 : 0) + (/\b(movie|film)\b/i.test(s) ? 2.5 : 0);
      all.push({ text: s, film: r.film, rating: r.rating, score: (s.includes("!") ? 2 : 0) + (/[A-Z]{4}/.test(s) ? 1 : 0) + (words <= 5 ? 1 : 0) + pol + (i === 0 ? 0.6 : 0) + Math.abs(r.rating - 3) / 3 - vague - words / 12 });
    });
  }
  all.sort((a, b) => b.score - a.score || a.film.title.localeCompare(b.film.title));
  const out = [], used = new Set();
  const take = (ok, max) => { for (const b of all) { if (out.length >= max) break; if (!used.has(b.film.key) && ok(b)) { used.add(b.film.key); out.push(b); } } };
  take((b) => b.rating >= 3, n - 1);
  take((b) => b.rating < 3, n); // leave room for one pan
  take(() => true, n);
  return out;
}

/* ---------- The whole year ---------- */

const leaders = (list, min) => {
  if (!list.length || list[0].count < min) return null;
  const tied = list.filter((x) => x.count === list[0].count).sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0) || a.label.localeCompare(b.label));
  return { ...tied[0], tied: tied.slice(1) };
};

export function buildWrapped(lib, year, now) {
  const L = applyFilters(lib, { year });
  if (L.viewings.length < MIN_WRAPPED) return null;
  // "In this year" means this year's viewings, not the film's whole history.
  L.films = L.films.map((f) => {
    const vs = f.viewings.filter((v) => yearOf(v) === year);
    const rated = vs.filter((v) => v.rating !== null && v.rating !== undefined);
    return { ...f, rating: rated.length ? rated[rated.length - 1].rating : f.rating, viewings: vs, views: vs.length, reviews: vs.filter((v) => v.review) };
  });
  const byKey = new Map(L.films.map((f) => [f.key, f]));
  L.filmByKey = byKey;
  const filmsOf = (keys) => keys.map((k) => byKey.get(k)).filter(Boolean).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  const d = now ? new Date(now) : new Date();

  const o = overview(L, now), t = timeStats(L), rw = rewatchStats(L), g = genreStats(L);
  const dated = [...L.viewings].sort((a, b) => a.date.localeCompare(b.date));
  const timed = L.films.filter((f) => f.runtime).sort((a, b) => b.runtime - a.runtime);
  const aged = L.films.filter((f) => f.year).sort((a, b) => a.year - b.year);
  const monthCounts = new Array(12).fill(0);
  for (const v of L.viewings) monthCounts[Number(v.date.slice(5, 7)) - 1]++;
  const topOf = (arr) => { const m = Math.max(...arr); return { value: m, at: arr.map((x, i) => (x === m ? i : -1)).filter((i) => i >= 0) }; };

  const rated = L.films.filter((f) => f.rating !== null).sort((a, b) => b.rating - a.rating || (b.liked - a.liked) || a.title.localeCompare(b.title));
  const best = rated.length ? rated.filter((f) => f.rating === rated[0].rating) : [];
  const next = rated.find((f) => f.rating < (rated[0] || {}).rating);

  // Hot takes: at least a full star from the crowd (half a star above, since
  // ratings bunch up near the top of the scale).
  const c = contrarian(L, 3);
  const guilty = rated.filter((f) => f.liked && f.rating <= 2).sort((a, b) => a.rating - b.rating)[0] || null;
  const above = c.above.filter((f) => f.gap >= 0.5), below = c.below.filter((f) => f.gap <= -1 && !(guilty && f.key === guilty.key));

  const corpus = reviewCorpus(L);
  const counts = corpus.map((r) => ({ film: r.film, words: r.text.trim().split(/\s+/).length })).sort((a, b) => b.words - a.words);
  const lang = corpus.length ? analyzeReviewLanguage({ ...L, mean: lib.mean }) : null;
  const director = leaders(directorStats(L).mostWatched, 2), actor = leaders(actorStats(L).mostWatched, 2);

  return {
    year, soFar: year === d.getFullYear() && d.getMonth() < 11,
    viewings: L.viewings.length, films: L.films.length, rewatches: rw.rewatches,
    first: dated[0], last: dated[dated.length - 1],
    hours: o.hours, missingRuntime: o.missingRuntime, longest: timed[0] || null, shortest: timed.length > 1 ? timed[timed.length - 1] : null,
    months: monthCounts, topMonth: topOf(monthCounts), weekdays: t.weekday, topWeekday: topOf(t.weekday),
    genres: g.mostWatched.slice(0, 5).map((x) => ({ label: x.label, count: x.count, avg: x.avg })),
    director: director && { ...director, films: filmsOf(director.films) },
    actor: actor && { ...actor, films: filmsOf(actor.films) },
    oldest: aged[0] || null, newest: aged[aged.length - 1] || null,
    decades: decadeStats(L).map((x) => ({ key: x.key, count: x.count })),
    languages: worldStats(L).languages.map((x) => ({ label: x.label, count: x.count })),
    average: L.films.some((f) => f.rating !== null) ? mean(rated.map((f) => f.rating)) : null,
    ratings: ratingDistribution(L).buckets.map((b) => ({ key: b.key, count: b.count })), ratedCount: rated.length,
    liked: L.films.filter((f) => f.liked).length,
    above, below, guilty,
    reviews: corpus.length, words: counts.reduce((a, x) => a + x.words, 0), wordiest: counts[0] || null,
    catchphrase: catchphrase(corpus), loveWords: lang ? lang.raves.slice(0, 5).map((x) => x.term) : [], grumbles: lang ? lang.pans.filter((x) => x.term.split(" ").some((w) => termPolarity(w) < 0)).slice(0, 3).map((x) => x.term) : [],
    blurbs: blurbs(corpus, 3),
    personality: personality(L, year),
    best, runnersUp: next ? rated.filter((f) => f.rating === next.rating) : []
  };
}
