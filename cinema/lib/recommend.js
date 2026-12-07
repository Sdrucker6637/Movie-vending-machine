/* =========================================================
   Recommendation engine.
   ---------------------------------------------------------
   Candidates are gathered server-side by the sync job (TMDB
   recommendations for your favourites, filmographies of the
   people you rate highly, discover queries for your best
   genres, classics, hidden gems, short films...). Every
   candidate arrives with full TMDB metadata and the reasons it
   was gathered ("sources").

   Scoring happens here, in the browser, so likes/dislikes take
   effect immediately. A candidate's score is the weighted sum
   of your affinities for its genres, keywords, director, cast,
   decade, country and language (see taste.js), plus a small
   quality prior from TMDB's vote average and a bonus when TMDB
   itself links it to films you rated highly. Feedback is
   counted as half-weight extra ratings (like = your average +
   1★, dislike = your average - 1.5★); Hall of Fame films count
   once more.

   "Based on My Favorites" compares every candidate with your
   actual favourite films (similarity.js) and picks a varied
   list; Director / Actor Discovery recommend people
   (discover.js). Lists remember what they showed on previous
   days (fatigue.js) so they move on.
   ========================================================= */
import { affinities, localEvidence, rowFromMeta } from "./taste.js";
import { decadeOf, seededRandom, mean } from "./util.js";
import { runtimeCategory } from "./stats.js";
import { features, keywordIdf, similarity, describeShared } from "./similarity.js";
import { discoverPeople } from "./discover.js";
import { fatiguePenalty } from "./fatigue.js";

export { rowFromMeta };

export const MODES = [
  { id: "favorites", name: "Based on My Favorites", blurb: "Matched to the films you love most - your Hall of Fame, top ratings and likes - on themes, people, tone and style." },
  { id: "gems", name: "Hidden Gems", blurb: "Lesser-known films that fit your taste." },
  { id: "directors", name: "Director Discovery", blurb: "Directors you haven't explored much, whose films match your favourites' themes, genres and style." },
  { id: "actors", name: "Actor Discovery", blurb: "Actors and actresses you haven't followed yet, whose filmographies overlap with the films you enjoy." },
  { id: "stretch", name: "Outside My Comfort Zone", blurb: "Genres you rarely watch, chosen through a thread that leads back to your taste." },
  { id: "random", name: "Random Discovery", blurb: "One reel pulled from the good stuff, at random." },
  { id: "classics", name: "Forgotten Classics", blurb: "Older films - before 1976 - you might appreciate." },
  { id: "short", name: "Short and Sweet", blurb: "Recommendations under 100 minutes." }
];

const W = { genre: 0.9, keyword: 1.1, director: 1.3, actor: 0.8, decade: 0.35, country: 0.25, language: 0.25, runtimeBucket: 0.2 };

// ctx: { favorites: [film keys], feedback: { tmdbId: ±1 }, meta }
export function buildProfile(lib, ctx) {
  const c = ctx || {};
  const mu = lib.mean ?? 3;
  const extra = localEvidence(lib, c);
  const aff = affinities(lib, { extraRated: extra });
  // Genre share of what you watch, for the comfort-zone mode.
  const genreCount = new Map();
  for (const f of lib.films) for (const g of f.genres) genreCount.set(g, (genreCount.get(g) || 0) + 1);
  const total = lib.films.length || 1;
  const genreShare = new Map([...genreCount.entries()].map(([g, n]) => [g, n / total]));
  const directorSeen = new Map();
  for (const f of lib.films) for (const d of f.directors) directorSeen.set(d.id, (directorSeen.get(d.id) || 0) + 1);
  return { aff, mean: mu, genreShare, directorSeen, lib, favorites: (c.favorites || []).slice(), evidence: extra.length };
}

