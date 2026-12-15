// せたがや 予算・決算まる見え — 画面の組み立て
//   見方（レンズ）は2つ。「予算で見る」＝年度はじめの計画そのもの、「決算で見る」＝実際の額と、計画とのちがい。
//   決算のある年度（令和5〜7年度）はどちらでも見られ、進行中の年度（令和8年度）は予算だけ。
//   URL は #/<年度>/[yosan/]<ページ>。決算のある年度は、yosan を付けると予算、付けないと決算
import { esc, num, yen, yenParts, yenLong, signed, pct, delta, wareki, initTips, resetResponsive, lineChart, stackedCols, spark, bullet, journey, treemap, flow, town } from './lib.js';
import { KAN_EXP, KAN_REV, SETSU, NATURE, SCENE, ACCOUNT_NOTE, SEARCH_HINTS, OFFICIAL, REORG, PROGRAM_KIND, TERMS, TERMS_REV, GRADE, SEIKA_PLAN } from './words.js';
import { guidePage, setDescriber } from './guide.js';
import { NAME as GUIDE_NAME, AUTHOR, AUTHOR_KANA, LIFE_SCENE, LIFE_KAN, LIFE_REV, LIFE_ACCT, LIFE_FUND, FUND_FROM, LIFE_KIND, TALK_TIP, TALK_KPI } from './guide-words.js';

const app = document.getElementById('app');
const IDX = await fetch('data/index.json').then(r => r.json());
const M = IDX.meta, HY = M.histYears, YEARS = M.years, SETTLED = new Set(M.settled);
const DEFAULT_YEAR = Math.max(...M.settled);
const ACC = Object.fromEntries(IDX.accounts.map(a => [a.id, a]));
const ACC_SHORT = { 1: '一般会計', 21: '国民健康保険', 26: '後期高齢者医療', 41: '介護保険', 52: '学校給食費' };
const PDF = 'https://www.city.setagaya.lg.jp/documents/31209/r8tousyoyosanallpage.pdf';
const SRC = {
  yosansho: 'https://www.city.setagaya.lg.jp/02022/31209.html',
  board: 'https://www.city.setagaya.lg.jp/02022/6208.html',
  kboard: 'https://www.city.setagaya.lg.jp/02022/6214.html',
  gaiyo: 'https://www.city.setagaya.lg.jp/02022/6187.html',
  kessan: 'https://www.city.setagaya.lg.jp/02022/6209.html',
  kessansho: 'https://www.city.setagaya.lg.jp/02003/6217.html',
  seika: 'https://www.city.setagaya.lg.jp/02022/6223.html',
  hyoka: 'https://www.city.setagaya.lg.jp/02005/27783.html',
  jinko: 'https://www.city.setagaya.lg.jp/01110/5370.html',
  oshirase: 'https://www.city.setagaya.lg.jp/kuhou/oshirase20260415/p02-03.html',
};
// 元データのファイルそのもの（区のオープンデータ）
const CSV = {
  kexp: 'https://www.city.setagaya.lg.jp/documents/6214/ippankaikkeisaisyutu.csv',
  krev: 'https://www.city.setagaya.lg.jp/documents/6214/ippankaikeisainyuu.csv',
  bexp: 'https://www.city.setagaya.lg.jp/documents/6208/ippansaisyutu.csv',
  brev: 'https://www.city.setagaya.lg.jp/documents/6208/ippansainyu.csv',
  kikin: 'https://www.city.setagaya.lg.jp/documents/6214/kikin.csv',
  nature: 'https://www.city.setagaya.lg.jp/documents/6214/saisyutuseisitu.csv',
};

// 款の色は款に固定（順位で塗り替えない）。小さい5つの款はグレーにまとめ、名前を必ず添える
const KAN_COLOR = { '民生費': 'var(--c1)', '職員費': 'var(--c2)', '総務費': 'var(--c3)', '教育費': 'var(--c4)', '土木費': 'var(--c5)', '環境費': 'var(--c6)', '衛生費': 'var(--c7)' };
const OTHER = 'var(--c-other)', SEQ = 'var(--seq)', REV_G = 'var(--rev-g)', REV_S = 'var(--rev-s)', INK = 'var(--ink)', PLAN = 'var(--bud1)';
const sum = (rows, f) => rows.reduce((s, r) => s + (f(r) || 0), 0);

// ================= 年度ごとのデータ =================
let Y = null;                         // いま表示している年度
const cache = new Map();
const F_EXP = ['b', 's', 'c', 'f', 'g', 'x', 'w', 'u', 'p'], F_REV = ['b', 's2', 'c', 'g', 't', 'x', 'l', 'w', 'p'];
function buildTree(rows, side) {
  const hist = IDX.hist[side], F = side === 'exp' ? F_EXP : F_REV;
  const mk = (level, code, name, parent, h) => { const n = { side, level, code, name, parent, h, kids: new Map(), rows: [] }; for (const f of F) n[f] = 0; return n; };
  const roots = {};
  for (const r of rows) {
    const A = ACC[r.a];
    const acc = roots[r.a] ??= mk('acct', r.a, A.name, null, side === 'exp' ? { b: A.eb, x: A.ex, g: A.eg } : { b: A.rb, x: A.rx, g: A.rg });
    const hk = hist[r.a]?.[r.kn];
    const kan = acc.kids.get(r.k) ?? acc.kids.set(r.k, mk('kan', r.k, r.kn, acc, hk)).get(r.k);
    const kou = kan.kids.get(r.o) ?? kan.kids.set(r.o, mk('kou', r.o, r.on, kan, hk?.kou[r.on])).get(r.o);
    const moku = kou.kids.get(r.m) ?? kou.kids.set(r.m, mk('moku', r.m, r.mn, kou, hk?.kou[r.on]?.moku[r.mn])).get(r.m);
    for (const n of [acc, kan, kou, moku]) for (const f of F) n[f] += r[f] || 0;
    moku.rows.push(r);
  }
  return roots;
}
function prep(d) {
  d.yi = HY.indexOf(d.fy);
  d.pop = M.population[d.fy].total;
  d.val = d.settled ? 'x' : 'b';
  d.tree = { exp: buildTree(d.exp, 'exp'), rev: buildTree(d.rev, 'rev') };
  d.accIds = IDX.accounts.map(a => a.id).filter(id => d.tree.exp[id] && d.tree.exp[id][d.val] > 0);
  d.scenes = IDX.scenes.map(s => {
    const rows = d.exp.filter(r => r.a === 1 && r.sc === s.id), n = { ...s, ...SCENE[s.id], rows, h: IDX.sceneHist[s.id] };
    for (const f of F_EXP) n[f] = sum(rows, r => r[f]);
    return n;
  }).sort((a, b) => b[d.val] - a[d.val]);
  d.sceneBy = Object.fromEntries(d.scenes.map(s => [s.id, s]));
  d.revBy = Object.fromEntries(d.rev.map(r => [`${r.a}/${r.id}`, r]));
  // 区の施策（主要施策の成果）。ひもづいた事業の額を足して、計画（当初予算）からたどれるようにする
  d.pols = (d.seika?.pol || []).map(p => {
    const rows = d.exp.filter(r => r.sk?.includes(p.no)).sort((x, y) => y.x - x.x), n = { ...p, rows, has: p.g != null };
    for (const f of F_EXP) n[f] = sum(rows, r => r[f]);
    return n;
  });
  d.polBy = Object.fromEntries(d.pols.map(p => [p.no, p]));
  return d;
}
// 見方: plan＝予算で見る、cmp＝決算で見る（計画とくらべる）。進行中の年度は plan だけ
const lensOf = (year, seg) => (!SETTLED.has(year) || seg === 'yosan' ? 'plan' : 'cmp');
const baseOf = (year, lens) => `#/${year}/${lens === 'plan' && SETTLED.has(year) ? 'yosan/' : ''}`;
async function loadYear(y, lens) {
  const key = `${y}${lens}`;
  if (!cache.has(key)) {
    const d = await fetch(`data/${lens === 'plan' && SETTLED.has(y) ? 'b' : 'y'}${y}.json`).then(r => r.json());
    d.lens = lens; d.live = !SETTLED.has(y); d.hasActual = SETTLED.has(y);
    cache.set(key, prep(d));
  }
  return cache.get(key);
}

const V = n => n[Y.val];                               // その年度で主に見せる額（決算があれば使った額、なければ計画）
const U = p => baseOf(Y.fy, Y.lens) + p;              // いまの年度・いまの見方のまま
const UK = p => `#/${Y.fy}/${p}`;                      // 同じ年度を、決算で見る
const UB = p => baseOf(Y.fy, 'plan') + p;              // 同じ年度を、予算で見る
const KY = () => (Y.live ? '今年度' : `${Y.fy}年度`);  // 進行中の年度だけ「今年度」と呼ぶ
const perCap = v => Math.round(v / Y.pop);
const yearName = (y = Y.fy) => `${y}年度（${wareki(y)}）`;
const pathOf = n => { const p = []; for (let x = n; x; x = x.parent) p.unshift(x); return p; };
const hrefOf = n => U(`${n.side}/` + pathOf(n).map(x => x.code).join('/'));
const rowHref = (side, r, hl) => U(`${side}/${r.a}/${r.k}/${r.o}/${r.m}`) + (hl ? `?hl=${encodeURIComponent(hl)}` : '');
const kanOf = n => pathOf(n)[1];
const kidsOf = n => [...n.kids.values()].sort((a, b) => V(b) - V(a));
function leafRows(n) { return n.rows.length ? n.rows : [...n.kids.values()].flatMap(leafRows); }
// 歳入は、その区分の過半が一般財源かどうかで2色に分ける
function isGeneral(n) { return n._gen ??= sum(leafRows(n).filter(r => r.z === '一般財源'), V) >= V(n) / 2 && V(n) > 0; }
function colorOf(n) {
  if (n.side === 'rev') return pathOf(n)[0].code !== 1 ? SEQ : n.level === 'acct' ? REV_G : isGeneral(n) ? REV_G : REV_S;
  if (pathOf(n)[0].code !== 1) return SEQ;
  const k = kanOf(n);
  return k ? (KAN_COLOR[k.name] || OTHER) : SEQ;
}
// 款の説明は会計ごと。用意がない款は、下の区分の名前を「おもな中身」として並べる（別の会計の説明を流用しない）
function glossOf(n) {
  if (n.level === 'acct') return ACCOUNT_NOTE[n.code] || '';
  if (n.level !== 'kan') return '';
  const own = (n.side === 'exp' ? KAN_EXP : KAN_REV)[n.parent.code]?.[n.name];
  if (own) return own;
  const names = [...new Set(kidsOf(n).filter(k => V(k)).flatMap(k => kidsOf(k).filter(m => V(m)).map(m => m.name)))].slice(0, 3);
  return names.length ? `おもな中身: ${names.join('、')}` : '';
}
const officialOf = (side, key) => { const t = OFFICIAL[Y.fy]?.[side]?.[key]; return t ? `<p class="official"><b>区の説明（要約）</b>${esc(t)}<small>${ext(OFFICIAL.src[Y.fy].url, OFFICIAL.src[Y.fy].label)}</small></p>` : ''; };

// ---- 進行中の年度: 区分・会計・番号が変わっただけの行（新設・廃止ではない） ----
const moved = r => !!(r.mv || r.mt || r.g);
const isNew = r => !r.p && r.b > 0 && !moved(r);
const isGone = r => r.p > 0 && !r.b && !moved(r);
const effPrev = r => (r.mv && r.mv.p != null ? r.mv.p : r.p);
function nodeMove(n) {
  if (Y.settled || (n.b && n.p)) return '';
  const rows = leafRows(n).filter(r => r.b || r.p);
  if (!rows.length || !rows.every(moved)) return '';
  return n.b ? 'in' : 'out';
}
function moveKind(r) {
  if (r.mt) return ['区分変更', '別の区分へ'];
  if (r.mv && r.mv.p != null) return ['区分変更', null];
  if (r.mv) return r.mv === 1 ? ['番号変更', '番号が変更'] : ['区分変更', '区分変更'];
  if (r.g) return r.b ? ['会計の変更', '会計の変更'] : ['会計の廃止', '会計の廃止'];
  return null;
}
// 予備費は、そこから直接は支払わず、ほかの費目へ回して使う（充用）。「使った額0円」と見せると誤解になる
const isYobi = r => r.n === '予備費' || r.kn === '予備費';
const yobiNode = n => pathOf(n).some(x => x.level === 'kan' && x.name === '予備費');
// 会計のあいだで回すお金（一般会計 → 特別会計 など）。基金への繰り出しは別もの
const isTransfer = (side, r) => (side === 'exp' ? /繰出金$/.test(r.n) && !r.n.includes('基金') : /^(一般会計|特別会計)繰入金$/.test(r.on));
// ---- 決算のある年度: 計画とのちがい方 ----
const FLAGS = {
  add: r => !r.b && r.g > 0,                              // 年度はじめの計画になく、途中で予算がついた
  over: r => r.b > 0 && r.x > r.b,                         // 計画より多く使った
  left: r => r.g >= 1e7 && r.u / r.g >= 0.3,               // 最終の予算の3割以上を使わなかった（1,000万円以上の事業）
  none: r => r.g > 0 && !r.x && !isYobi(r),                // 予算はあったが、使った額が0円（予備費はのぞく）
  carry: r => r.w > 0,                                     // 次の年度へ持ち越した
  sk: r => !!r.sk,                                         // 区が成果を報告している施策の事業
};
const FLAGS_REV = {
  add: r => !r.b && r.x > 0, over: r => r.b > 0 && r.x > r.b, left: r => r.g >= 1e7 && (r.g - r.x) / r.g >= 0.3, none: r => r.g > 0 && !r.x, carry: () => false, sk: () => false,
};
const F_LABEL_S = { add: '途中で追加', over: '計画より多い', left: '3割以上使わず', none: '使った額0円', carry: '次年度へ持ち越し', sk: '成果の報告あり' };
// 同じ絞り込みを歳入に当てたときの意味（歳入では、ことばがちがう）
const F_LABEL_REV = { add: '年度はじめの見込みになかった収入', over: '見込みより多く入った', left: '最終の予算（1,000万円以上）より3割以上少なかった', none: '入った額が0円' };
const F_LABEL_B = { new: '新規', zero: '0円に', move: '区分変更', juten: '重点' };
const flagTags = r => (isYobi(r) && r.f < 0 ? `<em class="tag yobi">ほかの費目へ ${yen(-r.f)}</em>` : '') + (FLAGS.add(r) ? '<em class="tag add">途中で追加</em>' : '') + (FLAGS.none(r) ? '<em class="tag none">使った額0円</em>' : '') + (r.w > 0 ? '<em class="tag carry">持ち越し</em>' : '') + (r.sk ? '<em class="tag sk">成果の報告</em>' : '');

// ================= 小さな部品 =================
const icon = (inner, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
const purse = (cls = '') => `<svg class="purse ${cls}" viewBox="0 0 64 64" aria-hidden="true">
  <path d="M9 27c0-5 5-8 10-8h26c5 0 10 3 10 8l-3 22c-.7 4.3-4 7-8.5 7h-23c-4.5 0-7.8-2.7-8.5-7z" class="fill-accent stroke-ink"/>
  <path d="M9 27h46" class="stroke-ink"/><circle cx="26" cy="14" r="5" class="fill-surface stroke-ink"/><circle cx="38" cy="14" r="5" class="fill-surface stroke-ink"/>
  <circle cx="25" cy="38" r="2.4" class="fill-ink"/><circle cx="39" cy="38" r="2.4" class="fill-ink"/><path d="M27 46c2.5 2.5 7.5 2.5 10 0" class="stroke-ink"/></svg>`;
const big = (v, cls = '') => { const p = yenParts(v); return `<span class="bignum ${cls}" data-v="${Math.round(v)}"><b>${p.n}</b><small>${p.u}</small></span>`; };
// 大きな金額には、何年度の何の数字かを必ず添える
const budgetWord = () => (Y.live ? '当初予算（年度の途中）' : '当初予算（年度はじめの計画）');
const yearTag = (what = Y.settled ? '決算' : budgetWord()) => `<p class="yr">${esc(yearName())}${esc(what)}</p>`;
// もう一方の見方へ進むリンク（予算 ⇄ 決算）。p は同じ場所のパス
const otherLens = (p, cls = 'lens-link') => (!Y.hasActual ? '' : Y.lens === 'plan'
  ? `<a class="${cls}" href="${UK(p)}"><b>決算で見る</b>この年度に、実際にどう使われたか</a>`
  : `<a class="${cls}" href="${UB(p)}"><b>予算で見る</b>年度はじめに、何にいくら使うつもりだったか</a>`);
const money = v => `${esc(yenLong(v))}<small class="raw">${num(v)}円</small>`;
// 割合。金額があるのに0%とならないよう、まるめて0になるときは「1%未満」などと書く
const rate = (x, base, d = 1) => { if (!base) return '—'; const r = x / base * 100, min = 10 ** -d; return x > 0 && r < min / 2 ? `${min.toFixed(d)}%未満` : r.toFixed(d) + '%'; };
// 「計画に対して」。計画が名目だけ（数千円）のときなど、割合が10倍をこえて意味をなさないときは、差額で示す
const isDiff = (x, b) => b > 0 && x / b >= 10;
const vsPlan = (x, b, { rev = false, d = 0, g = x } = {}) => (!b ? ((x || g) ? (rev ? '見込みなし' : '途中で追加') : '—') : isDiff(x, b) ? signed(x - b) : rate(x, b, d));
const vsPlanCell = (x, b, o) => `<span class="row-rate tnum${!b ? ' na' : isDiff(x, b) ? ' diff' : ''}">${vsPlan(x, b, o)}</span>`;
const vsPlanWords = (x, b, { rev = false, d = 1 } = {}) => (!b ? '' : isDiff(x, b) ? `${rev ? '見込み' : '計画'}より ${signed(x - b)}` : `${rev ? '見込み' : '計画'}の${rate(x, b, d)}`);
const planRate = n => (n.b ? vsPlanWords(n.x, n.b, { d: 0 }) : n.g ? '途中で追加' : '—');
function deltaTag(v, p, mv = '') {
  if (mv === 'in') return '<span class="dl mv">区分変更</span>';
  if (mv === 'out') return '<span class="dl mv">別の区分へ</span>';
  const d = delta(v, p);
  if (d.kind === 'none') return '<span class="dl none">—</span>';
  if (d.kind === 'new') return '<span class="dl new">新しく計上</span>';
  if (d.kind === 'zero') return '<span class="dl zero">0円に</span>';
  const mark = d.kind === 'up' ? '▲' : d.kind === 'down' ? '▼' : '';
  return `<span class="dl ${d.kind}" title="前年度 ${esc(yen(p))}">${mark} ${esc(signed(d.d))}</span>`;
}
function rowDelta(r) {
  if (r.hn && !r.b && !r.p) return '<span class="dl new">補正で追加</span>';
  const k = moveKind(r);
  if (!k) return deltaTag(r.b, r.p);
  return k[1] ? `<span class="dl mv">${k[1]}</span>` : deltaTag(r.b, r.mv.p);
}
const moveTag = r => { const k = Y.settled ? null : moveKind(r); return k ? `<em class="tag mv">${k[0]}</em>` : ''; };
// ---- 進行中の年度の補正予算（区議会で議決されたもの。区の補正予算書から build.py が事業・歳入の行に足している） ----
//   歳出の行・区分は s、歳入は s2（歳入の行の s は節の名前なので使わない）。hs は [第何次, 円] の並び。hn は補正で加わった行
const HOSEI = M.hosei;
const hoseiOn = () => !!(HOSEI && Y.live && Y.fy === HOSEI.fy);
const hv = r => (typeof r.s === 'number' ? r.s : r.s2) || 0;
const md = d => `${+d.slice(5, 7)}月${+d.slice(8, 10)}日`;
const hoseiSum = (a = 1) => sum(HOSEI?.rounds || [], rd => rd.accounts[a]?.total || 0);
const hoseiTag = r => (!hoseiOn() || !(r.hn || hv(r)) ? '' : `<em class="tag hosei">${r.hn ? '補正で追加' : '補正'} ${esc(signed(hv(r)))}</em>`);
const chapter = (no, en, title, lead = '') => `<header class="chapter"><p class="chap-no"><span>発見</span><b>${no}</b></p><div><p class="chap-en">${esc(en)}</p><h2>${title}</h2>${lead ? `<p class="chap-lead">${lead}</p>` : ''}</div></header>`;
// 章のはじめに、その章のデータから言えることを1文で出す（数字はその場で計算する）。終わりに、次のギモンへつなぐ
const finding = html => `<p class="finding"><b>ここから分かること</b><span>${html}</span></p>`;
const nextQ = (id, text) => `<p class="nextq"><button type="button" class="btn plain" data-scroll="${id}"><small>次のギモン</small>${esc(text)} ↓</button></p>`;
// スマホでは先頭の数件だけを見せ、残りはボタンで開く（広い画面ではすべて見せる）
const mExtra = (k, n) => (k >= n ? ' m-extra' : '');
const mMore = (total, n, what) => (total > n ? `<p class="m-more"><button type="button" class="btn plain" data-more>のこり${total - n}${what}も見る</button></p>` : '');
const say = (text, cls = '') => `<div class="say ${cls}">${purse()}<p>${text}</p></div>`;
const srcNote = html => `<p class="src">${html}</p>`;
const ext = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${esc(text)}</a>`;
// 出典のリンクは、行き先の種類を先に示す（CSV＝元データのファイルそのもの、一覧＝資料がならぶ区のページ、PDF＝該当ページ）
const LK = { csv: 'CSV', page: '資料の一覧', pdf: 'PDF', xls: 'Excel' };
const lk = (kind, href, text) => `<span class="lkw"><em class="lk ${kind}">${LK[kind]}</em>${ext(href, text)}</span>`;
const legend = items => `<ul class="legend">${items.map(i => `<li><i class="sw ${i.cls || ''}" style="--c:${i.color}"></i>${esc(i.name)}</li>`).join('')}</ul>`;
const blLegend = (rev = false) => `<p class="bl-legend"><span><i class="k-b"></i>${rev ? '年度はじめの見込み' : '年度はじめの計画'}</span><span><i class="k-g"></i>最終の予算</span><span><i class="k-x"></i>${rev ? '実際に入った額' : '実際に使った額'}</span></p>`;
function tableTwin(summary, head, rows, cls = '') {
  return `<details class="twin"><summary>${esc(summary)}</summary><div class="table-wrap"><table class="${cls}"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<${i ? 'td' : 'th'}>${esc(c)}</${i ? 'td' : 'th'}>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
}
const histTable = h => tableTwin('表で見る', ['年度', '年度はじめの計画', '実際の額'], HY.map((y, i) => [`${y}年度（${wareki(y)}）`, h.b[i] == null ? '—' : yen(h.b[i]), h.x[i] == null ? (y > DEFAULT_YEAR ? 'まだありません' : '—') : yen(h.x[i])]));
function drawHist(el, h, name, rev = false) {
  if (!el || !h) return;
  lineChart(el, { years: HY, height: 210, label: `${name}の、計画と実際の推移`, series: [
    { name: rev ? '年度はじめの見込み' : '年度はじめの計画', color: PLAN, values: h.b, dash: true },
    { name: rev ? '実際に入った額' : '実際に使った額', color: INK, values: h.x }] });
}
const histLegend = (rev = false) => legend([{ name: rev ? '年度はじめの見込み（当初予算）' : '年度はじめの計画（当初予算）', color: PLAN, cls: 'dash' }, { name: rev ? '実際に入った額（決算）' : '実際に使った額（決算）', color: INK }]);

// 一覧の1行（子の区分へ進む）。決算のある年度は「計画と実際」、進行中の年度は「計画と前年度からの差」
function nodeRow(n, max, total, { src = n, name = n.name, sub = glossOf(src) } = {}) {
  const head = `<span class="row-name"><i class="sw" style="--c:${colorOf(src)}"></i><span>${esc(name)}${Y.settled ? '' : hoseiTag(src)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></span>`;
  if (Y.settled) {
    const rev = src.side === 'rev', yb = !rev && src.level && yobiNode(src);   // 予備費は「使った額0円」ではなく、ほかへ回した額を出す
    return `<a class="row s" href="${hrefOf(src)}">${head}${bullet(n.b, n.g, n.x, max)}
      <span class="row-val tnum${yb ? ' yobi' : ''}">${esc(yen(yb ? Math.max(0, -n.f) : n.x))}</span><span class="row-plan tnum">${esc(yen(n.b))}</span>
      ${yb ? '<span class="row-rate tnum na">—</span>' : vsPlanCell(n.x, n.b, { rev, g: n.g })}<span class="row-left tnum">${esc(yen(rev ? n.w : n.u))}</span></a>`;
  }
  return `<a class="row" href="${hrefOf(src)}">${head}
    <span class="row-bar"><i style="width:${(n.b / max * 100).toFixed(2)}%;--c:${colorOf(src)}"></i></span>
    <span class="row-val tnum">${esc(yen(n.b))}</span><span class="row-share tnum">${pct(n.b, total)}</span>
    <span class="row-delta">${deltaTag(n.b, n.p, nodeMove(src))}</span><span class="row-spark">${src.h ? spark(src.h.b, colorOf(src)) : ''}</span></a>`;
}
const listHead = (label, rev = false) => Y.settled
  ? `<div class="row s head" aria-hidden="true"><span>${label}</span><span>計画と実際</span><span>${rev ? '実際に入った額' : '実際に使った額'}</span><span>${rev ? '年度はじめの見込み' : '年度はじめの計画'}</span><span>${rev ? '見込みに対して' : '計画に対して'}</span><span>${rev ? 'まだ入っていない額' : '使わなかった額'}</span></div>`
  : `<div class="row head" aria-hidden="true"><span>${label}</span><span></span><span>予算額</span><span>割合</span><span>前年度の計画から</span><span>${HY[0]}→${Y.fy}</span></div>`;

// 予算の1年（なりたち と ゆくえ）。案内役が、帯のかけらの中身を話せるよう、図ごとの範囲を覚えておく
const JR_SCOPE = new Map();
function journeyOf(n, label) {
  JR_SCOPE.set(label, n);
  // 途中で減らした分・ほかへ回した分は、年度はじめの計画の一部として、点線の枠で残す（上の段の左から計画の線までが、年度はじめの計画）
  const add = Math.max(0, n.s), cin = Math.max(0, n.c), sh = Math.max(0, n.f), cutS = Math.max(0, -n.s), cutF = Math.max(0, -n.f), cut = cutS + cutF;
  const base = Math.max(0, n.g - add - cin - sh);
  const notes = [cut > 0 && `年度はじめの計画 ${yen(n.b)} のうち、${[cutS && `${yen(cutS)} を年度の途中で減らし（補正）`, cutF && `${yen(cutF)} をほかの費目へ回し（${isYobi(n) || n.name === '予備費' ? '予備費の充用' : '流用'}）`].filter(Boolean).join('、')}ました。点線の枠がその分です。`].filter(Boolean);
  return journey(
    [{ name: cut ? '年度はじめの計画のうち、残った分' : '年度はじめの計画', v: base, cls: 'j-b', term: cut ? `当初予算 ${yen(n.b)} から、減らした分・回した分を引いた額` : '当初予算' },
      { name: '途中で減らした分', v: cutS, cls: 'j-cut', term: '補正予算での減額。最終の予算には入らない' }, { name: 'ほかの費目へ回した分', v: cutF, cls: 'j-cut', term: '流用・予備費の充用。回した先で使われる' },
      { name: '途中で足した分', v: add, cls: 'j-s', term: '補正予算' }, { name: '前の年度から持ち越した分', v: cin, cls: 'j-c', term: '繰越' }, { name: 'やりくりで増えた分', v: sh, cls: 'j-f', term: '流用・予備費の充当' }],
    [{ name: '実際に使った額', v: n.x, cls: 'j-x', term: '決算額' }, { name: '次の年度へ持ち越した額', v: n.w, cls: 'j-w', term: '翌年度繰越額' }, { name: '使わなかった額', v: n.u, cls: 'j-u', term: '不用額' }],
    { tick: n.b, tickLabel: `計画 ${yen(n.b)}`, label })
    + (notes.length ? `<p class="note">${notes.join('')}</p>` : '');
}
// 計画→最終→実際 の3つの数字
const trio = (n, rev = false) => `<div class="trio">
  <div class="t-b"><p>${rev ? '年度はじめの見込み' : '年度はじめの計画'}</p>${big(n.b, 'sm')}<small>当初予算</small></div>
  <div class="t-g"><p>最終の予算</p>${big(n.g, 'sm')}<small>${n.g - n.b >= 0 ? '+' : '−'}${esc(yen(Math.abs(n.g - n.b)))}</small></div>
  <div class="t-x"><p>${rev ? '実際に入った額' : '実際に使った額'}</p>${big(n.x, 'sm')}<small>${n.b ? vsPlanWords(n.x, n.b, { rev }) : '決算'}</small></div></div>`;

// 計上先がまとめて変わったもの（給食）の説明。数字は印の付いた行から計算する（進行中の年度）
function reorgBox(gid, compact = false) {
  const R = REORG[gid]; if (!R || Y.settled) return '';
  if (!Y.exp.some(r => r.g === gid)) return '';
  const E = Y.exp.filter(r => r.g === gid), transfer = r => r.n.endsWith('会計繰出金');
  const oldGen = sum(E.filter(r => r.a === 1 && !transfer(r)), r => r.p), oldSp = sum(E.filter(r => r.a !== 1), r => r.p), tr = sum(E.filter(transfer), r => r.p), now = sum(E, r => r.b);
  return `<aside class="reorg card">
    <h3><em class="tag mv">区分変更</em>${esc(R.title)}</h3>
    <p>${esc(R.body)}</p>
    <dl class="reorg-nums">
      <div><dt>${Y.fy - 1}年度の計画</dt><dd>${esc(yen(oldGen + oldSp))}<small>一般会計 ${esc(yen(oldGen))} ＋ 学校給食費会計 ${esc(yen(oldSp))}</small></dd></div>
      <div><dt>${Y.fy}年度の計画</dt><dd>${esc(yen(now))}<small>すべて一般会計（${esc(signed(now - oldGen - oldSp))}）</small></dd></div>
    </dl>
    ${compact ? '' : `<p class="note">${Y.fy - 1}年度に一般会計から学校給食費会計へ回していた ${esc(yen(tr))}（繰出金）は、同会計の支出と重なるので、上の合計には足していません。区の説明: ${esc(R.why)}</p>`}
    <p class="src">${R.srcs.map(s => ext(s.url, s.label)).join(' ／ ')}　<a href="${U('find')}?f=move&q=${encodeURIComponent('学校給食')}">前年度と${KY()}の対応を一覧で見る</a></p>
  </aside>`;
}
const townPlots = total => Y.scenes.map(s => ({
  id: s.id, name: s.label, short: SCENE_SHORT[s.id], v: V(s), plan: s.b, href: U(`scene/${s.id}`), icon: s.icon,
  tip: Y.settled ? `${s.label}\n実際に使った額 ${yen(s.x)}\n年度はじめの計画 ${yen(s.b)}（${planRate(s)}）` : `${s.label}\n${yen(s.b)}（一般会計の${pct(s.b, total)}）\n1人あたり ${num(perCap(s.b))}円`,
}));
const SCENE_SHORT = { kosodate: '子育て・保育', fukushi: '福祉', shokuin: '職員の給与', gakko: '学校・教育', machi: '道路・公園', yakusho: '区役所・議会', gomi: 'ごみ・環境', bunka: '文化・スポーツ', chiiki: '地域・防災', kenko: '健康・医療', kashi: '返済・積立', sangyo: 'しごと・産業' };
const heroCommon = (jumps) => `<form class="search" id="heroSearch" role="search">
    <label class="sr" for="hq">気になる言葉でさがす</label>
    <input id="hq" type="search" placeholder="気になる言葉でさがす（例: 給食、公園、保育）" autocomplete="off"><button type="submit">さがす</button></form>
  <p class="chips">${SEARCH_HINTS.slice(0, 8).map(h => `<a class="chip" href="${U('find')}?q=${encodeURIComponent(h)}">${esc(h)}</a>`).join('')}</p>
  <nav class="jumps" aria-label="このページの中へ進む"><span class="jumps-l">このページの見どころへ</span>
    ${jumps.map(([id, l]) => `<button type="button" class="chip" data-scroll="${id}">${esc(l)}</button>`).join('')}</nav>`;
