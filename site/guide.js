// 案内役「AIおぐおぐ」。画面の右下にいて、
//   1) はじめて来た人に、3つの入口（30秒の案内・区民税の使いみち・ことばでさがす）を出す
//   2) 迷っているようす（しばらく止まる・上下に行ったり来たり・ページを次々に移る・さがしても見つからない…）のとき、まれにひとこと声をかける
//   3) スクロールやマウスの動きに合わせてポーズを変える
//   4) となりで話す（はじめからオン）: マウスを乗せた欄（スマホでは、さわった欄・画面の真ん中に来た欄）のことを話す。
//      欄のデータからの説明は app.js の describeEl を setDescriber() で受け取る
//   迷っているかどうかの見分けは、このブラウザの中だけで行い、どこにも送らない。保存するのは設定だけ（localStorage）
//   セリフは guide-words.js にある前もって書いた文だけを使う
import { TALK_VARY, NAME, AUTHOR, AUTHOR_KANA, OPENER, OPENER_CHOICES, OPENER_SELF, BYE_SELF, WELCOME_BACK, MENU, MENU_ITEMS, SWITCHES, TUCK, TOURS, TOUR_BTN, TOUR_DONE, TALK_ASK, LEAVE_PAGE, HERE, NEDAN, FIND, HINTS, HINT_OK, TALK_UI, TALK_AREA, PAGE_LINE, POSE } from './guide-words.js';

const IDLE_MS = 20000, REST_MS = 45000, HINT_GAP = 40000, HINT_MAX = 3;
const fine = matchMedia('(hover: hover) and (pointer: fine)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const store = k => { try { return window[k]; } catch { return null; } };
const load = (s, key) => { try { return JSON.parse(s?.getItem(key)) || {}; } catch { return {}; } };
const keep = (s, key, v) => { try { s?.setItem(key, JSON.stringify(v)); } catch { /* 保存できなくても動く */ } };
const LS = store('localStorage'), SS = store('sessionStorage');
// 「となりで話す」をはじめからオンにした版（og-guide2）。前の版で入口を見た人は、入口をもう出さない
const pref = { met: !!load(LS, 'og-guide').met, talk: true, hints: true, tuck: false, ...load(LS, 'og-guide2') };
const sess = { hints: 0, used: {}, ...load(SS, 'og-guide') };
const savePref = () => keep(LS, 'og-guide2', pref), saveSess = () => keep(SS, 'og-guide', sess);
const fromLine = new URLSearchParams(location.search).get('from') === 'line';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => Date.now();
const call = (v, c) => (typeof v === 'function' ? v(c) : v);

let ctx = null;            // いま見ているページのようす（app.js の route() から）
let mode = null;           // 吹き出しの種類: opener | menu | tour | hint | talk | line
let tour = null;           // { steps, i, single }
let pending = null;        // ページを移ったあとにすること
let root, bubble, me, img, tab, shade, hole, ring;
let typeTimer, hideTimer, poseTimer, talkTimer, centerTimer;
let describe = null;       // 欄のデータからの説明（app.js から）
/** fn(要素) → { el, pose, title, text } または null */
export function setDescriber(fn) { describe = fn; }
const T = { site: now(), page: now(), act: now(), hint: 0, quiet: 0, openY: 0 };
const page = { hinted: false, bottom: false, depth: 0 };
const hops = [];
let resting = false, nearOn = false, curPose = '', talkEl = null, talkLast = '', dwell = null, centerEl = null;
const said = new Map();   // 欄ごとに、どこまで話したか（同じ欄にもう一度ふれると、次の話をする）

// ================= 見た目 =================
function mount() {
  root = document.createElement('aside');
  root.className = 'og';
  root.setAttribute('aria-label', `案内役 ${NAME}`);
  root.innerHTML = `
    <div class="og-bubble" hidden>
      <button type="button" class="og-x" aria-label="閉じる">×</button>
      <p class="og-title"></p>
      <p class="og-text"><span class="og-typed" aria-hidden="true"></span><span class="og-full" aria-hidden="true"></span></p>
      <p class="og-live sr" aria-live="polite"></p>
      <div class="og-acts"></div>
      <p class="og-foot"></p>
    </div>
    <button type="button" class="og-me" aria-expanded="false" aria-label="${esc(NAME)}（押すと案内のメニュー）">
      <img src="chara/${POSE.base}.webp" alt="" width="315" height="480" decoding="async">
      <span class="og-tag" aria-hidden="true">${esc(NAME)}</span>
    </button>
    <button type="button" class="og-tab" hidden><img src="chara/smile.webp" alt="" width="315" height="480"><span>${esc(NAME)}</span></button>`;
  document.body.append(root);
  bubble = root.querySelector('.og-bubble'); me = root.querySelector('.og-me'); img = me.querySelector('img'); tab = root.querySelector('.og-tab');
  shade = document.createElement('div');
  shade.className = 'og-shade';
  shade.hidden = true;
  shade.innerHTML = `<svg width="100%" height="100%" aria-hidden="true"><defs><mask id="og-holes"><rect width="100%" height="100%" fill="white"/><rect class="og-hole" rx="16" fill="black"/></mask></defs><rect class="og-shade-fill" width="100%" height="100%" mask="url(#og-holes)"/></svg><span class="og-ring"></span>`;
  document.body.append(shade);
  hole = shade.querySelector('.og-hole'); ring = shade.querySelector('.og-ring');
  document.querySelectorAll('[data-author]').forEach(el => { el.textContent = `${AUTHOR}（${AUTHOR_KANA}）`; });
  me.addEventListener('click', () => (mode && mode !== 'talk' && mode !== 'line' ? (tour ? endTour(false) : hush()) : openMenu()));
  tab.addEventListener('click', () => { pref.tuck = false; savePref(); applyTuck(); openMenu(); });
  root.querySelector('.og-x').addEventListener('click', () => (tour ? endTour(false) : hush()));
  bubble.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) run(b.dataset.act); });
  applyTuck();
  for (const p of ['wave', 'smile', 'think', 'go', 'thumbsup', 'stareyes', 'wink-point']) new Image().src = `chara/${p}.webp`;
}
const applyTuck = () => { root.dataset.state = pref.tuck ? 'tuck' : ''; me.hidden = pref.tuck; tab.hidden = !pref.tuck; if (pref.tuck) hush(); };

