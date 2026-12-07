// Review language: "Words You Use When You Love a Film / When You Don't".
import test from "node:test";
import assert from "node:assert/strict";
import { emptyDb, applyRss } from "../../../cinema/lib/db.js";
import { slimMovie } from "../../../cinema/lib/meta.js";
import { buildLibrary } from "../../../cinema/lib/stats.js";
import { analyzeReviewLanguage, tokens, usePolarity, LANG_LIMITS } from "../../../cinema/lib/reviewlang.js";
import { tasteProfile, summarizeTaste, summarizeWords } from "../../../cinema/lib/taste.js";
import { dataVersion } from "../../../cinema/lib/refresh.js";
import { detail } from "./helpers.mjs";

const NOW = "2025-06-01T00:00:00.000Z";

// rows: [{ title, rating, review, cast?, spoilers? }] -> { db, meta, lib }
function makeLib(rows) {
  const db = emptyDb("t", NOW);
  const meta = {};
  const items = rows.map((r, i) => {
    const id = 7000 + i;
    meta[id] = slimMovie(detail(id, { title: r.title, year: 1990 + (i % 30), genres: ["Drama"], directors: [[90000 + i, r.director || `Dir ${i}`]], cast: r.cast || [] }), NOW);
    return { guid: `g-${i}`, kind: "review", title: r.title, year: 1990 + (i % 30), tmdbId: id, rating: r.rating, rewatch: false, liked: false, watchedDate: `2024-01-${String((i % 28) + 1).padStart(2, "0")}`, publishedAt: `2024-01-${String((i % 28) + 1).padStart(2, "0")}T10:00:00Z`, postedHour: 10, review: r.review, spoilers: !!r.spoilers };
  });
  applyRss(db, items, NOW);
  return { db, meta, lib: buildLibrary(db, meta) };
}

// A lopsided history like the real one: many loved reviews, few panned.
function lopsided() {
  const rows = [];
  const love = [
    "An absolutely gripping story. The cinematography is beautifully shot and the performances are captivating.",
    "Gripping from start to finish, with captivating performances and a haunting score.",
    "Beautifully shot and gripping. I basically think the ending is here, first, while the line plays.",
    "A captivating, gripping drama. Beautifully shot, though the middle is a bit predictable.",
    "Haunting and beautifully shot. The dialogue is sharp.",
    "Captivating characters and a haunting atmosphere.",
    "The pacing is perfect and the score is haunting.",
    "Sharp dialogue, perfect pacing. Not compelling in the second act, but gripping overall.",
    "Charming and sweet.",
    "A charming comedy with sharp dialogue.",
    "Wonderful cast.",
    "Wonderful and charming."
  ];
  love.forEach((t, i) => rows.push({ title: `Loved Film ${i}`, rating: i % 2 ? 4.5 : 5, review: t }));
  const pan = [
    "Basically predictable and definitely a waste of time. The plot is underdeveloped and the gags are not funny. I think the line plays here.",
    "Predictable, underdeveloped characters and the jokes are not funny. Basically a waste of time, definitely.",
    "The pacing is poorly handled and predictable. While I think the first line plays here, the dialogue is stilted."
  ];
  pan.forEach((t, i) => rows.push({ title: `Panned Film ${i}`, rating: i ? 2 : 1.5, review: t }));
  // Middling reviews sit between the two sides and count for neither.
  rows.push({ title: "Middle Film", rating: 4, review: "Gripping and predictable and charming in equal measure." });
  return rows;
}

const terms = (list) => list.map((t) => t.term);

test("1. positive analysis produces results from a lopsided history (the old scorer returned none)", () => {
  const { lib } = makeLib(lopsided());
  const w = analyzeReviewLanguage(lib);
  assert.equal(w.reviewsHi, 12);
  assert.equal(w.reviewsLo, 3);
  assert.ok(w.raves.length >= 5, `raves: ${terms(w.raves)}`);
  for (const t of ["gripping", "captivating", "haunting"]) assert.ok(terms(w.raves).some((x) => x.split(" ").includes(t)), `${t} in raves: ${terms(w.raves)}`);
});

test("2. the negative list prefers critical language over filler", () => {
  const { lib } = makeLib(lopsided());
  const w = analyzeReviewLanguage(lib);
  const filler = ["basically", "definitely", "line", "plays", "here", "while", "first", "think"];
  for (const list of [w.pans, w.raves]) for (const t of list) assert.ok(!t.term.split(" ").some((x) => filler.includes(x)), `no filler in ${t.term}`);
  const p = terms(w.pans);
  assert.ok(p.includes("predictable"), `pans: ${p}`);
  assert.ok(p.some((t) => t.includes("underdeveloped")));
  assert.ok(p.includes("waste of time"), "three-word phrase");
});

