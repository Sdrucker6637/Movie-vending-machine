/* =========================================================
   Director and Actor Discovery.
   ---------------------------------------------------------
   Both modes recommend *people*, never films with a person
   attached as an afterthought:

   - Director Discovery looks only at TMDB "Director" crew
     credits; Actor Discovery only at top-billed cast credits
     (and never at the director of the same film, so a cameo by
     the director doesn't make them an "actor" pick).
   - A person qualifies when you've seen at most one of their
     films ("haven't explored much").
   - They are ranked by how well their unseen films fit your
     taste (the same scoring the other picks use), with a bonus
     when the one film of theirs you saw went down well, and a
     penalty when it didn't. Their films' shared themes and
     genres explain the pick.
   - Optional TMDB person details from the sync job
     (people.json → discover) add a photo, a short biography and
     a role-specific filmography. When those say the person is
     the other kind (an actor known for acting listed as a
     director, or vice versa) the pick is dropped.
   ========================================================= */
import { fatiguePenalty } from "./fatigue.js";

export const ROLES = { director: "director", actor: "actor" };

function creditsOf(m, role) {
  if (role === "director") return (m.directors || []).map((d) => ({ id: d.id, name: d.name }));
  const dirIds = new Set((m.directors || []).map((d) => d.id));
  return (m.cast || []).filter((c) => (c.order === null || c.order === undefined || c.order < 6) && !dirIds.has(c.id)).map((c) => ({ id: c.id, name: c.name, order: c.order }));
}

function libCredits(f, role) {
  if (role === "director") return f.directors || [];
  return (f.cast || []).filter((c) => c.order === null || c.order === undefined || c.order < 8);
}

// Info is the role-specific record from people.json (discover.directors /
// discover.actors), or undefined. Returns false when TMDB says this person
// isn't really the requested kind.
export function roleMatches(info, role) {
  if (!info) return true;
  if (info.role && info.role !== role) return false;
  const kf = info.knownFor || null;
  const credits = (info.filmography || []).length;
  if (role === "actor" && kf === "Directing") return false;
  if (role === "actor" && kf && kf !== "Acting" && credits < 3) return false;
  if (role === "director" && kf === "Acting" && credits < 2) return false;
  if (role === "director" && info.filmography && credits === 0) return false;
  return true;
}

// pool: scored candidates from recommend() (already free of watched,
// watchlisted and disliked films). Returns ranked people.
export function discoverPeople(lib, pool, profile, ctx, role) {
  const c = ctx || {};
  const mu = profile.mean;
  const info = (c.peopleInfo && c.peopleInfo[role === "director" ? "directors" : "actors"]) || {};
  const history = (c.history && c.history[role === "director" ? "directors" : "actors"]) || {};
  const today = c.today || null;

  const seen = new Map();
  for (const f of lib.films) for (const p of libCredits(f, role)) {
    if (!seen.has(p.id)) seen.set(p.id, []);
    if (!seen.get(p.id).includes(f)) seen.get(p.id).push(f);
  }

  const people = new Map();
  for (const x of pool) {
    for (const p of creditsOf(x.meta, role)) {
      if ((seen.get(p.id) || []).length > 1) continue;
      if (!people.has(p.id)) people.set(p.id, { id: p.id, name: p.name, films: [] });
      const e = people.get(p.id);
      if (!e.films.some((y) => y.id === x.id)) e.films.push(x);
    }
  }

  const out = [];
  for (const e of people.values()) {
    const inf = info[e.id];
    if (!roleMatches(inf, role)) continue;
    const films = e.films.sort((a, b) => b.score - a.score);
    const seenFilms = (seen.get(e.id) || []).filter((f) => f.rating !== null);
    const seenFilm = seenFilms[0] || null;
    if (role === "actor" && films.length < 2 && !(seenFilm && seenFilm.rating >= mu)) continue;
    let fit = films[0].score + 0.4 * Math.max(0, films[1] ? films[1].score : 0) + 0.2 * Math.max(0, films[2] ? films[2].score : 0);
    if (seenFilm) fit += (seenFilm.rating - mu) * 0.45;
    // Their wider filmography (from TMDB) overlapping films you love.
    const loved = new Set(lib.films.filter((f) => f.rating !== null && f.rating >= mu + 0.5 && f.tmdbId).map((f) => f.tmdbId));
    const overlap = inf && inf.filmography ? inf.filmography.filter((x) => loved.has(x.id)) : [];
    fit += Math.min(0.3, 0.15 * overlap.length);
    fit -= fatiguePenalty(history[e.id], today);
    out.push({ ...e, role, films, seenFilm, info: inf || null, overlap, fit });
  }
  out.sort((a, b) => b.fit - a.fit || b.films.length - a.films.length || a.id - b.id);

  // Variety: a film introduces at most one person, and a pick list never
  // leans on a single genre for more than half of its people.
  const picked = [];
  const usedIntro = new Set();
  const genreUse = new Map();
  const limit = c.limit || 12;
  for (const p of out) {
    const intro = p.films.find((x) => !usedIntro.has(x.id));
    if (!intro) continue;
    const g = (intro.meta.genres || [])[0] || "?";
    if ((genreUse.get(g) || 0) >= Math.max(2, Math.ceil(limit / 2))) continue;
    usedIntro.add(intro.id);
    genreUse.set(g, (genreUse.get(g) || 0) + 1);
    picked.push({ ...p, intro, reasons: personReasons(profile, p, intro, role) });
    if (picked.length >= limit) break;
  }
  return picked;
}

function personReasons(profile, p, intro, role) {
  const out = [];
  const mu = profile.mean;
  const noun = role === "director" ? "Directed" : "Starred in";
  const others = p.films.filter((x) => x.id !== intro.id).slice(0, 2);
  // Themes / genres you rate well that run through their films.
  const tally = new Map();
  for (const x of p.films.slice(0, 5)) {
    for (const cc of x.contribs || []) {
      if (!(cc.fam === "keyword" || cc.fam === "genre") || cc.delta <= 0.08) continue;
      const k = cc.fam + ":" + cc.key;
      const t = tally.get(k) || { ...cc, hits: 0 };
      t.hits++;
      tally.set(k, t);
    }
  }
  const themes = [...tally.values()].sort((a, b) => b.hits - a.hits || b.delta - a.delta).slice(0, 3);
  if (themes.length) out.push(`Their work runs on ${themes.map((t) => (t.fam === "keyword" ? `“${t.label}”` : t.label.toLowerCase())).join(", ")} - ${themes.length > 1 ? "things" : "something"} you rate ${(mu + themes[0].delta).toFixed(1)}★ on average.`);
  out.push(`${noun} ${intro.meta.title} (${intro.meta.year || "?"})${others.length ? ` and ${others.map((x) => x.meta.title).join(", ")}` : ""} - predicted ≈ ${intro.predicted.toFixed(1)}★ for you.`);
  if (p.seenFilm) out.push(p.seenFilm.rating >= mu ? `You've seen one already and liked it: ${p.seenFilm.title} (${p.seenFilm.rating}★).` : `You've only seen ${p.seenFilm.title} (${p.seenFilm.rating}★) - these suit you better.`);
  else out.push(`You haven't seen any of their films yet.`);
  if (p.overlap.length) out.push(`Also behind ${p.overlap.slice(0, 2).map((x) => x.title).join(" and ")}, which you love.`);
  return out.slice(0, 4);
}
