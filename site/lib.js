// 書式・ツールチップ・グラフの部品
// 金額の単位はすべて「円」。表示するときに億円・万円へ直す

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = new Intl.NumberFormat('ja-JP');
export const num = n => nf.format(Math.round(n));

// 円 → { n: '1,949', u: '億円' }
export function yenParts(v) {
  const a = Math.abs(v);
  if (a >= 1e8) {
    const oku = v / 1e8;
    return { n: Math.abs(oku) >= 100 ? num(oku) : String(+oku.toFixed(1)), u: '億円' };
  }
  if (a >= 1e4) return { n: num(v / 1e4), u: '万円' };
  return { n: num(v), u: '円' };
}
export const yen = v => { const p = yenParts(v); return p.n + p.u; };
// 円 → 「173億8,540万円」（万円の位まで）
export function yenLong(v) {
  const man = Math.round(Math.abs(v) / 1e4), oku = Math.floor(man / 1e4), rest = man % 1e4;
  if (!man) return num(v) + '円';
  return (v < 0 ? '−' : '') + (oku ? num(oku) + '億' : '') + (rest ? num(rest) + '万' : '') + '円';
}
export const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + yen(Math.abs(v));
// 金額があるのに「0.0%」と出ないよう、まるめて0になるときは「0.1%未満」と書く
export function pct(v, total, d = 1) {
  if (!total) return '—';
  const x = v / total * 100, min = 10 ** -d;
  return v > 0 && x < min / 2 ? `${min.toFixed(d)}%未満` : x.toFixed(d) + '%';
}
export function delta(v, p) {
  if (!p && v) return { kind: 'new', text: '新しく計上' };
  if (p && !v) return { kind: 'zero', text: `前年度 ${yen(p)} → 0円` };
  if (!p && !v) return { kind: 'none', text: '—' };
  const d = v - p, r = d / p * 100;
  return { kind: d > 0 ? 'up' : d < 0 ? 'down' : 'same', d, r, text: `${signed(d)}（${r > 0 ? '+' : r < 0 ? '−' : '±'}${Math.abs(r).toFixed(1)}%）` };
}
export const wareki = y => (y >= 2020 ? `令和${y - 2018}年度` : y === 2019 ? '令和元年度' : `平成${y - 1988}年度`);

// ---- ツールチップ: data-tip="1行目\n2行目…"。1行目を強調する。値は textContent で入れる ----
const tipEl = () => document.getElementById('tooltip');
function showTip(text, x, y) {
  const el = tipEl();
  el.replaceChildren();
  text.split('\n').forEach((line, i) => {
    const d = document.createElement(i === 0 ? 'strong' : 'span');
    d.textContent = line;
    el.append(d);
  });
  el.hidden = false;
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x + 14)) + 'px';
  el.style.top = (y + h + 28 > window.innerHeight ? y - h - 12 : y + 18) + 'px';
}
export const hideTip = () => { tipEl().hidden = true; };
export function initTips() {
  document.addEventListener('pointermove', e => {
    const t = e.target.closest?.('[data-tip]');
    if (t) showTip(t.dataset.tip, e.clientX, e.clientY); else hideTip();
  });
  document.addEventListener('focusin', e => {
    const t = e.target.closest?.('[data-tip]');
    if (t) { const r = t.getBoundingClientRect(); showTip(t.dataset.tip, r.left + r.width / 2, r.top + r.height / 2); }
  });
  document.addEventListener('focusout', hideTip);
  window.addEventListener('scroll', hideTip, { passive: true });
}
export { showTip };

// ---- 幅に合わせて描き直す ----
// 描き直しは次のコマに回す（観測の途中で大きさを変えると、ブラウザが「ResizeObserver loop」の警告を出すため）
let ro = null;
export function resetResponsive() {
  ro?.disconnect();
  ro = new ResizeObserver(es => requestAnimationFrame(() => {
    for (const e of es) { const el = e.target, w = Math.round(e.contentRect.width); if (w && w !== el._w && el.isConnected) { el._w = w; el._draw(w); } }
  }));
}
export function responsive(el, draw) { if (!el) return; el._draw = draw; el._w = 0; ro.unobserve(el); ro.observe(el); }

