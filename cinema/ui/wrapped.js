/* =========================================================
   Wrapped, the story: a full-screen run of cards you tap
   through, built from lib/wrapped.js. Each card is a small
   poster in one of the house colours. Cards without enough
   data behind them are left out of the run.
   Tap / → / space: on. Tap the left edge / ←: back. Esc: out.
   ========================================================= */
import { posterUrl } from "../lib/meta.js";
import { plural } from "../lib/util.js";
import { esc, fmt1, starsHtml } from "./charts.js";
import { stubby, professor, professorMood, badge } from "./art.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const int = (n) => Math.round(n).toLocaleString("en-US");
const reduced = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const listed = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
const shortTitle = (t) => (t.length > 34 && / or: |: /.test(t) ? t.split(/ or: |: /)[0] : t);

function pic(f, size) {
  const u = posterUrl(f.meta, size || "w342");
  return `<span class="wr-pic">${u ? `<img src="${u}" alt="${esc(f.title)}" decoding="async">` : `<span class="noposter" aria-hidden="true">${esc(f.title.slice(0, 1))}</span>`}</span>`;
}
const fan = (films) => `<div class="wr-fan n${films.length}">${films.map((f, i) => `<figure style="--i:${i}">${pic(f)}<figcaption>${starsHtml(f.rating)}</figcaption></figure>`).join("")}</div>`;
const big = (n, unit) => `<p class="wr-big"><span data-count="${Math.round(n)}">${int(n)}</span>${unit ? `<small>${unit}</small>` : ""}</p>`;
const kicker = (t) => `<p class="wr-kicker">${t}</p>`;
const say = (t) => `<p class="wr-say">${t}</p>`;
const head = (t) => `<h2 class="wr-head">${t}</h2>`;

/* ---------- The cards ---------- */