function setPose(p) {
  if (!img || !p || p === curPose) return;
  curPose = p;
  img.src = `chara/${p}.webp`;
  if (!calm.matches) { me.classList.remove('pop'); void me.offsetWidth; me.classList.add('pop'); }
}
const basePose = () => (resting ? POSE.rest : POSE.base);
function flash(p, ms = 1800) {
  if (mode && mode !== 'talk' && mode !== 'line') return;   // 話しているあいだは、そのセリフのポーズのまま
  setPose(p);
  clearTimeout(poseTimer);
  poseTimer = setTimeout(() => { if (!mode) setPose(basePose()); }, ms);
}

// 文字を少しずつ出す（動きを減らす設定なら、いちどに出す）。吹き出しの大きさは全文で先に決めておく
function typeOut(text, step = 2) {
  const typed = bubble.querySelector('.og-typed');
  bubble.querySelector('.og-full').textContent = text;
  clearInterval(typeTimer);
  if (calm.matches || !text) { typed.textContent = text; me.classList.remove('talking'); return; }
  let n = 0;
  typed.textContent = '';
  me.classList.add('talking');
  typeTimer = setInterval(() => {
    n += step;
    typed.textContent = text.slice(0, n);
    if (n >= text.length) { clearInterval(typeTimer); me.classList.remove('talking'); }
  }, 30);
}

