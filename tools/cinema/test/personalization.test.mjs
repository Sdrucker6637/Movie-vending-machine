// Personalization: dynamic "Based on My Favorites", person-based Director /
// Actor Discovery, and the taste-profile refresh / persistence strategy.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { slimMovie } from "../../../cinema/lib/meta.js";
import { buildLibrary } from "../../../cinema/lib/stats.js";
import { tasteProfile, localEvidence, summarizeTaste } from "../../../cinema/lib/taste.js";
import { recommend, buildProfile, favouriteSeeds } from "../../../cinema/lib/recommend.js";
import { recordShown, fatiguePenalty } from "../../../cinema/lib/fatigue.js";
import { dataVersion, localVersion, profileDataQuality, VersionedMemo, loadSnapshot, saveSnapshot, syncAdvanced, SNAPSHOT_KEY } from "../../../cinema/lib/refresh.js";
import { pickFavouriteSeeds } from "../candidates.mjs";
import { runSync } from "../sync.mjs";
import { fixture, NOW } from "./fixture-lib.mjs";
import { detail, fakeTmdb, tmpDir } from "./helpers.mjs";

const quiet = () => {};

// The base fixture plus a wider candidate pool: unexplored directors and
// actors, comedies close to the (3.5★) comedies, and plenty of dramas.
function rich() {
  const { db, meta, candidates } = fixture();
  const add = (id, o, sources) => { meta[id] = slimMovie(detail(id, { va: 7.6, vc: 900, runtime: 110, ...o }), NOW); candidates.push({ id, sources: sources || [{ type: "gem" }] }); };
  // Director D (8): two unseen character dramas with two unseen leads.
  add(600, { title: "D Drama One", year: 1974, genres: ["Drama"], directors: [[8, "Director D"]], cast: [[61, "Actor New"], [62, "Actress Fresh"]], keywords: ["grief", "character study"] });
  add(601, { title: "D Drama Two", year: 1977, genres: ["Drama"], directors: [[8, "Director D"]], cast: [[61, "Actor New"], [62, "Actress Fresh"]], keywords: ["character study", "loneliness"] });
  // Director E (9) also takes the lead role in his own film.
  add(602, { title: "E Self Portrait", year: 1979, genres: ["Drama"], directors: [[9, "Director E"]], cast: [[9, "Director E"], [63, "Co Star"]], keywords: ["grief"] });
  add(603, { title: "Co Star Again", year: 1981, genres: ["Drama"], directors: [[10, "Director F"]], cast: [[63, "Co Star"], [9, "Director E"]], keywords: ["character study"] });
  // Comedies like the ones you rate 3.5★ (satire, French).
  for (let i = 0; i < 4; i++) add(620 + i, { title: `Satire ${i}`, year: 1996 + i, genres: ["Comedy"], directors: [[70 + i, `Comic Dir ${i}`]], cast: [[80 + i, `Comic ${i}`]], keywords: ["satire", "absurd humor"], countries: ["France"], lang: "fr", langName: "French", runtime: 88 });
  // Many dramas, to fill lists.
  for (let i = 0; i < 16; i++) add(640 + i, { title: `Drama Pool ${i}`, year: 1965 + i, genres: ["Drama"], directors: [[100 + i, `Pool Dir ${i}`]], cast: [[150 + i, `Pool Lead ${i}`]], keywords: i % 2 ? ["grief", "memory"] : ["character study", "friendship"] });
  return { db, meta, candidates };
}

const ids = (r) => r.items.map((x) => x.id);

/* ---------- 1. Favourites drive "Based on My Favorites" ---------- */

test("1. changing favourites produces meaningfully different recommendations", () => {
  const { db, meta, candidates } = rich();
  const lib = buildLibrary(db, meta);
  const run = (favorites) => recommend(lib, candidates, meta, { mode: "favorites", limit: 6, favorites, profile: buildProfile(lib, { favorites, meta }) });
  const base = run([]);
  assert.ok(base.items.length >= 4);
  assert.ok(base.items.every((x) => !(x.meta.genres || []).includes("Comedy")), "nothing comic is a favourite yet");

  // Hall of Fame entries are film keys ("title|year") - the old code dropped them.
  const comedyKeys = lib.films.filter((f) => f.title.startsWith("Comedy")).slice(0, 2).map((f) => f.key);
  assert.equal(typeof comedyKeys[0], "string");
  const withHof = run(comedyKeys);
  const changed = ids(withHof).filter((id) => !ids(base).includes(id));
  assert.ok(changed.length >= 1, "new picks appear");
  const comic = withHof.items.find((x) => x.meta.genres.includes("Comedy"));
  assert.ok(comic, "a comedy close to the Hall of Fame comedies is recommended");
  assert.match(comic.reasons[0], /Hall of Fame/);
  assert.ok(comic.because[0].hof && comic.because[0].title.startsWith("Comedy"), "explained by the favourite behind it");

  // Removing them again restores the original list (deterministic).
  assert.deepEqual(ids(run([])), ids(base));
  // Seeds come from the actual favourites.
  assert.ok(favouriteSeeds(lib, { favorites: comedyKeys }).slice(0, 2).every((s) => s.hof));
});

