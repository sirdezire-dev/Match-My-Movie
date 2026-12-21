/* Match My Movie — movie & TV finder. Plain JS, no build step.
   Data: TMDB (titles, trailers, recommendations, where to watch) + OMDb (Rotten Tomatoes, IMDb, Metacritic).
   Everything you rate or save lives in this phone's localStorage. */
{
'use strict';

/* ---------- state ---------- */
const LS = 'reel.v1';
const DEF = { v: 1, keys: { tmdb: '', omdb: '' }, region: '', kinds: 'both', muted: true, onboarded: false,
  likedGenres: [], ratings: {}, watch: {}, passed: {}, a2hs: false };
let S = load();
function load() {
  try { const s = JSON.parse(localStorage.getItem(LS)); if (s && s.v) return { ...DEF, ...s, keys: { ...DEF.keys, ...s.keys } }; } catch (e) {}
  return structuredClone(DEF);
}
let rev = 0; // bumps whenever taste changes, so recommendations rebuild
function save(tasteChanged) {
  if (tasteChanged) rev++;
  try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {}
}
if (!S.region) S.region = (navigator.language.split('-')[1] || 'US').toUpperCase();

/* ---------- small helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const img = (p, size = 'w342') => p ? `https://image.tmdb.org/t/p/${size}${p}` : '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const RATES = [
  { r: 1, label: 'Awful', w: -2 }, { r: 2, label: 'Bad', w: -1 }, { r: 3, label: 'Okay', w: 0 },
  { r: 4, label: 'Decent', w: 1 }, { r: 5, label: 'Great', w: 2 }];
const rateLabel = r => RATES[r - 1]?.label || '';
const ICON = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
  on: '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
  off: '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m22 9-6 6M16 9l6 6"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l12-7.5-12-7.5Z"/></svg>'
};

/* ---------- genres (movie + TV ids folded into one taste vocabulary) ---------- */
const GENRES = [
  ['action', 'Action', 28, 10759], ['adventure', 'Adventure', 12, 10759], ['animation', 'Animation', 16, 16],
  ['comedy', 'Comedy', 35, 35], ['crime', 'Crime', 80, 80], ['documentary', 'Documentary', 99, 99],
  ['drama', 'Drama', 18, 18], ['family', 'Family', 10751, 10751], ['fantasy', 'Fantasy', 14, 10765],
  ['horror', 'Horror', 27, null], ['mystery', 'Mystery', 9648, 9648], ['romance', 'Romance', 10749, null],
  ['scifi', 'Sci-Fi', 878, 10765], ['thriller', 'Thriller', 53, 80], ['war', 'War', 10752, 10768],
  ['western', 'Western', 37, 37], ['history', 'History', 36, null], ['reality', 'Reality', null, 10764]];
const GID = { 28: 'action', 10759: 'action', 12: 'adventure', 16: 'animation', 35: 'comedy', 80: 'crime', 99: 'documentary',
  18: 'drama', 10751: 'family', 10762: 'family', 14: 'fantasy', 10765: 'scifi', 27: 'horror', 9648: 'mystery',
  10749: 'romance', 878: 'scifi', 53: 'thriller', 10752: 'war', 10768: 'war', 37: 'western', 36: 'history', 10764: 'reality', 10402: 'music' };
const gName = k => (GENRES.find(g => g[0] === k) || [k, k])[1];
const gkeys = ids => [...new Set((ids || []).map(i => GID[i]).filter(Boolean))];

/* ---------- TMDB ---------- */
const memo = new Map();
const isBearer = k => k.length > 60; // v4 read-access tokens are long JWTs; v3 keys are 32 chars
function tmdb(path, params = {}, key = S.keys.tmdb) {
  const u = new URL('https://api.themoviedb.org/3' + path);
  const p = { language: 'en-US', ...params };
  if (!isBearer(key)) p.api_key = key;
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null) u.searchParams.set(k, v);
  const url = u.toString();
  if (memo.has(url)) return memo.get(url);
  const pr = fetch(url, { headers: isBearer(key) ? { Authorization: 'Bearer ' + key } : {} }).then(r => {
    if (!r.ok) throw new Error('TMDB ' + r.status);
    return r.json();
  });
  memo.set(url, pr);
  pr.catch(() => memo.delete(url));
  return pr;
}
function norm(r, hint) {
  if (!r) return null;
  const type = r.media_type === 'movie' || r.media_type === 'tv' ? r.media_type : hint;
  if (type !== 'movie' && type !== 'tv') return null;
  const date = (type === 'movie' ? r.release_date : r.first_air_date) || '';
  const it = { key: type + ':' + r.id, type, id: r.id, title: r.title || r.name || r.original_title || r.original_name || '', year: date.slice(0, 4), date,
    otitle: r.original_title || r.original_name || '', lang: r.original_language || '',
    poster: r.poster_path || null, backdrop: r.backdrop_path || null, overview: r.overview || '',
    genres: gkeys(r.genre_ids || (r.genres || []).map(g => g.id)), vote: r.vote_average || 0, votes: r.vote_count || 0 };
  if (type === 'tv' && r.status) applyRun(it, r);
  return it;
}
// picks only ever use titles with a real poster; search keeps the rest (shown on a styled card)
const normList = (res, hint, keepNoPoster) => (res?.results || []).map(r => norm(r, hint)).filter(i => i && i.title && (keepNoPoster || i.poster));
const mini = it => ({ key: it.key, type: it.type, id: it.id, title: it.title, year: it.year, date: it.date, end: it.end, on: it.on, otitle: it.otitle,
  poster: it.poster, backdrop: it.backdrop, genres: it.genres, vote: it.vote });

/* ---------- dates & years (always parsed as local dates, never UTC) ---------- */
const parseDay = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const fmtDay = s => parseDay(s)?.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) || '';
// TV run info: first year, last year, still running?
const RUN = 'reel.run';
let runCache = {};
try { runCache = JSON.parse(localStorage.getItem(RUN)) || {}; } catch (e) {}
function applyRun(it, d) {
  it.end = (d.last_air_date || '').slice(0, 4) || null;
  it.on = !['Ended', 'Canceled'].includes(d.status);
  runCache[it.id] = { end: it.end, on: it.on, t: Date.now() };
  try { localStorage.setItem(RUN, JSON.stringify(runCache)); } catch (e) {}
}
function yearLabel(it) {
  const day = parseDay(it.date);
  if (day && day > today()) return 'Coming ' + it.date.slice(0, 4);
  if (!it.year) return it.type === 'tv' ? 'Not yet aired' : 'Release TBA';
  if (it.type !== 'tv') return it.year;
  const run = it.end !== undefined ? it : runCache[it.id];
  if (!run || run.t && Date.now() - run.t > 3 * 864e5 && run.on) return it.year; // unknown or stale: first year only, filled in lazily
  if (run.on) return it.year + '–';
  return !run.end || run.end === it.year ? it.year : `${it.year}–${run.end}`;
}
// year text that upgrades itself to a TV run (2019–2023 / 2019–) when it scrolls into view
const yrHTML = it => `<span${it.type === 'tv' ? ` data-yr="${it.id}"` : ''}>${esc(yearLabel(it))}</span>`;
const yrIO = 'IntersectionObserver' in window ? new IntersectionObserver(ents => ents.forEach(async e => {
  if (!e.isIntersecting) return;
  const el = e.target; yrIO.unobserve(el);
  const id = +el.dataset.yr, c = runCache[id];
  if (c && !(c.on && Date.now() - c.t > 3 * 864e5)) return paintYears(id);
  try { const d = await tmdb('/tv/' + id); applyRun({ id }, d); paintYears(id, d.first_air_date); } catch (x) {}
}), { rootMargin: '200px' }) : null;
function paintYears(id, first) {
  $$(`[data-yr="${id}"]`).forEach(el => {
    const it = store.get('tv:' + id) || { type: 'tv', id, year: (first || '').slice(0, 4), date: first };
    el.textContent = yearLabel({ ...it, end: undefined });
  });
}
new MutationObserver(() => { if (yrIO) $$('[data-yr]:not([data-ob])').forEach(el => { el.dataset.ob = 1; yrIO.observe(el); }); })
  .observe(document.documentElement, { childList: true, subtree: true });

/* ---------- posters: sharp on retina, graceful when missing or broken ---------- */
const posterImg = (it, sizes = '(min-width:600px) 130px, 31vw') => it.poster
  ? `<img loading="lazy" decoding="async" src="${img(it.poster, 'w342')}" srcset="${img(it.poster, 'w185')} 185w, ${img(it.poster, 'w342')} 342w, ${img(it.poster, 'w500')} 500w" sizes="${sizes}" alt="Poster for ${esc(it.title)}" data-t="${esc(it.title)}" data-y="${esc(yearLabel(it))}">`
  : phHTML(it.title, yearLabel(it));
const phHTML = (t, y) => `<div class="ph np"><b>${esc(t)}</b><small>${esc(y || '')}</small></div>`;
document.addEventListener('error', e => {
  const im = e.target;
  if (im.tagName === 'IMG' && im.dataset.t !== undefined) im.outerHTML = phHTML(im.dataset.t, im.dataset.y);
}, true);
const titleCls = t => t.length > 38 ? ' xl' : t.length > 22 ? ' l' : '';
const kindOK = it => S.kinds === 'both' || S.kinds === it.type;