/** 吹き出しで話す。acts は [{act, label, primary?, pressed?, note?}] */
function speak({ pose, title = '', text = '', acts = [], kind = 'line', ttl = 0, foot = '' }) {
  if (pref.tuck && kind !== 'menu' && kind !== 'tour') return;
  mode = kind;
  clearTimeout(hideTimer);
  bubble.hidden = false;
  bubble.className = `og-bubble k-${kind}`;
  root.classList.add('open');
  me.setAttribute('aria-expanded', 'true');
  setPose(pose || POSE.base);
  const t = bubble.querySelector('.og-title');
  t.textContent = title;
  t.hidden = !title;
  typeOut(text, kind === 'talk' ? 5 : 2);
  bubble.querySelector('.og-text').hidden = !text;
  // 「となりで話す」のひとことは、読み上げで次々に流れないよう、読み上げの対象にしない
  bubble.querySelector('.og-live').textContent = kind === 'talk' ? '' : [title, text].filter(Boolean).join('。');
  bubble.querySelector('.og-acts').innerHTML = acts.map(a => a.pressed != null
    ? `<button type="button" class="og-sw" data-act="${a.act}" aria-pressed="${a.pressed}"><span><b>${esc(a.label)}</b>${a.note ? `<small>${esc(a.note)}</small>` : ''}</span><i aria-hidden="true">${a.pressed ? 'オン' : 'オフ'}</i></button>`
    : `<button type="button" class="og-b${a.primary ? ' pri' : ''}${a.small ? ' sm' : ''}" data-act="${a.act}">${esc(a.label)}</button>`).join('');
  const f = bubble.querySelector('.og-foot');
  f.innerHTML = foot;
  f.hidden = !foot;
  if (ttl) hideTimer = setTimeout(() => { if (mode === kind) hush(); }, ttl);
}
function hush() {
  if (!bubble) return;
  mode = null;
  clearTimeout(hideTimer); clearInterval(typeTimer);
  me.classList.remove('talking');
  bubble.hidden = true;
  root.classList.remove('open');
  me.setAttribute('aria-expanded', 'false');
  setPose(basePose());
}
const focusFirst = () => bubble.querySelector('.og-acts button')?.focus({ preventScroll: true });

// ================= 3つの入口・メニュー =================
function openOpener() {
  pref.met = true; savePref();
  T.openY = scrollY;
  const o = OPENER({ ...ctx, fromLine });
  speak({ ...o, kind: 'opener', acts: [...OPENER_CHOICES.map((c, k) => ({ ...c, primary: k === 0 })), { act: 'self', label: OPENER_SELF, small: true }], foot: credit() });
}
const credit = () => `${esc(AUTHOR)}（${esc(AUTHOR_KANA)}）が個人で作っている非公式サイトです。<a href="${esc(ctx.base)}about?jump=guide">くわしく</a>`;
function openMenu() {
  const sw = Object.entries(SWITCHES).map(([k, s]) => ({ act: k, label: s.label, note: s.note, pressed: !!pref[k] }));
  speak({ ...MENU, kind: 'menu', acts: [...MENU_ITEMS.map(m => ({ ...m })), ...sw, { act: 'tuck', label: TUCK, small: true }], foot: credit() });
}

function run(act) {
  if (act === 'tour') return startTour();
  if (act === 'nedan') return goNedan();
  if (act === 'find') return goFind();
  if (act === 'opener') return openOpener();
  if (act === 'self') { speak({ ...BYE_SELF, kind: 'line', ttl: 4000 }); return; }
  if (act === 'ok') return hush();
  if (act === 'talk' || act === 'hints') { pref[act] = !pref[act]; savePref(); openMenu(); bubble.querySelector(`[data-act="${act}"]`)?.focus({ preventScroll: true }); return; }
  if (act === 'tuck') { pref.tuck = true; savePref(); applyTuck(); tab.focus({ preventScroll: true }); return; }
  if (act === 'talkyes') { pref.talk = true; savePref(); speak({ ...TALK_ASK.ok, kind: 'line', ttl: 4000 }); return; }
  if (act === 'next') return step(tour.i + 1, 1);
  if (act === 'back') return step(tour.i - 1, -1);
  if (act === 'end') return endTour(false);
  if (act === 'last') return endTour(true);
  if (act.startsWith('spot:')) return spotOne(act.slice(5), HERE);
}