test("1b. favourites are varied: one film per director, at most two per favourite", () => {
  const { db, meta, candidates } = rich();
  const lib = buildLibrary(db, meta);
  const { items } = recommend(lib, candidates, meta, { mode: "favorites", limit: 10 });
  const dirs = items.map((x) => x.meta.directors[0].id);
  assert.equal(new Set(dirs).size, dirs.length);
  const anchors = new Map();
  for (const x of items) anchors.set(x.because[0].key, (anchors.get(x.because[0].key) || 0) + 1);
  assert.ok([...anchors.values()].every((n) => n <= 2));
});

/* ---------- 2. Sync -> taste profile ---------- */

function diaryCsv(rows) {
  return "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n" + rows.map((r) => `${r.date},${r.title},${r.year},https://boxd.it/${r.id},${r.rating},,,${r.date}`).join("\n") + "\n";
}
function syncWorld() {
  const details = {};
  const films = [];
  for (let i = 0; i < 12; i++) {
    const id = 1000 + i;
    const drama = i < 8;
    details[id] = detail(id, { title: `Film ${id}`, year: 1980 + i, genres: drama ? ["Drama"] : ["Horror"], directors: [[drama ? 1 : 2, drama ? "Dir Drama" : "Dir Horror"]], cast: [[50 + i, "Lead " + i]], keywords: drama ? ["grief"] : ["slasher"] });
    films.push({ id, title: `Film ${id}`, year: 1980 + i, rating: drama ? 4.5 : 1.5, date: `2024-01-${String(i + 1).padStart(2, "0")}` });
  }
  // Films the second sync brings in: lots of horror you love.
  const later = [];
  for (let i = 0; i < 10; i++) {
    const id = 2000 + i;
    details[id] = detail(id, { title: `Late ${id}`, year: 2000 + i, genres: ["Horror"], directors: [[3, "Dir Fright"]], cast: [[90 + i, "Scream " + i]], keywords: ["haunted house"] });
    later.push({ id, title: `Late ${id}`, year: 2000 + i, rating: 5, date: `2024-03-${String(i + 1).padStart(2, "0")}` });
  }
  return { details, films, later };
}
function repoDir() {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, "cinema"), { recursive: true });
  fs.writeFileSync(path.join(dir, "cinema", "config.json"), JSON.stringify({ letterboxdUser: "testmember", syncEveryHours: 6 }));
  return dir;
}
function importFile(rows) {
  const f = path.join(tmpDir(), "diary.csv");
  fs.writeFileSync(f, diaryCsv(rows));
  return f;
}
const readTaste = (data) => JSON.parse(fs.readFileSync(path.join(data, "taste.json"), "utf8"));

test("2. syncing new movies recalculates and persists the taste profile", async () => {
  const w = syncWorld();
  const data = tmpDir(), rp = repoDir();
  const tmdb = fakeTmdb(w.details);
  const s1 = await runSync({ dataDir: data, repoDir: rp, skipRss: true, importPaths: [importFile(w.films)], tmdb, now: "2024-02-01T00:00:00.000Z", log: quiet });
  assert.equal(s1.taste.ok, true);
  const t1 = readTaste(data);
  assert.equal(t1.summary.rated, 12);
  assert.equal(t1.summary.genresLoved[0].key, "Drama");
  assert.ok(t1.summary.genresCold.some((g) => g.key === "Horror"));

  // Same data again: nothing recomputed, file untouched.
  const s2 = await runSync({ dataDir: data, repoDir: rp, skipRss: true, tmdb, now: "2024-02-01T06:00:00.000Z", log: quiet });
  assert.equal(s2.taste.unchanged, true);
  assert.equal(readTaste(data).computedAt, t1.computedAt);

  const s3 = await runSync({ dataDir: data, repoDir: rp, skipRss: true, importPaths: [importFile(w.later)], tmdb, now: "2024-04-01T00:00:00.000Z", log: quiet });
  assert.equal(s3.taste.ok, true);
  const t3 = readTaste(data);
  assert.equal(t3.summary.rated, 22);
  assert.notEqual(t3.version, t1.version);
  assert.equal(t3.computedAt, "2024-04-01T00:00:00.000Z");
  const horror = (t) => [...t.summary.genresLoved, ...t.summary.genresCold].find((g) => g.key === "Horror");
  assert.equal(horror(t1).avg, 1.5);
  assert.ok(!horror(t3) || horror(t3).avg > 3.5, "ten 5★ horror films lift horror's standing");
  assert.notEqual(t3.summary.mean, t1.summary.mean);
  assert.ok(t3.summary.directors.some((d) => d.label === "Dir Fright"));
});

