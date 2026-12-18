// GPU design search: the designs that meet the limits with the most throughput, the least power, the smallest die and
// the best efficiency. A coarse grid is ranked with gpuEvaluate; the best starts are then refined one step at a time
// on gpuSimulate's throughput, the number the limits are judged on. Process, kernel, launch and scheduler stay.
const gpuSearchSteps = {
  cus: [1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256],
  lanes: gpuLaneChoices, fmaDepth: gpuFmaDepths, maxWarps: [8, 16, 24, 32, 48, 64], regKb: [32, 64, 96, 128, 192, 256, 384, 512],
  smemKb: [0, 16, 32, 48, 64, 96, 128, 192, 256], l2Kb: [128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 131072],
  channels: [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16], mem: Object.keys(gpuMems), matrix: [false, true],
  // The clock, as a share of the fastest one that keeps 5% margin.
  targetMhz: [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]
};
const gpuSearchFields = Object.keys(gpuSearchSteps);
const gpuSearchGoals = {
  gflops: { name: 'Most throughput', better: (a, b) => a.gflops - b.gflops },
  powerW: { name: 'Lowest power', better: (a, b) => b.powerW - a.powerW },
  areaMm2: { name: 'Smallest die', better: (a, b) => b.areaMm2 - a.areaMm2 },
  gflopsPerW: { name: 'Best efficiency', better: (a, b) => a.gflopsPerW - b.gflopsPerW }
};
// A goal with nothing to stop it has no answer: the most throughput needs a power or area limit, and the lowest power
// or smallest die needs a throughput to reach.
function gpuGoalsFor(l) {
  const cap = l.powerW != null || l.areaMm2 != null, floor = l.gflops != null;
  return [...(cap ? ['gflops'] : []), ...(floor ? ['powerW', 'areaMm2'] : []), ...(cap || floor ? ['gflopsPerW'] : [])];
}