function goNedan() {
  const show = () => spotOne('#nedan .calc', NEDAN, () => fine.matches && document.getElementById('tax')?.focus({ preventScroll: true }));
  if (ctx.page === 'home' && document.getElementById('nedan')) return show();
  pending = show;
  location.hash = ctx.planHome;
}
function goFind() {
  const sel = ['#findForm', '#heroSearch', '#topSearch', '#skForm'].find(s => visible(document.querySelector(s)));
  const show = s => spotOne(s, FIND, () => fine.matches && document.querySelector(`${s} input`)?.focus({ preventScroll: true }));
  if (sel) return show(sel);
  pending = () => show('#findForm');
  location.hash = `${ctx.base}find`;
}

// ================= 明るく抜いて案内する =================
function visible(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
}
const findSpot = sel => [...document.querySelectorAll(sel)].find(visible);
const tourKey = c => (c.page === 'home' ? (c.lens === 'cmp' ? 'homeCmp' : 'homePlan') : c.page === 'seika' && c.sub ? 'other' : TOURS[c.page] ? c.page : 'other');

function startTour() {
  const steps = TOURS[tourKey(ctx)](ctx).filter(s => findSpot(s.spot));
  if (!steps.length) return speak({ ...TOUR_DONE, kind: 'line', ttl: 4000 });
  tour = { steps, i: 0, single: false };
  step(0, 1);
}
function spotOne(sel, line, after) {
  if (!findSpot(sel)) return speak({ ...line, kind: 'line', ttl: 6000 });
  tour = { steps: [{ spot: sel, ...line }], i: 0, single: true };
  step(0, 1);
  after?.();
}
function step(i, dir) {
  if (!tour) return;
  let el = null;
  while (i >= 0 && i < tour.steps.length && !(el = findSpot(tour.steps[i].spot))) i += dir;
  if (!el) return endTour(dir > 0);
  tour.i = i;
  tour.el = el;
  const s = tour.steps[i], n = tour.steps.length, last = i === n - 1;
  const acts = tour.single ? [{ act: 'end', label: 'わかった', primary: true }]
    : [{ act: last ? 'last' : 'next', label: last ? TOUR_BTN.last : TOUR_BTN.next, primary: true }, ...(i > 0 ? [{ act: 'back', label: TOUR_BTN.back }] : []), ...(last ? [] : [{ act: 'end', label: TOUR_BTN.end, small: true }])];
  speak({ pose: s.pose, title: tour.single ? s.title || '' : `${i + 1}/${n}　${s.title}`, text: s.text, acts, kind: 'tour' });
  shade.hidden = false;
  shade.classList.toggle('soft', tour.single);
  bringIntoView(el);
  place();
  [60, 400, 800].forEach(ms => setTimeout(place, ms));
  if (!tour.single) focusFirst();
}
// 案内しているところを、上の見出しと下の吹き出しのあいだに入るようにスクロールする
function bringIntoView(el) {
  if (el.closest('.site-header')) return;
  const head = document.querySelector('.site-header')?.offsetHeight || 0;
  const cover = innerWidth <= 640 ? bubble.offsetHeight + 24 : 0;
  const r = el.getBoundingClientRect(), room = innerHeight - head - cover - 24;
  if (r.top >= head + 8 && r.bottom <= innerHeight - cover - 8) return;
  const top = r.top + scrollY - head - (r.height < room ? Math.max(12, (room - r.height) / 2) : 12);
  T.quiet = now() + 1500;
  window.scrollTo({ top: Math.max(0, top), behavior: calm.matches ? 'instant' : 'smooth' });
}
function place() {
  if (!tour?.el || shade.hidden) return;
  const r = tour.el.getBoundingClientRect(), pad = 8;
  const x = Math.max(4, r.left - pad), y = Math.max(4, r.top - pad);
  const w = Math.min(innerWidth - 4, r.right + pad) - x, h = Math.min(innerHeight - 4, r.bottom + pad) - y;
  for (const [k, v] of Object.entries({ x, y, width: Math.max(0, w), height: Math.max(0, h) })) hole.setAttribute(k, v);
  Object.assign(ring.style, { left: `${x}px`, top: `${y}px`, width: `${Math.max(0, w)}px`, height: `${Math.max(0, h)}px` });
}
function endTour(done, silent = false) {
  if (!tour) return;
  const single = tour.single;
  tour = null;
  shade.hidden = true;
  if (silent) return;
  if (single) return hush();
  if (!done) return hush();
  if (fine.matches && !pref.talk && !sess.used.talkAsk) {
    sess.used.talkAsk = 1; saveSess();
    return speak({ pose: TALK_ASK.pose, text: TALK_ASK.text, kind: 'hint', acts: [{ act: 'talkyes', label: TALK_ASK.yes, primary: true }, { act: 'ok', label: TALK_ASK.no }] });
  }
  speak({ ...TOUR_DONE, kind: 'line', ttl: 5000 });
}

