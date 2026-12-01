(function () {
'use strict';
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('dpm-' + k)) ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('dpm-' + k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } }
};
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const k in attrs || {}) k.startsWith('on') ? e.addEventListener(k.slice(2), attrs[k]) : e.setAttribute(k, attrs[k]);
  kids.forEach(c => e.append(c)); return e;
}
function s(tag, attrs, text) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
  if (text !== undefined) e.textContent = text; return e;
}
const f = (x, d = 2) => (Math.abs(x) < 0.5 * Math.pow(10, -d) ? 0 : x).toFixed(d).replace('-', '−');

/* ---------- controls ---------- */
function ctl(lab) { const c = h('div', { class: 'ctl' }); lab.append(c); return c; }
function slider(c, id, label, min, max, step, val, on, fmt) {
  fmt = fmt || String;
  const o = h('output', {}, fmt(val)), i = h('input', { type: 'range', id, min, max, step, value: val });
  i.addEventListener('input', () => { o.textContent = fmt(+i.value); on && on(); });
  c.append(h('label', {}, h('span', {}, label + ': ', o), i)); return () => +i.value;
}
function select(c, id, label, opts, on) {
  const e = h('select', { id }); opts.forEach(([v, t]) => e.append(h('option', { value: v }, t)));
  e.addEventListener('change', on); c.append(h('label', {}, label, e)); return e;
}
function button(c, text, on, pri) { const b = h('button', { type: 'button', class: pri ? 'pri' : '', onclick: on }, text); c.append(b); return b; }

/* ---------- line chart with crosshair ---------- */
function lines(host, series, o) {
  host.textContent = '';
  const W = 640, H = 280, L = 50, R = 12, T = 10, B = 40, n = series[0].data.length;
  const all = series.flatMap(q => Array.from(q.data));
  let lo = o.lo !== undefined ? o.lo : Math.min(...all), hi = Math.max(...all);
  if (o.hi !== undefined) hi = o.hi;
  const raw = (hi - lo) / 4 || 1, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(m => m >= raw - 1e-12);
  lo = Math.floor(lo / step + 1e-9) * step; hi = Math.ceil(hi / step - 1e-9) * step;
  const X = i => L + i / (n - 1) * (W - L - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const g = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': o.label });
  for (let v = lo; v <= hi + 1e-9; v += step) {
    g.append(s('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: 'var(--line)' }));
    g.append(s('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end' }, f(v, [0, 1, 2, 3].find(d => Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) < 1e-9) ?? 3)));
  }
  for (let k = 0; k <= 4; k++) { const i = Math.round(k / 4 * (n - 1)); g.append(s('text', { x: X(i), y: H - 20, 'text-anchor': k === 4 ? 'end' : 'middle' }, o.x(i))); }
  g.append(s('text', { x: (L + W - R) / 2, y: H - 3, 'text-anchor': 'middle' }, o.xlab));
  const cid = 'c' + Math.random().toString(36).slice(2), cp = s('clipPath', { id: cid });
  cp.append(s('rect', { x: L, y: T, width: W - L - R, height: H - T - B })); g.append(cp);
  series.forEach(q => {
    const every = Math.max(1, Math.floor(n / 300)); let d = '';
    for (let i = 0; i < n; i += every) d += (d ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(q.data[i]).toFixed(1);
    d += 'L' + X(n - 1) + ' ' + Y(q.data[n - 1]);
    g.append(s('path', { d, fill: 'none', stroke: q.color, 'stroke-width': 2, 'clip-path': `url(#${cid})` }));
  });
  const cross = s('line', { y1: T, y2: H - B, stroke: 'var(--muted)', visibility: 'hidden' }); g.append(cross);
  const tip = h('div', { class: 'tip', hidden: '' }), plot = h('div', { class: 'plot' }, g, tip);
  plot.addEventListener('pointermove', ev => {
    const b = g.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round(((ev.clientX - b.left) / b.width * W - L) / (W - L - R) * (n - 1))));
    cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
    tip.hidden = false; tip.textContent = '';
    tip.append(h('div', {}, `${o.xlab} ${o.x(i)}`)); series.forEach(q => tip.append(h('div', {}, `${q.name}: ${f(q.data[i], 2)}`)));
    const px = X(i) / W * b.width; tip.style.top = '8px';
    tip.style.left = Math.max(0, px > b.width / 2 ? px - tip.offsetWidth - 10 : px + 10) + 'px';
  });
  plot.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
  if (series.length > 1) { const lg = h('div', { class: 'legend' }); series.forEach(q => { const i = h('i'); i.style.background = q.color; lg.append(h('span', {}, i, q.name)); }); host.append(lg); }
  host.append(h('div', { class: 'legend' }, o.ylab), plot);
}
function table(head, rows) {
  const t = h('table', { class: 'num' }), tr = h('tr'); head.forEach(x => tr.append(h('th', {}, x))); t.append(tr);
  rows.forEach(r => { const q = h('tr'); r.forEach(x => q.append(h('td', {}, String(x)))); t.append(q); });
  return h('div', { class: 'scroll' }, t);
}
const pct = x => f(100 * x, 0) + '%';

const num = (x, d = 1) => x >= 100 ? Math.round(x).toLocaleString('en-GB') : f(x, d);
const gbs = x => x === 0 ? '0' : x < 1 ? num(x * 1024, 0) + ' MB' : x >= 1024 ? num(x / 1024) + ' TB' : num(x) + ' GB';