const townLegend = () => `<ol class="town-legend" aria-label="建物の番号と、くらしの場面">${Y.scenes.map((s, i) => `<li><a href="${U(`scene/${s.id}`)}"><b>${i + 1}</b><span>${esc(SCENE_SHORT[s.id])}</span><small>${esc(yen(V(s)))}</small></a></li>`).join('')}</ol>`;
// あなたの区民税の「ねだん」（割合で分けた目安）
function nedanSection(no, total) {
  return `<section class="sec" id="nedan">
    ${chapter(no, 'Your tax', 'あなたの区民税の「ねだん」', `1年間に納める特別区民税を、一般会計で${Y.settled ? '実際に使われた' : Y.live ? '計画している' : '年度はじめに計画した'}割合で分けてみます。`)}
    <div class="calc card">
      <div class="calc-in">
        <label for="tax">あなたの特別区民税（1年ぶん）</label>
        <div class="calc-field"><input id="tax" type="number" inputmode="numeric" min="0" max="100000000" step="1000" value="200000" aria-describedby="taxMsg"><span>円</span></div>
        <input id="taxRange" type="range" min="0" max="1000000" step="10000" value="200000" aria-label="特別区民税の額（スライダー）">
        <p class="calc-msg" id="taxMsg" aria-live="polite"></p>
        <p class="chips">${[50000, 100000, 200000, 300000, 500000].map(v => `<button type="button" class="chip" data-tax="${v}">${v / 10000}万円</button>`).join('')}</p>
        <p class="hint">毎年6月ごろ届く「住民税の通知書」の<b>特別区民税</b>の欄の額です。住民税（所得割）は区のぶんが6%、都のぶんが4%なので、住民税全体のおよそ6割にあたります。</p>
      </div>
      <div class="calc-out" id="calcOut" aria-live="polite"></div>
    </div>
    ${say(`これは<b>目安</b>だよ。区民税は使いみちを決めずに集めるお金（一般財源）で、国や都からのお金とあわせて使われる。だから「あなたの税金がこの額だけここに使われた」と決まっているわけじゃないんだ。`)}
  </section>`;
}
function wireNedan(total) {
  const tax = document.getElementById('tax'), range = document.getElementById('taxRange'), out = document.getElementById('calcOut');
  if (!tax) return;
  const msg = document.getElementById('taxMsg'), MAX = 1e8, BASE = 1e6;
  // 入力・スライダー・結果が、いつも同じ額を指すようにする
  const read = () => { const v = Math.round(Number(tax.value) || 0); return Math.max(0, Math.min(MAX, v)); };
  const fit = fix => {
    const raw = Number(tax.value), t = read();
    msg.textContent = raw < 0 ? '0円より小さい額は計算できないので、0円として計算しています。' : raw > MAX ? `${num(MAX)}円までで計算しています。` : t > BASE ? 'スライダーの右はしを、入力した額まで広げました。' : '';
    if (fix && raw !== t) tax.value = t;                       // 入力が終わったら、はんいの中の値に直す
    range.max = Math.max(BASE, Math.ceil(t / 1e5) * 1e5);      // 100万円をこえる額は、スライダーの右はしを広げて合わせる
    range.value = t;
  };
  const calc = () => {
    const t = read();
    const raw = Y.scenes.map(s => t * V(s) / total), part = raw.map(Math.floor);
    raw.map((x, i) => [x - part[i], i]).sort((a, b) => b[0] - a[0]).slice(0, t - part.reduce((a, b) => a + b, 0)).forEach(([, i]) => part[i]++);
    out.innerHTML = `<p class="calc-h">${num(t)}円を、${Y.settled ? '実際に使われた割合' : '計画の割合'}で分けると</p>` + Y.scenes.map((s, i) => `<a class="calc-row" href="${U(`scene/${s.id}`)}">
      <span class="calc-ic">${icon(s.icon)}</span><span class="calc-name">${esc(s.label)}</span>
      <span class="calc-bar"><i style="width:${(V(s) / V(Y.scenes[0]) * 100).toFixed(1)}%"></i></span>
      <span class="calc-val tnum">${num(part[i])}<small>円</small></span></a>`).join('');
  };
  tax.addEventListener('input', () => { fit(false); calc(); });
  tax.addEventListener('change', () => { fit(true); calc(); });
  range.addEventListener('input', () => { tax.value = range.value; msg.textContent = ''; calc(); });
  app.querySelectorAll('[data-tax]').forEach(b => b.addEventListener('click', () => { tax.value = b.dataset.tax; fit(true); calc(); }));
  calc();
}
function wireHero() {
  document.getElementById('heroSearch')?.addEventListener('submit', e => { e.preventDefault(); location.hash = U('find') + '?q=' + encodeURIComponent(document.getElementById('hq').value.trim()); });
}
function countUp(el, to) {
  if (!el || history.state?.y || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const t0 = performance.now(), dur = 900;
  const tick = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - (1 - k) ** 3; el.textContent = num(to * e); if (k < 1) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
// 節（払い方）ごとに、事業の内訳を足し合わせる（決算のある年度）
function secTotals(rows) {
  const m = new Map();
  for (const r of rows) for (const [n, , g, x] of r.sec || []) { const t = m.get(n) ?? m.set(n, { name: n, g: 0, x: 0 }).get(n); t.g += g; t.x += x; }
  return [...m.values()].sort((a, b) => b.x - a.x);
}
const secRows = (list, limit = 99) => { const max = Math.max(...list.map(s => Math.max(s.g, s.x)), 1); return list.slice(0, limit).map((s, k) => `<div class="row s plain${limit < 99 ? mExtra(k, 5) : ''}" data-sec="${esc(s.name)}">
  <span class="row-name"><span>${esc(s.name)}${SETSU[s.name] ? `<small>${esc(SETSU[s.name])}</small>` : ''}</span></span>${bullet(0, s.g, s.x, max)}
  <span class="row-val tnum">${esc(yen(s.x))}</span><span class="row-plan tnum">${esc(yen(s.g))}</span><span class="row-rate tnum">${rate(s.x, s.g, 0)}</span><span class="row-left tnum">${esc(yen(s.g - s.x))}</span></div>`).join(''); };
const secHead = `<div class="row s head" aria-hidden="true"><span>払い方（節）</span><span>予算と実際</span><span>実際に使った額</span><span>最終の予算</span><span>使った割合</span><span>残り</span></div>`;

// ================= 入口（予算の扉と、決算の扉） =================
//   年度のデータは読まずに、index.json の集計だけで描く
function pageTop() {
  const G = ACC[1], by = M.fy, ky = DEFAULT_YEAR, bi = HY.indexOf(by), ki = HY.indexOf(ky);
  const plots = (year, key, lens) => { const i = HY.indexOf(year); return IDX.scenes.map(s => { const h = IDX.sceneHist[s.id], v = h[key][i] || 0;
    return { id: s.id, name: s.label, short: SCENE_SHORT[s.id], v, plan: h.b[i], href: `${baseOf(year, lens)}scene/${s.id}`, icon: SCENE[s.id].icon,
      tip: key === 'x' ? `${s.label}\n実際に使った額 ${yen(v)}\n年度はじめの計画 ${yen(h.b[i])}` : `${s.label}\n予算 ${yen(v)}` }; }); };
  const cell = (y, lens) => { const i = HY.indexOf(y);
    if (lens === 'cmp' && !SETTLED.has(y)) return '<span class="yp-b off"><small>決算で見る</small>年度が終わってから</span>';
    return `<a class="yp-b ${lens}" href="${baseOf(y, lens)}"><small>${lens === 'plan' ? '予算で見る' : '決算で見る'}</small><b>${esc(yen(lens === 'plan' ? G.eb[i] : G.ex[i]))}</b></a>`; };
  app.innerHTML = `
  <section class="hero top">
    <div class="top-head">
      <p class="eyebrow">世田谷区の予算と決算 ／ 非公式</p>
      <h1>区のお金を、計画と結果の両方から。</h1>
      <p class="lead">予算は「これから何に、いくら使うつもりか」。決算は「実際に、どう使ったか」。見たいほうの扉から入れます。</p>
    </div>
    <div class="doors">
      <article class="door d-plan">
        <p class="door-k"><b>予算</b>これからの計画</p>
        <h2><a href="${baseOf(by, 'plan')}">${wareki(by)}の予算</a></h2>
        <p class="door-n">${big(G.eb[bi])}<small>一般会計の当初予算。前の年度の予算から ${esc(delta(G.eb[bi], G.eb[bi - 1]).text)}${HOSEI?.fy === by ? `。年度の途中の補正（${HOSEI.rounds.length}回）で ${esc(signed(hoseiSum()))}` : ''}</small></p>
        <div id="townPlan" class="town"></div>
        <ul class="door-q"><li>区は今年度、何にいくら使うつもり？</li><li>前の年度の予算から、どこを変えた？</li><li>新しく計上された事業は？</li></ul>
        <p class="more"><a class="btn" href="${baseOf(by, 'plan')}">${wareki(by)}の予算を見る</a></p>
      </article>
      <article class="door d-act">
        <p class="door-k"><b>決算</b>終わった年度の答え合わせ</p>
        <h2><a href="${baseOf(ky, 'cmp')}">${wareki(ky)}の決算</a></h2>
        <p class="door-n"><span class="dn-pair"><span class="dn-plan"><i>予算</i>${esc(yen(G.eb[ki]))}</span><span aria-hidden="true">→</span>${big(G.ex[ki])}</span><small>一般会計。年度はじめの予算と、実際に使った額</small></p>
        <div id="townAct" class="town"></div>
        <ul class="door-q"><li>計画したことは、実際にどう実行された？</li><li>使われなかったお金は、どのくらい？</li><li>区が立てた目標は、届いた？</li></ul>
        <p class="more"><a class="btn" href="${baseOf(ky, 'cmp')}">${wareki(ky)}の決算を見る</a></p>
      </article>
    </div>
    <p class="town-cap">予算のまち（一般会計を、くらしの場面で12に分けたもの）。左は設計図（予算）、右は建物（実際に使った額）と点線の枠（予算）。建物を押すと、その場面へ進みます。</p>
  </section>

  <section class="sec" id="years"><h2 class="h">年度と見方をえらぶ</h2>
    <div class="card"><ul class="ypick">
      ${[...YEARS].reverse().map(y => `<li><p class="yp-y"><b>${wareki(y)}</b><small>${y}年度${SETTLED.has(y) ? '' : '・いまの年度'}</small></p>${cell(y, 'plan')}${cell(y, 'cmp')}</li>`).join('')}
    </ul>
    <p class="note">金額は一般会計。どのページでも、画面の上の「予算で見る／決算で見る」で、同じ場所のまま見方を切りかえられます。</p></div>
  </section>

  <section class="sec"><h2 class="h">予算と決算の、1年</h2>
    <ol class="steps cycle">
      <li><span class="st-no">1</span><p class="st-t">年度が始まる前</p><p class="st-h">予算を立てる</p><p class="st-d">区が案を作り、区議会で決めます。これが「年度はじめの計画（当初予算）」です。</p></li>
      <li><span class="st-no">2</span><p class="st-t">4月から翌年3月</p><p class="st-h">予算を使う</p><p class="st-d">途中で足したり（補正）、次の年度へ持ち越したりします。</p></li>
      <li><span class="st-no">3</span><p class="st-t">年度が終わったあと</p><p class="st-h">決算をまとめる</p><p class="st-d">実際に入ったお金・使ったお金をまとめ、区議会で審査します。</p></li>
    </ol>
    <p class="note">${wareki(by)}は 2 の途中なので、見られるのは予算だけです。${wareki(ky)}までは決算が出ているので、予算と決算の両方を見られます。</p>
  </section>

  <section class="sec"><h2 class="h">言葉でさがす</h2>
    <form class="search big" id="topSearch" role="search"><label class="sr" for="tq">さがす言葉</label>
      <input id="tq" type="search" placeholder="例: 給食、公園、保育、防災" autocomplete="off">
      <button type="submit" data-to="${baseOf(by, 'plan')}">${wareki(by)}の予算から</button><button type="submit" class="alt" data-to="${baseOf(ky, 'cmp')}">${wareki(ky)}の決算から</button></form>
    <p class="more"><a class="btn plain" href="${baseOf(ky, 'cmp')}trend">2018年度からのうつりかわりを見る</a><a class="btn plain" href="${baseOf(ky, 'cmp')}about">このサイトについて</a></p>
  </section>`;
  town(document.getElementById('townPlan'), plots(by, 'b', 'plan'), { mode: 'draft', label: `${wareki(by)}の予算のまち。くらしの場面ごとの予算額を、建物の高さで表した図` });
  town(document.getElementById('townAct'), plots(ky, 'x', 'cmp'), { mode: 'built', label: `${wareki(ky)}の決算のまち。実際に使った額を建物の高さで、予算を点線の枠で表した図` });
  setTimeout(() => loadYear(by, 'plan').catch(() => {}), 1500);   // 案内役が、予算のまちの建物の中身を話せるように
  document.getElementById('topSearch').addEventListener('submit', e => {
    e.preventDefault();
    const to = (e.submitter || e.target.querySelector('button')).dataset.to;
    location.hash = `${to}find?q=${encodeURIComponent(document.getElementById('tq').value.trim())}`;
  });
}

// ================= ホーム（決算で見る） =================
function homeSettled() {
  const G = Y.tree.exp[1], GR = Y.tree.rev[1], i = Y.yi;
  const E1 = Y.exp.filter(r => r.a === 1);
  const kans = kidsOf(G), revK = kidsOf(GR);
  const prevX = G.h.x[i - 1];
  const result = M.result?.[Y.fy];
  // 計画とちがった事業
  const prog = r => `<a class="row s plain link" href="${rowHref('exp', r, r.id)}">
      <span class="row-name"><span>${esc(r.n)}${flagTags(r)}<small>${esc(r.kn)} › ${esc(r.mn)}</small></span></span>${bullet(r.b, r.g, r.x, Math.max(r.b, r.g, r.x))}
      <span class="row-val tnum">${esc(yen(r.x))}</span><span class="row-plan tnum">${esc(yen(r.b))}</span><span class="row-rate tnum">${esc(yen(r.g))}</span><span class="row-left tnum">${esc(yen(r.u))}</span></a>`;
  const top = (f, key) => E1.filter(f).sort((a, b) => key(b) - key(a));
  const tabs = [
    { id: 'left', label: '使わなかった額が大きい', f: 'left', sort: 'left', rows: top(r => r.u > 0, r => r.u), lead: '最終の予算のうち、使わずに残った額（不用額）が大きい順です。' },
    { id: 'add', label: '年度の途中で生まれた', f: 'add', sort: 'amt', rows: top(FLAGS.add, r => r.g), lead: '年度はじめの計画にはなく、途中で予算がついた事業です（補正予算、前の年度からの持ち越し、予備費など）。' },
    { id: 'more', label: '途中で大きく足した', f: '', sort: 'supp', rows: top(r => r.b > 0 && r.s > 0, r => r.s), lead: '年度はじめの計画があり、そこへ途中で予算を足した額（補正予算）が大きい順です。' },
    { id: 'over', label: '計画より多く使った', f: 'over', sort: 'gapup', rows: top(FLAGS.over, r => r.x - r.b), lead: '年度はじめの計画よりも、実際に使った額が多かった事業です（途中で予算を足したものなど）。' },
    { id: 'carry', label: '次の年度へ持ち越した', f: 'carry', sort: 'carry', rows: top(FLAGS.carry, r => r.w), lead: '年度内に終わらず、予算を次の年度へ持ち越した額（翌年度繰越額）が大きい順です。' },
    { id: 'none', label: '使った額が0円', f: 'none', sort: 'amt', rows: top(FLAGS.none, r => r.g), lead: '予算はあったものの、年度のあいだに使った額が0円だった事業です。' },
  ];
  // 入ってくるお金
  const revTop = revK.slice(0, 8), revMax = Math.max(...revTop.map(k => Math.max(k.b, k.g, k.x)));
  const sec = secTotals(E1);
  const funds = groupFunds();
  const jumps = [['journey', '予算の1年を見る'], ['scenes', 'くらしの場面でくらべる'], ['gap', '計画とちがった事業'], ['seika', '成果はどこまで'], ['income', '入ってくるお金'], ['result', '1年の結果と貯金'], ['katachi', '払い方で見る'], ['nedan', '区民税のねだん']];
  // 章ごとの「ここから分かること」に使う数字
  const scUp = [...Y.scenes].sort((a, b) => (b.x - b.b) - (a.x - a.b))[0], scDown = [...Y.scenes].sort((a, b) => (a.x - a.b) - (b.x - b.b))[0], scOver = Y.scenes.filter(z => z.x > z.b).length;
  const live = E1.filter(r => r.g || r.x), topLeft = tabs[0].rows[0];
  const revGap = [...revK].sort((a, b) => Math.abs(b.x - b.b) - Math.abs(a.x - a.b))[0];
  const fundNow = funds.total(Y.fy), fundPrev = funds.years.includes(Y.fy - 1) ? funds.total(Y.fy - 1) : null;
  const secX = sum(sec, z => z.x);

  app.innerHTML = `
  <section class="hero">
    <div class="hero-text">
      <p class="eyebrow">${esc(yearName())}決算 ／ 計画とくらべる ／ 非公式</p>
      <h1 class="h-pair"><span class="hp-plan"><small>年度はじめの計画</small><b>${num(G.b / 1e8)}</b><i>億円</i></span><span class="hp-arrow" aria-hidden="true">→</span><span class="hp-act"><small>実際に使った額</small><b id="heroNum">${num(G.x / 1e8)}</b><i>億円</i></span></h1>
      <p class="hero-q">区が立てた計画は、実際にはどう実行された？</p>
      <p class="lead">年度のはじめに立てた計画（当初予算）は、1年のあいだに足されたり、持ち越されたり、使い残されたりします。区が公開しているデータで、計画と実際を事業1件までくらべられるようにしました。<a href="${UB('')}">年度はじめの予算そのものを見る</a></p>
      ${heroCommon(jumps)}
    </div>
    <div class="hero-town">
      <div id="town" class="town"></div>
      ${townLegend()}
      <p class="town-cap">予算のまち（一般会計）。<b>建物</b>が実際に使った額、<b>点線の枠</b>が年度はじめの計画です。黄色い階は、計画をこえて使った分。建物を押すと中身を見られます。</p>
    </div>
  </section>

  <nav class="asks" aria-label="身近なギモンから見る">
    <p class="asks-l">身近なギモンから</p>
    <button type="button" class="ask" data-scroll="nedan"><b>わたしの区民税は、何に使われた？</b><small>納めた額を入れると、使いみちごとに分けて見られます</small></button>
    <button type="button" class="ask" data-scroll="gap"><b>使われなかったお金は、どのくらい？</b><small>一般会計で ${esc(yen(G.u))}。事業ごとに見られます</small></button>
    ${Y.pols.length ? `<button type="button" class="ask" data-scroll="seika"><b>区が立てた目標は、届いた？</b><small>${Y.pols.length}の施策の、目標と実績</small></button>` : ''}
    <a class="ask" href="${U('trend')}?jump=t-health"><b>区の財政に、余裕はあるの？</b><small>1年の収支・貯金・借入・これからの見通しをまとめて</small></a>
  </nav>

  <section class="kpis" aria-label="全体の数字">
    <div class="kpi"><p class="kpi-l">年度はじめの計画</p>${big(G.b)}<p class="kpi-s">当初予算（一般会計）</p></div>
    <div class="kpi"><p class="kpi-l">最終の予算</p>${big(G.g)}<p class="kpi-s">途中で足した分と、前の年度からの持ち越しを合わせた額</p></div>
    <div class="kpi k-act"><p class="kpi-l">実際に使った額</p>${big(G.x)}<p class="kpi-s">最終の予算の${rate(G.x, G.g)}（執行率）${prevX ? `。前の年度から ${esc(signed(G.x - prevX))}` : ''}</p></div>
    <div class="kpi"><p class="kpi-l">使わなかった額</p>${big(G.u)}<p class="kpi-s">ほかに、次の年度へ持ち越した額が ${esc(yen(G.w))}</p></div>
  </section>

  <section class="sec" id="journey">
    ${chapter(1, 'One year of the budget', '予算は、1年のあいだにどう動いた？', `${yearName()}の一般会計です。上の段が「予算がどう作られたか」、下の段が「その予算がどうなったか」。`)}
    <ol class="steps">
      <li><span class="st-no">1</span><p class="st-t">年度のはじめ</p><p class="st-h">計画を立てる</p>${big(G.b, 'sm')}<p class="st-d">区議会で決めた当初予算</p></li>
      <li><span class="st-no">2</span><p class="st-t">年度の途中</p><p class="st-h">計画を直す</p>${big(G.g, 'sm')}<p class="st-d">${G.s >= 0 ? `補正で ${esc(yen(G.s))} を足し、` : `補正で ${esc(yen(-G.s))} を減らし、`}前の年度から ${esc(yen(G.c))} を持ち越し</p></li>
      <li><span class="st-no">3</span><p class="st-t">年度の終わり</p><p class="st-h">実際に使う</p>${big(G.x, 'sm')}<p class="st-d">最終の予算の${rate(G.x, G.g)}</p></li>
      <li><span class="st-no">4</span><p class="st-t">そのあと</p><p class="st-h">残りのゆくえ</p>${big(G.u + G.w, 'sm')}<p class="st-d">次の年度へ ${esc(yen(G.w))}、使わなかった額 ${esc(yen(G.u))}</p></li>
    </ol>
    ${finding(`年度はじめの計画 ${esc(yen(G.b))} は、途中の補正と前の年度からの持ち越しで ${esc(yen(G.g))} になりました（${esc(signed(G.g - G.b))}）。そのうち${rate(G.x, G.g)}を使い、${esc(yen(G.u))} が使われずに残りました。`)}
    <div class="card">
      <div class="filters"><div class="fgroup" role="group" aria-label="見る範囲"><span class="flabel">見る範囲</span><div class="picks" id="jrPick"><button type="button" class="chip pick" data-k="" aria-pressed="true">一般会計ぜんたい</button>${kans.filter(k => KAN_COLOR[k.name]).map(k => `<button type="button" class="chip pick" data-k="${k.code}" aria-pressed="false"><i class="sw" style="--c:${KAN_COLOR[k.name]}"></i>${esc(k.name)}</button>`).join('')}</div></div></div>
      <div id="jrBox"></div>
    </div>
    ${officialOf('exp', '1')}
    ${say('「使わなかった額」は、むだづかいの反対とはかぎらないよ。入札で安く契約できた、見込みより利用が少なかった、工事が次の年度にずれた、などいろいろな理由がある。事業ごとの理由は、このデータからは分からないんだ。')}
    ${nextQ('scenes', '計画との差が大きいのは、どの分野？')}
  </section>

  <section class="sec" id="scenes" data-fold>
    ${chapter(2, 'Life scenes', 'くらしの場面ごとに、計画どおり？', '予算書の区分を、くらしの場面で12に分けなおしました（このサイト独自の分け方です）。')}
    ${finding(`12の場面のうち、年度はじめの計画より多く使ったのは${scOver}場面。差がいちばん大きいのは「${esc(scUp.label)}」（${esc(signed(scUp.x - scUp.b))}）で、計画よりいちばん少なかったのは「${esc(scDown.label)}」（${esc(signed(scDown.x - scDown.b))}）です。`)}
    <p class="chap-open"><button type="button" class="btn plain" data-unfold>くわしく見る ↓</button></p>
    <div class="chap-body"><div class="card">${blLegend()}
      <div class="list plain">${listHead('場面')}${Y.scenes.map((s, k) => `<a class="row s${mExtra(k, 6)}" href="${U(`scene/${s.id}`)}">
        <span class="row-name"><span class="scene-ic sm">${icon(s.icon)}</span><span>${esc(s.label)}<small>${esc(s.desc)}</small></span></span>${bullet(s.b, s.g, s.x, Math.max(...Y.scenes.map(z => Math.max(z.g, z.x))))}
        <span class="row-val tnum">${esc(yen(s.x))}</span><span class="row-plan tnum">${esc(yen(s.b))}</span>${vsPlanCell(s.x, s.b, { g: s.g })}<span class="row-left tnum">${esc(yen(s.u))}</span></a>`).join('')}</div>
      ${mMore(Y.scenes.length, 6, '場面')}
    </div>
    <p class="more"><a class="btn" href="${U('exp')}">予算書の区分（款）でくらべる</a></p>
    </div>${nextQ('gap', '計画とちがったのは、どの事業？')}
  </section>

  <section class="sec" id="gap" data-fold>
    ${chapter(3, 'Plan vs. actual', '計画とちがった事業', '一般会計の事業を、計画とのちがい方で並べました。上位8件です。')}
    ${finding(`一般会計で予算のあった事業 ${num(live.length)}件のうち、年度の途中で生まれたものが ${num(tabs[1].rows.length)}件、次の年度へ持ち越したものが ${num(tabs[4].rows.length)}件、使った額が0円のものが ${num(tabs[5].rows.length)}件。使わなかった額がいちばん大きいのは「${esc(topLeft.n)}」（${esc(yen(topLeft.u))}）です。`)}
    <p class="chap-open"><button type="button" class="btn plain" data-unfold>くわしく見る ↓</button></p>
    <div class="chap-body"><div class="tabs" role="tablist" aria-label="ちがい方">${tabs.map((t, k) => `<button type="button" role="tab" id="tab-${t.id}" aria-controls="panel-${t.id}" aria-selected="${k === 0}" tabindex="${k ? -1 : 0}">${esc(t.label)}<small>${num(t.rows.length)}件</small></button>`).join('')}</div>
    ${tabs.map((t, k) => `<div class="tabpanel card" role="tabpanel" id="panel-${t.id}" aria-labelledby="tab-${t.id}" ${k ? 'hidden' : ''}>
      <p class="lead sm">${esc(t.lead)}</p>${blLegend()}
      <div class="list plain"><div class="row s head" aria-hidden="true"><span>事業</span><span>計画と実際</span><span>実際に使った額</span><span>年度はじめの計画</span><span>最終の予算</span><span>使わなかった額</span></div>${t.rows.slice(0, 8).map((r, k) => prog(r).replace('class="row s plain link"', `class="row s plain link${mExtra(k, 5)}"`)).join('') || '<p class="empty">あてはまる事業はありません。</p>'}</div>
      <p class="more"><a class="btn" href="${U('find')}?side=exp&acc=1${t.f ? `&f=${t.f}` : ''}&sort=${t.sort}">すべて見る（${num(t.rows.length)}件）</a></p></div>`).join('')}
    </div>${nextQ(Y.pols.length ? 'seika' : 'income', Y.pols.length ? 'お金のほかに、成果は届いた？' : '入ってくるお金は、見込みどおり？')}
  </section>

  ${Y.pols.length ? (() => { const S = seikaStats(); return `<section class="sec" id="seika" data-fold>
    ${chapter(4, 'Results', '計画した成果は、どこまで届いた？', `お金のほかに、区は「めざす成果」の目標と実績も報告しています。${Y.pols.length}の施策の成果指標 ${S.inds.length}個を、1つ1マスにしました。`)}
    ${finding(`成果指標 ${S.inds.length}個のうち、区が「目標に届いた（A）」としたのは ${S.c.A}個（${pct(S.c.A, S.inds.length, 0)}）、「目標の8割未満」（C${S.c.D ? '・D' : ''}）は ${S.c.C + S.c.D}個です。`)}
    <p class="chap-open"><button type="button" class="btn plain" data-unfold>くわしく見る ↓</button></p>
    <div class="chap-body"><div class="card"><div class="m-hide">${waffle()}</div>
      <div class="m-only"><div class="gbar" role="img" aria-label="区の区分ごとの成果指標の数">${['A', 'B', 'C', 'D', '―'].filter(k => S.c[k]).map(k => `<i class="gd g-${k === '―' ? 'n' : k}" style="flex:${S.c[k]}">${k}</i>`).join('')}</div>
        <p class="gs-row">${gradeSummary(S.c)}</p><p class="more"><a class="btn" href="${U('seika')}?view=ind">成果指標を1つずつ見る</a></p></div>
      ${gradeLegend()}
      <p class="note">A〜Dは、区が自分で付けた区分です（このサイトの評価ではありません）。成果の目標が報告されているのは、実施計画の施策に入っている事業 ${S.uniq.length}件（区の事業 ${num(S.nProg)}件のうち。使った額では、すべての会計の歳出の${rate(S.x, S.all)}）です。</p>
      ${seikaNote()}
      <p class="more"><a class="btn" href="${U('seika')}">施策ごとに、お金と成果をならべて見る</a></p></div>
    ${say('マスを押すと、指標の名前と目標・実績が出るよ。「いくら使ったか」と「どこまで届いたか」を、ならべて見てみよう。目標の立て方しだいで届きやすさは変わるから、Aの数だけで良い・悪いは決められないよ。')}
    </div>${nextQ('income', '入ってくるお金は、見込みどおり？')}
  </section>`; })() : ''}

  <section class="sec" id="income" data-fold>
    ${chapter(5, 'Revenue', '入ってくるお金は、見込みどおり？', `年度はじめの見込み ${yen(GR.b)} に対して、実際に入った額は ${yen(GR.x)}（一般会計）。`)}
    ${finding(`入ってきたお金は、年度はじめの見込みより ${esc(signed(GR.x - GR.b))}。見込みとの差がいちばん大きいのは「${esc(revGap.name)}」（${esc(signed(revGap.x - revGap.b))}）です。納められていない額は ${esc(yen(GR.w))} あります。`)}
    <p class="chap-open"><button type="button" class="btn plain" data-unfold>くわしく見る ↓</button></p>
    <div class="chap-body"><div class="kpis in">
      <div class="kpi"><p class="kpi-l">実際に入った額</p>${big(GR.x)}<p class="kpi-s">最終の予算の${rate(GR.x, GR.g)}</p></div>
      <div class="kpi"><p class="kpi-l">まだ入っていない額</p>${big(GR.w)}<p class="kpi-s">請求したが、年度末までに納められなかった額</p></div>
      <div class="kpi"><p class="kpi-l">回収をあきらめた額</p>${big(GR.l)}<p class="kpi-s">時効などで請求できなくなった額（不納欠損）</p></div>
    </div>
    <div class="card" data-side="rev">${blLegend(true)}
      <div class="list plain">${listHead('款', true)}${revTop.map((k, n) => nodeRow(k, revMax, GR.x).replace('class="row s"', `class="row s${mExtra(n, 5)}"`)).join('')}</div>
      ${mMore(revTop.length, 5, '区分')}
      ${officialOf('rev', '1')}
      <p class="more"><a class="btn" href="${U('rev')}">入ってくるお金をくわしく</a></p></div>
    </div>${nextQ('result', '1年たって、いくら残った？')}
  </section>

  <section class="sec" id="result" data-fold>
    ${chapter(6, 'Result and savings', '1年の結果と、区の貯金', '入ったお金から、使ったお金を引くと、いくら残った？')}
    ${finding(`入ったお金から使ったお金を引くと ${esc(yen(GR.x - G.x))}。区の貯金（基金）は${Y.fy}年度末で ${esc(yen(fundNow))}${fundPrev != null ? `、前の年度末から ${esc(signed(fundNow - fundPrev))}` : ''}です。`)}
    <p class="chap-open"><button type="button" class="btn plain" data-unfold>くわしく見る ↓</button></p>
    <div class="chap-body"><div class="card">
      <div class="eq"><div><p>実際に入った額</p>${big(GR.x, 'sm')}</div><span>−</span><div><p>実際に使った額</p>${big(G.x, 'sm')}</div><span>＝</span><div class="eq-r"><p>差し引き</p>${big(GR.x - G.x, 'sm')}</div></div>
      ${result ? `<p class="note">この差し引きから、次の年度へ持ち越す事業の財源 ${esc(yen(result.carryFund))} を引いた「実質収支」は ${esc(yen(result.real))} です（${ext(SRC.kessan, '区の決算概要')}）。残ったお金は、次の年度の財源や、基金（貯金）への積み立てにあてられます。</p>` : `<p class="note">残ったお金には、次の年度へ持ち越す事業の財源がふくまれます。残りは、次の年度の財源や、基金（貯金）への積み立てにあてられます。</p>`}
    </div>
    <div class="card"><h3 class="h sm">区の貯金（基金）の残高 <small>各年度末</small></h3>
      <div id="fundChart" class="chart"></div>${legend(funds.series.map(s => ({ name: s.name, color: s.color })))}
      <p class="note">${Y.fy}年度末の基金の残高は ${esc(yen(funds.total(Y.fy)))}${M.result?.[Y.fy]?.debt ? `、借入（特別区債）の残高は ${esc(yen(M.result[Y.fy].debt))}` : ''}。</p>
      ${tableTwin('表で見る', ['基金', ...funds.years.map(y => y + '年度末')], funds.series.map(s => [s.name, ...s.values.map(v => yen(v))]))}
      ${srcNote(`区のオープンデータ ${lk('csv', CSV.kikin, '基金残高')}（説明は ${lk('page', SRC.kboard, '決算見える化ボード')}）。`)}</div>
    <p class="more"><a class="btn" href="${U('trend')}?jump=t-health">収支・貯金・借入・これからを、まとめて見る</a></p>
    </div>${nextQ('katachi', 'お金は、どんな形で払われた？')}
  </section>

  <section class="sec" id="katachi" data-fold>
    ${chapter(7, 'How it was paid', 'どんな形で払った？', '同じお金を「何のために」ではなく「どう払ったか」で分けると、こうなります（一般会計）。')}
    ${finding(`いちばん多い払い方は「${esc(sec[0].name)}」で、実際に使った額の${pct(sec[0].x, secX, 0)}。上位3つ（${esc(sec.slice(0, 3).map(z => z.name).join('・'))}）で${pct(sum(sec.slice(0, 3), z => z.x), secX, 0)}をしめます。`)}
    <p class="chap-open"><button type="button" class="btn plain" data-unfold>くわしく見る ↓</button></p>
    <div class="chap-body"><div class="card"><p class="bl-legend"><span><i class="k-g"></i>最終の予算</span><span><i class="k-x"></i>実際に使った額</span></p>
      <div class="list plain secs">${secHead}${secRows(sec, 10)}</div>
      ${mMore(Math.min(10, sec.length), 5, 'つの払い方')}
      ${srcNote(`事業ごと・節ごとの決算額を足し合わせたもの。区のオープンデータ ${lk('csv', CSV.kexp, '一般会計歳出決算')}から。`)}</div>
    </div>${nextQ('nedan', 'わたしの区民税だと、いくらずつ？')}
  </section>

  ${nedanSection(8, G.x)}

  <section class="sec notice">
    <div class="card warn">
      <h2>読むときに</h2>
      <p>計画より多い・少ないは、良い・悪いではありません。計画どおりでなかった理由（入札の結果、利用の見込みちがい、国の制度の変更、工事の遅れなど）は、区のオープンデータには書かれていません。実施計画の施策については、区が「主要施策の成果」で目標と実績を報告しており、このサイトの「成果」のページで事業とならべて見られます。</p>
      <p class="more">${lk('page', SRC.seika, '主要施策の成果')}　${lk('page', SRC.kessan, '決算概要')}　${lk('page', SRC.kessansho, '決算書（原本）')}</p>
    </div>
  </section>`;

  town(document.getElementById('town'), townPlots(G.x), { mode: 'built', label: '予算のまち。くらしの場面ごとに、実際に使った額を建物の高さで、年度はじめの計画を点線の枠で表した図' });
  stackedCols(document.getElementById('fundChart'), { years: funds.years, series: funds.series, height: 240, label: '基金残高の推移' });
  // 予算の1年: 款を切りかえる
  const pick = document.getElementById('jrPick'), box = document.getElementById('jrBox');
  const drawJr = code => { const n = code ? G.kids.get(Number(code)) : G; box.innerHTML = journeyOf(n, `${n.name}の、予算のなりたちとゆくえ`) + (code ? `<p class="more"><a class="btn" href="${hrefOf(n)}">${esc(n.name)}の中身を見る</a></p>` : ''); };
  pick.addEventListener('click', e => { const b = e.target.closest('.pick'); if (!b) return; pick.querySelectorAll('.pick').forEach(x => x.setAttribute('aria-pressed', x === b)); drawJr(b.dataset.k); });
  drawJr('');
  // タブ
  const tl = app.querySelector('.tabs');
  const sel = b => { tl.querySelectorAll('[role=tab]').forEach(x => { const on = x === b; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; document.getElementById(x.getAttribute('aria-controls')).hidden = !on; }); };
  tl.addEventListener('click', e => { const b = e.target.closest('[role=tab]'); if (b) sel(b); });
  tl.addEventListener('keydown', e => { if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; const all = [...tl.querySelectorAll('[role=tab]')], k = all.indexOf(document.activeElement), n = all[(k + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length]; n.focus(); sel(n); });
  if (matchMedia('(max-width: 640px)').matches && !history.state?.y) app.querySelectorAll('.sec[data-fold]').forEach(x => x.classList.add('fold'));
  wireNedan(G.x); wireHero(); wireWaffle();
  countUp(document.getElementById('heroNum'), G.x / 1e8);
}
function groupFunds() {
  const years = [...new Set(IDX.funds.map(r => r[0]))], names = [...new Set(IDX.funds.map(r => r[1]))];
  const colors = ['var(--bud1)', 'var(--bud2)', 'var(--bud3)'];
  const series = names.map((n, k) => ({ name: n, color: colors[k % 3], values: years.map(y => sum(IDX.funds.filter(r => r[0] === y && r[1] === n), r => r[3])) }));
  return { years, series, total: y => sum(IDX.funds.filter(r => r[0] === y), r => r[3]) };
}

// 年度の途中の補正予算（進行中の年度）。回ごとの額と主な事業、補正の大きい事業
function hoseiSection(no, total) {
  const rounds = HOSEI.rounds, E1 = Y.exp.filter(r => r.a === 1 && r.hs), add = hoseiSum();
  const inRound = (rd, a = 1) => Y.exp.filter(r => r.a === a && r.hs?.some(h => h[0] === rd.no)).map(r => ({ r, v: r.hs.find(h => h[0] === rd.no)[1] }))
    .filter(x => x.v).sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
  const tops = [...E1].filter(r => r.s).sort((x, y) => Math.abs(y.s) - Math.abs(x.s)).slice(0, 8), max = Math.abs(tops[0]?.s) || 1;
  const last = rounds[rounds.length - 1];
  return `<section class="sec" id="hosei">
    ${chapter(no, 'Supplementary budget', '年度の途中で、何を足した？', `当初予算のあと、区議会で議決された補正予算です（${md(last.decided)}までの${rounds.length}回）。一般会計は ${yen(total)} から ${yen(total + add)} になりました。`)}
    ${finding(`いちばん大きく動いたのは「${esc(tops[0].n)}」で、${esc(signed(tops[0].s))}。${(() => { const sp = rounds.flatMap(rd => Object.keys(rd.accounts)).filter(a => a !== '1'); return sp.length ? `特別会計（${[...new Set(sp)].map(a => ACC_SHORT[a]).join('・')}）も補正されています。` : ''; })()}`)}
    <ol class="steps hosei-rounds">
      ${rounds.map(rd => `<li><span class="st-no">${rd.no}</span><p class="st-t">${md(rd.decided)} 議決<small>${esc(rd.session)}</small></p>
        <p class="st-h">${rd.accounts[1] ? `一般会計 ${esc(signed(rd.accounts[1].total))}` : ''}</p>
        <p class="st-d">${inRound(rd).slice(0, 3).map(x => `<a href="${rowHref('exp', x.r, x.r.id)}">${esc(x.r.n)}</a> <span class="nw tnum">${esc(signed(x.v))}</span>`).join('<br>')}</p>
        ${(sp => sp.length ? `<p class="st-d sp">特別会計：${sp.map(([a, g]) => `${esc(ACC_SHORT[a])} <span class="nw tnum">${esc(signed(g.total))}</span>`).join('、')}</p>` : '')(Object.entries(rd.accounts).filter(([a]) => a !== '1'))}</li>`).join('')}
    </ol>
    <div class="card"><h3>補正の大きい事業（一般会計）</h3>
      ${tops.map(r => `<a class="diff ${r.s >= 0 ? 'up' : 'down'}" href="${rowHref('exp', r, r.id)}">
        <span class="diff-name">${esc(r.n)}${r.hn ? '<em class="tag hosei">補正で追加</em>' : ''}<small>${esc(r.kn)} › ${esc(r.mn)} ・ ${esc(r.hs.map(h => `第${h[0]}次`).join('・'))}</small></span>
        <span class="diff-bar"><i style="width:${(Math.abs(r.s) / max * 100).toFixed(1)}%"></i></span>
        <span class="diff-val tnum">${esc(signed(r.s))}<small>${esc(yen(r.b))} → ${esc(yen(r.b + r.s))}</small></span></a>`).join('')}
    </div>
    ${say('補正予算は、年度の途中で起きたことに合わせて、予算を足したり減らしたりすることなんだ。どの回も、区議会で議決されているよ。足した額が大きい・小さいは、良い・悪いとはかぎらないよ。')}
    ${srcNote(`区の${lk('page', HOSEI.src.books, `${wareki(Y.fy)}補正予算（補正予算書）`)}の、歳入歳出補正予算事項別明細書から、事業ごとの補正額を取り出したもの。議決日は区議会の「定例会・臨時会の結果」から。お金の出どころだけを入れかえた補正（財源更正）は、額が0円なので出していません。回ごとの主な内容は ${ext(HOSEI.src.summary, '補正予算概要')} にあります。`)}
    <p class="more"><a class="btn" href="${U('find')}?side=exp&f=hosei&sort=supp">補正のあった事業をすべて見る</a></p>
  </section>`;
}

// ================= ホーム（予算で見る。進行中の年度と、決算のある年度の予算） =================
function homeDraft() {
  const G = Y.tree.exp[1], GR = Y.tree.rev[1], total = G.b, d = delta(G.b, G.p), all = sum(Y.accIds, a => Y.tree.exp[a].b);
  const E1 = Y.exp.filter(r => r.a === 1);
  const nProg = E1.filter(r => r.b > 0).length;
  const kans = kidsOf(G), bigK = kans.filter(k => KAN_COLOR[k.name]), smallK = kans.filter(k => !KAN_COLOR[k.name]);
  const revK = kidsOf(GR), revTop = revK.slice(0, 6), revRest = revK.slice(6);
  const general = sum(Y.rev.filter(r => r.a === 1 && r.z === '一般財源'), r => r.b);
  const between = sum(Y.exp.filter(r => r.n.endsWith('会計繰出金')), r => r.b);
  const prevX = G.h.x[Y.yi - 1], prevY = Y.fy - 1;
  const top = [...E1].sort((a, b) => b.b - a.b)[0];
  const kan = name => kans.find(k => k.name === name), rkan = name => revK.find(k => k.name === name);
  const news = E1.filter(isNew), movedIn = E1.filter(r => !r.p && r.b && moved(r));
  const qa = [
    { q: 'いちばん大きい事業は？', a: `${esc(top.n)}`, n: yen(top.b), sub: `一般会計の${pct(top.b, total)}。${esc(top.kn)}のなかの事業です。`, href: rowHref('exp', top, top.id) },
    { q: '区議会には、いくら？', a: '議会費', n: yen(kan('議会費').b), sub: `区民1人あたり ${num(perCap(kan('議会費').b))}円。議員報酬や議会の運営費です。`, href: hrefOf(kan('議会費')) },
    { q: '職員の給与は、全体のどれくらい？', a: '職員費', n: pct(kan('職員費').b, total), sub: `${yen(kan('職員費').b)}。会計年度任用職員の人件費もここに入ります。`, href: hrefOf(kan('職員費')) },
    { q: '借りたお金の返済は？', a: '公債費', n: yen(kan('公債費').b), sub: `新しく借りる予定の額（特別区債）は ${yen(rkan('特別区債')?.b || 0)} です。`, href: hrefOf(kan('公債費')) },
    { q: '貯金は、いくら取り崩す？', a: '繰入金', n: yen(rkan('繰入金').b), sub: '基金（区の貯金）から一般会計へ入れる予定の額です。', href: hrefOf(rkan('繰入金')) },
    { q: '新しく計上された事業は？', a: `前年度0円 → ${KY()}あり`, n: news.length + '件', sub: `合計 ${yen(sum(news, r => r.b))}。計上先が変わっただけの${movedIn.length}件${Y.exp.some(r => r.g) ? '（給食など）' : ''}は数えていません。`, href: U('find') + '?side=exp&f=new&acc=1' },
  ];
  // 前年度の計画とくらべる。計上先が変わっただけの行は、前の区分の額とくらべ、見かけの増減を出さない
  const diffs = E1.filter(r => !r.mt && !(r.g && !r.mv)).map(r => ({ r, p: effPrev(r), d: r.b - effPrev(r) })).sort((a, b) => b.d - a.d);
  const ups = diffs.slice(0, 6), downs = diffs.slice(-6).reverse(), dmax = Math.max(ups[0].d, -downs[0].d);
  const diffRow = ({ r, p, d: dd }) => `<a class="diff ${dd >= 0 ? 'up' : 'down'}" href="${rowHref('exp', r, r.id)}">
      <span class="diff-name">${esc(r.n)}${moveTag(r)}<small>${esc(r.kn)} › ${esc(r.mn)}</small></span>
      <span class="diff-bar"><i style="width:${(Math.abs(dd) / dmax * 100).toFixed(1)}%"></i></span>
      <span class="diff-val tnum">${esc(signed(dd))}<small>${esc(yen(p))} → ${esc(yen(r.b))}</small></span></a>`;
  const setsu = {};
  for (const [key, list] of Object.entries(Y.sections)) if (key.startsWith('1-')) for (const [n, v] of list) setsu[n] = (setsu[n] || 0) + v;
  const setsuList = Object.entries(setsu).sort((a, b) => b[1] - a[1]), sTop = setsuList.slice(0, 9), sRest = setsuList.slice(9);
  const jumps = [['scenes', 'くらしの場面からさがす'], ['diff', '前の年度の予算からの増減'], ...(hoseiOn() ? [['hosei', '年度の途中の補正予算']] : []), ['flow', 'お金の流れを見る'], ['nedan', '区民税の「ねだん」'], ['gimon', 'みんなのギモン'], ['katachi', '払い方で見る']];

  app.innerHTML = `
  <section class="hero draft">
    <div class="hero-text">
      <p class="eyebrow">${esc(yearName())}当初予算 ／ ${Y.live ? '年度の途中' : '年度はじめの計画'} ／ 非公式</p>
      <h1>世田谷区の、${KY()}の予算<span class="hero-num"><b id="heroNum">${num(total / 1e8)}</b><small>億円</small></span></h1>
      <p class="hero-q">${Y.live ? '区は何に、どれだけ使うつもり？' : '区は何に、どれだけ使うつもりだった？'}</p>
      <p class="lead">${Y.live ? `${Y.fy}年度はまだ途中なので、あるのは年度はじめの計画（当初予算）${hoseiOn() ? `と、年度の途中の補正予算（${HOSEI.rounds.length}回。補正後の一般会計は ${yen(total + hoseiSum())}）` : 'だけ'}です。実際にどう使われたか（決算）は、年度が終わったあとに公表されます。<a href="#/${prevY}/">前の年度の決算を見る</a>`
        : `${Y.fy}年度のはじめに、区議会で決まった計画（当初予算）です。この年度は決算が出ているので、実際にどう使われたかも確かめられます。<a href="${UK('')}">${Y.fy}年度を決算で見る</a>`}</p>
      ${heroCommon(jumps)}
    </div>
    <div class="hero-town">
      <div id="town" class="town"></div>
      ${townLegend()}
      <p class="town-cap">予算のまち（一般会計）。${Y.live ? 'まだ計画の段階なので' : '年度はじめの計画なので'}、建物は設計図（点線）で描いています。高さが金額です。</p>
    </div>
  </section>

  <section class="kpis" aria-label="全体の数字">
    <div class="kpi"><p class="kpi-l">${KY()}の予算（一般会計）</p>${big(total)}<p class="kpi-s">年度はじめの計画（当初予算）。前年度の予算から ${esc(d.text)}</p></div>
    ${Y.hasActual ? `<div class="kpi k-act"><p class="kpi-l">この年度に実際に使った額</p>${big(G.h.x[Y.yi])}<p class="kpi-s">${Y.fy}年度の決算。予算の${rate(G.h.x[Y.yi], total)}。<a href="${UK('')}">決算で見る</a></p></div>`
      : `<div class="kpi"><p class="kpi-l">前年度に実際に使った額</p>${big(prevX)}<p class="kpi-s">${prevY}年度の決算。${KY()}の予算は、これより ${esc(signed(total - prevX))}</p></div>`}
    <div class="kpi"><p class="kpi-l">区民1人あたり</p><span class="bignum"><b>${num(perCap(total))}</b><small>円</small></span><p class="kpi-s">人口 ${num(Y.pop)}人で割った額。予算がついた事業は ${num(nProg)}件</p></div>
    <div class="kpi"><p class="kpi-l">特別会計もあわせると</p>${big(all)}<p class="kpi-s">4つの会計の単純な合計。会計のあいだで回すお金 ${esc(yen(between))} が重なっています</p></div>
  </section>

  ${nedanSection(1, total)}

  <section class="sec" id="flow">
    ${chapter(2, 'Money flow', 'お金はどこから来て、どこへ行く？', `${Y.fy}年度の一般会計 ${yen(total)} の、入ってくるお金（左）と使いみち（右）の計画です。`)}
    <div class="card">
      <div id="flowChart" class="chart flow"></div>
      ${legend([{ name: '使いみちが決まっていないお金（一般財源が中心）', color: REV_G }, { name: '使いみちが決まっているお金（国・都の補助、貯金の取り崩し、借入など）', color: REV_S }])}
      <p class="note">入ってくるお金のうち、使いみちが決まっていない「一般財源」は ${yen(general)}（${pct(general, total)}）。帯にふれると金額が出ます。</p>
      ${tableTwin('表で見る', ['区分', '名前', '金額', '割合'], [
        ...revK.filter(k => k.b).map(k => ['入ってくる', k.name, yen(k.b), pct(k.b, total)]),
        ...kans.map(k => ['使いみち', k.name, yen(k.b), pct(k.b, total)])], 'left2')}
      <p class="more"><a class="btn" href="${U('rev')}">入ってくるお金をくわしく</a><a class="btn" href="${U('exp')}">使いみちをくわしく</a></p>
    </div>
  </section>

  <section class="sec" id="scenes">
    ${chapter(3, 'Life scenes', 'くらしの場面からさがす', '予算書の区分を、くらしの場面で12に分けなおしました（このサイト独自の分け方です。予算書の「款」とは合計がちがいます）。')}
    <div class="scene-grid">
      ${Y.scenes.map(s => `<a class="scene card" href="${U(`scene/${s.id}`)}">
        <span class="scene-ic">${icon(s.icon)}</span>
        <span class="scene-name">${esc(s.label)}</span>
        ${big(s.b, 'sm')}
        <span class="scene-meter"><i style="width:${(s.b / Y.scenes[0].b * 100).toFixed(1)}%"></i></span>
        <span class="scene-sub">1人あたり <b>${num(perCap(s.b))}円</b>・全体の${pct(s.b, total)}</span>
        <span class="scene-desc">${esc(s.desc)}</span></a>`).join('')}
    </div>
  </section>

  <section class="sec" id="gimon">
    ${chapter(4, 'Questions', 'みんなのギモン', '気になるところから。答えを押すと、その中身へ進みます。')}
    <div class="qa-grid">
      ${qa.map(x => `<a class="qa card" href="${x.href}"><p class="qa-q">${esc(x.q)}</p><p class="qa-a">${x.a}</p><p class="qa-n">${esc(x.n)}</p><p class="qa-s">${x.sub}</p><span class="qa-go">中身を見る</span></a>`).join('')}
    </div>
  </section>

  <section class="sec" id="diff">
    ${chapter(5, 'Year on year', '前の年度の予算から、どこを変えた？', `一般会計の事業を、前年度（${prevY}年度）の当初予算とくらべました。増えた順・減った順の上位です。`)}
    <div class="diff-cols">
      <div class="card"><h3><i class="sw" style="--c:var(--up)"></i>増えた事業</h3>${ups.map(diffRow).join('')}</div>
      <div class="card"><h3><i class="sw" style="--c:var(--down)"></i>減った事業</h3>${downs.map(diffRow).join('')}</div>
    </div>
    ${say(`増えた・減ったは、良い・悪いとはかぎらないよ。それと、計上する場所が変わっただけの事業（「区分変更」の印）は、前の場所の額とくらべている。${Y.exp.some(r => r.g === 'kyushoku') ? '給食は、特別会計がなくなって一般会計にまとめられたんだ。' : ''}名前が変わった事業までは追いきれていないから、「0円」は「やめた」とはかぎらないよ。`)}
    ${reorgBox('kyushoku', true)}
    <p class="more"><a class="btn" href="${U('find')}?side=exp&sort=up&acc=1">増減をすべて見る</a><a class="btn" href="${U('find')}?side=exp&f=new&acc=1">新しく計上された事業を見る</a><a class="btn" href="${U('trend')}">計画と実際のうつりかわり</a></p>
  </section>

  ${hoseiOn() ? hoseiSection(6, total) : ''}

  <section class="sec" id="katachi">
    ${chapter(hoseiOn() ? 7 : 6, 'How it is paid', 'どんな形で払う？', '同じお金を「何のために」ではなく「どう払うか」で分けると、こうなります（一般会計）。')}
    <div class="card">
      <div class="list plain">
        ${[...sTop, ['そのほか', sum(sRest, x => x[1])]].map(([n, v]) => `<div class="row plain" data-sec="${esc(n)}">
          <span class="row-name"><span>${esc(n)}<small>${esc(SETSU[n] || sRest.map(x => x[0]).join('、'))}</small></span></span>
          <span class="row-bar"><i style="width:${(v / sTop[0][1] * 100).toFixed(2)}%;--c:${SEQ}"></i></span>
          <span class="row-val tnum">${esc(yen(v))}</span><span class="row-share tnum">${pct(v, total)}</span></div>`).join('')}
      </div>
      ${srcNote(Y.live ? `予算書の「節」の集計。${lk('page', SRC.yosansho, '世田谷区予算・同説明書')}の歳出事項別明細書から。`
        : `区のオープンデータ ${lk('csv', CSV.kexp, '一般会計歳出決算')}に入っている、${Y.fy}年度の「当初予算額」を節ごとに足したもの。`)}
    </div>
  </section>

  <section class="sec notice">
    <div class="card warn">
      <h2>これは「計画」です</h2>
      <p>当初予算は、年度が始まる前に立てる1年間の計画です。${hoseiOn() ? `${Y.fy}年度は、これまでに${HOSEI.rounds.length}回補正されています（発見6）。` : '年度の途中で補正されることがあり、'}<b>実際に使った額は「決算」で確かめます</b>。${Y.live ? `${Y.fy}年度の決算は、年度が終わったあとに公表されます。` : `${Y.fy}年度は、決算が出ています。`}</p>
      <p class="more">${Y.live ? `<a class="btn" href="#/${prevY}/">${prevY}年度の決算を見る</a>` : `<a class="btn" href="${UK('')}">${Y.fy}年度を決算で見る</a>`}</p>
    </div>
  </section>`;

  town(document.getElementById('town'), townPlots(total), { mode: 'draft', label: '予算のまち。くらしの場面ごとの予算額を建物の高さで表した図' });
  flow(document.getElementById('flowChart'), {
    total, centerLabel: `一般会計  ${yen(total)}`, label: '一般会計の歳入と歳出の流れ',
    left: [...revTop.map(k => ({ name: k.name, v: k.b, color: colorOf(k), note: glossOf(k) })),
      { name: 'そのほか', v: sum(revRest, k => k.b), color: OTHER, note: revRest.filter(k => k.b).map(k => k.name).join('、') }],
    right: [...bigK.map(k => ({ name: k.name, v: k.b, color: KAN_COLOR[k.name], note: glossOf(k) })),
      { name: 'そのほか', v: sum(smallK, k => k.b), color: OTHER, note: smallK.map(k => `${k.name} ${yen(k.b)}`).join('、') }],
  });
  wireNedan(total); wireHero();
  countUp(document.getElementById('heroNum'), total / 1e8);
}

// 予算書の「款」と、くらしの場面の対応（どちらのページからも、ちがいを確かめられるようにする）
function kanSceneTable(kans, focusScene) {
  return `<div class="table-wrap"><table class="left2 cmp"><thead><tr><th>予算書の款</th><th>場面への分け方</th><th>${Y.settled ? '実際に使った額' : '金額'}</th></tr></thead><tbody>${kans.map(k => {
    const groups = new Map();
    for (const o of kidsOf(k).filter(V)) {
      const by = new Map();
      for (const m of kidsOf(o).filter(V)) { const sc = m.rows[0].sc; (by.get(sc) ?? by.set(sc, []).get(sc)).push(m); }
      for (const [sc, ms] of by) {
        const g = groups.get(sc) ?? groups.set(sc, { v: 0, parts: [] }).get(sc);
        g.v += sum(ms, V);
        g.parts.push(by.size === 1 ? o.name : `${o.name}のうち ${ms.map(m => m.name).join('・')}`);
      }
    }
    const list = [...groups].sort((a, b) => (b[0] === focusScene) - (a[0] === focusScene) || b[1].v - a[1].v);
    return list.map(([sc, g], i) => `<tr class="${sc === focusScene ? 'on' : ''}">${i === 0 ? `<th rowspan="${list.length}"><a href="${hrefOf(k)}">${esc(k.name)}</a><small>${esc(yen(V(k)))}</small></th>` : ''}
      <td><a href="${U(`scene/${sc}`)}">${esc(Y.sceneBy[sc].label)}</a>${sc === focusScene ? '（この場面）' : ''}<small>${esc(list.length === 1 ? 'この款のすべて' : g.parts.join('、'))}</small></td><td>${esc(yen(g.v))}</td></tr>`).join('');
  }).join('')}</tbody></table></div>`;
}

// ================= つかいみち／どこから（区分をたどる） =================
function pageTree(side, parts, q) {
  const a = Number(parts[0]) || 1, root = Y.tree[side][a] || Y.tree[side][1];
  let node = root;
  for (const c of parts.slice(1)) { const k = node.kids.get(Number(c)); if (!k) break; node = k; }   // 年度によって無い区分は、ある所まで
  const path = pathOf(node), acc = root.code, accTotal = V(root), color = colorOf(node), mv = nodeMove(node);
  const isExp = side === 'exp', rev = !isExp, title = isExp ? 'つかいみち' : 'どこから', S = Y.settled;
  const kids = kidsOf(node), gloss = glossOf(node), rowsAll = leafRows(node);
  const levelName = { acct: '会計', kan: '款', kou: '項', moku: '目' }[node.level];
  const official = officialOf(side, node.level === 'acct' ? String(acc) : node.level === 'kan' ? `${acc}/${node.name}` : '-');
  const gids = S ? [] : [...new Set(rowsAll.map(r => r.g).filter(Boolean))];
  const otherMoves = S ? 0 : rowsAll.filter(r => (r.mv || r.mt) && !r.g).length;
  const max = Math.max(...kids.map(k => Math.max(k.b, k.g || 0, k.x || 0)), 1);

  // 金額がどこにも無い区分（データ上の行だけがある）は、並べない。「実際の額が0円」とは分けて数える
  const live = kids.filter(k => k.b || k.g || k.x || k.p), zeroV = live.filter(k => !V(k)).length, hasArea = live.some(V);
  const yobi = S && isExp && yobiNode(node);
  let body = '';
  if (node.level !== 'moku') {
    body = `<section class="sec tight"><h2 class="h">内訳 <small>${live.length}区分${zeroV ? `（うち、${S ? (rev ? '実際に入った額' : '実際に使った額') : `${KY()}の予算`}が0円 ${zeroV}区分）` : ''}</small>${hasArea ? '<a class="h-link" href="#kids-list" data-scroll="kids-list">一覧で見る ↓</a>' : ''}</h2>
      ${hasArea ? '<div id="tm" class="treemap"></div>' : `<p class="note">${S ? (rev ? '実際に入った額' : '実際に使った額') : `${KY()}の予算`}が0円のため、面積の図はありません。${yobi ? '予備費は、ほかの費目へ回して使うお金です。' : ''}</p>`}
      <div class="list card" id="kids-list" tabindex="-1">${S ? blLegend(rev) : ''}${listHead({ acct: '款', kan: '項', kou: '目' }[node.level], rev)}${live.map(k => nodeRow(k, S ? max : (V(live[0]) || 1), V(node) || 1)).join('')}</div>
      ${kids.length > live.length ? `<p class="note">ほかに、金額がどこにも入っていない区分が${kids.length - live.length}つあります（区のデータに行だけがあるもの）。</p>` : ''}
      ${node.level === 'acct' && isExp && acc === 1 ? srcNote('色は款ごとに固定しています。小さい5つの款（公債費・産業経済費・議会費・予備費・諸支出金）はグレーです。') : ''}
      ${rev && acc === 1 ? legend([{ name: '使いみちが決まっていないお金（一般財源）が中心', color: REV_G }, { name: '使いみちが決まっているお金（特定財源）が中心', color: REV_S }]) : ''}</section>
      ${isExp && acc === 1 && node.level === 'kan' ? `<section class="sec tight"><h2 class="h">くらしの場面では、どこに入る？</h2>
        <div class="card"><p class="lead sm">ホームの「くらしの場面」は、予算書の区分をこのサイト独自に分けなおしたものです。この款は、次の場面に分かれています。</p>${kanSceneTable([node])}</div></section>` : ''}`;
  } else if (isExp) {
    const rows = [...node.rows].sort((x, y) => V(y) - V(x)), pmax = Math.max(...rows.map(r => Math.max(r.b, r.g || 0, r.x || 0)), 1);
    const active = rows.filter(V).length;
    const sec = S ? secTotals(rows) : (Y.sections[path.map(x => x.code).join('-')] || []);
    body = `<section class="sec tight"><h2 class="h">事業 <small>${S ? `使った額のある事業 ${active}件${rows.length > active ? `・0円 ${rows.length - active}件` : ''}` : `${KY()}の予算あり ${active}件${rows.length > active ? `・0円 ${rows.length - active}件` : ''}`}</small></h2>
      ${S ? blLegend() : ''}
      <div class="progs">${rows.map(r => progRow(r, pmax, q.hl === r.id)).join('')}</div></section>
      ${sec.length ? `<section class="sec tight"><h2 class="h">支払いのかたち <small>この目ぜんたい</small></h2>
      <div class="card">${S ? `<div class="list plain secs">${secHead}${secRows(sec)}</div>
        <p class="note">事業ごとの払い方は、それぞれの事業を開くと見られます。</p>`
      : `<div class="list plain">${[...sec].sort((x, y) => y[1] - x[1]).map(([n, v]) => `<div class="row plain" data-sec="${esc(n)}">
        <span class="row-name"><span>${esc(n)}<small>${esc(SETSU[n] || '')}</small></span></span>
        <span class="row-bar"><i style="width:${(v / Math.max(...sec.map(x => x[1])) * 100).toFixed(2)}%;--c:${color}"></i></span>
        <span class="row-val tnum">${esc(yen(v))}</span><span class="row-share tnum">${pct(v, sum(sec, x => x[1]))}</span></div>`).join('')}</div>
      <p class="note">事業ごとの内訳ではなく、この「目」ぜんたいの内訳です。${Y.live ? '事業ごとの払い方は、決算が出ると分かります。' : `事業ごとの払い方（実際の額）は、<a href="${UK(`exp/${path.map(x => x.code).join('/')}`)}">決算で見る</a>と分かります。`}</p>
      ${srcNote(sec[0][2] ? `${lk('pdf', `${PDF}#page=${sec[0][2]}`, `予算書の${sec[0][2]}ページ`)}（${wareki(Y.fy)}世田谷区予算・同説明書、歳出事項別明細書、目「${esc(node.name)}」）から。`
        : `区のオープンデータ ${lk('csv', CSV.kexp, '一般会計歳出決算')}に入っている、${Y.fy}年度の「当初予算額」を節ごとに足したもの。`)}`}</div></section>` : ''}`;
  } else {
    // 歳入の明細。同じ名前の明細が並ぶことがあるので、番号と「あてる事業」でちがいを示す
    const groups = new Map();
    for (const r of node.rows) (groups.get(r.s) ?? groups.set(r.s, []).get(r.s)).push(r);
    const gl = [...groups].map(([s, rows]) => ({ s, rows: rows.sort((x, y) => V(y) - V(x)), v: sum(rows, V) })).sort((x, y) => y.v - x.v);
    const rmax = Math.max(...node.rows.map(r => Math.max(r.b, r.g || 0, r.x || 0)), 1), active = node.rows.filter(V).length;
    const sameName = r => node.rows.filter(x => x.s === r.s && x.n === r.n);
    body = `<section class="sec tight"><h2 class="h">明細 <small>${S ? '実際に入った額のある明細' : `${KY()}の予算あり`} ${active}件${node.rows.length > active ? `・0円 ${node.rows.length - active}件` : ''}</small></h2>
      ${S ? blLegend(true) : ''}
      ${gl.map(g => {
        const mvRows = S ? [] : g.rows.filter(r => r.mv);
        const hg = !S && g.rows.every(r => r.hn);     // 補正予算で加わった明細のまとまりは、補正の合計を出す
        return `<div class="card revgroup"><h3>${esc(g.s)} <small>${hg ? `補正 ${esc(signed(sum(g.rows, r => r.s2)))}` : esc(yen(g.v))}</small></h3>
        ${mvRows.length ? `<p class="note mvnote"><em class="tag mv">番号変更</em>区のデータ上の番号が変わった明細があります（新しい収入・なくなった収入ではありません）。同じ名前どうしを合わせると、${Y.fy - 1}年度 ${esc(yen(sum(mvRows, r => r.p)))}（${mvRows.filter(r => r.p).length}件）→ ${Y.fy}年度 ${esc(yen(sum(mvRows, r => r.b)))}（${mvRows.filter(r => r.b).length}件）です。</p>` : ''}
        ${g.rows.map(r => {
          const twins = sameName(r).length;
          const name = `<span class="row-name"><span>${esc(r.n)}${moveTag(r)}${S ? '' : hoseiTag(r)}<small>${esc(r.dp)}${r.z ? ` ・ ${esc(r.z)}` : ''}${r.hn ? ' ・ 補正予算書の明細' : ` ・ 歳入番号 ${esc(r.no)}`}${twins > 1 && !r.hn ? `（同じ名前の明細が${twins}件あります）` : ''}</small>
            ${!S && r.hto ? `<small class="to">補正であてる事業: ${r.hto.map(t => t.length > 1 ? `<a href="${U(`exp/${t[1]}/${t[2]}/${t[3]}/${t[4]}`)}?hl=${encodeURIComponent(t[5])}">${esc(t[0])}</a>` : esc(t[0])).join('、')}</small>` : ''}
            ${r.pn ? `<small class="to">関係する事業: ${r.pe ? `<a href="${U(`exp/${r.pe[0]}/${r.pe[1]}/${r.pe[2]}/${r.pe[3]}`)}?hl=${encodeURIComponent(r.pe[4])}">${esc(r.pn)}</a>（使いみちの側へ）` : esc(r.pn)}</small>` : ''}
            ${r.dps ? `<small class="to">担当: ${esc(r.dps.slice(0, 6).join('、'))}${r.dps.length > 6 ? ` ほか${r.dps.length - 6}部署` : ''}。区のデータでは部署ごと・予算と実績で別の行ですが、同じ歳入番号を1件にまとめています。</small>` : ''}
            ${r.to ? `<small class="to">あてる事業: ${r.to.map(t => t.length > 1 ? `<a href="${U(`exp/${t[1]}/${t[2]}/${t[3]}/${t[4]}`)}?hl=${encodeURIComponent(t[5])}">${esc(t[0])}</a>` : esc(t[0])).join('、')}${r.pg ? ` ・ ${ext(`${PDF}#page=${r.pg}`, `予算書PDF ${r.pg}ページ`)}` : ''}</small>` : ''}</span></span>`;
          return S ? `<div class="row s plain rev ${q.hl === r.id ? 'hl' : ''}" id="r-${esc(r.id)}">${name}${bullet(r.b, r.g, r.x, rmax)}
            <span class="row-val tnum">${esc(yen(r.x))}</span><span class="row-plan tnum">${esc(yen(r.b))}</span>${vsPlanCell(r.x, r.b, { rev: true })}<span class="row-left tnum">${esc(yen(r.w))}</span></div>`
          : `<div class="row plain rev ${q.hl === r.id ? 'hl' : ''}" id="r-${esc(r.id)}">${name}
            <span class="row-bar"><i style="width:${(r.b / rmax * 100).toFixed(2)}%;--c:${acc !== 1 ? SEQ : r.z === '一般財源' ? REV_G : REV_S}"></i></span>
            <span class="row-val tnum">${esc(yen(r.b))}</span><span class="row-delta">${rowDelta(r)}</span></div>`;
        }).join('')}</div>`;
      }).join('')}
      ${S ? '' : '<p class="note">「あてる事業」は、予算書の歳入明細に書かれている関係です。その収入の全額がその事業に使われる、という意味ではありません。</p>'}</section>`;
  }

  // この区分のデータから言えること（いちばん大きいもの、計画との差がいちばん大きいもの）
  const items = node.level === 'moku' ? node.rows.filter(r => r.b || r.g || r.x || r.p).map(r => ({ name: r.n, b: r.b, x: r.x, p: r.p, u: rev ? r.w : r.u, v: V(r), mv: moved(r) })) : live.map(k => ({ name: k.name, b: k.b, x: k.x, p: k.p, u: rev ? k.w : k.u, v: V(k), mv: !!nodeMove(k) }));
  let know = '';
  if (items.length > 1 && !yobi) {
    const top = [...items].sort((a, b) => b.v - a.v)[0], unit = node.level === 'moku' ? (rev ? '明細' : '事業') : '区分', cnt = node.level === 'moku' ? '件' : 'つ';
    if (S) {
      const gap = [...items].sort((a, b) => Math.abs(b.x - b.b) - Math.abs(a.x - a.b))[0], left = [...items].sort((a, b) => b.u - a.u)[0];
      know = finding(`${unit} ${items.length}${cnt}のうち、いちばん大きいのは「${esc(top.name)}」（${esc(yen(top.v))}、ぜんたいの${pct(top.v, V(node), 0)}）。年度はじめの${rev ? '見込み' : '計画'}との差がいちばん大きいのは「${esc(gap.name)}」（${esc(signed(gap.x - gap.b))}）${left.u > 0 ? `、${rev ? 'まだ入っていない額' : '使わなかった額'}がいちばん大きいのは「${esc(left.name)}」（${esc(yen(left.u))}）` : ''}です。`);
    } else {
      const ch = items.filter(z => !z.mv), up = [...ch].sort((a, b) => (b.b - b.p) - (a.b - a.p))[0], down = [...ch].sort((a, b) => (a.b - a.p) - (b.b - b.p))[0];
      know = finding(`${unit} ${items.length}${cnt}のうち、いちばん大きいのは「${esc(top.name)}」（${esc(yen(top.v))}、ぜんたいの${pct(top.v, V(node), 0)}）。${up && up.b > up.p ? `前の年度の予算からいちばん増えたのは「${esc(up.name)}」（${esc(signed(up.b - up.p))}）` : ''}${down && down.b < down.p ? `、いちばん減ったのは「${esc(down.name)}」（${esc(signed(down.b - down.p))}）` : ''}${ch.length ? 'です。' : ''}区分が変わっただけの行は、のぞいています。`);
    }
  }
  const d = delta(node.b, node.p);
  const prevX = node.h?.x?.[Y.yi - 1];
  const facts = S ? (isExp ? `
      <div><dt>年度はじめの計画に対して</dt><dd>${node.b ? vsPlan(node.x, node.b, { d: 1 }) : '計画なし（途中で追加）'}</dd></div>
      <div><dt>最終の予算に対して（執行率）</dt><dd>${rate(node.x, node.g)}</dd></div>
      <div><dt>使わなかった額</dt><dd>${esc(yen(node.u))}</dd></div>
      <div><dt>次の年度へ持ち越した額</dt><dd>${esc(yen(node.w))}</dd></div>
      <div><dt>区民1人あたり</dt><dd>${num(perCap(node.x))}円</dd></div>
      <div><dt>前の年度に使った額から</dt><dd>${prevX ? esc(delta(node.x, prevX).text) : '—'}</dd></div>` : `
      <div><dt>年度はじめの見込みに対して</dt><dd>${node.b ? vsPlan(node.x, node.b, { rev: true, d: 1 }) : '見込みなし'}</dd></div>
      <div><dt>請求した額（調定額）</dt><dd>${esc(yen(node.t))}</dd></div>
      <div><dt>まだ入っていない額</dt><dd>${esc(yen(node.w))}</dd></div>
      <div><dt>回収をあきらめた額</dt><dd>${esc(yen(node.l))}</dd></div>
      <div><dt>区民1人あたり</dt><dd>${num(perCap(node.x))}円</dd></div>
      <div><dt>前の年度に入った額から</dt><dd>${prevX ? esc(delta(node.x, prevX).text) : '—'}</dd></div>`) : `
      ${node.level !== 'acct' ? `<div><dt>${esc(ACC_SHORT[acc])}のうち</dt><dd>${pct(node.b, accTotal)}</dd></div>` : ''}
      <div><dt>区民1人あたり</dt><dd>${num(perCap(node.b))}円</dd></div>
      <div><dt>前年度（${Y.fy - 1}年度）の予算から</dt><dd>${mv === 'in' ? `区分変更（この区分は${KY()}から）` : mv === 'out' ? '別の区分へ移りました' : esc(d.text)}</dd></div>
      <div><dt>${isExp ? '前年度に実際に使った額' : '前年度に実際に入った額'}</dt><dd>${prevX != null ? esc(yen(prevX)) : '—'}</dd></div>
      ${Y.hasActual && node.h?.x?.[Y.yi] != null ? `<div><dt>この年度に実際に${isExp ? '使った' : '入った'}額</dt><dd>${esc(yen(node.h.x[Y.yi]))}<small class="raw">予算の${rate(node.h.x[Y.yi], node.b)}</small></dd></div>` : ''}`;

  app.innerHTML = `
  <div class="page" data-side="${side}">
    <nav class="acc-tabs" aria-label="会計の切りかえ">${Y.accIds.map(id => `<a href="${U(`${side}/${id}`)}" ${id === acc ? 'aria-current="true"' : ''}>${esc(ACC_SHORT[id])}<small>${esc(yen(V(Y.tree[side][id])))}</small></a>`).join('')}</nav>
    <nav class="crumbs" aria-label="現在地"><a href="${U(side)}">${title}</a>${path.map((n, i) => i === path.length - 1 ? `<span aria-current="page">${esc(n.name)}</span>` : `<a href="${hrefOf(n)}">${esc(n.name)}</a>`).join('')}</nav>
    <section class="node card" style="--c:${color}">
      <div class="node-main">
        <p class="eyebrow"><i class="sw" style="--c:${color}"></i>${isExp ? '歳出' : '歳入'}・${levelName}${acc !== 1 && node.level !== 'acct' ? `（${esc(ACC_SHORT[acc])}の会計）` : ''}</p>
        <h1>${esc(node.name)}</h1>
        ${gloss ? `<p class="lead">${esc(gloss)}</p>` : ''}
        ${yearTag()}
        ${yobi ? `<p class="big-l">ほかの費目へ回した額（充用）</p>${big(Math.max(0, -node.f), 'xl')}
        <div class="trio"><div class="t-b"><p>用意した額</p>${big(node.b + Math.max(0, node.s), 'sm')}<small>年度はじめ ${esc(yen(node.b))}${node.s > 0 ? ` ＋ 途中で ${esc(yen(node.s))}` : ''}</small></div>
          <div class="t-x"><p>ほかの費目へ回した額</p>${big(Math.max(0, -node.f), 'sm')}<small>回した先で使われる</small></div>
          <div class="t-u"><p>残った額</p>${big(node.u, 'sm')}<small>使わなかった額（不用額）</small></div></div>
        <p class="note">予備費は、予定していなかった支出にそなえるお金です。予備費そのものからは支払わず、必要になった費目へ回して使うので、決算書の「使った額」は0円になります。どの事業へ回したかは、${lk('page', Y.seika?.src.page || SRC.seika, '主要施策の成果')}の「3.予算の執行実績」にある予備費充用の表に載っています。</p>`
        : `${S ? `<p class="big-l">${isExp ? '実際に使った額' : '実際に入った額'}</p>` : ''}
        ${big(V(node), 'xl')}
        ${S ? trio(node, rev) : ''}
        <dl class="facts">${facts}<div><dt>くわしい額</dt><dd>${money(V(node))}</dd></div></dl>`}
        ${official}
        ${otherLens(`${side}/${path.map(x => x.code).join('/')}`)}
      </div>
      <div class="node-hist">
        <h2 class="h sm">計画と実際のうつりかわり <small>${HY[0]}年度から</small></h2>
        <div id="hist" class="chart"></div>
        ${node.h ? histLegend(rev) + histTable(node.h) : '<p class="note">年度をまたいだ推移のデータがありません。</p>'}
      </div>
    </section>
    ${S && isExp ? `<section class="sec tight"><h2 class="h">予算の1年 <small>${esc(yearName())}</small></h2><div class="card">${journeyOf(node, `${node.name}の、予算のなりたちとゆくえ`)}</div></section>` : ''}
    ${know}
    ${gids.map(g => reorgBox(g)).join('')}
    ${otherMoves ? `<p class="note mvnote"><em class="tag mv">区分変更</em>この区分には、計上する場所（項・目）が変わった事業が${otherMoves}件あります。区分ごとの前年度との差には、その移動による見かけの増減がふくまれます。</p>` : ''}
    ${body}
    ${srcNote(S ? `出典: 世田谷区オープンデータ ${lk('csv', isExp ? CSV.kexp : CSV.krev, isExp ? '一般会計歳出決算' : '一般会計歳入決算')}の ${Y.fy}年度の行（押すとファイルが開きます）。ファイルの説明は ${lk('page', SRC.kboard, '決算見える化ボード')}。`
      : `出典: 世田谷区オープンデータ ${lk('csv', isExp ? CSV.bexp : CSV.brev, isExp ? '一般会計歳出予算' : '一般会計歳入予算')}の ${Y.fy}年度・当初の行（押すとファイルが開きます）。ファイルの説明は ${lk('page', SRC.board, '予算の見える化ボード')}。当初予算（計画）の額で、実際の支出・収入ではありません。`)}
  </div>`;

  drawHist(document.getElementById('hist'), node.h, node.name, rev);
  if (node.level !== 'moku' && hasArea) treemap(document.getElementById('tm'), live.map(k => ({ name: k.name, v: V(k), color: colorOf(k), href: hrefOf(k),
    sub: S ? vsPlanWords(k.x, k.b, { rev, d: 0 }) : '',
    tip: S ? `${k.name}\n${rev ? '実際に入った額' : '実際に使った額'} ${yen(k.x)}\n${rev ? '年度はじめの見込み' : '年度はじめの計画'} ${yen(k.b)}${k.b ? `（${vsPlanWords(k.x, k.b, { rev })}）` : ''}` : `${k.name}\n${yen(k.b)}（${pct(k.b, node.b)}）\n前年度の計画から ${nodeMove(k) ? '区分変更' : delta(k.b, k.p).text}` })), { label: `${node.name}の内訳。面積が金額を表す`, restTarget: 'kids-list' });
  const hl = q.hl && (document.getElementById('p-' + q.hl) || document.getElementById('r-' + q.hl));
  if (hl) {
    if (hl.tagName === 'DETAILS') { hl.open = true; drawProg(hl); }
    // 上のグラフが描かれると位置がずれるので、少しおいてもう一度合わせる
    if (!history.state?.y) for (const t of [30, 200, 600]) setTimeout(() => { if (location.hash.includes(encodeURIComponent(q.hl)) || location.hash.includes(q.hl)) underHeader(hl); }, t);
  }
}

// 事業1件（開くと、くわしい情報）
function progRow(r, max, open) {
  const sub = [r.y && r.y !== r.n ? r.y : '', r.dp].filter(Boolean).join(' ・ ');
  const name = `<span class="row-name"><span>${esc(r.n)}${r.j ? '<em class="tag">重点</em>' : ''}${Y.settled ? flagTags(r) : moveTag(r) + hoseiTag(r)}<small>${esc(sub)}</small></span></span>`;
  return `<details class="prog card" id="p-${esc(r.id)}" data-id="${esc(r.id)}" data-a="${r.a}" ${open ? 'open' : ''}>
    <summary class="${Y.settled ? 's' : ''}">${name}${Y.settled ? `${bullet(r.b, r.g, r.x, max)}
      <span class="row-val tnum${isYobi(r) ? ' yobi' : ''}">${isYobi(r) ? esc(yen(Math.max(0, -r.f))) : esc(yen(r.x))}</span><span class="row-plan tnum">${esc(yen(r.b))}</span>${isYobi(r) ? '<span class="row-rate tnum na">—</span>' : vsPlanCell(r.x, r.b, { g: r.g })}<span class="row-left tnum">${esc(yen(r.u))}</span>`
      : `<span class="row-bar"><i style="width:${(r.b / max * 100).toFixed(2)}%;--c:${r.a === 1 ? (KAN_COLOR[r.kn] || OTHER) : SEQ}"></i></span>
      <span class="row-val tnum">${esc(yen(r.b))}</span><span class="row-delta">${rowDelta(r)}</span>`}</summary>
    <div class="prog-body"></div>
  </details>`;
}
// 年度ごとに、計画（枠）と実際（ぬり）を並べた小さなグラフ
function pairBars(h, name) {
  const max = Math.max(...h.b.map(v => v || 0), ...h.x.map(v => v || 0), 1);
  return `<div class="pairs" role="img" aria-label="${esc(name)}の、年度ごとの計画と実際" data-hb="${h.b.map(v => v ?? '').join(',')}" data-hx="${h.x.map(v => v ?? '').join(',')}">${HY.map((y, i) => `<div class="pb ${y === Y.fy ? 'now' : ''}" tabindex="0" data-i="${i}" data-tip="${y}年度（${wareki(y)}）\n年度はじめの計画 ${h.b[i] == null ? 'なし' : yen(h.b[i])}\n実際に使った額 ${h.x[i] == null ? (y > DEFAULT_YEAR ? 'まだありません' : 'なし') : yen(h.x[i])}">
    <div class="pb-bars"><i class="pb-b" style="height:${h.b[i] ? Math.max(2, h.b[i] / max * 100).toFixed(1) : 0}%"></i><i class="pb-x" style="height:${h.x[i] ? Math.max(2, h.x[i] / max * 100).toFixed(1) : 0}%"></i></div><span>${String(y).slice(2)}</span></div>`).join('')}</div>
    <p class="bl-legend"><span><i class="k-pb"></i>年度はじめの計画</span><span><i class="k-x"></i>実際に使った額</span></p>`;
}
function drawProg(el) {
  const body = el.querySelector('.prog-body');
  if (body.dataset.done) return;
  body.dataset.done = '1';
  const r = Y.exp.find(x => x.id === el.dataset.id && String(x.a) === el.dataset.a);
  const pairs = r.h ? pairBars(r.h, r.n) : '';
  const kind = PROGRAM_KIND[r.t];
  const common = `<div><dt>担当</dt><dd>${esc(r.dp || '—')}</dd></div>
      <div><dt>予算書での位置</dt><dd>${esc([r.kn, r.on, r.mn, r.d, r.y].filter(Boolean).join(' › '))}</dd></div>
      <div><dt>区の分類</dt><dd>${esc(r.t || '—')}${kind ? `<small class="raw">${esc(kind)}</small>` : ''}</dd></div>
      ${r.j ? `<div><dt>区の重点政策</dt><dd>${esc(r.j)}</dd></div>` : ''}`;
  if (Y.settled) {
    const smax = Math.max(...r.sec.map(s => Math.max(s[2], s[3])), 1);
    const yobi = isYobi(r);
    const story = yobi ? `予備費は、予定していなかった支出にそなえて用意しておくお金です。年度はじめに ${yen(r.b)} を用意し${r.s > 0 ? `、途中で ${yen(r.s)} を足し` : ''}、そのうち ${yen(Math.max(0, -r.f))} をほかの費目へ回しました（充用）。回した先で使われるので、予備費そのものの「使った額」は0円になります。残った額は ${yen(r.u)} です。`
      : !r.b && r.g ? `年度はじめの計画にはなく、年度の途中で ${yen(r.g)} の予算がつきました（${[r.s > 0 && `補正 ${yen(r.s)}`, r.c > 0 && `前の年度からの持ち越し ${yen(r.c)}`, r.f > 0 && `流用・予備費 ${yen(r.f)}`].filter(Boolean).join('、')}）。そのうち ${yen(r.x)} を使いました。`
      : `年度はじめの計画は ${yen(r.b)}。${r.g !== r.b ? `途中の増減と持ち越しを合わせた最終の予算は ${yen(r.g)}。` : ''}実際に使ったのは ${yen(r.x)} で、${vsPlanWords(r.x, r.b)}でした。${r.w ? `${yen(r.w)} を次の年度へ持ち越しました。` : ''}${r.u > 0 ? `使わなかった額は ${yen(r.u)} です。` : ''}`;
    body.innerHTML = `
      <p class="yr">${esc(yearName())}決算</p>
      <p class="story">${esc(story)}</p>
      ${journeyOf(r, `${r.n}の、予算のなりたちとゆくえ`)}
      ${r.sk ? seikaBlock(r) : ''}
      <h4 class="sub-h">年度ごとの、計画と実際</h4>${pairs}
      <dl class="facts wide">
        ${yobi ? `<div><dt>年度はじめに用意した額</dt><dd>${money(r.b)}</dd></div>
        ${r.s ? `<div><dt>途中で足した額（補正）</dt><dd>${money(r.s)}</dd></div>` : ''}
        <div><dt>ほかの費目へ回した額（充用）</dt><dd>${money(Math.max(0, -r.f))}</dd></div>
        <div><dt>残った額</dt><dd>${money(r.u)}</dd></div>` : `<div><dt>年度はじめの計画</dt><dd>${money(r.b)}</dd></div>
        <div><dt>最終の予算</dt><dd>${money(r.g)}</dd></div>
        <div><dt>実際に使った額</dt><dd>${money(r.x)}</dd></div>
        <div><dt>最終の予算に対して（執行率）</dt><dd>${rate(r.x, r.g)}</dd></div>
        <div><dt>区民1人あたり</dt><dd>${num(perCap(r.x))}円</dd></div>`}
        ${common}
      </dl>
      ${r.sec.length ? `<h4 class="sub-h">この事業の、支払いのかたち</h4>
        <div class="list plain secs">${secHead}${r.sec.map(([n, dn, g, x]) => `<div class="row s plain" data-sec="${esc(n)}">
          <span class="row-name"><span>${esc(n)}${dn ? ` › ${esc(dn)}` : ''}${SETSU[n] ? `<small>${esc(SETSU[n])}</small>` : ''}</span></span>${bullet(0, g, x, smax)}
          <span class="row-val tnum">${esc(yen(x))}</span><span class="row-plan tnum">${esc(yen(g))}</span><span class="row-rate tnum">${rate(x, g, 0)}</span><span class="row-left tnum">${esc(yen(g - x))}</span></div>`).join('')}</div>` : ''}
      ${r.sk ? '' : seikaBlock(r)}
      <div class="srcs"><h4>原資料で確かめる</h4>
        <ul>
          <li>${lk('csv', CSV.kexp, '区のオープンデータ「一般会計歳出決算」')}：年度 ${Y.fy}・事業番号 ${esc(r.id)}・事業名「${esc(r.n)}」の行（節ごとに分かれています）。押すとファイルが開きます。説明は ${lk('page', SRC.kboard, '決算見える化ボード')}。</li>
          <li>${lk('page', SRC.kessansho, '決算書')}：${wareki(Y.fy)}の決算書をひらき、歳入歳出決算事項別明細書の ${esc(r.kn)} › ${esc(r.on)} › ${esc(r.mn)} をさがします（ページ番号までは案内できません）。</li>
          ${(r.sk || []).map(no => { const p = Y.polBy[no]; return `<li>${lk('pdf', pdfOf(p), `主要施策の成果「2.主要事業の説明」の${p.pdf}ページ目`)}：施策${esc(no)}「${esc(p.name)}」の目的と内容、成果指標、行動量。</li>`; }).join('') || `<li>${lk('page', Y.seika?.src.page || SRC.seika, '主要施策の成果')}：「3.予算の執行実績」のPDFに、事業ごとの予算現額と執行額が載っています。</li>`}
        </ul>
        <p class="note">${r.sk ? 'この事業が入っている施策で区がすることは、上の「区が報告した成果」に短くまとめています。事業1件ごとの説明と、お金が計画とちがった理由は、区の公開資料にはありません。' : 'この事業が「だれのために、何をするか」の説明と、計画とちがった理由は、区のオープンデータにはありません。'}</p>
      </div>`;
    return;
  }
  const p = effPrev(r), d = r.mt ? null : delta(r.b, p);
  const place = x => `${x[0] !== 1 ? ACC_SHORT[x[0]] + ' › ' : ''}${x[5]} › ${x[6]} › ${x[7]}`;
  const link = x => `<a href="${U(`exp/${x[0]}/${x[1]}/${x[2]}/${x[3]}`)}?hl=${encodeURIComponent(x[4])}">${esc(place(x))}</a>（${esc(yen(x[8]))}）`;
  const from = (r.fr || []).map(id => Y.revBy[`${r.a}/${id}`]).filter(x => x && x.b).sort((x, y) => y.b - x.b);
  const prefix = (x, y) => { let i = 0; while (i < x.length && x[i] === y[i]) i++; return i; };
  const near = x => x.a === r.a && x.k === r.k && ((x.o === r.o && x.m === r.m) || prefix(x.n, r.n) >= 5);
  const hints = isNew(r) ? Y.exp.filter(x => isGone(x) && near(x)) : isGone(r) ? Y.exp.filter(x => isNew(x) && near(x)) : [];
  const prevY = Y.fy - 1, hb = r.h?.b?.[Y.yi - 1], hx = r.h?.x?.[Y.yi - 1];
  const ax = Y.hasActual ? r.h?.x?.[Y.yi] : null;      // 決算のある年度を予算で見ているとき: その年度に実際に使った額
  body.innerHTML = `
    ${r.mv ? `<p class="note mvnote"><em class="tag mv">区分変更</em>新しく始まった事業ではありません。${prevY}年度は ${r.mv.from.map(link).join('、')} に計上されていました。前年度との差とグラフは、その額とくらべています。</p>` : ''}
    ${r.mt ? `<p class="note mvnote"><em class="tag mv">区分変更</em>なくなった事業ではありません。${Y.fy}年度は ${r.mt.map(link).join('、')} に計上されています。</p>` : ''}
    ${hints.length ? `<p class="note hint-note">${isNew(r) ? `前年度は0円で、${KY()}から計上された行です。近い区分・名前で、${KY()}に0円になった事業があります` : `${KY()}は0円の行です。近い区分・名前で、${KY()}から計上された事業があります`}: ${hints.slice(0, 4).map(x => `<a href="${rowHref('exp', x, x.id)}">${esc(x.n)}</a>（${esc(yen(x.b || x.p))}）`).join('、')}。名前の変更や統合・分割の可能性がありますが、区の資料では確かめていません。</p>` : ''}
    ${r.g && !r.mv && !r.mt ? `<p class="note mvnote"><em class="tag mv">区分変更</em>${esc(REORG[r.g].title)}。下の説明をごらんください。</p>` : ''}
    <p class="yr">${esc(yearName())}${budgetWord()}</p>
    ${ax != null ? `<p class="story">${Y.fy}年度の予算は ${esc(yen(r.b))}。この年度に実際に使ったのは ${esc(yen(ax))}${r.b ? `（${vsPlanWords(ax, r.b).replace('計画', '予算')}）` : ''}でした。<a href="${UK(`exp/${r.a}/${r.k}/${r.o}/${r.m}`)}?hl=${encodeURIComponent(r.id)}">決算で見る（途中の増減、使わなかった額、払い方）</a></p>`
      : hx != null ? `<p class="story">前の年度（${prevY}年度）は、予算 ${esc(yen(hb || 0))} に対して、実際に使ったのは ${esc(yen(hx))}${hb ? `（予算の${rate(hx, hb)}）` : ''}でした。${KY()}の予算は ${esc(yen(r.b))} です。<a href="#/${prevY}/exp/${r.a}/${r.k}/${r.o}/${r.m}?hl=${encodeURIComponent(r.mv ? r.mv.from[0][4] : r.id)}">${prevY}年度の決算を見る</a></p>` : ''}
    ${hoseiOn() && r.hs ? `<p class="story hosei-story">${r.hn ? `年度はじめの計画にはなく、${r.hs.map(([n]) => `第${n}次`).join('・')}の補正予算で予算がついた事業です。` : `年度はじめの計画 ${esc(yen(r.b))} から、年度の途中の補正予算で ${esc(yen(Math.abs(r.s)))} を${r.s < 0 ? '減らし' : '足し'}ました。`}${r.hf ? '（お金の出どころだけを入れかえた補正もあります）' : ''}</p>` : ''}
    <h4 class="sub-h">年度ごとの、計画と実際</h4>${pairs}
    <dl class="facts wide">
      <div><dt>${Y.fy}年度の予算</dt><dd>${money(r.b)}</dd></div>
      ${hoseiOn() && r.hs ? `<div><dt>年度の途中の補正</dt><dd>${r.hs.map(([n, v]) => `第${n}次 ${esc(signed(v))}`).join('<br>')}<small class="raw">${esc(HOSEI.rounds.filter(rd => r.hs.some(h => h[0] === rd.no)).map(rd => `第${rd.no}次は${md(rd.decided)}議決`).join('、'))}</small></dd></div>
      <div><dt>補正後の予算</dt><dd>${money(r.b + r.s)}</dd></div>` : ''}
      <div><dt>${prevY}年度の予算</dt><dd>${money(p)}</dd></div>
      <div><dt>前年度の予算から</dt><dd>${d ? esc(d.text) : '—'}</dd></div>
      <div><dt>区民1人あたり</dt><dd>${num(perCap(r.b))}円</dd></div>
      ${common}
    </dl>
    ${hoseiOn() && r.hfr ? (rs => rs.length ? `<div class="from"><h4>補正予算で、この事業にあてる収入</h4>
      <ul>${rs.map(x => `<li><a href="${rowHref('rev', x, x.id)}">${esc(x.kn)} › ${esc(x.on)} › ${esc(x.n)}</a><span class="tnum">${esc(signed(x.s2))}</span></li>`).join('')}</ul>
      <p class="note">補正予算書の「充当事業」に書かれている関係です。収入の全額がこの事業に使われるとはかぎりません。</p></div>` : '')(r.hfr.map(id => Y.revBy[`${r.a}/${id}`]).filter(Boolean)) : ''}
    ${from.length ? `<div class="from"><h4>この事業にあてる、使いみちの決まった収入</h4>
      <ul>${from.slice(0, 8).map(x => `<li><a href="${rowHref('rev', x, x.id)}">${esc(x.kn)} › ${esc(x.on)} › ${esc(x.n)}</a><span class="tnum">${esc(yen(x.b))}</span></li>`).join('')}</ul>
      <p class="note">${from.length > 8 ? `ほか${from.length - 8}件。` : ''}予算書に書かれている関係です。収入の全額がこの事業に使われるとはかぎらず、事業ごとの配分額は公表されていません。</p></div>` : ''}
    ${r.g ? reorgBox(r.g) : ''}
    ${r.sk ? `<div class="skbox"><h4>区が報告した成果</h4>${r.sk.map(no => `<a class="sk-card" href="${UK(`seika/${encodeURIComponent(no)}`)}"><p class="sk-n"><small>区の施策 ${esc(no)}</small>${esc(Y.seikaNow?.[no] || '')}</p><p class="sk-s">この事業は、${Y.fy}年度、この施策の予算事業でした。区は、成果の目標と実績を報告しています。</p><span class="sk-go">${Y.fy}年度の目標と実績を見る →</span></a>`).join('')}
      <p class="note">成果指標は施策ぜんたいのもので、この事業だけの成果ではありません。</p></div>`
      : r.pk ? `<div class="skbox"><h4>区が報告した成果（前の年度）</h4>${r.pk.map(no => `<a class="sk-card" href="#/${prevY}/seika/${esc(no)}"><p class="sk-n"><small>区の施策 ${esc(no)}</small>${esc(Y.seikaPrev?.[no] || '')}</p><p class="sk-s">${prevY}年度は、この施策の予算事業でした。成果の目標と実績を見られます。</p><span class="sk-go">${prevY}年度の目標と実績を見る →</span></a>`).join('')}
      <p class="note">${Y.fy}年度の成果は、年度が終わったあとに報告されます。成果指標は施策ぜんたいのもので、この事業だけの成果ではありません。</p></div>` : ''}
    <div class="srcs"><h4>原資料で確かめる</h4>
      <ul>
        ${r.pg ? `<li>${lk('pdf', `${PDF}#page=${r.pg}`, `予算書の${r.pg}ページ`)}：${wareki(Y.fy)}世田谷区予算・同説明書の歳出事項別明細書。目「${esc(r.mn)}」の説明欄に「${esc(r.y)}」として載っています。</li>` : ''}
        ${r.hn ? '' : `<li>${lk('csv', CSV.bexp, '区のオープンデータ「一般会計歳出予算」')}：年度 ${Y.fy}・事業番号 ${esc(r.id)}・内訳事業名「${esc(r.n)}」の行。押すとファイルが開きます。説明は ${lk('page', SRC.board, '予算の見える化ボード')}。</li>`}
        ${hoseiOn() && r.hs ? `<li>${lk('page', HOSEI.src.books, `${wareki(Y.fy)}補正予算（補正予算書）`)}：${r.hs.map(([n]) => `第${n}次`).join('・')}の補正予算説明書、歳入歳出補正予算事項別明細書の 目「${esc(r.mn)}」の説明欄に「${esc(r.n)}」として載っています。</li>` : ''}
        <li>実際に使った額：${Y.live ? `${Y.fy}年度の決算は、年度が終わったあとに公表されます。` : `<a href="${UK(`exp/${r.a}/${r.k}/${r.o}/${r.m}`)}?hl=${encodeURIComponent(r.id)}">${Y.fy}年度の決算で見る</a>と、途中の増減・使った額・払い方が分かります。`}</li>
      </ul>
      <p class="note">この事業が「だれのために、何をするか」を説明する文章と、増減の理由は、区の公開データ（CSV・予算書）にはありません。主な新規・拡充事業の説明は ${ext(SRC.gaiyo, '当初予算概要')} にあります。</p>
    </div>`;
}

// ================= くらしの場面 =================
function pageScene(id) {
  const s = Y.sceneBy[id];
  if (!s) return pageNotFound();
  const S = Y.settled, G = Y.tree.exp[1], d = delta(s.b, s.p), mokus = new Set();
  for (const r of s.rows) mokus.add(G.kids.get(r.k).kids.get(r.o).kids.get(r.m));
  const ml = [...mokus].sort((x, y) => V(y) - V(x)), top = [...s.rows].sort((x, y) => V(y) - V(x)).slice(0, 20);
  const active = s.rows.filter(V).length, zero = s.rows.length - active;
  const kans = [...new Set(ml.map(kanOf))].sort((x, y) => V(y) - V(x));
  const gids = S ? [] : [...new Set(s.rows.map(r => r.g).filter(Boolean))];
  const max = Math.max(...ml.map(k => Math.max(k.b, k.g || 0, k.x || 0)), 1), pmax = Math.max(...top.map(r => Math.max(r.b, r.g || 0, r.x || 0)), 1);
  const prevX = s.h.x[Y.yi - 1];
  app.innerHTML = `<div class="page">
    <nav class="crumbs" aria-label="現在地"><a href="${U('')}">ホーム</a><a href="${U('')}?jump=scenes">くらしの場面</a><span aria-current="page">${esc(s.label)}</span></nav>
    <section class="node card scene-head">
      <div class="node-main">
        <p class="eyebrow">くらしの場面（このサイト独自の分け方）</p>
        <h1><span class="scene-ic lg">${icon(s.icon)}</span>${esc(s.label)}</h1>
        <p class="lead">${esc(s.desc)}</p>
        ${yearTag()}
        ${S ? '<p class="big-l">実際に使った額</p>' : ''}
        ${big(V(s), 'xl')}
        ${S ? trio(s) : ''}
        <dl class="facts">${S ? `
          <div><dt>年度はじめの計画に対して</dt><dd>${rate(s.x, s.b)}</dd></div>
          <div><dt>最終の予算に対して（執行率）</dt><dd>${rate(s.x, s.g)}</dd></div>
          <div><dt>使わなかった額</dt><dd>${esc(yen(s.u))}</dd></div>
          <div><dt>次の年度へ持ち越した額</dt><dd>${esc(yen(s.w))}</dd></div>
          <div><dt>一般会計のうち</dt><dd>${pct(s.x, G.x)}</dd></div>
          <div><dt>区民1人あたり</dt><dd>${num(perCap(s.x))}円</dd></div>` : `
          <div><dt>一般会計のうち</dt><dd>${pct(s.b, G.b)}</dd></div>
          <div><dt>区民1人あたり</dt><dd>${num(perCap(s.b))}円</dd></div>
          <div><dt>前年度（${Y.fy - 1}年度）の予算から</dt><dd>${esc(d.text)}</dd></div>
          <div><dt>前年度に実際に使った額</dt><dd>${prevX != null ? esc(yen(prevX)) : '—'}</dd></div>
          ${Y.hasActual && s.h.x[Y.yi] != null ? `<div><dt>この年度に実際に使った額</dt><dd>${esc(yen(s.h.x[Y.yi]))}<small class="raw">予算の${rate(s.h.x[Y.yi], s.b)}</small></dd></div>` : ''}`}
          <div><dt>事業の数</dt><dd>${active}件<small class="raw">${S ? '使った額のある事業' : `${KY()}の予算がある事業`}${zero ? `。ほかに0円の行が${zero}件` : ''}</small></dd></div>
        </dl>
        ${otherLens(`scene/${id}`)}
      </div>
      <div class="node-hist"><h2 class="h sm">計画と実際のうつりかわり <small>${HY[0]}年度から</small></h2><div id="hist" class="chart"></div>
        ${histLegend()}${histTable(s.h)}
        <p class="note">予算書の区分（款・項・目の名前）で、各年度を同じ分け方にそろえた合計です。</p></div>
    </section>
    ${(() => { const rs = s.rows.filter(r => r.b || r.g || r.x), big1 = [...rs].sort((a, b) => V(b) - V(a))[0]; if (!big1) return '';
      if (!S) return finding(`この場面でいちばん大きい事業は「${esc(big1.n)}」（${esc(yen(big1.b))}、場面ぜんたいの${pct(big1.b, s.b, 0)}）です。`);
      const gap = [...rs].sort((a, b) => Math.abs(b.x - b.b) - Math.abs(a.x - a.b))[0], left = [...rs].sort((a, b) => b.u - a.u)[0];
      return finding(`この場面の事業 ${rs.length}件のうち、いちばん大きいのは「${esc(big1.n)}」（${esc(yen(big1.x))}、場面ぜんたいの${pct(big1.x, s.x, 0)}）。年度はじめの計画との差がいちばん大きいのは「${esc(gap.n)}」（${esc(signed(gap.x - gap.b))}）、使わなかった額がいちばん大きいのは「${esc(left.n)}」（${esc(yen(left.u))}）です。`); })()}
    ${S ? `<section class="sec tight"><h2 class="h">予算の1年 <small>${esc(yearName())}</small></h2><div class="card">${journeyOf(s, `${s.label}の、予算のなりたちとゆくえ`)}</div></section>` : ''}
    ${gids.map(g => reorgBox(g)).join('')}
    <section class="sec tight"><h2 class="h">予算書の区分（款）とのちがい</h2>
      <div class="card"><p class="lead sm">この場面は、予算書の「款」をそのまま使わず、下の表のように分けなおしています。色の付いた行が、この場面に入れた分です。</p>${kanSceneTable(kans, s.id)}</div></section>
    <section class="sec tight"><h2 class="h">ふくまれる予算書の区分 <small>${ml.length}の「目」</small><a class="h-link" href="#kids-list" data-scroll="kids-list">一覧で見る ↓</a></h2>
      <div id="tm" class="treemap"></div>
      <div class="list card" id="kids-list" tabindex="-1">${S ? blLegend() : ''}${listHead('款 › 項 › 目')}${ml.map(n => nodeRow(n, S ? max : (V(ml[0]) || 1), V(s), { name: pathOf(n).slice(1).map(x => x.name).join(' › '), sub: '' })).join('')}</div>
    </section>
    <section class="sec tight"><h2 class="h">大きい事業 <small>上位${top.length}件</small></h2>
      <div class="progs">${top.map(r => S ? `<a class="row s plain link" href="${rowHref('exp', r, r.id)}">
        <span class="row-name"><span>${esc(r.n)}${flagTags(r)}<small>${esc(r.kn)} › ${esc(r.mn)}${r.dp ? ' ・ ' + esc(r.dp) : ''}</small></span></span>${bullet(r.b, r.g, r.x, pmax)}
        <span class="row-val tnum">${esc(yen(r.x))}</span><span class="row-plan tnum">${esc(yen(r.b))}</span>${isYobi(r) ? '<span class="row-rate tnum na">—</span>' : vsPlanCell(r.x, r.b, { g: r.g })}<span class="row-left tnum">${esc(yen(r.u))}</span></a>`
      : `<a class="row plain link" href="${rowHref('exp', r, r.id)}">
        <span class="row-name"><span>${esc(r.n)}${moveTag(r)}<small>${esc(r.kn)} › ${esc(r.mn)}${r.dp ? ' ・ ' + esc(r.dp) : ''}</small></span></span>
        <span class="row-bar"><i style="width:${(r.b / pmax * 100).toFixed(2)}%;--c:${KAN_COLOR[r.kn] || OTHER}"></i></span>
        <span class="row-val tnum">${esc(yen(r.b))}</span><span class="row-delta">${rowDelta(r)}</span></a>`).join('')}</div>
      <p class="more"><a class="btn" href="${U('find')}?side=exp&scene=${s.id}">この場面の事業をすべて見る（${active}件${zero ? `＋0円の${zero}件` : ''}）</a></p>
    </section>
    ${srcNote('予算書の「目」単位で場面に分けているため、名前の印象とちがう場面に入っている事業があります。職員の給与は「職員の給与など」にまとめて計上されています。')}
  </div>`;
  drawHist(document.getElementById('hist'), s.h, s.label);
  treemap(document.getElementById('tm'), ml.map(n => ({ name: n.name, v: V(n), color: colorOf(n), href: hrefOf(n), sub: S ? vsPlanWords(n.x, n.b, { d: 0 }) : '', tip: `${pathOf(n).slice(1).map(x => x.name).join(' › ')}\n${yen(V(n))}（${pct(V(n), V(s))}）` })), { label: `${s.label}にふくまれる目。面積が金額を表す`, restTarget: 'kids-list' });
}

// ================= 成果（区の施策評価を、お金とならべる） =================
//   区は実施計画の施策ごとに、成果指標（目標と実績）と行動量（計画と実績）を報告している。
//   文章（目的と内容、取組みの成果、今後の進め方）は転載せず、区の資料の該当ページへ案内する
const gd = (g, cls = '') => `<i class="gd g-${g === '―' ? 'n' : g} ${cls}" role="img" aria-label="区の区分 ${g}（${GRADE[g][0]}）">${g}</i>`;
const gradeCount = inds => { const c = { A: 0, B: 0, C: 0, D: 0, '―': 0 }; for (const i of inds) c[i.grade]++; return c; };
const gradeLegend = () => `<ul class="gd-legend">${Object.keys(GRADE).filter(k => Y.pols.some(p => p.ind.some(i => i.grade === k))).map(k => `<li>${gd(k)}<span><b>${GRADE[k][0]}</b><small>${esc(GRADE[k][1])}</small></span></li>`).join('')}</ul>`;
const pctOf = v => `${(v * 100).toFixed(1)}%`;
const polHref = p => U(`seika/${p.no}`);
const polTop = p => (Y.fy === 2023 ? `政策の柱${p.field} ${p.group}` : p.field);
const pdfOf = p => `${Y.seika.src.url2}#page=${p.pdf}`;
const seikaNote = () => (Y.seika?.note ? `<p class="note prelim"><b>${esc(wareki(Y.fy))}の資料について</b> ${esc(Y.seika.note)}。</p>` : '');
// 目標（点線の枠）に対して、実績（黒）がどこまで届いたか。目標をこえた分は黄色。150%で頭打ち
function meter(v, label) {
  if (v == null) return '';
  const T = 100 / 1.5, w = Math.max(0, Math.min(1.5, v)) / 1.5 * 100;
  return `<span class="im" role="img" aria-label="${esc(label)}"><i class="im-x" style="width:${Math.min(w, T).toFixed(1)}%"></i>${v > 1 ? `<i class="im-o" style="left:${T.toFixed(2)}%;width:${(w - T).toFixed(1)}%"></i>` : ''}<b class="im-t" style="width:${T.toFixed(2)}%"></b>${v > 1.5 ? '<em aria-hidden="true">▶</em>' : ''}</span>`;
}
// 「47回」「2箇所（累計）」のように、数字1つと単位だけの値（a) b) に分かれた値などは計算しない）
const oneNum = t => { const m = String(t ?? '').normalize('NFKC').replace(/\s/g, '').match(/^(?:計|約)?(-?[\d,]+(?:\.\d+)?)([^\d]{0,8})$/); return m ? { v: Number(m[1].replace(/,/g, '')), u: m[2] } : null; };
const actRatio = a => { const t = oneNum(a.rev || a.plan), x = oneNum(a.actual); return t && x && t.v > 0 && t.u === x.u ? x.v / t.v : null; };
const planActual = (pl, target, actual, tail = '') => `<div class="pa"><span class="pa-p"><small>${pl}</small>${target}</span><span class="pa-arrow" aria-hidden="true">→</span><span class="pa-a"><small>実績</small>${esc(actual)}</span>${tail}</div>`;
function indCard(i, p) {
  const target = i.rev || i.plan, notes = [
    i.rev && i.plan && i.rev !== i.plan ? `はじめの目標は ${i.plan}。そのあと ${i.rev} に見直されています。` : '',
    i.base ? `計画を作ったときの値: ${i.base}` : '',
    i.calc ? '減らすことを目指す指標など、率は「実績÷目標」ではなく区の計算式によります。' : '',
    i.rate == null ? '区は、この指標の率を出していません。' : '',
  ].filter(Boolean);
  const txt = i.rate == null ? '' : `目標の${pctOf(i.rate)}`;
  return `<div class="ind">
    <div class="ind-h">${gd(i.grade)}<p>${esc(i.name)}<small>成果指標 ${esc(i.no)} ・ 区の区分 ${i.grade}（${GRADE[i.grade][0]}）</small></p></div>
    ${planActual('目標', target ? esc(target) : `<a href="${pdfOf(p)}" target="_blank" rel="noopener">区の資料で見る</a>`, i.actual, txt ? `<span class="pa-r tnum">${txt}</span>` : '')}
    ${meter(i.rate, txt)}
    ${notes.length ? `<p class="ind-s">${esc(notes.join(' '))}</p>` : ''}
    ${i.why ? `<p class="ind-why"><b>届かなかった理由（区の説明の要約）</b>${esc(i.why)}</p>` : (i.grade === 'C' || i.grade === 'D') ? '<p class="ind-why none">区の評価の文に、届かなかった理由は書かれていません。</p>' : ''}</div>`;
}
function actItem(a) {
  const target = a.rev || a.plan, v = actRatio(a), txt = v == null ? '' : `計画の${(v * 100).toFixed(0)}%`;
  const notes = [a.rev && a.plan && a.rev !== a.plan ? `はじめの計画は ${a.plan}。` : '', a.unit ? `実績1つあたり ${yen(a.unit)}（人件費などをふくむ費用を実績で割った額。区の計算）` : ''].filter(Boolean);
  return `<li class="act"><p class="act-n">${esc(a.name)}</p>
    ${planActual('計画', target ? esc(target) : '—', a.actual, txt ? `<span class="pa-r tnum">${txt}</span>` : '')}${meter(v, txt)}
    ${notes.length ? `<p class="ind-s">${esc(notes.join(' '))}</p>` : ''}</li>`;
}
// 成果指標を1つ1マスで並べる。マスを押すと、下の欄に指標の名前と目標・実績が出る（そこから施策へ進む）
function waffle(pols = Y.pols) {
  const tops = [...new Set(pols.map(polTop))];
  return `<div class="waffle">${tops.map(t => { const ps = pols.filter(p => polTop(p) === t); return `<div class="wf-g"><p class="wf-l">${esc(t)}<small>${sum(ps, p => p.ind.length)}</small></p><div class="wf-t">${ps.flatMap(p => p.ind.map((i, k) => `<a class="gd lg g-${i.grade === '―' ? 'n' : i.grade}" href="${polHref(p)}" data-p="${esc(p.no)}" data-i="${k}" aria-label="施策${esc(p.no)} ${esc(i.name)}。区の区分 ${i.grade}" data-tip="施策 ${esc(p.no)} ${esc(p.name)}\n${esc(i.name)}\n${i.rev || i.plan ? `目標 ${esc(i.rev || i.plan)} → ` : ''}実績 ${esc(i.actual)}${i.rate != null ? `（目標の${pctOf(i.rate)}）` : ''}">${i.grade}</a>`)).join('')}</div></div>`; }).join('')}</div>
    <div class="wf-pick" aria-live="polite"><p class="wf-hint">マスを押すと、ここに指標の名前と、目標・実績が出ます。</p></div>`;
}
function wireWaffle(root = app) {
  root.querySelectorAll('.waffle').forEach(w => {
    const pick = w.nextElementSibling;
    w.addEventListener('click', e => {
      const a = e.target.closest('a.gd'); if (!a) return;
      e.preventDefault();
      const p = Y.polBy[a.dataset.p], i = p.ind[Number(a.dataset.i)], target = i.rev || i.plan;
      w.querySelectorAll('.on').forEach(x => x.classList.remove('on')); a.classList.add('on');
      pick.innerHTML = `<div class="wf-card">${gd(i.grade)}<div><p class="wf-n">${esc(i.name)}</p>
        <p class="wf-v">${target ? `目標 ${esc(target)} → ` : ''}実績 ${esc(i.actual)}${i.rate != null ? ` ・ 目標の${pctOf(i.rate)}` : ''} ・ 区の区分 ${i.grade}（${GRADE[i.grade][0]}）</p>
        <p class="wf-p">施策 ${esc(p.no)} ${esc(p.name)}</p></div>
        <a class="btn" href="${polHref(p)}">この施策を見る</a></div>`;
    });
  });
}
const gradeSummary = c => ['A', 'B', 'C', 'D', '―'].filter(k => c[k]).map(k => `<span class="gs">${gd(k, 'sm')}<b class="tnum">${c[k]}</b></span>`).join('');
// 事業と施策のつなぎ方が、区の一覧どおりか、このサイトの推定かを、数字のそばに出す
const estTag = (how = Y.fy >= 2024 ? 'sum' : 'listed') => (how === 'sum' ? '<em class="tag est">このサイトの推定</em>' : how === 'listed' ? '<em class="tag est off">区の一覧のとおり</em>' : '');
function seikaStats() {
  const inds = Y.pols.flatMap(p => p.ind), uniq = Y.exp.filter(r => r.sk), all = sum(Y.exp, r => r.x);
  return { inds, c: gradeCount(inds), uniq, x: sum(uniq, r => r.x), all, nProg: Y.exp.length };
}
function pageSeika(parts, q) {
  if (!Y.settled) {
    app.innerHTML = `<div class="page"><header class="page-head"><p class="eyebrow">Results ・ ${esc(yearName())}</p><h1>成果は、年度が終わってから</h1>
      <p class="lead">${Y.fy}年度は進行中です。成果の目標と実績は、年度が終わったあとに、区の「主要施策の成果」で報告されます。</p></header>
      <p class="more"><a class="btn" href="#/${DEFAULT_YEAR}/seika">${DEFAULT_YEAR}年度（${wareki(DEFAULT_YEAR)}）の成果を見る</a></p></div>`;
    return;
  }
  if (parts[0]) return pagePolicy(parts[0]);
  const S = seikaStats(), PL = SEIKA_PLAN[Y.fy], tops = [...new Set(Y.pols.map(polTop))], grades = ['A', 'B', 'C', 'D', '―'].filter(k => S.c[k]);
  const SORTS = { pol: [['no', '番号順'], ['x', '使った額が大きい順'], ['rate', '使った割合が低い順']], ind: [['no', '番号順'], ['low', '目標に対する割合が低い順'], ['high', '目標に対する割合が高い順']] };
  const st = { view: q.view === 'ind' ? 'ind' : 'pol', q: q.q || '', top: tops.includes(q.top) ? q.top : '', g: grades.includes(q.g) ? q.g : '', sort: q.sort || 'no' };
  Y.polText ??= new Map(Y.pols.map(p => [p, norm([p.no, p.name, p.group, p.field, p.dept.join(' '), p.items.join(' '), p.ind.map(i => i.name).join(' '), p.act.map(a => a.name).join(' '), p.rows.map(r => r.n).join(' ')].join(' '))]));
  // ほかの年度の施策から来たとき: 同じ名前の施策がないので、同じ予算事業をふくむ施策を案内する
  let near = '';
  const nm = /^(\d{4}):(.+)$/.exec(q.near || '');
  if (nm) {
    const from = (IDX.seika?.[nm[1]] || []).find(p => p[0] === nm[2]);
    if (from) {
      const rel = Y.pols.map(p => [p, p.rows.filter(r => from[2].includes(r.id)).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
      near = `<div class="card nearbox"><p><b>${nm[1]}年度の施策 ${esc(from[0])}「${esc(from[1])}」と同じ名前の施策は、${Y.fy}年度にはありません。</b>計画がかわり、施策の分け方もかわっています。</p>
        ${rel.length ? `<p>同じ予算事業をふくむ ${Y.fy}年度の施策:</p><p class="chips">${rel.map(([p, n]) => `<a class="chip" href="${polHref(p)}">${esc(p.no)} ${esc(p.name)}（同じ事業 ${n}件）</a>`).join('')}</p>` : '<p>同じ予算事業をふくむ施策も、この年度にはありません。</p>'}</div>`;
    }
  }
  const row = p => `<a class="row k" href="${polHref(p)}">
    <span class="row-name"><b class="k-no">${esc(p.no)}</b><span>${esc(p.name)}<small>${esc(Y.fy === 2023 ? '' : p.group + ' ・ ')}${p.rows.length ? `予算事業 ${p.rows.length}件${p.how === 'sum' ? '（推定）' : ''}` : '予算事業の額は示されていません'}</small></span></span>
    ${p.rows.length ? bullet(p.b, p.g, p.x, Math.max(p.b, p.g, p.x)) : '<span class="bl"></span>'}
    <span class="row-val tnum">${p.rows.length ? esc(yen(p.x)) : '—'}</span><span class="row-rate tnum">${p.rows.length ? rate(p.x, p.g, 0) : '—'}</span>
    <span class="k-gd">${p.ind.map(i => gd(i.grade, 'sm')).join('')}</span></a>`;
  const head = `<div class="row k head" aria-hidden="true"><span>施策</span><span>お金の計画と実際（棒の長さは施策ごと）</span><span>実際に使った額</span><span>最終の予算に対して</span><span>成果指標（区の区分）</span></div>`;
  const indRow = ([p, i]) => { const target = i.rev || i.plan; return `<a class="row i" href="${polHref(p)}">
    <span class="row-name">${gd(i.grade)}<span>${esc(i.name)}<small>施策 ${esc(p.no)} ${esc(p.name)}</small>${i.why ? `<small class="why">区の説明（要約）: ${esc(i.why)}</small>` : ''}</span></span>
    <span class="i-pa">${target ? `<small>目標</small>${esc(target)} <span aria-hidden="true">→</span> ` : ''}<small>実績</small><b>${esc(i.actual)}</b></span>
    ${i.rate != null ? meter(i.rate, `目標の${pctOf(i.rate)}`) : '<span class="im"></span>'}
    <span class="row-rate tnum">${i.rate != null ? pctOf(i.rate) : '—'}</span></a>`; };
  const indHead = `<div class="row i head" aria-hidden="true"><span>成果指標</span><span>目標 → 実績</span><span>目標に対して</span><span></span></div>`;
  const hitPols = () => { const words = norm(st.q).split(/\s+/).filter(Boolean); return Y.pols.filter(p => (!st.top || polTop(p) === st.top) && words.every(w => Y.polText.get(p).includes(w))); };
  const list = () => {
    const ps = hitPols();
    if (st.view === 'ind') {
      const words = norm(st.q).split(/\s+/).filter(Boolean);
      // 指標ごと: 名前に言葉がある指標。なければ、施策ぜんたいが言葉に合うときの全指標
      let inds = ps.flatMap(p => { const own = p.ind.filter(i => words.every(w => norm(i.name).includes(w))); return (own.length ? own : p.ind).map(i => [p, i]); }).filter(([, i]) => !st.g || i.grade === st.g);
      if (st.sort !== 'no') inds = inds.filter(([, i]) => i.rate != null).sort((a, b) => (st.sort === 'low' ? a[1].rate - b[1].rate : b[1].rate - a[1].rate)).concat(inds.filter(([, i]) => i.rate == null));
      return { n: inds.length, unit: '個の成果指標', html: inds.length ? `<p class="bl-legend"><span><i class="k-im-t"></i>目標</span><span><i class="k-x"></i>実績</span><span><i class="k-im-o"></i>目標をこえた分</span></p><div class="list card">${indHead}${inds.map(indRow).join('')}</div>` : '' };
    }
    const fp = ps.filter(p => !st.g || p.ind.some(i => i.grade === st.g));
    if (st.sort === 'no') return { n: fp.length, unit: '本の施策', html: tops.filter(t => fp.some(p => polTop(p) === t)).map(t => `<h3 class="k-top">${esc(t)}</h3><div class="list card">${blLegend()}${head}${fp.filter(p => polTop(p) === t).map(row).join('')}</div>`).join('') };
    const sorted = [...fp].sort(st.sort === 'x' ? (a, b) => b.x - a.x : (a, b) => (a.g ? a.x / a.g : 9) - (b.g ? b.x / b.g : 9));
    return { n: fp.length, unit: '本の施策', html: fp.length ? `<div class="list card">${blLegend()}${head}${sorted.map(row).join('')}</div>` : '' };
  };
  const pressed = (k, v) => `aria-pressed="${st[k] === v}"`;
  app.innerHTML = `<div class="page">
    <header class="page-head"><p class="eyebrow">Results ・ ${esc(yearName())}決算</p><h1>計画した成果は、どこまで届いた？</h1>
      <p class="lead">区は、${esc(PL.plan)}にかかげた${Y.pols.length}の施策について、「どんな成果があったか（成果指標）」と「何をどれだけやったか（行動量）」を、目標と実績で報告しています。このページは、その報告を、施策を構成する予算事業のお金とならべたものです。</p></header>
    ${near}${seikaNote()}
    <section class="kpis in" aria-label="全体の数字">
      <div class="kpi"><p class="kpi-l">区の施策</p><span class="bignum"><b>${Y.pols.length}</b><small>本</small></span><p class="kpi-s">${esc(PL.plan)}の施策</p></div>
      <div class="kpi"><p class="kpi-l">成果指標</p><span class="bignum"><b>${S.inds.length}</b><small>個</small></span><p class="kpi-s">うち、区が「目標に届いた（A）」とした指標が ${S.c.A}個</p></div>
      <div class="kpi k-act"><p class="kpi-l">施策を構成する予算事業 ${estTag()}</p><span class="bignum"><b>${S.uniq.length}</b><small>件</small></span><p class="kpi-s">区の事業 ${num(S.nProg)}件のうち。実際に使った額は ${esc(yen(S.x))}（すべての会計の歳出の${rate(S.x, S.all)}）。${Y.fy >= 2024 ? '区の一覧がないため、施策ごとの合計額から、このサイトが特定しました。' : ''}</p></div>
    </section>
    <section class="sec tight"><h2 class="h">成果指標 ${S.inds.length}個を、1つ1マスで</h2>
      <div class="card">${waffle()}${gradeLegend()}
        <p class="note">A〜Dは、区が自分で付けた区分です（このサイトの評価ではありません）。数は、区が公開しているExcelの行の数です。a) b) に分かれた指標を別々に数えているため、区が資料に書いている指標の数とはちがいます。</p></div>
      ${say('目標の立て方しだいで、届きやすさは変わるよ。Aが多い・少ないだけでは、良い・悪いは決められないんだ。成果の目標が報告されているのは、区の事業のうち、実施計画の施策に入っている一部だけ、ということも覚えておいてね。')}
    </section>
    <section class="sec tight" id="pol-list"><h2 class="h">さがす・しぼる</h2>
      <form class="search" id="skForm" role="search"><label class="sr" for="skq">施策・成果指標・事業の名前でさがす</label>
        <input id="skq" type="search" value="${esc(st.q)}" placeholder="施策・成果指標・事業の名前でさがす（例: 図書館、防災、子育て）" autocomplete="off"><button type="submit">さがす</button></form>
      <div class="filters">
        <div class="fgroup" role="group" aria-label="見かた"><span class="flabel">見かた</span><div class="seg" data-key="view"><button type="button" data-v="pol" ${pressed('view', 'pol')}>施策ごと</button><button type="button" data-v="ind" ${pressed('view', 'ind')}>成果指標ごと</button></div></div>
        <div class="fgroup"><label class="flabel" for="skSort">並び順</label><select id="skSort"></select></div>
        <div class="fgroup wide" role="group" aria-label="${esc(PL.top)}"><span class="flabel">${esc(PL.top)}</span><div class="picks" data-key="top"><button type="button" class="chip pick" data-v="" ${pressed('top', '')}>すべて</button>${tops.map(t => `<button type="button" class="chip pick" data-v="${esc(t)}" ${pressed('top', t)}>${esc(t)}</button>`).join('')}</div></div>
        <div class="fgroup wide" role="group" aria-label="区の区分"><span class="flabel">区の区分（その区分の成果指標があるもの）</span><div class="picks" data-key="g"><button type="button" class="chip pick" data-v="" ${pressed('g', '')}>すべて</button>${grades.map(k => `<button type="button" class="chip pick" data-v="${k}" ${pressed('g', k)}>${gd(k, 'sm')}${GRADE[k][0]}</button>`).join('')}</div></div>
      </div>
      <p class="conds" id="skCount" aria-live="polite"></p>
      <div id="skList"></div>
    </section>
    <section class="sec tight"><div class="card"><h2 class="h sm">事業と施策の、つなぎ方 ${estTag()}</h2>
      <p>${esc(PL.how)}</p>
      <p class="note">施策の予算事業には、ほかの施策と重なっているものがあります（区の表にも「重複する予算事業があるため、施策ごとの事業費と合計額は一致しません」とあります）。</p>
      ${srcNote(`${lk('page', Y.seika.src.page, `${wareki(Y.fy)} 主要施策の成果`)}の「2.主要事業の説明」「3.予算の執行実績」と、${lk('page', Y.seika.src.xlpage, '評価結果（施策評価のExcel）')}から。`)}</div></section>
  </div>`;
  const box = document.getElementById('skList'), cnt = document.getElementById('skCount'), sel = document.getElementById('skSort'), fq = document.getElementById('skq');
  const draw = () => {
    if (!SORTS[st.view].some(s => s[0] === st.sort)) st.sort = 'no';
    sel.innerHTML = SORTS[st.view].map(([v, l]) => `<option value="${v}" ${st.sort === v ? 'selected' : ''}>${l}</option>`).join('');
    app.querySelectorAll('#pol-list [data-key]').forEach(g => g.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === st[g.dataset.key])));
    const r = list();
    const conds = [st.q && ['q', `「${st.q}」`], st.top && ['top', st.top], st.g && ['g', `区分 ${st.g}`]].filter(Boolean);
    cnt.innerHTML = `${num(r.n)}${r.unit}${conds.length ? ` ・ いまの条件: ${conds.map(([k, l]) => `<button type="button" class="chip on" data-off="${k}">${esc(l)} ✕</button>`).join('')}` : ''}`;
    box.innerHTML = r.html || `<div class="empty card"><p><b>この条件では見つかりませんでした。</b></p><p class="chips"><button type="button" class="btn plain" data-off="all">条件をすべてはずす</button></p></div>`;
    const p = new URLSearchParams(); for (const [k, v] of Object.entries(st)) if (v && !(k === 'view' && v === 'pol') && !(k === 'sort' && v === 'no')) p.set(k, v);
    history.replaceState(history.state, '', U('seika') + (p.size ? '?' + p : ''));
    drawYearSwitch();
  };
  app.querySelector('#pol-list').addEventListener('click', e => {
    const off = e.target.closest('[data-off]');
    if (off) { if (off.dataset.off === 'all') Object.assign(st, { q: '', top: '', g: '' }); else st[off.dataset.off] = ''; fq.value = st.q; return draw(); }
    const b = e.target.closest('[data-key] button'); if (!b) return;
    st[b.parentElement.dataset.key] = b.dataset.v; draw();
  });
  fq.addEventListener('input', () => { st.q = fq.value; draw(); });
  document.getElementById('skForm').addEventListener('submit', e => { e.preventDefault(); st.q = fq.value; draw(); });
  sel.addEventListener('change', () => { st.sort = sel.value; draw(); });
  wireWaffle();
  draw();
}
function pagePolicy(no) {
  const p = Y.polBy[no];
  // 年度を切りかえて、その番号の施策がないとき（計画がちがう年度）は、一覧へ
  if (!p) { history.replaceState(history.state, '', U('seika')); return pageSeika([], {}); }
  const PL = SEIKA_PLAN[Y.fy], c = gradeCount(p.ind), lead = s => String(s).match(/^\d+/)?.[0];
  // 令和6年度からは、施策に連なる事業ごとに、成果指標と行動量が番号でそろっている
  const groups = Y.fy >= 2024 ? p.items.map((name, k) => ({ name, what: p.what?.[k], no: k + 1, ind: p.ind.filter(i => lead(i.no) === String(k + 1)), act: p.act.filter(a => lead(a.no) === String(k + 1)) })) : [];
  const used = new Set(groups.flatMap(g => [...g.ind, ...g.act])), restInd = p.ind.filter(i => !used.has(i)), restAct = p.act.filter(a => !used.has(a));
  const pmax = Math.max(...p.rows.map(r => Math.max(r.b, r.g, r.x)), 1);
  const idx = Y.pols.indexOf(p), prev = Y.pols[idx - 1], next = Y.pols[idx + 1];
  app.innerHTML = `<div class="page">
    <nav class="crumbs" aria-label="現在地"><a href="${U('')}">ホーム</a><a href="${U('seika')}">成果</a><span aria-current="page">施策 ${esc(p.no)}</span></nav>
    <section class="node card">
      <div class="node-main">
        <p class="eyebrow">区の施策 ・ ${esc(polTop(p))}${Y.fy === 2023 ? '' : ' › ' + esc(p.group)}</p>
        <h1><span class="k-no lg">${esc(p.no)}</span> ${esc(p.name)}</h1>
        <p class="lead">${esc(PL.plan)}の施策です。担当: ${esc(p.dept.join('、') || '—')}</p>
        ${yearTag('決算')}
        ${p.rows.length ? `<p class="big-l">この施策の予算事業に、実際に使った額 ${estTag(p.how)}</p>${big(p.x, 'xl')}${trio(p)}
        <dl class="facts">
          <div><dt>最終の予算に対して（執行率）</dt><dd>${rate(p.x, p.g)}</dd></div>
          <div><dt>使わなかった額</dt><dd>${esc(yen(p.u))}</dd></div>
          <div><dt>次の年度へ持ち越した額</dt><dd>${esc(yen(p.w))}</dd></div>
          <div><dt>予算事業の数</dt><dd>${p.rows.length}件${p.how === 'sum' ? '<small class="raw">区の一覧がないため、合計額から特定（このサイトの推定）</small>' : '<small class="raw">区の資料の一覧のとおり</small>'}</dd></div>
          ${p.staff ? `<div><dt>施策に関わる職員（区の計算）</dt><dd>${p.staff}人</dd></div>` : ''}
          ${p.full ? `<div><dt>フルコスト（区の計算）</dt><dd>${esc(yen(p.full))}<small class="raw">人件費などをふくむ費用から、国や都からの収入などを引いた額</small></dd></div>` : ''}
        </dl>` : `<p class="note">区の表では、この施策の予算事業の額は示されていません（「-」）。</p>
        <dl class="facts">${p.staff ? `<div><dt>施策に関わる職員（区の計算）</dt><dd>${p.staff}人</dd></div>` : ''}${p.full ? `<div><dt>フルコスト（区の計算）</dt><dd>${esc(yen(p.full))}</dd></div>` : ''}</dl>`}
      </div>
      <div class="node-hist">
        <h2 class="h sm">成果指標 ${p.ind.length}個の、区の区分</h2>
        <p class="gs-row">${gradeSummary(c)}</p>
        <h2 class="h sm sp">区が、この施策でやると決めていたこと</h2>
        <ol class="items">${p.items.map((n, k) => `<li>${esc(n)}${p.what?.[k] ? `<small>${esc(p.what[k])}</small>` : ''}</li>`).join('')}</ol>
        <p class="note">小さい字の説明は、区の資料の「目的と内容」をもとに、このサイトが短くまとめたものです。区の文は、${lk('pdf', pdfOf(p), `区の資料の${p.pdf}ページ目${p.page ? `（冊子の${p.page}ページ）` : ''}`)}で読めます。</p>
      </div>
    </section>
    ${seikaNote()}
    ${p.rows.length ? `<section class="sec tight"><h2 class="h">お金は、計画どおりに使われた？</h2><div class="card">${journeyOf(p, `施策${p.no}の予算事業の、予算のなりたちとゆくえ`)}</div></section>` : ''}
    <section class="sec tight"><h2 class="h">めざした成果は、どこまで届いた？ <small>${esc(yearName())}の目標と実績</small></h2>
      <p class="bl-legend"><span><i class="k-im-t"></i>目標・計画</span><span><i class="k-x"></i>実績</span><span><i class="k-im-o"></i>目標をこえた分</span></p>
      ${groups.map(g => `<article class="kgroup card"><h3><b>${g.no}</b>${esc(g.name)}</h3>
        ${g.what ? `<p class="kg-what"><b>区がすること（要約）</b>${esc(g.what)}</p>` : ''}
        ${g.ind.length ? `<div class="inds">${g.ind.map(i => indCard(i, p)).join('')}</div>` : '<p class="note">この取組みの成果指標は、区のデータにありません。</p>'}
        ${g.act.length ? `<h4 class="sub-h">そのためにやったこと（行動量）</h4><ul class="acts">${g.act.map(actItem).join('')}</ul>` : ''}</article>`).join('')}
      ${restInd.length ? `<article class="kgroup card">${groups.length ? '<h3>そのほかの成果指標</h3>' : '<h3>成果指標</h3>'}<div class="inds">${restInd.map(i => indCard(i, p)).join('')}</div></article>` : ''}
      ${restAct.length ? `<article class="kgroup card"><h3>${groups.length ? 'そのほかの行動量' : 'やったこと（行動量）'}</h3><ul class="acts">${restAct.map(actItem).join('')}</ul></article>` : ''}
      <p class="note">成果指標と行動量は、施策ぜんたいについて区が報告したものです。予算事業1件ごとの成果ではありません。A〜Dは区が付けた区分です。「区がすること」「届かなかった理由」は、区の資料をこのサイトが短くまとめたもので、区の文章そのものではありません。理由は、区が書いているものだけを載せ、数字から推測したものはありません。</p>
    </section>
    ${p.rows.length ? `<section class="sec tight"><h2 class="h">この施策の予算事業 <small>${p.rows.length}件</small>${estTag(p.how)}</h2>
      <p class="lead sm">${esc(PL.how)}</p>
      ${blLegend()}<div class="row s head" aria-hidden="true"><span>事業</span><span>計画と実際</span><span>実際に使った額</span><span>年度はじめの計画</span><span>計画に対して</span><span>使わなかった額</span></div>
      <div class="progs">${p.rows.map(r => `<a class="row s plain link" href="${rowHref('exp', r, r.id)}">
        <span class="row-name"><span>${esc(r.n)}${FLAGS.add(r) ? '<em class="tag add">途中で追加</em>' : ''}${r.sk.length > 1 ? `<em class="tag">施策 ${esc(r.sk.filter(x => x !== p.no).join('・'))} と重複</em>` : ''}<small>${esc([r.a === 1 ? '' : ACC_SHORT[r.a], r.kn, r.mn].filter(Boolean).join(' › '))}${r.dp ? ' ・ ' + esc(r.dp) : ''}</small></span></span>${bullet(r.b, r.g, r.x, pmax)}
        <span class="row-val tnum">${esc(yen(r.x))}</span><span class="row-plan tnum">${esc(yen(r.b))}</span>${vsPlanCell(r.x, r.b, { g: r.g })}<span class="row-left tnum">${esc(yen(r.u))}</span></a>`).join('')}</div></section>` : ''}
    <section class="sec tight"><div class="card srcs flat"><h4>原資料で確かめる</h4>
      <ul>
        <li>${lk('pdf', pdfOf(p), `${wareki(Y.fy)} 主要施策の成果「2.主要事業の説明」の${p.pdf}ページ目`)}${p.page ? `（冊子の${p.page}ページから）` : ''}：目的と内容、成果指標、行動量。</li>
        <li>${lk('page', Y.seika.src.xlpage, '区の「評価結果」のページ')}：成果指標・行動量・フルコストのデータ（Excel）と、「施策評価見える化ボード」。取組みの成果、課題と今後の進め方は、ここで読めます。</li>
        <li>${lk('pdf', Y.seika.src.url3, '主要施策の成果「3.予算の執行実績」')}：事業ごとの予算現額と執行額。★印が「主要事業の説明」で述べた事業です（ページ番号までは案内できません）。</li>
      </ul></div></section>
    <nav class="pager">${prev ? `<a class="btn plain" href="${polHref(prev)}">← ${esc(prev.no)} ${esc(prev.name)}</a>` : '<span></span>'}${next ? `<a class="btn plain" href="${polHref(next)}">${esc(next.no)} ${esc(next.name)} →</a>` : ''}</nav>
  </div>`;
}
// 事業1件の中に出す「区が報告した成果」
function seikaBlock(r) {
  if (!Y.seika) return '';
  if (!r.sk) return `<div class="skbox"><h4>区が報告した成果</h4><p class="note">この事業は、区が成果の目標と実績を報告している施策（${esc(SEIKA_PLAN[Y.fy].plan)}の施策）の予算事業ではありません。<a href="${U('seika')}">成果が報告されている施策を見る</a></p></div>`;
  return `<div class="skbox"><h4>区が報告した成果</h4>
    ${r.sk.map(no => { const p = Y.polBy[no], c = gradeCount(p.ind); return `<a class="sk-card" href="${polHref(p)}">
      <p class="sk-n"><small>区の施策 ${esc(no)}</small>${esc(p.name)}</p>
      <p class="sk-g">${p.ind.map(i => gd(i.grade, 'sm')).join('')}</p>
      <p class="sk-s">成果指標 ${p.ind.length}個のうち、区が「目標に届いた（A）」とした指標が ${c.A}個。この施策の予算事業は ${p.rows.length}件で、この事業はその1つです${p.how === 'sum' ? '（このサイトの推定）' : ''}。</p>
      ${p.what ? `<ul class="sk-what">${p.items.map((n, k) => `<li><b>${esc(n)}</b>${esc(p.what[k])}</li>`).join('')}</ul>` : ''}
      <span class="sk-go">目標と実績を見る →</span></a>`; }).join('')}
    <p class="note">上の箇条書きは、この施策で区がすること（区の資料をもとに、このサイトが短くまとめたもの）です。施策ぜんたいの説明で、この事業だけの説明ではありません。成果指標も施策ぜんたいのもので、A〜Dは区が付けた区分です。${Y.fy >= 2024 ? 'この事業がどの施策に入るかは、区の一覧がないため、施策ごとの合計額からこのサイトが特定したものです。' : ''}</p></div>`;
}

// ================= さがす =================
const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
function pageFind(q) {
  const S = Y.settled;
  Y.index ??= [
    ...Y.exp.map(r => ({ side: 'exp', r, t: norm([r.n, r.y, r.d, r.mn, r.on, r.kn, r.dp, r.j].join(' ')) })),
    ...Y.rev.map(r => ({ side: 'rev', r, t: norm([r.n, r.s, r.mn, r.on, r.kn, r.dp, (r.dps || []).join(' '), r.z, r.pn, (r.to || []).map(t => t[0]).join(' ')].join(' ')) })),
  ];
  const FL = S ? F_LABEL_S : { ...F_LABEL_B, ...(hoseiOn() ? { hosei: '補正あり' } : {}) };
  const test = (x, f) => S ? (x.side === 'exp' ? FLAGS : FLAGS_REV)[f](x.r) : ({ new: isNew, zero: isGone, move: moved, juten: r => !!r.j, hosei: r => !!r.hs })[f](x.r);
  // 並び順は、行に出している数字と同じものでくらべる。歳出と歳入で意味がちがうものは、ことばも分ける
  const sortsOf = side => S ? [['amt', '実際の額が大きい順'],
    ['left', side === 'exp' ? '使わなかった額が大きい順' : side === 'rev' ? 'まだ入っていない額が大きい順' : '使わなかった額・まだ入っていない額が大きい順'],
    ['gapup', '計画より多い順（差額）'], ['gapdown', '計画より少ない順（差額）'], ['ratelow', '計画に対する割合が低い順'], ['supp', '途中で足した額が大きい順'],
    ...(side === 'rev' ? [] : [['carry', '持ち越した額が大きい順（歳出）']])]
    : [['amt', '金額が大きい順'], ['up', '増えた順'], ['down', '減った順'], ...(hoseiOn() ? [['supp', '補正の額が大きい順']] : [])];
  const st = { q: q.q || '', side: ['exp', 'rev'].includes(q.side) ? q.side : 'all', f: FL[q.f] ? q.f : '', sort: q.sort || 'amt', scene: q.scene || '', acc: q.acc || '' };
  if (!sortsOf(st.side).some(s => s[0] === st.sort)) st.sort = 'amt';
  const seg = (key, opts, cls = 'seg') => `<div class="${cls}" data-key="${key}">${opts.map(([v, l]) => `<button type="button" class="${cls === 'picks' ? 'chip pick' : ''}" data-v="${v}" aria-pressed="${st[key] === v}">${l}</button>`).join('')}</div>`;
  app.innerHTML = `<div class="page">
    <header class="page-head"><p class="eyebrow">Search ・ ${esc(yearName())}${S ? '決算' : '当初予算'}</p><h1>${S ? '決算をさがす' : '予算をさがす'}</h1>
      <p class="lead">${S ? `歳出 ${num(Y.exp.length)}事業、歳入 ${num(Y.rev.length)}明細を収録しています。事業ごとに、年度はじめの計画と実際の額をくらべられます。`
        : `歳出 ${num(Y.exp.length)}件、歳入 ${num(Y.rev.length)}件の行を収録しています。前年度だけ予算があって${KY()}は0円の行も、くらべられるようにふくめています。`}</p></header>
    <form class="search big" id="findForm" role="search"><label class="sr" for="fq">さがす言葉</label>
      <input id="fq" type="search" value="${esc(st.q)}" placeholder="例: 給食、公園、保育、防災（空白で区切ると、すべてを含むものだけ）" autocomplete="off"><button type="submit">さがす</button></form>
    <p class="chips">${SEARCH_HINTS.map(h => `<button type="button" class="chip" data-q="${esc(h)}">${esc(h)}</button>`).join('')}</p>
    <div class="filters">
      <div class="fgroup" role="group" aria-label="対象"><span class="flabel">対象</span>${seg('side', [['all', 'すべて'], ['exp', '歳出'], ['rev', '歳入']])}</div>
      <div class="fgroup wide" role="group" aria-label="${S ? '計画とのちがい' : 'しぼりこみ'}"><span class="flabel">${S ? '計画とのちがい' : 'しぼりこみ'}</span>${seg('f', [['', 'なし'], ...Object.entries(FL)], S ? 'picks' : 'seg')}</div>
      <div class="fgroup"><label class="flabel" for="fsort">並び順</label><select id="fsort"></select></div>
    </div>
    <p class="fhelp">${S ? '歳出＝使いみち、歳入＝入ってくるお金。途中で追加＝年度はじめの計画になく、途中で予算がついた。3割以上使わず＝最終の予算（1,000万円以上）の3割以上が残った。次年度へ持ち越し＝翌年度繰越額がある。成果の報告あり＝区が成果の目標と実績を報告している施策の予算事業。'
      : '歳出＝使いみち、歳入＝入ってくるお金。新規＝前年度0円で、この年度から計上。区分変更＝計上する会計・区分・番号が変わっただけの行（新設・廃止ではありません）。重点＝区の重点政策にあたる事業。名前が変わった事業や、統合・分割された事業は、つなげられずに「新規」「0円に」と出ることがあります。' + (hoseiOn() ? '補正あり＝年度の途中の補正予算（区議会で議決ずみ）で、額が変わった行。金額の列は当初予算のままです。' : '')}</p>
    <div id="results" aria-live="polite"></div>
  </div>`;
  const res = document.getElementById('results'), fq = document.getElementById('fq'), sel = document.getElementById('fsort');
  let limit = history.state?.limit || 60;
  const fillSorts = () => { sel.innerHTML = sortsOf(st.side).map(([v, l]) => `<option value="${v}" ${st.sort === v ? 'selected' : ''}>${l}</option>`).join(''); };
  const match = (o = {}) => {
    const s = { ...st, ...o }, words = norm(s.q).split(/\s+/).filter(Boolean);
    return Y.index.filter(x => (s.side === 'all' || x.side === s.side) && words.every(w => x.t.includes(w))
      && (!s.scene || (x.side === 'exp' && x.r.sc === s.scene)) && (!s.acc || String(x.r.a) === s.acc) && (!s.f || test(x, s.f)));
  };
  const setPressed = () => app.querySelectorAll('[data-key]').forEach(g => g.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === st[g.dataset.key])));
  const leftOf = x => (x.side === 'exp' ? x.r.u : x.r.w);       // 行の右はしに出している額（歳出＝使わなかった額、歳入＝まだ入っていない額）
  const keyOf = {
    amt: x => -V(x.r), left: x => -leftOf(x), gapup: x => -(x.r.x - x.r.b), gapdown: x => x.r.x - x.r.b, supp: x => -hv(x.r), carry: x => -(x.side === 'exp' ? x.r.w : 0),
    ratelow: x => (x.r.b > 0 ? x.r.x / x.r.b : Infinity), up: x => -(x.r.mt ? 0 : x.r.b - effPrev(x.r)), down: x => (x.r.mt ? 0 : x.r.b - effPrev(x.r)),
  };
  const run = () => {
    const words = norm(st.q).split(/\s+/).filter(Boolean), hits = match();
    hits.sort((a, b) => keyOf[st.sort](a) - keyOf[st.sort](b));
    const of = side => hits.filter(x => x.side === side);
    // まとめ: 会計ごとの内訳と、会計のあいだで回したお金（重なり）を分けて出す
    const box = (side, label) => {
      const h = of(side), on = h.filter(x => V(x.r)).length, val = S ? 'x' : 'b';
      const tr = h.filter(x => isTransfer(side, x.r)), trSum = sum(tr, x => x.r[val]), total = sum(h, x => x.r[val]);
      const accs = [...new Set(h.map(x => x.r.a))].sort((a, b) => a - b);
      // 重なりを引けるのは、回した先（または元）の会計の行も、いっしょに見つかっているとき
      const overlap = trSum > 0 && accs.length > 1;
      const what = S ? (side === 'exp' ? '実際に使った額' : '実際に入った額') : '予算額';
      return `<div class="fs-box"><p class="kpi-l">${label}</p><span class="bignum sm"><b>${num(h.length)}</b><small>件</small></span>
        <p class="kpi-s">${S ? `${side === 'exp' ? '年度はじめの計画' : '年度はじめの見込み'} ${esc(yen(sum(h, x => x.r.b)))}<br>${what} ${esc(yen(total))}`
          : `${KY()}の予算あり ${num(on)}件・0円 ${num(h.length - on)}件<br>合計 ${esc(yen(total))}`}</p>
        ${accs.length > 1 || trSum ? `<dl class="fs-acc">${accs.map(a => `<div><dt>${esc(ACC_SHORT[a])}</dt><dd>${esc(yen(sum(h.filter(x => x.r.a === a), x => x.r[val])))}</dd></div>`).join('')}
          ${trSum ? `<div class="tr"><dt>うち、会計のあいだで回したお金</dt><dd>${esc(yen(trSum))}</dd></div>` : ''}
          ${overlap ? `<div class="net"><dt>重なりをのぞいた${what}</dt><dd>${esc(yen(total - trSum))}</dd></div>` : ''}</dl>` : ''}
        ${trSum ? `<p class="kpi-s">${side === 'exp' ? `${esc(tr.map(x => x.r.n).slice(0, 3).join('、'))}${tr.length > 3 ? ' など' : ''}は、別の会計へ回すお金で、回した先の会計の支出と重なります。` : '一般会計などから回ってきたお金（繰入金）は、回した元の会計の収入と重なります。'}${overlap ? '' : 'この検索では片方の会計の行だけが見つかっているので、引いていません。'}</p>` : ''}</div>`;
    };
    const sc = Y.sceneBy[st.scene], gids = S ? [] : [...new Set(hits.map(x => x.r.g).filter(Boolean))];
    const conds = [st.f && ['f', `「${FL[st.f]}」`], st.side !== 'all' && ['side', st.side === 'exp' ? '歳出だけ' : '歳入だけ'], sc && ['scene', `場面「${sc.label}」`], ACC_SHORT[st.acc] && ['acc', `${ACC_SHORT[st.acc]}だけ`]].filter(Boolean);
    // 0件のとき、どの条件をはずせば見つかるかを示す
    const ways = hits.length ? [] : conds.map(([k, l]) => ({ k, l, n: match({ [k]: k === 'side' ? 'all' : '' }).length })).filter(w => w.n);
    const allOff = !hits.length && conds.length > 1 ? match({ f: '', side: 'all', scene: '', acc: '' }).length : 0;
    const row = ({ side, r }, max) => {
      const rev = side === 'rev';
      const name = `<span class="row-name"><span><em class="tag ${side}">${rev ? '歳入' : '歳出'}</em>${esc(r.n)}${r.j ? '<em class="tag">重点</em>' : ''}${S ? (rev ? '' : flagTags(r)) : moveTag(r) + hoseiTag(r)}<small>${esc([r.a === 1 ? '' : ACC_SHORT[r.a], r.kn, r.on, r.mn, rev ? r.s : ''].filter(Boolean).join(' › '))}${r.dp ? ' ・ ' + esc(r.dp) : ''}</small>
          ${rev ? `<small class="to">${r.hn ? '補正予算書の明細' : `歳入番号 ${esc(r.no)}`}${r.to ? ` ・ あてる事業: ${esc(r.to.map(t => t[0]).join('、'))}` : ''}${r.pn ? ` ・ 関係する事業: ${esc(r.pn)}` : ''}</small>` : ''}</span></span>`;
      return S ? `<a class="row s plain link" href="${rowHref(side, r, r.id)}">${name}${bullet(r.b, r.g, r.x, max)}
          <span class="row-val tnum">${esc(yen(r.x))}</span><span class="row-plan tnum">${esc(yen(r.b))}</span>${!rev && isYobi(r) ? '<span class="row-rate tnum na">—</span>' : vsPlanCell(r.x, r.b, { rev, g: r.g })}<span class="row-left tnum">${esc(yen(rev ? r.w : r.u))}</span></a>`
        : `<a class="row plain link" href="${rowHref(side, r, r.id)}">${name}
          <span class="row-bar"><i style="width:${(r.b / max * 100).toFixed(2)}%;--c:${r.a !== 1 ? SEQ : rev ? (r.z === '一般財源' ? REV_G : REV_S) : (KAN_COLOR[r.kn] || OTHER)}"></i></span>
          <span class="row-val tnum">${esc(yen(r.b))}</span><span class="row-delta">${rowDelta(r)}</span></a>`;
    };
    // 歳出と歳入は、列の意味がちがうので、見出しと凡例を分けて並べる
    const block = side => {
      const h = of(side); if (!h.length) return '';
      const rev = side === 'rev', shown = h.slice(0, limit), max = Math.max(...shown.map(x => Math.max(x.r.b, x.r.g || 0, x.r.x || 0)), 1);
      return `<section class="find-block" data-side="${side}"><h2 class="h">${rev ? '歳入（入ってくるお金）' : '歳出（使いみち）'} <small>${num(h.length)}件${h.length > limit ? `のうち ${num(limit)}件` : ''}${S && rev && F_LABEL_REV[st.f] ? `。歳入では「${F_LABEL_REV[st.f]}」明細` : ''}</small></h2>
        ${S ? blLegend(rev) + `<div class="row s head" aria-hidden="true"><span>${rev ? '明細' : '事業'}</span><span>${rev ? '見込みと実際' : '計画と実際'}</span><span>${rev ? '実際に入った額' : '実際に使った額'}</span><span>${rev ? '年度はじめの見込み' : '年度はじめの計画'}</span><span>${rev ? '見込みに対して' : '計画に対して'}</span><span>${rev ? 'まだ入っていない額' : '使わなかった額'}</span></div>` : ''}
        <div class="progs">${shown.map(x => row(x, max)).join('')}</div></section>`;
    };
    const rest = Math.max(0, of('exp').length - limit) + Math.max(0, of('rev').length - limit);
    res.innerHTML = `
      ${conds.length ? `<p class="conds">いまの条件: ${conds.map(([k, l]) => `<button type="button" class="chip on" data-off="${k}">${esc(l)} ✕</button>`).join('')}</p>` : ''}
      <div class="find-sum card">
        ${st.side !== 'rev' ? box('exp', '歳出（使いみち）') : ''}
        ${st.side !== 'exp' ? box('rev', '歳入（入ってくるお金）') : ''}
        <p class="note">${words.length ? `「${esc(st.q)}」が、事業名・区分名・担当部署${st.side !== 'exp' ? '・関係する事業の名前' : ''}にふくまれる行。` : ''}合計は、見つかった行を足したものです。</p></div>
      ${gids.map(g => reorgBox(g, true)).join('')}
      ${hits.length ? `${block('exp')}${block('rev')}
        ${rest ? `<p class="more"><button type="button" class="btn" id="moreBtn">さらに表示（残り ${num(rest)}件）</button></p>` : ''}`
        : `<div class="empty card"><p><b>この条件では見つかりませんでした。</b></p>
          ${ways.length ? `<p>条件をはずすと見つかります。</p><p class="chips">${ways.map(w => `<button type="button" class="btn plain" data-off="${w.k}">${esc(w.l)}をはずす（${num(w.n)}件）</button>`).join('')}</p>`
            : allOff ? `<p class="chips"><button type="button" class="btn plain" data-off="all">条件をすべてはずす（${num(allOff)}件）</button></p>`
            : '<p>言葉を短くするか、ひらがな・漢字を変えてみてください（例:「ゴミ」→「ごみ」「清掃」）。</p>'}</div>`}`;
    document.getElementById('moreBtn')?.addEventListener('click', () => { limit += 120; history.replaceState({ ...history.state, limit }, ''); run(); });
    res.querySelectorAll('[data-off]').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.off;
      if (k === 'all') Object.assign(st, { f: '', side: 'all', scene: '', acc: '' }); else st[k] = k === 'side' ? 'all' : '';
      setPressed(); sync();
    }));
  };
  const sync = () => {
    if (!sortsOf(st.side).some(s => s[0] === st.sort)) st.sort = 'amt';
    fillSorts();
    const p = new URLSearchParams(); for (const [k, v] of Object.entries(st)) if (v && !(k === 'side' && v === 'all') && !(k === 'sort' && v === 'amt')) p.set(k, v);
    limit = 60;
    history.replaceState({ ...history.state, limit }, '', U('find') + (p.size ? '?' + p : ''));
    drawYearSwitch();   // 年度を切りかえても、いまの検索語・絞り込み・並び順のまま
    run();
  };
  fq.addEventListener('input', () => { st.q = fq.value; sync(); });
  document.getElementById('findForm').addEventListener('submit', e => { e.preventDefault(); st.q = fq.value; sync(); });
  app.querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', () => { fq.value = st.q = b.dataset.q; sync(); }));
  app.querySelectorAll('[data-key]').forEach(g => g.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    st[g.dataset.key] = b.dataset.v; setPressed(); sync();
  }));
  sel.addEventListener('change', e => { st.sort = e.target.value; sync(); });
  fillSorts();
  run();
}