// ================= 迷っているようすのとき =================
function hint(kind, { force = false } = {}) {
  if (!ctx || !pref.hints || pref.tuck || tour) return;
  if (mode && mode !== 'talk' && mode !== 'line') return;
  if (sess.hints >= HINT_MAX || kind !== 'idle' && sess.used[kind]) return;
  if (!force && (page.hinted || now() - T.hint < HINT_GAP)) return;
  const raw = kind === 'idle' ? HINTS.idle[tourKey(ctx)] || HINTS.idle.other : call(HINTS[kind], ctx);
  if (!raw) return;
  const h = call(raw, ctx);
  sess.hints++; if (kind !== 'idle') sess.used[kind] = 1; saveSess();
  page.hinted = true; T.hint = now();
  speak({ pose: h.pose, text: h.text, kind: 'hint', ttl: kind === 'leave' ? 8000 : 15000,
    acts: [...h.acts.map(([act, label], k) => ({ act, label, primary: k === 0 })), ...(kind === 'leave' ? [] : [{ act: 'ok', label: HINT_OK }])] });
}

function tick() {
  if (!ctx) return;
  const idle = now() - T.act;
  if (idle > IDLE_MS && now() - T.page > IDLE_MS && !page.bottom) hint('idle');
  if (idle > REST_MS && !resting && !mode) { resting = true; setPose(POSE.rest); }
  if (dwell && now() - dwell.t > 5000 && !pref.talk) { dwell = null; hint('dwell'); }
}
function active() {
  T.act = now();
  if (resting) { resting = false; if (!mode) setPose(POSE.base); }
}

let lastY = 0, lastT = 0, dir = 0, legFrom = 0, flips = [];
function onScroll() {
  active();
  if (tour) place();
  const y = scrollY, t = now(), dy = y - lastY;
  page.depth = Math.max(page.depth, y);
  if (mode === 'opener' && Math.abs(y - T.openY) > 700) { hush(); flash('thumbsup', 1200); }   // 入口を出したまま読み進めたら、じゃましないようにしまう
  if (t < T.quiet) { lastY = legFrom = y; lastT = t; return; }   // こちらで動かしたスクロールは数えない
  // 上下の行ったり来たり：120px 以上動いたあとの向きの入れかわりが、10秒に4回
  const d = Math.sign(dy);
  if (d && d !== dir) { if (Math.abs(lastY - legFrom) >= 120) flips.push(t); legFrom = lastY; dir = d; }
  flips = flips.filter(x => t - x < 10000);
  if (flips.length >= 4) { flips = []; hint('yoyo'); }
  clearTimeout(centerTimer);
  centerTimer = setTimeout(talkCenter, 450);
  // 速いスクロールは走るポーズ、いちばん下まで来たらほっとするポーズ
  const v = Math.abs(dy) / Math.max(16, t - lastT) * 1000;
  if (v > 2500) flash(POSE.run, 700);
  if (!page.bottom && innerHeight + y >= document.documentElement.scrollHeight - 60 && t - T.page > 1500) { page.bottom = true; flash(POSE.bottom, 2500); }
  lastY = y; lastT = t;
}

