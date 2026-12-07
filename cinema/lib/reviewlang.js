/* =========================================================
   How you describe films: the language of your reviews.
   ---------------------------------------------------------
   Finds the descriptive words and short phrases you use when
   you love a film and when you don't, and keeps every
   occurrence (film, review, excerpt) so each one can be traced
   back to what you actually wrote.

   1. Reviews are split into clauses and tokenised with their
      positions in the original text. Each review counts once
      (rewatches that repeat the same text are merged).
   2. Candidate terms: single words, two- and three-word
      phrases that start and end on content words (or a
      negation: "not funny", "never boring"). Stop words,
      conversational filler ("basically", "think", "here"),
      the film's own title, and proper nouns (names - spotted
      from capitalisation and TMDB credits) are left out.
   3. Only descriptive language qualifies: evaluative words
      (a film-review lexicon with polarity), craft/aspect words
      (pacing, cinematography, dialogue...), adjective-shaped
      words (-ful, -less, -ous, -ive, -esque, un-/over-/under-
      ...), or phrases built on them.
   4. Context decides the side, not just the star rating. An
      occurrence counts for "love" only in a review rated above
      your average AND where it isn't used critically (its own
      polarity, or the clause's, after negation). Likewise for
      "don't" below your average. "Predictable" inside a 4.5★
      review is a criticism and is not a love word.
   5. Ranking: distinct reviews (weighted by how far the rating
      is from your average), how specific the term is to that
      side (rates normalised by the number of reviews on each
      side, so 32 vs 5 reviews doesn't skew it), and how
      descriptive it is. Terms need 2+ reviews; a strong
      evaluative word from a single review only fills a short
      list. Longer phrases absorb shorter ones they contain.
   ========================================================= */

/* ---------- Lexicons ---------- */

const STOP = new Set(`a about above after again against all almost alone along already also although always am among an and another any anybody anyone anything anyway anywhere are aren't around as at away back be became because become becomes been before behind being below beside besides between beyond both but by can can't cannot could couldn't did didn't do does doesn't doing don't done down during each either else enough etc even ever every everybody everyone everything everywhere few for from further get gets getting got gotten had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers herself him himself his how how's however i i'd i'll i'm i've if in into is isn't it it'd it'll it's its itself just let let's like likes liked me might mine more most much must mustn't my myself near neither no nobody none nor not nothing now nowhere of off on once one ones only onto or other others otherwise ought our ours ourselves out over own per perhaps quite rather re same shall shan't she she'd she'll she's should shouldn't since so some somebody someone something sometime sometimes somewhat somewhere such than that that's the their theirs them themselves then there there's therefore these they they'd they'll they're they've this those though through throughout thru thus till to together too toward towards under until up upon us very via was wasn't we we'd we'll we're we've were weren't what what's whatever when whenever where whereas wherever whether which while who who's whoever whole whom whose why will with within without won't would wouldn't yet you you'd you'll you're you've your yours yourself yourselves`.split(/\s+/));

// Conversational filler and generic review vocabulary: never a term on its own.
const FILLER = new Set(`basically definitely really actually literally honestly probably maybe kind sort lot lots bit thing things stuff way ways here there while first second third last think thought thinking feel feels felt feeling know knew known say said says saying see seen saw seeing look looks looked looking watch watched watching rewatch rewatched rewatching film films movie movies cinema scene scenes moment moments time times end part parts piece guy guys man men woman women people person year years day days minute minutes hour hours point points line lines play plays played playing make makes made making take takes took taking give gives gave given go goes going went gone come comes came coming want wanted need needed use used try tried trying keep kept put puts start starts started find found show shows showed shown tell tells told call called seem seems seemed become turn turns turned leave left mean means meant get got gets also even still just already ever never always often again back around especially particularly certainly obviously clearly simply truly totally completely absolutely extremely incredibly pretty fairly somewhat slightly enough almost probably anyway though although however overall yes yeah okay ok oh lol mostly mainly whole entire many few several some lots plenty number new old other another same different own sure able real right left big small little long short high low top bottom next previous early late recent least less best better worse worst good great bad nice fine well able many much most more something anything everything nothing someone everyone anyone`.split(/\s+/));