const svgEl = (w, h, inner, label) => `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label || '')}">${inner}</svg>`;
// 目もり: 億円（小さいときは万円）の単位で、きりのよい間隔にする
function niceTicks(max, count = 4) {
  const unit = max >= 1e8 ? 1e8 : max >= 1e4 ? 1e4 : 1, m = Math.max(max / unit, 1e-9);
  const p = 10 ** Math.floor(Math.log10(m / count));
  const step = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => m / x <= count) || 10 * p;
  const n = Math.max(1, Math.ceil(m / step - 1e-9));
  return Array.from({ length: n + 1 }, (_, i) => i * step * unit);
}

// ---- 折れ線（年度の推移）。series: [{name, color, values, dash}]、values は円（null は線を切る） ----
export function lineChart(el, { years, series, height = 220, unit = yen, label = '', raw = false }) {
  responsive(el, w => {
    const m = { l: 74, r: 20, t: 16, b: 30 }, H = height;
    const iw = w - m.l - m.r, ih = H - m.t - m.b;
    const top = Math.max(1, ...series.flatMap(s => s.values.filter(v => v != null)));
    const ticks = raw ? [0, 1, 2, 3, 4].map(i => Math.ceil(top / 200) * 50 * i) : niceTicks(top, H < 160 ? 2 : 4), max = ticks.at(-1);
    const x = i => m.l + (years.length === 1 ? iw / 2 : iw * i / (years.length - 1));
    const y = v => m.t + ih * (1 - v / max);
    let g = '';
    ticks.forEach((v, i) => {
      g += `<line x1="${m.l}" x2="${w - m.r}" y1="${y(v)}" y2="${y(v)}" class="${i ? 'grid' : 'axis'}"/><text x="${m.l - 8}" y="${y(v) + 4}" class="tick" text-anchor="end">${i ? esc(unit(v)) : '0'}</text>`;
    });
    const step = w < 420 ? 2 : 1;
    years.forEach((yr, i) => { if ((years.length - 1 - i) % step === 0) g += `<text x="${x(i)}" y="${H - 8}" class="tick" text-anchor="middle">${yr}</text>`; });
    for (const s of series) {
      let d = '', pen = false;
      s.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; });
      if (series.length === 1) {
        const pts = s.values.map((v, i) => [i, v]).filter(p => p[1] != null);
        if (pts.length > 1) g += `<path d="${d}L${x(pts.at(-1)[0])} ${y(0)}L${x(pts[0][0])} ${y(0)}Z" fill="${s.color}" opacity=".1"/>`;
      }
      g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.dash ? 2 : 2.5}" ${s.dash ? 'stroke-dasharray="2 5"' : ''} stroke-linejoin="round" stroke-linecap="round"/>`;
      const li = s.values.findLastIndex(v => v != null);
      if (li >= 0) g += s.dash
        ? `<circle cx="${x(li)}" cy="${y(s.values[li])}" r="4.5" fill="var(--surface)" stroke="${s.color}" stroke-width="2"/>`
        : `<circle cx="${x(li)}" cy="${y(s.values[li])}" r="5" fill="${s.color}" class="ring"/>`;
    }
    g += `<line class="cross" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" visibility="hidden"/>`;
    g += series.map((s, k) => `<circle class="dot ring" data-k="${k}" r="5" fill="${s.color}" visibility="hidden"/>`).join('');
    g += `<rect class="hit" x="${m.l - 10}" y="${m.t}" width="${iw + 20}" height="${ih}" fill="transparent" tabindex="0" aria-label="${esc(label)}。左右の矢印キーで年度を選べます"/>`;
    el.innerHTML = svgEl(w, H, g, label);
    const svg = el.firstElementChild, cross = svg.querySelector('.cross'), dots = [...svg.querySelectorAll('.dot')], hit = svg.querySelector('.hit');
    let cur = years.length - 1;
    const at = (i, cx, cy) => {
      cur = i;
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
      dots.forEach((d, k) => { const v = series[k].values[i]; if (v == null) d.setAttribute('visibility', 'hidden'); else { d.setAttribute('cx', x(i)); d.setAttribute('cy', y(v)); d.setAttribute('visibility', 'visible'); } });
      const lines = [`${years[i]}年度（${wareki(years[i])}）`, ...series.map(s => (series.length > 1 ? s.name + '  ' : '') + (s.values[i] == null ? 'まだありません' : unit(s.values[i])))];
      showTip(lines.join('\n'), cx, cy);
    };
    const off = () => { cross.setAttribute('visibility', 'hidden'); dots.forEach(d => d.setAttribute('visibility', 'hidden')); hideTip(); };
    hit.addEventListener('pointermove', e => {
      const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * (w / r.width);
      const i = Math.max(0, Math.min(years.length - 1, Math.round((px - m.l) / (iw / Math.max(1, years.length - 1)))));
      e.stopPropagation(); at(i, e.clientX, e.clientY);
    });
    hit.addEventListener('pointerleave', off);
    hit.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const i = Math.max(0, Math.min(years.length - 1, cur + (e.key === 'ArrowRight' ? 1 : -1)));
      const r = svg.getBoundingClientRect(); at(i, r.left + x(i) * r.width / w, r.top + r.height / 2);
    });
    hit.addEventListener('blur', off);
  });
}