// 区の財政の状態を、4つの数字でまとめる。判断はせず、区が公表している数字を並べて読み方を添える
function healthSection() {
  const ys = Object.keys(M.result || {}).map(Number);
  if (!ys.length) return '';
  const y = M.result[Y.fy] ? Y.fy : Math.max(...ys), i = HY.indexOf(y), R = M.result[y], P = M.result[y - 1];
  const x = ACC[1].ex[i], funds = groupFunds(), ft = funds.total(y), fp = funds.years.includes(y - 1) ? funds.total(y - 1) : null;
  const free = sum(IDX.funds.filter(r => r[0] === y && r[1] === '財政調整基金'), r => r[3]);
  const ol = (side, name) => IDX.outlook[side].filter(r => r[1] === name).sort((a, b) => a[0] - b[0]);
  const inv = ol('exp', '投資的経費'), draw = ol('rev', '繰入金'), bond = ol('rev', '特別区債');
  const peak = inv.length ? inv.reduce((a, b) => (b[2] > a[2] ? b : a)) : null;
  return `<section class="sec tight" id="t-health"><h2 class="h">区の財政は、どんな状態？ <small>4つの数字で</small></h2>
    <div class="health">
      <div class="kpi"><p class="kpi-l">1. 1年の収支</p>${big(R.real, 'sm')}<p class="kpi-s">${y}年度の実質収支。入ったお金から、使ったお金と、次の年度へ持ち越す事業の財源を引いた残りです。使った額の${rate(R.real, x)}にあたります。${P ? `前の年度は ${esc(yen(P.real))}。` : ''}</p></div>
      <div class="kpi"><p class="kpi-l">2. 貯金（基金）</p>${big(ft, 'sm')}<p class="kpi-s">${y}年度末の残高。${fp != null ? `前の年度末から ${esc(signed(ft - fp))}。` : ''}このうち、使いみちが決まっていない財政調整基金は ${esc(yen(free))}。残りは、学校や庁舎の建てかえなど、目的の決まった基金です。</p></div>
      <div class="kpi"><p class="kpi-l">3. 借入（特別区債）の残高</p>${big(R.debt, 'sm')}<p class="kpi-s">${y}年度末。${P ? `前の年度末 ${esc(yen(P.debt))} から ${esc(signed(R.debt - P.debt))}。` : ''}貯金の残高は、借入の残高の${(ft / R.debt).toFixed(1)}倍です。</p></div>
      ${peak ? `<div class="kpi"><p class="kpi-l">4. これから（区の見通し）</p>${big(peak[2], 'sm')}<p class="kpi-s">建てかえなどの投資的経費の見込みが、いちばん大きい${peak[0]}年度の額（${inv[0][0]}年度は ${esc(yen(inv[0][2]))}）。区は${inv[0][0]}〜${inv.at(-1)[0]}年度の合計で、繰入金（基金の取りくずしなど）${esc(yen(sum(draw, r => r[2])))}、特別区債（新しい借入）${esc(yen(sum(bond, r => r[2])))} を見込んでいます。</p></div>` : ''}
    </div>
    <div class="card"><h3 class="h sm">どう読むか</h3>
      <p>「余裕があるか」は、1つの数字では決まりません。${y}年度は、1年の収支は${R.real >= 0 ? '黒字' : '赤字'}で、貯金の残高は借入の残高より${ft >= R.debt ? '多い' : '少ない'}状態でした。${peak ? `一方、区の見通しでは、これから数年、建てかえなどの支出が大きくなり、基金を取りくずし、新しく借入をする計画です。` : ''}</p>
      <p class="note">このサイトは、余裕がある・ないの判断はしません。区が公表している数字を並べています。貯金のうちわけは <a href="#t-fund" data-scroll="t-fund">区の貯金</a>、これからの数字は <a href="#t-out" data-scroll="t-out">これからの見通し</a> で見られます。</p>
      ${srcNote(`実質収支と特別区債の残高は ${lk('page', SRC.kessan, '決算概要')}、基金は ${lk('csv', CSV.kikin, '基金残高')}、見通しは ${lk('page', SRC.board, '中期財政見通し（令和8年1月時点）')}。4は予算でも決算でもなく、区による見込みです。`)}</div></section>`;
}