function details(it) {
  const ap = it.type === 'movie'
    ? 'videos,credits,external_ids,recommendations,watch/providers,release_dates'
    : 'videos,aggregate_credits,external_ids,recommendations,watch/providers,content_ratings';
  return tmdb(`/${it.type}/${it.id}`, { append_to_response: ap, include_video_language: 'en,null' });
}
function trailerKey(d) {
  const vids = (d?.videos?.results || []).filter(v => v.site === 'YouTube' && v.key);
  const rank = v => (v.type === 'Trailer' ? 4 : v.type === 'Teaser' ? 2 : 0) + (v.official ? 1 : 0) + (v.iso_639_1 === 'en' ? 1 : 0);
  vids.sort((a, b) => rank(b) - rank(a));
  return vids[0]?.key || null;
}

/* ---------- OMDb (RT / IMDb / Metacritic), cached on the phone ---------- */
const OC = 'reel.omdb';
let ocache = {};
try { ocache = JSON.parse(localStorage.getItem(OC)) || {}; } catch (e) {}
const opending = new Map();
async function omdb(imdbId) {
  if (!imdbId || !S.keys.omdb) return null;
  const hit = ocache[imdbId];
  if (hit && Date.now() - hit.t < 7 * 864e5) return hit.s;
  if (opending.has(imdbId)) return opending.get(imdbId);
  const pr = fetch(`https://www.omdbapi.com/?apikey=${encodeURIComponent(S.keys.omdb)}&i=${encodeURIComponent(imdbId)}`)
    .then(r => r.json()).then(j => {
      if (j.Response === 'False') return null;
      const find = src => (j.Ratings || []).find(x => x.Source === src)?.Value;
      const s = { rt: find('Rotten Tomatoes') || null, imdb: j.imdbRating && j.imdbRating !== 'N/A' ? j.imdbRating : null,
        mc: j.Metascore && j.Metascore !== 'N/A' ? j.Metascore : null };
      ocache[imdbId] = { s, t: Date.now() };
      const keys = Object.keys(ocache);
      if (keys.length > 400) keys.sort((a, b) => ocache[a].t - ocache[b].t).slice(0, 100).forEach(k => delete ocache[k]);
      try { localStorage.setItem(OC, JSON.stringify(ocache)); } catch (e) {}
      return s;
    }).catch(() => null).finally(() => opending.delete(imdbId));
  opending.set(imdbId, pr);
  return pr;
}
// Rotten Tomatoes only. s: undefined = still loading, null/no rt = no RT score on record
const TOMATO = '<svg class="rti" viewBox="0 0 32 32"><circle cx="16" cy="18" r="11" fill="#FA320A"/><path d="M16 8c-2-3-5-3-7-2 2 1 3 2 4 4-3-1-5 0-6 2 3 0 6 0 9-1 2 1 5 2 8 1-1-2-3-3-6-2 1-2 3-3 5-3-2-1-5 0-7 1Z" fill="#00912D"/></svg>';
const SPLAT = '<svg class="rti" viewBox="0 0 32 32"><path d="M16 4c1.5 3 3 4 6 3-1 3 0 4.5 3 6-3 1-3.5 2.5-2 5.5-3-.5-4.5.5-5 3.5-2-2.5-3.5-2.5-5.5 0-.5-3-2-4-5-3.5 1.5-3 1-4.5-2-5.5 3-1.5 4-3 3-6 3 1 4.5 0 5.5-3Z" fill="#0AC855"/><circle cx="9" cy="25" r="2" fill="#0AC855"/><circle cx="24" cy="26" r="1.6" fill="#0AC855"/></svg>';
function scoresHTML(s) {
  if (!S.keys.omdb) return `<button class="score rt na" data-omdb>${TOMATO}<span><b>Add key</b><i>Add an OMDb key in Settings to see Rotten Tomatoes scores</i></span></button>`;
  if (s === undefined) return `<div class="score rt na">${TOMATO}<span><b>…</b><i>Tomatometer</i></span></div>`;
  const pct = parseInt(s?.rt, 10);
  if (!(pct >= 0)) return `<div class="score rt na">${TOMATO}<span><b>No score</b><i>No Rotten Tomatoes score yet</i></span></div>`;
  const fresh = pct >= 60;
  return `<div class="score rt ${fresh ? 'fresh' : 'rotten'}" title="Tomatometer: ${pct}% of critics gave a positive review">${fresh ? TOMATO : SPLAT}<span><b>${pct}%</b><i>${fresh ? 'Fresh' : 'Rotten'} · Tomatometer</i></span></div>`;
}
async function fillScores(el, d, vote) {
  if (!el) return;
  el.innerHTML = scoresHTML(undefined);
  const id = d?.imdb_id || d?.external_ids?.imdb_id;
  const s = await omdb(id);
  if (el.isConnected) el.innerHTML = scoresHTML(s || null);
}

/* ---------- taste profile + recommendation engine ----------
   Like Netflix-style "because you watched": titles you rated Decent/Great seed TMDB's
   recommendation graph (weighted by how much you liked them), titles you rated Awful/Bad
   push their neighbours down, and a genre-affinity score built from every rating, swipe
   and quiz answer re-ranks the whole pool. */
function profile() {
  const g = {};
  const add = (gs, w) => (gs || []).forEach(k => g[k] = (g[k] || 0) + w);
  S.likedGenres.forEach(k => add([k], 1.5));
  Object.values(S.ratings).forEach(x => add(x.genres, RATES[x.r - 1].w));
  Object.values(S.watch).forEach(x => add(x.genres, 0.6));
  Object.values(S.passed).forEach(x => add(x.genres, -0.25));
  const max = Math.max(1, ...Object.values(g).map(Math.abs));
  for (const k in g) g[k] /= max;
  return g;
}
const affinity = (it, prof) => it.genres.length ? it.genres.reduce((s, k) => s + (prof[k] || 0), 0) / it.genres.length : 0;
const topGenres = (prof, n) => Object.entries(prof).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, n).map(e => e[0]);
const excluded = it => S.ratings[it.key] || S.watch[it.key] || S.passed[it.key];

function recsFor(seed) {
  return Promise.all([1, 2].map(page => tmdb(`/${seed.type}/${seed.id}/recommendations`, { page }).then(r => normList(r, seed.type)).catch(() => [])))
    .then(a => a.flat());
}
function discover(type, gk, extra = {}) {
  const g = GENRES.find(x => x[0] === gk);
  const id = g && (type === 'movie' ? g[2] : g[3]);
  if (!id) return Promise.resolve([]);
  return tmdb(`/discover/${type}`, { with_genres: id, sort_by: 'popularity.desc', 'vote_count.gte': 300, ...extra })
    .then(r => normList(r, type)).catch(() => []);
}
const trending = (page = 1) => tmdb('/trending/all/week', { page }).then(r => normList(r)).catch(() => []);

/* ---------- your streaming services (US catalogue) ----------
   TMDB provider ids; services that were renamed keep both ids (HBO Max ↔ Max, Peacock tiers, Netflix with ads). */
const SVC_REGION = 'US';
const SERVICES = [
  { key: 'netflix', name: 'Netflix', ids: [8, 1796] },
  { key: 'hulu', name: 'Hulu', ids: [15] },
  { key: 'hbo', name: 'HBO Max', ids: [1899, 384] },
  { key: 'apple', name: 'Apple TV', ids: [350] },
  { key: 'peacock', name: 'Peacock', ids: [386, 387] },
  { key: 'disney', name: 'Disney+', ids: [337] }];
const ALL_SVC = SERVICES.flatMap(x => x.ids).join('|');
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysFrom = n => { const d = today(); d.setDate(d.getDate() + n); return ymd(d); };
const svcQuery = ids => ({ watch_region: SVC_REGION, with_watch_providers: ids, with_watch_monetization_types: 'flatrate|free|ads' });
function svcLogos() { // provider id -> logo path, from TMDB's own provider list
  return tmdb('/watch/providers/tv', { watch_region: SVC_REGION }).then(r => Object.fromEntries((r.results || []).map(p => [p.provider_id, p.logo_path]))).catch(() => ({}));
}
// newest shows on one service: premiered in the last 12 months, plus shows with a new season airing right now
async function newOnService(svc) {
  const q = svcQuery(svc.ids.join('|'));
  const pages = n => [1, 2].slice(0, n);
  const [fresh, airing] = await Promise.all([
    Promise.all([
      ...pages(2).map(page => tmdb('/discover/tv', { ...q, 'first_air_date.gte': daysFrom(-NEW_DAYS), 'first_air_date.lte': daysFrom(0), sort_by: 'popularity.desc', page })),
      tmdb('/discover/tv', { ...q, 'first_air_date.gte': daysFrom(-365), 'first_air_date.lte': daysFrom(-NEW_DAYS - 1), sort_by: 'popularity.desc' })]),
    Promise.all(pages(2).map(page => tmdb('/discover/tv', { ...q, 'air_date.gte': daysFrom(-21), 'air_date.lte': daysFrom(7), sort_by: 'popularity.desc', page })))
  ].map(pr => pr.then(rs => rs.flatMap(r => normList(r, 'tv'))).catch(() => [])));
  const prof = profile(), out = new Map();
  fresh.forEach((it, i) => out.has(it.key) || out.set(it.key, { item: it, tag: isNew(it) ? 'New' : '', rank: i }));
  airing.forEach((it, i) => out.has(it.key) || out.set(it.key, { item: it, tag: 'New season', rank: i + 4 }));
  return [...out.values()].filter(x => !S.ratings[x.item.key] && !S.passed[x.item.key])
    // newest in your genres first: freshness, then taste, then TMDB popularity order
    .map(x => ({ ...x, score: -x.rank * 0.05 + 1.6 * affinity(x.item, prof) + (x.tag ? 2.5 * (x.tag === 'New' ? freshness(x.item) : 0.8) : 0) }))
    .sort((a, b) => b.score - a.score).slice(0, 20);
}