let moveAt = 0;
function onMove(e) {
  active();
  const t = now();
  if (t - moveAt < 60 || !img) return;
  moveAt = t;
  const r = img.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  if (!pref.tuck && !calm.matches) root.style.setProperty('--lean', `${Math.max(-5, Math.min(5, (e.clientX - cx) / innerWidth * 12)).toFixed(2)}deg`);
  const near = Math.hypot(e.clientX - cx, e.clientY - cy) < 170;
  if (near !== nearOn) { nearOn = near; if (!mode) setPose(near ? POSE.near : basePose()); }
  // 図の上で、押さずに止まっている
  const chart = e.target.closest?.('.town, .treemap, .waffle, [data-tip]');
  if (!chart) dwell = null;
  else if (!dwell || dwell.el !== chart) dwell = { el: chart, t };
}

// 「となりで話す」：ふれた欄のことを話す。部品のしるし → 欄のデータ → 広い場所 の順に探す
function resolve(target) {
  for (const [sel, pose, text] of TALK_UI) { const el = target.closest?.(sel); if (el) return { el, pose, text }; }
  const d = describe?.(target);
  if (d?.lines?.length) return d;
  for (const [sel, pose, text] of TALK_AREA) { const el = target.closest?.(sel); if (el) return { el, pose, text }; }
  return null;
}
// 言い回しの札（\uE000〜\uE001）を、候補から順番に選んだ言葉にかえる。話すときにだけ選ぶので、同じ言い方が続かない
const cursor = {};
function vary(text) {
  return text.replace(/\uE000([^\uE001]*)\uE001/g, (_, body) => {
    const [k, ...args] = body.split('\uE002'), list = TALK_VARY[k] || [''];
    const c = cursor[k] = ((cursor[k] ?? Math.floor(Math.random() * list.length)) + 1) % list.length;
    return list[c].replace(/\$(\d?)/g, (x, n) => args[(Number(n) || 1) - 1] ?? '');
  });
}
function talkAbout(target, wait) {
  if (!pref.talk || pref.tuck || !ctx || !target?.closest) return;
  if (mode && mode !== 'talk' && mode !== 'line') return;
  if (target.closest('.og, .og-shade')) return;
  const hit = resolve(target);
  if (!hit) { talkEl = null; clearTimeout(talkTimer); return; }   // 何もないところでは、いまのひとことをそのまま残す
  if (hit.el === talkEl) return;
  talkEl = hit.el;
  clearTimeout(talkTimer);
  talkTimer = setTimeout(() => {
    if (talkEl !== hit.el) return;
    const lines = hit.lines || [hit.text], base = `${hit.title || ''}|${lines[0]}`;
    const k = said.has(base) ? (said.get(base) + 1) % lines.length : 0, key = `${base}#${k}`;
    if (key === talkLast && mode === 'talk') return;
    talkLast = key;
    said.set(base, k);
    speak({ pose: hit.pose, title: hit.title || '', text: vary(lines[k]), kind: 'talk', ttl: 6000 });
  }, wait);
}
// スマホ: スクロールが止まったら、画面の真ん中あたりの欄のことを話す（同じ欄では話さない）
function talkCenter() {
  if (fine.matches || !pref.talk || tour) return;
  const el = document.elementFromPoint(innerWidth / 2, innerHeight * 0.4);
  if (!el || el === centerEl) return;
  centerEl = el;
  talkAbout(el, 0);
}