// ================= うつりかわり（計画と実際を、年度をまたいで見る） =================
function pageTrend() {
  const G = Y.tree.exp[1], A = ACC[1], AY = M.actualYears, ai = AY.map(y => HY.indexOf(y));
  const kanNames = Object.keys(IDX.hist.exp['1']), H = IDX.hist.exp['1'];
  const bigN = kanNames.filter(n => KAN_COLOR[n]).sort((a, b) => (H[b].x[ai.at(-1)] || 0) - (H[a].x[ai.at(-1)] || 0)), smallN = kanNames.filter(n => !KAN_COLOR[n] && H[n].b.some(v => v));
  const sumN = (names, key) => HY.map((_, i) => { const vs = names.map(n => H[n][key][i]).filter(v => v != null); return vs.length ? vs.reduce((a, b) => a + b, 0) : null; });
  const series = key => [...bigN.map(n => ({ name: n, color: KAN_COLOR[n], values: H[n][key] })), { name: 'そのほか', color: OTHER, values: sumN(smallN, key) }];
  const funds = groupFunds();
  const group = (rows) => { const m = new Map(); for (const r of rows) { const k = r[1] === '人件費' && r.length === 4 ? '人件費' : r[r.length - 2]; (m.get(k) ?? m.set(k, new Map()).get(k)).set(r[0], (m.get(k).get(r[0]) || 0) + r.at(-1)); } return m; };
  const natX = group(IDX.nature.x), natYears = [...new Set(IDX.nature.x.map(r => r[0]))].sort((a, b) => a - b);
  const ol = { rev: group(IDX.outlook.rev), exp: group(IDX.outlook.exp) }, olYears = [...new Set(IDX.outlook.exp.map(r => r[0]))].sort((a, b) => a - b);
  const mini = (id, name, last, base, y0, color, note) => `<div class="mini card"><p class="mini-n"><i class="sw" style="--c:${color}"></i>${esc(name)}</p>
    <p class="mini-v">${esc(yen(last))}<small>${base ? `${y0}年度（${yen(base)}）の${(last / base).toFixed(2)}倍` : ''}</small></p><div id="${id}" class="chart"></div>${note ? `<p class="mini-d">${esc(note)}</p>` : ''}</div>`;
  const rateCell = (x, g) => { if (x == null || !g) return '<td>—</td>'; const r = x / g * 100; return `<td class="heat" style="--h:${Math.max(0, Math.min(1, (100 - r) / 25)).toFixed(2)}">${r.toFixed(1)}%</td>`; };
  const first = A.ex[ai[0]], last = A.ex[ai.at(-1)];

  app.innerHTML = `<div class="page">
    <header class="page-head"><p class="eyebrow">Trends</p><h1>計画と実際のうつりかわり</h1>
      <p class="lead">${HY[0]}年度から、年度はじめの計画（当初予算）と、実際の額（決算）を並べました。決算は${AY.at(-1)}年度まで、計画は${HY.at(-1)}年度まであります。</p></header>
    <nav class="jumps flat" aria-label="このページの中へ進む">${[['t-health', '財政の状態'], ['t-total', '総額'], ['t-left', '使わなかった額'], ['t-rate', '執行率'], ['t-cmp', '使いみちをくらべる'], ['t-rev', '入ってくるお金'], ['t-fund', '貯金'], ['t-nat', '性質別'], ['t-out', 'これからの見通し']].map(([id, l]) => `<button type="button" class="chip" data-scroll="${id}">${l}</button>`).join('')}</nav>

    ${healthSection()}

    <section class="sec tight" id="t-total"><h2 class="h">一般会計の総額</h2>
      <div class="card split"><div><p class="kpi-l">実際に使った額 ${AY[0]}年度 → ${AY.at(-1)}年度</p><span class="bignum"><b>${(last / first).toFixed(2)}</b><small>倍</small></span>
        <p class="kpi-s">${esc(yen(first))} → ${esc(yen(last))}（${esc(signed(last - first))}）</p></div>
        <div><div id="tTotal" class="chart"></div>${histLegend()}</div></div>
      <p class="note">2020年度は、新型コロナウイルス感染症への対応で、年度の途中に大きな補正予算が組まれました（計画 ${esc(yen(A.eb[HY.indexOf(2020)]))} に対して、実際に使った額 ${esc(yen(A.ex[HY.indexOf(2020)]))}）。</p>
      ${histTable({ b: A.eb, x: A.ex })}</section>

    <section class="sec tight" id="t-left"><h2 class="h">最終の予算は、どうなった？</h2>
      <div class="card"><div id="tFate" class="chart"></div>${legend([{ name: '実際に使った額', color: INK }, { name: '次の年度へ持ち越した額', color: 'var(--accent)' }, { name: '使わなかった額', color: 'var(--surface)', cls: 'hollow' }])}
      ${tableTwin('表で見る', ['年度', '最終の予算', '実際に使った額', '次の年度へ', '使わなかった額', '執行率'], AY.map((y, k) => [`${y}年度`, yen(A.eg[ai[k]]), yen(A.ex[ai[k]]), yen(A.ew[ai[k]]), yen(A.eu[ai[k]]), rate(A.ex[ai[k]], A.eg[ai[k]])]))}</div></section>

    <section class="sec tight" id="t-rate"><h2 class="h">款ごとの執行率 <small>最終の予算のうち、実際に使った割合</small></h2>
      <div class="card"><div class="table-wrap"><table class="rates"><thead><tr><th>款</th>${AY.map(y => `<th>${y}</th>`).join('')}</tr></thead><tbody>
        ${[...bigN, ...smallN].map(n => `<tr><th><i class="sw" style="--c:${KAN_COLOR[n] || OTHER}"></i> ${esc(n)}</th>${ai.map(i => rateCell(H[n].x[i], H[n].g?.[i])).join('')}</tr>`).join('')}
        <tr class="total"><th>一般会計</th>${ai.map(i => rateCell(A.ex[i], A.eg[i])).join('')}</tr></tbody></table></div>
      <p class="note">色がこいほど、使わなかった・持ち越した割合が大きい年度です。執行率が低いことは、悪いこととはかぎりません（予備費は、使わずにすめば低くなります）。</p></div></section>

    <section class="sec tight" id="t-cmp"><h2 class="h">使いみち（款）を、同じ目もりでくらべる</h2>
      <div class="card">
        <div class="filters">
          <div class="fgroup wide" role="group" aria-label="くらべる款"><span class="flabel">くらべる款</span><div class="picks" id="cmpPick">${series('x').map((s, k) => `<button type="button" class="chip pick" data-i="${k}" aria-pressed="${k < 4}"><i class="sw" style="--c:${s.color}"></i>${esc(s.name)}</button>`).join('')}</div></div>
          <div class="fgroup" role="group" aria-label="見る数字"><span class="flabel">見る数字</span><div class="seg" id="cmpKey"><button type="button" data-v="x" aria-pressed="true">実際に使った額</button><button type="button" data-v="b" aria-pressed="false">年度はじめの計画</button></div></div>
          <div class="fgroup" role="group" aria-label="くらべ方"><span class="flabel">くらべ方</span><div class="seg" id="cmpMode"><button type="button" data-v="amt" aria-pressed="true">金額</button><button type="button" data-v="idx" aria-pressed="false">${HY[0]}年度＝100</button></div></div>
        </div>
        <div id="tCmp" class="chart"></div><div id="cmpLegend"></div>
        <p class="note" id="cmpNote"></p>
        ${tableTwin('表で見る（実際に使った額）', ['款', ...AY.map(y => y + '年度')], series('x').map(s => [s.name, ...ai.map(i => yen(s.values[i] || 0))]))}
      </div>
      <h3 class="h sub">積み上げで見る（実際に使った額）</h3>
      <div class="card"><div id="tStack" class="chart"></div>${legend(series('x'))}</div></section>

    <section class="sec tight" id="t-rev"><h2 class="h">入ってくるお金 <small>見込みと実際</small></h2>
      <div class="card"><div id="tRev" class="chart"></div>${histLegend(true)}${histTable({ b: A.rb, x: A.rx })}</div>
      <p class="note scale-note">下の小さなグラフは、1枚ごとに縦の目もりがちがいます（それぞれの形を見るためのものです）。点線が見込み、実線が実際です。</p>
      <div class="mini-grid" id="revMinis"></div></section>

    <section class="sec tight" id="t-fund"><h2 class="h">区の貯金（基金）の残高 <small>各年度末</small></h2>
      <div class="card"><div id="tFund" class="chart"></div>${legend(funds.series.map(s => ({ name: s.name, color: s.color })))}
      ${tableTwin('表で見る', ['基金', ...funds.years.map(y => y + '年度末')], funds.series.map(s => [s.name, ...s.values.map(v => yen(v))]))}
      ${srcNote(`区のオープンデータ ${lk('csv', CSV.kikin, '基金残高')}（説明は ${lk('page', SRC.kboard, '決算見える化ボード')}）。`)}</div></section>

    <section class="sec tight" id="t-nat"><h2 class="h">性質別（区の集計・決算）</h2>
      <p class="lead sm">実際に使った額を、人件費・扶助費・建設事業などの「性質」で分けたものです。大きな数字は${natYears.at(-1)}年度の額で、グラフは左が${natYears[0]}年度、右が${natYears.at(-1)}年度です。グラフは1枚ごとに縦の目もりがちがいます。</p>
      <div class="mini-grid">${[...natX].map(([name, m], k) => mini('mn' + k, name, m.get(natYears.at(-1)) || 0, m.get(natYears[0]) || 0, natYears[0], INK, NATURE[name])).join('')}</div>
      ${srcNote(`区の集計 ${lk('csv', CSV.nature, '歳出性質別（決算）')}（説明は ${lk('page', SRC.kboard, '決算見える化ボード')}）。`)}</section>

    <section class="sec tight" id="t-out"><h2 class="h">これからの見通し（区の推計）</h2>
      <p class="lead sm">区が公表している「中期財政見通し」です。予算でも決算でもなく、区による見込みの数字です。</p>
      <div class="card"><div class="table-wrap"><table class="sticky"><thead><tr><th>区分</th>${olYears.map(y => `<th>${y}年度</th>`).join('')}</tr></thead><tbody>
        <tr class="grp"><th>入ってくるお金</th><td colspan="${olYears.length}"></td></tr>${[...ol.rev].map(([n, m]) => `<tr><th>${esc(n)}</th>${olYears.map(y => `<td>${esc(yen(m.get(y) || 0))}</td>`).join('')}</tr>`).join('')}
        <tr class="grp"><th>使いみち</th><td colspan="${olYears.length}"></td></tr>${[...ol.exp].map(([n, m]) => `<tr><th>${esc(n)}</th>${olYears.map(y => `<td>${esc(yen(m.get(y) || 0))}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div>
      ${srcNote(`${ext(SRC.board, '中期財政見通し（令和8〜12年度、令和8年1月時点）')}。`)}</div></section>
  </div>`;

  drawHist(document.getElementById('tTotal'), { b: A.eb, x: A.ex }, '一般会計');
  drawHist(document.getElementById('tRev'), { b: A.rb, x: A.rx }, '一般会計の歳入', true);
  stackedCols(document.getElementById('tFate'), { years: AY, height: 260, label: '最終の予算のゆくえ', series: [
    { name: '実際に使った額', color: INK, values: ai.map(i => A.ex[i]) }, { name: '次の年度へ持ち越した額', color: 'var(--accent)', values: ai.map(i => A.ew[i]) }, { name: '使わなかった額', hollow: true, values: ai.map(i => A.eu[i]) }] });
  stackedCols(document.getElementById('tStack'), { years: AY, series: series('x').map(s => ({ ...s, values: ai.map(i => s.values[i]) })), label: '款ごとの決算額の推移（積み上げ）' });
  stackedCols(document.getElementById('tFund'), { years: funds.years, series: funds.series, height: 240, label: '基金残高の推移' });
  const HR = IDX.hist.rev['1'], revN = Object.keys(HR).sort((a, b) => (HR[b].x[ai.at(-1)] || 0) - (HR[a].x[ai.at(-1)] || 0)).slice(0, 8);
  document.getElementById('revMinis').innerHTML = revN.map((n, k) => mini('mr' + k, n, HR[n].x[ai.at(-1)] || 0, HR[n].x[ai[0]] || 0, AY[0], INK, KAN_REV[1][n])).join('');
  revN.forEach((n, k) => lineChart(document.getElementById('mr' + k), { years: HY, height: 120, label: n + 'の推移', series: [{ name: '見込み', color: PLAN, values: HR[n].b, dash: true }, { name: '実際', color: INK, values: HR[n].x }] }));
  [...natX].forEach(([name, m], k) => lineChart(document.getElementById('mn' + k), { years: natYears, height: 120, label: name + 'の推移', series: [{ name, color: INK, values: natYears.map(y => m.get(y) || 0) }] }));

  // 選んだ款を、同じ目もりの1枚のグラフでくらべる
  const pick = document.getElementById('cmpPick'), modeEl = document.getElementById('cmpMode'), keyEl = document.getElementById('cmpKey');
  let mode = 'amt', key = 'x';
  const drawCmp = () => {
    const all = series(key), on = [...pick.querySelectorAll('[aria-pressed="true"]')].map(b => all[b.dataset.i]);
    const idx = mode === 'idx';
    const sel = on.map(s => ({ ...s, values: idx ? s.values.map(v => (s.values[0] && v != null ? v / s.values[0] * 100 : null)) : s.values }));
    const el = document.getElementById('tCmp');
    el.replaceChildren();
    document.getElementById('cmpLegend').innerHTML = legend(on);
    document.getElementById('cmpNote').textContent = !on.length ? '款を1つ以上えらんでください。'
      : idx ? `${HY[0]}年度の額を100としたときの、各年度の大きさです。金額の大きさではなく、のび方をくらべられます。`
      : `えらんだ款の${key === 'x' ? '実際に使った額' : '年度はじめの計画'}を、同じ縦の目もりで重ねています。グラフにふれると、その年度の金額が出ます。`;
    if (on.length) lineChart(el, { years: HY, series: sel, height: 300, raw: idx, unit: idx ? v => String(Math.round(v)) : yen, label: 'えらんだ款の推移の比較' });
  };
  pick.addEventListener('click', e => { const b = e.target.closest('.pick'); if (!b) return; b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); drawCmp(); });
  const segClick = (el, set) => el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; set(b.dataset.v); el.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); drawCmp(); });
  segClick(modeEl, v => { mode = v; }); segClick(keyEl, v => { key = v; });
  drawCmp();
}