/* ---------- freshness: 'new' = released in the last 3 months ---------- */
const NEW_DAYS = 90;
const ageDays = it => { const d = parseDay(it.date); return d ? Math.round((today() - d) / 864e5) : Infinity; };
const isNew = it => { const a = ageDays(it); return a >= 0 && a <= NEW_DAYS; };
// 1.0 for this week's releases, sliding to 0.5 at 3 months; 0 for anything older or unreleased
const freshness = it => isNew(it) ? 1 - 0.5 * ageDays(it) / NEW_DAYS : 0;

let poolCache = { rev: -1, pr: null };
function getPool() {
  if (poolCache.rev === rev && poolCache.pr) return poolCache.pr;
  poolCache = { rev, pr: buildPool() };
  return poolCache.pr;
}
async function buildPool() {
  const prof = profile();
  const pool = new Map();
  const add = (items, w, because) => {
    for (const it of items) {
      if (!it || !it.poster || excluded(it) || !kindOK(it)) continue;
      let p = pool.get(it.key);
      if (!p) pool.set(it.key, p = { item: it, seed: 0, because: null, bw: 0 });
      p.seed += w;
      if (because && w > p.bw) { p.because = because; p.bw = w; }
    }
  };
  const rated = Object.values(S.ratings);
  const loved = rated.filter(x => x.r >= 4).sort((a, b) => b.r - a.r || b.t - a.t).slice(0, 8);
  const hated = rated.filter(x => x.r <= 2).sort((a, b) => a.r - b.r || b.t - a.t).slice(0, 4);
  const wl = Object.values(S.watch).sort((a, b) => b.t - a.t).slice(0, 4);
  const jobs = [];
  loved.forEach(s => jobs.push(recsFor(s).then(l => add(l, s.r === 5 ? 2 : 1, s))));
  wl.forEach(s => jobs.push(recsFor(s).then(l => add(l, 0.5, null))));
  hated.forEach(s => jobs.push(recsFor(s).then(l => add(l, s.r === 1 ? -1.5 : -0.75, null))));
  jobs.push(trending(1).then(l => add(l, 0.25)), trending(2).then(l => add(l, 0.2)));
  for (const gk of topGenres(prof, 3)) for (const t of ['movie', 'tv']) if (kindOK({ type: t })) jobs.push(discover(t, gk).then(l => add(l, 0.3)));
  // titles streaming on your services (US): popular overall and in your top genres
  const mine = new Set();
  const addMine = l => { l.forEach(it => mine.add(it.key)); add(l, 0.2); };
  for (const t of ['movie', 'tv']) if (kindOK({ type: t })) {
    jobs.push(tmdb(`/discover/${t}`, { ...svcQuery(ALL_SVC), sort_by: 'popularity.desc', 'vote_count.gte': 50 }).then(r => addMine(normList(r, t))).catch(() => {}));
    for (const gk of topGenres(prof, 2)) jobs.push(discover(t, gk, svcQuery(ALL_SVC)).then(addMine));
  }
  // NEW RELEASES in your genres: films and series from the last 3 months, plus shows with a season airing now
  const newSeason = new Set();
  const win = { movie: { 'primary_release_date.gte': daysFrom(-NEW_DAYS), 'primary_release_date.lte': daysFrom(0) },
    tv: { 'first_air_date.gte': daysFrom(-NEW_DAYS), 'first_air_date.lte': daysFrom(0) } };
  const newGenres = topGenres(prof, 4);
  for (const t of ['movie', 'tv']) if (kindOK({ type: t })) {
    for (const gk of newGenres) {
      jobs.push(discover(t, gk, { ...win[t], 'vote_count.gte': 0 }).then(l => add(l, 0.4)));
      jobs.push(discover(t, gk, { ...win[t], 'vote_count.gte': 0, ...svcQuery(ALL_SVC) }).then(addMine));
      if (t === 'tv') jobs.push(discover('tv', gk, { 'air_date.gte': daysFrom(-21), 'air_date.lte': daysFrom(7), 'vote_count.gte': 20 })
        .then(l => { l.forEach(it => newSeason.add(it.key)); add(l, 0.3); }));
    }
    jobs.push(tmdb(`/discover/${t}`, { ...win[t], ...svcQuery(ALL_SVC), sort_by: 'popularity.desc' }).then(r => addMine(normList(r, t))).catch(() => {}));
  }
  await Promise.allSettled(jobs);
  // only titles you can watch now: unreleased films/series stay out of picks and Surprise Me
  const out = [...pool.values()].filter(p => p.seed > -0.3 && ageDays(p.item) >= 0);
  out.forEach(p => {
    const it = p.item;
    p.mine = mine.has(it.key);
    const aff = affinity(it, prof);
    // strongly favour new: a fresh title in a genre you like outranks almost any older pick.
    // New releases outside your genres get little lift; new seasons count only if they fit your genres.
    const fresh = freshness(it) || (newSeason.has(it.key) && aff > 0 ? 0.8 : 0);
    const fit = aff > 0.15 ? 1 : aff > 0 ? 0.6 : aff > -0.2 ? 0.15 : 0;
    p.tag = freshness(it) ? 'New' : fresh ? 'New season' : '';
    // brand-new titles have few votes yet, so their vote average counts less
    const q = it.votes < 50 ? 0.1 * (it.vote - 6.5) : 0.35 * (it.vote - 6.5);
    // a title recommended by several of your favourites adds up, but with diminishing returns
    const seed = p.seed > 0 ? 1.4 * Math.log2(1 + p.seed) : p.seed;
    p.score = seed + 1.6 * aff + q + 0.08 * Math.log10(it.votes + 1) + (p.mine ? 0.6 : 0) + 5 * fresh * fit;
    if (!fit) p.tag = '';
  });
  return out.sort((a, b) => b.score - a.score);
}
const whyText = p => p?.because ? `Because you rated ${p.because.title} ${rateLabel(p.because.r)}` : '';

/* ---------- trailer player (one at a time, starts muted so iOS will autoplay it) ---------- */
let ytReady = null, active = null;
function loadYT() {
  if (!ytReady) ytReady = new Promise(res => {
    if (window.YT?.Player) return res(window.YT);
    window.onYouTubeIframeAPIReady = () => res(window.YT);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  });
  return ytReady;
}
function muteBtn() { return `<button class="mute" aria-label="${S.muted ? 'Unmute trailer' : 'Mute trailer'}" aria-pressed="${!S.muted}">${S.muted ? ICON.off : ICON.on}</button>`; }
function tvHTML(it, tag) {
  return `<div class="tv" style="background-image:url('${img(it.backdrop || it.poster, 'w780')}')">${tag ? `<span class="tag">${esc(tag)}</span>` : ''}<div class="shade"></div><span class="nt">Loading trailer…</span>${muteBtn()}</div>`;
}
async function playIn(box, key) {
  stopTrailer();
  if (!box) return;
  const nt = $('.nt', box);
  if (!key) { if (nt) nt.textContent = 'No trailer available'; $('.mute', box)?.setAttribute('hidden', ''); return; }
  const token = {};
  active = { token, box, player: null };
  let YT;
  try { YT = await loadYT(); } catch (e) { return; }
  if (active?.token !== token || !box.isConnected) return;
  const wrap = document.createElement('div');
  wrap.className = 'yt';
  const target = document.createElement('div');
  wrap.appendChild(target);
  box.prepend(wrap);
  active.player = new YT.Player(target, {
    host: 'https://www.youtube-nocookie.com', videoId: key, width: '100%', height: '100%',
    playerVars: { autoplay: 1, mute: 1, playsinline: 1, controls: 0, loop: 1, playlist: key, rel: 0, modestbranding: 1,
      iv_load_policy: 3, disablekb: 1, fs: 0, cc_load_policy: 0, origin: location.origin },
    events: {
      onReady: e => {
        if (active?.token !== token) return;
        e.target.mute(); e.target.playVideo();
        if (!S.muted) {
          e.target.unMute();
          // iOS blocks sound without a tap: if unmuted autoplay stalls, fall back to muted playback.
          setTimeout(() => { try { if (active?.token === token && e.target.getPlayerState() !== 1) { e.target.mute(); e.target.playVideo(); setMuted(true, false); } } catch (x) {} }, 1600);
        }
      },
      onStateChange: e => {
        if (e.data === 1) box.classList.add('playing');
        if (e.data === 0) { try { e.target.seekTo(0); e.target.playVideo(); } catch (x) {} }
      },
      onError: () => { box.classList.remove('playing'); if (nt) nt.textContent = 'Trailer can’t play here'; }
    }
  });
}
function stopTrailer() {
  if (!active) return;
  try { active.player?.destroy(); } catch (e) {}
  active.box?.classList.remove('playing');
  $('.yt', active.box)?.remove();
  active = null;
}
function setMuted(m, apply = true) {
  S.muted = m; save();
  if (apply && active?.player) { try { m ? active.player.mute() : active.player.unMute(); active.player.playVideo(); } catch (e) {} }
  $$('.mute').forEach(b => { b.innerHTML = m ? ICON.off : ICON.on; b.setAttribute('aria-pressed', String(!m)); b.setAttribute('aria-label', m ? 'Unmute trailer' : 'Mute trailer'); });
}
document.addEventListener('click', e => { const b = e.target.closest('.mute'); if (b) { e.stopPropagation(); setMuted(!S.muted); } }, true);
document.addEventListener('pointerdown', e => { if (e.target.closest('.mute')) e.stopPropagation(); }, true);
document.addEventListener('visibilitychange', () => { try { document.hidden ? active?.player?.pauseVideo() : active?.player?.playVideo(); } catch (e) {} });