// ---- 積み上げ棒（年度ごと）。series: [{name, color, values, hollow}] ----
export function stackedCols(el, { years, series, height = 280, unit = yen, label = '' }) {
  responsive(el, w => {
    const m = { l: 74, r: 8, t: 12, b: 30 }, H = height, iw = w - m.l - m.r, ih = H - m.t - m.b;
    const totals = years.map((_, i) => series.reduce((s, x) => s + (x.values[i] || 0), 0));
    const ticks = niceTicks(Math.max(...totals)), max = ticks.at(-1);
    const band = iw / years.length, bw = Math.min(40, band * 0.62);
    const y = v => m.t + ih * (1 - v / max);
    let g = '';
    ticks.forEach((v, i) => {
      g += `<line x1="${m.l}" x2="${w - m.r}" y1="${y(v)}" y2="${y(v)}" class="${i ? 'grid' : 'axis'}"/><text x="${m.l - 8}" y="${y(v) + 4}" class="tick" text-anchor="end">${i ? esc(unit(v)) : '0'}</text>`;
    });
    years.forEach((yr, i) => {
      const cx = m.l + band * (i + .5);
      let acc = 0;
      series.forEach((s, k) => {
        const v = s.values[i] || 0; if (!v) return;
        const y1 = y(acc + v), y0 = y(acc), hh = Math.max(0, y0 - y1 - 2);
        const top = k === series.findLastIndex(z => (z.values[i] || 0) > 0);
        const paint = s.hollow ? `fill="var(--surface)" stroke="var(--ink)" stroke-width="1.5"` : `fill="${s.color}"`;
        g += top
          ? `<path d="M${cx - bw / 2} ${y1 + hh}V${y1 + 4}a4 4 0 0 1 4-4h${bw - 8}a4 4 0 0 1 4 4V${y1 + hh}Z" ${paint}/>`
          : `<rect x="${cx - bw / 2}" y="${y1}" width="${bw}" height="${hh}" ${paint}/>`;
        acc += v;
      });
      g += `<text x="${cx}" y="${H - 8}" class="tick" text-anchor="middle">${w < 420 ? "'" + String(yr).slice(2) : yr}</text>`;
      const tip = [`${yr}年度（${wareki(yr)}）  合計 ${unit(totals[i])}`, ...series.map(s => `${s.name}  ${unit(s.values[i] || 0)}`).reverse()].join('\n');
      g += `<rect x="${cx - band / 2}" y="${m.t}" width="${band}" height="${ih}" fill="transparent" class="colhit" tabindex="0" data-tip="${esc(tip)}"/>`;
    });
    el.innerHTML = svgEl(w, H, g, label);
  });
}