// ================= ページを移ったとき（app.js から呼ぶ） =================
/** c: { page, sub, fy, wareki, lens, live, settled, hasActual, base, planHome, firstSettled, lastSettled, perCap } */
export function guidePage(c) {
  const first = !ctx;
  ctx = c;
  if (first) { mount(); wire(); }
  // 次々にページを移っている（3ページを15秒以内に、どれもほとんどスクロールせずに）
  if (!first) { hops.push({ t: now(), depth: page.depth }); while (hops.length && now() - hops[0].t > 15000) hops.shift(); }
  Object.assign(page, { hinted: false, bottom: false, depth: 0 });
  T.page = now(); T.quiet = now() + 900;
  flips = []; dwell = null; talkEl = null; centerEl = null; talkLast = ''; said.clear();
  if (tour) endTour(false, true);
  if (mode) hush();
  if (pending) { const p = pending; pending = null; setTimeout(p, 450); return; }
  if (first) {
    if (!pref.met) setTimeout(() => { if (!mode && !tour) openOpener(); }, 1200);
    else if (!sess.used.welcome) { sess.used.welcome = 1; saveSess(); setTimeout(() => { if (!mode) speak({ ...WELCOME_BACK, kind: 'line', ttl: 4500 }); }, 900); }
    return;
  }
  if (hops.length >= 3 && hops.slice(-3).every(h => h.depth < 600)) { hops.length = 0; return hint('hop', { force: true }); }
  if (pref.talk) { const key = c.page === 'home' ? (c.lens === 'cmp' ? 'homeCmp' : 'homePlan') : c.page; const l = call(PAGE_LINE[key], c); if (l) setTimeout(() => { if (!mode) speak({ ...l, kind: 'line', ttl: 4500 }); }, 500); }
  if (c.page === 'find') setTimeout(checkEmpty, 900);
}
function checkEmpty() {
  if (ctx?.page === 'find' && visible(document.querySelector('#app .empty'))) hint('empty', { force: true });
}

function wire() {
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', () => place(), { passive: true });
  document.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerover', e => fine.matches && talkAbout(e.target, 220), { passive: true });
  document.addEventListener('focusin', e => { if (e.target.matches?.(':focus-visible')) talkAbout(e.target, 150); });
  // スマホ: リンクやボタンでない欄をさわったら、その欄のことを話す
  document.addEventListener('click', e => { if (!fine.matches && !e.target.closest?.('a, button, input, select, summary, label, .og')) { talkEl = null; talkAbout(e.target, 0); } });
  // 1か所だけの案内は、ページをさわりはじめたら役目を終えたので閉じる
  document.addEventListener('pointerdown', e => {
    active(); dwell = null;
    if (tour?.single && !e.target.closest('.og')) endTour(false);
  }, { passive: true });
  document.addEventListener('keydown', e => {
    active();
    if (e.key === 'Escape' && (tour || mode)) { tour ? endTour(false) : hush(); me.focus({ preventScroll: true }); }
    else if (tour?.single && !e.target.closest?.('.og')) endTour(false);
  });
  document.addEventListener('touchstart', active, { passive: true });
  document.addEventListener('click', e => {
    const a = e.target.closest?.('a[href^="#/"]');
    if (a && !a.closest('.og')) { if (tour && !tour.single) { endTour(false, true); speak({ ...LEAVE_PAGE, kind: 'line', ttl: 1500 }); } else flash(POSE.go, 900); }
  });
  let typing;
  document.addEventListener('input', e => { if (e.target.id === 'fq') { clearTimeout(typing); typing = setTimeout(checkEmpty, 1500); } });
  // 画面の上の外へマウスが出た（ページを閉じようとしているかもしれない）
  document.addEventListener('mouseout', e => { if (!e.relatedTarget && fine.matches && e.clientY <= 0 && now() - T.site > 8000) hint('leave', { force: true }); });
  setInterval(tick, 1000);
}