/* ---------- toast ---------- */
let toastT;
function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>Undo</button>' : ''}`;
  t.classList.add('on');
  if (undo) $('button', t).onclick = () => { undo(); t.classList.remove('on'); };
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), 3800);
}

/* ---------- actions on titles ---------- */
function addWatch(it) { S.watch[it.key] = { ...mini(it), t: Date.now() }; delete S.passed[it.key]; save(true); }
function removeWatch(it) { delete S.watch[it.key]; save(true); }
function setRating(it, r) { S.ratings[it.key] = { ...mini(it), r, t: Date.now() }; delete S.watch[it.key]; delete S.passed[it.key]; save(true); }
function pass(it) { S.passed[it.key] = { genres: it.genres, t: Date.now() }; save(true); }

/* rating sheet: resolves with 1-5, or null if dismissed */
function rateSheet(it) {
  return new Promise(res => {
    const m = $('#modal');
    const cur = S.ratings[it.key]?.r;
    m.innerHTML = `<div class="box card" role="dialog" aria-modal="true" aria-label="Rate ${esc(it.title)}">
      <div class="rmini">${posterImg(it, '54px')}<div><h2>How was it?</h2><div class="sub">${esc(it.title)} · ${esc(yearLabel(it))}</div></div></div>
      <div class="rates">${RATES.map(x => `<button class="rate${cur === x.r ? ' on' : ''}" data-r="${x.r}"><span class="dot r${x.r}">${x.r}</span>${x.label}</button>`).join('')}</div>
      <p class="note">Your rating trains your recommendations: Great and Decent bring more like it, Bad and Awful push similar titles away.</p>
      <div class="stack"><button class="btn ghost" data-r="0">Cancel</button></div></div>`;
    m.hidden = false;
    const done = r => { m.hidden = true; m.innerHTML = ''; m.onclick = null; res(r || null); };
    m.onclick = e => { const b = e.target.closest('[data-r]'); if (b) done(+b.dataset.r); else if (e.target === m) done(null); };
  });
}
async function markSeen(it) {
  const r = await rateSheet(it);
  if (!r) return false;
  const prev = { r: S.ratings[it.key], w: S.watch[it.key] };
  setRating(it, r);
  toast(`Rated ${rateLabel(r)}: ${it.title}`, () => { prev.r ? S.ratings[it.key] = prev.r : delete S.ratings[it.key]; if (prev.w) S.watch[it.key] = prev.w; save(true); refresh(); });
  return true;
}

/* ---------- generic dialog (replaces confirm/alert) ---------- */
function ask(title, text, okLabel = 'OK', cancel = 'Cancel') {
  return new Promise(res => {
    const m = $('#modal');
    m.innerHTML = `<div class="box card" role="dialog" aria-modal="true"><h2>${esc(title)}</h2><p class="sub">${esc(text)}</p>
      <div class="stack"><button class="btn" data-a="1">${esc(okLabel)}</button>${cancel ? `<button class="btn ghost" data-a="0">${esc(cancel)}</button>` : ''}</div></div>`;
    m.hidden = false;
    m.onclick = e => { const b = e.target.closest('[data-a]'); if (b || e.target === m) { m.hidden = true; m.onclick = null; res(b?.dataset.a === '1'); } };
  });
}

/* ---------- poster card ---------- */
const store = new Map(); // key -> item, so clicks can find full objects
function remember(it) { store.set(it.key, it); return it; }
function pcHTML(it, sub, tag) {
  remember(it);
  const r = S.ratings[it.key]?.r, w = S.watch[it.key];
  const badge = r ? `<span class="badge">${rateLabel(r)}</span>` : w ? '<span class="badge">Saved</span>' : tag ? `<span class="badge new">${esc(tag)}</span>` : '';
  return `<button class="pc" data-k="${esc(it.key)}">${badge}${posterImg(it)}<span>${esc(it.title)}</span><small>${sub !== undefined ? esc(sub) : `${yrHTML(it)} · ${it.type === 'tv' ? 'TV' : 'Film'}`}</small></button>`;
}
const skelRail = n => `<div class="rail">${Array.from({ length: n }, () => '<div class="pc"><div class="ph skel"></div></div>').join('')}</div>`;
document.addEventListener('click', e => { if (e.target.closest('[data-omdb]')) openSettings(); });
document.addEventListener('click', e => {
  const pc = e.target.closest('.pc[data-k], .open[data-k]');
  if (pc && store.has(pc.dataset.k)) openDetails(store.get(pc.dataset.k));
});