const NEGATORS = new Set(["not", "no", "never", "n't", "isn't", "wasn't", "aren't", "weren't", "don't", "doesn't", "didn't", "can't", "couldn't", "won't", "wouldn't", "hardly", "barely", "lacks", "lacked", "lacking", "without", "nothing", "nor", "neither"]);

// Film-review sentiment lexicon: word -> polarity (-1..1). Emotional-impact
// words ("heartbreaking", "devastating") are praise in a review.
const POS = `amazing astonishing astounding awesome beautiful beautifully breathtaking brilliant brilliantly captivating charming charismatic clever cleverly compelling confident delightful delight earned effective effortless elegant electric emotional emotionally engaging engrossing enjoyable entertaining epic excellent exceptional exciting exhilarating exquisite fantastic fascinating flawless fresh fun funny genius gorgeous gripping hilarious honest imaginative immersive impeccable impressive incredible ingenious inspired inspiring intelligent intense intimate intricate inventive iconic joy joyful layered legendary lovely lush magical magnificent majestic marvelous marvellous masterclass masterful masterfully masterpiece memorable mesmerizing mesmerising moving nuanced original outstanding perfect perfection perfectly phenomenal playful poetic poignant polished powerful precise profound provocative rewarding rich riveting satisfying sharp sincere slick smart soulful spectacular stellar striking stunning stunningly sublime subtle superb suspenseful sweet tender tense terrific thoughtful thrilling timeless touching transcendent tremendous triumphant unforgettable unique visceral vivid warm wholesome wise witty wonderful wonderfully heartfelt heartwarming heartbreaking devastating haunting hypnotic chilling creepy atmospheric gritty raw authentic believable grounded tight tightly gutting harrowing affecting resonant layered balanced cathartic charming endearing quotable rewatchable underrated well-acted well-made well-written well-crafted well-paced`.split(/\s+/);
const NEG = `annoying awful awkward bland bloated boring bored cheap cheesy clichéd cliché cliche cliched clumsy clunky cold confusing convoluted corny cringe cringey cringeworthy derivative dated disappointing disappointed disappointment distant dull dumb empty exhausting fake flat flimsy forced forgettable formulaic generic grating hollow incoherent inconsistent irritating jarring lame lazy lifeless long-winded mediocre melodramatic messy meandering mess mindless miscast monotonous muddled nonsensical obnoxious overacted overblown overdone overlong overrated overstuffed overwritten overwrought painful pointless pretentious predictable repetitive ridiculous rushed sappy shallow silly sloppy slow sluggish soulless stale stiff stilted stupid superficial tedious terrible thin tired tiresome tonal trite unbearable unconvincing underbaked underdeveloped underwhelming underwritten uneven unfunny uninspired uninteresting unearned unmemorable unnecessary unoriginal unremarkable unsatisfying vapid wasted waste weak wooden worthless drags dragged drag padded aimless lacking misguided muddy overstays dragging plodding preachy heavy-handed one-note one-dimensional paper-thin poorly badly`.split(/\s+/);
const POLARITY = new Map([...POS.map((w) => [w, 1]), ...NEG.map((w) => [w, -1])]);
for (const w of ["heartbreaking", "devastating", "haunting", "chilling", "creepy", "harrowing", "gutting", "intense", "tense", "emotional", "emotionally"]) POLARITY.set(w, 0.6);
for (const w of ["silly", "heavy", "slow", "long", "cold", "distant", "thin"]) POLARITY.set(w, -0.6);
// Everyday praise / complaint: too bland to be a term on its own, but they
// set the tone of a clause ("the acting is very good") and can lead a phrase
// about an aspect ("great performances", "bad writing").
const GENERIC_EVAL = new Map([["good", 1], ["great", 1], ["nice", 1], ["decent", 0.6], ["solid", 0.8], ["strong", 0.8], ["fine", 0.4], ["best", 1], ["better", 0.5], ["top-notch", 1], ["bad", -1], ["worse", -0.8], ["worst", -1], ["poor", -1], ["weaker", -0.6]]);
for (const [w, p] of GENERIC_EVAL) if (!POLARITY.has(w)) POLARITY.set(w, p);
// Ambiguous descriptions: they name a quality the film may have on purpose
// ("genuinely uncomfortable", "plays awkward well", "simple in a good way")
// or be criticised for ("a bit slow", "too long"). They carry no polarity of
// their own; the words around them decide (see contextModifier).
export const AMBIGUOUS = new Set(`awkward uncomfortable uneasy dark darker bleak grim slow slower slow-paced slowly strange weird odd bizarre trippy surreal simple simplistic unsettling disturbing disturbed uncanny quiet sad melancholy depressing long lengthy silly campy cheesy goofy chaotic messy gross brutal violent heavy cold distant confusing cryptic ambiguous restrained minimal minimalist understated subdued raw ugly grimy dirty sparse`.split(/\s+/));
for (const w of AMBIGUOUS) POLARITY.delete(w);
// Context that turns an ambiguous (or negative-looking) word into praise or
// into a complaint.
const HEDGE = new Set(["too", "overly", "bit", "little", "tad", "somewhat", "excessively", "needlessly", "unnecessarily", "way"]);
const PRAISE_ADV = new Set(["genuinely", "effectively", "deliciously", "wonderfully", "beautifully", "perfectly", "appropriately", "suitably", "delightfully", "brilliantly", "deliberately", "purposefully", "intentionally", "masterfully", "expertly", "fittingly", "gloriously", "refreshingly", "pleasantly", "satisfyingly", "properly"]);
const PORTRAY = new Set(["play", "plays", "played", "playing", "portray", "portrays", "portrayed", "portraying", "capture", "captures", "captured", "capturing", "convey", "conveys", "conveyed", "conveying", "depict", "depicts", "depicted", "depicting", "nail", "nails", "nailed", "sell", "sells", "sold", "evoke", "evokes", "evoked", "embody", "embodies", "embodied"]);
const GOOD_WAY = new Set(["good", "fun", "great", "best", "nice", "positive", "charming", "delightful", "endearing", "lovable", "loveable", "enjoyable", "entertaining", "satisfying"]);