const PLANS = [
  { t: 'The whole table', p: "Filter (cast(event_time as date) = 2026-03-01)\n+- FileScan parquet [event_id, user_id, product_id, event_time,\n                     event_date, device, source, session_id]\n     PartitionFilters: []\n     PushedFilters: []", o: ['Add a filter on event_date and select needed columns', 'Raise shuffle partitions', 'Persist the scan', 'Broadcast the table'], a: 0, w: 'No folder is pruned, the filter is wrapped in a conversion so nothing is pushed, and every column is read. Filter on event_date, the folder column, and name the columns.' },
  { t: 'Two large exchanges', p: "SortMergeJoin [product_id], [product_id], Inner\n:- Sort [product_id]\n:  +- Exchange hashpartitioning(product_id, 200)\n:     +- FileScan parquet clicks [product_id, user_id]   (5 GB)\n+- Sort [product_id]\n   +- Exchange hashpartitioning(product_id, 200)\n      +- Filter isnotnull(product_id)\n         +- FileScan csv products [product_id, category]  (estimate 12 MB)", o: ['Increase executor memory', 'Broadcast products, with only its two columns', 'Sort clicks first', 'Use repartition(400)'], a: 1, w: 'The estimate of 12 MB is just over the automatic limit of 10 MB, but it fits easily on every executor. A broadcast hint removes both exchanges and both sorts.' },
  { t: 'One partition', p: "Window [row_number() windowspecdefinition(event_time ASC)]\n+- Sort [event_time ASC]\n   +- Exchange SinglePartition\n      +- FileScan parquet [event_time, user_id]   (200M rows)", o: ['More shuffle partitions', 'Add a PARTITION BY, or avoid the global window', 'Add a broadcast hint', 'Turn off adaptive execution'], a: 1, w: 'A window with no PARTITION BY sends all 200 million rows to one task. No setting changes that. Partition by a key, or find another way to get the result.' },
  { t: 'No partial step', p: "ObjectHashAggregate(keys=[user_id], functions=[collect_list(event_time)])\n+- Exchange hashpartitioning(user_id, 200)\n   +- ObjectHashAggregate(keys=[user_id], functions=[partial_collect_list(event_time)])\n      +- FileScan parquet [user_id, event_time]\n\nThen a UDF finds the latest time in each list.", o: ['Raise driver memory', 'Replace collect_list and the UDF with max(event_time)', 'Persist the lists', 'Coalesce to 10'], a: 1, w: 'There is a partial step, but it saves no data: every value is still in a list. max sends one value per user from each task, and needs no UDF.' },
  { t: 'A filter in Python', p: "Filter (is_mobile AND score > 0.9)\n+- ArrowEvalPython [is_mobile(device), score(user_id, product_id)]\n   +- FileScan parquet [user_id, product_id, device]   (200M rows)\n        PushedFilters: []", o: ["Replace is_mobile with device = 'mobile'", 'Increase shuffle partitions', 'Use SortMergeJoin', 'Add orderBy'], a: 0, w: 'is_mobile is a UDF, so nothing can be pushed, and all 200 million rows go to Python for both functions. As a plain comparison it can run first: the reader may use it, and Python scores only mobile rows.' },
  { t: 'Every pair', p: "BroadcastNestedLoopJoin BuildRight, Inner,\n     (event_time >= start_time AND event_time < end_time)\n:- FileScan parquet clicks [event_time, user_id]   (200M rows)\n+- BroadcastExchange\n   +- FileScan parquet campaigns [start_time, end_time]   (5,000 rows)", o: ['More memory', 'Add an equality, such as the date, to the join', 'Use distinct afterwards', 'Raise maxPartitionBytes'], a: 1, w: '200 million × 5,000 is a trillion comparisons. Expand each campaign into one row per date, join on date and then check the times. Each click then meets only that day\'s campaigns.' }
];
function quiz(el, M, id, label) {
  const c = ctl(el), box = h('div', { class: 'out', 'aria-live': 'polite' });
  const s1 = select(c, id, label, M.map((m, i) => [String(i), `${i + 1}. ${m.t}`]), () => draw());
  function draw() {
    const m = M[+s1.value]; box.textContent = ''; const fb = h('p'), c2 = h('div', { class: 'ctl' });
    m.o.forEach((x, i) => button(c2, x, () => { fb.textContent = ''; fb.append(h('b', {}, i === m.a ? 'Yes. ' : 'Not the best fit. '), i === m.a ? m.w : 'Which line of evidence does it fail to explain?'); }));
    box.append(m.p ? h('pre', {}, m.p) : table(['Evidence', 'Value'], m.e), c2, fb);
  }
  el.append(box); draw();
}