// The films "Based on My Favorites" is built from, each with a weight:
// Hall of Fame picks first, then films rated well above your average and
// liked films, nudged towards what you watched recently (taste drifts).
export function favouriteSeeds(lib, ctx) {
  const c = ctx || {};
  const mu = lib.mean ?? 3;
  const hof = new Set(c.favorites || []);
  const now = c.now ? Date.parse(c.now) : Date.now();
  const seeds = [];
  for (const f of lib.films) {
    if (!f.meta) continue;
    const inHof = hof.has(f.key) || (f.tmdbId && hof.has(f.tmdbId));
    const strong = f.rating !== null && f.rating >= Math.max(4, mu + 0.5);
    const liked = f.liked && f.rating !== null && f.rating >= mu;
    if (!inHof && !strong && !liked) continue;
    let w = inHof ? 1.6 : 0;
    if (f.rating !== null) w += Math.max(0.2, f.rating - mu) * 0.8;
    if (f.liked) w += 0.2;
    if (f.lastDate) {
      const days = Math.max(0, (now - Date.parse(f.lastDate)) / 86400000);
      if (Number.isFinite(days)) w += 0.45 * Math.exp(-days / 365);
    }
    seeds.push({ film: f, weight: w, hof: !!inHof });
  }
  seeds.sort((a, b) => b.weight - a.weight || String(a.film.key).localeCompare(String(b.film.key)));
  return seeds.slice(0, c.maxSeeds || 60);
}

function familyValues(m, fam) {
  switch (fam) {
    case "genre": return (m.genres || []).map((g) => ({ key: g, label: g }));
    case "keyword": return (m.keywords || []).map((k) => ({ key: k.name, label: k.name }));
    case "director": return (m.directors || []).map((d) => ({ key: d.id, label: d.name }));
    case "actor": return (m.cast || []).filter((c) => c.order === null || c.order < 6).map((c) => ({ key: c.id, label: c.name }));
    case "decade": return m.year ? [{ key: decadeOf(m.year), label: decadeOf(m.year) + "s" }] : [];
    case "country": return (m.countries || []).map((c) => ({ key: c, label: c }));
    case "language": { const l = m.languageName || m.language; return l ? [{ key: l, label: l }] : []; }
    case "runtimeBucket": return m.runtime ? [runtimeCategory(m.runtime)] : [];
    default: return [];
  }
}

export function scoreCandidate(profile, m, sources) {
  const contribs = [];
  let score = 0;
  for (const fam of Object.keys(W)) {
    const vals = familyValues(m, fam);
    const known = vals.map((v) => ({ v, g: profile.aff[fam].get(v.key) })).filter((x) => x.g && (x.g.rated > 0 || x.g.evidence > 0));
    if (!known.length) continue;
    // Mean of known affinities, with a mild boost when several line up.
    const avg = mean(known.map((x) => x.g.delta));
    const s = W[fam] * avg * Math.min(1.6, Math.sqrt(known.length));
    score += s;
    for (const x of known) contribs.push({ fam, key: x.v.key, label: x.v.label, delta: x.g.delta, n: x.g.rated, films: x.g.films, weight: (W[fam] * x.g.delta) / known.length });
  }
  // Quality prior: Bayesian TMDB vote average.
  const C = 6.6, k = 150;
  const va = m.voteAverage || 0, vc = m.voteCount || 0;
  const bayes = (va * vc + C * k) / (vc + k);
  score += (bayes - C) * 0.35;
  const favSources = (sources || []).filter((s) => s.type === "fav");
  if (favSources.length) score += Math.min(0.45, 0.15 * favSources.length);
  const predicted = Math.max(0.5, Math.min(5, profile.mean + score * 0.9));
  return { score, predicted, contribs, bayes };
}

/* ---------- Explanations ---------- */

function exampleTitles(profile, films, n) {
  const lib = profile.lib;
  return films.map((k) => lib.filmByKey.get(k)).filter((f) => f && f.rating !== null)
    .sort((a, b) => b.rating - a.rating).slice(0, n || 2);
}

const fmtStar = (r) => `${r}★`;