/* ---------- 3. Invalidation ---------- */

test("3. rating and watched changes invalidate cached calculations; nothing else does", () => {
  const { db, meta, candidates } = rich();
  const v1 = dataVersion(db, meta, { generatedAt: "x" });
  assert.equal(dataVersion(db, meta, { generatedAt: "x" }), v1, "stable for the same data");
  const k = Object.keys(db.films)[0];
  db.films[k].rating = 1;
  const v2 = dataVersion(db, meta, { generatedAt: "x" });
  assert.notEqual(v2, v1, "a changed rating changes the data version");
  db.films[k].liked = !db.films[k].liked;
  assert.notEqual(dataVersion(db, meta, { generatedAt: "x" }), v2, "a changed like too");

  const sig = { favorites: [], feedback: {}, watched: [], watchlist: [] };
  const l1 = localVersion(sig);
  assert.equal(localVersion({ ...sig, feedback: { 5: 0 } }), l1, "a cleared feedback entry is no change");
  const l2 = localVersion({ ...sig, watched: [600] });
  assert.notEqual(l2, l1, "marking watched invalidates");
  assert.notEqual(localVersion({ ...sig, favorites: ["drama 0|1970"] }), l1, "a Hall of Fame change invalidates");
  assert.notEqual(localVersion({ ...sig, feedback: { 600: 1 } }), l1, "a pick rating invalidates");

  // The memo recomputes only when the stamp changes - no duplicate work.
  const memo = new VersionedMemo();
  const lib = buildLibrary(db, meta);
  let runs = 0;
  const get = (v) => memo.get("taste", v, () => { runs++; return tasteProfile(lib); });
  get(v2 + "|" + l1); get(v2 + "|" + l1); get(v2 + "|" + l1);
  assert.equal(runs, 1);
  get(v2 + "|" + l2);
  assert.equal(runs, 2);

  // And the recalculation reflects the change: a film marked watched here is gone.
  const before = recommend(lib, candidates, meta, { mode: "favorites", limit: 12 });
  const first = before.items[0].id;
  const after = recommend(lib, candidates, meta, { mode: "favorites", limit: 12, localWatched: [first] });
  assert.ok(!ids(after).includes(first));
});

test("3b. local signals shape the taste profile itself", () => {
  const { db, meta } = rich();
  const lib = buildLibrary(db, meta);
  const plain = tasteProfile(lib);
  const comedyKeys = lib.films.filter((f) => f.title.startsWith("Comedy")).map((f) => f.key);
  const extra = localEvidence(lib, { favorites: comedyKeys, meta });
  assert.equal(extra.length, 4);
  const withFav = tasteProfile(lib, { extraRated: extra });
  const d = (p) => (p.genresLoved.find((g) => g.key === "Comedy") || { delta: -1 }).delta;
  assert.ok(d(withFav) > d(plain), "Hall of Fame comedies warm the profile to comedy");
  const comedy = withFav.genresLoved.find((g) => g.key === "Comedy");
  if (comedy) assert.equal(comedy.count, 4, "evidence doesn't inflate film counts");
});

/* ---------- 4 / 5. Discovery returns the right kind of person ---------- */

