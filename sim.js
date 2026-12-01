/* Pure models behind the labs. No DOM access. */
const SIM = (() => {
  'use strict';
  function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* ---- code to stages ---- */
  const OPS = {
    filter: { label: "where device = 'mobile'", need: ['device'], narrow: true },
    udf: { label: 'withColumn using a Python UDF', need: [], narrow: true, note: 'rows visit a Python worker' },
    bjoin: { label: 'broadcast join products on product_id', need: ['product_id'], narrow: true, add: ['category'], note: 'the small table is copied to every executor' },
    sjoin: { label: 'sort-merge join users on user_id', need: ['user_id'], keys: ['user_id'], exact: true, add: ['country'], side: 'users' },
    guser: { label: 'groupBy user_id, count', need: ['user_id'], keys: ['user_id'], agg: true, keep: ['user_id', 'n'] },
    gprod: { label: 'groupBy product_id, count', need: ['product_id'], keys: ['product_id'], agg: true, keep: ['product_id', 'n'] },
    gcat: { label: 'groupBy category, count', need: ['category'], keys: ['category'], agg: true, keep: ['category', 'n'] },
    window: { label: 'window partitioned by user_id, ordered by event_time', need: ['user_id', 'event_time'], keys: ['user_id'] },
    distinct: { label: 'distinct', need: [], all: true, agg: true },
    repart: { label: 'repartition(400)', need: [], round: true },
    coal: { label: 'coalesce(20)', need: [], narrow: true, lose: true },
    sort: { label: 'orderBy (whole result)', need: [], range: true }
  };
  function stages(ids) {
    let cols = ['user_id', 'product_id', 'device', 'event_time'], part = null, err = null;
    const out = [{ ops: ['scan clicks'], via: null, side: null }];
    let cur = out[0], shuffles = 0;
    for (const id of ids) {
      const o = OPS[id], miss = o.need.filter(c => !cols.includes(c));
      if (miss.length) { err = { id, miss }; break; }
      const exchange = (via, side) => { shuffles += 1; cur = { ops: [], via, side: null }; if (side) { shuffles += 1; cur.side = side; } out.push(cur); };
      if (o.narrow) { cur.ops.push(o.label); if (o.lose) part = null; }
      else if (o.round) { exchange('round robin'); cur.ops.push(o.label); part = null; }
      else if (o.range) { const k = cols.includes('n') ? 'n' : cols.includes('event_time') ? 'event_time' : cols[0]; exchange('range on ' + k); cur.ops.push(o.label); part = { keys: [k], range: true }; }
      else {
        const keys = o.all ? cols : o.keys;
        const ok = part && part.keys.length && part.keys.every(k => keys.includes(k)) && !(o.exact && (part.range || part.keys.length !== keys.length));
        if (ok) {
          if (o.side) { shuffles += 1; cur.side = o.side; }
          cur.ops.push(o.label + ' (partitioning reused)');
        } else {
          if (o.agg) cur.ops.push('partial ' + (o.all ? 'distinct' : 'count'));
          exchange('hash on ' + (o.all ? 'all columns' : keys.join(', ')), o.side);
          cur.ops.push(o.label); part = { keys: keys.slice() };
        }
      }
      if (o.keep) cols = o.keep.slice();
      if (o.add) cols = [...new Set([...cols, ...o.add])];
    }
    const side = out.filter(x => x.side).length;
    return { stages: out, shuffles, count: out.length + side, err };
  }

  /* ---- list scheduling on a cluster ---- */
  const RATE = 50, EXPAND = 3, SETUP = 0.05, LAUNCH = 0.01;
  const taskMem = (gb, cores) => Math.max(0, (gb * 1024 - 300) * 0.6 / cores); // MB
  function timeline(o) {
    const r = rng(7), slots = [], tasks = [], mem = taskMem(o.mem, o.cores);
    for (let e = 0; e < o.execs; e++) for (let c = 0; c < o.cores; c++) slots.push({ free: 0, e });
    let spilled = 0, busy = 0;
    for (let i = 0; i < o.parts; i++) {
      const mb = o.gb * 1024 / o.parts * (0.8 + 0.4 * r()), need = mb * EXPAND;
      const spill = need > mem; if (spill) spilled++;
      let k = 0; for (let j = 1; j < slots.length; j++) if (slots[j].free < slots[k].free) k = j;
      const slow = o.slow && slots[k].e === 0 ? 4 : 1;
      const dur = SETUP + mb / RATE * (spill ? 1 + (1 - mem / need) : 1) * slow;
      const start = Math.max(slots[k].free, i * LAUNCH), end = start + dur;
      slots[k].free = end; busy += dur; tasks.push({ slot: k, start, end, spill, mb });
    }
    const total = Math.max(...tasks.map(t => t.end));
    return { tasks, total, slots: slots.length, spilled, util: busy / (total * slots.length), mem, mb: o.gb * 1024 / o.parts };
  }

  /* ---- skew ---- */
  const ROWS = 100, KEYS = 500000, MAPS = 160, SLOTS = 40, BYTES = 100; // rows in millions
  function schedule(sizes) { const s = Array(SLOTS).fill(0); sizes.forEach(x => { let k = 0; for (let j = 1; j < SLOTS; j++) if (s[j] < s[k]) k = j; s[k] += x; }); return Math.max(...s); } // 1M rows per second
  function skew(o) {
    const r = rng(3), P = o.fix === 'more' ? o.parts * 10 : o.parts, hot = ROWS * o.hot;
    let total = ROWS - hot, hotRows = hot, note = '';
    if (o.op === 'count') {
      const perMap = total * 1e6 / MAPS;
      total = MAPS * KEYS * (1 - Math.exp(-perMap / KEYS)) / 1e6; hotRows = hot > 0 ? MAPS / 1e6 : 0;
      note = `Partial aggregation cuts the shuffle from 100 to ${total.toFixed(0)} million rows. Each map task sends one row for the hot key.`;
    }
    if (o.fix === 'broadcast' && o.op === 'join') {
      const n = Array(MAPS).fill(ROWS / MAPS);
      return { sizes: n, time: schedule(n), shuffled: 0, note: 'The large table is not shuffled at all, so its keys do not matter. Only possible if the other table fits in memory.', applies: true, max: n[0], med: n[0] };
    }
    const base = Array.from({ length: P }, () => 1 + 0.06 * (r() + r() + r() - 1.5)), sum = base.reduce((a, b) => a + b, 0);
    let sizes = base.map(b => b / sum * total), applies = true, shuffled = total + hotRows;
    const put = x => { sizes[Math.floor(r() * sizes.length)] += x; };
    const sorted = sizes.slice().sort((a, b) => a - b), med0 = sorted[P >> 1];
    if (o.fix === 'salt') {
      if (o.op === 'window') { applies = false; note = 'Salting is not valid here. A window needs all rows of a key together, so splitting the key changes the answer.'; put(hotRows); }
      else if (o.op === 'count') { put(hotRows); note += ' Salting adds nothing: there is no hot partition to split.'; }
      else { for (let i = 0; i < o.salt; i++) put(hotRows / o.salt); note = `The hot key is split into ${o.salt} salted keys. The matching rows on the other side are copied ${o.salt} times.`; }
    } else if (o.fix === 'adaptive') {
      const i = Math.floor(r() * P); const big = sizes[i] + hotRows;
      if (o.op === 'join') {
        if (big > 5 * med0 && big * BYTES > 256) { const target = Math.max(0.64, med0), n = Math.ceil(big / target); sizes.splice(i, 1, ...Array(n).fill(big / n)); note = `The oversized partition is split into ${n} pieces. Each piece re-reads the matching partition of the other side.`; }
        else { sizes[i] = big; note = 'The largest partition is under a threshold (5 times the median and 256 MB), so nothing is split.'; }
      } else if (o.op === 'window') { sizes[i] = big; applies = false; note = 'Adaptive skew handling splits joins. It cannot split a key for a window.'; }
      else { sizes[i] = big; note += ' There is no skew left to fix.'; }
    } else if (o.fix === 'broadcast') { applies = false; note = 'There is no second table to broadcast in this operation.'; put(hotRows); }
    else { put(hotRows); if (o.fix === 'more') note += ' Other partitions shrink, but the hot key still goes to one partition.'; }
    const sz = sizes.slice().sort((a, b) => a - b);
    return { sizes, time: schedule(sizes), shuffled, note: note.trim(), applies, max: sz[sz.length - 1], med: sz[sz.length >> 1] };
  }

  /* ---- join choice ---- */
  function joins(o) { // a, b in GB; execs; mem GB per executor
    const net = (o.execs - 1) / o.execs, small = Math.min(o.a, o.b), big = Math.max(o.a, o.b);
    const build = o.type === 'full' ? null : o.type === 'left' ? 'B' : o.a < o.b ? 'A' : 'B';
    const bs = build === 'A' ? o.a : o.b, limit = o.mem * 0.2;
    const bc = build ? (bs > 8 ? 'Over the 8 GB engine limit' : bs * EXPAND > limit ? 'Too large for executor memory here' : '') : 'Not possible for a full outer join';
    const shuf = o.pre ? 0 : (o.a + o.b) * net;
    const R = [
      { name: 'Broadcast hash' + (build ? ` (copy ${build})` : ''), ok: !bc, net: build ? bs * o.execs : null, mem: build ? `${(bs * EXPAND).toFixed(2)} GB per executor` : '–', why: bc || 'Other side stays where it is' },
      { name: 'Shuffled hash', ok: small * 3 <= big, net: shuf, mem: 'One partition of the smaller side per task', why: small * 3 <= big ? 'Skips sorting; each partition of the smaller side must fit in memory' : 'Sides are similar in size, so a hash table gains little' },
      { name: 'Sort-merge', ok: true, net: shuf, mem: 'Can spill, so memory is not a hard limit', why: 'Sorts both sides; works at any size' }];
    const best = R[0].ok && (R[0].net <= shuf || bs * 1024 <= 10) ? 0 : 2;
    return { R, best };
  }

  /* ---- volumes ---- */
  function volume(o) { // users (M), events each, raw bytes, ratio, days, peak, minutes allowed
    const rows = o.users * 1e6 * o.per, rate = rows / 86400, raw = rows * o.bytes / 1e9, comp = raw / o.ratio;
    const work = comp * 1000 / 50; // slot-seconds at 50 MB/s
    return { rows, rate, peak: rate * o.peak, peakMB: rate * o.peak * o.bytes / 1e6, raw, comp, tb: comp * o.days / 1000, work, slots: Math.ceil(work / (o.mins * 60)) };
  }

  /* ---- layout ---- */
  function layout(o) {
    const DAYS = 365, DAY = 20 * 1024, TASKS = 160, PRODUCTS = 500000, rowsDay = 200e6;
    const parts = { none: 1, date: 1, hour: 24, product: PRODUCTS }[o.part];
    const perTask = o.part === 'product' ? PRODUCTS * (1 - Math.exp(-rowsDay / TASKS / PRODUCTS)) : parts;
    const filesDay = o.arranged ? Math.max(TASKS, parts) : TASKS * perTask;
    const col = o.format === 'parquet';
    const dayMB = col ? DAY : DAY * 2;
    const Q = { day: { days: 1, cols: 2 }, user: { days: DAYS, cols: 8, by: 'user' }, prod: { days: 30, cols: 3, by: 'product' } }[o.query];
    const days = o.part === 'none' ? DAYS : Q.days;
    let mb = dayMB * days, files = filesDay * days;
    if (Q.by === 'product' && o.part === 'product') { mb /= PRODUCTS; files = Math.max(1, files / PRODUCTS); }
    else if (col && Q.by && o.cluster === Q.by) { // sorted inside each folder: about one file per folder-day survives
      const keep = Math.min(1, parts / filesDay); mb *= Math.max(keep, 1 / filesDay); files = Math.max(days, files * keep);
    }
    if (col) mb *= Q.cols / 8;
    const secs = (mb / 50 + files * 0.05) / 100;
    return { mb, files, filesDay, avgMB: dayMB / filesDay, secs };
  }

  /* ---- rerun ---- */
  function rerun(strategy, atomic) {
    const src = new Map('ABCDEF'.split('').map(k => [k, 10])); let out = [], log = [];
    const sum = () => [...src.values()].reduce((a, b) => a + b, 0);
    const api = {
      src, get out() { return out; }, log,
      truth: () => ({ n: src.size, total: sum() }), got: () => ({ n: out.length, total: out.reduce((a, r) => a + r[1], 0) }),
      run(crash) {
        const rows = [...src], take = crash ? rows.slice(0, 3) : rows;
        let next = strategy === 'overwrite' ? [] : out.slice();
        take.forEach(([k, v]) => { const i = strategy === 'merge' ? next.findIndex(r => r[0] === k) : -1; i >= 0 ? next[i] = [k, v] : next.push([k, v]); });
        if (!(crash && atomic)) out = next;
        log.push(crash ? 'crashed run' : 'run');
      },
      late() { if (!src.has('G')) src.set('G', 10); log.push('late order G'); },
      fix() { if (src.has('B')) src.set('B', 15); log.push('B corrected to 15'); },
      cancel() { src.delete('F'); log.push('F cancelled'); }
    };
    return api;
  }

  /* ---- watermark ---- */
  function watermark(o) { // delay (min), offline flag
    const r = rng(21), ev = [];
    for (let i = 0; i < 240; i++) {
      const t = i / 4, u = r();
      let d = u < 0.9 ? -Math.log(1 - r()) * 0.6 : u < 0.98 ? 1 + r() * 5 : 6 + r() * 12;
      if (o.offline && t >= 12 && t < 44 && i % 5 === 0) d = 45 - t + r() * 0.5;
      ev.push({ t, a: t + d });
    }
    ev.sort((x, y) => x.a - y.a);
    let max = -Infinity; const W = 10, wins = Array.from({ length: 6 }, (_, i) => ({ start: i * W, all: 0, kept: 0, close: null })), line = [];
    for (const e of ev) {
      const k = Math.floor(e.t / W), w = wins[k]; w.all++;
      // lateness is judged against the watermark before this event moves it
      e.late = max - o.delay >= w.start + W;
      if (!e.late) w.kept++;
      max = Math.max(max, e.t); line.push([e.a, max - o.delay]);
      wins.forEach(x => { if (x.close === null && max - o.delay >= x.start + W) x.close = e.a; });
    }
    const late = ev.filter(e => e.late).length, closed = wins.filter(w => w.close !== null);
    return { ev, wins, line, late, share: 1 - late / ev.length, wait: closed.length ? closed.reduce((a, w) => a + w.close - w.start - W, 0) / closed.length : null };
  }

  /* ---- point-in-time ---- */
  function pit(rule) { // feature row d describes up to the end of day d, usable from 06:00 on day d+1. Times in hours from day 1 00:00.
    const preds = [[2, 3], [2, 10], [3, 5], [3, 20], [4, 1], [4, 14], [5, 8], [6, 23]], views = { 0: 4, 1: 6, 2: 9, 3: 7, 4: 12, 5: 15, 6: 14, 7: 20 };
    return preds.map(([d, h]) => {
      const now = d * 24 + h, rows = Object.keys(views).map(Number), end = x => (x + 1) * 24, avail = x => (x + 1) * 24 + 6;
      const ok = { latest: () => true, date: x => x <= d, period: x => end(x) <= now, avail: x => avail(x) <= now }[rule];
      const pick = Math.max(...rows.filter(ok));
      return { d, h, pick, value: views[pick], leak: avail(pick) > now, future: end(pick) > now };
    });
  }
  return { volume, layout, rerun, watermark, pit, OPS, stages, taskMem, timeline, skew, joins, rng };
})();