// ---- 小さな折れ線（一覧の行に添える） ----
export function spark(values, color = 'var(--seq)', w = 84, h = 26) {
  const vs = values.map(v => v ?? null), has = vs.filter(v => v != null);
  if (has.length < 2) return '';
  const max = Math.max(...has) || 1, x = i => 3 + (w - 6) * i / (vs.length - 1), y = v => h - 3 - (h - 6) * v / max;
  let d = '', pen = false;
  vs.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; });
  const li = vs.findLastIndex(v => v != null);
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><path d="${d}" fill="none" stroke="var(--axis)" stroke-width="1.5"/><circle cx="${x(li)}" cy="${y(vs[li])}" r="2.5" fill="${color}"/></svg>`;
}

// ---- 計画と実際を1本でくらべる棒 ----
//   うすい帯 = 最終の予算（g）、こい棒 = 実際の額（x）、たて線 = 年度はじめの計画（b）。max は一覧のなかの最大値
export function bullet(b, g, x, max) {
  const p = v => Math.max(0, Math.min(100, v / (max || 1) * 100)).toFixed(2);
  return `<span class="bl" aria-hidden="true"><i class="bl-g" style="width:${p(g)}%"></i><i class="bl-x" style="width:${p(x)}%"></i>${b > 0 ? `<i class="bl-b" style="left:${p(b)}%"></i>` : ''}</span>`;
}

// ---- 予算の1年: 上の段＝予算がどう作られたか、下の段＝その予算がどうなったか（同じ目もり） ----
//   parts: [{ name, v, cls, note }]。v が0以下のものは描かない（減らした分は文で添える）
export function journey(top, bottom, { tick, tickLabel, label = '' } = {}) {
  const max = Math.max(top.reduce((s, p) => s + Math.max(0, p.v), 0), bottom.reduce((s, p) => s + Math.max(0, p.v), 0), tick || 0, 1);
  const row = (title, parts) => `<div class="jr-row"><p class="jr-t">${esc(title)}</p><div class="jr-bar">${parts.filter(p => p.v > 0).map(p =>
    `<span class="jr-seg ${p.cls}" style="width:${(p.v / max * 100).toFixed(3)}%" tabindex="0" data-tip="${esc(`${p.name}\n${yen(p.v)}${p.note ? '\n' + p.note : ''}`)}">${p.v / max >= 0.16 ? `<b>${esc(p.name)}</b><small>${esc(yen(p.v))}</small>` : ''}</span>`).join('')}</div></div>`;
  const key = parts => parts.filter(p => p.v > 0).map(p => `<li><i class="jr-k ${p.cls}"></i><span>${esc(p.name)}</span><b>${esc(yen(p.v))}</b>${p.term ? `<small>${esc(p.term)}</small>` : ''}</li>`).join('');
  return `<div class="jr" role="group" aria-label="${esc(label)}">
    <div class="jr-plot">${tick ? `<div class="jr-tick ${tick / max > 0.6 ? 'r' : ''}" style="left:${(tick / max * 100).toFixed(3)}%"><span>${esc(tickLabel)}</span></div>` : ''}
      ${row('予算のなりたち', top)}${row('予算のゆくえ', bottom)}</div>
    <div class="jr-keys"><ul>${key(top)}</ul><ul>${key(bottom)}</ul></div></div>`;
}

// ---- ツリーマップ（面積＝金額）。items: [{name, v, color, href, tip}] ----
function squarify(items, x, y, w, h) {
  const out = [], total = items.reduce((s, i) => s + i.v, 0);
  if (!total) return out;
  const scale = w * h / total;
  let rest = items.map(i => ({ i, a: i.v * scale })), X = x, Y = y, W = w, H = h;
  const worst = (row, side) => { const s = row.reduce((t, r) => t + r.a, 0), mx = Math.max(...row.map(r => r.a)), mn = Math.min(...row.map(r => r.a)); return Math.max(side * side * mx / (s * s), s * s / (side * side * mn)); };
  while (rest.length) {
    const side = Math.min(W, H);
    let row = [rest[0]], k = 1;
    while (k < rest.length && worst([...row, rest[k]], side) <= worst(row, side)) row.push(rest[k++]);
    const s = row.reduce((t, r) => t + r.a, 0), thick = s / side;
    let off = 0;
    for (const r of row) {
      const len = r.a / thick;
      out.push(W >= H ? { i: r.i, x: X, y: Y + off, w: thick, h: len } : { i: r.i, x: X + off, y: Y, w: len, h: thick });
      off += len;
    }
    if (W >= H) { X += thick; W -= thick; } else { Y += thick; H -= thick; }
    rest = rest.slice(k);
  }
  return out;
}
export function treemap(el, items, { label = '', restTarget = '' } = {}) {
  const all = items.filter(i => i.v > 0).sort((a, b) => b.v - a.v);
  responsive(el, w => {
    const h = Math.round(Math.max(260, Math.min(460, w * 0.56)));
    el.style.height = h + 'px';
    el.setAttribute('role', 'group'); el.setAttribute('aria-label', label);
    // 押せない・読めないほど小さいタイルは、小さい順に「そのほか」へまとめる（一覧へ進むタイルになる）
    const minW = 60, minH = 34;
    let list = [...all], rest = [], boxes;
    for (;;) {
      const merged = rest.length ? [...list, { name: `そのほか ${rest.length}区分`, v: rest.reduce((s, i) => s + i.v, 0), color: 'var(--c-other)', rest: true, tip: `そのほか ${rest.length}区分\n${rest.slice(0, 8).map(i => `${i.name} ${yen(i.v)}`).join('\n')}${rest.length > 8 ? '\n…' : ''}\n押すと下の一覧へ進みます` }] : list;
      boxes = squarify(merged, 0, 0, w, h);
      if (list.length <= 1 || !boxes.some(r => r.w < minW || r.h < minH)) break;  // 「そのほか」自身も押せる大きさになるまで
      rest.unshift(list.pop());
    }
    el.innerHTML = boxes.map(r => {
      const big = r.w > 96 && r.h > 54, mid = r.w > 56 && r.h > 28;
      const inner = big ? `<span class="tm-name">${esc(r.i.name)}</span><span class="tm-val">${esc(yen(r.i.v))}</span>${r.i.sub && r.h > 76 ? `<span class="tm-sub">${esc(r.i.sub)}</span>` : ''}` : mid ? `<span class="tm-name sm">${esc(r.i.name)}</span>` : '';
      const style = `left:${r.x + 1}px;top:${r.y + 1}px;width:${Math.max(0, r.w - 2)}px;height:${Math.max(0, r.h - 2)}px;--c:${r.i.color}`;
      if (r.i.rest) return `<button type="button" class="tm rest" data-scroll="${esc(restTarget)}" style="${style}" data-tip="${esc(r.i.tip)}">${inner}</button>`;
      return `<a class="tm" href="${esc(r.i.href)}" style="${style}" data-tip="${esc(r.i.tip)}" aria-label="${esc(r.i.name + ' ' + yen(r.i.v))}">${inner}</a>`;
    }).join('');
  });
}

// ---- お金の流れ（左: 入ってくる → まんなか: 区のさいふ → 右: 使いみち） ----
export function flow(el, { left, right, total, centerLabel, label = '' }) {
  responsive(el, w => {
    const narrow = w < 520, H = 452, pad = 9, nodeW = 12, lx = narrow ? 108 : Math.min(190, w * 0.27), rx = w - lx, cx = w / 2, cw = 18;
    const usable = n => H - 16 - pad * (n - 1);
    const lay = (arr) => { const k = usable(arr.length) / total; let yy = 8; return arr.map(n => { const o = { ...n, y: yy, h: Math.max(1.5, n.v * k), sum: total }; yy += o.h + pad; return o; }); };
    const L = lay(left), R = lay(right);
    let g = '';
    const band = (x0, y0, h0, x1, y1, h1, color, tip) => {
      const mx = (x0 + x1) / 2;
      return `<path d="M${x0} ${y0}C${mx} ${y0} ${mx} ${y1} ${x1} ${y1}V${y1 + h1}C${mx} ${y1 + h1} ${mx} ${y0 + h0} ${x0} ${y0 + h0}Z" fill="${color}" opacity=".32" class="band" tabindex="0" data-tip="${esc(tip)}"/>`;
    };
    // 片側ぶんを描く。細い帯にも名前を付け、札が重なるときは下へずらす
    const side = (nodes, isLeft) => {
      let acc = 8, bottom = -99;
      for (const n of nodes) {
        const hc = n.v * (H - 16) / n.sum, tip = `${n.name}\n${yen(n.v)}（${pct(n.v, n.sum)}）${n.note ? '\n' + n.note : ''}`;
        g += isLeft ? band(lx + nodeW, n.y, n.h, cx - cw / 2, acc, hc, n.color, tip) : band(cx + cw / 2, acc, hc, rx - nodeW, n.y, n.h, n.color, tip);
        acc += hc;
        g += `<rect x="${isLeft ? lx : rx - nodeW}" y="${n.y}" width="${nodeW}" height="${n.h}" rx="3" fill="${n.color}"/>`;
        const two = n.h >= 30, tx = isLeft ? lx - 8 : rx + 8, anchor = isLeft ? ' text-anchor="end"' : '';
        const top = Math.max(n.y + n.h / 2 - (two ? 15 : 8), bottom + 2);
        bottom = top + (two ? 30 : 15);
        g += two
          ? `<text x="${tx}" y="${top + 12}"${anchor} class="flabel"><tspan class="fname">${esc(n.name)}</tspan><tspan x="${tx}" dy="14" class="fval">${esc(yen(n.v))}</tspan></text>`
          : `<text x="${tx}" y="${top + 12}"${anchor} class="flabel"><tspan class="fname">${esc(n.name)}</tspan>${narrow ? '' : `<tspan dx="6" class="fval">${esc(yen(n.v))}</tspan>`}</text>`;
      }
    };
    side(L, true); side(R, false);
    g += `<rect x="${cx - cw / 2}" y="8" width="${cw}" height="${H - 16}" rx="5" class="fcenter"/>`;
    g += `<text x="${cx}" y="${H / 2}" text-anchor="middle" class="fcenter-t" transform="rotate(-90 ${cx} ${H / 2})" dy="4">${esc(centerLabel)}</text>`;
    el.innerHTML = svgEl(w, H, `<g class="${narrow ? 'narrow' : ''}">${g}</g>`, label);
  });
}

// ---- 予算のまち: 等角投影の建物。1フロア＝100億円 ----
//   plots: [{id, name, short, v, plan, href, icon, tip}]
//   mode 'built'  … 建物＝実際に使った額（v）。点線の枠＝年度はじめの計画（plan）。計画をこえた階は色を変える
//   mode 'draft'  … まだ計画だけの年度。建物を設計図（点線）で描く
export function town(el, plots, { floorK = 1e10, label = '', mode = 'built' } = {}) {
  const cols = 4, rows = Math.ceil(plots.length / cols);
  const cells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push({ r, c });
  cells.sort((a, b) => (a.r + a.c) - (b.r + b.c) || a.c - b.c);
  const sorted = [...plots].sort((a, b) => b.v - a.v);
  const placed = sorted.map((p, i) => ({ ...p, ...cells[i], rank: i + 1 }));
  responsive(el, w => {
    const tw = Math.min(150, (w - 24) / (cols + rows) * 2), th = tw / 2, bw = tw * 0.56;  // タイルと建物の幅
    const tags = tw >= 104;  // 幅があるときだけ名前札を出す（せまいときは番号。名前は下の一覧）
    const maxV = Math.max(...sorted.map(p => Math.max(p.v, p.plan || 0))), floorH = Math.min(26, 240 / (maxV / floorK)), pxPer = floorH / floorK;
    const maxH = maxV * pxPer;
    const ox = w / 2 + (rows - cols) * tw / 4, oy = maxH + (tags ? 96 : 54);
    const H = oy + (cols + rows) * th / 2 + 44;
    const P = (c, r) => [ox + (c - r) * tw / 2, oy + (c + r) * th / 2];
    let g = '';
    const A = P(-0.25, -0.25), B = P(cols + 0.25, -0.25), C = P(cols + 0.25, rows + 0.25), Dd = P(-0.25, rows + 0.25);
    g += `<path d="M${A}L${B}L${C}L${Dd}Z" class="island"/><path d="M${Dd}L${C}L${B}v16L${C[0]} ${C[1] + 16}L${Dd[0]} ${Dd[1] + 16}Z" class="island-side"/>`;
    placed.sort((a, b) => (a.r + a.c) - (b.r + b.c));
    for (const p of placed) {
      const [cx, cy] = P(p.c + .5, p.r + .5), hw = bw / 2, hh = bw / 4, bh = Math.max(3, p.v * pxPer);
      const ph = mode === 'built' && p.plan ? Math.max(3, p.plan * pxPer) : 0;   // 計画の高さ
      const box = (h0, h1) => ({   // 高さ h0〜h1 の箱の、左の壁・右の壁・屋根
        l: `M${cx - hw} ${cy - h1}L${cx} ${cy + hh - h1}V${cy + hh - h0}L${cx - hw} ${cy - h0}Z`,
        r: `M${cx + hw} ${cy - h1}L${cx} ${cy + hh - h1}V${cy + hh - h0}L${cx + hw} ${cy - h0}Z`,
        t: `M${cx} ${cy - hh - h1}L${cx + hw} ${cy - h1}L${cx} ${cy + hh - h1}L${cx - hw} ${cy - h1}Z`,
      });
      const body = box(0, bh);
      let floors = '';
      for (let f = 1; f * floorH < bh - 1; f++) floors += `<path d="M${cx - hw} ${cy - f * floorH}L${cx} ${cy + hh - f * floorH}L${cx + hw} ${cy - f * floorH}" class="floor"/>`;
      let extra = '';
      if (ph && bh > ph + 1.5) {          // 計画より多く使った: こえた階に色を付ける
        const o = box(ph, bh);
        extra = `<path d="${o.l}" class="over-l"/><path d="${o.r}" class="over-r"/><path d="M${cx - hw} ${cy - ph}L${cx} ${cy + hh - ph}L${cx + hw} ${cy - ph}" class="plan-line"/>`;
      } else if (ph && ph > bh + 1.5) {   // 計画より少ない: 計画の高さまで、点線の枠（設計図）を残す
        const o = box(bh, ph);
        extra = `<path d="${o.l}" class="wire"/><path d="${o.r}" class="wire"/><path d="${o.t}" class="wire"/>`;
      }
      const topY = Math.max(bh, ph);
      p._top = [cx, cy - topY];
      g += `<a href="${esc(p.href)}" class="bld ${mode}" data-id="${esc(p.id)}" data-tip="${esc(p.tip)}" aria-label="${esc(p.tip.replace(/\n/g, '、'))}">
        <ellipse cx="${cx}" cy="${cy + hh * .5}" rx="${hw * 1.15}" ry="${hh * 1.1}" class="shadow"/>
        <path d="${body.l}" class="wall-l"/><path d="${body.r}" class="wall-r"/>${floors}<path d="${body.t}" class="roof"/>${extra}
        ${tags ? '' : `<path d="M${cx} ${cy - topY - hh - 4}v${hh + 2}" class="pole"/><g class="sign"><circle cx="${cx}" cy="${cy - topY - hh - 17}" r="13" class="sign-bg"/><text x="${cx}" y="${cy - topY - hh - 12}" text-anchor="middle" class="sign-no">${p.rank}</text></g>`}
      </a>`;
    }
    // 名前札: 屋根の上に立てる。札どうしが重なるときは、上へずらして棒をのばす
    if (tags) {
      const boxes = [], ph = 34;
      for (const p of [...placed].sort((a, b) => a._top[1] - b._top[1])) {
        const name = p.short || p.name, val = yen(p.v);
        const pw = 30 + Math.max(name.length * 12, val.length * 7.4) + 10;
        const x = Math.max(2, Math.min(w - pw - 2, p._top[0] - pw / 2));
        let y = p._top[1] - ph - 14;
        for (let guard = 0; guard < 40 && boxes.some(b => x < b.x + b.w + 3 && b.x < x + pw + 3 && y < b.y + ph + 3 && b.y < y + ph + 3); guard++) y -= 6;
        y = Math.max(2, y);
        boxes.push({ x, y, w: pw });
        g += `<a href="${esc(p.href)}" class="tagp" data-tip="${esc(p.tip)}" tabindex="-1" aria-hidden="true">
          <path d="M${p._top[0]} ${p._top[1]}V${y + ph}" class="pole"/><circle cx="${p._top[0]}" cy="${p._top[1]}" r="2.5" class="pole-dot"/>
          <rect x="${x}" y="${y}" width="${pw}" height="${ph}" rx="10" class="tag-bg"/>
          <g transform="translate(${x + 6} ${y + 8}) scale(.75)" class="ic">${p.icon}</g>
          <text x="${x + 29}" y="${y + 14.5}" class="plot-name">${esc(name)}</text><text x="${x + 29}" y="${y + 27.5}" class="plot-val">${esc(val)}</text></a>`;
      }
    }
    g += `<g transform="translate(12 ${H - 34})" class="town-key"><rect width="14" height="${floorH}" y="${22 - floorH}" class="wall-l"/><text x="20" y="20">1フロア ＝ ${esc(yen(floorK))}</text></g>`;
    el.innerHTML = svgEl(w, H, g, label);
  });
}
