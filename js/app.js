/*
 * Bible Family Tree: interactive timeline engine.
 * Plain JS, no build step. Data comes from data/events.js and data/characters.js.
 */
(function () {
  "use strict";

  // interface text: T(key, vars, English) gives the Chinese of js/i18n.js when the site is in Chinese
  const I18 = window.I18N || { t: () => null, tlen: (s) => String(s).length, zh: false };
  const T = (k, v, en) => { const s = I18.t(k, v); return s == null ? en : s; };
  const tlen = I18.tlen;
  // from history, not the Bible: sources and the tag shown on events, people and activities
  const HSRC = window.HISTORY_SOURCES || {};
  const isHistRef = (ref) => /(^|;)\s*@/.test(ref || "");
  const HIST_TAG_T = T("hist.tag", null, "From history, not the Bible");
  const HIST_TAG = `<span class="hist-tag"><svg viewBox="0 0 10 10" aria-hidden="true"><rect x="1.5" y="1.5" width="7" height="7"/></svg>${HIST_TAG_T}</span>`;
  // the Bible's major events, then events known from history (data/history.js), drawn with a square
  const EVENTS = (window.TIMELINE_EVENTS || []).concat((window.HISTORY_EVENTS || []).map((e) => Object.assign(e, { hist: true })));
  const ERAS = window.TIMELINE_ERAS || [];
  const CHARS = window.TIMELINE_PEOPLE || window.TIMELINE_CHARACTERS || [];
  const $ = (id) => document.getElementById(id);
  const NS = "http://www.w3.org/2000/svg";
  const isTouch = window.matchMedia("(pointer: coarse)").matches;
  document.documentElement.classList.toggle("touch", isTouch);

  /* ───────────────────────── years ─────────────────────────
     Data years use historical numbering (no year 0; -1 = 1 B.C.E.).
     Internally we use astronomical years (t) so spans are continuous. */
  const A = (y) => (y < 0 ? y + 1 : y);
  const fromA = (t) => (t <= 0 ? t - 1 : t);
  const fmtYear = (y, long) => (I18.zh ? T((y < 0 ? "bce." : "ce.") + (long ? "long" : "short"), { y: Math.abs(y) })
    : y < 0 ? `${-y} ${long ? "B.C.E." : "BCE"}` : `${y} ${long ? "C.E." : "CE"}`);
  const fmtT = (t, long) => fmtYear(fromA(Math.round(t)), long);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));

  // a year worked out from Bible ages, or one the history sources give, needs no "c."
  const SURE_Q = (q) => q === "derived" || q === "history";
  /* An end whose year is estimated or assumed fades out, so a lifespan does not look surer (or longer)
     than it is. A living member's open end is not faded: their line runs truly to the present. */
  const FADE_AT = 0.4, FADE_TO = 0.08;   // the fade covers 40% of the lifespan from each unsure end
  const fadeEnds = (c) => [!SURE_Q(c.q[0]), !SURE_Q(c.q[1]) && !c.living];
  const fadeStops = (c) => {
    const [b, d] = fadeEnds(c);
    return [[0, b ? FADE_TO : 1], [b ? FADE_AT : 0, 1], [d ? 1 - FADE_AT : 1, 1], [1, d ? FADE_TO : 1]];
  };
  // a horizontal gradient for one lifespan, in the drawing's own units (a flat line has no height,
  // so a gradient sized to the line itself would not draw)
  function fadeGrad(parent, id, c, color) {
    const gr = el("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1: 0, x2: 1, y1: 0, y2: 0 }, parent);
    fadeStops(c).forEach(([o, a]) => el("stop", { offset: o, style: `stop-color:${color};stop-opacity:${a}` }, gr));
    return gr;
  }
  const fadeTo = (gr, x1, x2) => { gr.setAttribute("x1", x1); gr.setAttribute("x2", Math.max(x2, x1 + 1)); };
  function fmtRange(c) {
    const ca = T("c.", null, "c. ");
    const pb = SURE_Q(c.q[0]) ? "" : ca;
    const pd = SURE_Q(c.q[1]) ? "" : ca;
    // someone with no death in the sources (a living member of the Governing Body): an open end
    if (c.living) return I18.zh ? T("range.open", { pb, b: c.born }) : `${pb}${c.born} C.E. –`;
    if (I18.zh) {
      const v = { pb, pd, b: Math.abs(c.born), d: Math.abs(c.died) };
      return T(c.born < 0 && c.died < 0 ? "range.bce" : c.born < 0 ? "range.cross" : "range.ce", v);
    }
    if (c.born < 0 && c.died < 0) return `${pb}${-c.born} – ${pd}${-c.died} B.C.E.`;
    if (c.born < 0) return `${pb}${-c.born} B.C.E. – ${pd}${c.died} C.E.`;
    return `${pb}${c.born} – ${pd}${c.died} C.E.`;
  }
  // jobs (data/source/jobs.json): an icon after the name on the timeline and a label in the window
  const JOB_LABEL = {
    king: ["King", "Queen"], prophet: ["Prophet", "Prophetess"], falseprophet: ["False prophet", "False prophetess"], patriarch: ["Patriarch"], judge: ["Judge"], priest: ["Priest"],
    apostle: ["Apostle"], official: ["Official"], commander: ["Army commander"], writer: ["Bible writer"],
  };
  const jobName = (c, j) => {
    const f = c.gender === "f" ? 1 : 0;
    return T(`job.${j}${f ? ".f" : ""}`, null, null) || T(`job.${j}`, null, JOB_LABEL[j][f] || JOB_LABEL[j][0]);
  };
  const jobIcon = (j) => `<svg class="job-ic" aria-hidden="true"><use href="#job-${j}"/></svg>`;
  const JOB_STEP = 12;   // px per icon after a name on the timeline
  // text size from the Language menu (1 = normal); the CSS sizes and the timeline's row spacing scale by it
  let FS = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fs")) || 1;
  const labelW = (c) => c.nameW * FS + 16 + (c.jobs.length ? c.jobs.length * JOB_STEP + 2 : 0);
  const ageText = (c) => c.living ? "" : T("age", { a: c.assumed ? T("age.approx") : "", n: c.td - c.tb }, `${c.assumed ? "~" : ""}${c.td - c.tb} yrs`);

  CHARS.forEach((c) => {
    c.q = c.q || ["assumed", "assumed"];
    c.tb = A(c.born);
    c.td = A(c.died);
    c.assumed = c.q.includes("assumed");
    c.tier = c.tier || 3;
    // the zoom a person shows up at: key figures from history appear with the best-known Bible people,
    // but keep their tier-2 label style (tier 1 would draw their names larger and bolder)
    c.zt = c.hist && c.key ? 1 : c.tier;
    // the places in data/places.js that are not one of the activities become activities too, so the
    // window has one list
    const rawEvents = (c.events || []).slice();
    c.ev0 = rawEvents.slice();   // the activities in data order, which the Bible books band counts in
    const visits = ((window.PERSON_PLACES || {})[c.id] || []).map(([id, a, text, ref]) => {
      if (text === undefined) return [id, rawEvents[a]];
      const ev = [a, text, ref];
      rawEvents.push(ev);
      return [id, ev];
    });
    // activities from data/source/activities.json carry their place: [year, text, ref, { p }]
    rawEvents.forEach((ev) => { if (ev[3] && ev[3].p) visits.push([ev[3].p, ev]); });
    c.events = rawEvents.slice().sort((a, b) => a[0] - b[0]);
    c.places = placesOf(c, visits);
    c.jobs = c.jobs || [];
    c.nameW = tlen(c.name) * (c.tier === 1 ? 7.6 : 6.3);
    c.rel = c.rel || {};
    c.refs = c.refs || [];
  });
  const CHAR_BY_ID = new Map(CHARS.map((c) => [c.id, c]));

  /* places in a person's life (data/places.js): each stop is { id, n, k, y }, where k is the index of
     its activity in c.events and n is the number on that place's pin, counted by first visit */
  function placesOf(c, visits) {
    if (!visits.length || !window.BibleMap) return null;
    const stops = visits.map(([id, ev]) => (ev && BibleMap.place(id) ? { id, k: c.events.indexOf(ev), y: ev[0] } : null))
      .filter(Boolean).sort((a, b) => a.k - b.k);
    const nums = new Map();
    stops.forEach((st) => { if (!nums.has(st.id)) nums.set(st.id, nums.size + 1); st.n = nums.get(st.id); });
    return stops.length ? stops : null;
  }
  const REL_KEYS = [["father", "Father"], ["mother", "Mother"], ["spouses", "Spouse"], ["siblings", "Sibling"], ["children", "Child"]];
  CHARS.forEach((c) => {
    const ids = new Set();
    for (const [k] of REL_KEYS) for (const id of c.rel[k] || []) if (CHAR_BY_ID.has(id)) ids.add(id);
    c.relIds = [...ids];
    c.nRel = ids.size;
  });

  /* who is shown: everyone, key figures only, or only the line from Adam to Jesus */
  const SHOW_MODES = { all: T("show.all", null, "Everyone"), key: T("show.key", null, "Key figures"), line: T("show.line", null, "Adam to Jesus line"),
    mine: T("show.mine", null, "My bookmarks") };

  /* My notes and bookmarks: kept only in this browser (localStorage "bt-notes"),
     as { person id: { s: starred, n: note text, t: last change } } */
  let NOTES = {};
  try { NOTES = JSON.parse(localStorage.getItem("bt-notes") || "{}") || {}; } catch (_) {}
  const isStarred = (c) => !!(NOTES[c.id] && NOTES[c.id].s);
  const noteText = (c) => (NOTES[c.id] && NOTES[c.id].n) || "";
  function setNote(c, patch) {
    const o = Object.assign({}, NOTES[c.id], patch, { t: Date.now() });
    if (!o.s && !(o.n || "").trim()) delete NOTES[c.id]; else NOTES[c.id] = o;
    try { localStorage.setItem("bt-notes", JSON.stringify(NOTES)); return true; } catch (_) { return false; }
  }
  // by job or family role: any number of groups can be picked, and anyone in any of them is shown.
  // The jobs come from data/source/jobs.json; husband/wife/son/daughter from the recorded relatives
  // (they have no icon on the timeline).
  const SHOW_JOBS = { king: "Kings and queens", prophet: "Prophets", falseprophet: "False prophets", patriarch: "Patriarchs", judge: "Judges", priest: "Priests",
    apostle: "Apostles", official: "Officials", commander: "Army commanders", writer: "Bible writers" };
  const SHOW_FAM = { husband: "Husbands", wife: "Wives", son: "Sons", daughter: "Daughters" };
  const nRel = (c, k) => ((c.rel && c.rel[k]) || []).length + ((c.relNames && c.relNames[k]) || []).length;
  const GROUP = {};
  const GROUP_NAME = {};
  for (const [j, en] of Object.entries(SHOW_JOBS)) { GROUP[j] = (c) => c.jobs.includes(j); GROUP_NAME[j] = T("show.job." + j, null, en); }
  GROUP.husband = (c) => c.gender === "m" && nRel(c, "spouses") > 0;
  GROUP.wife = (c) => c.gender === "f" && nRel(c, "spouses") > 0;
  GROUP.son = (c) => c.gender === "m" && nRel(c, "father") + nRel(c, "mother") > 0;
  GROUP.daughter = (c) => c.gender === "f" && nRel(c, "father") + nRel(c, "mother") > 0;
  for (const [g, en] of Object.entries(SHOW_FAM)) GROUP_NAME[g] = T("show.fam." + g, null, en);
  let showMode = "key";             // all | key | line | mine; the site opens on Key figures
  let showGroups = new Set();       // the picked jobs and family roles; they narrow the people of showMode
  let showAll = false;              // with several groups: false = anyone in any of them, true = only people in all of them
  let booksOn = false;              // the Bible books band (the book button in the top bar)
  try { booksOn = localStorage.getItem("bt-books") === "1"; } catch (_) {}
  try {
    // "line;g:wife,husband" (older: "g:king" with no mode before it)
    // Before Key figures became the default, every visit saved a plain "all", so that
    // value is read once more as "nothing picked yet" (bt-show-v marks it done).
    let saved = localStorage.getItem("bt-show") || "";
    if (!localStorage.getItem("bt-show-v") && saved === "all") saved = "";
    localStorage.setItem("bt-show-v", "2");
    const [m, gs] = saved.split(";");
    const g = /^[ga]:/.test(m) ? m : gs || "";
    if (/^[ga]:/.test(g)) { showGroups = new Set(g.slice(2).split(",").filter((k) => GROUP[k])); showAll = g[0] === "a"; }
    showMode = SHOW_MODES[m] ? m : /^[ga]:/.test(m) ? "all" : "key";
  } catch (_) {}
  const showKey = () => showMode + (showGroups.size ? ";" + (showAll ? "a:" : "g:") + [...showGroups].join(",") : "");
  const inBase = (c) => showMode === "all" || (showMode === "line" ? !!c.line : showMode === "mine" ? isStarred(c) : !!(c.key || c.line));
  const inGroups = (c) => !showGroups.size || [...showGroups][showAll ? "every" : "some"]((g) => GROUP[g](c));
  const inMode = (c) => inBase(c) && inGroups(c);
  const filtered = () => showMode !== "all" || showGroups.size > 0;

  const T0 = A(-4026) - 90;
  const TIMELINE_END = 2025;  // history after the Bible runs to here; nothing is drawn after it
  const TEND = A(TIMELINE_END);
  const T1 = TEND + 50;
  const TB = A(100) + 70;    // the Bible's years end here; the opening view fits T0 to TB
  const TIER = { 1: 0.45, 2: 1.4, 3: 3.4, 4: 7 };   // px-per-year needed to show each tier
  const MAX_PPY = 140;

  /* ───────────────────────── DOM ───────────────────────── */
  const stage = $("stage"), svg = $("timeline");
  const g = { eras: $("gEras"), cursor: $("gCursor"), axis: $("gAxis"), rels: $("gRels"), life: $("gLife"), main: $("gMain"), books: $("gBooks"), events: $("gEvents"), dots: $("gDots"), lifeSel: $("gLifeSel"), tracks: $("gTracks"), lifeActs: $("gLifeActs") };
  const eraLabelBox = $("eraLabels");
  const tip = $("eventTip");

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  /* ───────────────────────── layout ───────────────────────── */
  let W = 0, H = 0, L = {};
  const ERA_ROWS = 3;
  function layout() {
    W = stage.clientWidth; H = stage.clientHeight;
    const mobile = W < 760;
    const eraStep = Math.round(15 * FS);
    const top = (mobile ? 56 + (ERA_ROWS - 1) * eraStep : 64) + 30;   // room for the era names above the people
    const bottom = mobile ? 104 : 108;
    let lineY = Math.round(top + (H - top - bottom) * (mobile ? 0.5 : 0.55));
    const laneStep = Math.round((mobile ? 28 : 31) * FS), trackStep = Math.round((mobile ? 30 : 34) * FS);
    // event labels sit in a fixed band of rows under the axis; the personal tracks start below it
    const evRows = mobile ? 2 : 3, evRowStep = Math.round(22 * FS), under = 40 + (evRows - 1) * evRowStep + Math.round(11 * FS) + 22;
    // with the Bible books band on, its rows sit just above the main line and the people move up.
    // So that the top people stay on screen, the line moves down as far as it needs to (keeping room
    // for three opened lifespans under it); where even that is not enough, the band has fewer rows
    // and the books that don't fit go into its "+3" marks
    const lanesFor = (y, band) => Math.floor((y - band - top - 22) / laneStep);
    let bookRows = mobile ? 6 : 7;
    const bookStep = Math.round((mobile ? 14 : 15) * FS);
    let band = 0;
    if (booksOn) {
      const want = Math.max(1, Math.min(lanesFor(lineY, 0), mobile ? 3 : 4));
      band = bookRows * bookStep + 6;
      const need = Math.max(0, top + 22 + want * laneStep + band - lineY);
      const limit = mobile ? H - bottom - 4 : H - 58;
      lineY += Math.max(0, Math.min(need, limit - 16 - 2 * trackStep - under - lineY));
      bookRows = Math.max(2, Math.min(bookRows, Math.floor((lineY - top - 22 - want * laneStep - 6) / bookStep)));
      band = bookRows * bookStep + 6;
    }
    const evRow0 = lineY + 40;
    L = {
      mobile, top, bottom, lineY, laneStep, eraStep, evRows, evRow0, evRowStep, bookRows, bookStep, band,
      maxLanes: booksOn ? Math.max(1, lanesFor(lineY, band)) : Math.max(3, lanesFor(lineY, 0)),
      trackY0: lineY + under,
      trackStep,
    };
    lastPack.key = "";
  }

  /* ───────────────────────── view ───────────────────────── */
  const view = { t0: T0, ppy: 0.3 };
  // zoom is measured against the Bible's years (shared links keep their meaning); you can zoom out to see everything
  const fitPpy = () => (W - (L.mobile ? 32 : 80)) / (TB - T0);
  const allPpy = () => (W - (L.mobile ? 32 : 80)) / (T1 - T0);
  const X = (t) => (t - view.t0) * view.ppy;
  const tAt = (x) => view.t0 + x / view.ppy;

  function clampView() {
    const minP = allPpy() * 0.85;
    view.ppy = Math.min(MAX_PPY, Math.max(minP, view.ppy));
    const span = W / view.ppy;
    if (span >= T1 - T0) {
      view.t0 = (T0 + T1) / 2 - span / 2;
    } else {
      const pad = span * 0.35;
      view.t0 = Math.max(T0 - pad, Math.min(T1 + pad - span, view.t0));
    }
  }
  function fit() { view.ppy = fitPpy(); view.t0 = (T0 + TB) / 2 - W / view.ppy / 2; clampView(); }
  function zoomAt(factor, x) {
    const t = tAt(x);
    view.ppy *= factor; clampView();
    view.t0 = t - x / view.ppy; clampView();
    requestRender();
  }

  let anim = null;
  function animateTo(centerT, ppy, dur) {
    const from = { c: tAt(W / 2), p: Math.log(view.ppy) };
    const to = { c: centerT, p: Math.log(Math.min(MAX_PPY, Math.max(allPpy() * 0.85, ppy))) };
    const start = performance.now(); dur = dur || 700;
    if (anim) cancelAnimationFrame(anim);
    const step = (now) => {
      const k = Math.min(1, (now - start) / dur);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      view.ppy = Math.exp(from.p + (to.p - from.p) * e);
      view.t0 = from.c + (to.c - from.c) * e - W / 2 / view.ppy;
      clampView(); render();
      anim = k < 1 ? requestAnimationFrame(step) : null;
    };
    anim = requestAnimationFrame(step);
  }

  let raf = 0;
  function requestRender() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); }

  /* ───────────────────────── static elements ───────────────────────── */
  const eraEls = ERAS.map((e, i) => {
    const rect = el("rect", { class: "era-band", y: 0 }, g.eras);
    if (i % 2) rect.style.fill = "transparent";
    const lab = document.createElement("div");
    lab.className = "era-label"; lab.textContent = e.name;
    eraLabelBox.appendChild(lab);
    return { e, rect, lab, tw: tlen(e.name) * 7.4, a: A(e.from), b: A(e.to) };
  });
  // dotted lines mark era boundaries only; events inside an era already have their own node and label
  const sepEls = [...new Set(ERAS.flatMap((e) => [A(e.from), A(e.to)]))].map((t) => ({ t, line: el("line", { class: "era-sep" }, g.eras) }));

  const mainGlow = el("line", { class: "main-line-glow" }, g.main);
  const mainLine = el("line", { class: "main-line" }, g.main);
  const spanHl = el("line", { class: "span-hl", stroke: "var(--accent)" }, g.main);
  // the selected person's lifespan, drawn whole above the names so other people's names never break it
  const selLife = el("path", { class: "life is-hover life-sel" }, g.lifeSel);
  const lifeDefs = el("defs", {}, g.life);
  let selGrad = null, selGradC = null;

  const evEls = EVENTS.map((ev) => {
    const t = A(ev.year);
    const stem = el("line", { class: "ev-stem" }, g.events);
    const node = el("g", { class: "ev-node" + (ev.hist ? " hist" : ""), tabindex: "0", role: "button", "aria-label": `${ev.title}, ${fmtYear(ev.year, true)}` }, g.events);
    if (ev.hist) {   // from history, not the Bible: a smaller square
      el("rect", { class: "ev-halo", x: -10, y: -10, width: 20, height: 20 }, node);
      el("rect", { class: "ev-ring", x: -5, y: -5, width: 10, height: 10 }, node);
      el("rect", { class: "ev-core", x: -2, y: -2, width: 4, height: 4 }, node);
    } else {
      el("circle", { class: "ev-halo", r: 15 }, node);
      el("circle", { class: "ev-ring", r: 7.5 }, node);
      el("circle", { class: "ev-core", r: 3 }, node);
    }
    el("circle", { r: 20, fill: "transparent" }, node);
    const label = el("text", { class: "ev-label" + (ev.hist ? " hist" : "") }, g.events);
    label.textContent = ev.title;
    const year = el("text", { class: "ev-year" }, g.events);
    year.textContent = (ev.approx ? T("c.", null, "c. ") : "") + fmtYear(ev.year);
    node.__ev = ev;
    return { ev, t, stem, node, label, year, w: tlen(ev.title) * 7.3 + 14 };
  });

  /* Dots are created lazily, the first time a person comes into view,
     so thousands of people cost nothing until they are needed. */
  const dotEls = CHARS.map((c) => ({ c, node: null, life: null, sel: null, name: null, gap: 0, visible: false, lane: -1 }));
  const DOT_BY_ID = new Map(dotEls.map((d) => [d.c.id, d]));
  function buildDot(d) {
    const c = d.c;
    d.life = el("path", { class: "life" + (c.q[1] === "assumed" ? " q-assumed" : "") }, g.life);
    if (fadeEnds(c).some(Boolean)) {
      d.grad = fadeGrad(lifeDefs, "lf" + lifeDefs.childElementCount, c, "var(--fg)");
      d.life.style.stroke = `url(#${d.grad.id})`;
    }
    const node = el("g", {
      class: `dot tier-${c.tier} q-${c.q[0]}${c.line ? " on-line" : ""}${c.hist ? " hist" : ""}`, tabindex: "0", role: "button",
      "aria-label": `${c.name}, ${fmtRange(c)}`,
    }, g.dots);
    el("rect", { class: "hit", x: -12, y: -L.laneStep / 2, width: labelW(c) + 10, height: L.laneStep }, node);   // as tall as a lane, so neighbours leave no gap
    d.sel = el("circle", { class: "d-sel", r: 10, stroke: "transparent" }, node);
    const r0 = c.tier === 1 ? 5.5 : 4.5, rc = SURE_Q(c.q[0]) ? r0 : 2;
    if (c.hist) {   // known from history, not the Bible: square marks, filled the same way as the round ones
      const sq = (cls, r) => el("rect", { class: cls, x: -r * 0.9, y: -r * 0.9, width: r * 1.8, height: r * 1.8 }, node);
      sq("d-ring", r0);
      if (c.q[0] !== "assumed") sq("d-core", rc);
    } else {
      el("circle", { class: "d-ring", r: r0 }, node);
      if (c.q[0] !== "assumed") el("circle", { class: "d-core", r: rc }, node);
    }
    const name = el("text", { class: "d-name", x: 11, y: 4 }, node);
    name.textContent = c.name;
    d.name = name;
    if (c.jobs.length) {
      d.jobs = el("g", { class: "d-jobs" }, node);
      c.jobs.forEach((j, i) => el("use", { href: `#job-${j}`, x: i * JOB_STEP, y: -5.5, width: 11, height: 11 }, d.jobs));
    }
    const yr = el("text", { class: "d-year", x: 11, y: 4 + 11 * FS }, node);
    yr.textContent = fmtYear(c.born);
    node.__c = c;
    d.node = node;
    node.style.display = "none"; d.life.style.display = "none";
  }

  /* ───────────────────────── lane packing ─────────────────────────
     Only people near the view are packed, most important first.
     Whoever finds no free lane is hidden until you zoom in further,
     so names never pile on top of each other. The packed window is
     wider than the screen, so panning a little does not reshuffle lanes. */
  const lastPack = { ppy: 0, key: "", a: 0, b: 0 };
  const prio = (c) => (c.tier * 1000) - (c.line ? 300 : 0) - (c.key ? 200 : 0) - Math.min(150, c.nRel * 10 + c.refs.length * 5);
  function packLanes(cands, force) {
    const span = W / view.ppy;
    const a = tAt(0), b = tAt(W);
    const inside = a >= lastPack.a && b <= lastPack.b;
    // Hovering or pinning someone who already has a lane must not repack: the dot would
    // jump away from under the cursor, lose the hover, jump back, and flicker.
    // Only repack when such a person is in range but has no lane yet.
    const unplaced = cands.some((d) => d.lane < 0 && (isPinned(d.c) || d.c === hoverC) && d.c.td >= lastPack.a - 40 && d.c.tb <= lastPack.b);
    const key = showKey();
    if (!force && !unplaced && inside && key === lastPack.key && Math.abs(view.ppy / lastPack.ppy - 1) < 0.12) return;
    lastPack.key = key; lastPack.ppy = view.ppy; lastPack.a = a - span; lastPack.b = b + span;
    for (const d of dotEls) d.lane = -1;
    const list = cands.filter((d) => d.c.td >= lastPack.a - 40 && d.c.tb <= lastPack.b);
    list.sort((p, q) => (isPinned(q.c) - isPinned(p.c)) || prio(p.c) - prio(q.c) || p.c.tb - q.c.tb);
    const lanes = Array.from({ length: L.maxLanes }, () => []);   // per lane: [start, labelEnd, lifeEnd]
    const free = (lane, s, e, idx) => lane.every((iv) => e <= iv[0] || s >= iv[idx]);
    for (const d of list) {
      const c = d.c, lw = (labelW(c) + 14) / view.ppy;
      const s = c.tb, lbl = c.tb + lw, life = Math.max(c.td, lbl);
      let lane = lanes.findIndex((ln) => ln.every((iv) => life <= iv[0] || s >= iv[2]));
      if (lane < 0) lane = lanes.findIndex((ln) => free(ln, s, lbl, 1));
      if (lane < 0 && (isPinned(c) || c === hoverC)) { let m = Infinity; lanes.forEach((ln, i) => { const o = ln.filter((iv) => !(lbl <= iv[0] || s >= iv[1])).length; if (o < m) { m = o; lane = i; } }); }
      if (lane < 0) continue;
      d.lane = lane;
      lanes[lane].push([s, lbl, life]);
    }
  }
  const laneY = (lane) => L.lineY - 30 - L.band - lane * L.laneStep;

  /* ───────────────────────── render ───────────────────────── */
  let hoverC = null, cursorT = null, packForce = false;
  let cardTop = Infinity;   // the hover card's top edge; track notes stop above it

  function render() {
    const { lineY } = L;
    svg.classList.toggle("has-hover", !!hoverC);

    // eras: on a wide screen a name shows when it fits inside its band; on a phone the bands are
    // too narrow for that, so names stack left to right in up to ERA_ROWS rows at the top.
    if (L.mobile && eraEls[0].mw !== W) eraEls.forEach((o) => { o.mw = W; o.pw = o.lab.offsetWidth; });
    const eraRows = [];
    eraEls.map((o) => {
      const xa = X(o.a), xb = X(o.b);
      o.rect.setAttribute("x", xa); o.rect.setAttribute("width", Math.max(0, xb - xa)); o.rect.setAttribute("height", H);
      return { o, va: Math.max(xa, 0), vb: Math.min(xb, W) };
    }).forEach(({ o, va, vb }) => {
      let show = vb - va > o.tw * FS + 24, row = 0;
      const cx = (va + vb) / 2;
      if (L.mobile) {
        show = false;
        const half = o.pw / 2 + 6, lx = Math.min(W - half, Math.max(half, cx));
        if (vb > va && lx - half < vb && lx + half > va) {
          for (row = 0; row < ERA_ROWS; row++) {
            if (!(eraRows[row] || []).some(([p, q]) => lx - half < q && lx + half > p)) { (eraRows[row] = eraRows[row] || []).push([lx - half, lx + half]); show = true; break; }
          }
        }
        if (show) { o.lab.style.left = lx + "px"; o.lab.style.top = ""; o.lab.style.transform = `translate(-50%, ${row * L.eraStep}px)`; }
      } else if (show) { o.lab.style.left = cx + "px"; o.lab.style.transform = ""; }
      o.lab.style.opacity = show ? 1 : 0;
    });
    sepEls.forEach(({ t, line: s }) => {
      const x = X(t);
      s.setAttribute("x1", x); s.setAttribute("x2", x); s.setAttribute("y1", L.top - 4); s.setAttribute("y2", H - L.bottom + 20);
    });

    // main line
    const x0 = Math.max(-10, X(T0 + 40)), x1 = Math.min(W + 10, X(TEND));
    for (const ln of [mainLine, mainGlow]) { ln.setAttribute("x1", x0); ln.setAttribute("x2", x1); ln.setAttribute("y1", lineY); ln.setAttribute("y2", lineY); }

    // axis
    g.axis.textContent = "";
    const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
    const minPx = (L.mobile ? 64 : 84) * FS;
    const step = steps.find((s) => s * view.ppy >= minPx) || 2000;
    const minor = steps[Math.max(0, steps.indexOf(step) - 2)];
    const tA = tAt(-40), tB = tAt(W + 40);
    const ticks = (st) => {
      const out = [];
      for (let bce = Math.ceil((1 - tB) / st) * st; bce <= 1 - tA; bce += st) if (bce >= 1) out.push(1 - bce);
      for (let ce = Math.ceil(Math.max(1, tA) / st) * st; ce <= Math.min(tB, TEND); ce += st) out.push(ce);
      return out;
    };
    if (minor * view.ppy >= 9) for (const t of ticks(minor)) el("line", { class: "axis-tick minor", x1: X(t), x2: X(t), y1: lineY, y2: lineY + 4 }, g.axis);
    for (const t of ticks(step)) {
      const x = X(t);
      el("line", { class: "axis-tick", x1: x, x2: x, y1: lineY, y2: lineY + 8 }, g.axis);
      el("text", { class: "axis-label", x: x, y: lineY + 21, "text-anchor": "middle" }, g.axis).textContent = fmtT(t);
    }

    // events: nodes + labels in rows under the axis. Each label's stem drops straight down from
    // its dot, so a label may only go in a row if its stem crosses no label in the rows above,
    // and no deeper label's stem runs through it. A label may sit centred on its stem or slide
    // left or right of it to fit; one that fits nowhere waits for more zoom (its dot still
    // shows the details on hover or tap).
    const rows = Array.from({ length: L.evRows }, () => []);   // [a, b] of each placed label
    const stems = [];                                            // [x, row] of each placed label
    const rowY = (r) => L.evRow0 + r * L.evRowStep;
    const PAD = 10;
    const xs = evEls.map((o) => X(o.t));
    evEls.forEach((o, i) => {
      const x = xs[i];
      const on = x > -60 && x < W + 60;
      o.node.style.display = on ? "" : "none";
      o.node.setAttribute("transform", `translate(${x},${lineY})`);
      let row = -1, lx = x;
      if (on && !o.mw) { o.label.style.display = ""; const m = o.label.getComputedTextLength(); if (m) o.w = o.mw = m + 14; }
      const fits = (r, cx) => {
        const a = cx - o.w / 2, b = cx + o.w / 2;
        if (x < a + 4 || x > b - 4) return false;
        if (rows[r].some(([p, q]) => a < q + PAD && b > p - PAD)) return false;
        for (let k = 0; k < r; k++) if (rows[k].some(([p, q]) => x > p - 6 && x < q + 6)) return false;
        return !stems.some(([sx, sr]) => sr > r && sx > a - 6 && sx < b + 6);
      };
      const clampX = (cx) => Math.min(W - o.w / 2 - 6, Math.max(o.w / 2 + 6, cx));
      if (on) {
        // prefer a spot that leaves the dots still to come uncovered, so their stems can pass
        let best = Infinity;
        const tries = [clampX(x), clampX(x + o.w / 2 - 14), clampX(x - o.w / 2 + 14)];
        for (let r = 0; r < L.evRows; r++) tries.forEach((cx, k) => {
          if (!fits(r, cx)) return;
          const a = cx - o.w / 2 - 6, b = cx + o.w / 2 + 6;
          const blocks = xs.filter((ox, j) => j > i && ox > a && ox < b).length;
          const score = blocks * 2 + r + (k ? 0.5 : 0);
          if (score < best) { best = score; row = r; lx = cx; }
        });
        if (row >= 0) { rows[row].push([lx - o.w / 2, lx + o.w / 2]); stems.push([x, row]); }
      }
      const vis = row >= 0;
      o.label.style.display = o.year.style.display = o.stem.style.display = vis ? "" : "none";
      if (vis) {
        const y = rowY(row);
        o.label.setAttribute("x", lx); o.label.setAttribute("y", y); o.label.setAttribute("text-anchor", "middle");
        o.year.setAttribute("x", lx); o.year.setAttribute("y", y + 11 * FS); o.year.setAttribute("text-anchor", "middle");
        o.stem.setAttribute("x1", x); o.stem.setAttribute("x2", x); o.stem.setAttribute("y1", lineY + 26); o.stem.setAttribute("y2", y - 10 * FS);
      }
    });

    // characters
    // with a filter on, fewer people compete for space, so they show up sooner
    // the best-known people show from the opening view on, so a first visit is not an empty line
    const need = (c) => c.zt === 1 ? Math.min(TIER[1], fitPpy() * 0.98) : TIER[filtered() ? Math.min(c.zt, 3) : c.zt];
    const cands = dotEls.filter((d) => isPinned(d.c) || hoverC === d.c || (inMode(d.c) && view.ppy >= need(d.c)));
    packLanes(cands, packForce); packForce = false;
    const relSet = new Set(hoverC ? hoverC.relIds : []);
    for (const d of dotEls) {
      const c = d.c;
      const xb = X(c.tb), xd = X(c.td);
      const on = d.lane >= 0 && xd > -40 && xb < W + 40;
      if (!on) {
        if (d.visible) { d.node.style.display = "none"; d.life.style.display = "none"; d.visible = false; }
        continue;
      }
      if (!d.node) buildDot(d);
      if (!d.visible) {
        d.node.style.display = ""; d.life.style.display = "";
        d.node.classList.add("entering");
        requestAnimationFrame(() => d.node.classList.remove("entering"));
        d.visible = true;
      }
      const y = laneY(d.lane);
      d.node.setAttribute("transform", `translate(${xb},${y})`);
      // the line starts after the name, so the label never sits on top of it
      if (!d.gap) {
        const nw = d.name.getComputedTextLength();
        d.gap = 11 + nw + 6;
        if (d.jobs) { d.jobs.setAttribute("transform", `translate(${11 + nw + 4},0)`); d.gap += c.jobs.length * JOB_STEP; }
      }
      const pin = pinColor(c);
      d.sel.setAttribute("stroke", pin || "transparent");
      d.node.classList.toggle("pinned", !!pin);
      d.node.classList.toggle("is-hover", hoverC === c);
      d.life.classList.toggle("is-hover", hoverC === c);
      d.node.classList.toggle("is-rel", relSet.has(c.id));
      d.y = y; d.xb = xb; d.xd = xd;
    }
    cutLifeLines();
    renderBooks();

    placePortrait();
    renderRels();
    renderTracks();
    renderCursor();
    renderMinimap();
    syncHash();
  }

  /* A lifespan line starts after its own name, and is also cut wherever another person's name
     sits on it (packing lets a short-lived person's name share a lane with a long line).
     The selected person's line is the exception: it is drawn whole, above the names, and the
     names it crosses fade back so the line reads unbroken from birth to death. */
  function cutLifeLines() {
    const byLane = new Map();
    let selD = null;
    for (const d of dotEls) {
      if (!d.visible) continue;
      if (d.c === hoverC) selD = d;
      d.node.classList.remove("under-sel");
      if (!byLane.has(d.lane)) byLane.set(d.lane, []);
      byLane.get(d.lane).push(d);
    }
    selLife.setAttribute("d", "");
    for (const ds of byLane.values()) {
      for (const d of ds) {
        if (d === selD) {
          const s = Math.min(d.xb + d.gap, d.xd), e = d.xd;
          d.life.setAttribute("d", "");
          selLife.classList.toggle("q-assumed", d.c.q[1] === "assumed");   // keep a dashed (assumed) end dashed
          if (selGradC !== d.c) {   // the gold line fades at the same unsure ends
            if (selGrad) selGrad.remove();
            selGradC = d.c;
            selGrad = fadeEnds(d.c).some(Boolean) ? fadeGrad(lifeDefs, "lfsel", d.c, "var(--accent)") : null;
            selLife.style.stroke = selGrad ? "url(#lfsel)" : "";
          }
          if (selGrad) fadeTo(selGrad, d.xb, d.xd);
          selLife.setAttribute("d", e - s > 0.5 ? `M${s},${d.y}H${e}` : "");
          for (const o of ds) if (o !== d && o.xb + o.gap - 3 > s && o.xb - 8 < e) o.node.classList.add("under-sel");
          continue;
        }
        let segs = [[Math.min(d.xb + d.gap, d.xd), d.xd]];
        for (const o of ds) {
          if (o === d) continue;
          const a = o.xb - 8, b = o.xb + o.gap - 3;
          segs = segs.flatMap(([s, e]) => (b <= s || a >= e) ? [[s, e]] : [[s, a], [b, e]].filter(([p, q]) => q - p > 0.5));
        }
        d.life.setAttribute("d", segs.map(([s, e]) => `M${s},${d.y}H${e}`).join(""));
        if (d.grad) fadeTo(d.grad, d.xb, d.xd);
      }
    }
  }

  /* family links: while hovering a person, curved lines join them to the relatives on screen.
     Each end of a line takes the colour of the person at that end (blue male, rose female),
     blending in the middle, so father-to-son and father-to-daughter read at a glance. */
  const SEX_COLOR = { m: "var(--male)", f: "var(--female)" };
  function renderRels() {
    g.rels.textContent = "";
    if (!hoverC) return;
    const h = DOT_BY_ID.get(hoverC.id);
    if (!h || !h.visible) return;
    const x0 = X(hoverC.tb), y0 = h.y;
    const defs = el("defs", {}, g.rels);
    let n = 0;
    const a = SEX_COLOR[hoverC.gender] || "var(--accent)";
    for (const id of hoverC.relIds) {
      const r = DOT_BY_ID.get(id);
      if (!r || !r.visible) continue;
      const x1 = X(r.c.tb), y1 = r.y;
      const lift = Math.min(60, Math.abs(x1 - x0) * 0.25 + 12);
      const grad = el("linearGradient", { id: "relg" + n, gradientUnits: "userSpaceOnUse", x1: x0, y1: y0, x2: x1, y2: y1 + (x1 === x0 && y1 === y0 ? 1 : 0) }, defs);
      const b = SEX_COLOR[r.c.gender] || "var(--accent)";
      [[0, a], [0.3, a], [0.7, b], [1, b]].forEach(([o, col]) => el("stop", { offset: o, style: `stop-color:${col}` }, grad));
      el("path", { class: "rel-link", style: `stroke:url(#relg${n})`, d: `M${x0},${y0} C${x0},${Math.min(y0, y1) - lift} ${x1},${Math.min(y0, y1) - lift} ${x1},${y1}` }, g.rels);
      el("circle", { class: "rel-end", cx: x1, cy: y1, r: r.c.tier === 1 ? 8 : 7, style: `stroke:${b}` }, g.rels);
      n++;
    }
    // the hovered person's own end: a ring in their colour, so the hub of the links is easy to find
    if (n) el("circle", { class: "rel-end rel-hub", cx: x0, cy: y0, r: hoverC.tier === 1 ? 8.5 : 7.5, style: `stroke:${a}` }, g.rels);
  }

  /* personal timelines (hover + pinned windows), juxtaposed under the main line */
  function renderTracks() {
    g.tracks.textContent = g.lifeActs.textContent = "";
    const list = wins.filter((w) => !isCardW(w)).map((w) => ({ c: w.c, color: w.color }));
    if (hoverC && !list.some((o) => o.c === hoverC)) list.push({ c: hoverC, color: "var(--accent)", hover: true });
    const fit = trackFit(list.length);
    while (list.length > fit.n) list.splice(list.findIndex((o) => o.c !== hoverC), 1);   // drop the oldest, keep the hover track
    const lastIdx = list.length - 1;

    if (hoverC) {
      const xb = X(hoverC.tb), xd = X(hoverC.td);
      spanHl.style.display = "";
      spanHl.setAttribute("x1", xb); spanHl.setAttribute("x2", Math.max(xd, xb + 2));
      spanHl.setAttribute("y1", L.lineY); spanHl.setAttribute("y2", L.lineY);
    } else spanHl.style.display = "none";

    list.forEach((o, i) => {
      const c = o.c, y = L.trackY0 + i * fit.step;
      const xb = X(c.tb), xd = Math.max(X(c.td), xb + 3);
      const active = o.hover || c === hoverC;
      const grp = el("g", { opacity: active || !hoverC ? 1 : 0.45 }, g.tracks);
      if (active) {
        for (const x of [xb, xd]) el("line", { class: "conn", x1: x, x2: x, y1: L.lineY + 3, y2: y, stroke: o.color }, grp);
      }
      let tStroke = o.color;
      if (fadeEnds(c).some(Boolean)) {
        fadeTo(fadeGrad(grp, "tf" + i, c, o.color), xb, xd);
        tStroke = `url(#tf${i})`;
      }
      el("line", { class: "track-line" + (c.assumed ? " q-assumed" : ""), x1: xb, x2: xd, y1: y, y2: y, stroke: tStroke }, grp);
      el("circle", { class: "track-end", cx: xb, cy: y, r: 3.5, stroke: o.color }, grp);
      el("circle", { class: "track-end", cx: xd, cy: y, r: 3.5, stroke: o.color }, grp);

      // name label: left of the track if room, otherwise above its start
      const nm = el("text", { class: "track-name", fill: o.color }, grp);
      nm.textContent = c.name;
      const nw = tlen(c.name) * 7 * FS + 10;
      if (xd < 0 || xb > W) {   // whole life off-screen: point toward it
        const left = xd < 0;
        nm.textContent = `${left ? "‹ " : ""}${c.name} · ${fmtYear(c.born)}${left ? "" : " ›"}`;
        nm.setAttribute("x", left ? 8 : W - 8); nm.setAttribute("y", y + 4); nm.setAttribute("text-anchor", left ? "start" : "end");
        return;
      }
      if (xb - nw > 4) { nm.setAttribute("x", xb - 10); nm.setAttribute("y", y + 4); nm.setAttribute("text-anchor", "end"); }
      else { nm.setAttribute("x", Math.max(4, xb)); nm.setAttribute("y", y - 8); }
      const ag = el("text", { class: "track-age", x: xd + 9, y: y + 3 }, grp);
      ag.textContent = ageText(c);

      const showLabels = active && i === lastIdx;
      const rowsEnd = [-Infinity, -Infinity];
      c.events.forEach(([yr, text], k) => {
        const x = X(A(yr));
        const act = el("g", { class: "track-act" + (tipAct && tipAct.c === c && tipAct.k === k ? " active" : "") }, grp);
        act.__act = { c, k, x, y, color: o.color };
        el("circle", { class: "hit", cx: x, cy: y, r: L.mobile || isTouch ? 11 : 8 }, act);
        if (isHistRef(c.events[k][2])) el("rect", { class: "track-ev sq", x: x - 2.4, y: y - 2.4, width: 4.8, height: 4.8, fill: o.color }, act);
        else el("circle", { class: "track-ev", cx: x, cy: y, r: 2.6, fill: o.color }, act);
        if (!showLabels) return;
        const max = I18.zh ? 20 : 34;   // a Chinese character is about two letters wide
        const label = text.length > max ? text.slice(0, max - 1) + "…" : text;
        const w = (tlen(label) * 5.6 + 44) * FS + 6;
        const r = rowsEnd.findIndex((e) => e < x - 4);
        if (r < 0) return;
        rowsEnd[r] = x + w;
        const ty = y + 16 * FS + r * 13 * FS;
        if (ty > Math.min(H - L.bottom + 18, cardTop - 6)) return;
        const t1 = el("text", { class: "track-evyear", x, y: ty }, grp);
        t1.textContent = fmtYear(yr);
        const t2 = el("text", { class: "track-evlabel", x: x + tlen(fmtYear(yr)) * 5.6 * FS + 6, y: ty }, grp);
        t2.textContent = label;
      });
    });

    // the hovered person's activities also sit on their lifespan in the main window (over the names,
    // so a dot can be pointed at), and go again when the pointer leaves; those that fall under the
    // name are left to the track below
    const d = hoverC && DOT_BY_ID.get(hoverC.id);
    if (!d || !d.visible) return;
    const grp = g.lifeActs;
    hoverC.events.forEach((e, k) => {
      const x = X(A(e[0]));
      if (x < d.xb + d.gap - 2 || x > d.xd + 1 || x < 0 || x > W) return;
      const act = el("g", { class: "track-act" + (tipAct && tipAct.c === hoverC && tipAct.k === k ? " active" : "") }, grp);
      act.__act = { c: hoverC, k, x, y: d.y, color: "var(--accent)" };
      el("circle", { class: "hit", cx: x, cy: d.y, r: L.mobile || isTouch ? 9 : 6 }, act);
      if (isHistRef(e[2])) el("rect", { class: "track-ev sq", x: x - 2.2, y: d.y - 2.2, width: 4.4, height: 4.4, fill: "var(--accent)" }, act);
      else el("circle", { class: "track-ev", cx: x, cy: d.y, r: 2.4, fill: "var(--accent)" }, act);
    });
  }

  function renderCursor() {
    g.cursor.textContent = "";
    if (cursorT == null) return;
    const x = X(cursorT);
    el("line", { class: "cursor-line", x1: x, x2: x, y1: L.top, y2: H - L.bottom + 10 }, g.cursor);
    el("text", { class: "cursor-label", x: x + 6, y: L.top + 12 }, g.cursor).textContent = fmtT(cursorT, true);
  }

  /* ───────────────────────── minimap ───────────────────────── */
  const mini = $("minimap"), miniSvg = $("miniSvg"), miniView = $("miniView");
  (function buildMini() {
    miniSvg.setAttribute("viewBox", "0 0 1000 30");
    const mx = (t) => ((t - T0) / (T1 - T0)) * 1000;
    ERAS.forEach((e, i) => { if (!(i % 2)) el("rect", { class: "mini-era", x: mx(A(e.from)), width: mx(A(e.to)) - mx(A(e.from)), y: 0, height: 30 }, miniSvg); });
    EVENTS.forEach((e) => el("line", { class: "mini-ev" + (e.hist ? " hist" : ""), x1: mx(A(e.year)), x2: mx(A(e.year)), y1: e.hist ? 11 : 8, y2: e.hist ? 19 : 22, "vector-effect": "non-scaling-stroke" }, miniSvg));
  })();
  /* the people marks follow the People filter: one mark at each shown person's birth. With many
     people (Everyone, or a big group such as Sons) the marks fade, so the bar reads as how crowded
     each period is. */
  const miniPeople = el("g", { class: "mini-people" }, miniSvg);
  function renderMiniPeople() {
    const mx = (t) => ((t - T0) / (T1 - T0)) * 1000;
    const list = CHARS.filter(inMode).sort((a, b) => a.tb - b.tb);
    miniPeople.textContent = "";
    miniPeople.style.opacity = list.length > 600 ? 0.4 : list.length > 150 ? 0.65 : 1;
    list.forEach((c, i) => el("rect", { class: "mini-dot" + (c.tier === 1 ? " t1" : ""), x: mx(c.tb), y: 24 - (i % 5) * 3, width: 2.5, height: 1.4 }, miniPeople));
  }
  function renderMinimap() {
    const mw = mini.clientWidth;
    const a = ((view.t0 - T0) / (T1 - T0)) * mw, b = ((tAt(W) - T0) / (T1 - T0)) * mw;
    const l = Math.max(0, a), r = Math.min(mw, b);
    miniView.style.left = l + "px"; miniView.style.width = Math.max(3, r - l) + "px";
  }
  function miniJump(e) {
    const rect = mini.getBoundingClientRect();
    const t = T0 + ((e.clientX - rect.left) / rect.width) * (T1 - T0);
    view.t0 = t - W / 2 / view.ppy; clampView(); requestRender();
  }
  mini.addEventListener("pointerdown", (e) => { mini.setPointerCapture(e.pointerId); miniJump(e); hideHint(); });
  mini.addEventListener("pointermove", (e) => { if (mini.hasPointerCapture(e.pointerId)) miniJump(e); });

  /* ───────────────────────── hover & portrait ───────────────────────── */
  const pStage = $("portraitStage"), pFrame = $("portraitFrame");
  let portraitFor = null, hoverTimer = 0;
  function setHover(c) {
    clearTimeout(hoverTimer);
    if (hoverC === c) return;
    hoverC = c;
    if (c) {
      if (portraitFor !== c) {
        pFrame.innerHTML = window.Portrait.html(c);
        portraitFor = c;
      }
      $("pcName").textContent = c.name;
      $("pcYears").textContent = c.living ? fmtRange(c) : `${fmtRange(c)} · ${ageText(c)}`;
      $("pcRole").textContent = c.role || "";
      $("pcHint").textContent = isPinned(c) ? T("hint.front", null, "Tap again to bring its window forward") : T("hint.again", null, "Tap again for details");
      placePortrait();
      pStage.classList.add("show");
    } else {
      pStage.classList.remove("show");
    }
    requestRender();
  }
  // The portrait gets its own dark card in one fixed spot: under the lifespan tracks, between
  // the timeline and the bottom controls, where it never covers the names. It moves down as
  // more windows add tracks and stops above the minimap (or the window dock). When there is no
  // longer room for the drawing, the card shrinks to just the name and dates, so the tracks
  // above it stay visible.
  const CARD_FULL = () => (L.mobile ? 130 : 150), CARD_SMALL = () => (L.mobile ? 76 : 58);
  function bottomLimit() {
    const limit = L.mobile ? H - L.bottom - 4 : H - 58;
    return wins.length ? Math.min(limit, dock.getBoundingClientRect().top - 4) : limit;   // stop above the window dock
  }
  // How many personal tracks fit, and how far apart: with a hover card, leave room for the small
  // card. Tracks squeeze a little closer before any is left out.
  function trackFit(want) {
    const room = bottomLimit() - L.trackY0 - (hoverC ? 14 + CARD_SMALL() : 16);
    const step = want > 1 ? Math.max(20, Math.min(L.trackStep, room / (want - 1))) : L.trackStep;
    return { n: Math.max(1, Math.min(want, Math.floor(room / step) + 1)), step };
  }
  function placePortrait() {
    cardTop = Infinity;
    if (!hoverC) return;
    const s = pStage.style, m = L.mobile ? 12 : 24, limit = bottomLimit();
    const { n, step } = trackFit(wins.filter((w) => !isCardW(w)).length + (isPinned(hoverC) ? 0 : 1));
    // under the last track and the hover track's event notes, or just under the track if the notes don't fit
    let top = Math.min(L.trackY0 + (n - 1) * step + 52, limit - CARD_SMALL());
    const small = limit - top < CARD_FULL();
    cardTop = top;
    pStage.classList.toggle("compact", small);
    const h = Math.min(limit - top, L.mobile ? 200 : 220), cw = Math.min(W - 2 * m, 560);
    s.setProperty("--pw", Math.round((h - 20) / 1.2) + "px");
    s.left = (W - cw) / 2 + "px"; s.top = top + "px"; s.width = cw + "px";
  }

  // People sit close together, so the cursor often brushes past a neighbour or the
  // thin gap between two names. A short grace period keeps that from fading the
  // portrait out and back in, or swapping it to whoever was only passed over.
  const HOVER_LEAVE_MS = 450, HOVER_SWITCH_MS = 90;
  function clearHoverSoon() { clearTimeout(hoverTimer); hoverTimer = setTimeout(() => setHover(null), HOVER_LEAVE_MS); }

  g.dots.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse" || dragging) return;
    const n = e.target.closest(".dot"); if (!n) return;
    const c = n.__c;
    if (!hoverC || hoverC === c) { setHover(c); return; }
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => setHover(c), HOVER_SWITCH_MS);
  });
  g.dots.addEventListener("pointerout", (e) => {
    if (e.pointerType !== "mouse") return;
    const n = e.target.closest(".dot");
    if (n && !(e.relatedTarget && n.contains(e.relatedTarget))) clearHoverSoon();
  });
  g.dots.addEventListener("focusin", (e) => { const n = e.target.closest(".dot"); if (n) setHover(n.__c); });
  // a tap on one of the hovered person's activity dots takes focus from their name, but keeps the hover
  g.dots.addEventListener("focusout", () => { if (!(tipAct && tipAct.c === hoverC)) clearHoverSoon(); });
  g.dots.addEventListener("keydown", (e) => {
    const n = e.target.closest(".dot");
    if (n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openWindow(n.__c); }
  });

  /* event tooltip: its scripture citations and Google Maps link can be clicked, so with a mouse it
     stays open while the pointer travels from the event into it (a short grace delay) and closes once
     the pointer has left both; on a phone a tap opens it and it stays until a tap elsewhere */
  let tipEv = null, tipTimer = 0;
  function showTip(ev, y) {
    clearTimeout(tipTimer);
    if (tipEv === ev && tip.classList.contains("show")) return;
    tipEv = ev;
    plainTip();
    const p = evParts(ev, 252, 112), touch = L.mobile || isTouch;
    const hint = `<div class="et-hint">${esc(T(touch ? "bk.hint.tap" : "bk.hint.click", null, touch ? "Tap again to open its window" : "Click to open its window"))}</div>`;
    tip.innerHTML = `<div class="et-year">${esc(p.year)}</div><div class="et-title">${esc(ev.title)}</div><div class="et-text">${esc(ev.text)}</div>${p.hist}${p.ref}${p.map}${hint}`;
    const x = Math.min(W - 150, Math.max(150, X(A(ev.year))));
    tip.style.left = x + "px";
    tip.style.top = Math.max(L.top, (y == null ? L.lineY - 26 : y - 14) - tip.offsetHeight) + "px";
    tip.classList.add("show", "live");
    evEls.forEach((o) => o.node.classList.toggle("active", o.ev === ev));
  }
  // an event's year, history tag with its sources, scriptures and locator map: for its card and its window
  function evParts(ev, w, h) {
    const pid = (window.EVENT_PLACES || {})[ev.id], pl = pid && window.BibleMap && BibleMap.place(pid);
    return {
      year: (ev.approx ? T("c.", null, "c. ") : "") + fmtYear(ev.year, true),
      map: pl ? `<div class="et-map">${BibleMap.svg([{ id: pid }], { w, h, cls: "bm-tip", labels: false, minSpan: 7, label: pl.n })}<div class="et-place">${esc(pl.n)}${pl.s === "known" ? "" : `<span class="pl-s s-${pl.s}">${SURE[pl.s]}</span>`} ${gmapLink(pl)}</div></div>` : "",
      hist: ev.hist ? `<div class="et-hist">${HIST_TAG}</div><div class="et-src">${T("src", null, "Source: ")}${(ev.src || []).map(srcLink).join(I18.zh ? "；" : "; ")}</div>` : "",
      ref: ev.ref ? `<div class="et-ref">${ev.hist ? T("see", null, "See ") : ""}${Scripture.linkRefs(ev.ref)}</div>` : "",
    };
  }
  function hideTip() {
    clearTimeout(tipTimer); tipEv = null; tip.classList.remove("show", "live");
    evEls.forEach((o) => o.node.classList.remove("active"));
    g.books.querySelectorAll(".active").forEach((n) => n.classList.remove("active"));
    hideActTip();
  }
  function plainTip() { tip.classList.remove("book"); tip.style.maxHeight = ""; }   // undo a book card's shape
  function hideTipSoon() { clearTimeout(tipTimer); tipTimer = setTimeout(hideTip, 350); }
  g.events.addEventListener("pointerover", (e) => { if (e.pointerType === "mouse") { const n = e.target.closest(".ev-node"); if (n) showTip(n.__ev); } });
  g.events.addEventListener("pointerout", (e) => { if (e.pointerType === "mouse" && e.target.closest(".ev-node") && tipEv) hideTipSoon(); });
  g.events.addEventListener("focusin", (e) => { const n = e.target.closest(".ev-node"); if (n) showTip(n.__ev); });
  g.events.addEventListener("focusout", (e) => { if (!tip.contains(e.relatedTarget)) hideTip(); });
  tip.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse" && tipEv) clearTimeout(tipTimer); });
  tip.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && tipEv) hideTipSoon(); });
  tip.addEventListener("focusout", (e) => { if (tipEv && !tip.contains(e.relatedTarget) && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest(".ev-node"))) hideTip(); });
  // a press inside the tooltip is not a timeline drag or tap, so its links get the click
  tip.addEventListener("pointerdown", (e) => e.stopPropagation());
  // a click or tap on an event's card (not on one of its links) opens the event's window; on a phone
  // the card can cover the event's own dot, so this is how "tap again" reaches it
  // (a press that starts and ends on the card, so the tap that opened the card does not count)
  let tipPress = null;
  tip.addEventListener("pointerdown", (e) => { tipPress = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
  tip.addEventListener("pointerup", (e) => {
    const p = tipPress; tipPress = null;
    const ev = tipEv && tipEv.subj && tipEv.subj.isEvent ? tipEv : null;
    if (!ev || !p || p.id !== e.pointerId || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8 || e.target.closest("a, button")) return;
    hideTip(); openWindow(ev.subj);
  });
  g.events.addEventListener("keydown", (e) => { const n = e.target.closest(".ev-node"); if (n && e.key === "Enter") { hideTip(); openWindow(n.__ev.subj); } });
  function zoomToEvent(ev) { animateTo(A(ev.year), Math.max(view.ppy * 1.8, TIER[1] * 1.6)); }

  /* major-activity dots on the personal lifespan tracks: hover (or tap) for the date and
     activity, click (or tap again) to open the person's window at that activity */
  let tipAct = null;
  function showActTip(a, touch) {
    hideTip();
    tipAct = a;
    plainTip();
    const [yr, text, ref, f] = a.c.events[a.k];
    tip.innerHTML = `<div class="et-year" style="color:${esc(a.color)}">${esc(actYear(yr, f))} · ${esc(a.c.name)}</div><div class="et-act">${esc(text)}</div><div class="et-ref">${isHistRef(ref) ? `${HIST_TAG} · ` : ""}${esc(refsLabel(ref))}</div><div class="et-hint">${esc(T(touch ? "act.hint.tap" : "act.hint.click", { name: a.c.name }, `${touch ? "Tap again" : "Click"} to open in ${a.c.name}’s window`))}</div>`;
    tip.style.left = Math.min(W - 150, Math.max(150, a.x)) + "px";
    tip.style.top = Math.max(L.top, a.y - 14 - tip.offsetHeight) + "px";
    tip.classList.add("show");
    svg.querySelectorAll(".track-act").forEach((n) => n.classList.toggle("active", n.__act.c === a.c && n.__act.k === a.k));
    pointAct(a.c, a.k);
  }
  /* a lifespan dot points at its activity, as the activity's row in the window does: its place lights
     up on the map (with its route distances) and the map turns to the closest map that has it. Only a
     person with an open window has a map; on a computer the map window turns to that person. */
  let actW = null;
  function pointAct(c, k) {
    const w = wins.find((x) => x.c === c && !x.minimized);
    const li = w && w.el.querySelector(`.acts li[data-i="${k}"][data-place]`);
    if (!li) return;
    if (!L.mobile && mapW.c !== w.c) focusWin(w);
    const id = li.dataset.place.split(" ")[0];
    followView(w, id);
    markPlace(w, id);
    actW = w;
  }
  function hideActTip() {
    if (actW) { markPlace(actW, null); actW = null; }
    if (!tipAct) return;
    tipAct = null;
    if (!tipEv) tip.classList.remove("show");
    svg.querySelectorAll(".track-act.active").forEach((n) => n.classList.remove("active"));
  }
  function openActivity(c, k) {
    hideActTip();
    openWindow(c);
    const w = wins.find((x) => x.c === c);
    const li = w && w.el.querySelector(`.acts li[data-i="${k}"]`);
    if (!li) return;
    scrollToRow(w, li);
    w.el.querySelectorAll(".acts li.act-hl").forEach((o) => o.classList.remove("act-hl"));
    void li.offsetWidth; li.classList.add("act-hl");
    // and its place on the map (on a phone, where the window covers the lifespans, this is the way
    // a lifespan dot reaches the map: tap it, then tap again)
    if (li.dataset.place) { const id = li.dataset.place.split(" ")[0]; followView(w, id); markPlace(w, id); }
    cursorT = +li.dataset.t; requestRender();
  }
  for (const box of [g.tracks, g.lifeActs]) {
    box.addEventListener("pointerover", (e) => {
      const n = e.target.closest(".track-act"); if (!n || e.pointerType !== "mouse" || dragging) return;
      if (n.__act.c === hoverC) clearTimeout(hoverTimer);   // keep a hover-only track alive while it is used
      showActTip(n.__act, false);
    });
    box.addEventListener("pointerout", (e) => {
      const n = e.target.closest(".track-act"); if (!n || e.pointerType !== "mouse") return;
      if (e.relatedTarget && n.contains(e.relatedTarget)) return;
      hideActTip();
      if (n.__act.c === hoverC && !isPinned(hoverC)) clearHoverSoon();
    });
  }

  /* ───────────────────────── Bible books band ─────────────────────────
     data/books.js: each book is a line over the years it covers (from the New World Translation's
     table of the books), with its name before it and its main events as dots on it. 1 and 2 Kings
     share one span in the table, as do 1 and 2 Chronicles, so each pair is drawn as one line.
     Hover a book (or tap it) for its card, click (or tap again) to zoom to it; a dot works like an
     activity dot on an open lifespan. */
  const EV_BY_ID = new Map(EVENTS.map((e) => [e.id, e]));
  const PAIR = { 12: 11, 14: 13 };   // 2 Kings joins 1 Kings, 2 Chronicles joins 1 Chronicles
  function bookEv(ref) {
    if (ref.startsWith("e:")) { const ev = EV_BY_ID.get(ref.slice(2)); return ev && { ref, y: ev.year, ev }; }
    const [id, n] = ref.split(":"), c = CHAR_BY_ID.get(id), e = c && c.ev0[+n];
    return e && { ref, y: e[0], text: e[1], c, k: c.events.indexOf(e) };
  }
  const bookLines = [];
  for (const bk of window.BIBLE_BOOKS || []) {
    const evs = bk.ev.map(bookEv).filter(Boolean);
    const joined = PAIR[bk.b] && bookLines.find((o) => o.books[0].b === PAIR[bk.b]);
    if (joined) {
      joined.books.push(bk);
      for (const e of evs) if (!joined.evs.some((x) => x.ref === e.ref)) joined.evs.push(e);
      joined.evs.sort((p, q) => p.y - q.y);
      joined.name += I18.zh ? "、下" : " · " + Scripture.bookName(bk.b);   // 列王紀上、下
      continue;
    }
    const ys = evs.map((e) => A(e.y));
    const [a, b] = bk.from != null ? [A(bk.from), A(bk.to)] : ys.length ? [Math.min(...ys), Math.max(...ys)] : [A(bk.done), A(bk.done)];
    bookLines.push({ books: [bk], evs: evs.sort((p, q) => p.y - q.y), a, b, d: Math.max(A(bk.done), b), name: Scripture.bookName(bk.b), mw: 0 });
  }

  // each book line can open in a window like a person's: its subject has an id for links and notes
  for (const o of bookLines) o.subj = { id: "book-" + o.books[0].b, name: o.name, isBook: true, o };
  const BOOK_BY_ID = new Map(bookLines.map((o) => [o.subj.id, o.subj]));
  // and so can each major event, with the id ev-<event id>
  for (const ev of EVENTS) ev.subj = { id: "ev-" + ev.id, name: ev.title, isEvent: true, ev };
  const EV_SUBJ = new Map(EVENTS.map((e) => [e.subj.id, e.subj]));
  const subjById = (id) => CHAR_BY_ID.get(id) || BOOK_BY_ID.get(id) || EV_SUBJ.get(id);
  const isPerson = (c) => !c.isBook && !c.isEvent;
  const isCardW = (w) => !isPerson(w.c);   // a book's or an event's window: no lifespan track, no Places map
  const cardSubjs = () => [...BOOK_BY_ID.values(), ...EV_SUBJ.values()];

  // "c. 1513 B.C.E.", "after 443 B.C.E.", "before 1000 B.C.E."
  function bookYear(q, y) {
    const t = fmtYear(y, true);
    if (q === "c.") return T("bk.c", { y: t }, "c. " + t);
    if (q === "a.") return T("bk.a", { y: t }, "after " + t);
    if (q === "b.") return T("bk.b", { y: t }, "before " + t);
    return t;
  }
  // a book's details, shared by its hover card and its window
  function bookParts(o) {
    const bk = o.books[0];
    const wBtn = (c) => `<button class="bk-w" data-id="${esc(c.id)}">${esc(c.name)}</button>`;
    // a book with several writers lists who wrote which part, one to a line
    const who = bk.parts
      ? bk.parts.map(([w, en, zh]) => {
          const c = typeof w === "string" && CHAR_BY_ID.get(w);
          return `<span class="bk-part">${c ? wBtn(c) : esc(Array.isArray(w) ? w[I18.zh ? 1 : 0] : w)} <span class="bk-p">· ${esc(I18.zh ? zh : en)}</span></span>`;
        }).join("")
      : bk.w.map((id) => CHAR_BY_ID.get(id)).filter(Boolean).map(wBtn).join(I18.zh ? "、" : ", ");
    // a range keeps the era once, at its end: "c. 60–65 C.E.", "745–740 B.C.E."
    const done = bk.doneTo ? bookYear(bk.dq, bk.doneTo).replace(String(Math.abs(bk.doneTo)), `${Math.abs(bk.done)}–${Math.abs(bk.doneTo)}`) : bookYear(bk.dq, bk.done);
    const span = bk.from == null ? "" : bk.from === bk.to ? bookYear(bk.fq, bk.from) : `${bookYear(bk.fq, bk.from)} – ${bookYear(bk.tq, bk.to)}`;
    const row = (k, en, v) => `<div class="bk-row"><span class="bk-k">${esc(T(k, null, en))}</span>${v}</div>`;
    const evs = o.evs.map((e, i) => `<li><button data-i="${i}"><span class="bk-y">${esc(fmtYear(e.y))}</span><span>${esc(e.ev ? e.ev.title : e.text)}${e.c ? ` <span class="bk-p">· ${esc(e.c.name)}</span>` : ""}</span></button></li>`).join("");
    const read = o.books.map((b) => `<a class="ref-link" href="${esc(Scripture.url(b.b, 1))}" target="_blank" rel="noopener">${esc(T("bk.read", { b: Scripture.bookName(b.b) }, `Read ${Scripture.bookName(b.b)}`))}</a>`).join("")
      // the book's chapter in the handbook God's Word Is Truth, where its focus line comes from
      + o.books.filter((b) => b.gwt).map((b) => `<a class="ref-link" href="${esc(wolDoc(b.gwt))}" target="_blank" rel="noopener">${I18.zh ? esc(T("bk.gwt")) : "About this book: <em>God’s Word Is Truth</em>"}&nbsp;↗</a>`).join("");
    const info = `${bk.focus ? `<div class="bk-focus">${esc(bk.focus[I18.zh ? 1 : 0])}</div>` : ""}
      ${row("bk.writer", bk.w.length > 1 ? "Writers" : "Writer", `<span class="bk-v">${who}</span>`)}
      ${bk.at ? row("bk.at", "Written in", `<span class="bk-v">${esc(bk.at[I18.zh ? 1 : 0])}</span>`) : ""}
      ${row("bk.done", "Completed", `<span class="bk-v">${esc(done)}${bk.by ? `<span class="bk-by">${esc(bk.by[I18.zh ? 2 : 1])}</span>` : ""}</span>`)}
      ${span ? row("bk.span", "Time covered", `<span class="bk-v">${esc(span)}</span>`) : ""}`;
    return { info, evs: evs ? `<ol class="bk-evs">${evs}</ol>` : "", read: `<div class="bk-read">${read}</div>`, done, span };
  }
  function bookCard(o) {
    const p = bookParts(o);
    return `<div class="et-year">${esc(T("bk.kind", null, "Bible book"))}</div><div class="et-title">${esc(o.name)}</div>
      <div class="bk-scroll">${p.info}${p.evs}</div>${p.read}
      <div class="et-hint">${esc(T(L.mobile || isTouch ? "bk.hint.tap" : "bk.hint.click", null, L.mobile || isTouch ? "Tap again to open its window" : "Click to open its window"))}</div>`;
  }
  // the books under a "+3": each opens its card, zoomed in on it
  function groupCard(o) {
    const items = o.books.map((b, i) => [b, i]).sort((p, q) => p[0].d - q[0].d).map(([b, i]) => `<li><button class="bk-grp" data-i="${i}"><span class="bk-y">${esc(fmtT(b.d))}</span>${esc(b.name)}</button></li>`).join("");
    return `<div class="et-year">${esc(T("bk.kind.n", { n: o.books.length }, `${o.books.length} Bible books`))}</div><div class="bk-scroll"><ol class="bk-evs">${items}</ol></div><div class="et-hint">${esc(T("bk.more.hint", null, "Zoom in to see their names on the band"))}</div>`;
  }
  function showBookTip(o) {
    clearTimeout(tipTimer);
    if (tipEv === o && tip.classList.contains("show")) return;
    hideActTip();
    tipEv = o;
    tip.innerHTML = o.group ? groupCard(o) : bookCard(o);
    tip.classList.add("book");
    // the card never covers the band, so the pointer can move along a book to its dots: it sits above
    // the band's top row, its list of events scrolling when long; with too little room there, it
    // goes under the main line
    const bandTop = L.lineY - 22 - (L.bookRows - 1) * L.bookStep - 10, room = bandTop - L.top;
    tip.style.left = Math.min(W - 175, Math.max(175, o.lx)) + "px";
    if (room >= 240) {
      tip.style.maxHeight = room + "px";
      tip.style.top = bandTop - tip.offsetHeight + "px";
    } else {
      const top = L.lineY + 30;   // clear of the year marks under the line
      // and clear of the dock's buttons when windows are open
      const dr = dock.getBoundingClientRect(), oy = tip.offsetParent ? tip.offsetParent.getBoundingClientRect().top : 0;
      const foot = dr.height ? Math.min(H - L.bottom, dr.top - oy) : H - L.bottom;
      tip.style.maxHeight = Math.max(160, foot - top - 8) + "px";
      tip.style.top = top + "px";
    }
    // an open window covers the timeline, so the card moves to the side of it that has room
    const tw = tip.offsetWidth, pr = tip.offsetParent ? tip.offsetParent.getBoundingClientRect() : { left: 0, top: 0 };
    const tt = tip.offsetTop, tb = tt + tip.offsetHeight;
    let cx = parseFloat(tip.style.left);
    for (const w of wins) {
      if (w.minimized) continue;
      const v = w.el.getBoundingClientRect();
      const r = { left: v.left - pr.left, right: v.right - pr.left, top: v.top - pr.top, bottom: v.bottom - pr.top };
      if (cx + tw / 2 <= r.left || cx - tw / 2 >= r.right || tb <= r.top || tt >= r.bottom) continue;
      if (r.left - 8 >= tw + 8) cx = r.left - 8 - tw / 2;
      else if (W - r.right - 8 >= tw + 8) cx = r.right + 8 + tw / 2;
    }
    tip.style.left = cx + "px";
    tip.classList.add("show", "live");
    // a card that runs on (a long list of events, or a phone's short room) scrolls between its title
    // and its links, and fades at its foot until it is scrolled to the end
    const ol = tip.querySelector(".bk-scroll");
    if (ol) { const fade = () => ol.classList.toggle("more", ol.scrollTop + ol.clientHeight < ol.scrollHeight - 2); fade(); ol.onscroll = fade; }
    evEls.forEach((x) => x.node.classList.remove("active"));
    g.books.querySelectorAll(".book").forEach((n) => n.classList.toggle("active", n.__book === o));
  }
  function zoomToBook(o) {
    const span = o.b - o.a;
    animateTo((o.a + o.b) / 2, span > 0 ? Math.min(MAX_PPY, (W * 0.7) / span) : Math.max(view.ppy * 1.8, TIER[2]));
  }
  function bookDotTip(n, touch) {
    const { o, e, x, y } = n.__bact;
    if (e.ev) { hideActTip(); showTip(e.ev, y); }
    else showActTip({ c: e.c, k: e.k, x, y, color: "var(--accent)" }, touch);
    g.books.querySelectorAll(".book-act").forEach((m) => m.classList.toggle("active", m === n));
  }
  function openBookDot(n) {
    const { e } = n.__bact;
    if (e.ev) openWindow(e.ev.subj); else openActivity(e.c, e.k);
  }
  tip.addEventListener("click", (e) => {
    const o = tipEv && tipEv.books ? tipEv : null;
    if (!o) return;
    const gb = o.group && e.target.closest(".bk-grp");
    if (gb) { goToBook(o.books[+gb.dataset.i]); return; }
    const w = e.target.closest(".bk-w"), li = e.target.closest(".bk-evs button");
    if (w && CHAR_BY_ID.get(w.dataset.id)) { hideTip(); openWindow(CHAR_BY_ID.get(w.dataset.id)); }
    else if (li) { const ev = o.evs[+li.dataset.i]; hideTip(); if (ev.ev) zoomToEvent(ev.ev); else openActivity(ev.c, ev.k); }
  });

  // pointing at an event in a book's card or window lights its dot on the band
  let bookHL = null;
  function setBookHL(o, i) {
    bookHL = o ? { o, e: o.evs[i] } : null;
    g.books.querySelectorAll(".book-act").forEach((n) => n.classList.toggle("active", !!bookHL && n.__bact.o === bookHL.o && n.__bact.e === bookHL.e));
    cursorT = bookHL ? A(bookHL.e.y) : null; requestRender();
  }
  tip.addEventListener("pointerover", (e) => { const b = tipEv && tipEv.books && !tipEv.group && e.target.closest(".bk-evs button"); if (b) setBookHL(tipEv, +b.dataset.i); });
  tip.addEventListener("pointerout", (e) => { if (e.target.closest(".bk-evs button") && bookHL) setBookHL(null); });

  function renderBooks() {
    g.books.textContent = "";
    if (!booksOn) return;
    const rows = Array.from({ length: L.bookRows }, () => []);   // [a, b] taken in each row, in px
    for (const o of bookLines) o.shown = false;
    const rowY = (r) => L.lineY - 22 - r * L.bookStep;
    const hitR = L.mobile || isTouch ? 11 : 8;
    const free = (a, b) => rows.findIndex((rw) => !rw.some(([p, q]) => a < q + 8 && b > p - 8));
    const left = [];   // books with no room for their name
    for (const o of bookLines) {
      if (!o.mw) {   // measure the name once (again when the web fonts arrive)
        const t = el("text", { class: "book-name" }, g.books);
        t.textContent = o.name;
        o.mw = t.getComputedTextLength() || tlen(o.name) * 5.6 * FS;
        t.remove();
      }
      // xd: where the writing was completed, a diamond; most books were finished the year their
      // account ends, the rest (Genesis, the Gospels...) get a dotted tail on to it
      const xa = X(o.a), xb = Math.max(X(o.b), xa + 2), xd = Math.max(X(o.d), xb);
      if (xd < -6 || xa > W + 6) continue;
      if (showMode === "mine" && !isStarred(o.subj)) continue;   // My bookmarks: only the starred books
      // the name sits before the line; once the start has gone off the left edge it stays at the edge.
      // The first row (nearest the line) with room for the name before the line; failing that, the
      // first with room for it after the line (where the books before it end at the same year, as
      // the Gospels do where Acts begins)
      let nx = Math.max(o.mw + 6, xa - 5), after = false;
      let a = nx - o.mw - 2, b = Math.max(xd, nx) + 6;
      let r = free(a, b);
      if (r < 0 && xd + o.mw + 12 < W) {
        const a2 = xa - 6, b2 = xd + o.mw + 12;
        r = free(a2, b2);
        if (r >= 0) { after = true; nx = xd + 6; a = a2; b = b2; }
      }
      if (r < 0) { left.push({ o, xa, xb, xd }); continue; }
      rows[r].push([a, b]);
      drawBook(o, rowY(r), xa, xb, xd, { nx, after, a, b });
    }
    // no book is ever left out: one with no room for its name is drawn as its line alone (its name is
    // on its card), and where even that has no room, a "+3" marks the books there; it zooms in on them
    const crowd = [];
    for (const it of left) {
      const a = it.xa - 7, b = it.xd + 7, r = free(a, b);
      if (r >= 0) { rows[r].push([a, b]); drawBook(it.o, rowY(r), it.xa, it.xb, it.xd, null); }
      else crowd.push(it);
    }
    crowd.sort((p, q) => p.xa - q.xa);
    const groups = [];
    for (const it of crowd) {
      const gr = groups[groups.length - 1];
      if (gr && it.xa < gr.x2 + 24) { gr.items.push(it); gr.x2 = Math.max(gr.x2, it.xd); }
      else groups.push({ items: [it], x1: it.xa, x2: it.xd });
    }
    for (const gr of groups) {
      const label = "+" + gr.items.length, w = tlen(label) * 6.5 * FS + 12;
      let cx = Math.min(W - w / 2 - 2, Math.max(w / 2 + 2, (Math.max(gr.x1, 0) + Math.min(gr.x2, W)) / 2));
      // the nearest free spot to the books it stands for, in any row
      let r = -1;
      for (let k = 0; k <= 16 && r < 0; k++) for (const sgn of k ? [1, -1] : [1]) {
        const c2 = cx + sgn * k * 10;
        if (c2 - w / 2 < 2 || c2 + w / 2 > W - 2) continue;
        r = free(c2 - w / 2 + 6, c2 + w / 2 - 6);
        if (r >= 0) { cx = c2; break; }
      }
      if (r < 0) r = L.bookRows - 1;
      rows[r].push([cx - w / 2, cx + w / 2]);
      const y = rowY(r);
      const o = { group: true, books: gr.items.map((it) => it.o), a: Math.min(...gr.items.map((it) => it.o.a)), b: Math.max(...gr.items.map((it) => it.o.d)), lx: cx, y };
      const grp = el("g", { class: "book book-more" + (tipEv && tipEv.group && tipEv.lx === cx ? " active" : ""), tabindex: "0", role: "button", "aria-label": o.books.map((x) => x.name).join(", ") }, g.books);
      grp.__book = o;
      el("rect", { class: "bm-chip", x: cx - w / 2, y: y - 7, width: w, height: 14, rx: 7 }, grp);
      const t = el("text", { class: "bm-n", x: cx, y: y + 3.5, "text-anchor": "middle" }, grp);
      t.textContent = label;
      for (const it of gr.items) it.o.shown = false;
    }
    function drawBook(o, y, xa, xb, xd, nm) {
      const tail = xd - xb > 8;
      o.y = y; o.lx = (Math.max(xa, 0) + Math.min(xd, W)) / 2; o.shown = true;
      const grp = el("g", { class: "book" + (nm ? "" : " nameless") + (tipEv === o ? " active" : ""), tabindex: "0", role: "button", "aria-label": o.name }, g.books);
      grp.__book = o;
      const ha = nm ? nm.a : xa - 7, hb = nm ? nm.b : xd + 7;
      el("rect", { class: "hit", x: ha, y: y - 7, width: hb - ha, height: 14 }, grp);
      // a name held at the edge sits on the line, so the line starts after it
      const x1 = !nm || nm.after ? xa : Math.max(xa, nm.nx + 4);
      if (xb > x1) el("line", { class: "book-line", x1, x2: xb, y1: y, y2: y }, grp);
      if (x1 === xa && o.b > o.a) el("line", { class: "book-end", x1: xa, x2: xa, y1: y - 3.5, y2: y + 3.5 }, grp);
      if (o.b > o.a && tail) el("line", { class: "book-end", x1: xb, x2: xb, y1: y - 3.5, y2: y + 3.5 }, grp);
      if (tail) el("line", { class: "book-tail", x1: xb + 2, x2: xd - 5.5, y1: y, y2: y }, grp);
      // a hollow frame, under the event dots, so a dot on or next to the completion year shows inside it
      if (xd > -6) el("path", { class: "book-done", d: `M${xd} ${y - 5.5}L${xd + 5.5} ${y}L${xd} ${y + 5.5}L${xd - 5.5} ${y}Z` }, grp);
      if (nm) {
        const t = el("text", { class: "book-name", x: nm.nx, y: y + 3.5, "text-anchor": nm.after ? "start" : "end" }, grp);
        t.textContent = o.name;
      }
      for (const e of o.evs) {
        const x = X(A(e.y));
        if (x < x1 - 2) continue;   // under a name held at the edge
        const act = el("g", { class: "book-act" + (bookHL && bookHL.o === o && bookHL.e === e ? " active" : "") }, g.books);
        act.__bact = { o, e, x, y };
        el("circle", { class: "hit", cx: x, cy: y, r: hitR }, act);
        el("circle", { class: "book-ev", cx: x, cy: y, r: 2.6 }, act);
      }
    }
  }
  g.books.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse" || dragging) return;
    const d = e.target.closest(".book-act"), n = e.target.closest(".book");
    if (d) bookDotTip(d, false); else if (n) showBookTip(n.__book);
  });
  g.books.addEventListener("pointerout", (e) => {
    if (e.pointerType !== "mouse") return;
    const d = e.target.closest(".book-act"), n = e.target.closest(".book");
    if (!d && !n) return;
    if (e.relatedTarget && (d || n).contains(e.relatedTarget)) return;
    if (d) { d.classList.remove("active"); if (tipAct) hideActTip(); else hideTipSoon(); }
    else if (n && tipEv) hideTipSoon();
  });
  g.books.addEventListener("focusin", (e) => { const n = e.target.closest(".book"); if (n) showBookTip(n.__book); });
  g.books.addEventListener("keydown", (e) => {
    const n = e.target.closest(".book");
    if (n && e.key === "Enter") { if (n.__book.group) zoomToBook(n.__book); else { hideTip(); openWindow(n.__book.subj); } }
  });

  /* the books each writer had a part in, for "Bible books written" in their window: the book's
     writers, who wrote which part, and who finished it (data/books.js w, parts, by) */
  const BOOKS_BY = new Map();
  for (const o of bookLines) for (const bk of o.books) {
    const add = (id, part) => {
      if (!BOOKS_BY.has(id)) BOOKS_BY.set(id, []);
      const list = BOOKS_BY.get(id);
      if (!list.some((x) => x.bk === bk)) list.push({ o, bk, part });
    };
    for (const [w, en, zh] of bk.parts || []) if (typeof w === "string") add(w, [en, zh]);
    if (bk.by) for (const id of bk.by[0]) add(id, [bk.by[1], bk.by[2]]);
    for (const id of bk.w) add(id, null);
  }
  for (const list of BOOKS_BY.values()) list.sort((p, q) => p.bk.b - q.bk.b);
  // from a window to the book: the band comes on, the timeline zooms to the book and its card opens
  function goToBook(o) {
    if (!booksOn) setBooks(true);
    hideTip();
    openWindow(o.subj);
    zoomToBook(o);
  }

  const booksBtn = $("booksBtn");
  function setBooks(on) {
    booksOn = on;
    syncBooksBtn();
    try { localStorage.setItem("bt-books", on ? "1" : "0"); } catch (_) {}
    hideTip();
    layout(); packForce = true; requestRender();
  }
  function syncBooksBtn() {
    booksBtn.classList.toggle("on", booksOn);
    booksBtn.setAttribute("aria-pressed", booksOn ? "true" : "false");
  }
  syncBooksBtn();
  booksBtn.addEventListener("click", () => { setBooks(!booksOn); if (booksOn) showToast(T("books.on", null, "Bible books shown above the main line")); });

  /* ───────────────────────── pointer: pan, pinch, tap ───────────────────────── */
  const pointers = new Map();
  let dragging = false, gesture = null;
  stage.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { stage.setPointerCapture(e.pointerId); } catch (_) {}
    if (anim) { cancelAnimationFrame(anim); anim = null; }
    if (pointers.size === 1) {
      gesture = { type: "pan", x: e.clientX, t0: view.t0, moved: false, target: e.target, pointerType: e.pointerType };
    } else if (pointers.size === 2) {
      const [p, q] = [...pointers.values()];
      gesture = { type: "pinch", d: Math.hypot(p.x - q.x, p.y - q.y) || 1, mx: (p.x + q.x) / 2, ppy: view.ppy, t: tAt((p.x + q.x) / 2), moved: true };
      foldForGesture();
    }
  });
  // On a phone the open windows cover most of the timeline, so dragging or pinching it folds them
  // into the dock; Unfold all (or a name chip) brings them back.
  function foldForGesture() { if (L.mobile) wins.forEach(minimize); }
  stage.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId) || !gesture) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture.type === "pan") {
      const dx = e.clientX - gesture.x;
      if (!gesture.moved && Math.abs(dx) > (e.pointerType === "mouse" ? 4 : 8)) { gesture.moved = true; dragging = true; stage.classList.add("dragging"); hideTip(); hideHint(); foldForGesture(); }
      if (gesture.moved) { view.t0 = gesture.t0 - dx / view.ppy; clampView(); requestRender(); }
    } else if (gesture.type === "pinch" && pointers.size >= 2) {
      const [p, q] = [...pointers.values()];
      const d = Math.hypot(p.x - q.x, p.y - q.y) || 1, mx = (p.x + q.x) / 2;
      view.ppy = gesture.ppy * (d / gesture.d); clampView();
      view.t0 = gesture.t - mx / view.ppy; clampView();
      hideHint(); requestRender();
    }
  });
  function endPointer(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (gesture && gesture.type === "pan" && !gesture.moved && e.type === "pointerup") handleTap(gesture.target, gesture.pointerType);
    if (pointers.size === 1 && gesture && gesture.type === "pinch") {
      const [p] = [...pointers.values()];
      gesture = { type: "pan", x: p.x, t0: view.t0, moved: true };
    } else if (pointers.size === 0) {
      gesture = null; dragging = false; stage.classList.remove("dragging");
    }
  }
  stage.addEventListener("pointerup", endPointer);
  stage.addEventListener("pointercancel", endPointer);

  function handleTap(target, type) {
    const dot = target && target.closest && target.closest(".dot");
    const ev = target && target.closest && target.closest(".ev-node");
    const act = target && target.closest && target.closest(".track-act");
    const bdot = target && target.closest && target.closest(".book-act");
    const book = target && target.closest && target.closest(".book");
    if (bdot) {
      const { e } = bdot.__bact;
      const open = type === "mouse" || (e.ev ? tipEv === e.ev : tipAct && tipAct.c === e.c && tipAct.k === e.k);
      if (open) { hideTip(); openBookDot(bdot); } else bookDotTip(bdot, true);
      return;
    }
    if (book) {
      const o = book.__book;
      if (o.group) { if (type === "mouse" || tipEv === o) { hideTip(); zoomToBook(o); } else showBookTip(o); }
      else if (type === "mouse" || tipEv === o) { hideTip(); openWindow(o.subj); } else showBookTip(o);
      return;
    }
    if (act) {
      const a = act.__act;
      if (type === "mouse" || (tipAct && tipAct.c === a.c && tipAct.k === a.k)) openActivity(a.c, a.k);
      else showActTip(a, true);
      return;
    }
    hideActTip();
    if (dot) {
      const c = dot.__c;
      if (type === "mouse") { setHover(c); openWindow(c); }
      else if (hoverC === c) openWindow(c);
      else { hideTip(); setHover(c); }
      return;
    }
    if (ev) {
      if (type === "mouse" || tipEv === ev.__ev) { hideTip(); openWindow(ev.__ev.subj); }
      else showTip(ev.__ev);
      return;
    }
    hideTip();
    if (type !== "mouse") setHover(null);
  }

  stage.addEventListener("wheel", (e) => {
    if (e.target.closest && e.target.closest(".event-tip .bk-scroll")) return;   // a book card's list scrolls
    e.preventDefault();
    hideHint(); hideTip();
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const dx = e.deltaX * k, dy = e.deltaY * k;
    if (e.ctrlKey) { zoomAt(Math.exp(-dy * 0.012), e.clientX); return; }
    if (Math.abs(dx) > Math.abs(dy) || e.shiftKey) {
      view.t0 += (Math.abs(dx) > Math.abs(dy) ? dx : dy) / view.ppy; clampView(); requestRender(); return;
    }
    zoomAt(Math.exp(-dy * 0.0016), e.clientX);
  }, { passive: false });

  /* controls */
  $("zoomIn").addEventListener("click", () => { hideHint(); animateTo(tAt(W / 2), view.ppy * 1.9, 420); });
  $("zoomOut").addEventListener("click", () => animateTo(tAt(W / 2), view.ppy / 1.9, 420));
  // the fit button shows the whole timeline; the title goes back to the opening view of the Bible's years
  $("zoomFit").addEventListener("click", () => animateTo((T0 + T1) / 2, allPpy(), 600));
  $("brand").addEventListener("click", (e) => { e.preventDefault(); setHover(null); animateTo((T0 + TB) / 2, fitPpy(), 600); });

  document.addEventListener("keydown", (e) => {
    if (e.target.matches("input, textarea")) return;
    if (e.key === "Escape") { if (!$("about").hidden) closeAbout(); else if (!$("notes").hidden) $("notes").hidden = true; else { setHover(null); hideTip(); showBox.classList.remove("open"); } return; }
    if (e.target.closest && e.target.closest(".win")) return;
    if (e.key === "ArrowLeft") { view.t0 -= (W * 0.12) / view.ppy; clampView(); requestRender(); }
    else if (e.key === "ArrowRight") { view.t0 += (W * 0.12) / view.ppy; clampView(); requestRender(); }
    else if (e.key === "+" || e.key === "=") zoomAt(1.4, W / 2);
    else if (e.key === "-" || e.key === "_") zoomAt(1 / 1.4, W / 2);
    else if (e.key === "0") animateTo((T0 + T1) / 2, allPpy(), 600);
  });

  /* hint */
  const hint = $("zoomHint");
  function hideHint() { hint.classList.add("hide"); }
  setTimeout(hideHint, 12000);

  /* first visit: a "Start here" card stands in for the zoom hint until it is dismissed.
     A shared link opens straight to what was shared, so it skips the card. */
  const welcome = $("welcome");
  let welcomed = true;
  try { welcomed = !!localStorage.getItem("bt-welcome"); } catch (_) {}
  if (!welcomed && location.hash.length < 2) {
    welcome.hidden = false; hint.hidden = true;
    const done = () => {
      welcome.classList.add("hide"); setTimeout(() => { welcome.hidden = true; }, 400);
      try { localStorage.setItem("bt-welcome", "1"); } catch (_) {}
    };
    // The card sits inside the stage, whose pointerdown captures the pointer for panning; that capture
    // would send the button's click to the stage instead, so presses on the card stay out of it.
    welcome.addEventListener("pointerdown", (e) => e.stopPropagation());
    $("welcomeOk").addEventListener("click", done);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !welcome.hidden) done(); });
  }

  /* ───────────────────────── locate ───────────────────────── */
  function locate(c, then) {
    const span = Math.max(30, c.td - c.tb);
    const ppy = Math.max(TIER[c.tier] * 1.15, Math.min((W * (L.mobile ? 0.7 : 0.45)) / span, 30));
    animateTo((c.tb + c.td) / 2, ppy, 800);
    setTimeout(() => { setHover(c); if (then) then(); }, 820);
  }

  /* ───────────────────────── floating windows ───────────────────────── */
  const winBox = $("windows"), dock = $("dock");
  // Gold (--accent) marks people who are hovered but not opened, so opened windows use other hues.
  // no blue or rose here: those mean man / woman on the family links
  const COLORS = ["#6fc2a4", "#d98a64", "#b69ad8", "#9fc38a", "#e3ded3"];
  const wins = [];
  let zTop = 10;
  const isPinned = (c) => wins.some((w) => w.c === c);
  const pinColor = (c) => { const w = wins.find((w) => w.c === c); return w ? w.color : null; };

  const ICON = {
    locate: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
    min: '<svg viewBox="0 0 24 24"><path d="M6 12h12"/></svg>',
    restorePath: "M6 7h12v11H6zM6 10h12",
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.7l-5.1 2.7 1-5.6-4.1-4 5.7-.8z"/></svg>',
  };
  const QLABEL = { derived: T("q.derived", null, "from Bible ages"), history: T("q.history", null, "from history"), estimated: T("q.estimated", null, "estimated"), assumed: T("q.assumed", null, "assumed") };

  function miniTimeline(c) {
    const a = c.tb, b = Math.max(c.td, c.tb + 1), w = 300, pad = 12;
    const mx = (t) => pad + ((t - a) / (b - a)) * (w - pad * 2);
    let s = `<svg class="mini-tl" viewBox="0 0 ${w} 44" preserveAspectRatio="none" aria-hidden="true">`;
    let stroke = "var(--wc)";
    if (fadeEnds(c).some(Boolean)) {   // fades at an estimated or assumed end, like the timeline
      const gid = "mtf-" + String(c.id).replace(/[^\w-]/g, "_");
      s += `<defs><linearGradient id="${gid}" gradientUnits="userSpaceOnUse" x1="${pad}" x2="${w - pad}" y1="0" y2="0">`
        + fadeStops(c).map(([o, a]) => `<stop offset="${o}" style="stop-color:var(--wc);stop-opacity:${a}"/>`).join("") + `</linearGradient></defs>`;
      stroke = `url(#${gid})`;
    }
    s += `<line x1="${pad}" x2="${w - pad}" y1="16" y2="16" stroke="${stroke}" stroke-width="1.5"${c.assumed ? ' stroke-dasharray="4 3"' : ""}/>`;
    s += `<circle cx="${pad}" cy="16" r="3.5" fill="var(--bg)" stroke="var(--wc)"/><circle cx="${w - pad}" cy="16" r="3.5" fill="var(--bg)" stroke="var(--wc)"/>`;
    c.events.forEach(([yr, , ref], i) => {
      const x = Math.max(pad, Math.min(w - pad, mx(A(yr))));
      // an activity from history is a square (its cx is kept for finding the nearest dot)
      s += isHistRef(ref) ? `<rect class="mt-ev" data-i="${i}" cx="${x.toFixed(1)}" x="${(x - 2.2).toFixed(1)}" y="13.8" width="4.4" height="4.4" fill="var(--wc)"/>`
        : `<circle class="mt-ev" data-i="${i}" cx="${x.toFixed(1)}" cy="16" r="2.4" fill="var(--wc)"/>`;
    });
    s += `<text x="${pad - 2}" y="36">${esc(fmtYear(c.born))}</text><text x="${w - pad + 2}" y="36" text-anchor="end">${esc(c.living ? "" : fmtYear(c.died))}</text>`;
    s += `<text x="${w / 2}" y="36" text-anchor="middle">${esc(ageText(c))}</text></svg>`;
    return s;
  }

  function familyHTML(c) {
    const rows = REL_KEYS.map(([k, label]) => {
      const ids = (c.rel[k] || []).filter((id) => CHAR_BY_ID.has(id));
      const extra = (c.relNames && c.relNames[k]) || [];
      if (!ids.length && !extra.length) return "";
      const chips = ids.map((id) => { const r = CHAR_BY_ID.get(id); return `<button class="rel-chip" data-rel="${esc(id)}" title="${esc(r.role || "")}">${esc(r.name)}</button>`; });
      const plain = extra.map((n) => `<span class="rel-plain">${esc(n)}</span>`);
      const n = ids.length + extra.length;
      const lab = I18.zh ? T("rel." + k) : label === "Child" ? (n > 1 ? "Children" : "Child") : label + (n > 1 ? "s" : "");
      return `<div class="rel-row"><span class="rel-k">${lab}</span><span class="rel-v">${chips.concat(plain).join("")}</span></div>`;
    }).join("");
    // companions are one more row, after the relatives (or on their own, under a hand-written family line)
    const comp = companionsRow(c);
    if (rows) return `<div class="win-h">${T("family", null, "Family")}</div><div class="rel">${rows}${comp}</div>`;
    return (c.family && c.family !== "—" ? `<div class="win-family">${linkNames(c.family, c.links)}</div>` : "")
      + (comp ? `<div class="rel rel-solo">${comp}</div>` : "");
  }
  // a family line written by hand ("Companions: Hananiah, Mishael, Azariah"): the people it names
  // (its "links", by id) open their windows; each is found by its name or another name, in either language
  function linkNames(text, ids) {
    const hits = [];
    for (const id of ids || []) {
      const r = CHAR_BY_ID.get(id);
      if (!r) continue;
      const names = [r.name, r.en, ...(r.aka || []), ...(r.akaZh || [])].filter(Boolean).sort((a, b) => b.length - a.length);
      for (const n of names) {
        // a word boundary for Latin names only: Chinese has no spaces between words
        const lat = /[a-z]/i.test(n);
        const re = new RegExp(`(${lat ? "^|[^\\p{L}]" : ""})(${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})${lat ? "(?![\\p{L}])" : ""}`, "u");
        const m = re.exec(text);
        if (!m) continue;
        const i = m.index + m[1].length, j = i + m[2].length;
        if (hits.some((h) => i < h.j && j > h.i)) continue;
        hits.push({ i, j, r });
        break;
      }
    }
    hits.sort((a, b) => a.i - b.i);
    let out = "", at = 0;
    for (const h of hits) {
      out += Scripture.linkText(text.slice(at, h.i)) + `<button class="rel-link" data-rel="${esc(h.r.id)}" title="${esc(h.r.role || "")}">${esc(text.slice(h.i, h.j))}</button>`;
      at = h.j;
    }
    return out + Scripture.linkText(text.slice(at));
  }

  /* companions (data/source/companions.json): people who served, traveled or stood with this person,
     shown as a row of the family list, family left out (it is listed above). Each chip's tooltip gives its verses; all of them are
     under "Verses". The first 8 show, with a button for the rest. */
  function companionsRow(c) {
    const fam = new Set(c.relIds);
    const list = (c.comp || []).filter(([id]) => CHAR_BY_ID.has(id) && !fam.has(id));
    if (!list.length) return "";
    const chips = list.map(([id, ref], i) => {
      const o = CHAR_BY_ID.get(id), v = Scripture.label(ref);
      return `<button class="rel-chip" data-rel="${esc(id)}" title="${esc((o.role ? o.role + (I18.zh ? "。" : ". ") : "") + v)}"${i >= CONTEMP_SHOWN ? " hidden" : ""}>${esc(o.name)}</button>`;
    }).join("");
    const more = list.length > CONTEMP_SHOWN ? `<button class="contemp-more comp-more" aria-expanded="false">${T("show.all.n", { n: list.length }, `Show all ${list.length}`)}</button>` : "";
    const refs = [...new Set(list.flatMap(([, ref]) => ref.split(/;\s*/)))].join("; ");
    return `<div class="rel-row comp"><span class="rel-k">${T("comp", null, "Companions")}</span><span class="rel-v">${chips}${more}`
      + `<details class="comp-refs"><summary>${T("comp.refs", null, "Verses")}</summary>${Scripture.linkRefs(refs)}</details></span></div>`;
  }

  /* contemporaries: in everyone's window, the key figures whose lifespans overlap this person's,
     family left out (it is listed above), most years shared first. A person no key figure lived
     alongside gets everyone who did, and one nobody else lived alongside (a few from history) gets
     the people who lived nearest in time, so the list is never missing. Most of them have assumed
     dates placed by their generation, so the list is a guide; their chips are dashed. Collapsed until opened. */
  const CONTEMP_SHOWN = 8, CONTEMP_NEAR = 4;
  function contemporariesHTML(c) {
    const fam = new Set(c.relIds), shared = (o) => Math.min(o.td, c.td) - Math.max(o.tb, c.tb);
    const others = CHARS.filter((o) => o !== c && !fam.has(o.id));
    let list = others.filter((o) => o.key && shared(o) > 0);
    const anyone = !list.length;
    if (anyone) list = others.filter((o) => shared(o) > 0);
    const near = !list.length;
    if (near) list = others.slice().sort((a, b) => shared(b) - shared(a) || a.tier - b.tier).slice(0, CONTEMP_NEAR);
    else list.sort((a, b) => shared(b) - shared(a) || a.tier - b.tier);
    if (!list.length) return "";
    const chips = list.map((o, i) => {
      const yrs = shared(o), approx = c.assumed || o.assumed;
      const tip = near ? (I18.zh ? `${o.role || ""}${o.role ? "。" : ""}${T("apart", { n: -yrs })}` : `${o.role || ""}${o.role ? ". " : ""}Lived ${-yrs} year${yrs < -1 ? "s" : ""} apart`)
        : I18.zh ? `${o.role || ""}${o.role ? "。" : ""}${T("overlap", { a: approx ? T("overlap.about") : "", n: yrs, q: o.assumed ? T("overlap.approx") : "" })}`
        : `${o.role || ""}${o.role ? ". " : ""}Lifespans overlap ${approx ? "about " : ""}${yrs} year${yrs > 1 ? "s" : ""}${o.assumed ? " (dates approximate)" : ""}`;
      return `<button class="rel-chip${o.assumed ? " approx" : ""}" data-rel="${esc(o.id)}" title="${esc(tip)}"${i >= CONTEMP_SHOWN ? " hidden" : ""}>${esc(o.name)}</button>`;
    }).join("");
    const more = list.length > CONTEMP_SHOWN ? `<button class="contemp-more" aria-expanded="false">${T("show.all.n", { n: list.length }, `Show all ${list.length}`)}</button>` : "";
    const note = near ? T("contemp.near", null, "No one else on this timeline lived at the same time; these lived nearest.")
      : anyone ? T("contemp.all", null, "People alive at the same time, most years shared first. Dashed: dates assumed.")
      : T("contemp.note", null, "Key figures alive at the same time, most years shared first. Dashed: dates assumed.");
    return `<details class="contemp"><summary class="win-h">${T("contemp", null, "Contemporaries")}${near ? "" : ` <span class="contemp-n">${list.length}</span>`}</summary>`
      + `<div class="rel-v">${chips}${more}</div><div class="contemp-note">${note}</div></details>`;
  }

  /* the map of a person's places: on a computer it is drawn in the map window (mapW, below), which
     follows the window in use; on a phone it is drawn in the person's own window and stays pinned
     under the lifespan bar while the activities scroll. A life that ranges far beyond Canaan
     (Abraham from Ur, Paul to Rome) gets a closer map of Canaan, and stops crowded into one small
     area get a close-up (BibleMap.levels), chosen with a switch. */
  const SURE = { likely: T("site.likely", null, "likely site"), possible: T("site.possible", null, "location uncertain") };
  // from Alexander the Great on, the routes of the Greek and Roman world (ORBIS) are used: see way() in js/map.js
  const ROMAN_FROM = A(-336);
  function mapViews(c, phone) {
    const lv = BibleMap.levels(c.places), h0 = phone ? 150 : 210, h1 = phone ? 150 : 230;
    const maps = lv.map((l, k) => {
      const insets = lv.map((m, j) => ({ m, j })).filter(({ m }) => m.parent === k).map(({ m, j }) => ({ ids: [...new Set(m.stops.map((s) => s.id))], name: m.name, k: j }));
      const opt = { w: 340, h: k ? h1 : h0, route: true, roman: c.td > ROMAN_FROM, labels: insets.length ? "far" : true, insets, minSpan: l.minSpan || 0,
          label: k ? T("map.label.k", { map: l.full || l.name, name: c.name }, `${l.full || l.name} map of places in the life of ${c.name}`) : T("map.label", { name: c.name }, `Places in the life of ${c.name}`) };
      const zid = ++zSeq; ZREG.set(zid, { stops: l.stops, opt });
      if (ZREG.size > 300) for (const id of ZREG.keys()) if (!document.querySelector(`.bm-v[data-zid="${id}"]`)) ZREG.delete(id);
      return `<div class="bm-v" data-k="${k}" data-d="${l.depth}" data-p="${l.parent}" data-zid="${zid}" data-ids="${esc([...new Set(l.stops.map((s) => s.id))].join(" "))}">`
        + BibleMap.svg(l.stops, opt) + ZOOM_BTNS + `</div>`;
    }).join("");
    const sw = lv.length > 1 ? lv.map((l, k) => `<button class="bm-sw" data-v="${k}" aria-pressed="${!k}" title="${esc(l.full || l.name)}">${esc(l.name)}</button>`).join("") : "";
    const hide = phone ? `<button class="bm-hide" aria-expanded="true" aria-label="${HIDE_MAP}" title="${HIDE_MAP}">▴</button>` : "";
    return `<div class="bm-views" data-v="0">` + (sw || hide ? `<div class="bm-bar">${sw}${hide}</div>` : "") + maps + `<div class="bm-cap"></div></div>`;
  }
  const HIDE_MAP = T("map.hide", null, "Hide map");
  // each map's stops and drawing options, by the data-zid of its .bm-v, so a map zoomed by hand can be redrawn
  // at that zoom (redrawMap()); a person's maps are drawn afresh each time they show, so old entries are dropped
  const ZREG = new Map();
  let zSeq = 0;
  const ZOOM_BTNS = `<div class="bm-zc"><button class="bm-zb" data-z="in" aria-label="${T("map.zin", null, "Zoom in")}" title="${T("map.zin", null, "Zoom in")}">+</button>`
    + `<button class="bm-zb" data-z="out" aria-label="${T("map.zout", null, "Zoom out")}" title="${T("map.zout", null, "Zoom out")}" disabled>−</button>`
    + `<button class="bm-zb" data-z="reset" aria-label="${T("map.zreset", null, "Reset the map")}" title="${T("map.zreset", null, "Reset the map")}" hidden>⟲</button></div>`;
  const placeNote = (pl) => (pl.note || "").replace(/^Identified with /, T("usually", null, "Usually placed at ")).replace(/^認定為\s*/, T("usually", null, ""));
  function placeTitle(pl) {
    const sure = SURE[pl.s] ? ` (${SURE[pl.s]})` : "", note = placeNote(pl);
    return pl.n + sure + (note ? (I18.zh ? `。${note}` : `. ${note}`) : "");
  }

  // an activity's year, with "c." when it is approximate ({ c: 1 } in data/source/activities.json)
  const actYear = (yr, f) => (f && f.c ? T("c.", null, "c. ") : "") + fmtYear(yr, true);

  function windowHTML(c) {
    const acts = c.events.map(([yr, text, ref, f], i) => {
      const age = A(yr) - c.tb;
      const ageS = age >= 0 && age <= c.td - c.tb + 1 ? ` <span class="act-age">· ${T("age.at", { a: SURE_Q(c.q[0]) ? "" : T("age.approx"), n: age }, `${SURE_Q(c.q[0]) ? "" : "~"}age ${age}`)}</span>` : "";
      const sts = c.places ? c.places.filter((p) => p.k === i) : [];
      const pl = sts.map((st) => { const p = BibleMap.place(st.id); return ` <button class="act-p s-${p.s}" data-place="${esc(st.id)}" title="${esc(placeTitle(p))}"><b>${st.n}</b>${esc(BibleMap.shortName(p.n))}${p.s === "possible" && !/^某/.test(p.n) ? "?" : ""}</button>`; }).join("");
      const h = isHistRef(ref);
      return `<li data-t="${A(yr)}" data-i="${i}"${h ? ` class="hist" title="${esc(HIST_TAG_T)}"` : ""}${sts.length ? ` data-place="${esc(sts.map((st) => st.id).join(" "))}"` : ""}><span class="act-y">${esc(actYear(yr, f))}${ageS}${pl}</span><span class="act-t">${esc(text)}</span><span class="act-r">${refsHTML(ref)}</span></li>`;
    }).join("");
    return `
      <div class="win-head">
        <div class="win-thumb">${window.Portrait.html(c)}</div>
        <div class="win-title"><div class="win-name">${esc(c.name)}</div><div class="win-dates"><span>${esc(fmtRange(c))}</span>${c.living ? "" : ` · <span>${esc(ageText(c))}</span>`}</div></div>
        ${winBtns(c)}
      </div>
      <div class="win-body">
        <div class="win-role">${esc(c.role)}</div>
        ${c.hist ? `<div class="win-hist">${HIST_TAG}</div>` : ""}
        ${c.jobs.length ? `<div class="win-jobs">${c.jobs.map((j) => `<span class="win-job">${jobIcon(j)}${esc(jobName(c, j))}</span>`).join("")}</div>` : ""}
        ${c.meaning ? `<div class="win-meaning">${I18.zh ? "「" : "“"}${esc(c.meaning)}${I18.zh ? "」" : "”"}</div>` : ""}
        <div class="badges">
          <span class="badge${c.q[0] === "assumed" ? " assumed" : ""}">${T("birth", { q: QLABEL[c.q[0]] }, `Birth: ${QLABEL[c.q[0]]}`)}</span>
          ${c.living ? `<span class="badge">${T("death.none", null, "No death recorded")}</span>`
            : `<span class="badge${c.q[1] === "assumed" ? " assumed" : ""}">${T("death", { q: QLABEL[c.q[1]] }, `Death: ${QLABEL[c.q[1]]}`)}</span>`}
        </div>
        ${c.note ? `<p class="win-note">${c.assumed ? "⚑ " : ""}${Scripture.linkText(c.note)}</p>` : ""}
        <p class="win-summary">${Scripture.linkText(c.summary)}</p>
        <div class="win-h">${T("note.h", null, "My notes")}</div>
        <div class="my-note">
          <textarea rows="2" aria-label="${esc(T("note.aria", { name: c.name }, `My notes about ${c.name}`))}" placeholder="${esc(T("note.ph", { name: c.name }, `Write your own notes about ${c.name}…`))}">${esc(noteText(c))}</textarea>
          <div class="mn-foot"><span class="mn-state"></span><span>${T("note.local", null, "Saved only in this browser")}</span></div>
        </div>
        ${familyHTML(c)}
        ${contemporariesHTML(c)}
        <div class="win-h">${T("lifespan", null, "Lifespan")}</div>
        ${miniTimeline(c)}
        ${c.places ? `<div class="win-map">${mapViews(c, true)}</div>` : ""}
        ${acts ? `<div class="win-h">${T("acts", null, "Major activities")}</div><ul class="acts">${acts}</ul>` : ""}
        ${c.refs.length ? `<div class="win-h">${T("keyrefs", null, "Key scriptures")}</div><div class="win-refs">${c.refs.map(Scripture.linkRefs).join(" · ")}</div>` : ""}
        ${booksWrittenHTML(c)}
        ${readMoreHTML(c)}
        ${I18.zh ? sourcesZh(c) : `<div class="win-src">${histSources(c)}Scripture: <em>New World Translation of the Holy Scriptures</em> (Study Edition). ${c.src ? `Person: <em>Insight on the Scriptures</em>, “${esc(c.src)}.” ` : ""}Chronology after <em>Insight on the Scriptures</em>, “Chronology.”${c.places && c.places.length ? " Places: OpenBible.info Bible Geocoding Data (CC BY 4.0), checked against <em>Insight</em> and the maps in the <em>New World Translation</em> (Appendix A7 and B)." : ""}</div>`}
      </div>`;
  }

  // a document on wol.jw.org, which has the same number in English and Chinese
  const wolDoc = (d) => I18.zh ? `https://wol.jw.org/cmn-Hant/wol/d/r24/lp-ch/${d}` : `https://wol.jw.org/en/wol/d/r1/lp-e/${d}`;

  // "Bible books written": each opens the book's card on the books band
  function booksWrittenHTML(c) {
    const list = BOOKS_BY.get(c.id);
    if (!list) return "";
    const items = list.map(({ bk, part }) => `<li><button class="bw-book" data-b="${bk.b}">${BOOK_ICON}<span class="bw-name">${esc(Scripture.bookName(bk.b))}</span>${part ? ` <span class="bw-part">· ${esc(part[I18.zh ? 1 : 0])}</span>` : ""}</button></li>`);
    return `<div class="win-h">${T("books.written", null, "Bible books written")}</div><ul class="books-written">${items.join("")}</ul>`;
  }

  /* History, not the Bible (data/history.js): an activity reference may name sources as "@key"
     next to scriptures, e.g. "@it-herod; Daniel 11:16". Those link to the publication on
     wol.jw.org; the scriptures link as usual. */
  function srcLink(k) {
    const s = HSRC[k];
    if (!s) return esc(k);
    return `<a class="ref-link src-link" href="${esc(wolDoc(s.d))}" target="_blank" rel="noopener">${I18.zh ? esc(s.zh) : s.en}</a>`;
  }
  const refParts = (ref) => {
    const parts = String(ref || "").split(/;\s*/).filter(Boolean);
    return { src: parts.filter((p) => p[0] === "@").map((p) => p.slice(1)), bible: parts.filter((p) => p[0] !== "@").join("; ") };
  };
  function refsHTML(ref) {
    const { src, bible } = refParts(ref);
    const sep = I18.zh ? "；" : "; ";
    return [src.map(srcLink).join(sep), bible ? Scripture.linkRefs(bible) : ""].filter(Boolean).join(sep);
  }
  function refsLabel(ref) {
    const { src, bible } = refParts(ref);
    const sep = I18.zh ? "；" : "; ";
    return [src.map((k) => (HSRC[k] ? (I18.zh ? HSRC[k].zh : HSRC[k].en.replace(/<[^>]+>/g, "")) : k)).join(sep), bible ? Scripture.label(bible) : ""].filter(Boolean).join(sep);
  }
  // the opening of the sources line for someone known from history
  function histSources(c) {
    if (!c.hist) return "";
    const list = (c.hsrc || []).map(srcLink).join(I18.zh ? "；" : "; ");
    return I18.zh ? `歷史資料：${list}。聖經以外的人物和事件，以方形標示。` : `History: ${list}. People and events from outside the Bible are marked with a square. `;
  }

  // "Read more": the person's Insight article and the chapters of the study books about them (data/reading.js)
  function readMoreHTML(c) {
    const R = window.READING;
    if (!R) return "";
    const wol = wolDoc;
    const book = (b) => esc(R.books[b][I18.zh ? "zh" : "en"]);
    // a chapter is "chapter 3" / 第3章, or the book's own word for it ("Bible Book 26" / 第26卷)
    const unit = (b, n) => { const u = R.books[b].unit; return I18.zh ? `第${n}${u ? u.zh : "章"}` : `${u ? u.en : "chapter"} ${n}`; };
    const row = (d, what, title) => `<li><a class="ref-link" href="${esc(wol(d))}" target="_blank" rel="noopener"><span class="rm-book">${what}</span> <span class="rm-title">${esc(title)}</span>&nbsp;↗</a></li>`;
    const items = [];
    const doc = R.insight[c.id];
    if (doc) items.push(row(doc, I18.zh ? `《${book("insight")}》` : `<em>${book("insight")}</em>:`, I18.zh ? (c.srcZh ? c.srcZh.t : c.name) : (c.src || c.name)));
    for (const k of c.hsrc || []) {
      const s = HSRC[k]; if (!s || s.d === doc) continue;
      items.push(`<li><a class="ref-link" href="${esc(wol(s.d))}" target="_blank" rel="noopener">${I18.zh ? esc(s.zh) : s.en}&nbsp;↗</a></li>`);
    }
    for (const ch of R.chapters) if (ch.who.includes(c.id)) {
      items.push(row(ch.d, I18.zh ? `《${book(ch.b)}》${unit(ch.b, ch.n)}` : `<em>${book(ch.b)}</em>, ${unit(ch.b, ch.n)}:`, I18.zh ? ch.zh : ch.t));
    }
    return items.length ? `<div class="win-h">${T("readmore", null, "Read more")}</div><ul class="read-more">${items.join("")}</ul>` : "";
  }

  // the sources line in Chinese; the person's Insight article is linked on wol.jw.org when known
  function sourcesZh(c) {
    const art = c.srcZh ? (c.srcZh.d ? `<a class="ref-link" href="https://wol.jw.org/cmn-Hant/wol/d/r24/lp-ch/${esc(c.srcZh.d)}" target="_blank" rel="noopener">${esc(c.srcZh.t)}</a>` : esc(c.srcZh.t)) : "";
    return `<div class="win-src">${histSources(c)}${T("src.bible")}${art ? T("src.person", { a: art }) : ""}${T("src.chron")}${c.places && c.places.length ? T("src.places") : ""}${T("src.zh")}</div>`;
  }

  // the same buttons on a person's window and a book's
  function winBtns(c) {
    return `<div class="win-btns">
          <button class="win-btn win-star${isStarred(c) ? " on" : ""}" data-act="star" aria-pressed="${isStarred(c)}" aria-label="${esc(T("star", { name: c.name }, `Bookmark ${c.name}`))}" title="${esc(T("star.t", null, "Bookmark"))}">${ICON.star}</button>
          <button class="win-btn" data-act="locate" aria-label="${esc(T("locate", { name: c.name }, `Show ${c.name} on the timeline`))}" title="${esc(T("locate.t", null, "Show on timeline"))}">${ICON.locate}</button>
          <button class="win-btn" data-act="link" aria-label="${esc(T("link", { name: c.name }, `Copy a link to ${c.name}`))}" title="${esc(T("link.t", null, "Copy link"))}">${ICON.link}</button>
          <button class="win-btn" data-act="min" aria-label="${T("min", null, "Minimize")}" title="${T("min", null, "Minimize")}">${ICON.min}</button>
          <button class="win-btn" data-act="close" aria-label="${T("close", null, "Close")}" title="${T("close", null, "Close")}">${ICON.close}</button>
        </div>`;
  }
  /* a Bible book's window: what its hover card shows, kept open, with a bookmark, notes and a link */
  const BOOK_ICON = '<svg viewBox="0 0 24 24"><path d="M12 6.6C10 5.2 7 4.7 3.5 5.1v13c3.5-.4 6.5.1 8.5 1.5 2-1.4 5-1.9 8.5-1.5v-13C17 4.7 14 5.2 12 6.6zM12 6.6v13"/></svg>';
  const bookYears = (o) => { const p = bookParts(o); return p.span ? `${p.span}` : T("bk.done.at", { y: p.done }, `completed ${p.done}`); };
  function bookWindowHTML(c) {
    const o = c.o, p = bookParts(o);
    return `
      <div class="win-head">
        <div class="win-thumb bk-thumb">${BOOK_ICON}</div>
        <div class="win-title"><div class="win-name">${esc(c.name)}</div><div class="win-dates"><span>${esc(T("bk.kind", null, "Bible book"))}</span> · <span>${esc(bookYears(o))}</span></div></div>
        ${winBtns(c)}
      </div>
      <div class="win-body">
        <div class="bk-info">${p.info}</div>
        <div class="win-h">${T("note.h", null, "My notes")}</div>
        <div class="my-note">
          <textarea rows="2" aria-label="${esc(T("note.aria", { name: c.name }, `My notes about ${c.name}`))}" placeholder="${esc(T("note.ph", { name: c.name }, `Write your own notes about ${c.name}…`))}">${esc(noteText(c))}</textarea>
          <div class="mn-foot"><span class="mn-state"></span><span>${T("note.local", null, "Saved only in this browser")}</span></div>
        </div>
        ${p.evs ? `<div class="win-h">${T("bk.evs.h", null, "Main events")}</div>${p.evs}` : ""}
        <div class="win-h">${T("readmore", null, "Read more")}</div>${p.read}
        <div class="win-src">${esc(T("bk.src", null, "Writer, place, completion and time covered: the table of the books of the Bible in the New World Translation."))}</div>
      </div>`;
  }
  function wireBookWindow(w) {
    const o = w.c.o;
    w.el.querySelectorAll(".bk-w").forEach((b) => b.addEventListener("click", () => {
      const c = CHAR_BY_ID.get(b.dataset.id); if (!c) return;
      if (!inMode(c)) setShowMode("all");
      openWindow(c); locate(c);
    }));
    const ol = w.el.querySelector(".bk-evs");
    if (!ol) return;
    ol.addEventListener("pointerover", (e) => { const b = e.target.closest("button"); if (b) setBookHL(o, +b.dataset.i); });
    ol.addEventListener("pointerleave", () => setBookHL(null));
    ol.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      const ev = o.evs[+b.dataset.i];
      if (L.mobile) minimize(w);
      if (!booksOn) setBooks(true);
      if (ev.ev) zoomToEvent(ev.ev); else openActivity(ev.c, ev.k);
    });
  }
  /* a major event's window: its card kept open, like a book's, with a bookmark, notes and a link */
  const EV_ICON = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/></svg>';
  const EV_ICON_H = '<svg viewBox="0 0 24 24"><rect x="5.5" y="5.5" width="13" height="13"/><rect x="10" y="10" width="4" height="4" fill="currentColor"/></svg>';
  function eventWindowHTML(c) {
    const ev = c.ev, p = evParts(ev, 340, 150);
    const kind = ev.hist ? T("ev.kind.h", null, "Event from history") : T("legend.event", null, "Major event");
    return `
      <div class="win-head">
        <div class="win-thumb bk-thumb">${ev.hist ? EV_ICON_H : EV_ICON}</div>
        <div class="win-title"><div class="win-name">${esc(c.name)}</div><div class="win-dates"><span>${esc(kind)}</span> · <span>${esc(p.year)}</span></div></div>
        ${winBtns(c)}
      </div>
      <div class="win-body">
        <p class="win-summary">${esc(ev.text)}</p>
        ${p.hist}${p.ref}${p.map}
        <div class="win-h">${T("note.h", null, "My notes")}</div>
        <div class="my-note">
          <textarea rows="2" aria-label="${esc(T("note.aria", { name: c.name }, `My notes about ${c.name}`))}" placeholder="${esc(T("note.ph", { name: c.name }, `Write your own notes about ${c.name}…`))}">${esc(noteText(c))}</textarea>
          <div class="mn-foot"><span class="mn-state"></span><span>${T("note.local", null, "Saved only in this browser")}</span></div>
        </div>
        ${ev.hist ? "" : `<div class="win-src">${esc(T("ev.src", null, "Scripture: New World Translation of the Holy Scriptures (Study Edition). Date: Insight on the Scriptures, “Chronology.”"))}</div>`}
      </div>`;
  }
  // the locate button: a person's lifespan, or a book on the band (turned on if it is off)
  function locateAny(c) {
    if (c.isEvent) { zoomToEvent(c.ev); return; }
    if (!c.isBook) { locate(c); return; }
    if (!booksOn) setBooks(true);
    zoomToBook(c.o);
  }

  function openWindow(c) {
    let w = wins.find((x) => x.c === c);
    if (w) { restore(w); focusWin(w); w.el.classList.remove("flash"); void w.el.offsetWidth; w.el.classList.add("flash"); return; }
    const used = new Set(wins.map((x) => x.color));
    const color = COLORS.find((k) => !used.has(k)) || COLORS[wins.length % COLORS.length];
    const node = document.createElement("section");
    node.className = "win";
    node.setAttribute("role", "dialog");
    node.setAttribute("aria-label", c.name);
    node.style.setProperty("--wc", color);
    if (c.isBook) node.classList.add("bk-win");
    if (c.isEvent) node.classList.add("ev-win");
    node.innerHTML = c.isBook ? bookWindowHTML(c) : c.isEvent ? eventWindowHTML(c) : windowHTML(c);
    winBox.appendChild(node);

    const n = wins.length;
    const ww = node.offsetWidth, wh = node.offsetHeight;
    let x, y;
    if (L.mobile) { x = (W - ww) / 2 + (n % 4) * 6; y = Math.max(60, H - wh - 150) - (n % 4) * 22; }   // clear of the dock
    else { x = W - ww - 84 - (n % 6) * 34; y = 84 + (n % 6) * 34; }
    w = { c, el: node, color, minimized: false, chip: null };
    place(w, x, y);
    wins.push(w);
    wireWindow(w);
    focusWin(w);
    syncDockAll();
    requestRender();
  }

  function place(w, x, y) {
    const ww = w.el.offsetWidth, wh = w.el.offsetHeight;
    x = Math.min(W - 60, Math.max(60 - ww, x));
    y = Math.min(H - 48, Math.max(L.mobile ? 52 : 56, y));
    if (L.mobile) x = Math.min(W - ww * 0.4, Math.max(-ww * 0.6, x));
    w.x = x; w.y = y;
    w.el.style.left = x + "px"; w.el.style.top = y + "px";
    void wh;
  }

  let focusedW = null;
  function focusWin(w) {
    wins.forEach((o) => o.el.classList.toggle("focused", o === w));
    w.el.style.zIndex = ++zTop;
    focusedW = w;
    syncMap();
    syncHash();
  }

  /* scroll a window's activity row into the middle of what can be seen of the list, below the
     lifespan bar and (on a phone) the map pinned under it */
  function scrollToRow(w, li) {
    const body = w.el.querySelector(".win-body"), br = body.getBoundingClientRect();
    let pinned = 0;
    for (const n of w.el.querySelectorAll(".mini-tl, .win-map")) if (n.offsetParent) pinned += n.offsetHeight;
    const top = body.scrollTop + li.getBoundingClientRect().top - br.top;
    const room = Math.max(li.offsetHeight, body.clientHeight - pinned);
    body.scrollTo({ top: top - pinned - (room - li.offsetHeight) / 2, behavior: "smooth" });
  }

  function wireDrag(w) {
    const head = w.el.querySelector(".win-head");
    let drag = null;
    head.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".win-btn")) return;
      drag = { id: e.pointerId, dx: e.clientX - w.x, dy: e.clientY - w.y };
      head.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    head.addEventListener("pointermove", (e) => { if (drag && e.pointerId === drag.id) place(w, e.clientX - drag.dx, e.clientY - drag.dy); });
    const end = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
    head.addEventListener("pointerup", end);
    head.addEventListener("pointercancel", end);
  }

  function wireWindow(w) {
    const head = w.el.querySelector(".win-head");
    w.el.addEventListener("pointerdown", () => focusWin(w));
    wireDrag(w);
    head.addEventListener("dblclick", (e) => { if (!e.target.closest(".win-btn")) minimize(w); });

    w.el.querySelector('[data-act="close"]').addEventListener("click", () => closeWin(w));
    w.el.querySelector('[data-act="min"]').addEventListener("click", () => minimize(w));
    w.el.querySelector('[data-act="locate"]').addEventListener("click", () => { if (L.mobile) minimize(w); locateAny(w.c); });
    if (w.c.isBook) wireBookWindow(w);
    w.el.querySelector('[data-act="link"]').addEventListener("click", () => copyLink(w.c));
    w.el.querySelector('[data-act="star"]').addEventListener("click", () => toggleStar(w.c));
    wireNote(w);

    w.el.querySelectorAll(".rel-chip, .rel-link").forEach((b) => b.addEventListener("click", () => {
      const r = CHAR_BY_ID.get(b.dataset.rel); if (!r) return;
      openWindow(r); locate(r);
    }));
    // "Show all" under the companions and the contemporaries
    w.el.querySelectorAll(".contemp-more").forEach((more) => more.addEventListener("click", () => {
      const open = more.getAttribute("aria-expanded") !== "true";
      const chips = more.parentElement.querySelectorAll(".rel-chip");
      chips.forEach((b, i) => { b.hidden = !open && i >= CONTEMP_SHOWN; });
      more.setAttribute("aria-expanded", open);
      const n = chips.length;
      more.textContent = open ? T("show.fewer", null, "Show fewer") : T("show.all.n", { n }, `Show all ${n}`);
    }));
    wirePlaces(w);
    w.el.querySelectorAll(".bw-book").forEach((b) => b.addEventListener("click", () => {
      const o = bookLines.find((x) => x.books.some((bk) => bk.b === +b.dataset.b));
      if (!o) return;
      if (L.mobile) minimize(w);   // on a phone the window would cover the band
      goToBook(o);
    }));
    const acts = w.el.querySelector(".acts");
    if (acts) acts.addEventListener("pointerover", (e) => { const li = e.target.closest("li"); if (li) { cursorT = +li.dataset.t; requestRender(); } });
    if (acts) acts.addEventListener("pointerleave", () => { cursorT = null; requestRender(); });
    if (acts) acts.addEventListener("click", (e) => {
      if (e.target.closest(".ref-link")) return;   // the citation opens wol.jw.org in a new tab instead
      const tag = e.target.closest(".act-p");
      if (tag) { showPlace(w, tag.dataset.place); return; }
      const li = e.target.closest("li"); if (!li) return;
      if (li.dataset.place) { const id = li.dataset.place.split(" ")[0]; followView(w, id); markPlace(w, id); }
      const t = +li.dataset.t;
      cursorT = t;
      animateTo(t, Math.max(view.ppy, TIER[w.c.tier] * 1.2), 600);
      // briefly highlight the matching dot on the window's own lifespan bar
      const dot = w.el.querySelector(`.mini-tl .mt-ev[data-i="${li.dataset.i}"]`);
      if (dot) { dot.classList.remove("mt-hl"); void dot.getBoundingClientRect(); dot.classList.add("mt-hl"); }
    });
  }

  /* places: hovering an activity with a place tag, or a pin, lights the pin and the activities there;
     clicking a pin scrolls the window to the first activity there, and clicking a place tag shows it */
  const mapBoxes = (w) => [w.el.querySelector(".win-map"), mapW.c === w.c && !L.mobile ? mapW.body : null].filter(Boolean);
  const hasId = (n, id) => (n.dataset.place || "").split(" ").includes(id);
  // Google Maps at the place, satellite view; an uncertain site opens at the spot used here, which the
  // link says is the suggested one
  function gmapLink(pl) {
    // a Pacific place kept east of 180° on the map (Samoa) is given its usual longitude
    const lat = pl.ll[1], lon = pl.ll[0] > 180 ? +(pl.ll[0] - 360).toFixed(3) : pl.ll[0], z = pl.r ? 7 : 14;
    const url = `https://www.google.com/maps/place/${lat},${lon}/@${lat},${lon},${z}z/data=!3m1!1e3`;
    const text = pl.s === "known" ? T("gmap", null, "Open in Google Maps") : T("gmap.short", null, "Google Maps");
    return `<a class="bm-gmap" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(T("gmap.title", { place: pl.n }, `${pl.n} in Google Maps (opens a new tab)`))}">${text} ↗</a>`;
  }
  // the caption under the map keeps the last place pointed at, so its Google Maps link can be reached.
  // While a place is lit, the other pins and names fade out but for the far ends of its legs, so the lit legs run clear
  function markPlace(w, id) {
    if (id) w.capId = id;
    for (const box of mapBoxes(w)) {
      box.querySelectorAll(".bm-pin, .bm-label, .bm-dist, .bm-leg").forEach((n) => n.classList.toggle("hl", !!id && hasId(n, id)));
      const ends = new Set(id ? [id] : []);
      box.querySelectorAll(".bm-leg.hl").forEach((n) => n.dataset.place.split(" ").forEach((e) => ends.add(e)));
      box.querySelectorAll(".bm-pin, .bm-label[data-place], .bm-lead[data-place], .bm-at[data-place]")
        .forEach((n) => {
          const at = (n.dataset.place || "").split(" ");
          n.classList.toggle("bm-off", !!id && !at.some((e) => ends.has(e)));
          n.classList.toggle("end", !!id && !at.includes(id) && at.some((e) => ends.has(e)));
        });
      const cap = box.querySelector(".bm-cap"), pl = w.capId && BibleMap.place(w.capId);
      if (!cap || cap.dataset.id === (w.capId || "")) continue;   // unchanged: keep the link under the pointer
      cap.dataset.id = w.capId || "";
      cap.innerHTML = pl ? `<b>${esc(pl.n)}</b>${SURE[pl.s] ? ` <span class="pl-s s-${pl.s}">${SURE[pl.s]}</span>` : ""}${placeNote(pl) ? ` <span>${Scripture.linkText(placeNote(pl))}</span>` : ""} ${gmapLink(pl)}` : capHint(box, w.c);
    }
    w.el.querySelectorAll(".acts li[data-place]").forEach((n) => n.classList.toggle("at-place", !!id && hasId(n, id)));
  }
  // with nothing hovered, the map window says what it can do; a phone has no room for that
  const capHint = (box, c) => { if (box !== mapW.body) return ""; const n = new Set(c.places.map((s) => s.id)).size; return T("map.places", { n }, `${n} places · point at a pin or an activity’s place tag`); };
  /* turning the map to another of its maps moves the view there, so the eye can follow: going to a
     closer map, the place (or the closer map's dashed box) lights up first and the view then zooms into
     it; going back out, the view zooms out and the box just left and the place light up on the wider
     map; between two close-ups the view pans across. About half a second in all, and a newer turn cancels
     an older one mid-way. id is the place being followed, if any. */
  const ZOOM_MS = 380, LEAD_MS = 220;
  const quiet = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  function setMapView(box, v, id) {
    const views = box.querySelector(".bm-views");
    if (!views || !views.querySelector('.bm-v[data-k="1"]')) return;
    v = String(v);
    const z = box._zoom;
    if (z && z.to === v) return;                      // already on its way there
    stopZoom(box);
    views.querySelectorAll(".bmap").forEach((m) => zoomMap(m, 1, null, null, true));   // a map zoomed by hand goes back to its own view first
    const from = views.dataset.v;
    const show = () => {
      views.dataset.v = v;
      views.querySelectorAll(".bm-sw").forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === v));
      barToButton(views.querySelector(".bm-bar"), views.querySelector(`.bm-sw[data-v="${v}"]`));
    };
    if (from === v) return;
    const fEl = views.querySelector(`.bm-v[data-k="${from}"]`), tEl = views.querySelector(`.bm-v[data-k="${v}"]`);
    const fSvg = fEl && fEl.querySelector("svg"), tSvg = tEl && tEl.querySelector("svg");
    if (!fSvg || !tSvg || !fSvg.clientWidth || views.classList.contains("folded") || quiet()) { show(); return; }
    // the map of v, or the closer map on the way to it, as drawn on the map we are on
    const up = (k) => views.querySelector(`.bm-v[data-k="${k}"]`)?.dataset.p;
    let step = v; while (step != null && step !== "-1" && up(step) !== from) step = up(step);
    const inward = step != null && step !== "-1";
    const glow = (svg, sel) => svg.querySelectorAll(sel).forEach((n) => { n.classList.remove("go"); void n.getBoundingClientRect(); n.classList.add("go"); });
    const zs = box._zoom = { to: v, timers: [], anims: [], clone: null };
    const zoom = () => {
      const [fx, fy, fw] = fSvg.dataset.vb.split(" ").map(Number), [tx, ty, tw] = tSvg.dataset.vb.split(" ").map(Number);
      const fwPx = fSvg.clientWidth;                                                     // measured while the old map still shows
      show();
      const cw = tSvg.clientWidth || fwPx, up = fw / fwPx;                               // map units per pixel on the old map
      const s = fw / tw, rx = (tx - fx) / up, ry = (ty - fy) / up;                       // the new view's corner, on the old map
      // the old map, laid over the new one, moves its view onto the new map's area and fades out,
      // while the new map grows out of that same area
      const wrap = document.createElement("div");
      wrap.className = "bm-zoom";
      wrap.style.cssText = `top:${tEl.offsetTop}px;left:${tEl.offsetLeft}px;width:${tEl.offsetWidth}px;height:${tSvg.clientHeight}px`;
      const clone = fSvg.cloneNode(true);
      clone.removeAttribute("id"); clone.style.width = fwPx + "px";
      wrap.appendChild(clone); views.appendChild(wrap); zs.clone = wrap;
      tEl.classList.add("zooming");
      // the view's width changes evenly in scale (a 100-fold zoom from the whole journey to Hebron does not
      // rush through its last steps), and a longer zoom takes a little longer
      const rw = fwPx / s, N = 12, ms = Math.min(650, ZOOM_MS + 45 * Math.abs(Math.log2(s)));
      const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)), cut = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
      // a map blown up far past its size is only a blur of giant pins, so it fades out between 2.5x and 8x
      const vis = (m) => 1 - cut(Math.log(m), Math.log(2.5), Math.log(8));
      const old = [], neu = [], mos = [], mns = [];
      for (let i = 0; i <= N; i++) {
        const t = ease(i / N), wt = fwPx * Math.pow(rw / fwPx, t), f = Math.abs(fwPx - rw) < 0.01 ? t : (fwPx - wt) / (fwPx - rw);
        const L = rx * f, T = ry * f, S = fwPx / wt;
        const mo = S * (cw / fwPx), mn = rw / wt;
        mos.push(mo); mns.push(mn);
        old.push({ transform: `scale(${mo}) translate(${-L}px, ${-T}px)`, opacity: Math.min(vis(mo), 1 - cut(i / N, 0.35, 0.95)) });
        neu.push({ transform: `translate(${(rx - L) * mo}px, ${(ry - T) * mo}px) scale(${mn})`, opacity: vis(mn) });
      }
      zs.anims.push(clone.animate(old, { duration: ms, fill: "forwards" }));
      zs.anims.push(tSvg.animate(neu, { duration: ms }));
      keep(clone, mos, ms, zs); keep(tSvg, mns, ms, zs);
      zs.timers.push(setTimeout(() => {
        stopZoom(box, true);
        // back out on a wider map: show where we came from, and the place
        if (!inward) { glow(tSvg, `.bm-inset[data-k="${from}"]`); if (id) glow(tSvg, `.bm-pin[data-place~="${CSS.escape(id)}"]`); }
      }, ms));
    };
    if (inward) {
      // first light up the place, or the dashed box of the closer map, on the map we are on
      glow(fSvg, `.bm-inset[data-k="${step}"]`);
      if (id) glow(fSvg, `.bm-pin[data-place~="${CSS.escape(id)}"]`);
      zs.timers.push(setTimeout(zoom, LEAD_MS));
    } else zoom();
  }
  /* a map being blown up keeps its pins, names, lines and dashes at their usual size on screen, as a
     real map does when you zoom in: each mark shrinks back by as much as the map grows, about its own
     spot, lines and dashes thin back the same way, and the rows of small peaks fade, so the last frame
     looks like the map it lands on. ms: the map's scale at each keyframe. */
  function keep(svg, ms, dur, zs) {
    if (Math.max(...ms) < 1.05) return;
    const k = ms.map((m) => 1 / Math.max(1, m)), f = (n) => n.toFixed(2) + "px";
    const at = (el, x, y, extra = "") => zs.anims.push(el.animate(k.map((q) => ({ transform: `translate(${f(x)}, ${f(y)}) scale(${q})${extra}` })), { duration: dur, fill: "forwards" }));
    svg.querySelectorAll(".bm-pin").forEach((g) => { const m = g.transform.baseVal.consolidate(); if (m) at(g, m.matrix.e, m.matrix.f); });
    svg.querySelectorAll("text").forEach((t) => {
      if (t.closest(".bm-pin, .bm-scale")) return;
      const x = t.x.baseVal[0]?.value || 0, y = t.y.baseVal[0]?.value || 0;
      at(t, x, y, ` translate(${f(-x)}, ${f(-y)})`);
    });
    svg.querySelectorAll(".bm-peak, .bm-at").forEach((n) => { const b = n.getBBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; at(n, x, y, ` translate(${f(-x)}, ${f(-y)})`); });
    // lines: strokes and dashes thin back by as much as the map grows
    svg.querySelectorAll("path, rect, line, circle").forEach((n) => {
      if (n.closest(".bm-pin") || n.matches(".bm-peak, .bm-at, .bm-sea, .bm-crest")) return;
      const cs = getComputedStyle(n);
      if (cs.stroke === "none") return;
      const w = parseFloat(cs.strokeWidth) || 1, dash = cs.strokeDasharray === "none" ? null : cs.strokeDasharray.split(/[ ,]+/).map(parseFloat);
      zs.anims.push(n.animate(k.map((q) => (dash ? { strokeWidth: f(w * q), strokeDasharray: dash.map((d) => f(d * q)).join(" ") } : { strokeWidth: f(w * q) })), { duration: dur, fill: "forwards" }));
    });
    svg.querySelectorAll(".bm-crest").forEach((n) => zs.anims.push(n.animate(ms.map((m) => ({ opacity: Math.max(0, Math.min(1, 2 - m)) })), { duration: dur, fill: "forwards" })));
  }
  function stopZoom(box, keepGlow) {
    const z = box._zoom;
    if (!z) return;
    z.timers.forEach(clearTimeout);
    z.anims.forEach((a) => a.cancel());
    if (z.clone) z.clone.remove();
    box.querySelectorAll(".bm-v.zooming").forEach((n) => n.classList.remove("zooming"));
    if (!keepGlow) box.querySelectorAll(".go").forEach((n) => n.classList.remove("go"));
    box._zoom = null;
  }
  /* zooming a map by hand: pinch on a phone, the wheel or a trackpad pinch on a computer, or the + and −
     buttons; once zoomed in, the map is dragged to pan. While the hand moves, the map's view (its viewBox)
     closes in, with the pins, names, marks and lines kept at their size on screen, as on a real map (as
     keep() does for the zoom between maps). Once the hand stops, the map is drawn afresh for that view
     (redrawMap()), so it shows the detail of that zoom: the landscape, rivers and sea names chosen for a
     map that size, names placed for it, a true scale bar, and the other Bible places nearby.
     m._zm: { z, cx, cy } the view, in the units of the map as first drawn (w by h); dz, dcx, dcy the view
     the map is drawn at now; marks and lines: what to keep at size on screen. */
  const Z_MAX = 8;
  function zmMarks(s, m) {
    const f = (n) => n.toFixed(2) + "px";
    s.marks = []; s.lines = [];
    m.querySelectorAll(".bm-pin").forEach((g) => { const t = g.transform.baseVal.consolidate(); if (t) s.marks.push([g, (q) => `translate(${f(t.matrix.e)}, ${f(t.matrix.f)}) scale(${q})`]); });
    m.querySelectorAll("text").forEach((t) => {
      if (t.closest(".bm-pin, .bm-scale")) return;
      const x = t.x.baseVal[0]?.value || 0, y = t.y.baseVal[0]?.value || 0;
      s.marks.push([t, (q) => `translate(${f(x)}, ${f(y)}) scale(${q}) translate(${f(-x)}, ${f(-y)})`]);
    });
    m.querySelectorAll(".bm-peak, .bm-at, .bm-ctx circle").forEach((n) => { const b = n.getBBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; s.marks.push([n, (q) => `translate(${f(x)}, ${f(y)}) scale(${q}) translate(${f(-x)}, ${f(-y)})`]); });
    m.querySelectorAll("path, rect, line, circle").forEach((n) => {
      if (n.closest(".bm-pin, .bm-scale") || n.matches(".bm-peak, .bm-at, .bm-sea, .bm-land, .bm-lake, .bm-river")) return;
      const cs = getComputedStyle(n);
      if (cs.stroke === "none") return;
      s.lines.push([n, parseFloat(cs.strokeWidth) || 1, cs.strokeDasharray === "none" ? null : cs.strokeDasharray.split(/[ ,]+/).map(parseFloat)]);
    });
    s.q = 1;
  }
  function zmState(m) {
    if (m._zm) return m._zm;
    const vb = m.viewBox.baseVal, w = vb.width, h = vb.height;
    const s = m._zm = { z: 1, cx: w / 2, cy: h / 2, w, h, dz: 1, dcx: w / 2, dcy: h / 2, base: null, t: 0 };
    zmMarks(s, m);
    return s;
  }
  // now: redraw at once (going back to the map as first drawn, before the zoom between maps)
  function zoomMap(m, z, cx, cy, now) {
    if (!m._zm && z <= 1) return;
    const s = zmState(m), { w, h } = s;
    z = Math.min(Z_MAX, Math.max(1, z));
    if (z < 1.02) z = 1;
    const vw = w / z, vh = h / z;
    s.cx = z === 1 ? w / 2 : Math.min(w - vw / 2, Math.max(vw / 2, cx ?? s.cx));
    s.cy = z === 1 ? h / 2 : Math.min(h - vh / 2, Math.max(vh / 2, cy ?? s.cy));
    s.z = z;
    clearTimeout(s.t);
    if (now) { if (s.dz !== z || s.dcx !== s.cx || s.dcy !== s.cy) redrawMap(m); }
    else s.t = setTimeout(() => settle(m), 260);
    showView(m);
    const zc = m.parentElement.querySelector(".bm-zc");
    if (zc) {
      zc.querySelector('[data-z="in"]').disabled = z >= Z_MAX;
      zc.querySelector('[data-z="out"]').disabled = z === 1;
      zc.querySelector('[data-z="reset"]').hidden = z === 1;
    }
  }
  // the view s.{z, cx, cy}, shown on the map as drawn at s.{dz, dcx, dcy}
  function showView(m) {
    const s = m._zm, { w, h } = s;
    const x0 = s.dcx - w / (2 * s.dz), y0 = s.dcy - h / (2 * s.dz), k = s.dz / s.z;
    m.setAttribute("viewBox", `${((s.cx - w / (2 * s.z) - x0) * s.dz).toFixed(2)} ${((s.cy - h / (2 * s.z) - y0) * s.dz).toFixed(2)} ${(w * k).toFixed(2)} ${(h * k).toFixed(2)}`);
    m.classList.toggle("zoomed", s.z > 1);
    if (Math.abs(k - s.q) < 1e-4) return;
    s.q = k;
    const same = Math.abs(k - 1) < 1e-4, px = (n) => (n * k).toFixed(2) + "px";
    s.marks.forEach(([n, t]) => { n.style.transform = same ? "" : t(k.toFixed(4)); });
    s.lines.forEach(([n, sw, dash]) => {
      n.style.strokeWidth = same ? "" : px(sw);
      n.style.strokeDasharray = same || !dash ? "" : dash.map(px).join(" ");
    });
  }
  // the hand has stopped: draw the map for its view (not while a finger or the mouse still holds it)
  let zTouch = 0;
  function settle(m) {
    const s = m._zm;
    if (!s || !m.isConnected) return;
    if (zTouch || (mapPan && mapPan.m === m)) { s.t = setTimeout(() => settle(m), 200); return; }
    if (s.dz !== s.z || s.dcx !== s.cx || s.dcy !== s.cy) redrawMap(m);
  }
  function redrawMap(m) {
    const s = m._zm, bv = m.closest(".bm-v"), reg = bv && ZREG.get(+bv.dataset.zid);
    if (!reg) return;
    const { w, h } = s, lit = m.querySelector(".bm-pin.hl")?.dataset.place;
    if (!s.base) s.base = m.innerHTML;
    if (s.z === 1) m.innerHTML = s.base;
    else {
      // the view in the base map's units: data-vb is the view of the map as first drawn
      const [bx, by, bw, bh] = m.dataset.vb.split(" ").map(Number), k = bw / w;
      const view = { x: bx + (s.cx - w / (2 * s.z)) * k, y: by + (s.cy - h / (2 * s.z)) * k, w: bw / s.z, h: bh / s.z };
      // names keep clear of the zoom buttons over the map
      const zc = bv.querySelector(".bm-zc"), mr = m.getBoundingClientRect(), zr = zc && zc.getBoundingClientRect(), f = w / mr.width;
      const keepOff = zr && zr.width ? [(zr.left - mr.left) * f - 3, (zr.top - mr.top) * f - 3, (zr.right - mr.left) * f + 3, (zr.bottom - mr.top) * f + 3] : null;
      const t = document.createElement("template");
      // zoomed in, every place gets its own numbered pin and name (no dashed boxes for the closer maps)
      t.innerHTML = BibleMap.svg(reg.stops, { ...reg.opt, view, context: true, keepOff, insets: [], labels: reg.opt.labels === false ? false : true });
      const svg = t.content.firstElementChild;
      if (!svg) return;
      m.replaceChildren(...svg.childNodes);
    }
    s.dz = s.z; s.dcx = s.cx; s.dcy = s.cy;
    zmMarks(s, m);
    showView(m);
    // the place lit before is lit again
    const box = m.closest(".win-map, .mw-body"), who = box && box._who && box._who();
    if (lit && who) markPlace(who, lit);
  }
  // zoom by a factor about a point on screen (cx, cy in page pixels; the map's middle if left out)
  function zoomMapAt(m, k, x, y) {
    const s = zmState(m), r = m.getBoundingClientRect();
    const fx = x == null ? 0.5 : (x - r.left) / r.width, fy = y == null ? 0.5 : (y - r.top) / r.height;
    const vw = s.w / s.z, vh = s.h / s.z, mx = s.cx - vw / 2 + fx * vw, my = s.cy - vh / 2 + fy * vh;
    const z = Math.min(Z_MAX, Math.max(1, s.z * k)), nw = s.w / z, nh = s.h / z;
    zoomMap(m, z, mx - fx * nw + nw / 2, my - fy * nh + nh / 2);
  }
  // the + and − buttons zoom smoothly, about the map's middle
  function zoomStep(m, k) {
    const s = zmState(m), z0 = s.z, z1 = Math.min(Z_MAX, Math.max(1, z0 * k)), t0 = performance.now(), ms = quiet() ? 0 : 200;
    const step = (now) => {
      const t = ms ? Math.min(1, (now - t0) / ms) : 1, e = 1 - (1 - t) * (1 - t);
      zoomMap(m, z0 * Math.pow(z1 / z0, e));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  // map units per screen pixel, to turn a drag into a pan
  const upx = (m) => (m._zm ? m._zm.w / m._zm.z : m.viewBox.baseVal.width) / m.getBoundingClientRect().width;
  let mapPan = null;
  function wireZoom(box) {
    const mapOf = (e) => { const m = e.target.closest && e.target.closest(".bmap"); return m && box.contains(m) && !m.closest(".bm-zoom") ? m : null; };
    box.addEventListener("wheel", (e) => {
      const m = mapOf(e); if (!m) return;
      e.preventDefault();
      const d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
      zoomMapAt(m, Math.exp(-d * (e.ctrlKey ? 0.01 : 0.0025)), e.clientX, e.clientY);
    }, { passive: false });
    // the mouse drags a zoomed map
    box.addEventListener("pointerdown", (e) => {
      const m = e.pointerType === "mouse" && e.button === 0 && mapOf(e);
      if (m && m._zm && m._zm.z > 1) mapPan = { box, m, x: e.clientX, y: e.clientY, cx: m._zm.cx, cy: m._zm.cy, u: upx(m), moved: false };
    });
    // touch: two fingers pinch, one finger drags a zoomed map (and scrolls the window as usual when not zoomed)
    let tp = null;
    const pts = (e) => [...e.touches].map((t) => [t.clientX, t.clientY]);
    const startTouch = (e) => {
      const m = mapOf(e) || (tp && tp.m);
      if (!m) { tp = null; return; }
      const p = pts(e), s = zmState(m);
      if (p.length >= 2) {
        const [a, b] = p;
        tp = { m, pinch: true, d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z: s.z, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], cx: s.cx, cy: s.cy, u: upx(m), r: m.getBoundingClientRect() };
      } else if (p.length === 1 && s.z > 1) tp = { m, pinch: false, x: p[0][0], y: p[0][1], cx: s.cx, cy: s.cy, u: upx(m) };
      else tp = { m, none: true };
    };
    box.addEventListener("touchstart", (e) => { zTouch = e.touches.length; startTouch(e); }, { passive: true });
    box.addEventListener("touchmove", (e) => {
      if (!tp || tp.none) return;
      const p = pts(e), m = tp.m;
      if (tp.pinch && p.length >= 2) {
        e.preventDefault();
        const [a, b] = p, d = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const s = m._zm, z = Math.min(Z_MAX, Math.max(1, tp.z * d / tp.d));
        // the map point under the fingers' first midpoint stays under their midpoint now
        const fx = (tp.mid[0] - tp.r.left) / tp.r.width, fy = (tp.mid[1] - tp.r.top) / tp.r.height;
        const w0 = s.w / tp.z, h0 = s.h / tp.z, mx = tp.cx - w0 / 2 + fx * w0, my = tp.cy - h0 / 2 + fy * h0;
        const nw = s.w / z, nh = s.h / z, u = nw / tp.r.width;
        zoomMap(m, z, mx - fx * nw + nw / 2 - (mid[0] - tp.mid[0]) * u, my - fy * nh + nh / 2 - (mid[1] - tp.mid[1]) * u);
      } else if (!tp.pinch && p.length === 1) {
        e.preventDefault();
        zoomMap(m, m._zm.z, tp.cx - (p[0][0] - tp.x) * tp.u, tp.cy - (p[0][1] - tp.y) * tp.u);
      }
    }, { passive: false });
    const endTouch = (e) => { zTouch = e.touches.length; if (!tp) return; if (e.touches.length) startTouch(e); else tp = null; };
    box.addEventListener("touchend", endTouch);
    box.addEventListener("touchcancel", endTouch);
  }
  window.addEventListener("pointermove", (e) => {
    const d = mapPan;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    if (d.moved) { d.m.classList.add("panning"); zoomMap(d.m, d.m._zm.z, d.cx - dx * d.u, d.cy - dy * d.u); }
  });
  window.addEventListener("pointerup", () => {
    const d = mapPan;
    if (!d) return;
    mapPan = null; d.m.classList.remove("panning");
    if (!d.moved) return;
    // a drag is not a click on the pin it ended on
    const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
    d.box.addEventListener("click", eat, { capture: true, once: true });
    setTimeout(() => d.box.removeEventListener("click", eat, { capture: true }), 300);
  });
  function followView(w, id) {
    for (const box of mapBoxes(w)) {
      const views = box.querySelector(".bm-views");
      // the closest map that has the place on it
      if (views) setMapView(box, [...views.querySelectorAll(".bm-v")].filter((m) => m.dataset.ids.split(" ").includes(id)).sort((a, b) => b.dataset.d - a.dataset.d)[0]?.dataset.k || "0", id);
    }
  }
  function showPlace(w, id) {
    if (!L.mobile && mapW.min) { mapW.min = false; syncMap(); }
    for (const box of mapBoxes(w)) {
      const views = box.querySelector(".bm-views");
      if (views) {
        views.classList.remove("folded");
        const hb = views.querySelector(".bm-hide"); if (hb) { hb.textContent = "▴"; hb.setAttribute("aria-label", HIDE_MAP); hb.title = HIDE_MAP; hb.setAttribute("aria-expanded", "true"); }
      }
    }
    followView(w, id);
    markPlace(w, id);
    for (const box of mapBoxes(w)) box.querySelectorAll(".bm-pin").forEach((n) => {
      if (!hasId(n, id)) return;
      n.classList.remove("ping"); void n.getBoundingClientRect(); n.classList.add("ping");
    });
  }
  function rowsAt(w, id) { return [...w.el.querySelectorAll(".acts li[data-place]")].filter((n) => hasId(n, id)); }
  function goToPlace(w, id) {
    const rows = rowsAt(w, id);
    if (!rows.length) return;
    scrollToRow(w, rows[0]);
    w.el.querySelectorAll(".acts li.act-hl").forEach((o) => o.classList.remove("act-hl"));
    rows.forEach((li) => { void li.offsetWidth; li.classList.add("act-hl"); });
  }
  /* the switch of maps slides sideways when its buttons do not fit: by touch, a trackpad, the mouse
     wheel or dragging with the mouse; a fade at an edge shows that more buttons lie that way, and the
     switch slides to show the map's button when the map turns by itself */
  function barEdges(bar) {
    if (!bar) return;
    const x = bar.scrollLeft, max = bar.scrollWidth - bar.clientWidth;
    bar.classList.toggle("more-l", x > 1);
    bar.classList.toggle("more-r", x < max - 1);
  }
  function barToButton(bar, b) {
    if (!bar || !b) return;
    const l = b.offsetLeft - bar.offsetLeft, r = l + b.offsetWidth, pad = 24;
    if (l - pad < bar.scrollLeft) bar.scrollLeft = l - pad;
    else if (r + pad > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = r + pad - bar.clientWidth;
    barEdges(bar);
  }
  function wireBar(box) {
    const fit = () => box.querySelectorAll(".bm-bar").forEach(barEdges);
    fit();
    new MutationObserver(fit).observe(box, { childList: true });
    if (window.ResizeObserver) new ResizeObserver(fit).observe(box);
    box.addEventListener("scroll", (e) => { if (e.target.classList && e.target.classList.contains("bm-bar")) barEdges(e.target); }, true);
    box.addEventListener("wheel", (e) => {
      const bar = e.target.closest(".bm-bar");
      if (!bar || bar.scrollWidth <= bar.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      bar.scrollLeft += e.deltaY;
    }, { passive: false });
    box.addEventListener("pointerdown", (e) => {
      const bar = e.pointerType === "mouse" && e.button === 0 && e.target.closest(".bm-bar");
      if (bar && bar.scrollWidth > bar.clientWidth) barDrag = { box, bar, x: e.clientX, left: bar.scrollLeft, moved: false };
    });
  }
  let barDrag = null;
  window.addEventListener("pointermove", (e) => {
    const d = barDrag;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 4) d.moved = true;
    if (d.moved) { d.bar.scrollLeft = d.left - dx; d.bar.classList.add("dragging"); }
  });
  window.addEventListener("pointerup", () => {
    const d = barDrag;
    if (!d) return;
    barDrag = null; d.bar.classList.remove("dragging");
    // a drag is not a click on the button it ended on
    if (!d.moved) return;
    const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
    d.box.addEventListener("click", eat, { capture: true, once: true });
    setTimeout(() => d.box.removeEventListener("click", eat, { capture: true }), 300);
  });
  // the map's own controls and pins, in a window (phone) or in the map window (computer)
  function wireMapBox(box, who) {
    wireBar(box);
    box._who = who;
    wireZoom(box);
    box.addEventListener("pointerover", (e) => { const n = e.target.closest(".bm-pin, .bm-label"); const w = who(); if (w) markPlace(w, n ? n.dataset.place : null); });
    box.addEventListener("pointerleave", () => { const w = who(); if (w) markPlace(w, null); });
    box.addEventListener("click", (e) => {
      const w = who(); if (!w) return;
      const zb = e.target.closest(".bm-zb");
      if (zb) { const m = zb.closest(".bm-v").querySelector(".bmap"); if (zb.dataset.z === "reset") zoomStep(m, 1 / zmState(m).z); else zoomStep(m, zb.dataset.z === "in" ? 1.8 : 1 / 1.8); return; }
      const sw = e.target.closest(".bm-sw");
      if (sw) { setMapView(box, sw.dataset.v); return; }
      const hb = e.target.closest(".bm-hide");
      if (hb) {
        const views = box.querySelector(".bm-views"), fold = !views.classList.contains("folded");
        views.classList.toggle("folded", fold);
        const showS = T("map.show.aria", null, "Show map");
        hb.textContent = fold ? T("map.show", null, "Show map ▾") : "▴"; hb.setAttribute("aria-label", fold ? showS : HIDE_MAP); hb.title = fold ? showS : HIDE_MAP; hb.setAttribute("aria-expanded", !fold);
        return;
      }
      const it = e.target.closest(".bm-inset-t");
      if (it) { setMapView(box, it.dataset.k); return; }
      const n = e.target.closest(".bm-pin, .bm-label");
      if (n) { markPlace(w, n.dataset.place); goToPlace(w, n.dataset.place); }
    });
  }
  function wirePlaces(w) {
    const box = w.el.querySelector(".win-map"), acts = w.el.querySelector(".acts");
    if (box) wireMapBox(box, () => w);
    if (!acts || !w.c.places) return;
    // pointing at an activity (tapping it on a phone) also turns the map to the view its place is on:
    // the closest map that has its place (the close-up for Jericho, the whole journey for Haran or Egypt)
    acts.addEventListener("pointerover", (e) => {
      const li = e.target.closest("li[data-place]"), id = li && (e.target.closest(".act-p") || li).dataset.place.split(" ")[0];
      if (id) followView(w, id);
      markPlace(w, id || null);
    });
    acts.addEventListener("pointerleave", () => markPlace(w, null));
    // so does a dot on the window's own lifespan bar
    const mt = w.el.querySelector(".mini-tl");
    if (!mt) return;
    // the dot nearest the pointer counts, within a few pixels, as close dots overlap
    let mtI = null;
    const point = (e) => {
      const r = mt.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * 300;
      let best = null, bd = (8 / r.width) * 300;
      for (const d of mt.querySelectorAll(".mt-ev")) {
        const dd = Math.abs(+d.getAttribute("cx") - x);
        if (dd < bd && acts.querySelector(`li[data-i="${d.dataset.i}"][data-place]`)) { bd = dd; best = d.dataset.i; }
      }
      if (best === mtI) return;
      mtI = best;
      const li = best != null && acts.querySelector(`li[data-i="${best}"][data-place]`), id = li && li.dataset.place.split(" ")[0];
      if (id) followView(w, id);
      markPlace(w, id || null);
      mt.classList.toggle("pointing", !!id);
    };
    mt.addEventListener("pointermove", point);
    mt.addEventListener("pointerdown", point);
    // a tap's place stays lit, as a tapped activity's does
    mt.addEventListener("pointerleave", (e) => { mtI = null; mt.classList.remove("pointing"); if (e.pointerType === "mouse") markPlace(w, null); });
  }

  /* the map window (computer only): one window that shows the places of the person window in use,
     the focused one, or the last one opened that is not folded away. It can be minimized to the dock. */
  const dockAll = $("dockAll"), foldAllBtn = $("foldAll");
  const mapW = { el: document.createElement("section"), c: undefined, min: false, x: 0, y: 0, placed: false };
  mapW.el.className = "win mapwin";
  mapW.el.setAttribute("role", "dialog");
  mapW.el.setAttribute("aria-label", T("map.aria", null, "Map of places"));
  mapW.el.hidden = true;
  mapW.el.innerHTML = `<div class="win-head"><div class="mw-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/></svg></div>`
    + `<div class="win-title"><div class="win-name">${T("map.title", null, "Places")}</div><div class="win-dates"><span class="mw-who"></span></div></div>`
    + `<div class="win-btns"><button class="win-btn" data-act="min" aria-label="${T("map.min", null, "Minimize the map")}" title="${T("min", null, "Minimize")}">${ICON.min}</button></div></div><div class="win-body mw-body"></div>`
    + `<div class="mw-grip" aria-hidden="true" title="${T("map.resize", null, "Drag to resize the map window")}"></div>`;
  winBox.appendChild(mapW.el);
  mapW.body = mapW.el.querySelector(".mw-body");
  const mapChip = document.createElement("button");
  mapChip.className = "chip map-chip";
  mapChip.hidden = true;
  mapChip.addEventListener("click", () => { mapW.min = false; syncMap(); mapW.el.style.zIndex = ++zTop; });
  dockAll.after(mapChip);
  mapW.el.addEventListener("pointerdown", () => { mapW.el.style.zIndex = ++zTop; });
  mapW.el.querySelector('[data-act="min"]').addEventListener("click", () => { mapW.min = true; syncMap(); });
  mapW.el.querySelector(".win-head").addEventListener("dblclick", (e) => { if (!e.target.closest(".win-btn")) { mapW.min = true; syncMap(); } });
  wireDrag(mapW);
  /* the corner grip makes the map window larger or smaller (the map keeps its shape and grows with the
     window's width); the size is kept in localStorage "bt-mapw" */
  const MW_MIN = 300, MW_MAX = 1100;
  const sizeMap = (wd) => { mapW.el.style.width = Math.round(Math.min(MW_MAX, Math.max(MW_MIN, Math.min(wd, (W || innerWidth) - 16)))) + "px"; };
  try { const v = +localStorage.getItem("bt-mapw"); if (v) sizeMap(v); } catch (_) {}
  {
    const grip = mapW.el.querySelector(".mw-grip");
    let g = null;
    grip.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const r = mapW.el.getBoundingClientRect();
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, w: r.width, ar: r.width / r.height, left: r.left };
      grip.setPointerCapture(e.pointerId);
      e.preventDefault(); e.stopPropagation();
      mapW.el.style.zIndex = ++zTop;
    });
    grip.addEventListener("pointermove", (e) => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = (e.clientY - g.y) * g.ar;
      sizeMap(Math.min(g.w + (Math.abs(dx) > Math.abs(dy) ? dx : dy), (W || innerWidth) - g.left - 8));
    });
    const end = (e) => {
      if (!g || e.pointerId !== g.id) return;
      g = null;
      try { localStorage.setItem("bt-mapw", parseInt(mapW.el.style.width, 10)); } catch (_) {}
    };
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
    grip.addEventListener("dblclick", () => { mapW.el.style.width = ""; try { localStorage.removeItem("bt-mapw"); } catch (_) {} });
  }
  const mapFor = () => wins.find((w) => w.c === mapW.c && !w.minimized);
  wireMapBox(mapW.body, mapFor);

  function syncMap() {
    const open = wins.filter((w) => !w.minimized && !isCardW(w));
    const w = L.mobile ? null : focusedW && open.includes(focusedW) ? focusedW : open[open.length - 1];
    mapW.el.hidden = !w || mapW.min;
    mapChip.hidden = !w || !mapW.min;
    if (!w) return;
    mapW.el.style.setProperty("--wc", w.color);
    mapChip.style.setProperty("--wc", w.color);
    mapChip.innerHTML = `<i></i>${esc(T("map.chip", { name: w.c.name }, `Map · ${w.c.name}`))}`;
    mapChip.setAttribute("aria-label", T("map.chip.aria", { name: w.c.name }, `Show the map of ${w.c.name}`));
    if (mapW.c !== w.c) {
      mapW.c = w.c;
      mapW.el.querySelector(".mw-who").textContent = w.c.name;
      mapW.body.innerHTML = w.c.places ? mapViews(w.c, false) : `<p class="mw-empty">${esc(T("map.none", { name: w.c.name }, `The Bible names no places for ${w.c.name}.`))}</p>`;
      if (w.c.places) { mapW.body.querySelector(".bm-cap").textContent = capHint(mapW.body, w.c); if (w.capId) markPlace(w, null); }
    }
    if (!mapW.el.hidden && !mapW.placed) { mapW.placed = true; place(mapW, 24, 84); }
  }

  function minimize(w) {
    if (w.minimized) return;
    w.minimized = true;
    w.el.style.display = "none";
    const chip = document.createElement("button");
    chip.className = "chip";
    chip.style.setProperty("--wc", w.color);
    chip.innerHTML = `<i></i>${esc(w.c.name)}`;
    chip.setAttribute("aria-label", T("restore", { name: w.c.name }, `Restore ${w.c.name}`));
    chip.addEventListener("click", () => { restore(w); focusWin(w); });
    dock.appendChild(chip);
    w.chip = chip;
    syncDockAll();
  }
  function restore(w) {
    if (!w.minimized) return;
    w.minimized = false;
    w.el.style.display = "";
    if (w.chip) w.chip.remove();
    w.chip = null;
    place(w, w.x, w.y);
    syncDockAll();
  }
  function closeWin(w) {
    const i = wins.indexOf(w);
    if (i >= 0) wins.splice(i, 1);
    w.el.remove();
    if (w.chip) w.chip.remove();
    if (focusedW === w) focusedW = null;
    cursorT = null;
    syncDockAll();
    requestRender();
  }

  /* fold or close every window at once; the buttons sit at the start of the dock while any window is open */
  const allFolded = () => wins.every((w) => w.minimized);
  function syncDockAll() {
    dockAll.hidden = !wins.length;
    const unfold = wins.length && allFolded();
    foldAllBtn.querySelector("span").textContent = unfold ? T("unfold.all", null, "Unfold all") : T("fold.all", null, "Fold all");
    foldAllBtn.setAttribute("aria-label", unfold ? T("unfold.all.aria", null, "Restore all windows") : T("fold.all.aria", null, "Minimize all windows"));
    foldAllBtn.querySelector("path").setAttribute("d", unfold ? ICON.restorePath : "M6 12h12");
    syncMap();
  }
  foldAllBtn.addEventListener("click", () => {
    if (allFolded()) { wins.forEach(restore); if (wins.length) focusWin(wins[wins.length - 1]); }
    else wins.forEach(minimize);
  });
  $("closeAll").addEventListener("click", () => { [...wins].forEach(closeWin); });

  /* ───────────────────────── search ───────────────────────── */
  const sBox = $("search"), sIn = $("searchInput"), sRes = $("searchResults");
  let sSel = 0, sList = [];
  /* Search finds people first, then (each in its own kind of row) a year, a verse, Bible books,
     major events, places and the activities in people's lives. A row is { label, sub, tag, go }
     or, for a place or a verse, { label, sub, tag, kids } that opens a list of its own. */
  const KIND = {
    year: T("sr.year", null, "Year"), verse: T("sr.verse", null, "Verse"), book: T("sr.book", null, "Bible book"),
    event: T("sr.event", null, "Event"), place: T("sr.place", null, "Place"),
  };
  const ZH_YEAR = /^(公元前|公元)?\s*(\d{1,4})\s*年?$/;
  const EN_YEAR = /^(-)?(\d{1,4})\s*(b\.?\s*c\.?\s*e?\.?|c\.?\s*e\.?|a\.?\s*d\.?)?$/i;
  function yearsIn(q) {
    let m = q.match(ZH_YEAR), ys = [];
    if (m && m[1]) ys = [m[1] === "公元前" ? -m[2] : +m[2]];
    else if ((m = q.match(EN_YEAR))) ys = m[1] || /^b/i.test(m[3] || "") ? [-m[2]] : m[3] ? [+m[2]] : [-m[2], +m[2]];
    else if ((m = q.match(ZH_YEAR))) ys = [-m[2], +m[2]];
    return ys.filter((y) => y && A(y) >= A(-4026) && y <= TIMELINE_END);
  }
  const goYear = (y) => () => { cursorT = A(y); animateTo(A(y), Math.max(view.ppy, TIER[2] * 1.2), 700); };
  const actRow = (c, k) => ({
    label: c.name, sub: c.events[k][1], tag: fmtYear(c.events[k][0]), y: c.events[k][0],
    go: () => { if (!inMode(c)) setShowMode("all"); locate(c, () => openActivity(c, k)); },
  });
  const evRow = (ev) => ({ label: ev.title, sub: KIND.event, tag: fmtYear(ev.year), y: ev.year, go: () => { openWindow(ev.subj); zoomToEvent(ev); }, hist: ev.hist });
  const bookOf = new Map(bookLines.flatMap((o) => o.books.map((bk) => [bk.b, o.subj])));
  const placeIds = Object.keys(window.BIBLE_PLACES || {});
  function verseRows(r) {
    const rows = [];
    for (const ev of EVENTS) if (ev.ref && Scripture.cites(ev.ref, r.b, r.c, r.v)) rows.push(evRow(ev));
    for (const c of CHARS) c.events.forEach((e, k) => { if (e[2] && Scripture.cites(e[2], r.b, r.c, r.v)) rows.push(actRow(c, k)); });
    return rows.sort((a, b) => a.y - b.y);
  }
  function searchRows(q) {
    // in Chinese, the English name and other names still find the person
    const alts = (c) => (c.aka || []).concat(c.akaZh || [], c.en && c.en !== c.name ? [c.en] : []);
    const named = (c) => c.name.toLowerCase().includes(q) || alts(c).some((n) => n.toLowerCase().includes(q));
    const starts = (c) => (c.name.toLowerCase().startsWith(q) ? 0 : alts(c).some((n) => n.toLowerCase().startsWith(q)) ? 1 : 2);
    // people found by name come first; people found only by their role come after the books, events and places
    const pRow = (c) => ({ label: c.name, sub: c.role || "", tag: fmtYear(c.born), go: () => pick(c), hist: c.hist });
    const byName = CHARS.filter(named).sort((a, b) => starts(a) - starts(b) || prio(a) - prio(b) || a.tb - b.tb).slice(0, 12).map(pRow);
    const byRole = CHARS.filter((c) => !named(c) && (c.role || "").toLowerCase().includes(q))
      .sort((a, b) => prio(a) - prio(b) || a.tb - b.tb).slice(0, 12 - byName.length / 2).map(pRow);
    const rows = [];
    for (const y of yearsIn(q)) rows.push({ label: fmtYear(y, true), sub: KIND.year, tag: "", go: goYear(y) });
    const r = Scripture.query(q);
    if (r) {
      const name = Scripture.bookName(r.b) + (I18.zh ? "" : " ") + (r.v ? `${r.c}:${r.v}` : r.c);
      const kids = verseRows(r);
      kids.unshift({ label: T("sr.read", { ref: name }, `Read ${name}`), sub: "wol.jw.org", tag: "↗", go: () => window.open(Scripture.url(r.b, r.c, r.v), "_blank", "noopener") });
      rows.push({ label: name, sub: T("sr.found", { n: kids.length - 1 }, `${kids.length - 1} found on the timeline`), tag: KIND.verse, kids });
    }
    rows.push(...byName);
    const seen = new Set();
    for (const [b, subj] of bookOf) {
      if (seen.has(subj) || !Scripture.bookName(b).toLowerCase().includes(q)) continue;
      seen.add(subj);
      rows.push({ label: subj.name, sub: KIND.book, tag: "", go: () => { closeNotes(); openWindow(subj); locateAny(subj); } });
    }
    for (const ev of EVENTS) if (ev.title.toLowerCase().includes(q)) rows.push(evRow(ev));
    if (q.length >= (I18.zh ? 1 : 3)) {
      for (const id of placeIds) {
        const pl = BibleMap.place(id);
        if (!pl || !pl.n.toLowerCase().includes(q)) continue;
        const kids = [];
        for (const c of CHARS) for (const st of c.places || []) if (st.id === id) kids.push(actRow(c, st.k));
        if (!kids.length) continue;
        kids.sort((a, b) => a.y - b.y);
        rows.push({ label: BibleMap.shortName(pl.n), sub: T("sr.people", { n: kids.length }, `${kids.length} activities here`), tag: KIND.place, kids });
      }
    }
    rows.push(...byRole);
    if (q.length >= (I18.zh ? 2 : 4)) {
      let n = 0;
      for (const c of CHARS) {
        c.events.forEach((e, k) => { if (n < 12 && String(e[1]).toLowerCase().includes(q)) { rows.push(actRow(c, k)); n++; } });
        if (n >= 12) break;
      }
    }
    return rows.slice(0, 40);
  }
  function showRows(rows, back) {
    sList = rows; sSel = back ? 1 : 0;
    const li = (o, i) => `<li role="option" data-k="${i}" aria-selected="${i === sSel}"${o.kids ? ' class="sr-more"' : ""}><span class="sr-n${o.hist ? " sr-h" : ""}">${esc(o.label)}<small>${esc(o.sub || "")}</small></span><span class="sr-y">${esc(o.tag || "")}${o.kids ? " ›" : ""}</span></li>`;
    sRes.innerHTML = rows.length ? rows.map(li).join("") : `<li aria-disabled="true"><span>${T("search.none", null, "No match")}</span></li>`;
    sRes.scrollTop = 0;
    sRes.classList.add("open");
  }
  function runSearch() {
    const q = sIn.value.trim().toLowerCase();
    if (!q) { sRes.classList.remove("open"); sList = []; return; }
    showRows(searchRows(q));
  }
  function choose(o) {
    if (!o) return;
    if (o.back) { runSearch(); return; }
    if (o.kids) { showRows([{ label: "‹ " + o.label, sub: o.sub, tag: o.tag, back: true }].concat(o.kids), true); return; }
    sIn.value = ""; sRes.classList.remove("open"); sIn.blur(); sBox.classList.remove("open");
    hideHint();
    o.go();
  }
  function pick(c) {
    if (!c) return;
    if (!inMode(c)) setShowMode("all");
    locate(c, () => openWindow(c));
  }
  sIn.addEventListener("input", runSearch);
  sIn.addEventListener("focus", () => { sBox.classList.add("open"); runSearch(); });
  sIn.addEventListener("blur", () => setTimeout(() => { sRes.classList.remove("open"); if (!sIn.value) sBox.classList.remove("open"); }, 180));
  sIn.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      sSel = (sSel + (e.key === "ArrowDown" ? 1 : -1) + sList.length) % Math.max(1, sList.length);
      [...sRes.children].forEach((li, i) => li.setAttribute("aria-selected", i === sSel));
    } else if (e.key === "Enter") choose(sList[sSel]);
    else if (e.key === "Escape") { sIn.value = ""; sIn.blur(); }
  });
  sRes.addEventListener("pointerdown", (e) => { const li = e.target.closest("li[data-k]"); if (li) { e.preventDefault(); choose(sList[+li.dataset.k]); } });

  /* ───────────────────────── legend / about ───────────────────────── */
  $("legendToggle").addEventListener("click", () => {
    const lg = $("legend"); const open = !lg.classList.contains("open");
    lg.classList.toggle("open", open); $("legendToggle").setAttribute("aria-expanded", open);
  });
  const about = $("about");
  function closeAbout() { about.hidden = true; }
  $("infoBtn").addEventListener("click", () => { about.hidden = false; $("aboutClose").focus(); });
  $("aboutClose").addEventListener("click", closeAbout);
  about.addEventListener("click", (e) => { if (e.target === about) closeAbout(); });
  const nAssumed = CHARS.filter((c) => c.assumed).length;
  const nBibleEv = EVENTS.filter((e) => !e.hist).length, nHist = CHARS.filter((c) => c.hist).length, nHistEv = EVENTS.length - nBibleEv;
  $("aboutStats").textContent = T("about.stats", { n: CHARS.length.toLocaleString(), e: nBibleEv, a: nAssumed.toLocaleString(), h: nHist, he: nHistEv },
    `${CHARS.length.toLocaleString()} people · ${nBibleEv} major events · ${nAssumed.toLocaleString()} people with at least one assumed date · ${nHist} people and ${nHistEv} events from history.`);

  /* show: everyone / key figures / Adam-to-Jesus line, or any mix of jobs and family roles */
  const showBox = $("show"), showBtn = $("showBtn"), showMenu = $("showMenu");
  function showLabelText() {
    if (!showGroups.size) return SHOW_MODES[showMode];
    const names = [...showGroups].map((g) => GROUP_NAME[g]);
    const gs = names.length > 2 ? T(showAll ? "show.groups.more.all" : "show.groups.more", { a: names[0], n: names.length }, `${names[0]} ${showAll ? "&" : "+"} ${names.length - 1} more`)
      : names.join(showAll ? T("show.and", null, " & ") : I18.zh ? "、" : ", ");
    // the jobs and family roles are picked inside the group above them: "Adam to Jesus line: Wives"
    return showMode === "all" ? gs : SHOW_MODES[showMode] + T("show.within", null, ": ") + gs;
  }
  function setShowMode(m, groups) {
    showMode = m;
    if (groups) showGroups = groups;
    try { localStorage.setItem("bt-show", showKey()); } catch (_) {}
    showBox.classList.toggle("filtered", filtered());
    const label = showLabelText();
    showBtn.setAttribute("aria-label", T("show.current", { m: label }, `Showing: ${label}. Change who is shown`));
    $("showLabel").textContent = label;
    showMenu.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-checked", b.dataset.mode === showMode));
    // each job or family count is the number of people in it within the group picked above
    showMenu.querySelectorAll("[data-group]").forEach((b) => {
      b.setAttribute("aria-checked", showGroups.has(b.dataset.group));
      b.querySelector(".sm-n").textContent = CHARS.filter((c) => inBase(c) && GROUP[b.dataset.group](c)).length.toLocaleString();
    });
    showMenu.querySelectorAll("[data-match]").forEach((b) => b.setAttribute("aria-checked", (b.dataset.match === "all") === showAll));
    renderMiniPeople();
    $("showNote").textContent = showAll ? T("show.groups.note.all", null, "Only people in every group you pick are shown, such as a king who was also a prophet. They are picked from the people chosen above.")
      : T("show.groups.note", null, "Pick as many as you like. Anyone in any of them is shown, from the people chosen above.");
    $("showResult").textContent = showGroups.size > (showMode === "all" ? 1 : 0) ? T("show.result", { n: CHARS.filter(inMode).length.toLocaleString() }, `${CHARS.filter(inMode).length.toLocaleString()} people`) : "";
    packForce = true; requestRender();
  }
  const closeShow = () => { showBox.classList.remove("open"); showBtn.setAttribute("aria-expanded", "false"); };
  const counts = { all: CHARS.length, key: CHARS.filter((c) => c.key || c.line).length, line: CHARS.filter((c) => c.line).length, mine: CHARS.filter(isStarred).length + cardSubjs().filter(isStarred).length };
  showMenu.querySelectorAll("[data-mode]").forEach((b) => {
    b.querySelector(".sm-n").textContent = counts[b.dataset.mode].toLocaleString();
    b.addEventListener("click", () => { setShowMode(b.dataset.mode); closeShow(); });
  });
  // the groups are toggles, so the menu stays open while you pick several
  showMenu.querySelectorAll("[data-group]").forEach((b) => {
    const g = b.dataset.group;
    b.addEventListener("click", () => {
      const next = new Set(showGroups);
      if (next.has(g)) next.delete(g); else next.add(g);
      setShowMode(showMode, next);
    });
  });
  // any or all of the picked groups
  showMenu.querySelectorAll("[data-match]").forEach((b) => b.addEventListener("click", () => {
    showAll = b.dataset.match === "all";
    setShowMode(showMode);
  }));
  showBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = !showBox.classList.contains("open");
    showBox.classList.toggle("open", open); showBtn.setAttribute("aria-expanded", open);
  });
  document.addEventListener("pointerdown", (e) => { if (!showBox.contains(e.target)) closeShow(); });

  /* settings: the language menu (its buttons are wired in js/i18n.js) */
  const setBox = $("settings"), setBtn = $("settingsBtn");
  setBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = !setBox.classList.contains("open");
    setBox.classList.toggle("open", open); setBtn.setAttribute("aria-expanded", open);
  });
  document.addEventListener("pointerdown", (e) => { if (!setBox.contains(e.target)) { setBox.classList.remove("open"); setBtn.setAttribute("aria-expanded", "false"); } });
  setShowMode(showMode, showGroups);

  /* ───────────────────────── my notes and bookmarks ─────────────────────────
     A star in a window bookmarks the person, and the note box under the summary keeps your own
     notes; both are saved in this browser only. "My bookmarks" in the People menu shows only the
     starred people, and "My notes and bookmarks" lists everything, with a download and a print. */
  const notesBox = $("notes");
  const nMine = () => CHARS.filter(isStarred).length + cardSubjs().filter(isStarred).length;
  function syncStars(c) {
    const on = isStarred(c);
    wins.filter((w) => w.c === c).forEach((w) => {
      const b = w.el.querySelector('[data-act="star"]');
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
    });
    const m = showMenu.querySelector('[data-mode="mine"] .sm-n');
    if (m) m.textContent = nMine().toLocaleString();
    if (showMode === "mine") { packForce = true; renderMiniPeople(); requestRender(); }
    if (!notesBox.hidden) renderNotes();
  }
  function toggleStar(c) {
    const on = !isStarred(c);
    const ok = setNote(c, { s: on });
    syncStars(c);
    showToast(!ok ? T("note.fail", null, "This browser could not save it") : on ? T("star.on", { name: c.name }, `${c.name} bookmarked`) : T("star.off", { name: c.name }, `Bookmark removed from ${c.name}`));
  }
  function wireNote(w) {
    const ta = w.el.querySelector(".my-note textarea"), st = w.el.querySelector(".mn-state");
    let t = 0;
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 2, 260) + "px"; };
    ta.addEventListener("input", () => {
      grow();
      st.textContent = "";
      clearTimeout(t);
      t = setTimeout(() => {
        const ok = setNote(w.c, { n: ta.value });
        st.textContent = ok ? T("note.saved", null, "Saved") : T("note.fail", null, "This browser could not save it");
        if (!notesBox.hidden) renderNotes();
      }, 400);
    });
    ta.addEventListener("grow", grow);
    requestAnimationFrame(grow);
  }
  // the people with a bookmark or a note, in timeline order
  // (people first, then the Bible books in the order they were completed)
  const noted = () => CHARS.filter((c) => NOTES[c.id]).sort((a, b) => a.tb - b.tb)
    .concat([...BOOK_BY_ID.values()].filter((c) => NOTES[c.id]).sort((a, b) => a.o.d - b.o.d))
    .concat([...EV_SUBJ.values()].filter((c) => NOTES[c.id]).sort((a, b) => a.ev.year - b.ev.year));
  const yearsOf = (c) => c.isBook ? bookYears(c.o) : c.isEvent ? fmtYear(c.ev.year, true) : fmtRange(c);
  function renderNotes() {
    const list = noted();
    $("notesList").innerHTML = list.length ? list.map((c) => `<li>
        <div class="nl-head"><button class="nl-name" data-id="${esc(c.id)}">${isStarred(c) ? `<span class="nl-star" aria-label="${esc(T("star.t", null, "Bookmark"))}">★</span>` : ""}${esc(c.name)}</button><span class="nl-years">${esc(yearsOf(c))}</span></div>
        ${noteText(c).trim() ? `<div class="nl-text">${esc(noteText(c).trim())}</div>` : ""}
      </li>`).join("") : `<li class="nl-empty">${esc(T("notes.empty", null, "Nothing yet. Open a person’s, a Bible book’s or an event’s window, then tap the star to bookmark it or write in “My notes”."))}</li>`;
    $("notesCount").textContent = list.length ? T("notes.count", { n: list.length, s: nMine() }, `${list.length} saved · ${nMine()} bookmarked`) : "";
    $("notesDownload").disabled = $("notesPrint").disabled = !list.length;
  }
  function openNotes() { closeShow(); renderNotes(); notesBox.hidden = false; $("notesClose").focus(); }
  function closeNotes() { notesBox.hidden = true; }
  $("notesClose").addEventListener("click", closeNotes);
  notesBox.addEventListener("click", (e) => {
    if (e.target === notesBox) { closeNotes(); return; }
    const b = e.target.closest(".nl-name");
    if (b) { const c = subjById(b.dataset.id); closeNotes(); if (isPerson(c) && !inMode(c)) setShowMode("all"); openWindow(c); locateAny(c); }
  });
  $("notesOpen").addEventListener("click", openNotes);
  $("notesDownload").addEventListener("click", () => {
    const day = new Date().toISOString().slice(0, 10);
    const lines = [T("notes.file", { d: day }, `Bible Family Tree: my notes and bookmarks (${day})`), ""];
    for (const c of noted()) {
      lines.push(`${isStarred(c) ? "★ " : ""}${c.name} (${yearsOf(c)})`);
      if (noteText(c).trim()) lines.push(noteText(c).trim());
      lines.push("");
    }
    // the same notes as data, so Load can read the file back in (on this or another device)
    const data = {};
    for (const c of noted()) data[c.id] = NOTES[c.id];
    lines.push("-----", T("notes.filetail", null, "For loading back into Bible Family Tree (please leave this part as it is):"), NOTES_TAG + JSON.stringify(data), "");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }));
    a.download = `bible-family-tree-notes-${day}.txt`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  /* Load: reads a downloaded notes file and merges it with the notes in this browser. A bookmark on
     either side stays; when both sides have different notes for a person, both texts are kept (the
     newer first), so nothing is lost. */
  const NOTES_TAG = "BFT-NOTES ";
  const notesFile = $("notesFile");
  $("notesLoad").addEventListener("click", () => notesFile.click());
  notesFile.addEventListener("change", () => {
    const f = notesFile.files && notesFile.files[0];
    notesFile.value = "";
    if (!f) return;
    f.text().then((text) => {
      const line = text.split(/\r?\n/).find((l) => l.startsWith(NOTES_TAG));
      let data = null;
      try { data = line && JSON.parse(line.slice(NOTES_TAG.length)); } catch (_) {}
      if (!data || typeof data !== "object") { showToast(T("notes.badfile", null, "This file has no notes from this site")); return; }
      let n = 0;
      for (const [id, o] of Object.entries(data)) {
        const c = subjById(id);
        if (!c || !o || typeof o !== "object") continue;
        const mine = NOTES[id] || {}, a = String(mine.n || "").trim(), b = String(o.n || "").trim();
        const newer = (+o.t || 0) > (+mine.t || 0);
        let text = a;
        if (!a || b.includes(a)) text = b;
        else if (b && !a.includes(b)) text = newer ? `${b}\n\n${a}` : `${a}\n\n${b}`;
        NOTES[id] = { s: !!(mine.s || o.s), n: text, t: Math.max(+mine.t || 0, +o.t || 0) || Date.now() };
        if (!NOTES[id].s && !text) delete NOTES[id];
        n++;
      }
      let ok = true;
      try { localStorage.setItem("bt-notes", JSON.stringify(NOTES)); } catch (_) { ok = false; }
      // open windows show the merged notes and stars
      wins.forEach((w) => { const ta = w.el.querySelector(".my-note textarea"); if (ta && document.activeElement !== ta) { ta.value = noteText(w.c); ta.dispatchEvent(new Event("grow")); } syncStars(w.c); });
      renderNotes();
      if (showMode === "mine") { packForce = true; renderMiniPeople(); requestRender(); }
      { const m = showMenu.querySelector('[data-mode="mine"] .sm-n'); if (m) m.textContent = nMine().toLocaleString(); }
      showToast(!ok ? T("note.fail", null, "This browser could not save it") : T("notes.loaded", { n }, `Loaded notes and bookmarks (${n})`));
    }, () => showToast(T("notes.badfile", null, "This file has no notes from this site")));
  });
  $("notesPrint").addEventListener("click", () => {
    document.body.classList.add("print-notes");
    window.print();
    setTimeout(() => document.body.classList.remove("print-notes"), 500);
  });
  { const m = showMenu.querySelector('[data-mode="mine"] .sm-n'); if (m) m.textContent = nMine().toLocaleString(); }

  /* ───────────────────────── shareable links ─────────────────────────
     The address keeps what is on screen, so it can be bookmarked or sent: #p=david,solomon&y=-1050&z=4
     opens those windows (the last in front) with the year 1050 B.C.E. in the middle, zoomed to 4 times
     the whole timeline. A window's link button copies just #p=<that person>, which opens their window
     and shows them on the timeline. */
  let hashT = 0, hashReady = false;
  function hashNow() {
    const ids = wins.slice().sort((a, b) => (+a.el.style.zIndex || 0) - (+b.el.style.zIndex || 0)).map((w) => w.c.id);
    const y = Math.round(fromA(tAt(W / 2))), z = Math.round((view.ppy / fitPpy()) * 100) / 100;
    return "#" + (ids.length ? `p=${ids.join(",")}&` : "") + `y=${y}&z=${z}` + (booksOn ? "&b=1" : "");
  }
  function syncHash() {
    if (!hashReady) return;
    clearTimeout(hashT);
    hashT = setTimeout(() => { try { history.replaceState(null, "", hashNow()); } catch (_) {} }, 400);
  }
  function applyHash() {
    const q = new URLSearchParams(location.hash.slice(1));
    const people = (q.get("p") || "").split(",").map(subjById).filter(Boolean);
    const y = parseFloat(q.get("y")), z = parseFloat(q.get("z"));
    // b=1: the link was made with the Bible books band on (this visit only; the viewer's own choice stays)
    if ((q.get("b") === "1" || people.some((c) => c.isBook)) && !booksOn) { booksOn = true; syncBooksBtn(); layout(); }
    if (z > 0) view.ppy = fitPpy() * z;
    if (isFinite(y)) view.t0 = A(Math.round(y)) - W / 2 / view.ppy;
    clampView();
    // someone hidden by this viewer's People filter would not show, so show everyone
    if (people.some((c) => isPerson(c) && !inMode(c))) setShowMode("all");
    people.forEach((c) => openWindow(c));
    if (people.length && !isFinite(y)) locateAny(people[people.length - 1]);
  }
  const toast = $("toast");
  let toastT = 0;
  function showToast(text) {
    toast.textContent = text; toast.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(() => toast.classList.remove("show"), 1800);
  }
  function copyLink(c) {
    const url = location.href.split("#")[0] + "#p=" + c.id;
    const done = () => showToast(T("link.copied", { name: c.name }, `Link to ${c.name} copied`));
    const fallback = () => {
      const ta = document.createElement("textarea");
      ta.value = url; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(); } catch (_) { showToast(url); }
      ta.remove();
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(done, fallback);
    else fallback();
  }
  window.addEventListener("hashchange", () => { if (location.hash !== hashNow()) applyHash(); });

  /* ───────────────────────── boot ───────────────────────── */
  let resizeT = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(relayout, 80);
  });
  function relayout() {
    const c = W ? tAt(W / 2) : (T0 + TB) / 2;
    const rel = W ? view.ppy / fitPpy() : 1;
    layout();
    view.ppy = fitPpy() * rel; view.t0 = c - W / 2 / view.ppy; clampView();
    wins.forEach((w) => place(w, w.x, w.y));
    if (mapW.placed) place(mapW, mapW.x, mapW.y);
    syncMap();
    render();
  }
  // names measured at the old size are measured again, and the dots are rebuilt for the new row height
  function remeasure() { dotEls.forEach((d) => { d.gap = 0; }); evEls.forEach((o) => { o.mw = 0; }); bookLines.forEach((o) => { o.mw = 0; }); eraEls.forEach((o) => { o.mw = 0; }); }
  function setFontSize(f) {
    FS = f;
    document.documentElement.style.setProperty("--fs", f);
    try { localStorage.setItem("bt-fs", String(f)); } catch (_) {}
    syncFontSize();
    remeasure();
    dotEls.forEach((d) => { if (d.node) { d.node.remove(); d.life.remove(); d.node = null; d.visible = false; } });
    lastPack.key = ""; packForce = true;
    relayout();
  }
  function syncFontSize() { document.querySelectorAll("[data-fs]").forEach((b) => b.setAttribute("aria-checked", +b.dataset.fs === FS)); }
  document.querySelectorAll("[data-fs]").forEach((b) => b.addEventListener("click", () => { if (+b.dataset.fs !== FS) setFontSize(+b.dataset.fs); }));
  syncFontSize();

  layout();
  fit();
  if (location.hash.length > 1) applyHash();
  hashReady = true;
  render();
  // names measured with a fallback font are re-measured once the web fonts arrive
  if (document.fonts) document.fonts.ready.then(() => { remeasure(); requestRender(); });

  // keep the site on the device for quick return visits and offline use (sw.js); only on the live site,
  // so a local copy being edited is never served from a cache
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});

  // expose for debugging / tests
  window.Timeline = { setShowMode, view, openWindow: (id) => openWindow(CHAR_BY_ID.get(id)), locate: (id) => locate(CHAR_BY_ID.get(id)), setHover: (id) => setHover(id ? CHAR_BY_ID.get(id) : null), zoomAt, animateTo, A, chars: CHARS, render };
})();