// Words that only describe when they're part of a phrase.
const SOFT_POLAR = new Set(["slow", "long", "cold", "distant", "thin", "heavy", "intense", "tense", "emotional", "emotionally"]);

// Aspects of filmmaking you might describe.
const ASPECTS = new Set(`acting performance performances performer actor actors actress cast casting chemistry direction directing director cinematography camera camerawork shot shots shooting framing composition lighting colour color colours colors palette visuals visual imagery score soundtrack music sound editing edit cuts pacing pace paced runtime script screenplay writing written dialogue dialog story storytelling plot plotting narrative structure ending climax finale opening twist twists character characters characterization characterisation protagonist villain lead leads ensemble atmosphere tone mood themes theme message tension suspense humor humour jokes comedy drama romance action effects cgi production design costumes worldbuilding world-building premise concept execution set-pieces setpieces choreography`.split(/\s+/));

const ADJ_SUFFIX = /(ful|less|ous|ive|ible|able|ic|ical|esque|ish|ary)$/;
const ADJ_PREFIX = /^(un|over|under|mis|well|ill|half|self)[-a-z]{4,}(ed|ing|en|ful|ive|ous|ic|able|ible)$/;
const GENERIC_ADJ = new Set(["able", "available", "possible", "probable", "typical", "actual", "basic", "general", "historical", "musical", "political", "physical", "classic", "comic", "graphic", "public", "specific", "various", "previous", "serious", "obvious", "own", "american", "british", "english", "french", "japanese", "italian", "german", "christian", "jewish", "british", "visual", "cinematic", "dramatic", "romantic", "comedic"]);