/* ---------- details sheet ---------- */
let sheetStack = [];
async function openDetails(it) {
  remember(it);
  stopTrailer();
  sheetStack.push(it);
  const sh = $('#sheet');
  sh.hidden = false;
  sh.scrollTop = 0;
  document.body.style.overflow = 'hidden';
  sh.innerHTML = `<button class="close" aria-label="Close">${ICON.x}</button><div class="in">${tvHTML(it)}
    <div class="head"><h1 class="${titleCls(it.title)}">${esc(it.title)}</h1><div class="orig"></div><div class="meta">${yrHTML(it)}<span>${it.type === 'tv' ? 'TV series' : 'Film'}</span></div>
    <div class="scores" id="dsc"></div><div class="row" id="dact"></div><div id="dyou"></div><p class="ov">${esc(it.overview)}</p></div>
    <div id="dmore"><h3>Where to watch</h3><div class="blk muted small">Loading…</div></div></div>`;
  $('.close', sh).onclick = closeDetails;
  renderDetailActions(it);
  let d;
  try { d = await details(it); } catch (e) { $('#dmore', sh).innerHTML = '<p class="blk muted">Couldn’t load details. Check your connection and TMDB key.</p>'; return; }
  if (sheetStack[sheetStack.length - 1] !== it) return;
  const full = norm({ ...d, media_type: it.type });
  Object.assign(it, { ...full, genres: full.genres.length ? full.genres : it.genres });
  playIn($('.tv', sh), trailerKey(d));
  const rt = it.type === 'movie' ? d.runtime && `${Math.floor(d.runtime / 60)}h ${d.runtime % 60}m`
    : d.number_of_seasons && `${d.number_of_seasons} season${d.number_of_seasons > 1 ? 's' : ''}`;
  const cert = it.type === 'movie'
    ? (d.release_dates?.results || []).find(x => x.iso_3166_1 === S.region || x.iso_3166_1 === 'US')?.release_dates?.find(x => x.certification)?.certification
    : (d.content_ratings?.results || []).find(x => x.iso_3166_1 === S.region || x.iso_3166_1 === 'US')?.rating;
  if (it.type === 'tv') applyRun(it, d);
  if (it.otitle && it.otitle !== it.title) $('.orig', sh).textContent = 'Original title: ' + it.otitle;
  $('h1', sh).textContent = it.title;
  // exact date: your country's release if TMDB has it (theatrical, then digital), else the primary date
  const rel = it.type === 'movie' ? ((d.release_dates?.results || []).find(x => x.iso_3166_1 === S.region)?.release_dates || [])
    .filter(x => [3, 2, 4].includes(x.type)).sort((a, b) => a.release_date.localeCompare(b.release_date))[0]?.release_date?.slice(0, 10) : null;
  const relDay = rel || it.date;
  const future = parseDay(relDay) > today();
  const when = it.type === 'movie'
    ? (relDay ? `${future ? 'Releases' : 'Released'} ${fmtDay(relDay)}${rel ? ' in ' + S.region : ''}${rel && it.year && rel.slice(0, 4) !== it.year ? ` (first released ${fmtDay(it.date)})` : ''}` : 'Release date TBA')
    : [it.date ? `${parseDay(it.date) > today() ? 'Premieres' : 'First aired'} ${fmtDay(it.date)}` : 'Not yet aired',
       d.status === 'Ended' || d.status === 'Canceled' ? `${d.status === 'Canceled' ? 'Cancelled' : 'Ended'} ${(d.last_air_date || '').slice(0, 4)}` : d.status === 'Returning Series' ? 'Still running' : d.status,
       d.number_of_episodes && `${d.number_of_episodes} episodes`].filter(Boolean).join(' · ');
  $('.meta', sh).innerHTML = [esc(yearLabel(it)), it.type === 'tv' ? 'TV series' : 'Film', rt, cert, ...(d.genres || []).slice(0, 3).map(g => g.name)]
    .filter(Boolean).map((x, i) => `<span>${i ? esc(x) : x}</span>`).join('');
  $('.orig', sh).insertAdjacentHTML('afterend', `<div class="when">${esc(when)}</div>`);
  $('.ov', sh).textContent = d.overview || it.overview;
  fillScores($('#dsc', sh), d, d.vote_average);
  const pv = d['watch/providers']?.results?.[S.region];
  const logos = (list, label) => list?.length ? `<p class="small muted" style="margin:0 0 8px">${label}</p><div class="prov" style="margin-bottom:12px">${list.slice(0, 8).map(p => `<a href="${esc(pv.link)}" target="_blank" rel="noopener" title="${esc(p.provider_name)}"><img src="${img(p.logo_path, 'w92')}" alt="${esc(p.provider_name)}"></a>`).join('')}</div>` : '';
  const provHTML = pv ? logos(pv.flatrate, 'Stream') + logos(pv.free || pv.ads, 'Free') + logos(pv.rent, 'Rent') : '';
  const cast = (d.credits?.cast || d.aggregate_credits?.cast || []).slice(0, 12);
  const recs = normList(d.recommendations, it.type).filter(kindOK).slice(0, 15);
  $('#dmore', sh).innerHTML = `<h3>Where to watch</h3><div class="blk">${provHTML || `<p class="muted small">No streaming info for your region (${esc(S.region)}).</p>`}<p class="note">Streaming data by JustWatch, via TMDB.</p></div>
    ${cast.length ? `<h3>Cast</h3><div class="rail cast">${cast.map(c => `<div class="pc">${c.profile_path ? `<img loading="lazy" src="${img(c.profile_path, 'w185')}" alt="">` : '<div class="ph"></div>'}<span>${esc(c.name)}</span><small>${esc(c.character || c.roles?.[0]?.character || '')}</small></div>`).join('')}</div>` : ''}
    ${recs.length ? `<h3>More like this</h3><div class="rail">${recs.map(r => pcHTML(r)).join('')}</div>` : ''}`;
}
function renderDetailActions(it) {
  const a = $('#dact'), y = $('#dyou');
  if (!a) return;
  const r = S.ratings[it.key]?.r, w = S.watch[it.key];
  a.innerHTML = r ? `<button class="btn ghost" data-a="rate">${ICON.eye} Change rating</button>`
    : `<button class="btn${w ? ' ghost' : ''}" data-a="watch">${w ? ICON.check + ' On watchlist' : ICON.plus + ' Watchlist'}</button><button class="btn ghost" data-a="rate">${ICON.eye} Seen it</button>`;
  y.innerHTML = r ? `<div class="you">You rated it <span class="rp r${r}">${rateLabel(r)}</span></div>` : '';
  a.onclick = async e => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    if (b.dataset.a === 'watch') { w ? removeWatch(it) : (addWatch(it), toast('Added to your watchlist')); }
    else await markSeen(it);
    renderDetailActions(it);
  };
}
function closeDetails() {
  stopTrailer();
  sheetStack.pop();
  const sh = $('#sheet');
  if (sheetStack.length) { const prev = sheetStack.pop(); openDetails(prev); return; }
  sh.hidden = true; sh.innerHTML = '';
  document.body.style.overflow = '';
  refresh();
}

/* ---------- router ---------- */
const views = { home: viewHome, surprise: viewSurprise, search: viewSearch, watchlist: viewWatch };
let current = '';
function route() {
  if (!S.onboarded) return onboarding();
  document.body.classList.remove('ob');
  let name = location.hash.slice(1);
  if (!views[name]) name = 'home';
  $$('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === name));
  if (!$('#sheet').hidden) { sheetStack = []; $('#sheet').hidden = true; $('#sheet').innerHTML = ''; document.body.style.overflow = ''; }
  stopTrailer();
  current = name;
  $('#view').onclick = null;
  window.scrollTo(0, 0);
  views[name]();
}
// re-render the current tab after something changed (keeps Surprise deck as-is)
function refresh() {
  if (!S.onboarded || !$('#sheet').hidden) return;
  if (current === 'watchlist') viewWatch();
  else if (current === 'home') viewHome(true);
  else if (current === 'surprise') deck.resume();
  else if (current === 'search') search.rerender();
}
addEventListener('hashchange', route);

/* ---------- Home ---------- */
let homeToken = 0;
async function viewHome(soft) {
  const v = $('#view');
  const tk = ++homeToken;
  if (!soft) v.innerHTML = `<div class="tv skel"></div><div class="pad" style="margin-top:14px"><div class="skel" style="height:44px;width:70%;border-radius:8px"></div></div>
    <div class="section-h"><h2>Top picks for you</h2></div>${skelRail(4)}`;
  let pool;
  try { pool = await getPool(); } catch (e) { pool = []; }
  if (tk !== homeToken || current !== 'home') return;
  if (!pool.length) { v.innerHTML = errorHTML(); return; }
  const hero = pool[0];
  const rows = [];
  rows.push(['Top picks for you', 'Newest in your genres first', pool.slice(1, 21)]);
  const loved = Object.values(S.ratings).filter(x => x.r >= 4).sort((a, b) => b.r - a.r || b.t - a.t).slice(0, 2);
  for (const s of loved) {
    const list = pool.filter(p => p.because?.key === s.key && p !== hero).slice(0, 15);
    if (list.length >= 3) rows.push([`Because you liked ${s.title}`, `You rated it ${rateLabel(s.r)}`, list]);
  }
  const tg = topGenres(profile(), 2);
  for (const g of tg) {
    const list = pool.filter(p => p.item.genres.includes(g) && p !== hero).slice(0, 15);
    if (list.length >= 3) rows.push([`More ${gName(g)}`, 'One of your top genres', list]);
  }
  const tr = await trending(1);
  if (tk !== homeToken || current !== 'home') return;
  const trl = tr.filter(kindOK).filter(i => !S.ratings[i.key]);
  remember(hero.item);
  const a2 = isIOS() && !standalone() && !S.a2hs;
  v.innerHTML = `<section class="hero">${tvHTML(hero.item, hero.tag ? `${hero.tag} · Top pick` : 'Top pick')}<div class="info">
      ${whyText(hero) ? `<div class="why">${esc(whyText(hero))}</div>` : ''}<h1 class="${titleCls(hero.item.title)}">${esc(hero.item.title)}</h1>
      <div class="meta">${yrHTML(hero.item)}<span>${hero.item.type === 'tv' ? 'TV series' : 'Film'}</span>${hero.item.genres.slice(0, 3).map(g => `<span>${esc(gName(g))}</span>`).join('')}</div>
      <div class="scores" id="hsc"></div><p class="ov">${esc(hero.item.overview)}</p>
      <div class="row" id="hact"></div></div></section>
    ${a2 ? `<div class="a2hs card"><p>Install Match My Movie: tap <b>Share</b> in Safari, then <b>Add to Home Screen</b>.</p><button class="x" id="a2x" aria-label="Dismiss">${ICON.x}</button></div>` : ''}
    ${rows.map(([t, s, l], i) => `<div class="section-h"><h2>${esc(t)}</h2><span>${esc(s)}</span></div><div class="rail">${l.map(p => pcHTML(p.item, undefined, p.tag)).join('')}</div>${i === 0 && kindOK({ type: 'tv' }) ? svcShell() : ''}`).join('')}
    ${trl.length ? `<div class="section-h"><h2>Trending this week</h2></div><div class="rail">${trl.slice(0, 15).map(i => pcHTML(i)).join('')}</div>` : ''}
    <p class="attr">Titles, trailers and recommendations from TMDB. This app uses the TMDB API but is not endorsed or certified by TMDB.</p>`;
  fillServices(tk);
  $('#a2x')?.addEventListener('click', () => { S.a2hs = true; save(); $('.a2hs').remove(); });
  const act = $('#hact');
  const drawAct = () => {
    const w = S.watch[hero.item.key];
    act.innerHTML = `<button class="btn${w ? ' ghost' : ''}" data-a="w">${w ? ICON.check + ' Saved' : ICON.plus + ' Watchlist'}</button><button class="btn ghost" data-a="s">${ICON.eye} Seen it</button><button class="btn ghost" data-a="i">${ICON.info} Details</button>`;
  };
  drawAct();
  act.onclick = async e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'i') return openDetails(hero.item);
    if (b.dataset.a === 'w') { S.watch[hero.item.key] ? removeWatch(hero.item) : (addWatch(hero.item), toast('Added to your watchlist')); rev--; drawAct(); return; }
    if (await markSeen(hero.item)) viewHome();
  };
  try {
    const d = await details(hero.item);
    if (tk !== homeToken || current !== 'home' || !$('#sheet').hidden) return;
    fillScores($('#hsc'), d, d.vote_average);
    playIn($('.hero .tv'), trailerKey(d));
  } catch (e) {}
}
function svcShell() {
  return `<div id="svc">${SERVICES.map(x => `<section data-svc="${x.key}"><div class="section-h svc-h"><h2><span class="svl"></span>New on ${esc(x.name)}</h2><span>New in the last 3 months</span></div>${skelRail(4)}</section>`).join('')}</div>`;
}
async function fillServices(tk) {
  if (!$('#svc')) return;
  const logos = svcLogos();
  await Promise.all(SERVICES.map(async x => {
    const list = await newOnService(x).catch(() => []);
    const sec = $(`[data-svc="${x.key}"]`);
    if (tk !== homeToken || !sec) return;
    if (!list.length) { sec.remove(); return; }
    const nNew = list.filter(i => i.tag === 'New').length, nSeason = list.filter(i => i.tag === 'New season').length;
    $('.rail', sec).outerHTML = `<div class="rail">${list.map(i => pcHTML(i.item, undefined, i.tag)).join('')}</div>`;
    $('.section-h > span', sec).textContent = [nNew && `${nNew} new series`, nSeason && `${nSeason} new season${nSeason > 1 ? 's' : ''}`].filter(Boolean).join(' · ') || 'Recent shows';
    const L = await logos, lp = x.ids.map(id => L[id]).find(Boolean);
    if (lp && sec.isConnected) $('.svl', sec).innerHTML = `<img src="${img(lp, 'w92')}" alt="">`;
  }));
}
function errorHTML() {
  return `<div class="empty"><h2>Can’t reach TMDB</h2><p>Check your internet connection, or your TMDB key in Settings.</p><button class="btn" onclick="location.reload()">Try again</button></div>`;
}