export function explain(profile, cand, scored, mode) {
  const out = [];
  const lib = profile.lib;
  const favs = (cand.sources || []).filter((s) => s.type === "fav")
    .map((s) => lib.films.find((f) => f.tmdbId === s.from)).filter((f) => f && f.rating !== null && f.rating >= Math.max(3.5, profile.mean + 0.25))
    .sort((a, b) => (b.rating || 0) - (a.rating || 0));
  if (favs.length) out.push(`TMDB pairs it with films you loved: ${favs.slice(0, 2).map((f) => `${f.title} (${fmtStar(f.rating)})`).join(" and ")}.`);

  const pos = scored.contribs.filter((c) => c.delta > 0.08).sort((a, b) => b.weight - a.weight);
  const used = new Set();
  for (const c of pos) {
    if (out.length >= 3) break;
    if (used.has(c.fam)) continue;
    const ex = exampleTitles(profile, c.films, 2);
    if (!ex.length) continue;
    used.add(c.fam);
    const exs = ex.map((f) => `${f.title} (${fmtStar(f.rating)})`).join(", ");
    if (c.fam === "director") out.push(`Directed by ${c.label}, whose films you rate highly - ${exs}.`);
    else if (c.fam === "actor") out.push(`Stars ${c.label}, a regular in films you enjoy - ${exs}.`);
    else if (c.fam === "keyword") out.push(`Built around “${c.label}”, a theme you rate ${(profile.mean + c.delta).toFixed(1)}★ on average (${c.n} films, e.g. ${exs}).`);
    else if (c.fam === "genre") out.push(`${c.label} is a genre you rate above your average - e.g. ${exs}.`);
    else if (c.fam === "decade") out.push(`From the ${c.label}, a decade that treats you well - e.g. ${exs}.`);
    else if (c.fam === "country") out.push(`Made in ${c.label}, like ${exs}.`);
    else if (c.fam === "language") out.push(`In ${c.label}, like ${exs}.`);
  }
  if (mode === "stretch") {
    const rare = (cand.meta.genres || []).filter((g) => (profile.genreShare.get(g) || 0) < 0.06);
    if (rare.length) out.unshift(`A step outside your usual: you've logged very few ${rare.join(" / ").toLowerCase()} films.`);
  }
  if (mode === "gems" && cand.meta.voteCount !== null) out.push(`Only ${cand.meta.voteCount.toLocaleString("en-US")} TMDB votes - not many people have found it yet.`);
  const actorSrc = (cand.sources || []).find((s) => s.type === "actor");
  if (mode === "actors" && actorSrc && !out.some((s) => s.includes(actorSrc.name || "~"))) out.push(`Features ${actorSrc.name}, an actor whose films you consistently rate well.`);
  if (!out.length) out.push(`A well-regarded film (${(cand.meta.voteAverage || 0).toFixed(1)}/10 on TMDB) that sits close to your overall taste.`);
  return out;
}

/* ---------- Based on My Favorites ---------- */