test("3. reviews are split by your average rating, with middling ones left out", () => {
  const { lib } = makeLib(lopsided());
  const w = analyzeReviewLanguage(lib);
  assert.ok(Math.abs(w.mean - lib.mean) < 1e-9);
  const all = [...w.raves, ...w.pans].flatMap((t) => t.occ);
  assert.ok(!all.some((o) => o.title === "Middle Film"), "a 4★ review near the average counts for neither side");
  for (const t of w.raves) assert.ok(t.occ.every((o) => o.rating > lib.mean), `${t.term}: only above-average reviews`);
  for (const t of w.pans) assert.ok(t.occ.every((o) => o.rating < lib.mean), `${t.term}: only below-average reviews`);
});

test("4. single words, two- and three-word phrases, and negations are supported", () => {
  const { lib } = makeLib(lopsided());
  const w = analyzeReviewLanguage(lib);
  const love = w.raves.find((t) => t.term === "beautifully shot");
  assert.ok(love, `beautifully shot in ${terms(w.raves)}`);
  assert.equal(love.kind, "phrase");
  // The phrase absorbs its parts when it covers the same reviews.
  assert.ok(!terms(w.raves).includes("beautifully"));
  assert.equal(w.pans.find((t) => t.term === "waste of time").kind, "phrase");
  assert.ok(w.raves.some((t) => t.kind === "word"));
  // A negated phrase.
  assert.ok(terms(w.pans).includes("not funny"), `pans: ${terms(w.pans)}`);
  assert.ok(!terms(w.raves).some((t) => t.split(" ").includes("funny")), "negated praise is not praise");
  const tk = tokens("Not compelling, but gripping.");
  assert.equal(tk.find((t) => t.t === "gripping").clause, tk.find((t) => t.t === "compelling").clause + 2);
});

test("context, not the star rating, decides the side", () => {
  const { lib } = makeLib(lopsided());
  const all = analyzeReviewLanguage(lib, { minReviews: 1, maxSingles: 50, perList: 100 });
  // "predictable" appears in a 5★ review, as a criticism: not a love word.
  assert.ok(!terms(all.raves).includes("predictable"));
  // "Not compelling" in a loved review is not praise.
  const comp = all.raves.find((t) => t.term === "compelling");
  assert.ok(!comp, "negated praise isn't counted as praise");
});

test("5/6. each term traces back to exact reviews, excerpts and counts", () => {
  const rows = lopsided();
  // One review repeats a word three times; it is still one review.
  rows.push({ title: "Loved Again", rating: 5, review: "Gripping. Gripping! Truly gripping, again and again." });
  const { lib } = makeLib(rows);
  const w = analyzeReviewLanguage(lib);
  const g = w.raves.find((t) => t.term === "gripping");
  assert.ok(g);
  // Count independently: whole-word matches in qualifying reviews.
  const hi = lib.films.filter((f) => f.rating >= lib.mean + 0.25).flatMap((f) => f.reviews.map((v) => ({ f, v })));
  let occ = 0, reviews = 0;
  for (const { v } of hi) {
    const n = (v.review.match(/\bgripping\b/gi) || []).length;
    occ += n; if (n) reviews++;
  }
  // "...but gripping overall" follows "Not compelling" - a separate clause, still praise.
  assert.equal(g.occurrences, occ);
  assert.equal(g.reviews, reviews);
  assert.equal(g.occ.length, g.occurrences);
  assert.equal(new Set(g.occ.map((o) => o.reviewId)).size, g.reviews);
  assert.equal(g.occ.filter((o) => o.title === "Loved Again").length, 3);
  for (const t of [...w.raves, ...w.pans]) {
    assert.equal(t.films, new Set(t.occ.map((o) => o.filmKey)).size);
    for (const o of t.occ) {
      const f = lib.filmByKey.get(o.filmKey);
      assert.ok(f, "every occurrence points at a real film");
      assert.equal(f.title, o.title);
      assert.ok(f.reviews.some((v) => v.review.includes(o.excerpt.replace(/^…|…$/g, "").trim().slice(0, 30))), "the excerpt is from that film's review");
      assert.equal(o.excerpt.slice(o.mark[0], o.mark[1]).toLowerCase().replace(/’/g, "'"), t.term, "the highlighted span is the term itself");
    }
  }
});