/* ---------- Surprise Me (swipe deck) ---------- */
const deck = (() => {
  let queue = [], shown = new Set(), history = [], building = false, token = 0;
  async function fill() {
    if (building) return;
    building = true;
    try {
      const pool = await getPool();
      const cand = pool.filter(p => !shown.has(p.item.key) && !excluded(p.item) && !queue.some(q => q.item.key === p.item.key)).slice(0, 60);
      // a little randomness so it feels like a surprise, still weighted towards your best matches
      cand.forEach(p => p.r = p.score + Math.random() * 1.4);
      cand.sort((a, b) => b.r - a.r).slice(0, 12).forEach(p => { queue.push(p); shown.add(p.item.key); });
    } catch (e) {}
    building = false;
  }
  async function view() {
    const v = $('#view');
    const tk = ++token;
    v.innerHTML = `<div class="deck-wrap"><div class="deck" id="deck"><div class="sc card skel"></div></div>
      <div class="acts"><button class="act sm" id="dundo" aria-label="Undo">${ICON.undo}</button><button class="act" id="dno" aria-label="Not interested">${ICON.x}</button>
      <button class="act big" id="dyes" aria-label="Add to watchlist">${ICON.plus}</button><button class="act" id="dseen" aria-label="Seen it">${ICON.eye}</button>
      <button class="act sm" id="dinfo" aria-label="Details">${ICON.info}</button></div>
      <p class="hint">Swipe right to save · left to skip · up if you’ve seen it</p></div>`;
    $('#dno').onclick = () => fling('no');
    $('#dyes').onclick = () => fling('yes');
    $('#dseen').onclick = () => fling('seen');
    $('#dinfo').onclick = () => queue[0] && openDetails(queue[0].item);
    $('#dundo').onclick = undo;
    if (queue.length < 4) await fill();
    if (tk !== token || current !== 'surprise') return;
    draw();
  }
  function cardHTML(p, i) {
    const it = p.item;
    return `<div class="sc card" data-i="${i}">${tvHTML(it, p.tag)}<span class="stamp yes">WATCHLIST</span><span class="stamp no">NOPE</span><span class="stamp seen">SEEN IT</span>
      <div class="body">${posterImg(it, '86px')}<div><h2 class="${titleCls(it.title)}">${esc(it.title)}</h2>
      <div class="meta">${yrHTML(it)}<span>${it.type === 'tv' ? 'TV' : 'Film'}</span>${it.genres.slice(0, 2).map(g => `<span>${esc(gName(g))}</span>`).join('')}</div>
      ${whyText(p) ? `<div class="why">${esc(whyText(p))}</div>` : ''}<div class="scores"></div><p>${esc(it.overview)}</p></div></div></div>`;
  }
  async function draw() {
    const d = $('#deck');
    if (!d) return;
    stopTrailer();
    if (!queue.length) { d.innerHTML = `<div class="empty"><h2>That’s everything for now</h2><p>Rate a few more titles or widen your settings and new picks will appear.</p></div>`; return; }
    const top3 = queue.slice(0, 3);
    d.innerHTML = top3.map(cardHTML).reverse().join('');
    // reversed so the first card is on top; fix nth-child stacking order:
    const cards = $$('.sc', d).reverse();
    cards.forEach((c, i) => { c.style.zIndex = 10 - i; c.style.transform = i ? `scale(${1 - i * .05}) translateY(${i * 14}px)` : ''; c.style.filter = i ? `brightness(${1 - i * .35})` : ''; });
    const top = cards[0];
    const p = queue[0];
    remember(p.item);
    bindDrag(top);
    try {
      const det = await details(p.item);
      if (queue[0] !== p || current !== 'surprise' || !$('#sheet').hidden) return;
      fillScores($('.scores', top), det, det.vote_average);
      playIn($('.tv', top), trailerKey(det));
    } catch (e) {}
    if (queue.length < 5) fill();
  }
  function bindDrag(c) {
    let sx = 0, sy = 0, dx = 0, dy = 0, on = false, moved = false;
    const st = { yes: $('.stamp.yes', c), no: $('.stamp.no', c), seen: $('.stamp.seen', c) };
    c.onpointerdown = e => { on = true; moved = false; sx = e.clientX; sy = e.clientY; dx = dy = 0; c.setPointerCapture(e.pointerId); c.classList.add('drag'); };
    c.onpointermove = e => {
      if (!on) return;
      dx = e.clientX - sx; dy = e.clientY - sy;
      if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
      c.style.transform = `translate(${dx}px,${dy}px) rotate(${dx / 18}deg)`;
      const up = -dy > Math.abs(dx);
      st.yes.style.opacity = !up && dx > 0 ? Math.min(1, dx / 90) : 0;
      st.no.style.opacity = !up && dx < 0 ? Math.min(1, -dx / 90) : 0;
      st.seen.style.opacity = up ? Math.min(1, -dy / 100) : 0;
    };
    const end = () => {
      if (!on) return;
      on = false; c.classList.remove('drag');
      const up = -dy > Math.abs(dx);
      if (up && dy < -110) return fling('seen');
      if (!up && dx > 100) return fling('yes');
      if (!up && dx < -100) return fling('no');
      c.style.transform = ''; Object.values(st).forEach(s => s.style.opacity = 0);
      if (!moved && queue[0]) openDetails(queue[0].item);
    };
    c.onpointerup = end; c.onpointercancel = end;
  }
  async function fling(dir) {
    const p = queue[0];
    const c = $$('#deck .sc').find(x => x.style.zIndex === '10');
    if (!p || !c) return;
    c.classList.remove('drag');
    $('.stamp.' + dir, c).style.opacity = 1;
    const W = innerWidth * 1.3;
    c.style.transform = dir === 'yes' ? `translate(${W}px,40px) rotate(24deg)` : dir === 'no' ? `translate(${-W}px,40px) rotate(-24deg)` : `translate(0,${-innerHeight}px)`;
    stopTrailer();
    if (dir === 'seen') {
      await sleep(180);
      const r = await rateSheet(p.item);
      if (!r) { c.style.transform = ''; $('.stamp.seen', c).style.opacity = 0; draw(); return; }
      setRating(p.item, r);
      history.push({ p, dir, r });
      toast(`Rated ${rateLabel(r)}`);
    } else {
      dir === 'yes' ? addWatch(p.item) : pass(p.item);
      history.push({ p, dir });
      if (dir === 'yes') toast('Added to your watchlist');
    }
    queue.shift();
    if (history.length > 30) history.shift();
    await sleep(220);
    draw();
  }
  function undo() {
    const h = history.pop();
    if (!h) return toast('Nothing to undo');
    const k = h.p.item.key;
    delete S.watch[k]; delete S.passed[k]; delete S.ratings[k];
    save(true);
    queue.unshift(h.p);
    draw();
  }
  return { view, resume: draw, reset() { queue = []; shown.clear(); history = []; } };
})();
function viewSurprise() { deck.view(); }