test("4. Actor Discovery returns actors, never directors", () => {
  const { db, meta, candidates } = rich();
  const lib = buildLibrary(db, meta);
  const r = recommend(lib, candidates, meta, { mode: "actors" });
  assert.ok(r.people.length >= 2);
  for (const p of r.people) {
    assert.equal(p.role, "actor");
    assert.ok(p.films.every((x) => x.meta.cast.some((c) => c.id === p.id)), `${p.name} is in the cast of every film listed`);
    assert.ok(p.films.every((x) => !x.meta.directors.some((d) => d.id === p.id)), `${p.name} isn't counted for a film they directed`);
    assert.ok(!/Directed by/.test(r.items.find((x) => x.person === p).reasons.join(" ")));
  }
  const names = r.people.map((p) => p.name);
  assert.ok(names.includes("Actor New") && names.includes("Actress Fresh"));
  assert.ok(!names.includes("Director D"), "a director is not an actor pick");
  assert.ok(!r.people.some((p) => p.id === 11), "Actor Warm (six films seen) is already explored");
  // Director E acts in one film besides his own - one film isn't enough.
  assert.ok(!r.people.some((p) => p.id === 9));
  // TMDB person details that say "Directing" veto an actor pick.
  const vetoed = recommend(lib, candidates, meta, { mode: "actors", peopleInfo: { actors: { 61: { id: 61, role: "actor", knownFor: "Directing", filmography: [] } } } });
  assert.ok(!vetoed.people.some((p) => p.id === 61));
  // Each film introduces one person only.
  assert.equal(new Set(r.items.map((x) => x.id)).size, r.items.length);
});

test("5. Director Discovery returns directors, never actors", () => {
  const { db, meta, candidates } = rich();
  const lib = buildLibrary(db, meta);
  const r = recommend(lib, candidates, meta, { mode: "directors" });
  assert.ok(r.people.length >= 2);
  for (const p of r.people) {
    assert.equal(p.role, "director");
    assert.ok(p.films.every((x) => x.meta.directors.some((d) => d.id === p.id)), `${p.name} directed every film listed`);
    assert.ok(!/^Stars /.test(r.items.find((x) => x.person === p).reasons.join(" ")));
  }
  const names = r.people.map((p) => p.name);
  assert.ok(names.includes("Director D"));
  assert.ok(!names.includes("Actor New") && !names.includes("Actress Fresh"), "actors are not director picks");
  assert.ok(!names.includes("Director A") && !names.includes("Director B"), "directors you've explored aren't discoveries");
  const d = r.people.find((p) => p.name === "Director D");
  assert.equal(d.films.length, 2);
  assert.match(d.reasons.join(" "), /Directed D Drama/);
  // Role-specific metadata passes through; the wrong role is rejected.
  const info = { directors: { 8: { id: 8, role: "director", name: "Director D", knownFor: "Directing", bio: "Makes quiet dramas.", profile: "/d8.jpg", filmography: [{ id: 600, title: "D Drama One", year: 1974 }] }, 70: { id: 70, role: "actor", knownFor: "Acting", filmography: [] } } };
  const r2 = recommend(lib, candidates, meta, { mode: "directors", peopleInfo: info });
  assert.equal(r2.people.find((p) => p.id === 8).info.bio, "Makes quiet dramas.");
  assert.ok(!r2.people.some((p) => p.id === 70), "a record saying 'actor' can't fill a director slot");
});

/* ---------- 6. No needless repeats ---------- */

test("6. recommendations skip watched films and move on from what was shown", () => {
  const { db, meta, candidates } = rich();
  const lib = buildLibrary(db, meta);
  const watched = new Set(lib.films.map((f) => f.tmdbId));
  for (const mode of ["favorites", "gems", "directors", "actors", "classics", "short", "stretch"]) {
    const r = recommend(lib, candidates, meta, { mode, includeWatched: false });
    assert.ok(r.items.every((x) => !watched.has(x.id)), `${mode}: no watched films`);
  }
  const ctx = { mode: "favorites", limit: 5 };
  const day1 = recommend(lib, candidates, meta, { ...ctx, today: "2025-06-01", history: {} });
  let history = recordShown({}, "favorites", ids(day1), "2025-06-01");
  // Same day: stable list (no reshuffling on every click).
  assert.deepEqual(ids(recommend(lib, candidates, meta, { ...ctx, today: "2025-06-01", history })), ids(day1));
  // Next day: what was shown yesterday is pushed down.
  const day2 = recommend(lib, candidates, meta, { ...ctx, today: "2025-06-02", history });
  const repeats = ids(day2).filter((id) => ids(day1).includes(id)).length;
  assert.ok(repeats < ids(day1).length, `only ${repeats} of ${ids(day1).length} repeat`);
  history = recordShown(history, "favorites", ids(day2), "2025-06-02");
  assert.equal(history.favorites[ids(day1)[0]].n, ids(day2).includes(ids(day1)[0]) ? 2 : 1);
  // The push fades: after a month a once-shown film is back to (almost) full strength.
  assert.ok(fatiguePenalty({ n: 1, last: "2025-06-01" }, "2025-07-01") < 0.05);
  assert.equal(fatiguePenalty({ n: 3, last: "2025-06-02" }, "2025-06-02"), 0);
  // Discovery lists rotate too.
  const a1 = recommend(lib, candidates, meta, { mode: "actors", limit: 1, today: "2025-06-01" });
  const h2 = recordShown({}, "actors", a1.people.map((p) => p.id), "2025-06-01");
  const a2 = recommend(lib, candidates, meta, { mode: "actors", limit: 1, today: "2025-06-03", history: h2 });
  assert.notDeepEqual(a2.people.map((p) => p.id), a1.people.map((p) => p.id));
});

