/* =========================================================
   Film-to-film similarity.
   ---------------------------------------------------------
   Used by "Based on My Favorites": every candidate is compared
   with each of your favourite films on what they actually
   share - genres, TMDB keywords (themes and subject matter,
   weighted so rare keywords count more than "based on novel"),
   director, writers, lead cast, tone, era, language, franchise
   and length. The breakdown doubles as the explanation.
   ========================================================= */
import { LEX } from "./taste.js";

// Tone / atmosphere / narrative-style tags derived from genres and keywords.
const TONES = {
  emotional: { label: "emotional", genres: LEX.emotional.genres, keywords: LEX.emotional.keywords },
  comedic: { label: "comic", genres: LEX.comedic.genres, keywords: LEX.comedic.keywords },
  character: { label: "character-driven", genres: LEX.character.genres, keywords: LEX.character.keywords },
  plot: { label: "plot-driven", genres: LEX.plot.genres, keywords: LEX.plot.keywords },
  experimental: { label: "unconventional", genres: [], keywords: LEX.experimental.keywords },
  dark: { label: "dark", genres: ["Horror"], keywords: ["revenge", "murder", "violence", "dystopia", "serial killer", "brutality", "war crimes", "nihilism", "drug addiction", "corruption", "genocide", "holocaust (shoah)", "torture", "psychological thriller", "neo-noir", "film noir"] },
  epic: { label: "epic", genres: ["War", "History", "Adventure"], keywords: ["epic", "battle", "world war ii", "world war i", "historical drama", "period drama", "empire", "ancient rome", "biography"] },
  light: { label: "light-hearted", genres: ["Family", "Animation", "Music"], keywords: ["feel-good", "heartwarming", "friendship", "musical", "whimsical", "coming of age"] },
  tense: { label: "tense", genres: ["Thriller"], keywords: ["suspense", "race against time", "survival", "hostage", "chase", "paranoia", "conspiracy"] }
};

export function toneTags(m) {
  const genres = new Set(m.genres || []);
  const kws = new Set((m.keywords || []).map((k) => (typeof k === "string" ? k : k.name)));
  const out = new Set();
  for (const [id, t] of Object.entries(TONES)) {
    if (t.genres.some((g) => genres.has(g)) || t.keywords.some((k) => kws.has(k))) out.add(id);
  }
  if (m.runtime && m.runtime >= 150) out.add("epic");
  return out;
}
export const toneLabel = (id) => (TONES[id] ? TONES[id].label : id);

export function features(m) {
  return {
    id: m.id,
    title: m.title,
    genres: new Set(m.genres || []),
    keywords: new Set((m.keywords || []).map((k) => (typeof k === "string" ? k : k.name))),
    directors: new Map((m.directors || []).map((d) => [d.id, d.name])),
    writers: new Map((m.writers || []).map((d) => [d.id, d.name])),
    cast: new Map((m.cast || []).filter((c) => c.order === null || c.order === undefined || c.order < 6).map((c) => [c.id, c.name])),
    tone: toneTags(m),
    year: m.year || null,
    language: m.language || null,
    collection: m.collection || null,
    runtime: m.runtime || null
  };
}

// Inverse document frequency of keywords over every film we know about, so
// a shared "grief" says more than a shared "based on novel or book".
export function keywordIdf(metas) {
  const df = new Map();
  let n = 0;
  for (const m of metas) {
    if (!m) continue;
    n++;
    for (const k of new Set((m.keywords || []).map((x) => (typeof x === "string" ? x : x.name)))) df.set(k, (df.get(k) || 0) + 1);
  }
  const idf = new Map();
  for (const [k, d] of df) idf.set(k, Math.log(1 + n / d));
  idf.default = Math.log(1 + n);
  return idf;
}

const jacc = (a, b) => {
  if (!a.size || !b.size) return 0;
  let i = 0;
  for (const x of a) if (b.has(x)) i++;
  return i / (a.size + b.size - i);
};
const shared = (a, b) => {
  const out = [];
  for (const [id, name] of a) if (b.has(id)) out.push(name);
  return out;
};

export const SIM_W = { keywords: 1.4, genres: 0.8, directors: 1.1, writers: 0.45, cast: 0.7, tone: 0.6, era: 0.25, language: 0.2, collection: 0.6, runtime: 0.1 };
const SIM_MAX = Object.values(SIM_W).reduce((s, x) => s + x, 0);

// Returns { score in 0..1, parts } - parts say what the two films share.
export function similarity(a, b, idf) {
  let kwShared = [], kwDot = 0, wa = 0, wb = 0;
  const w = (k) => (idf && idf.get(k)) || (idf && idf.default) || 1;
  for (const k of a.keywords) { const x = w(k); wa += x * x; if (b.keywords.has(k)) { kwDot += x * x; kwShared.push(k); } }
  for (const k of b.keywords) { const x = w(k); wb += x * x; }
  const kw = wa && wb ? kwDot / Math.sqrt(wa * wb) : 0;
  const g = jacc(a.genres, b.genres);
  const dirs = shared(a.directors, b.directors);
  const wr = shared(a.writers, b.writers);
  const cast = shared(a.cast, b.cast);
  const tone = jacc(a.tone, b.tone);
  const era = a.year && b.year ? Math.max(0, 1 - Math.abs(a.year - b.year) / 30) : 0;
  const lang = a.language && b.language && a.language === b.language ? 1 : 0;
  const coll = a.collection && b.collection && a.collection === b.collection ? 1 : 0;
  const rt = a.runtime && b.runtime ? Math.max(0, 1 - Math.abs(a.runtime - b.runtime) / 60) : 0;
  const raw = SIM_W.keywords * Math.min(1, kw * 1.6) + SIM_W.genres * g + SIM_W.directors * (dirs.length ? 1 : 0) + SIM_W.writers * (wr.length ? 1 : 0) +
    SIM_W.cast * Math.min(1, cast.length / 2) + SIM_W.tone * tone + SIM_W.era * era + SIM_W.language * lang + SIM_W.collection * coll + SIM_W.runtime * rt;
  kwShared = kwShared.sort((x, y) => w(y) - w(x));
  const toneShared = [...a.tone].filter((t) => b.tone.has(t));
  return {
    score: raw / SIM_MAX,
    parts: { keywords: kwShared, genres: [...a.genres].filter((x) => b.genres.has(x)), directors: dirs, writers: wr, cast, tone: toneShared, collection: coll ? a.collection : null, kw, g, era }
  };
}

// One sentence on what a candidate shares with a favourite.
export function describeShared(parts) {
  const bits = [];
  if (parts.directors.length) bits.push(`the same director (${parts.directors[0]})`);
  if (parts.collection) bits.push(`the same series (${parts.collection})`);
  if (parts.keywords.length) bits.push(`themes like ${parts.keywords.slice(0, 2).map((k) => `“${k}”`).join(" and ")}`);
  if (parts.cast.length) bits.push(`${parts.cast.slice(0, 2).join(" and ")} in the cast`);
  if (!parts.directors.length && parts.writers.length) bits.push(`a writer (${parts.writers[0]})`);
  if (parts.tone.length && bits.length < 3) {
    const t = parts.tone.slice(0, 2).map(toneLabel).join(", ");
    bits.push(`${/^[aeiou]/i.test(t) ? "an" : "a"} ${t} feel`);
  }
  if (!bits.length && parts.genres.length) bits.push(`its ${parts.genres.slice(0, 2).join(" / ").toLowerCase()} roots`);
  return bits.slice(0, 3).join(", ");
}