/* ---------- Search ---------- */
const search = (() => {
  let q = '', kind = 'all', results = [], tm, tk = 0;
  function view() {
    const v = $('#view');
    v.innerHTML = `<div class="sbar"><label class="field"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input id="q" type="search" placeholder="Search movies & TV shows" autocomplete="off" enterkeyhint="search" value="${esc(q)}"></label>
      <div class="chips">${[['all', 'All'], ['movie', 'Movies'], ['tv', 'TV shows']].map(([k, l]) => `<button class="chip${kind === k ? ' on' : ''}" data-k="${k}">${l}</button>`).join('')}</div></div>
      <div id="res"></div>`;
    const inp = $('#q');
    inp.oninput = () => { q = inp.value; clearTimeout(tm); tm = setTimeout(run, 280); };
    inp.onkeydown = e => { if (e.key === 'Enter') { inp.blur(); clearTimeout(tm); run(); } };
    $('.chips', v).onclick = e => { const b = e.target.closest('.chip'); if (!b) return; kind = b.dataset.k; $$('.chip', v).forEach(c => c.classList.toggle('on', c === b)); run(); };
    run();
  }
  async function run() {
    const res = $('#res');
    if (!res) return;
    const t = ++tk;
    const term = q.trim();
    if (!term) {
      res.innerHTML = `<div class="section-h"><h2>Trending now</h2></div><div class="grid">${Array.from({ length: 9 }, () => '<div class="pc"><div class="ph skel"></div></div>').join('')}</div>`;
      const tr = await trending(1);
      if (t !== tk) return;
      results = tr.filter(i => kind === 'all' || i.type === kind);
      draw('Trending now');
      return;
    }
    res.innerHTML = `<p class="pad muted">Searching…</p>`;
    try {
      const path = kind === 'all' ? '/search/multi' : `/search/${kind}`;
      const pages = await Promise.all([1, 2].map(page => tmdb(path, { query: term, include_adult: false, page })));
      if (t !== tk) return;
      const seen = new Set();
      results = pages.flatMap(r => normList(r, kind === 'all' ? undefined : kind, true)).filter(i => !seen.has(i.key) && seen.add(i.key));
      draw(results.length ? `${results.length} result${results.length > 1 ? 's' : ''}` : '');
    } catch (e) { if (t === tk) res.innerHTML = `<p class="pad muted">Search failed. Check your connection and TMDB key.</p>`; }
  }
  function draw(title) {
    const res = $('#res');
    if (!res) return;
    res.innerHTML = results.length ? `${title ? `<div class="section-h"><h2>${esc(title)}</h2></div>` : ''}<div class="grid">${results.map(i => pcHTML(i)).join('')}</div>`
      : `<div class="empty"><h2>No matches</h2><p>Try another spelling or switch between Movies and TV shows.</p></div>`;
  }
  return { view, rerender: () => draw(q.trim() ? `${results.length} results` : 'Trending now') };
})();
function viewSearch() { search.view(); }

/* ---------- Watchlist ---------- */
let wTab = 'to', wFilter = 0;
function viewWatch() {
  const v = $('#view');
  const to = Object.values(S.watch).sort((a, b) => b.t - a.t);
  let done = Object.values(S.ratings).sort((a, b) => b.t - a.t);
  const total = done.length;
  if (wFilter) done = done.filter(x => x.r === wFilter);
  const row = (x, side) => { remember(x); return `<div class="li card"><button class="open tx" data-k="${esc(x.key)}">${posterImg(x, '62px')}
      <span style="white-space:normal"><h3>${esc(x.title)}</h3><span class="muted">${yrHTML(x)} · ${esc([x.type === 'tv' ? 'TV' : 'Film', ...x.genres.slice(0, 2).map(gName)].join(' · '))}</span></span></button><div class="side">${side}</div></div>`; };
  v.innerHTML = `<div class="seg"><button data-t="to" class="${wTab === 'to' ? 'on' : ''}">To watch · ${to.length}</button><button data-t="done" class="${wTab === 'done' ? 'on' : ''}">Watched · ${total}</button></div>
    ${wTab === 'to'
      ? (to.length ? `<div class="list">${to.map(x => row(x, `<button class="btn sm" data-seen="${esc(x.key)}">${ICON.eye} Seen</button><button class="x" data-rm="${esc(x.key)}" aria-label="Remove ${esc(x.title)}">${ICON.x}</button>`)).join('')}</div>`
        : `<div class="empty"><h2>Nothing saved yet</h2><p>Swipe right in Surprise Me, or tap Watchlist on any title.</p><a class="btn" href="#surprise">Surprise me</a></div>`)
      : `<div class="filt chips"><button class="chip${wFilter ? '' : ' on'}" data-f="0">All</button>${RATES.slice().reverse().map(x => `<button class="chip${wFilter === x.r ? ' on' : ''}" data-f="${x.r}">${x.label}</button>`).join('')}</div>
        ${done.length ? `<div class="list">${done.map(x => row(x, `<button class="rp r${x.r}" data-rate="${esc(x.key)}" aria-label="Change rating, currently ${rateLabel(x.r)}">${rateLabel(x.r)}</button>`)).join('')}</div>`
        : `<div class="empty"><h2>${total ? 'None with that rating' : 'No ratings yet'}</h2><p>Mark titles as seen to rate them Awful to Great. Every rating sharpens your picks.</p></div>`}`}`;
  v.onclick = async e => {
    const t = e.target.closest('[data-t]'), f = e.target.closest('[data-f]'), rm = e.target.closest('[data-rm]'), sn = e.target.closest('[data-seen]'), ra = e.target.closest('[data-rate]');
    if (t) { wTab = t.dataset.t; viewWatch(); }
    else if (f) { wFilter = +f.dataset.f; viewWatch(); }
    else if (rm) { const x = S.watch[rm.dataset.rm]; removeWatch(x); viewWatch(); toast(`Removed ${x.title}`, () => { S.watch[x.key] = x; save(true); viewWatch(); }); }
    else if (sn) { const x = S.watch[sn.dataset.seen]; if (await markSeen(x)) viewWatch(); }
    else if (ra) { const x = S.ratings[ra.dataset.rate]; const r = await rateSheet(x); if (r) { setRating(x, r); viewWatch(); } }
  };
}

/* ---------- Settings ---------- */
const REGIONS = ['US', 'GB', 'CA', 'AU', 'IE', 'NZ', 'DE', 'FR', 'ES', 'IT', 'NL', 'BE', 'SE', 'NO', 'DK', 'FI', 'PL', 'PT', 'IN', 'BR', 'MX', 'AR', 'JP', 'KR', 'ZA', 'AE', 'SG'];
function openSettings() {
  const m = $('#modal');
  const n = Object.keys(S.ratings).length;
  m.innerHTML = `<div class="box card" role="dialog" aria-modal="true" aria-label="Settings"><h2>Settings</h2><p class="sub">${n} rated · ${Object.keys(S.watch).length} on watchlist · saved on this phone only</p>
    <label class="f" for="sk1">TMDB API key or read access token</label><input class="inp" id="sk1" type="password" autocomplete="off" value="${esc(S.keys.tmdb)}">
    <label class="f" for="sk2">OMDb API key (for Rotten Tomatoes scores)</label><input class="inp" id="sk2" type="password" autocomplete="off" value="${esc(S.keys.omdb)}">
    <p class="note" id="skn"></p>
    <label class="f" for="sreg">Your country (for where to watch)</label><select class="inp" id="sreg">${[...new Set([S.region, ...REGIONS])].map(r => `<option${r === S.region ? ' selected' : ''}>${r}</option>`).join('')}</select>
    <label class="f">Show me</label><div class="chips" id="skind">${[['both', 'Movies & TV'], ['movie', 'Movies only'], ['tv', 'TV only']].map(([k, l]) => `<button class="chip${S.kinds === k ? ' on' : ''}" data-k="${k}">${l}</button>`).join('')}</div>
    <div class="stack"><button class="btn" id="ssave">Save</button><button class="btn ghost" id="squiz">Retake taste quiz</button>
    <button class="btn ghost" id="sexp">Export backup</button><label class="btn ghost" for="simp">Import backup</label><input id="simp" type="file" accept="application/json,.json" hidden>
    <button class="btn ghost" id="sreset">Reset everything</button><button class="btn ghost" id="sclose">Close</button></div>
    <p class="attr">Match My Movie uses the TMDB API but is not endorsed or certified by TMDB. Rotten Tomatoes scores via OMDb. Streaming data by JustWatch.<br>Tomatometer = % of critics who gave a positive review (60%+ is Fresh), not an average grade.</p></div>`;
  m.hidden = false;
  let kinds = S.kinds;
  const close = () => { m.hidden = true; m.innerHTML = ''; m.onclick = null; };
  m.onclick = e => { if (e.target === m) close(); };
  $('#skind').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; kinds = b.dataset.k; $$('#skind .chip').forEach(c => c.classList.toggle('on', c === b)); };
  $('#sclose').onclick = close;
  $('#ssave').onclick = async () => {
    const k1 = $('#sk1').value.trim(), k2 = $('#sk2').value.trim();
    $('#skn').textContent = 'Checking keys…';
    const ok1 = await testTMDB(k1), ok2 = k2 ? await testOMDb(k2) : true;
    if (!ok1 || !ok2) { $('#skn').innerHTML = `<span class="bad">${!ok1 ? 'TMDB key was rejected. ' : ''}${!ok2 ? 'OMDb key was rejected.' : ''}</span>`; return; }
    const changed = k1 !== S.keys.tmdb || kinds !== S.kinds || $('#sreg').value !== S.region;
    S.keys = { tmdb: k1, omdb: k2 }; S.region = $('#sreg').value; S.kinds = kinds;
    save(changed); memo.clear(); deck.reset(); close(); route();
  };
  $('#squiz').onclick = () => { close(); S.onboarded = false; obStep = 1; save(); route(); };
  $('#sexp').onclick = () => {
    const blob = new Blob([JSON.stringify({ app: 'matchmymovie', ...S, keys: undefined }, null, 1)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `match-my-movie-backup-${new Date().toLocaleDateString('en-CA')}.json` });
    document.body.appendChild(a); a.click(); a.remove();
  };
  $('#simp').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (j.app !== 'matchmymovie' && j.app !== 'reel') throw 0;
      S = { ...S, ratings: j.ratings || {}, watch: j.watch || {}, passed: j.passed || {}, likedGenres: j.likedGenres || [], onboarded: true };
      save(true); deck.reset(); close(); route(); toast('Backup imported');
    } catch (x) { toast('That file isn’t a Match My Movie backup'); }
  };
  $('#sreset').onclick = async () => {
    close();
    if (await ask('Reset everything?', 'This deletes your ratings, watchlist and keys from this phone.', 'Reset')) {
      try { localStorage.removeItem(LS); localStorage.removeItem(OC); } catch (x) {}
      location.hash = ''; location.reload();
    }
  };
}
$('#gear').onclick = openSettings;
async function testTMDB(k) { if (!k) return false; try { await tmdb('/genre/movie/list', {}, k); return true; } catch (e) { return false; } }
async function testOMDb(k) { try { const j = await (await fetch(`https://www.omdbapi.com/?apikey=${encodeURIComponent(k)}&i=tt0111161`)).json(); return j.Response === 'True'; } catch (e) { return false; } }