const labs = {
stages(el) {
  const O = SIM.OPS, presets = {
    example: ['The example above', ['filter', 'bjoin', 'gcat']], reuse: ['Join, then count by the same key', ['sjoin', 'guser']], twice: ['Count by user, then global sort', ['guser', 'sort']],
    wb: ['Window by user, then count by user', ['window', 'guser']], wrb: ['Window, repartition, count by user', ['window', 'repart', 'guser']], brw: ['Repartition, window, count by user', ['repart', 'window', 'guser']], late: ['Small output after a sort', ['sort', 'coal']], empty: ['Empty', []]
  };
  let ids = presets.example[1].slice();
  const c = ctl(el), box = h('div', { class: 'flow' }), out = h('div', { class: 'out', 'aria-live': 'polite' });
  const pr = select(c, 's-p', 'Preset', Object.entries(presets).map(([k, v]) => [k, v[0]]), () => { ids = presets[pr.value][1].slice(); draw(); });
  const add = select(c, 's-a', 'Step to add', Object.entries(O).map(([k, v]) => [k, v.label]), () => {});
  const c2 = ctl(el);
  button(c2, 'Add step', () => { if (ids.length < 10) ids.push(add.value); draw(); }, true);
  button(c2, 'Remove last', () => { ids.pop(); draw(); });
  function draw() {
    const r = SIM.stages(ids); box.textContent = ''; out.textContent = '';
    r.stages.forEach((st, i) => {
      if (st.via) box.append(h('div', { class: 'arrow' }, '→ shuffle →', h('br'), st.via));
      if (st.side) box.append(h('div', { class: 'stage side' }, h('b', {}, 'Side stage'), h('span', {}, 'scan ' + st.side), h('span', {}, 'shuffle into the join')));
      const b = h('div', { class: 'stage' }, h('b', {}, 'Stage ' + (i + 1))); st.ops.forEach(x => b.append(h('span', {}, x))); if (i === r.stages.length - 1) b.append(h('span', {}, 'write')); box.append(b);
    });
    const bc = ids.includes('bjoin') ? ' Building the broadcast table is extra.' : '';
    out.append(h('p', {}, h('b', {}, `${r.shuffles} shuffle(s), ${r.count} stage(s).`), bc));
    if (r.err) out.append(h('p', { class: 'msg' }, `Stopped at "${O[r.err.id].label}": ${r.err.miss.join(', ')} is not available at this point.`));
    if (ids.includes('coal')) out.append(h('p', {}, 'coalesce stays in its stage, so every step in that stage runs with at most 20 tasks.'));
    if (ids.includes('sort')) out.append(h('p', {}, 'The sort also runs a small sampling job first, to choose the ranges.'));
  }
  el.append(box, out); draw();
},
timeline(el) {
  const c = ctl(el), out = h('div', { class: 'out', 'aria-live': 'polite' }), run = () => up();
  const gb = slider(c, 't-gb', 'Data (GB)', 5, 200, 5, 60, run), pp = slider(c, 't-p', 'Partitions', 0, 100, 1, 30, run, x => String(toP(x)));
  const ex = slider(c, 't-e', 'Executors', 1, 10, 1, 8, run), co = slider(c, 't-c', 'Cores per executor', 1, 8, 1, 4, run), me = slider(c, 't-m', 'Memory per executor (GB)', 2, 32, 1, 8, run);
  const sl = select(c, 't-s', 'One executor at quarter speed', [['', 'No'], ['1', 'Yes']], run);
  function toP(x) { return Math.round(8 * Math.pow(5000 / 8, x / 100)); }
  function up() {
    const o = { gb: gb(), parts: toP(pp()), execs: ex(), cores: co(), mem: me(), slow: !!sl.value }, r = SIM.timeline(o);
    out.textContent = '';
    const H = Math.max(120, r.slots * 5), G = s('svg', { viewBox: `0 0 640 ${H + 34}`, role: 'img', 'aria-label': `Task timeline, ${num(r.total)} seconds` });
    const rh = H / r.slots, gap = Math.min(0.8, rh * 0.15);
    r.tasks.forEach(t => G.append(s('rect', { x: (t.start / r.total * 640).toFixed(2), y: (t.slot * rh).toFixed(2), width: Math.max(0.3, (t.end - t.start) / r.total * 640 - (r.tasks.length < 600 ? 0.8 : 0.2)).toFixed(2), height: (rh - gap).toFixed(2), fill: t.spill ? 'var(--s2)' : 'var(--s1)' })));
    G.append(s('text', { x: 0, y: H + 22 }, '0 s'), s('text', { x: 640, y: H + 22, 'text-anchor': 'end' }, num(r.total) + ' s'));
    out.append(table(['Stage time', 'Slots', 'Slots busy', 'Data per task', 'Memory per task', 'Tasks that spilled'], [[num(r.total) + ' s', r.slots, pct(r.util), num(r.mb) + ' MB', num(r.mem, 0) + ' MB', `${r.spilled} of ${r.tasks.length}`]]));
    const lg = h('div', { class: 'legend' }); [['var(--s1)', 'Task'], ['var(--s2)', 'Task that spilled']].forEach(([k, t]) => { const i = h('i'); i.style.background = k; lg.append(h('span', {}, i, t)); });
    out.append(lg, G);
    const xs = Array.from({ length: 41 }, (_, i) => toP(i * 2.5)), ch = h('div'); out.append(ch);
    const ys = xs.map(p => SIM.timeline({ ...o, parts: p }).total);
    lines(ch, [{ name: 'Stage time (s)', color: 'var(--s1)', data: ys }], { lo: 0, label: 'Stage time by number of partitions', ylab: 'Stage time in seconds, by number of partitions (log scale)', xlab: 'Partitions', x: i => xs[i] });
  }
  el.append(out); up();
},
joins(el) {
  const c = ctl(el), out = h('div', { class: 'out', 'aria-live': 'polite' }), V = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100, 250, 600, 1024, 5120], run = () => up();
  const a = slider(c, 'j-a', 'Table A', 0, V.length - 1, 1, 13, run, x => gbs(V[x])), b = slider(c, 'j-b', 'Table B', 0, V.length - 1, 1, 4, run, x => gbs(V[x])), e = slider(c, 'j-e', 'Executors', 2, 100, 1, 20, run), m = slider(c, 'j-m', 'Memory per executor (GB)', 4, 64, 4, 16, run);
  const t = select(c, 'j-t', 'Join type', [['inner', 'A INNER JOIN B'], ['left', 'A LEFT JOIN B'], ['full', 'A FULL OUTER JOIN B']], run), p = select(c, 'j-p', 'Both already arranged by the key', [['', 'No'], ['1', 'Yes']], run);
  function up() {
    const q = SIM.joins({ a: V[a()], b: V[b()], execs: e(), mem: m(), type: t.value, pre: !!p.value });
    out.textContent = '';
    out.append(h('p', { class: 'big' }, q.R[q.best].name), table(['Algorithm', 'Sent over network', 'Memory needed', 'Verdict'], q.R.map(r => [r.name, r.net === null ? '–' : gbs(r.net), r.mem, (r.ok ? '' : 'No: ') + r.why])));
    if (q.best === 2 && q.R[1].ok) out.append(h('p', {}, 'Shuffled hash is also worth testing. Sort-merge is the safer default because it can spill.'));
  }
  el.append(out); up();
},
skew(el) {
  const c = ctl(el), out = h('div', { class: 'out', 'aria-live': 'polite' }), run = () => up();
  const op = select(c, 'k-o', 'Operation', [['join', 'Join with a large table'], ['count', 'Count per product'], ['window', 'Window per product']], run), hot = slider(c, 'k-h', 'Rows with the hot key', 0, 0.5, 0.01, 0.2, run, pct), pa = slider(c, 'k-p', 'Shuffle partitions', 50, 1000, 50, 200, run);
  const fx = select(c, 'k-f', 'Fix', [['none', 'None'], ['more', '10× the partitions'], ['broadcast', 'Broadcast the other table'], ['adaptive', 'Adaptive skew join'], ['salt', 'Salt the hot key']], run), sa = slider(c, 'k-s', 'Number of salts', 2, 64, 1, 16, run);
  function up() {
    const o = { op: op.value, hot: hot(), parts: pa(), fix: fx.value, salt: sa() }, r = SIM.skew(o), top = r.sizes.slice().sort((x, y) => y - x).slice(0, 50), n = top.length;
    $('k-s').disabled = fx.value !== 'salt';
    const rows = r.sizes.reduce((x, y) => x + y, 0), best = rows / 40;
    out.textContent = '';
    if (!r.applies) out.append(h('p', { class: 'msg' }, 'This fix does not apply here.'));
    if (r.note) out.append(h('p', {}, r.note));
    out.append(table(['Stage time', 'Best possible', 'Largest partition', 'Median partition', 'Largest ÷ median', 'Rows shuffled'], [[num(r.time) + ' s', num(best) + ' s', f(r.max, 2) + 'M rows', f(r.med, 2) + 'M rows', num(r.max / r.med) + '×', num(r.shuffled) + 'M']]));
    const W = 640, H = 200, L = 46, B = 24, hi = Math.max(...top), G = s('svg', { viewBox: `0 0 ${W} ${H + B}`, role: 'img', 'aria-label': 'Rows in the largest partitions, in millions' });
    [0, 0.5, 1].forEach(k => { const y = H - k * (H - 10); G.append(s('line', { x1: L, x2: W, y1: y, y2: y, stroke: 'var(--line)' }), s('text', { x: L - 6, y: y + 4, 'text-anchor': 'end' }, f(k * hi, hi < 2 ? 2 : 0) + 'M')); });
    const bw = (W - L) / n; top.forEach((v, i) => { const ht = v / hi * (H - 10), q = s('rect', { x: L + i * bw + 1, y: H - ht, width: bw - 2, height: ht, fill: v > 5 * r.med ? 'var(--s2)' : 'var(--s1)' }); q.append(s('title', {}, f(v, 2) + ' million rows')); G.append(q); });
    G.append(s('text', { x: L, y: H + 18 }, 'Largest'), s('text', { x: W, y: H + 18, 'text-anchor': 'end' }, n + 'th largest'));
    const lg = h('div', { class: 'legend' }, h('span', {}, 'Rows per partition.')); const i = h('i'); i.style.background = 'var(--s2)'; lg.append(h('span', {}, i, 'More than 5 times the median')); out.append(lg, G);
  }
  el.append(out); up();
},
volume(el) {
  const c = ctl(el), out = h('div', { class: 'out', 'aria-live': 'polite' }), run = () => up();
  const u = slider(c, 'v-u', 'Daily users (millions)', 1, 200, 1, 10, run), p = slider(c, 'v-p', 'Events per user', 1, 200, 1, 20, run), b = slider(c, 'v-b', 'Raw bytes per event', 100, 2000, 100, 500, run), r = slider(c, 'v-r', 'Compression', 1, 12, 1, 5, run, x => x + ':1');
  const d = slider(c, 'v-d', 'Days kept', 30, 1095, 5, 365, run), k = slider(c, 'v-k', 'Peak ÷ average', 1, 10, 1, 3, run), m = slider(c, 'v-m', 'Minutes allowed for a daily scan', 1, 120, 1, 10, run);
  const big = x => x >= 1e9 ? f(x / 1e9, 1) + ' billion' : x >= 1e6 ? f(x / 1e6, 0) + ' million' : Math.round(x).toLocaleString('en-GB');
  function up() {
    const q = SIM.volume({ users: u(), per: p(), bytes: b(), ratio: r(), days: d(), peak: k(), mins: m() }), gb = x => x >= 1000 ? f(x / 1000, 1) + ' TB' : f(x, 1) + ' GB'; out.textContent = '';
    out.append(table(['Estimate', 'Value'], [['Events per day', big(q.rows)], ['Average rate', big(q.rate) + ' per second'], ['Peak rate', `${big(q.peak)} per second, ${f(q.peakMB, 1)} MB/s`], ['Raw size', gb(q.raw) + ' per day'], ['Compressed size', gb(q.comp) + ' per day'], ['Storage for the period', f(q.tb, 1) + ' TB'], ['Work to scan one day at 50 MB/s', big(q.work) + ' slot-seconds'], ['Slots needed for the scan alone', q.slots.toLocaleString('en-GB')]]),
      h('p', {}, q.slots <= 16 ? 'One machine could scan a day.' : 'Scanning a day in this time needs more than one 16-core machine.', ' Sizes here use 1 GB = 1,000 MB.'));
  }
  el.append(out); up();
},
layout(el) {
  const c = ctl(el), out = h('div', { class: 'out', 'aria-live': 'polite' }), run = () => up();
  const q = select(c, 'l-q', 'Query', [['day', 'One day, two columns'], ['user', 'One user, whole year, all columns'], ['prod', 'One product, 30 days, three columns']], run), fm = select(c, 'l-f', 'Format', [['parquet', 'Parquet'], ['json', 'Compressed JSON']], run), p = select(c, 'l-p', 'Folders', [['none', 'None'], ['date', 'By date'], ['hour', 'By date and hour'], ['product', 'By date and product_id']], run);
  const k = select(c, 'l-k', 'Sorted within folders by', [['none', 'Nothing'], ['user', 'user_id'], ['product', 'product_id']], run), a = select(c, 'l-a', 'Rows arranged by folder before writing', [['1', 'Yes'], ['', 'No']], run);
  p.value = 'date';
  function up() {
    const o = { query: q.value, format: fm.value, part: p.value, cluster: k.value, arranged: !!a.value }, r = SIM.layout(o), n = x => Math.round(x).toLocaleString('en-GB'); out.textContent = '';
    const small = x => x >= 1048576 ? f(x / 1048576, 1) + ' TB' : x >= 1024 ? f(x / 1024, 1) + ' GB' : x >= 1 ? f(x, 1) + ' MB' : f(x * 1024, 1) + ' KB', t = r.secs >= 7200 ? f(r.secs / 3600, 1) + ' hours' : r.secs >= 120 ? f(r.secs / 60, 1) + ' minutes' : f(r.secs, 1) + ' s';
    out.append(table(['Data read', 'Files opened', 'Files written per day', 'Average file', 'Time on 100 slots'], [[small(r.mb), n(r.files), n(r.filesDay), small(r.avgMB), t]]));
    if (r.avgMB < 16) out.append(h('p', { class: 'msg' }, 'Small files: opening them may cost more than reading them.'));
    if (o.format === 'json') out.append(h('p', {}, 'Rows stored as text: every column of each selected folder must be read, and sorting gives nothing to skip.'));
    if (o.part === 'none' && o.query !== 'user') out.append(h('p', {}, 'With no date folders, the model cannot skip other days.'));
  }
  el.append(out); up();
},
mystery(el) {
  const M = [
    { t: 'The last task', e: [['Tasks', '800'], ['Median task', '40 s, 110 MB read'], ['Longest task', '71 min, 19 GB read'], ['Operation', 'Left join of visits to users'], ['Note', 'Many visitors are not logged in']], o: ['A hot key: null user_id', 'One bad machine', 'Too few partitions', 'Too little driver memory'], a: 0, w: 'The long task reads 170 times the median, so the cause is data. Null keys are kept in a left join and meet nothing. Join the rows with keys, then union the rest.' },
    { t: 'Nothing is running', e: [['Job time', '95 min'], ['First task starts', 'After 52 min'], ['Tasks', '640,000, median 0.2 s'], ['Average input', '30 KB'], ['Slots busy', '9%']], o: ['Skew', 'Small files', 'A broadcast that is too large', 'Spilling'], a: 1, w: 'Time goes on listing files and launching tiny tasks. Compact the table, and combine more files per task. More slots will not help.' },
    { t: 'It worked last month', e: [['Error', 'Driver out of memory'], ['Tasks', 'All succeeded, 24 of 24'], ['Last step', 'Building a broadcast table'], ['Dimension table', 'Grew from 300 MB to 3 GB'], ['Code', 'broadcast(dim), unchanged']], o: ['Executor skew', 'A forced broadcast that no longer fits', 'Too many partitions', 'Lost shuffle files'], a: 1, w: 'The hint overrides the size check. Select fewer columns, filter, or remove the hint and accept a shuffle. Monitor the table size.' },
    { t: 'One task only', e: [['Scan input', '400 GB'], ['Tasks in the scan stage', '1'], ['Slots', '200'], ['Output', 'One 2 GB file'], ['Shuffles', 'None']], o: ['coalesce(1) before the write', 'A hot key', 'Unhealthy executors', 'Python memory'], a: 0, w: 'coalesce is narrow, so the scan also became one task. Use repartition(1) if a single file is truly needed, so that the scan stays parallel.' },
    { t: 'More out than in', e: [['Join input', '210 million and 3 million rows'], ['Join output', '48 billion rows'], ['Tasks', 'All slow, all spill'], ['Maximum ÷ median', '1.8'], ['Change', 'Reference table now has daily versions']], o: ['Skew', 'Too few partitions', 'Duplicate keys multiplying rows', 'Missing column pruning'], a: 2, w: 'Output is over 200 times the larger input. The reference table now has many rows per key. Join on the valid version as well, and add a uniqueness check.' },
    { t: 'Killed', e: [['Error', 'Container exceeded its memory limit'], ['JVM heap', '55% used'], ['Operation', 'applyInPandas by customer'], ['Failing tasks', 'Always the same 3'], ['Largest customer', '9 million rows']], o: ['JVM heap too small', 'Driver collecting data', 'Too many shuffle partitions', 'A huge group in Python memory'], a: 3, w: 'The heap is healthy, so the memory is outside it. Each group becomes one pandas table. Reduce rows or columns first, use built-in aggregations, or handle the largest customers separately. More overhead memory only buys time.' }
  ];
  quiz(el, M, 'm-s', 'Job');
},
plans(el) {
  const M = PLANS;
  quiz(el, M, 'x-s', 'Plan');
},
rerun(el) {
  const c = ctl(el), c2 = ctl(el), out = h('div', { class: 'out', 'aria-live': 'polite' }); let R;
  const st = select(c, 'r-s', 'Write strategy', [['append', 'Append'], ['overwrite', 'Overwrite the day'], ['merge', 'Merge by order ID']], () => reset()), at = select(c, 'r-a', 'Atomic publishing', [['', 'No'], ['1', 'Yes']], () => reset());
  const reset = () => { R = SIM.rerun(st.value, !!at.value); draw(); }, act = fn => () => { fn(); draw(); };
  button(c2, 'Run', act(() => R.run(false)), true); button(c2, 'Run and crash', act(() => R.run(true)), true); button(c2, 'Late order G', act(() => R.late())); button(c2, 'Correct B to 15', act(() => R.fix())); button(c2, 'Cancel F', act(() => R.cancel())); button(c2, 'Reset', () => reset());
  function draw() {
    const t = R.truth(), g = R.got(), same = JSON.stringify([...R.src].sort()) === JSON.stringify(R.out.slice().sort()); out.textContent = '';
    out.append(h('p', {}, h('b', {}, 'History: '), R.log.length ? R.log.join(' → ') : 'nothing yet'), table(['', 'Rows', 'Total', 'Contents'], [['Source (truth)', t.n, t.total, [...R.src].map(x => x[0] + x[1]).join(' ')], ['Output', g.n, g.total, R.out.map(x => x[0] + x[1]).join(' ') || '(empty)']]), h('p', same ? {} : { class: 'msg' }, same ? 'Output matches the source.' : 'Output differs from the source.'));
  }
  el.append(out); reset();
},
watermark(el) {
  const c = ctl(el), out = h('div', { class: 'out', 'aria-live': 'polite' }), run = () => up();
  const d = slider(c, 'w-d', 'Allowed delay (minutes)', 0, 40, 1, 3, run), of = select(c, 'w-o', 'One group of phones offline, 12 to 45 min', [['', 'No'], ['1', 'Yes']], run);
  function up() {
    const r = SIM.watermark({ delay: d(), offline: !!of.value }); out.textContent = '';
    const mm = x => x === null ? 'Still open' : f(x, 1) + ' min';
    out.append(table(['Events kept', 'Dropped as late', 'Average wait after a window ends'], [[f(100 * r.share, 1) + '%', r.late, r.wait === null ? '–' : mm(r.wait)]]));
    const W = 640, H = 300, L = 40, B = 36, XM = 85, X = v => L + v / XM * (W - L - 8), Y = v => H - B - v / 60 * (H - B - 10), G = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Event time against arrival time, with the watermark' });
    for (let k = 0; k <= 6; k++) G.append(s('line', { x1: L, x2: W - 8, y1: Y(k * 10), y2: Y(k * 10), stroke: 'var(--line)' }), s('text', { x: L - 6, y: Y(k * 10) + 4, 'text-anchor': 'end' }, k * 10));
    for (let k = 0; k <= 80; k += 20) G.append(s('text', { x: X(k), y: H - 18, 'text-anchor': 'middle' }, k));
    G.append(s('text', { x: (L + W) / 2, y: H - 2, 'text-anchor': 'middle' }, 'Arrival (minutes)'));
    let p = ''; r.line.forEach(([a, w], i) => { if (w < 0) return; p += (p ? 'H' + X(a).toFixed(1) + 'V' : `M${X(a).toFixed(1)} `) + Y(w).toFixed(1); }); if (p) G.append(s('path', { d: p, fill: 'none', stroke: 'var(--fg)', 'stroke-width': 1.5 }));
    r.ev.forEach(e => G.append(s('circle', { cx: X(Math.min(e.a, XM)).toFixed(1), cy: Y(e.t).toFixed(1), r: e.late ? 4 : 2.5, fill: e.late ? 'var(--s2)' : 'var(--s1)' })));
    const lg = h('div', { class: 'legend' }, h('span', {}, 'Event time (minutes), by arrival.')); [['var(--s1)', 'Counted'], ['var(--s2)', 'Late, dropped'], ['var(--fg)', 'Watermark']].forEach(([k, t]) => { const i = h('i'); i.style.background = k; lg.append(h('span', {}, i, t)); });
    out.append(lg, G, table(['Window', 'True count', 'Reported', 'Closed at arrival minute'], r.wins.map(w => [`${w.start}–${w.start + 10}`, w.all, w.kept, w.close === null ? 'Still open' : f(w.close, 1)])));
    out.append(h('p', {}, 'Windows still open at the end have no later event to move the watermark past them.'));
  }
  el.append(out); up();
},
pit(el) {
  const c = ctl(el), out = h('div', { class: 'out', 'aria-live': 'polite' });
  const sel = select(c, 'p-r', 'Join rule', [['latest', 'Latest value in the table'], ['date', 'Feature date ≤ prediction date'], ['period', 'Period ended before prediction'], ['avail', 'Available before prediction']], () => up());
  function up() {
    const r = SIM.pit(sel.value), n = r.filter(x => x.leak).length; out.textContent = '';
    out.append(h('p', { class: 'big' }, `${n} of ${r.length} leak`), table(['Prediction', 'Feature day used', 'Views', 'Available from', 'Verdict'], r.map(x => [`Day ${x.d}, ${String(x.h).padStart(2, '0')}:00`, `Day ${x.pick}`, x.value, `Day ${x.pick + 1}, 06:00`, x.future ? 'Leak: describes the future' : x.leak ? 'Leak: not yet available' : 'OK'])));
    out.append(h('p', {}, { latest: 'Every prediction sees the newest row, including days that had not happened.', date: 'A row for the same day includes events after the prediction. This is the most common mistake.', period: 'The day had finished, but the job had not. Predictions between midnight and 06:00 leak.', avail: 'Each prediction uses exactly what serving could have used.' }[sel.value]));
  }
  el.append(out); up();
},
timer(el) {
  const P = [[4, 'Purpose: who uses it, for what, how soon?'], [8, 'Numbers: rows, rate, bytes, retention'], [13, 'Output: grain, columns, freshness'], [21, 'Flow: sources to output'], [28, 'Hard part: go deep'], [33, 'Failure and trust'], [35, 'Trade-offs and next steps']];
  let left = 35 * 60, id = null; const c = ctl(el), out = h('div', { class: 'out' }), t = h('p', { class: 'big' }), ph = h('p', { 'aria-live': 'polite' });
  const draw = () => { const m = 35 - left / 60, k = P.find(x => m < x[0]), txt = left ? k[1] : 'Time. Give your closing summary.'; t.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; if (ph.textContent !== txt) ph.textContent = txt; };
  const stop = () => { clearInterval(id); id = null; b.textContent = 'Start'; };
  const b = button(c, 'Start', () => { if (id) return stop(); if (!left) left = 35 * 60; const end = Date.now() + left * 1000; b.textContent = 'Pause'; id = setInterval(() => { left = Math.max(0, Math.round((end - Date.now()) / 1000)); if (!left) stop(); draw(); }, 250); }, true);
  button(c, 'Reset', () => { stop(); left = 35 * 60; draw(); }); out.append(t, ph); el.append(out); draw();
},
cards(el) {
  const C = [["When is batch better than streaming?", "When nobody acts on the result sooner than the batch interval. It is simpler, cheaper, easier to rerun and easier to check."], ["What starts a new stage?", "A shuffle: rows must move between partitions by key or order."], ["Why does more memory per executor not always help?", "Memory is shared by the tasks running at once. More cores on the same heap leave each task less. And one hot key may exceed any machine."], ["Why do more partitions not fix a hot key?", "Equal keys hash to the same partition, however many partitions there are."], ["Name four fixes for a skewed join.", "Separate null or default keys; aggregate first; broadcast the other side; split it adaptively or by salting."], ["Which operations are protected by partial aggregation?", "Those whose partial results combine: count, sum, min, max, average as sum and count, and mergeable sketches. Not exact median."], ["When can a broadcast not be used?", "When the table does not fit, or is the side whose unmatched rows must be kept, or in a full outer join."], ["repartition or coalesce before writing few files?", "repartition if the work before it should stay parallel. coalesce avoids a shuffle, but reduces the tasks of its whole stage."], ["What makes a good partition column for files?", "Often filtered on, few values, plenty of data in each, and a natural unit to rebuild. Usually a date."], ["When does min/max skipping fail?", "When values are in random order, so each block's range covers everything, or when the filter cannot be pushed to the reader."], ["What does idempotent mean, and which write is not?", "Running twice has the same effect as once. A plain append is not."], ["What is write–audit–publish?", "Write where readers cannot see, check it, then switch readers to it in one step."], ["How do you plan a backfill?", "Range and inputs; test on a few; write a separate version; limit parallel runs; compare; switch; rebuild dependants; keep the old one."], ["Event time or processing time?", "Event time for what happened. It needs a rule for late events. Processing time for measuring the system itself."], ["What does a watermark trade?", "Completeness against latency and state size."], ["Is exactly-once possible?", "In effect, inside a boundary: at-least-once processing plus idempotent or transactional results. External side effects need their own key."], ["What limits the parallelism of consumers of a partitioned log?", "The number of partitions: one reader per partition in each consumer group."], ["Which timestamp should a training join use?", "The time the feature became available, compared with the prediction time."], ["Why can a recent example have no label?", "Its outcome window has not closed. It is unknown, not negative."], ["What is training–serving skew, and the most reliable prevention?", "Features differ between training and use. Log the served features and train on those; share one definition."], ["How do you correct probabilities after sampling negatives at rate w?", "p = p′ / (p′ + (1 − p′) / w)."], ["Wall time is far above both the longest task and the ideal time. Where is it going?", "Outside tasks: waiting for machines, launching tiny tasks, driver work, listing or committing files."], ["Totals doubled after a join. First check?", "Grain: how many rows per key on each side? Aggregate or de-duplicate before joining."], ["What does FRESH stand for?", "Find the slow part; Read less; Exchange less; Spread evenly; Hold and reuse. Machines and settings come last."], ["What is MapReduce?", "A method for one large calculation on many machines. Map: each machine labels its own results with keys. Shuffle: equal keys meet on one machine. Reduce: it combines them."], ["When is persist worth it?", "Used more than once, expensive to make, small enough, and faster to read back than to recompute."], ["Is spill the same as shuffle files?", "No. Shuffles always write files. Spill is extra writing when a task runs out of memory."], ["Which line in explain() marks a stage boundary?", "Exchange. Read from the most indented line upwards."], ["What does SinglePartition on an Exchange mean?", "All rows go to one task. Fine for a total, alarming for a window or sort."], ["How do you choose between two tools you do not know well?", "State the role and the guarantees you need, then check each against them: scale, latency, failure behaviour, cost, and who will run it."]];
  const all = store.get('cards', {}); let i = -1; const box = h('div', { class: 'card', 'aria-live': 'polite' }), c = h('div', { class: 'ctl' }), st = h('p', { class: 'legend' });
  const next = () => {
    const open = C.map((_, k) => k).filter(k => all[k] !== 'ok'); st.textContent = `${C.length - open.length} of ${C.length} marked "Got it".`;
    box.textContent = ''; c.textContent = '';
    if (!open.length) { box.append(h('p', { class: 'big' }, 'All cards done.')); button(c, 'Start again', () => { C.forEach((_, k) => delete all[k]); store.set('cards', all); i = -1; next(); }, true); return; }
    i = open.find(k => k > i) ?? open[0];
    box.append(h('p', {}, h('b', {}, C[i][0])));
    button(c, 'Reveal', () => { box.append(h('p', {}, C[i][1])); c.textContent = ''; const rate = v => () => { all[i] = v; store.set('cards', all); next(); }; button(c, 'Got it', rate('ok'), true); button(c, 'Again', rate('again')); }, true);
  };
  el.append(st, box, c); next();
}
};