// Ranks pool items by how closely they resemble your favourite films, then
// picks a varied list: each favourite can anchor at most two picks, one
// film per director, and picks that repeat the genres/themes of earlier
// picks are pushed down (maximal marginal relevance).
function favouritesList(profile, pool, ctx, limit) {
  const c = ctx || {};
  const lib = profile.lib;
  const seeds = favouriteSeeds(lib, { favorites: profile.favorites, now: c.now });
  if (!seeds.length) return [];
  const idf = keywordIdf([...lib.films.map((f) => f.meta), ...pool.map((x) => x.meta)]);
  const seedF = seeds.map((s) => ({ ...s, f: features(s.film.meta) }));
  const seedIds = new Set(seeds.map((s) => s.film.tmdbId));
  const history = (c.history && c.history.favorites) || {};
  const ranked = [];
  for (const x of pool) {
    // Keep the crowd's weakest films out of a "you'll love this" list.
    if (x.bayes < 6.2) continue;
    const fx = features(x.meta);
    const hits = [];
    for (const s of seedF) {
      const sim = similarity(fx, s.f, idf);
      if (sim.score > 0.12) hits.push({ seed: s, sim, v: sim.score * s.weight });
    }
    if (!hits.length) continue;
    hits.sort((p, q) => q.v - p.v);
    const fav = hits[0].v + 0.5 * (hits[1] ? hits[1].v : 0) + 0.25 * (hits[2] ? hits[2].v : 0);
    const paired = x.sources.some((s) => s.type === "fav" && seedIds.has(s.from)) ? 0.15 : 0;
    // Fatigue is proportional, so it works whatever the scale of the scores.
    const total = (fav * 1.6 + paired + 0.35 * x.score) * (1 - Math.min(0.6, 0.6 * fatiguePenalty(history[x.id], c.today)));
    ranked.push({ x, fx, hits, total });
  }
  ranked.sort((p, q) => q.total - p.total || p.x.id - q.x.id);
  const top = ranked.slice(0, 200);
  const chosen = [];
  const anchorUse = new Map();
  const dirUse = new Set();
  // "Obvious" picks (same director or same series as the favourite behind
  // them) are capped at a third of the list so themes and tone get a say.
  const obvious = (r, h) => !!((h || r.hits[0]).sim.parts.directors.length || (h || r.hits[0]).sim.parts.collection);
  // The favourite a pick is credited to: its closest one that hasn't
  // already anchored two picks (and is still a reasonably close match).
  const anchorIdx = (r) => r.hits.findIndex((h, i) => i < 3 && (anchorUse.get(h.seed.film.key) || 0) < 2 && h.v >= r.hits[0].v * 0.5);
  const maxObvious = Math.max(1, Math.ceil(limit / 3));
  let obviousUsed = 0;
  while (chosen.length < limit && top.length) {
    let best = -1, bestV = -Infinity;
    for (let i = 0; i < top.length; i++) {
      const r = top[i];
      const ai = anchorIdx(r);
      if (ai < 0) continue;
      const d = r.x.meta.directors && r.x.meta.directors[0] ? r.x.meta.directors[0].id : null;
      if (d !== null && dirUse.has(d)) continue;
      if (obviousUsed >= maxObvious && obvious(r, r.hits[ai]) && top.some((o) => !obvious(o))) continue;
      let redund = 0;
      for (const ch of chosen) {
        const gs = [...r.fx.genres].filter((g) => ch.fx.genres.has(g)).length / Math.max(1, Math.min(r.fx.genres.size, ch.fx.genres.size));
        const ks = [...r.fx.keywords].filter((k) => ch.fx.keywords.has(k)).length / Math.max(1, Math.min(r.fx.keywords.size, ch.fx.keywords.size));
        redund = Math.max(redund, 0.6 * gs + 0.4 * ks);
      }
      const v = r.total - 0.45 * redund * Math.max(0.5, r.total);
      if (v > bestV) { bestV = v; best = i; }
    }
    if (best < 0) break;
    const r = top.splice(best, 1)[0];
    const ai = anchorIdx(r);
    if (ai > 0) r.hits = [r.hits[ai], ...r.hits.filter((_, i) => i !== ai)];
    const anchor = r.hits[0].seed.film.key;
    anchorUse.set(anchor, (anchorUse.get(anchor) || 0) + 1);
    const d = r.x.meta.directors && r.x.meta.directors[0] ? r.x.meta.directors[0].id : null;
    if (d !== null) dirUse.add(d);
    if (obvious(r)) obviousUsed++;
    chosen.push(r);
  }
  return chosen.map((r) => ({ ...r.x, favScore: r.total, because: r.hits.slice(0, 3).map((h) => ({ key: h.seed.film.key, title: h.seed.film.title, rating: h.seed.film.rating, hof: h.seed.hof, sim: h.sim.score, shared: h.sim.parts })), reasons: favouriteReasons(profile, r) }));
}

function favouriteReasons(profile, r) {
  const out = [];
  const [h1, h2] = r.hits;
  const name = (s) => `${s.film.title}${s.film.rating !== null ? ` (${fmtStar(s.film.rating)})` : ""}`;
  const d1 = describeShared(h1.sim.parts);
  out.push(`Because you ${h1.seed.hof ? "put" : "loved"} ${name(h1.seed)}${h1.seed.hof ? " in your Hall of Fame" : ""}${d1 ? `: it shares ${d1}.` : "."}`);
  if (h2 && h2.seed.film.key !== h1.seed.film.key && h2.v > h1.v * 0.55) {
    const d2 = describeShared(h2.sim.parts);
    out.push(`Also close to ${name(h2.seed)}${d2 ? ` - ${d2}` : ""}.`);
  }
  const taste = explain(profile, r.x, r.x, "favorites").filter((t) => !/^TMDB pairs/.test(t) && !out.some((o) => o.includes(t.slice(0, 30))));
  if (taste[0] && !/^A well-regarded/.test(taste[0])) out.push(taste[0]);
  return out.slice(0, 3);
}

/* ---------- Modes ---------- */