export function slides(w, years) {
  const out = [];
  const add = (id, tone, html) => out.push({ id, tone, html });

  add("title", "red", `${kicker(w.soFar ? "The story so far" : "The house proudly presents")}<h2 class="wr-title"><span>${w.year}</span>Wrapped</h2><div class="wr-toon">${stubby("cheer")}</div>${say("A picture in several short reels, starring you.")}<p class="wr-hint">Tap to begin</p>`);

  add("films", "paper", `${kicker(`In ${w.year} you watched`)}${big(w.viewings, w.viewings === 1 ? "film" : "films")}<div class="wr-pair"><figure>${pic(w.first.f)}<figcaption>First up<br><b>${esc(shortTitle(w.first.f.title))}</b></figcaption></figure><figure>${pic(w.last.f)}<figcaption>${w.soFar ? "Most recent" : "Last reel"}<br><b>${esc(shortTitle(w.last.f.title))}</b></figcaption></figure></div>${w.rewatches ? say(`${int(w.viewings - w.rewatches)} for the first time, ${plural(w.rewatches, "rewatch", "rewatches")}.`) : ""}`);

  if (w.hours >= 1) {
    const days = w.hours / 24;
    add("hours", "ink", `${kicker("You sat in the dark for")}${big(w.hours, "hours")}${say(days >= 1 ? `That's ${days.toFixed(1)} days without coming up for air.` : "Hardly a dent in the seat.")}${w.longest && w.shortest ? `<div class="wr-pair"><figure>${pic(w.longest)}<figcaption>Longest sit<br><b>${w.longest.runtime} min</b></figcaption></figure><figure>${pic(w.shortest)}<figcaption>Quickest visit<br><b>${w.shortest.runtime} min</b></figcaption></figure></div>` : ""}${w.missingRuntime ? `<p class="wr-note">${plural(w.missingRuntime, "film")} had no runtime to count.</p>` : ""}`);
  }

  const mx = Math.max(...w.months, 1);
  const tm = w.topMonth, td = w.topWeekday;
  add("calendar", "mustard", `${kicker(tm.at.length === 1 ? "Your busiest month" : "Your busiest months")}${head(listed(tm.at.map((i) => MONTHS[i])))}<div class="wr-months" role="img" aria-label="${w.months.map((n, i) => `${MONTHS[i]} ${n}`).join(", ")}">${w.months.map((n, i) => `<span class="${tm.at.includes(i) ? "top" : ""}" style="--h:${((n / mx) * 100).toFixed(0)}%;--i:${i}"><em>${n || ""}</em><i></i><b>${MONTHS[i][0]}</b></span>`).join("")}</div>${say(`${plural(tm.value, "film")} ${tm.at.length > 1 ? "in each" : "in one month"}. ${td.at.length === 1 ? `And ${DAYS[td.at[0]]} was movie day: ${int(td.value)} of your ${int(w.viewings)} landed there.` : `Favorite days: ${listed(td.at.map((i) => DAYS[i]))}.`}`)}`);

  if (w.genres.length >= 3) {
    const gm = w.genres[0].count;
    add("genres", "teal", `${kicker("On your marquee")}${head(esc(w.genres[0].label))}<ol class="wr-bars">${w.genres.map((g, i) => `<li style="--w:${((g.count / gm) * 100).toFixed(0)}%;--i:${i}"><span>${esc(g.label)}</span><i></i><b>${g.count}</b></li>`).join("")}</ol>${say(`Found in ${Math.round((w.genres[0].count / w.films) * 100)}% of everything you watched.`)}<p class="wr-note">A film can have several genres.</p>`);
  }

  if (w.actor) {
    const t = w.actor.tied;
    add("actor", "red", `${kicker("Your leading player")}${head(esc(w.actor.label))}${fan(w.actor.films.slice(0, 5))}${say(`${plural(w.actor.count, "film")}${w.actor.avg ? `, ${fmt1(w.actor.avg)}★ on average` : ""}. ${w.actor.count > 3 ? "They ought to have their own seat in your house." : "A familiar face by now."}`)}${t.length ? `<p class="wr-note">Just as often: ${esc(listed(t.slice(0, 3).map((x) => x.label)))}${t.length > 3 ? " and more" : ""}.</p>` : ""}`);
  }

  if (w.director) {
    const t = w.director.tied;
    add("director", "paper", `${kicker("In the director's chair")}${head(esc(w.director.label))}${fan(w.director.films.slice(0, 5))}${say(`${plural(w.director.count, "film")}${w.director.avg ? `, ${fmt1(w.director.avg)}★ on average` : ""}.`)}${t.length ? `<p class="wr-note">${esc(listed(t.slice(0, 3).map((x) => x.label)))}${t.length > 3 ? " and others" : ""} also had ${w.director.count}${(w.director.avg ?? 0) > (t[0].avg ?? 0) ? `; you rated ${esc(w.director.label)} higher` : ""}.</p>` : ""}`);
  }

  if (w.oldest && w.decades.length >= 3) {
    const dm = Math.max(...w.decades.map((d) => d.count));
    const foreign = w.languages.filter((l) => l.label !== "English");
    add("travel", "teal", `${kicker("You traveled back to")}<p class="wr-big">${w.oldest.year}</p><div class="wr-oldest">${pic(w.oldest)}<p><b>${esc(shortTitle(w.oldest.title))}</b><br>The oldest film you saw. You covered ${w.decades.length} different decades.</p></div><div class="wr-decades">${w.decades.map((d, i) => `<span style="--h:${((d.count / dm) * 100).toFixed(0)}%;--i:${i}"><em>${d.count}</em><i></i><b>’${String(d.key).slice(2)}s</b></span>`).join("")}</div>${foreign.length ? say(`Plus films in ${esc(listed(foreign.slice(0, 5).map((l) => l.label)))}.`) : ""}`);
  }

  if (w.average !== null) {
    const rm = Math.max(...w.ratings.map((r) => r.count), 1);
    add("ratings", "mustard", `${kicker("The critic's verdict")}<p class="wr-big">${fmt1(w.average)}<small>★ average</small></p><div class="wr-prof">${professor(professorMood(w.average))}</div><div class="wr-decades">${w.ratings.map((r, i) => `<span style="--h:${((r.count / rm) * 100).toFixed(0)}%;--i:${i}"><em>${r.count || ""}</em><i></i><b>${r.key % 1 ? (r.key < 1 ? "½" : "") : r.key + "★"}</b></span>`).join("")}</div>${w.liked ? say(`You gave out ${plural(w.liked, "heart")} along the way.`) : ""}`);
  }

  if (w.above.length && w.below.length) {
    const take = (f, up) => `<figure>${pic(f)}<figcaption><b>${esc(shortTitle(f.title))}</b><span class="wr-vs"><span>You <strong>${fmt1(f.rating)}</strong></span><span>Crowd <strong>${fmt1(f.crowd)}</strong></span></span>${up ? "You loved it more" : "Not for you"}</figcaption></figure>`;
    const more = [...w.below.slice(1), ...w.above.slice(1)].slice(0, 2);
    add("takes", "ink", `${kicker("Against the crowd")}${head("Your hot takes")}<div class="wr-pair takes">${take(w.below[0], false)}${take(w.above[0], true)}</div>${more.length ? say(more.map((f) => `<b>${esc(shortTitle(f.title))}</b>: you ${fmt1(f.rating)}★, crowd ${fmt1(f.crowd)}★`).join("<br>")) : ""}<p class="wr-note">The crowd is TMDB's average, out of 5.</p>`);
  }

  if (w.guilty) add("guilty", "red", `${kicker("A very special award")}${head(`${w.guilty.rating < 1 ? "Half a star" : `${fmt1(w.guilty.rating).replace(".0", "")} star${w.guilty.rating === 1 ? "" : "s"}`}.<br>One whole heart.`)}<div class="wr-award">${pic(w.guilty)}<span class="wr-heart" aria-hidden="true">♥</span></div>${say(`<b>${esc(w.guilty.title)}</b><br>One of your lowest ratings of the year, and you liked it anyway.`)}`);

  if (w.reviews >= 5) {
    add("words", "paper", `${kicker("You put pen to paper")}${big(w.words, "words")}${say(`across ${plural(w.reviews, "review")}. The longest, ${int(w.wordiest.words)} words, went to <b>${esc(shortTitle(w.wordiest.film.title))}</b>.`)}${w.catchphrase ? `<div class="wr-phrase"><small>Your catchphrase</small><strong>“${esc(w.catchphrase.phrase)}”</strong><small>in ${w.catchphrase.reviews} different reviews</small></div>` : ""}${w.loveWords.length >= 3 ? `<p class="wr-chips"><small>When you loved it</small>${w.loveWords.map((t) => `<span>${esc(t)}</span>`).join("")}</p>` : ""}${w.grumbles.length ? `<p class="wr-chips cold"><small>When you didn't</small>${w.grumbles.map((t) => `<span>${esc(t)}</span>`).join("")}</p>` : ""}`);
  }
  if (w.blurbs.length >= 2) add("blurbs", "teal", `${kicker("The critics are raving")}${head("(The critic is you)")}<div class="wr-blurbs">${w.blurbs.map((b, i) => `<blockquote style="--i:${i}"><p>“${esc(b.text)}”</p><footer>${starsHtml(b.rating)} ${esc(shortTitle(b.film.title))}</footer></blockquote>`).join("")}</div>`);

  const p = w.personality;
  add("persona", "mustard", `${kicker("Which makes you a")}<div class="wr-card"><div class="wr-badge">${badge(p.art, true)}</div>${head(esc(p.name))}<p>${esc(p.line)}</p></div><ul class="wr-why"><li class="wr-of">Of your ${int(w.films)} films:</li>${p.why.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);

  if (w.best.length) {
    const one = w.best.length === 1 ? w.best[0] : null;
    const rest = one ? w.runnersUp : [];
    add("best", "red", one
      ? `${kicker(`Your film of ${w.year}`)}<div class="wr-best">${pic(one, "w500")}</div>${head(esc(shortTitle(one.title)))}${say(`${starsHtml(one.rating)}<br>The only film you rated that high.`)}${rest.length ? `<div class="wr-wall" style="--n:${Math.min(rest.length, 9)}">${rest.slice(0, 18).map((f) => pic(f, "w154")).join("")}</div><p class="wr-note">${rest.length === 1 ? "The runner-up" : `The ${rest.length} runners-up`}, at ${fmt1(rest[0].rating)}★.</p>` : ""}`
      : `${kicker(`Your best of ${w.year}`)}${head(`${w.best.length} films at ${fmt1(w.best[0].rating)}★`)}<div class="wr-wall top" style="--n:${w.best.length > 9 ? 5 : w.best.length > 4 ? 3 : 2}">${w.best.slice(0, 15).map((f) => pic(f)).join("")}</div>${say("Nothing else you rated came higher.")}`);
  }

  const rows = [["Films", int(w.viewings)], ["Hours", int(w.hours)], ["Top genre", w.genres[0] && w.genres[0].label], ["Leading player", w.actor && w.actor.label], ["Director", w.director && w.director.label], ["Average", w.average !== null ? fmt1(w.average) + "★" : null], ["Film of the year", w.best.length === 1 ? shortTitle(w.best[0].title) : null]].filter((r) => r[1]);
  const other = years.find((y) => y !== w.year);
  add("end", "ink", `<h2 class="wr-theend">${w.soFar ? "To be continued" : "The End"}</h2><dl class="wr-recap"><dt class="wr-recap-h">${w.year} · ${esc(p.name)}</dt>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl><div class="wr-actions"><button type="button" class="btn-primary" data-wr="again">Watch it again</button>${other ? `<button type="button" class="btn-cancel" data-wr="year" data-year="${other}">See ${other}</button>` : ""}<button type="button" class="btn-cancel" data-wr="close">Back to the lobby</button></div>`);
  return out;
}

/* ---------- The player ---------- */

let open = null; // { year, close }

export const storyYear = () => (open ? open.year : null);
export function closeStory() { if (open) open.close(); }

// o: { years, onClose(), onYear(y) } - both are only called by the viewer's own action.
export function openStory(w, o) {
  closeStory();
  const deck = slides(w, o.years);
  const root = document.createElement("div");
  root.className = "wr-story";
  root.tabIndex = -1;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", `${w.year} Wrapped`);
  root.innerHTML = `<div class="wr-stage"><div class="wr-slides" aria-live="polite"></div><button type="button" class="wr-zone prev" aria-label="Previous card"></button><button type="button" class="wr-zone next" aria-label="Next card"></button><div class="wr-progress" aria-hidden="true">${deck.map(() => "<i></i>").join("")}</div><button type="button" class="wr-x" aria-label="Close Wrapped">✕</button></div>`;
  const hidden = [...document.body.children].filter((el) => !el.inert && el.tagName !== "SCRIPT");
  const back = document.activeElement;
  hidden.forEach((el) => { el.inert = true; });
  document.body.appendChild(root);
  document.documentElement.classList.add("wr-open");
  const box = root.querySelector(".wr-slides"), bars = [...root.querySelectorAll(".wr-progress i")];
  const prev = root.querySelector(".prev"), next = root.querySelector(".next");
  let at = -1, tick = null;

  const preload = (s) => { if (s) for (const m of s.html.matchAll(/<img src="([^"]+)"/g)) new Image().src = m[1]; };
  function countUp(el) {
    const goal = Number(el.dataset.count), steps = 12;
    let i = 0;
    clearInterval(tick);
    if (reduced() || goal < 5) return;
    el.style.minWidth = el.offsetWidth + "px";
    el.textContent = "0";
    tick = setInterval(() => { i++; el.textContent = int(goal * (1 - (1 - i / steps) ** 2)); if (i >= steps) clearInterval(tick); }, 70);
  }
  function go(i) {
    if (i < 0 || i >= deck.length || i === at) return;
    at = i;
    clearInterval(tick);
    const s = deck[i];
    const el = document.createElement("section");
    el.className = `wr-slide tone-${s.tone} card-${s.id}`;
    el.setAttribute("aria-label", `Card ${i + 1} of ${deck.length}`);
    el.innerHTML = `<div class="wr-frame"><div class="wr-body">${s.html}</div></div>`;
    // The old card stays underneath while the iris opens on the new one.
    const old = box.lastElementChild;
    while (box.children.length > 1) box.firstElementChild.remove();
    if (old) { old.setAttribute("aria-hidden", "true"); setTimeout(() => old.remove(), 600); }
    box.appendChild(el);
    fit(el);
    bars.forEach((b, k) => b.classList.toggle("on", k <= i));
    prev.disabled = i === 0;
    next.disabled = i === deck.length - 1;
    const n = el.querySelector("[data-count]");
    if (n) countUp(n);
    preload(deck[i + 1]); preload(deck[i + 2]);
  }
  // Short screens: shrink a card that would run past its frame.
  function fit(el) {
    const frame = el.querySelector(".wr-frame"), body = el.querySelector(".wr-body");
    body.style.zoom = "";
    const room = frame.clientHeight - parseFloat(getComputedStyle(frame).paddingTop) - parseFloat(getComputedStyle(frame).paddingBottom);
    if (body.scrollHeight > room) body.style.zoom = Math.max(0.6, room / body.scrollHeight).toFixed(3);
  }
  const refit = () => { const el = box.lastElementChild; if (el) fit(el); };

  const keys = (e) => {
    if (e.key === "Escape") { e.preventDefault(); o.onClose(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); go(at + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(at - 1); }
    else if (e.key === " " && !(e.target.closest && e.target.closest("button"))) { e.preventDefault(); go(at + 1); }
    else if (e.key === "Tab") {
      const f = [...root.querySelectorAll("button:not(:disabled)")];
      const edge = e.shiftKey ? f[0] : f[f.length - 1];
      if (document.activeElement === edge || !root.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
    }
  };
  let sx = null, swiped = false;
  root.addEventListener("pointerdown", (e) => { sx = e.clientX; swiped = false; });
  root.addEventListener("pointerup", (e) => { const d = sx === null ? 0 : e.clientX - sx; sx = null; if (Math.abs(d) > 45) { swiped = true; go(at + (d < 0 ? 1 : -1)); } });
  root.addEventListener("pointercancel", () => { sx = null; });
  root.addEventListener("click", (e) => {
    if (swiped) { swiped = false; return; }
    const act = e.target.closest("[data-wr]");
    if (act) return act.dataset.wr === "again" ? go(0) : act.dataset.wr === "year" ? o.onYear(Number(act.dataset.year)) : o.onClose();
    if (e.target.closest(".wr-x")) return o.onClose();
    if (e.target.closest(".prev")) return go(at - 1);
    if (e.target.closest(".next")) return go(at + 1);
  });
  document.addEventListener("keydown", keys);
  window.addEventListener("resize", refit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);

  open = {
    year: w.year,
    close() {
      open = null;
      clearInterval(tick);
      document.removeEventListener("keydown", keys);
      window.removeEventListener("resize", refit);
      hidden.forEach((el) => { el.inert = false; });
      document.documentElement.classList.remove("wr-open");
      root.remove();
      if (back && back.isConnected && back.focus) back.focus({ preventScroll: true });
    }
  };
  go(0);
  root.focus({ preventScroll: true });
}