/* ---------- navigation ---------- */
const mods = [...document.querySelectorAll('.mod')], built = {}; let done = store.get('done', {});
function drawNav(cur) {
  const nav = $('nav'), core = mods.filter(m => +m.dataset.min), mins = core.filter(m => done[m.id]).reduce((t, m) => t + +m.dataset.min, 0);
  nav.textContent = '';
  nav.append(h('p', { class: 'name' }, 'Data pipelines at scale'), h('p', { class: 'prog' }, `${mins} of ${core.reduce((t, m) => t + +m.dataset.min, 0)} minutes done`));
  mods.forEach(m => { const min = +m.dataset.min, a = h('a', { href: '#' + m.id }, h('span', {}, (m.dataset.num ? m.dataset.num + '. ' : '') + m.dataset.title), h('small', {}, done[m.id] ? '✓ done' : min ? min + ' min' : '')); if (m === cur) a.setAttribute('aria-current', 'page'); nav.append(a); });
}
function route() {
  const id = location.hash.slice(1); if (id === 'main') return;
  const at = id && $(id), cur = (at && at.closest('.mod')) || mods[0];
  mods.forEach(m => m.hidden = m !== cur); drawNav(cur);
  document.title = cur.dataset.title + ' · Data pipelines at scale';
  cur.querySelectorAll('.lab').forEach(l => { const k = l.id.slice(4); if (!built[k]) { built[k] = 1; labs[k](l); } });
  const sec = at && at.closest('details.sec'); if (sec) sec.open = true;
  at && at !== cur ? at.scrollIntoView() : window.scrollTo(0, 0);
}
/* ---------- collapsible sections: one per h2 ---------- */
mods.forEach(m => {
  const heads = [...m.children].filter(e => e.tagName === 'H2'); if (heads.length < 2) return;
  const secs = heads.map((hd, i) => {
    const d = h('details', { class: 'sec' }), body = []; let e = hd.nextElementSibling;
    while (e && e.tagName !== 'H2') { body.push(e); e = e.nextElementSibling; }
    m.insertBefore(d, hd); d.append(h('summary', {}, hd), ...body); d.open = i === 0 || hd.hasAttribute('data-open'); return d;
  });
  const bar = h('div', { class: 'ctl secs' }); button(bar, 'Expand all', () => secs.forEach(d => d.open = true)); button(bar, 'Collapse all', () => secs.forEach(d => d.open = false));
  m.insertBefore(bar, secs[0]);
});
addEventListener('beforeprint', () => document.querySelectorAll('details.sec').forEach(d => d.open = true));
mods.forEach((m, i) => {
  const bar = h('div', { class: 'done' });
  if (+m.dataset.min) { const b = button(bar, '', () => { done[m.id] = !done[m.id]; store.set('done', done); lab(); drawNav(m); }); const lab = () => b.textContent = done[m.id] ? 'Mark as not done' : 'Mark as done'; lab(); }
  if (mods[i + 1]) bar.append(h('a', { href: '#' + mods[i + 1].id }, 'Next: ' + mods[i + 1].dataset.title));
  m.append(bar);
});
addEventListener('hashchange', route); route();
})();