export function recommend(lib, candidates, meta, ctx) {
  const c = ctx || {};
  const mode = c.mode || "favorites";
  const limit = c.limit || 12;
  const profile = c.profile || buildProfile(lib, { ...c, meta });
  const watched = new Set(lib.films.map((f) => f.tmdbId).filter(Boolean));
  for (const id of c.localWatched || []) watched.add(Number(id));
  const watchlist = new Set([...(c.watchlistIds || []), ...(c.localWatchlist || [])].map(Number));
  const disliked = new Set(Object.entries(c.feedback || {}).filter(([, v]) => v < 0).map(([k]) => Number(k)));

  let pool = [];
  const dupes = new Set();
  for (const cand of candidates || []) {
    const m = meta[cand.id];
    if (!m || !m.title || dupes.has(cand.id)) continue;
    dupes.add(cand.id);
    if (!c.includeWatched && watched.has(cand.id)) continue;
    if (!c.includeWatchlist && watchlist.has(cand.id)) continue;
    if (disliked.has(cand.id)) continue;
    if (m.genres && m.genres.includes("TV Movie") && !(cand.sources || []).some((s) => s.type === "fav")) continue;
    if (m.genres && m.genres.includes("Documentary") && !(profile.genreShare.get("Documentary") > 0.03) && mode !== "stretch") continue;
    const scored = scoreCandidate(profile, m, cand.sources);
    pool.push({ id: cand.id, meta: m, sources: cand.sources || [], ...scored });
  }

  if (mode === "favorites") return { profile, items: favouritesList(profile, pool, c, limit) };
  if (mode === "directors" || mode === "actors") {
    const role = mode === "directors" ? "director" : "actor";
    const people = discoverPeople(lib, pool, profile, { ...c, limit }, role);
    return { profile, people, items: people.map((p) => ({ ...p.intro, person: p, reasons: p.reasons })) };
  }

  const has = (x, t) => x.sources.some((s) => s.type === t);
  const year = (x) => x.meta.year || 9999;
  switch (mode) {
    case "gems": pool = pool.filter((x) => (x.meta.voteCount || 0) >= 25 && (x.meta.voteCount || 0) <= 1500 && (x.meta.voteAverage || 0) >= 6.6); break;
    case "stretch": {
      pool = pool.filter((x) => {
        const gs = x.meta.genres || [];
        if (!gs.length) return false;
        const rare = gs.filter((g) => (profile.genreShare.get(g) || 0) < 0.06);
        // A thread back to your taste: a liked person or theme.
        const thread = x.contribs.some((cc) => (cc.fam === "director" || cc.fam === "actor" || cc.fam === "keyword") && cc.delta > 0.1);
        return rare.length >= 1 && (thread || x.bayes >= 7.4);
      });
      break;
    }
    case "classics": pool = pool.filter((x) => year(x) <= 1975 && (x.meta.voteCount || 0) >= 40); break;
    case "short": pool = pool.filter((x) => x.meta.runtime && x.meta.runtime < 100 && x.meta.runtime >= 40); break;
    case "fav-sourced": pool = pool.filter((x) => has(x, "fav") || has(x, "director-more")); break;
    default: break;
  }

  // Lists move on from what they showed on earlier days.
  const hist = (c.history && c.history[mode]) || null;
  const rank = (x) => x.score - (hist ? fatiguePenalty(hist[x.id], c.today) : 0);
  pool.sort((a, b) => rank(b) - rank(a) || (b.meta.voteCount || 0) - (a.meta.voteCount || 0) || a.id - b.id);

  if (mode === "random") {
    const rnd = seededRandom(c.seed || Date.now());
    const top = pool.slice(0, 80);
    if (!top.length) return { profile, items: [] };
    // Weighted towards better matches, but anything in the top 80 can come up.
    const weights = top.map((x, i) => 1 / Math.sqrt(i + 1));
    let t = rnd() * weights.reduce((s, w) => s + w, 0);
    let pick = top[0];
    for (let i = 0; i < top.length; i++) { t -= weights[i]; if (t <= 0) { pick = top[i]; break; } }
    pool = [pick];
  }

  // Variety: no more than two picks per director in one list.
  const perDir = new Map();
  const items = [];
  for (const x of pool) {
    const d = x.meta.directors && x.meta.directors[0] ? x.meta.directors[0].id : null;
    if (d !== null) {
      const n = perDir.get(d) || 0;
      if (n >= 2) continue;
      perDir.set(d, n + 1);
    }
    items.push({ ...x, reasons: explain(profile, x, x, mode) });
    if (items.length >= limit) break;
  }
  return { profile, items };
}

// Completely random pick from the whole candidate pool (the secret button).
export function wildcard(lib, candidates, meta, seed) {
  const watched = new Set(lib.films.map((f) => f.tmdbId).filter(Boolean));
  const pool = (candidates || []).filter((c) => meta[c.id] && !watched.has(c.id));
  if (!pool.length) return null;
  const rnd = seededRandom(seed || Date.now());
  const c = pool[Math.floor(rnd() * pool.length)];
  return { id: c.id, meta: meta[c.id], sources: c.sources };
}