// ================= このサイトについて =================
function pageAbout() {
  const G = ACC[1], term = (T, k) => `<div><dt>${esc(T[k][0])}</dt><dd>${esc(T[k][1])}</dd></div>`;
  app.innerHTML = `<div class="page prose">
    <header class="page-head"><p class="eyebrow">About</p><h1>このサイトについて</h1>
      <p class="lead">世田谷区の予算（年度はじめに立てた計画）と決算（実際にどう使ったか）を、区民が自分で確かめられるようにするための非公式サイトです。予算そのものを見ることも、計画と実際をくらべることもできます。</p></header>

    <section class="card" id="guide"><h2>作っている人と、案内役のこと</h2>
      <p>このサイトは、<b>${esc(AUTHOR)}</b>（${esc(AUTHOR_KANA)}）が個人で作っている非公式サイトです。世田谷区が運営するものではありません。</p>
      <p>画面の右下にいる案内役の「${esc(GUIDE_NAME)}」は、${esc(AUTHOR)}の分身のキャラクターです。</p>
      <ul>
        <li><b>話すことばは、前もって書いた文と、このサイトのデータです。</b>マウスを乗せた欄（スマホでは、さわった欄や画面の真ん中に来た欄）について、その欄の金額・計画とのちがい・割合・区民1人あたりの額などを、決まった言い方にあてはめて話します。名前に「AI」と付いていますが、いまはその場でAIが文を作っているわけではありません。</li>
        <li><b>区のお金の使い方を、良い・悪いで言いません。</b>増えた・減った・計画とちがった、という事実だけを案内します。選挙や投票のお願いもしません。</li>
        <li><b>迷っているかどうかの見分けは、このブラウザの中だけで行います。</b>しばらく止まっている、上下に行ったり来たりしている、などを見て、ひとこと声をかけるだけです。どこにも送らず、記録もしません。保存するのは、ヒントのオン・オフなどの設定だけで、このブラウザの中に残ります。</li>
        <li><b>じゃまなときは、しまえます。</b>${esc(GUIDE_NAME)}を押すとメニューが開きます。「しまう」で小さくなり、「となりで話す」をオフにすると欄の説明を、「迷ったときのヒント」をオフにすると声かけを止められます。</li>
      </ul></section>

    <section class="card"><h2>見られる年度</h2>
      <div class="table-wrap"><table class="pick"><thead><tr><th>年度</th><th>予算で見る<small>年度はじめの計画（当初予算）。前の年度の予算からの増減、新しく計上された事業</small></th><th>決算で見る<small>実際の額と、計画とのちがい。事業1件・払い方・成果まで</small></th></tr></thead><tbody>
        ${YEARS.map(y => { const i = HY.indexOf(y); return `<tr><th>${y}年度（${wareki(y)}）</th><td><a href="${baseOf(y, 'plan')}">予算 ${esc(yen(G.eb[i]))}</a></td>${SETTLED.has(y) ? `<td><a href="${baseOf(y, 'cmp')}">決算 ${esc(yen(G.ex[i]))}</a></td>` : '<td class="off">年度が終わってから</td>'}</tr>`; }).join('')}
      </tbody></table></div>
      <p>金額は一般会計です。画面の上の「予算で見る／決算で見る」で、同じ場所のまま見方を切りかえられます。</p>
      <p>「うつりかわり」では、${HY[0]}年度からの計画と実際を、款・項・目の単位で見られます。</p></section>

    <section class="card"><h2>計画と実際を、どうくらべているか</h2>
      <ol class="steps-text">
        <li><b>年度はじめの計画</b>（当初予算）を出発点にします。区が「年度のはじめに何をするつもりだったか」は、ここに表れます。</li>
        <li>年度の途中に足した分（補正予算）、前の年度から持ち越した分（繰越）、やりくり（流用）を合わせたものが<b>最終の予算</b>です。</li>
        <li>最終の予算は、<b>実際に使った額</b>、<b>次の年度へ持ち越した額</b>、<b>使わなかった額</b>の3つに分かれます。</li>
        <li>「計画に対して」は、実際に使った額 ÷ 年度はじめの計画。「執行率」は、実際に使った額 ÷ 最終の予算で、区の決算概要と同じ計算です。</li>
      </ol></section>

    <section class="card"><h2>成果（区の施策評価）を、事業にどうつないでいるか</h2>
      <p>区は、実施計画にかかげた施策について、成果指標（目標と実績）と行動量（計画と実績）を「主要施策の成果」で報告しています。このサイトの「成果」のページは、その報告を、施策を構成する予算事業の決算とならべたものです。</p>
      <ul>
        <li><b>令和5年度</b>：区の資料に、施策ごとの予算事業の一覧（事業番号つき）が載っています。そのとおりにつないでいます（19施策）。</li>
        <li><b>令和6・7年度</b>：施策ごとの予算事業の一覧は、区の資料に載っていません。かわりに、区が「主要事業の説明で述べた事業」として★印を付けた事業と、施策ごとの予算現額・決算額・翌年度繰越額が公表されています。★の事業のうち、合計がこの3つと1円単位で一致する組み合わせを探し、1通りに決まったものをつないでいます。これは、このサイトが計算でたどったつなぎ方で、区が示した対応表ではありません。</li>
        <li><b>確かめ方</b>：同じ方法を令和5年度に当てると、19施策のうち18施策で、区の一覧と同じ組み合わせになりました（残りの1施策は、ほかの施策と重なる事業があり、候補のしぼり方では見つからなかったもの）。令和6・7年度は、施策ごとの特定財源の合計も、区の表と一致しました。</li>
        <li><b>成果指標の数え方</b>：区が公開しているExcelの行を1つと数えています。a) b) に分かれた指標は別々に数えるので、区の資料にある指標の数（令和7年度は188）とはちがいます。</li>
        <li><b>目標の値</b>：区のPDFの表から取り出し、実績がExcelと同じものだけに付けています。取り出せなかった指標は、目標を空欄にして、区の資料へのリンクを付けています。</li>
        <li><b>短い説明は、このサイトの要約です</b>：施策で「区がすること」と、目標に届かなかった成果指標の「理由」は、区の資料（主要事業の説明、施策評価）を読んで、このサイトが自分の言葉で短くまとめたものです。区の文章そのものではないので、正確な文は、リンク先の区の資料で確かめてください。理由は、区が書いているものだけを載せ、数字から推測したものはありません。お金が計画とちがった理由は、区の資料にないので載せていません。</li>
      </ul>
      <p class="note">A〜Dは区が付けた区分です。成果指標は施策ぜんたいのもので、事業1件ごとの成果ではありません。成果の目標が報告されているのは、実施計画の施策に入っている事業だけです。</p></section>

    <section class="card"><h2>ことば</h2>
      <h3 class="sub-h">使いみち（歳出）</h3><dl class="glossary">${['b', 's', 'c', 'f', 'g', 'x', 'w', 'u'].map(k => term(TERMS, k)).join('')}</dl>
      <h3 class="sub-h">入ってくるお金（歳入）</h3><dl class="glossary">${['b', 'g', 't', 'x', 'w', 'l'].map(k => term(TERMS_REV, k)).join('')}</dl>
      <h3 class="sub-h">そのほか</h3><dl class="glossary">
        <div><dt>一般会計・特別会計</dt><dd>区の基本の会計が一般会計。国民健康保険・後期高齢者医療・介護保険は、保険料などで運営するため別の会計（特別会計）で管理します。学校給食費会計は令和7年度末で廃止されました。</dd></div>
        <div><dt>款・項・目・節</dt><dd>予算書・決算書の区分。款がいちばん大きく、項、目の順に細かくなります。節は払い方（給料、委託料、工事請負費など）の区分です。</dd></div>
        <div><dt>一般財源・特定財源</dt><dd>使いみちが決まっていないお金（区税など）が一般財源。国や都の補助金のように使いみちが決まっているお金が特定財源。</dd></div>
        <div><dt>基金・特別区債</dt><dd>基金は区の貯金、特別区債は区の借入。</dd></div>
      </dl></section>

    <section class="card"><h2>もとにしたデータ</h2>
      <ul>
        <li>${ext(SRC.kboard, '世田谷区「決算見える化ボード」のオープンデータ')}：一般会計歳出決算・一般会計歳入決算（CSV、${M.actualYears[0]}〜${M.actualYears.at(-1)}年度。名前は「一般会計」ですが特別会計もふくみます）、基金残高、歳出性質別、歳入財源別</li>
        <li>${ext(SRC.board, '世田谷区「予算の見える化ボード」のオープンデータ')}：一般会計歳出予算・一般会計歳入予算（CSV、${HY[0]}〜${HY.at(-1)}年度の当初予算）、中期財政見通し</li>
        <li>${ext(SRC.kessan, '決算概要')}・${ext(SRC.gaiyo, '当初予算概要')}・${ext(SRC.oshirase, '区のおしらせ「せたがや」令和8年4月15日号')}：全体の額の確認、増減の説明、実質収支、特別区債の残高</li>
        <li>${ext(SRC.yosansho, `${wareki(M.fy)}世田谷区予算・同説明書`)}：${M.fy}年度の節別内訳、事業の掲載ページ、歳入とそれをあてる事業の関係</li>
        ${HOSEI ? `<li>${ext(HOSEI.src.books, `${wareki(HOSEI.fy)}補正予算（補正予算書）`)}・${ext(HOSEI.src.summary, '補正予算概要')}：第1〜${HOSEI.rounds.length}次の補正予算の、事業・歳入の明細ごとの補正額と、補正であてる事業（歳入歳出補正予算事項別明細書）。議決日は区議会の「定例会・臨時会の結果」（${HOSEI.rounds.map(rd => ext(rd.result, `第${rd.no}次`)).join('・')}）から</li>` : ''}
        <li>${ext(SRC.jinko, '世田谷区全域の人口と世帯数')}：各年度4月1日の人口（1人あたりの計算に使用）</li>
        <li>${ext(SRC.seika, '主要施策の成果')}（令和5〜7年度の「2.主要事業の説明」「3.予算の執行実績」）・${ext(SRC.hyoka, '評価結果')}（施策評価のExcel）：施策と成果指標・行動量の名前と数値、★印の事業、施策ごとの執行実績</li>
      </ul>
      <p>オープンデータは「クリエイティブ・コモンズ 表示 4.0 国際」で提供されています。このサイトはそれを加工して作成しました。データの作成日: ${esc(M.built)}</p>
      <p class="note">予算・同説明書、「主要施策の成果」と「評価結果」${HOSEI ? '、補正予算書' : ''}、決算概要・当初予算概要・区のおしらせは、区のオープンデータではありません（上のライセンスの対象外です）。このサイトでは、名前と数値、区の説明の短い要約だけを出典とともに示し、文章そのものは転載していません。この形で使うことは、2026年12月15日に区に確認し、了承を得ています。</p></section>

    <section class="card"><h2>数字の確かめ方</h2>
      <ul>
        <li>決算のCSVに入っている当初予算額が、予算のCSVと、${M.actualYears[0]}〜${M.actualYears.at(-1)}年度のすべての会計で一致することを確認しています。</li>
        <li>「当初＋補正＋繰越＋流用＝予算現額」が、すべての年度・会計で成り立つことを確認しています。</li>
        <li>一般会計の歳入総額・歳出総額・予算現額・不用額が、区の決算概要（令和6・7年度）と一致することを確認しています。令和7年度は、予算現額 ${esc(yen(G.eg[HY.indexOf(2025)]))}、支出済額 ${esc(yen(G.ex[HY.indexOf(2025)]))}、不用額 ${esc(yen(G.eu[HY.indexOf(2025)]))}、執行率 ${rate(G.ex[HY.indexOf(2025)], G.eg[HY.indexOf(2025)])}。</li>
        <li>基金の残高が、決算概要の額と一致することを確認しています。</li>
        <li>「使わなかった額」は、区の決算概要と同じく「予算現額 − 支出済額 − 翌年度繰越額」で計算しています。</li>
        <li>歳入のデータは、同じ収入（歳入番号）が、予算の行と実績の行、担当の部署ごとの行に分かれています。このサイトでは歳入番号で1件にまとめ、まとめたあとの合計が元のデータと一致することを確認しています。</li>
        <li>予備費は、ほかの費目へ回して使うお金なので、「使った額」ではなく、回した額（充用）と残った額を出しています。</li>
        <li>年度はじめの計画が名目だけ（1,000円など）で、実際の額がその10倍をこえるときは、割合ではなく差額で出しています。</li>
      </ul></section>

    <section class="card warn"><h2>読むときの注意</h2>
      <ul>
        <li><b>計画より多い・少ないは、良い・悪いではありません。</b>入札で安く契約できた、見込みより利用が少なかった、国の制度が変わった、工事が次の年度にずれた、などの理由があります。</li>
        <li><b>理由は、このサイトでは分かりません。</b>区のオープンデータには、事業の説明や、計画とちがった理由が書かれていません。実施計画の施策については、${ext(SRC.seika, '主要施策の成果')}に区の説明があり、「成果」のページから該当ページへ進めます。</li>
        <li><b>年度の途中の区分の組み替え</b>で、事業が別の番号に変わることがあります。事業の年度ごとの推移は、同じ事業番号をたどったものです。</li>
        <li><b>${M.fy}年度は、まだ予算だけ</b>です。決算は年度が終わったあとに公表されます。</li>
        <li><b>過去の年度の予算の「払い方（節）」</b>は、決算のデータに入っている当初予算額を節ごとに足したものです。予算書から取った${M.fy}年度とは、出どころがちがいます。「あてる収入」と予算書のページは、${M.fy}年度だけにあります。</li>
        <li><b>職員の給料と手当は、すべて「職員費」に計上</b>されています。民生費や教育費などの額には入っていません。</li>
        <li><b>「1人あたり」は単純な割り算</b>です。金額をその年度の人口で割っただけで、1人が受けるサービスの額ではありません。</li>
        <li><b>全会計の合計は単純な足し算</b>です。一般会計から特別会計へ回すお金などが、両方の会計に入っています。</li>
        <li><b>「くらしの場面」と「あなたの区民税のねだん」は、このサイト独自の整理</b>です。区の公式な分類ではありません。</li>
      </ul></section>

    <section class="card"><h2>デザインの参考</h2>
      <p>国内のWebデザインギャラリー3つから選んだサイトの要素を、取り入れています。</p>
      <div class="table-wrap"><table><thead><tr><th>ギャラリー</th><th>参考サイト</th><th>取り入れた要素</th></tr></thead><tbody>
        <tr><th>Web Design Clip</th><td>${ext('https://www.lawsonbank.jp/about/', '探検！ローソン銀行')}</td><td>「発見1・2…」の大きな章番号、島のイラスト、案内役のキャラクターが話し言葉で説明する構成</td></tr>
        <tr><th>Web Design Clip</th><td>${ext('https://corp.shiseido.com/report/jp/2021/', '資生堂 統合レポート2021')}</td><td>「戦略 → 進捗 → 実績」の順に読ませる章立て。計画・最終の予算・実績の3つの数字を並べる見せ方</td></tr>
        <tr><th>SANKOU!</th><td>${ext('https://nedan.ja-kyosai.or.jp/', 'みらいのねだん（JA共済）')}</td><td>お金を身近な「ねだん」に言いかえる、くらしの場面ごとのアイコン、角丸のカード</td></tr>
        <tr><th>SANKOU!</th><td>${ext('https://town-event.kaonavi.jp/', 'kaonavi Town イベントレポート')}</td><td>構想した街を形にする見立て（設計図＝計画、建物＝実際）、step 1〜4 で歩みをたどる構成</td></tr>
        <tr><th>MUUUUU.ORG</th><td>${ext('https://www.shigaku-tokyo.or.jp/', '東京都私学財団')}</td><td>等角投影（アイソメトリック）の「まち」のメインビジュアル、英字の小見出し＋番号の章立て、丸いボタン</td></tr>
      </tbody></table></div></section>
  </div>`;
}
function pageNotFound() { app.innerHTML = `<div class="page"><p class="empty">ページが見つかりませんでした。<a href="${U('')}">ホームへ</a></p></div>`; }