export function termPolarity(t) { return POLARITY.get(t) || 0; }

/* ---------- Tokenising ---------- */

const TOKEN = /[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]*/g;

export function tokens(text) {
  const out = [];
  const s = String(text || "");
  let m, prevEnd = 0, clause = 0, sentence = 0;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(s))) {
    const raw = m[0].replace(/’/g, "'").replace(/['-]+$/, "");
    const gap = s.slice(prevEnd, m.index);
    const sentenceBreak = out.length === 0 || /[.!?]|\n/.test(gap);
    if (sentenceBreak && out.length) sentence++;
    if (out.length && /[.!?;:,()"“”—–]|\s-\s|\n/.test(gap)) clause++;
    out.push({ t: raw.toLowerCase(), raw, start: m.index, end: m.index + raw.length, clause, sentence, initial: sentenceBreak });
    prevEnd = m.index + m[0].length;
  }
  // "but", "though", "although", "however", "yet" also start a new clause.
  let shift = 0;
  for (const tk of out) { if (["but", "though", "although", "however", "yet", "whereas"].includes(tk.t)) shift++; tk.clause += shift; }
  return out;
}

const isNeg = (t) => NEGATORS.has(t) || /n't$/.test(t);

// Effective polarity of an occurrence spanning tokens [i, j): the term's own
// lexicon polarity if it has one (flipped by a negation just before it),
// otherwise the polarity of the rest of its clause.
function occurrencePolarity(toks, i, j, termWords) {
  const negatedAt = (k) => { for (let b = k - 1; b >= Math.max(0, k - 3); b--) { if (toks[b].clause !== toks[k].clause) break; if (isNeg(toks[b].t)) return true; } return false; };
  // The term itself (a negation inside it already flipped its meaning).
  let own = 0, ownNeg = termWords.some(isNeg);
  for (const w of termWords) own += termPolarity(w);
  let sum = 0;
  for (let k = 0; k < toks.length; k++) {
    if (toks[k].clause !== toks[i].clause || (k >= i && k < j)) continue;
    const p = termPolarity(toks[k].t);
    if (p) sum += negatedAt(k) ? -p : p;
  }
  const ctx = Math.abs(sum) < 0.5 ? 0 : Math.sign(sum);
  const mod = contextModifier(toks, i, j, termWords, own, ctx);
  if (mod !== null) return mod;
  if (own !== 0) {
    const eff = Math.sign(ownNeg !== negatedAt(i) ? -own : own);
    // The rest of the clause clearly says the opposite: ambiguous.
    return ctx === -eff && Math.abs(sum) > Math.abs(own) ? 0 : eff;
  }
  if (ownNeg) return -1;
  return ctx;
}

// Describing an intended quality vs criticising it. Returns a polarity, or
// null when nothing in the context speaks to it.
function contextModifier(toks, i, j, termWords, own, ctx) {
  const ambiguous = termWords.some((w) => AMBIGUOUS.has(w));
  if (!ambiguous && own >= 0) return null;
  const sent = toks[i].sentence;
  // "... in a good way", "... but in a fun way": praise, whatever the word.
  for (let k = j; k + 3 < toks.length && toks[k].sentence === sent && k < j + 9; k++) {
    if (toks[k].t === "in" && toks[k + 1].t === "a" && GOOD_WAY.has(toks[k + 2].t) && toks[k + 3].t === "way") return 1;
  }
  // Look back a few words within the clause (and across "and" / "/").
  const before = [];
  for (let k = i - 1; k >= Math.max(0, i - 4); k--) {
    if (toks[k].sentence !== sent) break;
    before.push(toks[k].t);
  }
  // An actor playing/portraying the quality: a description of the role, and
  // praise only if the clause praises it ("plays awkward and uncomfortable well").
  if (before.some((w) => PORTRAY.has(w))) {
    for (let k = j; k < Math.min(toks.length, j + 4) && toks[k].sentence === sent; k++) if (toks[k].t === "well" || toks[k].t === "convincingly" || toks[k].t === "perfectly") return 1;
    return Math.max(0, ctx);
  }
  if (!ambiguous) return null;
  const near = before.slice(0, 3);
  if (near.some((w) => PRAISE_ADV.has(w))) return 1;
  const h = near.findIndex((w) => HEDGE.has(w));
  // "not too long" is reassurance, not a complaint.
  if (h >= 0) return before.slice(h + 1, h + 3).some(isNeg) ? 0 : -1;
  return null;
}

/* ---------- Term rules ---------- */

function descriptiveness(words) {
  // 1 = clearly evaluative, 0.7 = adjective-like / aspect phrase, 0.45 = aspect noun alone, 0 = not descriptive.
  const content = words.filter((w) => !STOP.has(w) && !isNeg(w));
  if (!content.length) return 0;
  const polar = content.some((w) => POLARITY.has(w) && !(SOFT_POLAR.has(w) && words.length === 1));
  const adjLike = content.some((w) => ((ADJ_SUFFIX.test(w) || ADJ_PREFIX.test(w)) && !GENERIC_ADJ.has(w) && w.length > 4) || AMBIGUOUS.has(w));
  const aspect = content.some((w) => ASPECTS.has(w));
  if (words.length === 1) {
    const w = words[0];
    if (FILLER.has(w) || STOP.has(w)) return 0;
    if (POLARITY.has(w) && !SOFT_POLAR.has(w)) return 1;
    if (adjLike || AMBIGUOUS.has(w)) return 0.7;
    if (ASPECTS.has(w)) return 0.45;
    return 0;
  }
  if (polar) return 1;
  if (adjLike && aspect) return 0.85;
  if (adjLike || (aspect && content.some((w) => /ly$/.test(w) || ADJ_SUFFIX.test(w)))) return 0.7;
  if (aspect && content.length >= 2 && !content.every((w) => ASPECTS.has(w) || FILLER.has(w))) return 0.5;
  return 0;
}

function validPhrase(words) {
  const first = words[0], last = words[words.length - 1];
  const okEdge = (w, isFirst) => !STOP.has(w) || (isFirst && isNeg(w) && words.length >= 2) || (isFirst && w === "too");
  if (!okEdge(first, true) || STOP.has(last) || isNeg(last)) return false;
  const adjLike = (w) => !!w && (POLARITY.has(w) || ADJ_SUFFIX.test(w) || ADJ_PREFIX.test(w)) && !GENERIC_ADJ.has(w);
  // Filler can't lead a phrase ("really funny" says no more than "funny"),
  // except everyday praise/complaint about an aspect ("great performances").
  if (FILLER.has(first) && !(GENERIC_EVAL.has(first) && (ASPECTS.has(words[1]) || (adjLike(words[1]) && !GENERIC_EVAL.has(words[1]))))) return false;
  // ...nor end one, bar "<x> of <y>" idioms ("waste of time").
  if (FILLER.has(last) && !(words.length === 3 && words[1] === "of" && POLARITY.has(first))) return false;
  // Phrases need more than filler, and no word twice ("very very").
  if (words.every((w) => STOP.has(w) || FILLER.has(w) || isNeg(w))) return false;
  if (new Set(words).size !== words.length) return false;
  // A negation must govern something evaluative ("not funny", not "not sure").
  if (isNeg(first) && !words.slice(1).some((w) => POLARITY.has(w) || ADJ_SUFFIX.test(w))) return false;
  // Inside a trigram only light glue words are allowed ("waste of time", "lack of tension").
  if (words.length === 3 && STOP.has(words[1]) && !["of", "and", "to", "in", "on", "with", "but"].includes(words[1])) return false;
  return true;
}

/* ---------- Corpus ---------- */

// One entry per distinct review (rewatches that repeat the text are merged).
export function reviewCorpus(lib) {
  const out = [];
  for (const f of lib.films) {
    const seen = new Set();
    for (const v of f.reviews || []) {
      const text = v.review;
      if (!text || !text.trim()) continue;
      const h = v.reviewHash || text;
      if (seen.has(h)) continue;
      seen.add(h);
      const rating = v.rating ?? f.rating;
      out.push({ id: v.id || `${f.key}#${out.length}`, film: f, filmKey: f.key, title: f.title, year: f.year, rating, date: v.date || null, spoilers: !!v.spoilers, text });
    }
  }
  return out;
}

// Proper nouns: words written capitalised mid-sentence most of the time,
// plus every name in the TMDB credits of the films you reviewed.
function properNouns(corpus, toksByReview) {
  const cap = new Map(), all = new Map();
  corpus.forEach((r, i) => {
    for (const tk of toksByReview[i]) {
      if (tk.initial) continue;
      all.set(tk.t, (all.get(tk.t) || 0) + 1);
      if (/^[A-ZÀ-Þ]/.test(tk.raw)) cap.set(tk.t, (cap.get(tk.t) || 0) + 1);
    }
  });
  const proper = new Set();
  for (const [t, n] of all) if ((cap.get(t) || 0) / n >= 0.6 && !POLARITY.has(t) && !ASPECTS.has(t)) proper.add(t);
  for (const r of corpus) {
    const m = r.film.meta;
    if (!m) continue;
    for (const p of [...(m.cast || []), ...(m.directors || []), ...(m.writers || [])]) for (const w of String(p.name || "").toLowerCase().split(/[^a-zà-ÿ'-]+/)) if (w.length > 2 && !POLARITY.has(w) && !ASPECTS.has(w)) proper.add(w);
  }
  return proper;
}

// Token positions covered by the reviewed film's own title.
function titleMask(toks, title) {
  const tt = (String(title || "").toLowerCase().match(/[a-zà-ÿ][a-zà-ÿ'-]*/g) || []).filter((w) => !STOP.has(w));
  const mask = new Set();
  if (!tt.length) return mask;
  const set = new Set(tt);
  for (let i = 0; i < toks.length; i++) if (set.has(toks[i].t) && /^[A-ZÀ-Þ]/.test(toks[i].raw)) mask.add(i);
  return mask;
}

function excerpt(text, start, end) {
  // The sentence around the match, trimmed to ~240 characters.
  let a = start, b = end;
  while (a > 0 && !/[.!?\n]/.test(text[a - 1])) a--;
  while (b < text.length && !/[.!?\n]/.test(text[b])) b++;
  if (b < text.length) b++;
  while (a < start && /\s/.test(text[a])) a++;
  const MAX = 240;
  let pre = "", post = "";
  if (b - a > MAX) {
    const half = Math.floor((MAX - (end - start)) / 2);
    if (start - a > half) { a = Math.max(a, start - half); while (a < start && !/\s/.test(text[a - 1] || " ")) a++; pre = "…"; }
    if (b - end > half) { b = Math.min(b, end + half); while (b > end && !/\s/.test(text[b] || " ")) b--; post = "…"; }
  }
  const body = text.slice(a, b).replace(/\s+$/, "");
  return { text: pre + body + post, mark: [pre.length + (start - a), pre.length + (end - a)] };
}

/* ---------- Analysis ---------- */

// maxSingles: terms from a single review are not shown by default - one
// review is an anecdote, not a habit, and padding a short list with them
// would claim more than the data supports. firmReviews / firmSpecificity:
// a term is "firm" when it recurs in at least that many reviews and is
// mostly used on its own side; otherwise it is shown as "tentative".
// smallSample: a side with fewer reviews than this is flagged as small.
export const LANG_LIMITS = { perList: 12, minReviews: 2, maxSingles: 0, minSideReviews: 2, margin: 0.25, firmReviews: 3, firmSpecificity: 0.7, smallSample: 15 };

// lib: buildLibrary() output. Returns { raves, pans, reviewsHi, reviewsLo,
// mean, reviews } where each term is { term, word, kind, reviews, occurrences,
// films, polarity, score, occ: [{ reviewId, filmKey, title, year, rating,
// date, spoilers, excerpt, mark }] }.
export function analyzeReviewLanguage(lib, opts) {
  const o = { ...LANG_LIMITS, ...(opts || {}) };
  const mu = lib.mean ?? 3;
  const corpus = reviewCorpus(lib).filter((r) => r.rating !== null && r.rating !== undefined);
  // Clearly above / below your average (a 3.5★ review when you average
  // 3.49★ is neither).
  const side = (r) => (r.rating >= mu + o.margin ? "hi" : r.rating <= mu - o.margin ? "lo" : null);
  const nSide = { hi: corpus.filter((r) => side(r) === "hi").length, lo: corpus.filter((r) => side(r) === "lo").length };
  const result = { raves: [], pans: [], reviewsHi: nSide.hi, reviewsLo: nSide.lo, mean: mu, reviews: corpus.length, smallHi: nSide.hi < o.smallSample, smallLo: nSide.lo < o.smallSample };
  if (!corpus.length) return result;

  const toksByReview = corpus.map((r) => tokens(r.text));
  const proper = properNouns(corpus, toksByReview);
  // Weight: how clearly the review sits on its side of your average.
  const weight = (r) => 0.35 + 0.65 * Math.min(1, Math.abs(r.rating - mu) / 1.5);

  // term -> { words, sides: { hi: Map(reviewId -> occ[]), lo: ... }, other }
  const terms = new Map();
  corpus.forEach((r, ri) => {
    const s = side(r);
    const toks = toksByReview[ri];
    const mask = titleMask(toks, r.title);
    for (let n = 1; n <= 3; n++) {
      for (let i = 0; i + n <= toks.length; i++) {
        const span = toks.slice(i, i + n);
        if (span.some((tk) => tk.clause !== span[0].clause)) continue;
        let blocked = false;
        for (let k = i; k < i + n; k++) if (mask.has(k) || proper.has(toks[k].t) || toks[k].t.length < 2) { blocked = true; break; }
        if (blocked) continue;
        const words = span.map((tk) => tk.t);
        if (n === 1 ? (STOP.has(words[0]) || FILLER.has(words[0]) || words[0].length < 3) : !validPhrase(words)) continue;
        const d = descriptiveness(words);
        if (!d) continue;
        const key = words.join(" ");
        const pol = occurrencePolarity(toks, i, i + n, words);
        if (!terms.has(key)) terms.set(key, { words, d, hi: new Map(), lo: new Map(), use: { hi: 0, lo: 0 } });
        const e = terms.get(key);
        if (s) e.use[s] += weight(r) / Math.max(1, nSide[s]);
        // Context: love needs a non-critical use; don't needs a non-praising one.
        const polarTerm = words.some((w) => termPolarity(w) !== 0) || words.some(isNeg);
        const fits = s === "hi" ? (polarTerm ? pol > 0 : pol >= 0) : s === "lo" ? (polarTerm ? pol < 0 : pol <= 0) : false;
        if (!fits) continue;
        const ex = excerpt(r.text, span[0].start, span[n - 1].end);
        const bucket = e[s];
        if (!bucket.has(r.id)) bucket.set(r.id, []);
        bucket.get(r.id).push({ reviewId: r.id, filmKey: r.filmKey, title: r.title, year: r.year, rating: r.rating, date: r.date, spoilers: r.spoilers, excerpt: ex.text, mark: ex.mark, pol, w: weight(r) });
      }
    }
  });

  for (const s of ["hi", "lo"]) {
    if (nSide[s] < o.minSideReviews) continue;
    const other = s === "hi" ? "lo" : "hi";
    const cands = [];
    for (const [key, e] of terms) {
      const bucket = e[s];
      if (!bucket.size) continue;
      const occ = [...bucket.values()].flat();
      const wdocs = [...bucket.values()].reduce((a, list) => a + list[0].w, 0);
      // How specific to this side: share of the (per-review normalised) usage.
      const mine = e.use[s], theirs = e.use[other] || 0;
      const specificity = (mine + 0.02) / (mine + theirs + 0.04);
      const lenBonus = e.words.length === 1 ? 1 : e.words.length === 2 ? 1.25 : 1.35;
      const pol = occ.reduce((a, x) => a + x.pol, 0) / occ.length;
      const aligned = s === "hi" ? Math.max(0, pol) : Math.max(0, -pol);
      // A neutral word (an aspect like "pacing") must actually be used in
      // this side's direction somewhere, not just sit in a review.
      if (e.d < 1 && aligned < 0.3) continue;
      const score = e.d * lenBonus * Math.log2(1 + wdocs * 2) * (0.35 + 0.65 * specificity) * (0.8 + 0.4 * aligned);
      cands.push({ term: key, word: key, kind: e.words.length === 1 ? "word" : "phrase", words: e.words, reviews: bucket.size, occurrences: occ.length, films: new Set(occ.map((x) => x.filmKey)).size, polarity: Math.round(pol * 100) / 100, specificity: Math.round(specificity * 100) / 100, score, strong: e.d === 1, occ, reviewIds: new Set(bucket.keys()) });
    }
    // Longer phrases absorb the shorter terms they contain when they cover
    // (almost) the same reviews; otherwise the shorter, broader term wins.
    cands.sort((a, b) => b.score - a.score || b.reviews - a.reviews || a.term.localeCompare(b.term));
    const contains = (long, short) => ` ${long.term} `.includes(` ${short.term} `);
    const dropped = new Set();
    for (const a of cands) for (const b of cands) {
      if (a === b || dropped.has(a) || dropped.has(b) || a.words.length <= b.words.length || !contains(a, b)) continue;
      if (a.reviews >= 2 && a.reviews >= b.reviews * 0.75) dropped.add(b); else dropped.add(a);
    }
    const kept = cands.filter((c) => !dropped.has(c));
    const multi = kept.filter((c) => c.reviews >= o.minReviews);
    const singles = multi.length < 6 ? kept.filter((c) => c.reviews < o.minReviews && c.strong).slice(0, o.maxSingles) : [];
    const list = [...multi, ...singles].slice(0, o.perList).map(({ reviewIds, strong, words, ...t }) => ({ ...t, confidence: t.reviews >= o.firmReviews && t.specificity >= o.firmSpecificity ? "firm" : "tentative", share: Math.round((t.reviews / nSide[s]) * 100) / 100, hi: s === "hi" ? t.reviews : 0, lo: s === "lo" ? t.reviews : 0, occ: t.occ.map(({ w, ...x }) => x) }));
    result[s === "hi" ? "raves" : "pans"] = list;
  }
  return result;
}

// How each use of `term` (a word or phrase) in `text` reads in context:
// 1 praise, -1 criticism, 0 neither. For tests and debugging.
export function usePolarity(text, term) {
  const toks = tokens(text);
  const words = String(term).toLowerCase().split(/\s+/);
  const out = [];
  for (let i = 0; i + words.length <= toks.length; i++) {
    if (words.every((w, k) => toks[i + k].t === w)) out.push(occurrencePolarity(toks, i, i + words.length, words));
  }
  return out;
}