// What a search may change unless told otherwise: the DRAM type is a board decision, and matrix units only serve some kernels.
const gpuSearchDefault = s => gpuSearchFields.filter(f => f !== 'mem' && (f !== 'matrix' || gpuKernels[s.kernel].matrix));
// vary: the fields the search may change. Returns { designs: [{ goals, state, result }], closest, tried, simulated };
// closest is set only when no design meets every limit. The page runs the steps in slices to stay responsive.
function gpuSearch(start, vary) {
  const run = gpuSearchRun(start, vary);
  for (;;) { const x = run.next(); if (x.done) return x.value; }
}
function* gpuSearchRun(start, vary = gpuSearchDefault(start)) {
  const base = gpuValidateState(start), lim = base.limits, goals = gpuGoalsFor(lim), free = new Set(vary);
  for (const f of free) if (!gpuSearchFields.includes(f)) throw Error('Unknown search field ' + f);
  if (!goals.length) throw Error('Set a throughput, power or area limit to search for.');
  if (!free.size) throw Error('Let the search change at least one setting.');
  let tried = 0;
  const caps = new Map(), sims = new Map();
  const cap = c => {
    const k = c.lanes + '/' + c.fmaDepth;
    if (!caps.has(k)) caps.set(k, gpuEvaluate({ ...base, lanes: c.lanes, fmaDepth: c.fmaDepth }).fmaxMhz / 1.05);
    return caps.get(k);
  };
  // A candidate holds the clock as a share of the fastest; its state holds it in MHz, rounded down.
  const stateOf = c => {
    const { share, ...s } = c;
    if (share != null) { const v = cap(c) * share, by = v >= 200 ? 10 : v >= 100 ? 5 : 1; s.targetMhz = Math.max(1, Math.floor(v / by) * by); }
    return s;
  };
  // How far a result is outside the limits, as a sum of fractions: 0 meets all of them.
  const gapOf = r => Math.max(0, r.targetMhz / r.fmaxMhz - 1) + (r.blocks ? 0 : 10) + (lim.gflops == null ? 0 : Math.max(0, 1 - r.gflops / lim.gflops)) +
    (lim.powerW == null ? 0 : Math.max(0, r.powerW / lim.powerW - 1)) + (lim.areaMm2 == null ? 0 : Math.max(0, r.areaMm2 / lim.areaMm2 - 1));
  const estimate = c => {
    const s = stateOf(c), ev = gpuEvaluate(s); tried++;
    const r = { targetMhz: s.targetMhz, fmaxMhz: ev.fmaxMhz, clockSource: ev.clockSource, blocks: ev.occ.blocks, gflops: ev.gflops, powerW: ev.powerW, areaMm2: ev.areaMm2, gflopsPerW: ev.gflopsPerW };
    return { c, s, ev, r, gap: gapOf(r) };
  };
  const measure = x => {
    const { meta, review, limits, ...d } = x.s, key = JSON.stringify(gpuSearchFields.map(f => d[f]));
    if (!sims.has(key)) sims.set(key, gpuSimulate(x.s).gflops);
    const gflops = sims.get(key), powerW = gflops ? gpuPowerAt(x.s, x.ev, gflops).powerW : x.r.powerW, r = { ...x.r, gflops, powerW, gflopsPerW: gflops / powerW };
    return { ...x, r, gap: gapOf(r) };
  };
  const beats = (a, b, goal) => Math.abs(a.gap - b.gap) > 1e-9 ? a.gap < b.gap : gpuSearchGoals[goal].better(a.r, b.r) > 1e-9;

  // The coarse grid: a few values of every free field.
  const pick = (f, values) => free.has(f) ? values : [base[f]];
  const perCu = ['maxWarps', 'regKb', 'smemKb'], clocks = free.has('targetMhz');
  const cuMem = perCu.some(f => free.has(f)) ? [[32, 128, 64], [16, 64, 16], [64, 256, 192]].map(v => Object.fromEntries(perCu.map((f, i) => [f, free.has(f) ? v[i] : base[f]]))) : [{}];
  const speeds = [];
  for (const fmaDepth of pick('fmaDepth', gpuFmaDepths)) for (const share of clocks ? [1, 0.7, 0.4] : [null]) speeds.push({ fmaDepth, share });
  const starts = Object.fromEntries(goals.map(g => [g, []])), keep = 10;
  const offer = x => {
    for (const g of goals) {
      const list = starts[g];
      if (list.length === keep && !beats(x, list[keep - 1], g)) continue;
      let i = list.length; while (i && beats(x, list[i - 1], g)) i--;
      list.splice(i, 0, x); if (list.length > keep) list.pop();
    }
  };
  offer(estimate({ ...base }));
  for (const cus of pick('cus', [1, 2, 4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 256])) for (const lanes of pick('lanes', gpuLaneChoices)) for (const speed of speeds)
    for (const mem of pick('mem', gpuSearchSteps.mem)) for (const channels of pick('channels', [1, 2, 4, 8, 16]).filter(n => n <= gpuMems[mem].max))
      for (const l2Kb of pick('l2Kb', [256, 1024, 4096, 16384, 65536])) for (const matrix of pick('matrix', [false, true])) for (const m of cuMem)
        offer(estimate({ ...base, cus, lanes, ...speed, mem, channels, l2Kb, matrix, ...m })), tried % 500 || (yield tried);

  // One step up or down in each free field, and the trades that a single step cannot make.
  const step = (c, f, d) => {
    if (!free.has(f)) return null;
    if (f === 'targetMhz') { if (c.share == null) return { ...c, share: 1 }; const i = gpuSearchSteps.targetMhz.indexOf(c.share) + d; return gpuSearchSteps.targetMhz[i] ? { ...c, share: gpuSearchSteps.targetMhz[i] } : null; }
    const v = gpuSearchSteps[f], at = v.indexOf(c[f]), i = at >= 0 ? at + d : d > 0 ? v.findIndex(x => x > c[f]) : v.findLastIndex(x => x < c[f]);
    if (i < 0 || i >= v.length || (f === 'channels' && v[i] > gpuMems[c.mem].max)) return null;
    return { ...c, [f]: v[i] };
  };
  const trades = [['cus', 'targetMhz'], ['cus', 'lanes'], ['cus', 'channels'], ['fmaDepth', 'targetMhz'], ['lanes', 'targetMhz'], ['channels', 'l2Kb'], ['cus', 'l2Kb']];
  const around = c => {
    const out = [];
    for (const f of free) if (f === 'mem') { for (const mem of gpuSearchSteps.mem) if (mem !== c.mem) out.push({ ...c, mem, channels: Math.min(c.channels, gpuMems[mem].max) }); }
      else for (const d of [-1, 1]) out.push(step(c, f, d));
    for (const [a, b] of trades) for (const d of [-1, 1]) { const x = step(c, a, d); out.push(x && step(x, b, -d)); }
    if (free.has('cus') && free.has('targetMhz')) for (const d of [-1, 1]) { let x = step(c, 'cus', d); x = x && step(x, 'cus', d); out.push(x && step(x, 'targetMhz', -d)); }
    return out.filter(Boolean);
  };
  const climb = function* (x, goal) {
    for (let n = 0; n < 60; n++) {
      let best = x;
      for (const c of around(x.c)) {
        const y = estimate(c);
        // Area and the clock are known before simulating, and a neighbor's throughput misses its estimate by about as
        // much as this design's does. Skip what cannot win even 25% either side of that.
        const near = y.r.gflops * x.r.gflops / (x.ev.gflops || 1), low = y.r.blocks ? gpuPowerAt(y.s, y.ev, near / 1.25).powerW : y.r.powerW;
        const hope = { ...y, r: { ...y.r, gflops: near * 1.25, powerW: low, gflopsPerW: near * 1.25 / low } }; hope.gap = gapOf(hope.r);
        if (!beats(hope, best, goal)) continue;
        const z = measure(y); yield tried; if (beats(z, best, goal)) best = z;
      }
      if (best === x) return x;
      x = best;
    }
    return x;
  };
  const found = [];
  for (const goal of goals) {
    const top = starts[goal].map(measure).sort((a, b) => beats(a, b, goal) ? -1 : beats(b, a, goal) ? 1 : 0).slice(0, found.some(x => x.gap > 1e-9) ? 1 : 3);
    let best = null;
    for (const x of top) { const y = yield* climb(x, goal); if (!best || beats(y, best, goal)) best = y; }
    found.push(best);
  }
  // A goal's own climb can miss what another goal's climb found.
  const ok = found.filter(x => x.gap < 1e-9), designs = [];
  for (const goal of ok.length ? goals : []) {
    const x = ok.reduce((a, b) => beats(b, a, goal) ? b : a), same = designs.find(d => JSON.stringify(d.state) === JSON.stringify(x.s));
    if (same) same.goals.push(goal); else designs.push({ goals: [goal], state: x.s, result: x.r });
  }
  const near = ok.length ? null : found.reduce((a, b) => b.gap < a.gap ? b : a);
  return { designs, closest: near && { state: near.s, result: near.r }, tried, simulated: sims.size };
}