// ================= 案内役（AIおぐおぐ）: カーソルの乗った欄のひとこと =================
//   ひとことは短く（だいたい40字まで）。画面に出ている名前や数字はくり返さず、「押すと、こういうことがわかる」と、
//   押してみたくなるように言う。押せない欄は、見えていない事実をひとつだけ言う。
//   lines の2つめは、同じ欄にもう一度ふれたときのひとこと。良い・悪いは言わない。説明できない欄は null
const TALK_POSES = ['think', 'handchest', 'wink-point', 'smile', 'stareyes'];
const poseFor = s => TALK_POSES[[...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TALK_POSES.length];
const sentence = parts => parts.filter(Boolean).map(String).reduce((acc, x) => (acc ? acc + (/[。？！?!]$/.test(acc) ? '' : '。') : '') + x, '');
const HREF_RE = /^#\/(\d{4})\/(yosan\/|kessan\/)?(exp|rev|scene|seika)\/([^?]*)(?:\?(.*))?$/;
// 言い回しの札。話すときに guide.js が、TALK_VARY の候補から順番に選ぶ
const phrase = (k, ...args) => `\uE000${[k, ...args].join('\uE002')}\uE001`;
const talk = (el, pose, title, lines) => { lines = lines.filter(Boolean); return lines.length ? { el, pose, title, lines } : null; };
function flat(el) {
  if (!el) return '';
  const c = el.cloneNode(true);
  c.querySelectorAll('br').forEach(x => x.replaceWith('、'));
  c.querySelectorAll('a').forEach(x => x.remove());
  return c.textContent.replace(/\s+/g, ' ').replace(/[。、\s]+$/, '').trim();
}

// ほかの年度・見方のデータ（入口の2つのまちなど）。まだ読んでいなければ読みはじめ、今回は index.json の集計だけで話す
function dataOf(year, lens) {
  if (Y.fy === year && Y.lens === lens) return Y;
  const d = cache.get(`${year}${lens}`);
  if (!d) loadYear(year, lens).catch(() => {});
  return d || null;
}
const VD = (D, n) => n[D.val] || 0;
const nameOf = x => x.name ?? x.n;
const acctOf = n => pathOf(n)[0].code;
const nodeIn = (D, side, codes) => codes.slice(1).reduce((n, c) => n?.kids.get(c), D.tree[side][codes[0]]);
const biggest = (list, f) => list.reduce((m, x) => (f(x) > 0 && (!m || f(x) > f(m)) ? x : m), null);
// いま開いている区分（つかいみち・どこからのページ）
function curNode() {
  const m = location.hash.match(/^#\/\d{4}\/(?:yosan\/|kessan\/)?(exp|rev)(?:\/([^?]*))?/);
  if (!m) return null;
  const codes = (m[2] || '').split('/').filter(Boolean).map(Number);
  return codes.length ? nodeIn(Y, m[1], codes) : Y.tree[m[1]][1];
}
// いま開いているページの範囲（区分・くらしの場面・施策）。数字のカードと払い方の行で使う
function curScope() {
  const m = location.hash.match(/^#\/\d{4}\/(?:yosan\/|kessan\/)?(scene|seika)\/([^/?]+)/);
  if (m) return m[1] === 'scene' ? Y.sceneBy[m[2]] : Y.polBy?.[decodeURIComponent(m[2])];
  return curNode();
}
const rowsIn = x => (x.side ? leafRows(x) : x.rows);
// 割合は「約4割」のように言う。1割に満たないときは %
function wari(part, whole) {
  const p = whole > 0 ? part / whole : 0;
  if (p > 1.05) return `約${p < 10 ? p.toFixed(1) : Math.round(p)}倍`;
  if (p >= 0.95) return 'ほぼすべて';
  if (p >= 0.095) return `約${Math.round(p * 10)}割`;
  return p >= 0.01 ? `約${Math.round(p * 100)}%` : '1%未満';
}
const about = v => num(v >= 1e4 ? Math.round(v / 100) * 100 : v >= 1000 ? Math.round(v / 10) * 10 : Math.round(v));
// 区分の中身。中身が1つだけの段（「議会費」の中の「議会費」など）は、下の段までおりる
function partsOf(n) { let x = n; while (x.kids?.size === 1) x = [...x.kids.values()][0]; return x.kids?.size ? [...x.kids.values()] : x.rows; }
// 前の年度・計画からの動きを、押して確かめたくなる問いにする（動きが小さいときは話さない）
function moveAsk(now, base, settled, rev = false) {
  if (!(base > 0) || Math.abs(now - base) < base * 0.03) return '';
  const up = now > base;
  return sentence([phrase('move', settled ? `${rev ? '見込み' : '計画'}より${yen(Math.abs(now - base))}${up ? '多く' : '少なく'}${rev ? '入った' : '使った'}` : `前の年度より${yen(Math.abs(now - base))}${up ? 'ふえた' : 'へった'}`), phrase('where')]);
}

// ---- 欄の種類ごとのひとこと ----
function sceneLines(D, id, year, lens) {
  const settled = lens === 'cmp', s = D?.sceneBy[id], h = IDX.sceneHist[id], i = HY.indexOf(year);
  const b = s ? s.b : h.b[i], x = s ? s.x : h.x[i], p = s ? s.p : h.b[i - 1];
  return [LIFE_SCENE[id], settled ? moveAsk(x, b, true) : moveAsk(b, p, false)];
}
function nodeLines(D, n) {
  const rev = n.side === 'rev', gen = acctOf(n) === 1, parts = partsOf(n).filter(k => VD(D, k) > 0), top = parts.length > 1 && biggest(parts, k => VD(D, k));
  const life = n.level === 'acct' ? LIFE_ACCT[n.code] : n.level === 'kan' && gen ? (rev ? LIFE_REV : LIFE_KAN)[n.name] : '';
  const big = top && phrase('big', `「${nameOf(top)}」`);
  const hs = D.live && HOSEI?.fy === D.fy && hv(n) ? sentence([phrase('hoseiNode', signed(hv(n))), phrase('where')]) : '';
  return [life || sentence([big, phrase('node')]), hs, life && big, D.settled ? moveAsk(n.x, n.b, true, rev) : moveAsk(n.b, n.p, false, rev)];
}
// 事業のひとこと。うつりかわり → 収入 → 払い方 → 担当の順に、言えることをひとつだけ
function progHook(D, r) {
  if (D.live && r.hs && HOSEI?.fy === D.fy) {   // 進行中の年度は、年度の途中の補正をまず話す
    if (r.hn) return phrase('hoseiNew');
    if (r.s) return phrase(r.s > 0 ? 'hosei' : 'hoseiCut', yen(Math.abs(r.s)));
  }
  const arr = (D.settled ? r.h?.x : r.h?.b) || [], now = arr[D.yi], j = arr.findIndex(v => v > 0);
  if (now > 0 && j >= 0 && j < D.yi) {
    const k = now / arr[j];
    if (k >= 1.5) return phrase('grow', `${HY[j]}年度`, `約${k < 10 ? +k.toFixed(1) : Math.round(k)}倍`);
    if (k <= 0.6) return phrase('shrink', `${HY[j]}年度`, wari(arr[j] - now, arr[j]));
  }
  if (now > 0 && j === D.yi && j > 0) return phrase('fresh', `${HY[j]}年度`, D.settled ? '使った' : '予算がついた');
  if (D.settled && r.x > 0) {
    const rs = D.rev.filter(x => x.pe && x.pe[0] === r.a && x.pe[4] === r.id && x.x > 0), t = sum(rs, x => x.x);
    if (t >= r.x * 0.3) return phrase('fund', FUND_FROM[biggest(rs, x => x.x).z] || 'ほかから', wari(t, r.x));
    const s = r.sec?.length ? biggest(r.sec, x => x[3]) : null;
    if (s && s[3] >= r.x * 0.5) return phrase('pay', wari(s[3], r.x), `「${s[0]}」`);
  }
  return LIFE_KIND[r.t] || (r.dp && phrase('who', r.dp)) || '';
}
function progLine(D, r, go) {
  if (isYobi(r)) return LIFE_KAN['予備費'];
  return sentence([progHook(D, r), go]);
}
function revRowLine(D, r, go = '') {
  const v = VD(D, r), p = r.pe ? D.exp.find(x => x.a === r.pe[0] && x.id === r.pe[4]) : (t => t && D.exp.find(x => x.a === t[1] && x.id === t[5]))(r.to?.find(x => x.length > 1));
  const pv = p ? VD(D, p) : 0;
  if (r.hn && D.live) return sentence([phrase('hoseiRev'), go]);
  return sentence([pv > 0 && v >= pv * 0.01 ? phrase('share', `「${p.n}」`, wari(v, pv)) : LIFE_FUND[r.z] && phrase(`fund:${r.z}`), go]);
}
function polLine(D, p) {
  const top = biggest(p.rows, r => r.x);
  return sentence([top && phrase('polBig', `「${top.n}」`), phrase('pol')]);
}
// 大きな数字のカード（押せない）。見えていない事実をひとつだけ
function kpiTalk(k) {
  const label = flat(k.querySelector('.kpi-l, p')), v = Number(k.querySelector('[data-v]')?.dataset.v) || 0;
  const pre = TALK_KPI.find(([re]) => re.test(label));
  if (pre) return talk(k, pre[1], '', [pre[2]]);
  if (k.classList.contains('fs-box')) return talk(k, 'think', '', ['1件ずつの額は、下の一覧で見てみてね']);
  const E1 = Y.exp.filter(r => r.a === 1), R1 = Y.rev.filter(r => r.a === 1), G = Y.tree.exp[1], GR = Y.tree.rev[1];
  const inTrio = !!k.closest('.trio'), N = (inTrio && curScope()) || G;
  const rev = N.side === 'rev' || /入った|入っていない|あきらめた/.test(label), S = rev && !inTrio ? GR : N;
  const rows = rowsIn(S), kids = S.side ? partsOf(S) : S.rows;
  const named = (r, f) => r && phrase('big', `「${r.n}」の${yen(f(r))}`);
  let line;
  if (/使わなかった/.test(label)) line = named(biggest(E1.filter(r => !isYobi(r)), r => r.u), r => r.u);
  else if (/まだ入っていない/.test(label)) line = named(biggest(R1, r => r.w), r => r.w);
  else if (/あきらめた/.test(label)) line = named(biggest(R1, r => r.l), r => r.l);
  else if (/区民1人あたり/.test(label)) { const tax = [...GR.kids.values()].find(x => x.name === '特別区税'), tv = tax ? VD(Y, tax) : 0; line = tv > 0 && `このうち区民税などは約${about(tv / Y.pop)}円で、${wari(tv, VD(Y, GR))}なんだ`; }
  else if (/前年度|前の年度/.test(label)) { const i = Y.yi - 1, A = ACC[1]; line = A.eb[i] && A.ex[i] && `計画の${rate(A.ex[i], A.eb[i])}を使った年なんだ`; }
  else if (/施策を構成/.test(label)) line = named(biggest([...new Set(Y.pols.flatMap(p => p.rows))], r => r.x), r => r.x);
  else if (/施策/.test(label)) { const p = biggest(Y.pols, p => p.x); line = p && phrase('big', `「${p.name}」`); }
  else if (/成果指標/.test(label)) line = 'A〜Dは、区がつけた区分なんだ。マスにふれてみてね';
  else if (/最終の予算/.test(label)) {
    const r = rev ? biggest(rows, r => Math.abs(r.g - r.b)) : biggest(rows, r => r.g - r.b);
    line = r && `${rev ? 'いちばん動いた' : 'いちばん足した'}のは「${r.n}」なんだ`;
  } else {   // 計画・実際の総額
    const plan = /計画|見込み|の予算/.test(label), val = x => (plan ? x.b : x.x) || 0, top = biggest(kids, val);
    line = !rev && !inTrio && v > 0 ? phrase('day', yen(v / 365)) : top && phrase('bigShare', `「${nameOf(top)}」`, wari(val(top), val(S)));
  }
  return talk(k, 'stareyes', '', [line]);
}
// 払い方（節）の行
function secTalk(row) {
  const name = row.dataset.sec;
  if (!name || name === 'そのほか') return null;
  const d = row.closest('details.prog'), r = d && Y.exp.find(x => x.id === d.dataset.id && x.a === Number(d.dataset.a));
  if (r) { const s = r.sec?.find(x => x[0] === name); return talk(row, poseFor(name), '', [s && r.x > 0 && `この事業の${wari(s[3], r.x)}が、この払い方なんだ`]); }
  if (Y.settled) {
    const scope = curScope() || Y.tree.exp[1], secX = x => sum((x.sec || []).filter(s => s[0] === name), s => s[3]), top = biggest(rowsIn(scope), secX);
    return talk(row, poseFor(name), '', [top && phrase('big', `「${top.n}」`)]);
  }
  // 予算の年度は、目ごとの節（予算書）しかない
  const amt = list => sum(list.filter(s => s[0] === name), s => s[1]), top = biggest(Object.entries(Y.sections || {}).filter(([key]) => key.startsWith('1-')), ([, list]) => amt(list));
  const n = top && nodeIn(Y, 'exp', top[0].split('-').map(Number));
  return talk(row, poseFor(name), '', [n && phrase('big', `「${n.name}」`)]);
}
// 事業の、年度ごとの計画と実際（小さな棒）
function pairTalk(pb) {
  const P = pb.closest('.pairs'), i = Number(pb.dataset.i), get = s => (s || '').split(',').map(v => (v === '' ? null : Number(v)));
  const b = get(P?.dataset.hb)[i], x = get(P?.dataset.hx)[i];
  return talk(pb, 'think', '', [x != null && b > 0 ? phrase('rate', `計画の${rate(x, b, 0)}`) : x == null && HY[i] > DEFAULT_YEAR && '実際の額は、年度が終わってから出るんだ']);
}
// 予算の1年の帯のかけら。その分がいちばん大きいものを言う
const JR_TERM = [
  [/^年度はじめの計画/, r => r.b], [/^途中で足した/, r => r.s], [/^途中で減らした/, r => -r.s], [/^前の年度から持ち越した/, r => r.c],
  [/^やりくり/, r => r.f], [/^ほかの費目へ回した/, r => -r.f], [/^実際に使った/, r => r.x], [/^次の年度へ持ち越した/, r => r.w], [/^使わなかった/, r => (isYobi(r) ? 0 : r.u)],
];
function jrTalk(seg) {
  const h = seg.dataset.tip.split('\n')[0].trim();
  const n = JR_SCOPE.get(seg.closest('.jr')?.getAttribute('aria-label')), term = JR_TERM.find(([re]) => re.test(h));
  if (!n || !term) return null;
  const rows = n.side ? leafRows(n) : n.rows || [n], top = rows.length > 1 && biggest(rows, term[1]);
  return talk(seg, poseFor(h), '', [top && phrase('big', `「${top.n}」の${yen(term[1](top))}`)]);
}
// 身近なギモンのボタン。答えの一部を先に言って、押したくさせる
function askTalk(ask) {
  const id = ask.dataset.scroll, E1 = Y.exp.filter(r => r.a === 1), G = Y.tree.exp[1];
  let line = '';
  if (id === 'nedan') { const s = Y.scenes[0]; line = s && `20万円なら「${s.label}」に約${num(Math.round(2000 * VD(Y, s) / VD(Y, G)) * 100)}円。あなたの額でも試してみてね`; }
  else if (id === 'gap') { const r = biggest(E1.filter(r => !isYobi(r)), r => r.u); line = r && sentence([phrase('big', `「${r.n}」`), '一覧も見てみてね']); }
  else if (id === 'seika') { const inds = Y.pols.flatMap(p => p.ind); line = `${inds.length}個の目標のうち、届いたのは${gradeCount(inds).A}個なんだ。どんな目標かな？`; }
  else if (ask.tagName === 'A') line = '収支と貯金と借入、ならべて見てみよう';
  return talk(ask, 'go', '', [line || '押すと、答えのところへ行けるよ']);
}

function describeEl(t) {
  if (!Y || !t?.closest) return null;
  // 成果のマス（施策の成果指標1つ）
  const g = t.closest('.gd[data-p]');
  if (g) { const p = Y.polBy[g.dataset.p], i = p?.ind[Number(g.dataset.i)]; if (i) return talk(g, 'handchest', '', [sentence([phrase('grade', GRADE[i.grade][0]), phrase('ind')])]); }
  // 事業1件（開くと、くわしい情報）の見出し
  const sm = t.closest('details.prog > summary');
  if (sm) { const d = sm.parentElement, r = Y.exp.find(x => x.id === d.dataset.id && x.a === Number(d.dataset.a)); if (r) return talk(sm, poseFor(r.id), '', [progLine(Y, r, phrase('open'))]); }
  // リンクの行・図（場面・区分・事業・施策）。入口のまちのように、ほかの年度・見方へのリンクも、その年度のデータで話す
  const a = t.closest('a[href^="#/"]'), m = a?.getAttribute('href').match(HREF_RE);
  if (m) {
    const year = Number(m[1]), lens = lensOf(year, (m[2] || '').replace('/', '')), D = dataOf(year, lens);
    const kind = m[3], rest = m[4].split('/').filter(Boolean).map(decodeURIComponent), hl = new URLSearchParams(m[5] || '').get('hl');
    const sc = kind === 'scene' && IDX.scenes.find(s => s.id === rest[0]);
    if (sc) return talk(a, poseFor(sc.id), '', sceneLines(D, sc.id, year, lens));
    if (D && (kind === 'exp' || kind === 'rev')) {
      const codes = rest.map(Number);
      const r = hl && (kind === 'exp' ? D.exp.find(x => x.id === hl && x.a === codes[0]) : D.revBy[`${codes[0]}/${hl}`]);
      if (r) return talk(a, poseFor(r.id), '', [kind === 'exp' ? progLine(D, r, phrase('prog')) : revRowLine(D, r, phrase('prog'))]);
      const n = nodeIn(D, kind, codes);
      if (n) return talk(a, poseFor(n.name), '', nodeLines(D, n));
    }
    if (D && kind === 'seika' && D.polBy?.[rest[0]]) return talk(a, 'handchest', '', [polLine(D, D.polBy[rest[0]])]);
  }
  // 大きな数字のカード
  const k = t.closest('.kpi, .trio > div, .fs-box');
  if (k) return kpiTalk(k);
  // 収入の明細の行（リンクのない行）
  const rr = t.closest('.row.rev[id^="r-"]'), cn = rr && curNode();
  if (cn) { const r = Y.revBy[`${acctOf(cn)}/${rr.id.slice(2)}`]; if (r) return talk(rr, poseFor(r.id), '', [revRowLine(Y, r)]); }
  // 払い方（節）の行
  const sr = t.closest('[data-sec]');
  if (sr) return secTalk(sr);
  // 年度と見方をえらぶ欄
  const yp = t.closest('.yp-b');
  if (yp) {
    if (yp.classList.contains('off')) return talk(yp, 'think', '', ['決算は、年度が終わってから出るんだ。もう少し待っててね']);
    const y = Number(yp.getAttribute('href')?.match(/^#\/(\d{4})/)?.[1]), i = HY.indexOf(y), A = ACC[1], plan = yp.classList.contains('plan');
    return talk(yp, 'wink-point', '', [plan ? (A.eb[i - 1] ? `前の年度より${yen(Math.abs(A.eb[i] - A.eb[i - 1]))}${A.eb[i] > A.eb[i - 1] ? 'ふえた' : 'へった'}予算なんだ。${phrase('where')}` : 'この年度の予算を見てみよう') : sentence([phrase('rate', `計画の${rate(A.ex[i], A.eb[i])}`), phrase('check')])]);
  }
  const ask = t.closest('.ask');
  if (ask) return askTalk(ask);
  const q = t.closest('a.chip[href*="find?q="]');
  if (q) return talk(q, 'go', '', [`「${q.textContent.trim()}」でさがしてみるね`]);
  const pick = t.closest('.picks button, .chip.pick');
  if (pick) return talk(pick, 'think', '', [`「${pick.textContent.trim()}」で、しぼってみるね`]);
  const jump = t.closest('.jumps [data-scroll], .nextq [data-scroll]');
  if (jump) return talk(jump, 'go', '', ['押すと、そこまで行けるよ']);
  const dq = t.closest('.door-q li');
  if (dq) return talk(dq, 'wink-point', '', ['答えは、この扉の中にあるんだ。入ってみてね']);
  // 図のかけら（ツールチップのあるもの）。数字はツールチップに出るので、何のお金かか、読み方を話す
  const tip = t.closest('[data-tip]');
  if (tip) {
    if (tip.matches('.pb')) return pairTalk(tip);
    if (tip.matches('.jr-seg')) return jrTalk(tip);
    const h = tip.dataset.tip.split('\n')[0].trim(), sc = IDX.scenes.find(s => s.label === h);
    const life = LIFE_KAN[h] || LIFE_REV[h] || (sc && LIFE_SCENE[sc.id]);
    if (life) return talk(tip, poseFor(h), '', [life]);
    const how = TALK_TIP.find(([sel]) => tip.matches(sel));
    return how ? talk(tip, how[1], '', [how[2]]) : null;
  }
  return null;
}
setDescriber(describeEl);

// ================= ルーター =================
// 戻る・進むのときは、前に見ていた位置へ戻す（位置と、検索の表示件数を履歴に持たせる）
history.scrollRestoration = 'manual';
let saveTimer = 0;
const saveY = () => history.replaceState({ ...history.state, y: Math.round(scrollY) }, '');
window.addEventListener('scroll', () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveY, 150); }, { passive: true });
// リンクを押した瞬間と、ページを離れるときにも位置を残す（スクロールの通知を待たない）
document.addEventListener('click', e => { if (e.target.closest('a[href]')) saveY(); }, true);
window.addEventListener('pagehide', saveY);
// 固定ヘッダーにかくれないように、要素の頭をヘッダーのすぐ下へ
function underHeader(el) {
  const h = document.querySelector('.site-header').getBoundingClientRect().height;
  window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + scrollY - h - 10), behavior: 'instant' });
}
function scrollToId(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('fold');      // たたんである章は、開いてから移動する
  underHeader(el);
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
}
// 年度と見方の切りかえ: 同じページ・同じ条件のまま、年度か見方だけを変える。いまのURLから作るので、検索や絞り込みのあとにも呼ぶ
function drawYearSwitch() {
  const [pathStr, qs = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const parts = pathStr.split('/').filter(Boolean).map(decodeURIComponent);
  if (YEARS.includes(Number(parts[0]))) parts.shift();
  if (parts[0] === 'yosan' || parts[0] === 'kessan') parts.shift();
  // 行き先の年度 v・見方 lens での、同じページのURL
  const hrefFor = (v, lens) => {
    if (!SETTLED.has(v)) lens = 'plan';
    const keep = new URLSearchParams(qs); keep.delete('hl'); keep.delete('jump'); keep.delete('near');
    // 絞り込みと並び順のことばは、予算と決算でちがうので、同じ見方のあいだだけ引きつぐ
    if (lens !== Y.lens) { keep.delete('f'); keep.delete('sort'); keep.delete('g'); keep.delete('view'); keep.delete('top'); }
    let path = parts;
    if (parts[0] === 'seika') {
      if (lens === 'plan') path = [];   // 成果は決算の側にだけある。予算の側ではホームへ
      else if (parts[1] && v !== Y.fy) {
        // 施策は、計画がかわると番号がかわる。同じ名前の施策へ。なければ一覧で、同じ予算事業をふくむ施策を案内する
        const cur = Y.polBy?.[parts[1]], list = IDX.seika?.[v] || [];
        const same = cur && list.find(p => p[1] === cur.name);
        path = same ? ['seika', same[0]] : ['seika'];
        if (!same && cur && list.length) keep.set('near', `${Y.fy}:${cur.no}`);
      }
    }
    return `${baseOf(v, lens)}${path.map(encodeURIComponent).join('/')}${keep.size ? '?' + keep : ''}`;
  };
  document.getElementById('yearSwitch').innerHTML = YEARS.map(v => `<a href="${hrefFor(v, Y.lens)}" ${v === Y.fy ? 'aria-current="true"' : ''}><b>${wareki(v).replace('年度', '')}</b><small>${SETTLED.has(v) ? '予算・決算' : '予算のみ'}</small></a>`).join('');
  // せまい画面では、年度は1行のえらぶ欄にする（ヘッダーを低くたもつため）
  document.getElementById('yearSel').innerHTML = YEARS.map(v => `<option value="${hrefFor(v, Y.lens)}" ${v === Y.fy ? 'selected' : ''}>${wareki(v)}（${SETTLED.has(v) ? '予算・決算' : '予算のみ'}）</option>`).join('');
  // 見方の切りかえ。進行中の年度は、決算がまだない
  document.getElementById('lensSwitch').innerHTML = `
    <a href="${hrefFor(Y.fy, 'plan')}" ${Y.lens === 'plan' ? 'aria-current="true"' : ''}><b>予算で見る</b><small>年度はじめの計画</small></a>
    ${Y.hasActual ? `<a href="${hrefFor(Y.fy, 'cmp')}" ${Y.lens === 'cmp' ? 'aria-current="true"' : ''}><b>決算で見る</b><small>実際と、計画とのちがい</small></a>`
      : `<span class="off" title="${Y.fy}年度の決算は、年度が終わったあとに公表されます"><b>決算で見る</b><small>年度が終わってから</small></span>`}`;
}
let rendered = false, routeSeq = 0;
async function route() {
  // 「#/…」以外のハッシュ（本文へスキップなど）は、ページの切りかえとして扱わない
  if (location.hash && !location.hash.startsWith('#/')) { if (rendered) return; history.replaceState(null, '', '#/'); }
  clearTimeout(saveTimer);
  const seq = ++routeSeq;
  const [pathStr, qs = ''] = location.hash.replace(/^#\/?/, '').split('?');
  let parts = pathStr.split('/').filter(Boolean).map(decodeURIComponent);
  const q = Object.fromEntries(new URLSearchParams(qs));
  const top = !parts.length;                 // 「#/」＝入口（予算の扉と決算の扉）
  const year = YEARS.includes(Number(parts[0])) ? Number(parts.shift()) : DEFAULT_YEAR;
  const seg = parts[0] === 'yosan' || parts[0] === 'kessan' ? parts.shift() : '';
  const page = top ? 'top' : parts[0] || 'home';
  // 成果は決算の側にだけあるので、予算の側から来ても決算で開く
  const lens = page === 'seika' && SETTLED.has(year) ? 'cmp' : lensOf(year, seg);
  const back = history.state?.seen ? history.state : null;
  if (!back) history.replaceState({ seen: 1, y: 0 }, '');
  const y = await loadYear(year, lens);
  if (seq !== routeSeq) return;   // 読みこみ中に、別のページへ移った
  Y = y;
  rendered = true;
  resetResponsive();
  const root = document.documentElement;
  root.dataset.mode = Y.settled ? 'settled' : 'draft';
  root.dataset.lens = Y.lens;
  root.dataset.page = page;
  document.querySelectorAll('.site-nav a').forEach(a => {
    const nav = a.dataset.nav;
    // 成果は決算の側のページ。予算で見ているときも、同じ年度の決算の成果へ（進行中の年度は案内のページ）
    a.setAttribute('href', nav === 'home' ? U('') : nav === 'seika' && Y.hasActual ? UK('seika') : U(nav));
    a.toggleAttribute('aria-current', nav === (page === 'scene' ? 'home' : page));
  });
  drawYearSwitch();
  if (page === 'top') pageTop();
  else if (page === 'home') (Y.settled ? homeSettled : homeDraft)();
  else if (page === 'exp' || page === 'rev') pageTree(page, parts.slice(1), q);
  else if (page === 'scene') pageScene(parts[1]);
  else if (page === 'seika') pageSeika(parts.slice(1), q);
  else if (page === 'find') pageFind(q);
  else if (page === 'trend') pageTrend();
  else if (page === 'about') pageAbout();
  else pageNotFound();
  const names = { top: '', home: '', exp: 'つかいみち', rev: 'どこから', scene: 'くらしの場面', seika: '成果', find: 'さがす', trend: 'うつりかわり', about: 'このサイトについて' };
  const h1 = page === 'home' || page === 'top' ? '' : app.querySelector('h1')?.textContent.trim();
  document.title = [h1 && h1 !== names[page] ? h1 : '', names[page], page === 'top' ? 'せたがや 予算・決算まる見え' : `せたがや 予算・決算まる見え（${Y.fy}年度${Y.settled ? '決算' : '当初予算'}）`].filter(Boolean).join(' | ');
  if (back?.y) { const go = () => window.scrollTo({ top: back.y, behavior: 'instant' }); go(); setTimeout(go, 0); setTimeout(go, 120); }
  else if (q.jump) setTimeout(() => scrollToId(q.jump), 30);
  else if (!q.hl) window.scrollTo({ top: 0, behavior: 'instant' });
  // 案内役（AIおぐおぐ）に、いまのページのようすを渡す
  const gi = HY.indexOf(Y.fy);
  guidePage({ page, sub: parts[1] || '', fy: Y.fy, wareki: wareki(Y.fy), lens: Y.lens, live: Y.live, settled: Y.settled, hasActual: Y.hasActual,
    base: baseOf(Y.fy, Y.lens), planHome: baseOf(M.fy, 'plan'), firstSettled: wareki(Math.min(...SETTLED)), lastSettled: wareki(Math.max(...SETTLED)),
    perCap: Y.pop ? num(perCap(Y.settled ? ACC[1].ex[gi] : ACC[1].eb[gi])) : '' });
}
app.addEventListener('toggle', e => { if (e.target.matches?.('details.prog') && e.target.open) drawProg(e.target); }, true);
// ページの中の移動（URLは変えない）
document.addEventListener('click', e => {
  const s = e.target.closest('[data-scroll]');
  if (s) { e.preventDefault(); scrollToId(s.dataset.scroll); return; }
  const unfold = e.target.closest('[data-unfold]');
  if (unfold) { unfold.closest('.sec').classList.remove('fold'); return; }
  const more = e.target.closest('[data-more]');
  if (more) { more.closest('.card, .tabpanel, .sec').classList.add('all'); more.parentElement.remove(); return; }
  if (e.target.closest('.skip')) { e.preventDefault(); app.focus({ preventScroll: true }); app.scrollIntoView({ block: 'start' }); return; }
  // せまい画面のメニュー
  const header = document.querySelector('.site-header'), tg = e.target.closest('.nav-toggle');
  if (tg) tg.setAttribute('aria-expanded', header.classList.toggle('open'));
  else if (header.classList.contains('open') && (e.target.closest('.site-nav a') || !e.target.closest('.site-header'))) { header.classList.remove('open'); header.querySelector('.nav-toggle').setAttribute('aria-expanded', 'false'); }
});
document.getElementById('yearSel').addEventListener('change', e => { location.hash = e.target.value; });
window.addEventListener('hashchange', route);
initTips();
route();