/* ---------- 7. Failed syncs keep the last valid profile ---------- */

test("7. a failed or incomplete sync keeps the last valid taste profile", async () => {
  const w = syncWorld();
  const data = tmpDir(), rp = repoDir();
  const tmdb = fakeTmdb(w.details);
  await runSync({ dataDir: data, repoDir: rp, skipRss: true, importPaths: [importFile(w.films)], tmdb, now: "2024-02-01T00:00:00.000Z", log: quiet });
  const good = fs.readFileSync(path.join(data, "taste.json"), "utf8");

  // RSS failure: status not ok, taste.json untouched even though an import changed the data.
  const failing = async () => { throw new Error("getaddrinfo ENOTFOUND letterboxd.com"); };
  const s = await runSync({ dataDir: data, repoDir: rp, importPaths: [importFile(w.later)], fetch: failing, rssRetryDelays: [0, 0, 0], tmdb, now: "2024-02-02T00:00:00.000Z", log: quiet });
  assert.equal(s.ok, false);
  assert.equal(s.taste.ok, false);
  assert.equal(s.taste.kept, "2024-02-01T00:00:00.000Z");
  assert.equal(fs.readFileSync(path.join(data, "taste.json"), "utf8"), good);

  // Incomplete data (metadata missing for most films): kept as well.
  const metaFile = path.join(data, "meta.json");
  const meta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
  for (const id of Object.keys(meta).slice(0, 15)) delete meta[id];
  fs.writeFileSync(metaFile, JSON.stringify(meta));
  const s2 = await runSync({ dataDir: data, repoDir: rp, skipRss: true, tmdb: { hasCredentials: false }, now: "2024-02-03T00:00:00.000Z", log: quiet });
  assert.equal(s2.ok, true);
  assert.equal(s2.taste.ok, false);
  assert.match(s2.taste.reason, /TMDB details/);
  assert.equal(fs.readFileSync(path.join(data, "taste.json"), "utf8"), good);
  assert.ok(!fs.readdirSync(data).some((f) => f.includes(".tmp-")), "no half-written temp files");

  // Client side: a snapshot from incomplete data never replaces a good one.
  const store = memStorage();
  const lib = buildLibrary(rich().db, rich().meta);
  const summary = summarizeTaste(tasteProfile(lib));
  assert.equal(saveSnapshot(store, { version: "v1", local: "l", computedAt: "t1", summary }, profileDataQuality(lib, null)).saved, true);
  const shrunk = { ...lib, films: lib.films.slice(0, 12) };
  const q = profileDataQuality(shrunk, summary);
  assert.equal(q.ok, false);
  assert.equal(saveSnapshot(store, { version: "v2", local: "l", computedAt: "t2", summary: summarizeTaste(tasteProfile(shrunk)) }, q).saved, false);
  assert.equal(loadSnapshot(store).version, "v1");

  // An interrupted candidate refresh keeps the previous pool.
  const data2 = tmpDir();
  fs.writeFileSync(path.join(data2, "candidates.json"), JSON.stringify({ generatedAt: "2024-01-01T00:00:00.000Z", candidates: Array.from({ length: 60 }, (_, i) => ({ id: 5000 + i, sources: [{ type: "gem" }] })) }));
  const flaky = fakeTmdb(w.details);
  flaky.recommendations = async () => { throw new Error("TMDB 500 after retries"); };
  flaky.discover = async () => { throw new Error("TMDB 500 after retries"); };
  const s3 = await runSync({ dataDir: data2, repoDir: rp, skipRss: true, importPaths: [importFile(w.films)], tmdb: flaky, now: "2024-02-04T00:00:00.000Z", log: quiet });
  assert.match(s3.warnings.join(" "), /kept the previous picks/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data2, "candidates.json"), "utf8")).candidates.length, 60);
});