test("excerpts give context and stay short", () => {
  const long = "I went in expecting very little and honestly the first hour drifts along without much purpose, but then the final act arrives and it becomes absolutely gripping in a way that I did not see coming at all, with every scene building on the last until the remarkable final shot lands with real force.";
  const { lib } = makeLib([...lopsided(), { title: "Long Review", rating: 5, review: long }]);
  const g = analyzeReviewLanguage(lib).raves.find((t) => t.term === "gripping");
  const o = g.occ.find((x) => x.title === "Long Review");
  assert.ok(o.excerpt.length <= 245);
  assert.ok(o.excerpt.length > 60, "enough surrounding words");
  assert.match(o.excerpt, /…/);
});

test("proper nouns, names and the film's own title are not terms", () => {
  const rows = lopsided();
  rows.push({ title: "Magnificent Obsession", rating: 5, review: "Magnificent Obsession is gripping. Hanks is wonderful and Hanks shines.", cast: [[5, "Tom Hanks"]] });
  rows.push({ title: "Other", rating: 5, review: "Hanks again, and Gosling is wonderful. Gosling is gripping.", cast: [[6, "Ryan Gosling"]] });
  const { lib } = makeLib(rows);
  const all = analyzeReviewLanguage(lib, { minReviews: 1, maxSingles: 50, perList: 100 });
  const t = terms(all.raves).join(" ");
  assert.ok(!/hanks|gosling/.test(t));
  assert.ok(!terms(all.raves).includes("magnificent"), "a title word isn't praise");
});

test("rewatches that repeat the same review count once", () => {
  const rows = lopsided();
  const { db, meta } = makeLib(rows);
  const v = db.viewings.find((x) => x.review && x.review.startsWith("Haunting"));
  db.viewings.push({ ...v, id: v.id + "-rewatch", guid: "g-rewatch", rewatch: true, date: "2025-01-01" });
  const w1 = analyzeReviewLanguage(buildLibrary(db, meta)).raves.find((t) => t.term === "haunting");
  const w0 = analyzeReviewLanguage(makeLib(rows).lib).raves.find((t) => t.term === "haunting");
  assert.equal(w1.reviews, w0.reviews);
  assert.equal(w1.occurrences, w0.occurrences);
});

test("8. editing a review or a rating changes the data version and the analysis", () => {
  const { db, meta } = makeLib(lopsided());
  const v0 = dataVersion(db, meta);
  const before = analyzeReviewLanguage(buildLibrary(db, meta));
  // An edited review arrives through the feed (same guid, new text).
  const target = db.viewings.find((v) => v.film.startsWith("panned film 0"));
  applyRss(db, [{ guid: target.guid, kind: "review", title: "Panned Film 0", year: 1990 + 12, tmdbId: 7012, rating: target.rating, rewatch: false, liked: false, watchedDate: target.date, publishedAt: "2024-02-01T10:00:00Z", postedHour: 10, review: "Clunky and tedious. Clunky dialogue, tedious plot." }], "2024-02-01T10:00:00Z");
  const v1 = dataVersion(db, meta);
  assert.notEqual(v1, v0, "edited review text invalidates");
  const after = analyzeReviewLanguage(buildLibrary(db, meta), { minReviews: 1, maxSingles: 20 });
  assert.ok(terms(after.pans).some((t) => t.includes("clunky") || t.includes("tedious")));
  assert.notDeepEqual(terms(after.pans), terms(before.pans));
  // A changed rating moves a review across sides.
  target.rating = 5;
  db.films[target.film].rating = 5;
  assert.notEqual(dataVersion(db, meta), v1, "re-rating invalidates");
  const moved = analyzeReviewLanguage(buildLibrary(db, meta), { minReviews: 1, maxSingles: 20, perList: 50 });
  assert.ok(!moved.pans.some((t) => t.occ.some((o) => o.filmKey === target.film)));
});

test("9. empty or one-sided data is handled", () => {
  const none = analyzeReviewLanguage(makeLib([{ title: "A", rating: 4, review: "" }, { title: "B", rating: 2, review: null }]).lib);
  assert.deepEqual([none.raves, none.pans, none.reviews], [[], [], 0]);
  const onlyLove = analyzeReviewLanguage(makeLib(lopsided().slice(0, 12).concat([{ title: "Low", rating: 1, review: "Dull." }])).lib);
  assert.equal(onlyLove.reviewsLo, 1);
  assert.deepEqual(onlyLove.pans, [], "one review is too few for a 'don't' list");
  assert.ok(onlyLove.raves.length > 0);
  assert.deepEqual(analyzeReviewLanguage({ films: [], mean: null }).raves, []);
});