/* ---------- Onboarding: keys → genres → rate 10 titles ---------- */
let obStep = S.keys.tmdb ? 1 : 0;
const steps = n => `<div class="steps">${[0, 1, 2].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
function onboarding() {
  document.body.classList.add('ob');
  stopTrailer();
  current = 'ob';
  [obKeys, obGenres, obQuiz][obStep]();
}
function obKeys() {
  $('#view').innerHTML = `<div class="ob"><div class="mark"><span>MATCH</span><i></i><b>MY MOVIE</b></div>${steps(0)}
    <h1>Find your next watch</h1><p>Match My Movie needs two free keys to pull in titles, trailers and review scores. You only do this once, and they stay on this phone.</p>
    <div class="card" style="padding:16px;margin-top:10px">
      <label class="f" for="k1" style="margin-top:0">1 · TMDB key <span class="ok">required</span></label>
      <input class="inp" id="k1" type="password" autocomplete="off" placeholder="API key or read access token" value="${esc(S.keys.tmdb)}">
      <p class="note">Free at <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">themoviedb.org/settings/api</a> after you sign up.</p>
      <label class="f" for="k2">2 · OMDb key <span class="muted">optional, adds Rotten Tomatoes scores</span></label>
      <input class="inp" id="k2" type="password" autocomplete="off" placeholder="8-character key" value="${esc(S.keys.omdb)}">
      <p class="note">Free at <a href="https://www.omdbapi.com/apikey.aspx" target="_blank" rel="noopener">omdbapi.com/apikey.aspx</a>; check your email to activate it.</p>
      <p class="note" id="kn"></p></div>
    <div class="foot"><span></span><button class="btn" id="kgo">Continue</button></div></div>`;
  $('#kgo').onclick = async () => {
    const k1 = $('#k1').value.trim(), k2 = $('#k2').value.trim(), n = $('#kn');
    n.textContent = 'Checking…';
    if (!await testTMDB(k1)) { n.innerHTML = '<span class="bad">That TMDB key didn’t work. Paste the API key (32 characters) or the long read access token.</span>'; return; }
    if (k2 && !await testOMDb(k2)) { n.innerHTML = '<span class="bad">That OMDb key didn’t work. Did you click the activation link in the email? You can also leave it blank for now.</span>'; return; }
    S.keys = { tmdb: k1, omdb: k2 }; save();
    obStep = 1; onboarding();
  };
}
function obGenres() {
  const sel = new Set(S.likedGenres);
  $('#view').innerHTML = `<div class="ob"><div class="mark"><span>MATCH</span><i></i><b>MY MOVIE</b></div>${steps(1)}
    <h1>What do you love?</h1><p>Pick at least three genres. Your ratings will take over from here.</p>
    <div class="chips" id="gch">${GENRES.map(g => `<button class="chip${sel.has(g[0]) ? ' on' : ''}" data-g="${g[0]}" aria-pressed="${sel.has(g[0])}">${g[1]}</button>`).join('')}</div>
    <label class="f">Show me</label><div class="chips" id="okind">${[['both', 'Movies & TV'], ['movie', 'Movies only'], ['tv', 'TV only']].map(([k, l]) => `<button class="chip${S.kinds === k ? ' on' : ''}" data-k="${k}">${l}</button>`).join('')}</div>
    <div class="foot"><button class="btn ghost sm" id="gback">Back</button><button class="btn" id="ggo" ${sel.size < 3 ? 'disabled' : ''}>Next</button></div></div>`;
  $('#gch').onclick = e => {
    const b = e.target.closest('.chip'); if (!b) return;
    const g = b.dataset.g; sel.has(g) ? sel.delete(g) : sel.add(g);
    b.classList.toggle('on', sel.has(g)); b.setAttribute('aria-pressed', sel.has(g));
    $('#ggo').disabled = sel.size < 3;
  };
  $('#okind').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; S.kinds = b.dataset.k; $$('#okind .chip').forEach(c => c.classList.toggle('on', c === b)); };
  $('#gback').onclick = () => { obStep = 0; onboarding(); };
  $('#ggo').onclick = () => { S.likedGenres = [...sel]; save(true); obStep = 2; onboarding(); };
}
async function obQuiz() {
  const v = $('#view');
  v.innerHTML = `<div class="ob"><div class="mark"><span>MATCH</span><i></i><b>MY MOVIE</b></div>${steps(2)}<h1>Rate what you’ve seen</h1><p class="muted">Finding well-known titles in your genres…</p></div>`;
  const lists = [];
  for (const g of S.likedGenres) for (const t of ['movie', 'tv']) if (kindOK({ type: t })) lists.push(discover(t, g, { sort_by: 'vote_count.desc', 'vote_count.gte': 1000 }));
  const got = (await Promise.all(lists));
  const seen = new Set(), items = [];
  for (let i = 0; items.length < 40 && i < 20; i++) for (const l of got) { const it = l[i]; if (it && !seen.has(it.key) && !S.ratings[it.key]) { seen.add(it.key); items.push(it); } }
  let idx = 0, rated = 0;
  const finish = () => { S.onboarded = true; save(true); deck.reset(); location.hash = '#home'; route(); };
  const draw = () => {
    const it = items[idx];
    if (!it || rated >= 10) return finish();
    v.innerHTML = `<div class="ob"><div class="mark"><span>MATCH</span><i></i><b>MY MOVIE</b></div>${steps(2)}
      <h1>Rate what you’ve seen</h1><p class="muted">${rated} of 10 rated · skip anything you haven’t watched</p>
      <div class="qz card">${posterImg(it, '220px')}<h2 class="${titleCls(it.title)}">${esc(it.title)}</h2><div class="muted small">${yrHTML(it)} · ${it.type === 'tv' ? 'TV series' : 'Film'}</div>
      <div class="rates">${RATES.map(x => `<button class="rate" data-r="${x.r}"><span class="dot r${x.r}">${x.r}</span>${x.label}</button>`).join('')}</div>
      <button class="skip" data-r="0">Haven’t seen it</button></div>
      <div class="foot"><button class="btn ghost sm" id="qback">Back</button><button class="btn ${rated >= 3 ? '' : 'ghost'} sm" id="qdone">${rated >= 3 ? 'Done' : 'Skip quiz'}</button></div></div>`;
    $('.qz', v).onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return; const r = +b.dataset.r; if (r) { setRating(it, r); rated++; } idx++; draw(); };
    $('#qback').onclick = () => { obStep = 1; onboarding(); };
    $('#qdone').onclick = finish;
  };
  if (!items.length) { v.querySelector('p').textContent = 'Couldn’t load titles. You can skip this and rate as you go.'; v.querySelector('.ob').insertAdjacentHTML('beforeend', '<div class="foot"><span></span><button class="btn" id="qdone">Continue</button></div>'); $('#qdone').onclick = finish; return; }
  draw();
}

/* ---------- iOS install hint + service worker ---------- */
function isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
function standalone() { return navigator.standalone || matchMedia('(display-mode: standalone)').matches; }
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

route();
}