/* ---------- 8. Reload shows the latest persisted profile ---------- */

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), raw: m };
}

test("8. reloading shows the latest persisted taste profile", async () => {
  const { db, meta } = rich();
  const lib = buildLibrary(db, meta);
  const store = memStorage();
  const sigA = { favorites: [], feedback: {}, watched: [], watchlist: [] };
  const pA = tasteProfile(lib, { extraRated: localEvidence(lib, { ...sigA, meta }) });
  saveSnapshot(store, { version: dataVersion(db, meta), local: localVersion(sigA), computedAt: "2025-06-01T10:00:00Z", summary: summarizeTaste(pA) }, profileDataQuality(lib, null));
  // A Hall of Fame change is recomputed and persisted over the old snapshot.
  const sigB = { ...sigA, favorites: lib.films.filter((f) => f.title.startsWith("Comedy")).map((f) => f.key) };
  const pB = tasteProfile(lib, { extraRated: localEvidence(lib, { ...sigB, meta }) });
  const res = saveSnapshot(store, { version: dataVersion(db, meta), local: localVersion(sigB), computedAt: "2025-06-01T11:00:00Z", summary: summarizeTaste(pB) }, profileDataQuality(lib, loadSnapshot(store).summary));
  assert.equal(res.saved, true);
  // "Reload": a fresh read of the same storage.
  const reloaded = loadSnapshot({ getItem: (k) => store.raw.get(k) ?? null });
  assert.equal(reloaded.computedAt, "2025-06-01T11:00:00Z");
  assert.equal(reloaded.local, localVersion(sigB));
  assert.deepEqual(reloaded.summary, JSON.parse(JSON.stringify(summarizeTaste(pB))));
  assert.equal(reloaded.summary.evidence, 4);
  // Saving the same thing again is a no-op.
  assert.equal(saveSnapshot(store, { ...reloaded }, null).reason, "unchanged");
  // A corrupt entry is ignored, not thrown.
  store.raw.set(SNAPSHOT_KEY, "{not json");
  assert.equal(loadSnapshot(store), null);

  // Server side: the next run reads the taste.json the previous run wrote.
  const w = syncWorld();
  const data = tmpDir(), rp = repoDir();
  const tmdb = fakeTmdb(w.details);
  await runSync({ dataDir: data, repoDir: rp, skipRss: true, importPaths: [importFile(w.films)], tmdb, now: "2024-02-01T00:00:00.000Z", log: quiet });
  const s = await runSync({ dataDir: data, repoDir: rp, skipRss: true, tmdb, now: "2024-02-01T06:00:00.000Z", log: quiet });
  assert.equal(s.taste.computedAt, "2024-02-01T00:00:00.000Z");
  // The page notices a new sync from status.json alone.
  assert.equal(syncAdvanced({ lastChangeAt: "a", candidatesAt: "c" }, { lastChangeAt: "a", candidatesAt: "c", lastSuccessAt: "z" }), false);
  assert.equal(syncAdvanced({ lastChangeAt: "a" }, { lastChangeAt: "b" }), true);
});

/* ---------- Sync job: favourite seeds rotate ---------- */

test("favourite seeds for TMDB recommendations rotate between runs", () => {
  const films = Array.from({ length: 80 }, (_, i) => ({ tmdbId: i + 1, rating: 5, liked: false, lastDate: `2023-01-${String((i % 28) + 1).padStart(2, "0")}` }));
  const a = pickFavouriteSeeds(films, 3.5, "2024-01-01T00:00:00Z", 30).map((f) => f.tmdbId);
  const b = pickFavouriteSeeds(films, 3.5, "2024-01-04T00:00:00Z", 30).map((f) => f.tmdbId);
  assert.equal(a.length, 30);
  assert.notDeepEqual(a, b);
  const covered = new Set();
  for (let d = 0; d < 30; d += 3) for (const id of pickFavouriteSeeds(films, 3.5, new Date(Date.UTC(2024, 0, 1 + d)).toISOString(), 30).map((f) => f.tmdbId)) covered.add(id);
  assert.equal(covered.size, 80, "every favourite seeds recommendations within a month");
});