test("10. the taste profile carries the analysis and persists it", () => {
  const { lib } = makeLib(lopsided());
  const p = tasteProfile(lib);
  assert.equal(p.enough, true);
  assert.ok(p.words.raves.length);
  const s = summarizeTaste(p);
  assert.ok(Array.isArray(s.words.raves) && s.words.raves[0].occ.length, "chips and excerpts survive persistence");
  const json = JSON.parse(JSON.stringify(s));
  assert.equal(json.words.raves[0].term, p.words.raves[0].term);
  assert.equal(json.words.reviewsHi, 12);
  assert.equal(summarizeWords(null), null);
  const note = p.notes.find((n) => n.kind === "words");
  if (note) assert.ok(p.words.raves.slice(0, 3).every((w) => note.text.includes(w.word)));
});

/* ---------- Context: intended qualities vs criticism ----------
   Sentences below are taken verbatim from real reviews in the diary. */

const REAL = [
  // [sentence, term, expected polarity per use, why]
  ["I think Robert Pattinson has some pretty decent range and plays awkward and uncomfortable well.", "awkward", [1], "an actor playing awkwardness well is praise of the acting"],
  ["I think Robert Pattinson has some pretty decent range and plays awkward and uncomfortable well.", "uncomfortable", [1], "same, second adjective"],
  ["I think conceptually, it’s interesting, and the acting is good, in that everyone plays like this awkward/unemotionalness well and it’s weird and unsettling, but it takes a long time to get used to.", "awkward", [1], "portrayal, with 'well'"],
  ["The movie does a very good job of blending each scene into the next, so you really have no idea what is real and what is delusion, and it makes it genuinely uncomfortable.", "uncomfortable", [1], "an intended effect, achieved"],
  ["This may be the trippiest movie I’ve ever watched, and certainly one of the most uncomfortable.", "uncomfortable", [0], "a description, not a complaint"],
  ["The score is also fantastic and the film really depicts the battles as chaotic, dirty, grimy, and really shows the depravity of war.", "chaotic", [1], "depicting chaos is the point"],
  ["The plots very simple in a good way.", "simple", [1], "'in a good way'"],
  ["Very silly and stupid, but in a fun way.", "silly", [1], "'but in a fun way'"],
  ["It’s very silly and campy.", "silly", [0], "describes the tone"],
  ["The story in this one is very simple, and therefore very easy to digest.", "simple", [0], "description"],
  ["So you have to be comfortable with a movie that moves slowly.", "slowly", [0], "description of pace"],
  ["This movie is sad, and at times, very gross, but it’s captivating.", "sad", [0], "sadness isn't a flaw"],
  ["The first 20 minutes are a little slow, but that’s a minor critique.", "slow", [-1], "hedged complaint"],
  ["This movie does feel VERY long, and the beginning is a bit slow, but I would say around the 1/2 way mark it really kicks off.", "slow", [-1], "'a bit slow'"],
  ["That being said, the relationship dynamic, especially with the age difference + marriage makes it a bit awkward.", "awkward", [-1], "'a bit awkward' is a criticism"],
  ["I also feel like the movies a bit long personally, but not too long.", "long", [-1, 0], "'a bit long' vs 'not too long'"],
  ["I think some of the story beats are a bit predictable.", "predictable", [-1], "criticism"],
  ["I feel like the ending was also quite predictable", "predictable", [-1], "criticism"],
  ["One thing is, It is a little confusing to determine if the dogs/humans can understand each other with the headpiece.", "confusing", [-1], "hedged complaint"],
  ["I think this movies biggest strength is its pacing, where there’s not a second of scene that feels like filler or slow.", "slow", [0], "negated: not slow"],
  ["The movie is so dark and bleak, deliberately bleak.", "bleak", [0, 1], "'deliberately bleak' is intended"],
  ["Way too dark to follow the action.", "dark", [-1], "'too dark'"]
];

test("ambiguous words: described qualities vs criticised ones (real review sentences)", () => {
  for (const [text, term, want, why] of REAL) assert.deepEqual(usePolarity(text, term), want, `${term}: ${why} - "${text}"`);
});

test("ambiguous words follow the context, on both sides", () => {
  const rows = lopsided();
  // Real reviews: The Drama (2.5★) and The Lobster (2.5★) praise awkward performances;
  // Lost in Translation calls a dynamic "a bit awkward".
  rows.push({ title: "The Drama", rating: 1.5, review: "I think Robert Pattinson has some pretty decent range and plays awkward and uncomfortable well. I feel like the ending was also quite predictable" });
  rows.push({ title: "The Lobster", rating: 1.5, review: "I think conceptually, it’s interesting, and the acting is good, in that everyone plays like this awkward/unemotionalness well and it’s weird and unsettling, but it takes a long time to get used to." });
  // Real reviews: an intended discomfort, and a slow start in loved films.
  rows.push({ title: "Perfect Blue", rating: 5, review: "The movie does a very good job of blending each scene into the next, and it makes it genuinely uncomfortable. This may be the trippiest movie I’ve ever watched, and certainly one of the most uncomfortable." });
  rows.push({ title: "Hamnet", rating: 5, review: "The first 20 minutes are a little slow, but that’s a minor critique." });
  rows.push({ title: "Seven Samurai", rating: 5, review: "This movie does feel VERY long, and the beginning is a bit slow, but I would say around the 1/2 way mark it really kicks off." });
  const all = analyzeReviewLanguage(makeLib(rows).lib, { minReviews: 1, maxSingles: 50, perList: 200 });
  const pans = terms(all.pans), raves = terms(all.raves);
  assert.ok(!pans.some((t) => /awkward|uncomfortable/.test(t)), `praised performances aren't complaints: ${pans}`);
  assert.ok(!raves.some((t) => /\bslow\b/.test(t)), `a slow start is not why you loved a film: ${raves}`);
  assert.ok(raves.includes("uncomfortable"), "an intended, praised discomfort counts as love language");
  assert.ok(pans.includes("predictable"));
  // Default limits: neither awkward nor slow surface anywhere.
  const d = analyzeReviewLanguage(makeLib(rows).lib);
  assert.ok(!terms(d.pans).concat(terms(d.raves)).some((t) => /awkward|\bslow\b/.test(t)));
});

/* ---------- Small samples ---------- */

test("a small 'don't' sample is flagged and not padded with one-off words", () => {
  const { lib } = makeLib(lopsided());
  const w = analyzeReviewLanguage(lib);
  assert.equal(LANG_LIMITS.maxSingles, 0);
  assert.equal(w.smallLo, true, "3 below-average reviews is a small sample");
  assert.equal(w.smallHi, true);
  for (const t of [...w.raves, ...w.pans]) {
    assert.ok(t.reviews >= 2, `${t.term} recurs (${t.reviews})`);
    assert.equal(t.confidence, t.reviews >= 3 && t.specificity >= 0.7 ? "firm" : "tentative");
    assert.ok(t.share > 0 && t.share <= 1);
  }
  // "stilted" appears in just one panned review: never shown.
  assert.ok(!terms(w.pans).includes("stilted"));
  assert.ok(w.pans.some((t) => t.confidence === "tentative"), "2-review terms are tentative");
  // A larger side isn't flagged.
  const big = lopsided();
  for (let i = 0; i < 12; i++) big.push({ title: `Extra ${i}`, rating: 5, review: "Gripping and haunting." });
  assert.equal(analyzeReviewLanguage(makeLib(big).lib).smallHi, false);
});

test("the persisted summary keeps confidence and sample-size flags", () => {
  const s = summarizeTaste(tasteProfile(makeLib(lopsided()).lib));
  assert.ok(s.words.raves.every((t) => ["firm", "tentative"].includes(t.confidence)));
  assert.equal(s.words.smallLo, true);
});

/* ---------- Spoilers ---------- */

test("excerpts from spoiler-tagged reviews are marked as spoilers", () => {
  const rows = lopsided();
  rows.push({ title: "Twisty", rating: 5, review: "Gripping all the way to the reveal that he was dead.", spoilers: true });
  const g = analyzeReviewLanguage(makeLib(rows).lib).raves.find((t) => t.term === "gripping");
  const o = g.occ.find((x) => x.title === "Twisty");
  assert.equal(o.spoilers, true);
  assert.ok(g.occ.filter((x) => x.title !== "Twisty").every((x) => x.spoilers === false));
  // Persisted excerpts keep the flag too.
  const s = summarizeTaste(tasteProfile(makeLib(rows).lib));
  assert.equal(s.words.raves.find((t) => t.term === "gripping").occ.find((x) => x.title === "Twisty").spoilers, true);
});
