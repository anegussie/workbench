// GPU workbench page: the core bar, Limits and roofline, kernels, occupancy, the warp scheduler, the memory
// hierarchy, the design search and the review. The model is in gpu.js and gpusearch.js; tables, badges and the review list are shared with IC and CPU.

let gpuState = gpuDefaults();
let gpuTask = 'dashboard';
let gpuMoreOpen = false;
const gpuTasks = {
  dashboard: { label: 'PPA & Roofline' },
  search:    { label: 'Design Search' },
  kernels:   { label: 'Kernels' },
  occupancy: { label: 'Occupancy' },
  warps:     { label: 'Warp Scheduler' },
  memory:    { label: 'Memory' },
  review:    { label: 'Review' }
};
function gpuLoadState() {
  try { const saved = projectFiles.getItem(gpuStateKey); if (saved) gpuState = gpuValidateState(JSON.parse(saved)); } catch {}
}
function gpuSaveState() {
  try {
    const v = JSON.stringify(gpuValidateState(gpuState));
    if (projectFiles.getItem(gpuStateKey) !== v) { projectFiles.setItem(gpuStateKey, v); if (typeof WorkbenchHub !== 'undefined') WorkbenchHub.statusChanged(); }
  } catch {}
}
function gpuGo(task) {
  gpuTask = gpuTasks[task] ? task : 'dashboard';
  if (state.tab !== 'gpu') switchTab('gpu');
  else { renderGpu(); updateHash(); }
}
function gpuPreset(key) {
  // An example GPU changes the design, not what it must meet: the limits and review notes stay.
  gpuState = { ...gpuPresets[key](), limits: gpuState.limits, review: gpuState.review };
  gpuSaveState(); renderGpu();
}
// GFLOP/s, switching to TFLOP/s from 1000.
function gpuRate(g) { return !Number.isFinite(g) ? '-' : g >= 1000 ? icFmt(+(g / 1000).toPrecision(3)) + ' TFLOP/s' : icFmt(+g.toPrecision(3)) + ' GFLOP/s'; }
const gpuSig = (x, d = 3) => icFmt(+x.toPrecision(d));
const gpuInt = n => Math.round(n).toLocaleString('en-US');
// A time per call in the unit that keeps it short.
const gpuTime = us => !Number.isFinite(us) ? '-' : us >= 1e6 ? gpuSig(us / 1e6) + ' s' : us >= 1000 ? gpuSig(us / 1000) + ' ms' : gpuSig(us) + ' µs';
const gpuBoundText = { compute: 'compute bound', latency: 'latency bound', 'memory latency': 'bound by loads in flight', 'DRAM bandwidth': 'DRAM bound', 'L2 bandwidth': 'L2 bound', launch: 'does not launch' };

// ---------- Core bar ----------
function gpuConfigBar(s) {
  const fld = (label, html, title) => '<label' + (title ? ' title="' + esc(title) + '"' : '') + '>' + label + html + '</label>';
  const num = (id, k, step, w) => '<input id="' + id + '" type="number" min="' + gpuRanges[k][0] + '" max="' + gpuRanges[k][1] + '" step="' + step + '" value="' + s[k] + '" style="width:' + w + 'px">';
  const mem = gpuMems[s.mem];
  return '<section class="cpu-config" aria-label="GPU configuration">' +
    fld('Process', '<select id="gpuNode">' + Object.entries(gpuNodes).map(([k, n]) => icOption(k, n.name, s.node)).join('') + '</select>') +
    fld('Compute units', num('gpuCus', 'cus', 1, 80)) +
    fld('Lanes / CU', '<select id="gpuLanes">' + gpuLaneChoices.map(n => icOption(n, n, s.lanes)).join('') + '</select>', 'SIMD lanes in each compute unit; a warp is 32 threads') +
    fld('Target clock (MHz)', num('gpuMhz', 'targetMhz', 50, 90)) +
    fld('FMA stages', '<select id="gpuFma">' + gpuFmaDepths.map(n => icOption(n, n, s.fmaDepth)).join('') + '</select>', 'Pipeline stages of the FP32 FMA: more stages clock faster and take more cycles per result') +
    fld('Memory', '<select id="gpuMem">' + Object.entries(gpuMems).map(([k, m]) => icOption(k, m.name, s.mem)).join('') + '</select>') +
    fld(mem.unit === 'stack' ? 'Stacks' : 'Channels', '<input id="gpuChannels" type="number" min="1" max="' + mem.max + '" step="1" value="' + s.channels + '" style="width:70px">', mem.name + ' ' + mem.unit + 's, ' + mem.gbps + ' GB/s each') +
    fld('Kernel', '<select id="gpuKernel">' + Object.entries(gpuKernels).map(([k, x]) => icOption(k, x.name, s.kernel)).join('') + '</select>', 'The workload the throughput limit, occupancy and warp scheduler use') +
    '<div class="cpu-cfg-field"><span>More</span><button type="button" class="cpu-cache-link cfg-more" id="gpuMoreBtn" aria-expanded="' + gpuMoreOpen + '" aria-controls="gpuMore" aria-label="More GPU settings" title="' +
      (gpuMoreOpen ? 'Hide' : 'Show') + ' warps, register file, shared memory, L2 and matrix units"><span aria-hidden="true">▾</span></button></div></section>' +
    '<section class="cpu-config cpu-more" id="gpuMore" aria-label="More GPU settings"' + (gpuMoreOpen ? '' : ' hidden') + '>' +
      fld('Warps / CU', num('gpuWarps', 'maxWarps', 4, 80), 'Warp slots each compute unit can keep resident') +
      fld('Registers / CU (KB)', num('gpuRegKb', 'regKb', 16, 90)) +
      fld('Shared memory / CU (KB)', num('gpuSmemKb', 'smemKb', 8, 90)) +
      fld('L2 (KB)', num('gpuL2Kb', 'l2Kb', 256, 100)) +
      '<label class="cpu-check" title="4 units of 64 FP16 FMAs per CU, used by matrix kernels"><input id="gpuMatrix" type="checkbox"' + (s.matrix ? ' checked' : '') + '>Matrix units</label>' +
      '<p>Register file and shared memory are per compute unit; the L2 is shared by all of them.</p></section>';
}
function gpuBindConfig(s) {
  const redraw = () => redrawAfterEdit(renderGpu);   // after focus has moved on, so Tab keeps going
  const numeric = (id, k) => ui(id).onchange = e => {
    const v = e.target.valueAsNumber, [lo, hi, int] = gpuRanges[k];
    if (!(v >= lo && v <= hi) || (int && !Number.isInteger(v))) { e.target.setCustomValidity('Use ' + (int ? 'a whole number ' : '') + 'from ' + lo + ' to ' + (k === 'channels' ? gpuMems[s.mem].max : hi)); e.target.reportValidity(); return; }
    if (k === 'channels' && v > gpuMems[s.mem].max) { e.target.setCustomValidity(gpuMems[s.mem].name + ' allows up to ' + gpuMems[s.mem].max); e.target.reportValidity(); return; }
    e.target.setCustomValidity(''); s[k] = v; e.target.dataset.saved = ''; redraw();
  };
  [['gpuCus', 'cus'], ['gpuMhz', 'targetMhz'], ['gpuChannels', 'channels'], ['gpuWarps', 'maxWarps'], ['gpuRegKb', 'regKb'], ['gpuSmemKb', 'smemKb'], ['gpuL2Kb', 'l2Kb']].forEach(([id, k]) => numeric(id, k));
  ui('gpuNode').onchange = e => { s.node = e.target.value; renderGpu(); };
  ui('gpuLanes').onchange = e => { s.lanes = +e.target.value; renderGpu(); };
  ui('gpuFma').onchange = e => { s.fmaDepth = +e.target.value; renderGpu(); };
  ui('gpuMem').onchange = e => { s.mem = e.target.value; s.channels = Math.min(s.channels, gpuMems[s.mem].max); renderGpu(); };
  ui('gpuKernel').onchange = e => { s.kernel = e.target.value; renderGpu(); };
  ui('gpuMatrix').onchange = e => { s.matrix = e.target.checked; renderGpu(); };
  ui('gpuMoreBtn').onclick = () => { gpuMoreOpen = !gpuMoreOpen; renderGpu(); };
}

// ---------- Limits ----------
// The clock limit is the target in the core bar; throughput is a lower limit on the selected kernel, power and area
// upper limits. Within 5% of a limit is marginal. Each miss names its largest cause and the change that reduces it.
const gpuLimitDefs = [['gflops', 'Throughput', 'GFLOP/s', 1, true], ['powerW', 'Power', 'W', 0.01, false], ['areaMm2', 'Area', 'mm²', 0.1, false]];
function gpuLimitRows(s, ev = gpuResult(s), m = gpuMeasure(s)) {
  const lim = { ...gpuDefaults().limits, ...s.limits };
  const judge = (value, limit, atLeast) => {
    if (limit == null) return { status: 'none', margin: null };
    const margin = atLeast ? value - limit : limit - value, rel = margin / limit;
    return { status: rel < 0 ? 'fail' : rel < 0.05 ? 'warn' : 'pass', margin };
  };
  const biggest = parts => parts.reduce((a, b) => b[1] > a[1] ? b : a);
  const rows = [];
  { const j = judge(ev.fmaxMhz, s.targetMhz, true);
    rows.push({ id: 'clock', name: 'Clock', limit: s.targetMhz, limitText: '≥ ' + s.targetMhz + ' MHz', valueText: ev.fmaxMhz.toFixed(0) + ' MHz',
      marginText: (j.margin >= 0 ? '+' : '') + j.margin.toFixed(0) + ' MHz', basis: ev.clockSource === 'synthesized' ? 'Synthesized' : 'Estimate', ...j,
      why: (ev.clockSource === 'synthesized' ? 'The synthesized lane with a ' + s.fmaDepth + '-stage FMA closes at ' : 'The deepest stage is ' + gpuSig(ev.stageFo4) + ' FO4 (an FMA step and operand delivery): ') +
        gpuSig(ev.periodPs / 1000) + ' ns against a ' + gpuSig(1000 / s.targetMhz) + ' ns period',
      fix: [s.fmaDepth < gpuFmaDepths.at(-1) && 'use ' + gpuFmaDepths.at(-1) + ' FMA stages', s.lanes > 32 && 'use 32 lanes per CU', 'lower the target clock or use a faster process']
        .filter(Boolean).join(', ').replace(/^./, c => c.toUpperCase()) }); }
  { const k = ev.k, g = m.warps ? m.gflops : ev.gflops, j = judge(g, lim.gflops, true), occ = ev.occ;
    const stall = m.warps ? biggest(Object.entries(m.stalls)) : null, step = gpuOccupancyStep(s, occ);
    const why = !occ.blocks ? occ.why : ev.bound === 'DRAM bandwidth' ? 'DRAM moves ' + gpuSig(ev.pk.dramEff) + ' GB/s and ' + k.name + ' does ' + gpuSig(ev.traffic.ai, 2) + ' FLOP per byte' :
      ev.bound === 'L2 bandwidth' ? 'The L2 delivers ' + gpuSig(ev.pk.l2) + ' GB/s' :
      stall && stall[1] > 0.15 ? 'Issue slots sit empty ' + Math.round((1 - m.utilization) * 100) + '% of the time, most waiting on ' + stall[0] + ' with ' + m.warps + ' warps resident' :
      'The CUs reach ' + Math.round(g / ev.usable * 100) + '% of their ' + gpuRate(ev.usable) + ' peak on this mix';
    const fix = !occ.blocks ? 'Shrink the launch on Occupancy' : ev.bound === 'DRAM bandwidth' ? (ev.traffic.cover < 1 ? 'Use a larger L2 (' + gpuSig(k.wsKb / 1024, 2) + ' MB holds the working set), more channels or faster memory' : 'Add memory channels or use faster memory') :
      stall && stall[0] !== 'barrier' && occ.occupancy < 1 && step ? step.text :
      k.matrix && !s.matrix ? 'Add matrix units, more CUs or a higher clock' : 'Add compute units or lanes, or raise the clock';
    rows.push({ id: 'gflops', name: 'Throughput', limit: lim.gflops, limitText: lim.gflops == null ? '' : '≥ ' + gpuRate(lim.gflops), valueText: gpuRate(g),
      marginText: j.margin == null ? '' : (j.margin >= 0 ? '+' : '-') + gpuRate(Math.abs(j.margin)), basis: m.warps ? 'Measured' : 'Estimate', ...j,
      note: k.name.split(' ')[0] + (m.warps ? ', warp scheduler' : ''), why, fix }); }
  { const j = judge(ev.powerW, lim.powerW, false), parts = { 'logic switching': ev.power.logic, 'the registers and their clock': ev.power.clock, 'register reads': ev.power.rf,
      'shared memory': ev.power.smem, 'the L2': ev.power.l2, 'DRAM transfers': ev.power.dram, leakage: ev.power.leak };
    const [part, w] = biggest(Object.entries(parts));
    rows.push({ id: 'powerW', name: 'Power', limit: lim.powerW, limitText: lim.powerW == null ? '' : '≤ ' + lim.powerW + ' W', valueText: gpuSig(ev.powerW) + ' W',
      marginText: j.margin == null ? '' : (j.margin >= 0 ? '+' : '') + gpuSig(j.margin) + ' W', basis: 'Estimate', ...j, note: 'running ' + ev.k.name.split(' ')[0],
      why: 'The largest part is ' + part + ': ' + gpuSig(w) + ' of ' + gpuSig(ev.powerW) + ' W at ' + s.targetMhz + ' MHz',
      fix: part === 'DRAM transfers' ? 'Use a larger L2 or lower-energy memory (LPDDR5 or HBM3)' : part === 'leakage' ? 'Use fewer CUs or smaller SRAMs, or a lower-leakage process' : 'Lower the clock, or use fewer CUs at a higher utilization' }); }
  { const j = judge(ev.areaMm2, lim.areaMm2, false), parts = { 'CU logic': ev.logicMm2, 'register files': ev.rfMm2, 'shared memory': ev.smemMm2, 'the L2': ev.l2Mm2, 'memory PHYs': ev.phyMm2 };
    const [part, a] = biggest(Object.entries(parts));
    rows.push({ id: 'areaMm2', name: 'Area', limit: lim.areaMm2, limitText: lim.areaMm2 == null ? '' : '≤ ' + lim.areaMm2 + ' mm²', valueText: gpuSig(ev.areaMm2) + ' mm²',
      marginText: j.margin == null ? '' : (j.margin >= 0 ? '+' : '') + gpuSig(j.margin) + ' mm²', basis: 'Estimate', ...j, note: 'die, 12% for routing',
      why: 'The largest part is ' + part + ': ' + gpuSig(a) + ' of ' + gpuSig(ev.areaMm2) + ' mm²',
      fix: part === 'the L2' ? 'Use a smaller L2' : part === 'memory PHYs' ? 'Use fewer memory channels' : part === 'register files' ? 'Use a smaller register file per CU' : 'Use fewer CUs or a denser process' }); }
  return rows;
}
function gpuLimitsHtml(s, rows) {
  const set = rows.filter(r => r.status !== 'none'), count = k => set.filter(r => r.status === k).length;
  const word = { pass: 'Meets', warn: 'Marginal', fail: 'Misses' }, def = id => gpuLimitDefs.find(d => d[0] === id);
  const limitCell = r => r.id === 'clock' ? '≥ ' + s.targetMhz + ' MHz <small class="u-mut">core bar</small>' :
    '<span class="cpu-limit-in">' + (def(r.id)[4] ? '≥' : '≤') + ' <input type="number" min="0" step="' + def(r.id)[3] + '" data-limit="' + r.id + '" aria-label="' + r.name + ' limit in ' + def(r.id)[2] +
    '" placeholder="none" value="' + (r.limit ?? '') + '"> ' + def(r.id)[2] + '</span>';
  const misses = set.filter(r => r.status !== 'pass');
  return '<section class="ic-box cpu-limits"><div class="ic-title"><h3>Limits</h3><span class="u-mut" role="status">' +
      (count('fail') ? count('fail') + ' missed · ' : '') + (count('warn') ? count('warn') + ' marginal · ' : '') + count('pass') + ' met' + (set.length < rows.length ? ' · ' + (rows.length - set.length) + ' not set' : '') + '</span></div>' +
    icTable(['Spec', 'Limit', 'Value', 'Margin', 'Basis', 'Status'], rows.map(r => [r.name, { html: limitCell(r) }, r.valueText, r.marginText || '-',
      cpuBasis(r.basis, r.note || ''), { html: r.status === 'none' ? '<span class="u-mut">No limit</span>' : boardBadge(r.status, word[r.status]) }])) +
    (misses.length ? '<h4>Why it misses</h4><ul class="cpu-why">' + misses.map(r => '<li><b>' + r.name + '</b> ' + esc(r.valueText + ' vs ' + r.limitText + '. ' + r.why + '.') + ' <span class="u-mut">' + esc(r.fix) + '.</span></li>').join('') + '</ul>' +
      (gpuTask !== 'search' && count('fail') ? '<p><button type="button" data-find>Find a design that meets them →</button></p>' : '') : '') +
    (set.length < rows.length ? '<p class="u-mut cpu-limit-note">An empty limit is not checked. Throughput is judged on the kernel in the core bar; the Review tab lists what is still open.</p>' : '') + '</section>';
}
function gpuBindLimits(root, s) {
  root.querySelector('[data-find]')?.addEventListener('click', () => gpuGo('search'));
  root.querySelectorAll('[data-limit]').forEach(input => input.onchange = () => {
    const v = input.value.trim() === '' ? null : input.valueAsNumber;
    if (v !== null && !(v > 0)) { input.setCustomValidity('Use a positive number, or leave it empty for no limit'); input.reportValidity(); return; }
    input.setCustomValidity('');
    s.limits = { ...gpuDefaults().limits, ...s.limits, [input.dataset.limit]: v };
    input.dataset.saved = '';
    redrawAfterEdit(() => { const next = document.activeElement?.dataset?.limit; renderGpu(); if (next) document.querySelector('#gpu-view [data-limit="' + next + '"]')?.focus(); });
  });
}

// ---------- Charts ----------
// Charts are drawn at the width their box gets, so their text keeps its size on a phone and on a wide screen:
// a page leaves a slot, and renderGpu fills it once the page is laid out.
const gpuSlots = [];
function gpuSlot(draw) { gpuSlots.push(draw); return '<div class="gpu-slot" data-slot="' + (gpuSlots.length - 1) + '"></div>'; }
function gpuFillSlots(root) {
  root.querySelectorAll('[data-slot]').forEach(el => { el.innerHTML = gpuSlots[+el.dataset.slot](Math.max(280, Math.min(720, el.clientWidth || 560))); });
  gpuSlots.length = 0;
}
// Log-log roofline: the DRAM slope meets the FP32 roof, and the FP16 or matrix roof above it. Each kernel sits at
// its arithmetic intensity: a hollow ring for the estimate, a filled dot for the selected kernel's measurement.
function gpuRooflineSvg(s, ev, m, W = 560) {
  const H = Math.round(Math.min(560, Math.max(320, W * 1.1))), L = 58, R = 14, T = 14, B = 44, pk = ev.pk;
  const evs = Object.keys(gpuKernels).map(key => [key, key === s.kernel ? ev : gpuEvaluate({ ...s, kernel: key })]).filter(([, e]) => e.occ.blocks);
  const top = Math.max(pk.fp16, pk.fp32) * 2, x0 = 0.05, y0 = top / 1e4;
  const x1 = 10 ** Math.max(3, Math.ceil(Math.log10(Math.max(...evs.map(([, e]) => e.traffic.ai)) * 2)));   // every kernel fits
  const X = a => L + (Math.log10(a) - Math.log10(x0)) / (Math.log10(x1) - Math.log10(x0)) * (W - L - R);
  const Y = g => T + (Math.log10(top) - Math.log10(Math.max(g, y0))) / (Math.log10(top) - Math.log10(y0)) * (H - T - B);
  const roof = (peak, cls) => '<path class="gpu-roof ' + cls + '" d="M' + X(x0).toFixed(1) + ' ' + Y(pk.dramEff * x0).toFixed(1) + 'L' + X(peak / pk.dramEff).toFixed(1) + ' ' + Y(peak).toFixed(1) + 'H' + X(x1).toFixed(1) + '"/>';
  const has16 = pk.fp16 > pk.fp32 * 1.01;
  let g = '';
  for (let e = Math.ceil(Math.log10(x0)); e <= Math.log10(x1); e++) g += '<line class="gpu-grid" x1="' + X(10 ** e) + '" x2="' + X(10 ** e) + '" y1="' + T + '" y2="' + (H - B) + '"/><text class="gpu-axis" x="' + X(10 ** e) + '" y="' + (H - B + 16) + '" text-anchor="' + (X(10 ** e) > W - R - 16 ? 'end' : 'middle') + '">' + icFmt(10 ** e) + '</text>';
  for (let e = Math.ceil(Math.log10(y0)); e <= Math.log10(top); e++) g += '<line class="gpu-grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(10 ** e) + '" y2="' + Y(10 ** e) + '"/><text class="gpu-axis" x="' + (L - 6) + '" y="' + (Y(10 ** e) + 4) + '" text-anchor="end">' + (10 ** e >= 1000 ? icFmt(10 ** e / 1000) + 'T' : icFmt(10 ** e)) + '</text>';
  // Each kernel's label goes right, left, above or below its point, whichever overlaps nothing placed so far.
  const placed = [], fit = (x, y, w) => {
    const box = [x, y - 10, x + w, y + 2];
    if (box[0] < L + 2 || box[2] > W - R || box[1] < T || box[3] > H - B) return false;
    if (placed.some(p => box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1])) return false;
    placed.push(box); return true;
  };
  const marks = evs.map(([key, e]) => ({ key, e, x: X(Math.max(x0, e.traffic.ai)), y: Y(e.gflops) }));
  for (const p of marks) placed.push([p.x - 6, p.y - 6, p.x + 6, p.y + 6]);
  if (m.warps) { const p = marks.find(q => q.key === s.kernel); if (p) placed.push([p.x - 5, Y(m.gflops) - 5, p.x + 5, Y(m.gflops) + 5]); }
  const sel = marks.find(p => p.key === s.kernel);
  const order = sel ? [sel, ...marks.filter(p => p !== sel)] : marks;
  const pts = order.map(p => {
    const name = p.e.k.name.split(' ')[0], w = name.length * 7.6 + 4, isSel = p.key === s.kernel;
    const spot = [[p.x + 8, p.y + 4, 'start'], [p.x - 8 - w, p.y + 4, 'start'], [p.x - w / 2, p.y - 9, 'start'], [p.x - w / 2, p.y + 17, 'start'], [p.x + 8, p.y - 9, 'start'], [p.x + 8, p.y + 17, 'start'], [p.x - w - 8, p.y - 9, 'start'], [p.x - w - 8, p.y + 17, 'start'], [p.x - w / 2, p.y + 30, 'start'], [p.x - w / 2, p.y - 22, 'start']].find(([x, y]) => fit(x, y, w));
    return '<g class="gpu-pt' + (isSel ? ' gpu-pt-sel' : '') + '"><title>' + esc(p.e.k.name + ': ' + gpuRate(p.e.gflops) + ' estimated at ' + gpuSig(p.e.traffic.ai, 2) + ' FLOP/byte, ' + gpuBoundText[p.e.bound]) + '</title>' +
      '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="5"/>' + (isSel && m.warps ? '<circle class="gpu-pt-meas" cx="' + p.x.toFixed(1) + '" cy="' + Y(m.gflops).toFixed(1) + '" r="4.5"/>' : '') +
      (spot ? '<text x="' + spot[0].toFixed(1) + '" y="' + spot[1].toFixed(1) + '">' + esc(name) + '</text>' : '') + '</g>';
  }).join('');
  return '<svg class="gpu-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Roofline: throughput against arithmetic intensity">' + g +
    '<line class="gpu-frame" x1="' + L + '" x2="' + L + '" y1="' + T + '" y2="' + (H - B) + '"/><line class="gpu-frame" x1="' + L + '" x2="' + (W - R) + '" y1="' + (H - B) + '" y2="' + (H - B) + '"/>' +
    (has16 ? roof(pk.fp16, 'gpu-roof-16') : '') + roof(pk.fp32, 'gpu-roof-32') + pts +
    '<text class="gpu-axis" x="' + ((L + W - R) / 2) + '" y="' + (H - 6) + '" text-anchor="middle">Arithmetic intensity (FLOP per DRAM byte)</text>' +
    '<text class="gpu-axis" transform="translate(13 ' + ((T + H - B) / 2) + ') rotate(-90)" text-anchor="middle">GFLOP/s</text></svg>' +
    '<p class="gpu-key"><span><i class="gpu-key-est"></i>Estimate</span>' + (m.warps ? '<span><i class="gpu-key-meas"></i>Measured, ' + esc(ev.k.name) + '</span>' : '') +
    '<span><i class="gpu-key-roof"></i>FP32 ' + gpuRate(pk.fp32) + ', DRAM ' + gpuSig(pk.dramEff) + ' GB/s usable</span>' +
    (has16 ? '<span><i class="gpu-key-roof16"></i>' + (s.matrix ? 'FP16 with matrix units ' : 'FP16 ') + gpuRate(pk.fp16) + '</span>' : '') + '</p>';
}
// A line chart with linear axes: [{x, y}] series, an optional marker at x, and round ticks.
function gpuLineSvg({ series, xMax, xLabel, yLabel, marker, yMax = 1, yFmt = y => Math.round(y * 100) + '%', step = false, xMin = 0, W = 560 }) {
  const H = 230, L = 46, R = 14, T = 12, B = 42;
  const X = x => L + (x - xMin) / (xMax - xMin) * (W - L - R), Y = y => T + (1 - y / yMax) * (H - T - B);
  const xs = cpuNiceStep(xMax - xMin), ys = cpuNiceStep(yMax);
  let g = '';
  for (let x = Math.ceil(xMin / xs) * xs; x <= xMax + 1e-9; x += xs) g += '<line class="gpu-grid" x1="' + X(x) + '" x2="' + X(x) + '" y1="' + T + '" y2="' + (H - B) + '"/><text class="gpu-axis" x="' + X(x) + '" y="' + (H - B + 16) + '" text-anchor="' + (X(x) > W - R - 12 ? 'end' : 'middle') + '">' + icFmt(+x.toPrecision(6)) + '</text>';
  for (let y = 0; y <= yMax + 1e-9; y += ys) g += '<line class="gpu-grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(y) + '" y2="' + Y(y) + '"/><text class="gpu-axis" x="' + (L - 6) + '" y="' + (Y(y) + 4) + '" text-anchor="end">' + yFmt(y) + '</text>';
  const path = (pts, cls) => {
    let d = '';
    pts.forEach((p, i) => { d += i ? (step ? 'H' + X(p.x).toFixed(1) + 'V' + Y(p.y).toFixed(1) : 'L' + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1)) : 'M' + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1); });
    return '<path class="' + cls + '" d="' + d + '"/>' + (cls.includes('dots') ? pts.map(p => '<circle class="' + cls + '" cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="3"/>').join('') : '');
  };
  return '<svg class="gpu-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(yLabel + ' against ' + xLabel) + '">' + g +
    '<line class="gpu-frame" x1="' + L + '" x2="' + L + '" y1="' + T + '" y2="' + (H - B) + '"/><line class="gpu-frame" x1="' + L + '" x2="' + (W - R) + '" y1="' + (H - B) + '" y2="' + (H - B) + '"/>' +
    series.map(sr => path(sr.points, sr.cls)).join('') +
    (marker != null ? '<line class="gpu-marker" x1="' + X(marker) + '" x2="' + X(marker) + '" y1="' + T + '" y2="' + (H - B) + '"/>' : '') +
    '<text class="gpu-axis" x="' + ((L + W - R) / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(xLabel) + '</text></svg>';
}
// One row per warp, one column per cycle: issuing, ready, waiting on a result, a global load or a barrier.
const gpuStates = { i: ['Issues', 'gpu-s-i'], r: ['Ready, not picked', 'gpu-s-r'], d: ['Waits on a result', 'gpu-s-d'], m: ['Waits on a global load', 'gpu-s-m'], b: ['Waits at a barrier', 'gpu-s-b'] };
function gpuTimelineSvg(trace, width = 450) {
  const cols = trace[0]?.length || 0, rowH = 11, L = 34, px = (width - L - 12) / cols, H = trace.length * rowH + 22;
  let body = '';
  trace.forEach((row, w) => {
    for (let c = 0; c < cols;) {
      let e = c; while (e < cols && row[e] === row[c]) e++;
      body += '<rect class="' + gpuStates[row[c]][1] + '" x="' + (L + c * px).toFixed(1) + '" y="' + (w * rowH) + '" width="' + ((e - c) * px).toFixed(1) + '" height="' + (rowH - 2) + '"/>';
      c = e;
    }
    if (w % 4 === 0) body += '<text class="gpu-axis" x="' + (L - 6) + '" y="' + (w * rowH + 8) + '" text-anchor="end">w' + w + '</text>';
  });
  for (let c = 0; c <= cols; c += 50) body += '<text class="gpu-axis" x="' + (L + c * px).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="' + (c === cols ? 'end' : 'middle') + '">' + c + '</text>';
  return '<svg class="gpu-timeline" viewBox="0 0 ' + width + ' ' + H + '" role="img" aria-label="Warp states over ' + cols + ' cycles after warm-up">' + body + '</svg>' +
    '<p class="gpu-key">' + Object.values(gpuStates).map(([t, c]) => '<span><i class="' + c + '"></i>' + t + '</span>').join('') + '</p>';
}

// ---------- Pages ----------
function gpuDashboard(body, s, ev, m, rows) {
  const k = ev.k, pk = ev.pk;
  const pw = ev.power, area = [['CU logic', ev.logicMm2], ['Register files', ev.rfMm2], ['Shared memory', ev.smemMm2], ['L2', ev.l2Mm2], ['Memory PHYs', ev.phyMm2]];
  body.innerHTML = gpuLimitsHtml(s, rows) + '<div class="pb-split">' +
    '<section class="ic-box"><h3>Roofline</h3>' + gpuSlot(W => gpuRooflineSvg(s, ev, m, W)) + '</section>' +
    '<section class="ic-box"><div class="ic-title"><h3>Preliminary PPA</h3><button type="button" data-lane-rtl title="SystemVerilog of one lane: operand collector and ' + s.fmaDepth + '-stage FP32 FMA">Lane RTL (.sv) ↓</button></div>' +
      '<div class="cpu-verdict" data-pass="' + ev.timingPass + '"><strong>' + ev.fmaxMhz.toFixed(0) + ' MHz</strong> fmax for a ' + s.targetMhz + ' MHz target ' +
        boardBadge(ev.timingPass ? 'pass' : 'fail', ev.timingPass ? 'Meets target' : 'Misses target') + ' ' + cpuBasis(ev.clockSource === 'synthesized' ? 'Synthesized' : 'Estimate', '').html + '</div>' +
      '<p class="cpu-measured"><b>' + gpuRate(m.warps ? m.gflops : ev.gflops) + '</b> on ' + esc(k.name) + ' · ' + Math.round((m.warps ? m.gflops : ev.gflops) / ev.usable * 100) + '% of peak · ' +
        esc(gpuBoundText[ev.bound]) + ' ' + cpuBasis(m.warps ? 'Measured' : 'Estimate', '').html + '</p>' +
      '<p class="cpu-evidence' + (gpuEvidence(s).checked ? '' : ' cpu-unchecked') + '">' + esc(gpuEvidence(s).says) + '</p>' +
      icTable(['Metric', 'Value', 'Basis · notes'], [
        ['FMA lane', gpuSig(ev.periodPs / 1000) + ' ns · ' + gpuSig(ev.laneKge - gpuGe.laneOther) + ' kGE', cpuBasis(gpuLaneSynth[s.node] ? 'Synthesized' : 'Estimate', s.fmaDepth + ' FMA stages, ' + s.fmaDepth + '-cycle latency' +
          (gpuLaneSynth[s.node] ? (ev.clockSource === 'synthesized' ? '' : ' · the 64-lane crossbar adds ' + gpuWideFo4 + ' FO4') : ' · depth from the SKY130 synthesis'))],
        ['Peak FP32', gpuRate(pk.fp32), cpuBasis('Estimate', s.cus + ' CUs × ' + s.lanes + ' lanes × 2 FLOP × ' + s.targetMhz + ' MHz')],
        ['Peak FP16' + (s.matrix ? ' + matrix' : ''), gpuRate(pk.fp16), cpuBasis('Estimate', s.matrix ? 'two per lane, plus 4 × 64 FMAs per CU' : 'two per lane')],
        ['DRAM bandwidth', gpuSig(pk.dram) + ' GB/s', cpuBasis('Estimate', s.channels + ' × ' + ev.mem.name + ' ' + ev.mem.unit + ', 85% usable')],
        ['Ridge point', gpuSig(pk.ridge32, 2) + ' FLOP/byte', cpuBasis('Estimate', 'FP32; kernels below it are DRAM bound')],
        [k.name, gpuRate(ev.gflops), cpuBasis('Estimate', gpuBoundText[ev.bound] + ' · ' + Math.round(ev.occ.occupancy * 100) + '% occupancy')],
        ...(m.warps ? [[k.name + ' simulated', gpuRate(m.gflops) + ' · ' + gpuTime(ev.timeUs), cpuBasis('Measured', m.warps + ' warps on one CU, ' + Math.round(m.utilization * 100) + '% of issue slots used')]] : []),
        ['Die area', gpuSig(ev.areaMm2) + ' mm²', cpuBasis('Estimate', area.map(([n, a]) => n + ' ' + gpuSig(a, 2)).join(' · '))],
        ['Power on ' + k.name.split(' ')[0], gpuSig(ev.powerW) + ' W', cpuBasis('Estimate', 'logic ' + gpuSig(pw.logic, 2) + ' · clock ' + gpuSig(pw.clock, 2) + ' · SRAM ' + gpuSig(pw.rf + pw.smem + pw.l2, 2) + ' · DRAM ' + gpuSig(pw.dram, 2) + ' W · leakage ' + (pw.leak < 0.01 ? gpuSig(pw.leak * 1000, 2) + ' mW' : gpuSig(pw.leak, 2) + ' W'))],
        ['Efficiency', gpuSig(ev.gflopsPerW) + ' GFLOP/s per W', cpuBasis('Estimate', gpuSig(ev.energyMj) + ' mJ per call')]
      ]) + (ev.occ.blocks ? '<p class="wb-note">Core supply running ' + esc(k.name.split(' ')[0]) + ' · ' + icFmt(ev.nd.vdd) + ' V · ' + gpuSig(gpuSupply(s)[3]) + ' A. DRAM transfers (' + gpuSig(pw.dram, 2) + ' W) are left out: they draw from the memory supply. Other kernels can draw more.</p>' +
        '<div class="ic-actions"><button type="button" id="gpuToPwr">Size buck converter →</button><button type="button" id="gpuToPcb">Create PCB load rail →</button><button type="button" id="gpuUndoTransfer">Undo last transfer</button><span id="gpuTransferStatus" role="status"></span></div><div id="gpuTransferPreview"></div>'
        : '<p class="wb-note">The kernel does not launch, so there is no supply current to send. Change the launch on Occupancy.</p>') + '</section></div>';
  if (ev.occ.blocks) {
    ui('gpuToPwr').onclick = () => WorkbenchHub.previewTransfer('smps', ui('gpuTransferPreview'), 'gpu');
    ui('gpuToPcb').onclick = () => WorkbenchHub.previewTransfer('rail', ui('gpuTransferPreview'), 'gpu');
    ui('gpuUndoTransfer').onclick = () => { ui('gpuTransferStatus').textContent = WorkbenchHub.undoTransfer(); };
  }
  gpuBindLimits(body, s);
  body.querySelector('[data-lane-rtl]').onclick = () => downloadText('gpu_lane_fma' + s.fmaDepth + '.sv', gpuLaneRtl(s.fmaDepth), 'text/plain');
}
function gpuKernelsPage(body, s) {
  const rows = Object.entries(gpuKernels).map(([key, k]) => {
    const t = { ...s, kernel: key }, ev = gpuResult(t), m = ev.occ.blocks ? gpuMeasure(t) : null;
    return [{ html: (key === s.kernel ? '<b>' + esc(k.name) + '</b>' : esc(k.name)) + '<br><small class="u-mut">' + esc(k.note) + '</small>' }, (k.matrix && s.matrix ? 'FP16 matrix' : 'FP' + k.fp),
      gpuSig(ev.traffic.ai, 2), Math.round(ev.traffic.hit * 100) + '%', ev.occ.blocks ? Math.round(ev.occ.occupancy * 100) + '% · ' + ev.occ.limiter : 'none',
      gpuBoundText[ev.bound], gpuRate(ev.gflops), m ? gpuRate(m.gflops) : '-', ev.occ.blocks ? Math.round((m ? m.gflops : ev.gflops) / ev.usable * 100) + '%' : '-',
      ev.occ.blocks ? gpuTime(ev.timeUs) : '-', ev.occ.blocks ? gpuSig(ev.energyMj) + ' mJ' : '-',
      { html: key === s.kernel ? '<span class="u-mut">In use</span>' : '<button type="button" data-kernel="' + key + '">Use</button>' }];
  });
  body.innerHTML = '<section class="ic-box"><h3>Kernels on this GPU</h3><p>Each kernel at its default launch, or the one you set on Occupancy. The kernel in use sets the throughput limit, occupancy and warp scheduler.</p>' +
    icTable(['Kernel', 'Precision', 'FLOP / byte', 'L2 hit', 'Occupancy', 'Bound', 'Estimate', 'Measured', 'Of peak', 'Time per call', 'Energy per call', ''], rows) +
    '<p class="sch-limit-note">FLOP per byte counts DRAM bytes after the L2. Measured is the warp scheduler on one CU scaled to all CUs, and time and energy per call are at that throughput. The other columns are estimates.</p></section>';
  body.querySelectorAll('[data-kernel]').forEach(b => b.onclick = () => { s.kernel = b.dataset.kernel; gpuSaveState(); renderGpu(); });
}
function gpuOccupancyPage(body, s, ev) {
  const occ = ev.occ, l = occ.launch, k = ev.k, step = gpuOccupancyStep(s, occ), custom = !!s.launch[s.kernel];
  const resRows = Object.entries(occ.by).map(([name, n]) => [{ html: name === occ.limiter ? '<b>' + name + '</b>' : name },
    name === 'warps' ? occ.warpsPerBlock + ' of ' + s.maxWarps : name === 'registers' ? gpuInt(occ.regsPerWarp * occ.warpsPerBlock) + ' of ' + gpuInt(occ.regFile) :
    name === 'shared memory' ? (occ.smemPerBlock ? gpuInt(occ.smemPerBlock) + ' B of ' + gpuInt(s.smemKb * 1024) : 'none used') : '16 per CU',
    n === Infinity ? 'no limit' : n, { html: name === occ.limiter ? boardBadge(occ.blocks ? 'warn' : 'fail', 'Limits') : '' }]);
  const smemMax = Math.max(1024, s.smemKb * 1024);
  const curve = (field, from, to, by) => { const pts = []; for (let v = from; v <= to; v += by) pts.push({ x: v, y: gpuOccupancy(s, { ...l, [field]: v }).occupancy }); return pts; };
  body.innerHTML = '<div class="pb-split"><section class="ic-box"><div class="ic-title"><h3>Launch of ' + esc(k.name) + '</h3>' +
      (custom ? '<button type="button" id="gpuLaunchReset">Kernel default</button>' : '') + '</div>' +
      '<div class="cpu-controls">' +
        '<label>Threads per block<select id="gpuThreads">' + Array.from({ length: 32 }, (_, i) => (i + 1) * 32).map(n => icOption(n, n, l.threads)).join('') + '</select></label>' +
        '<label>Registers per thread<input id="gpuRegs" type="number" min="16" max="255" step="1" value="' + l.regs + '"></label>' +
        '<label title="Shared memory per block, in bytes">Shared memory (B)<input id="gpuSmem" type="number" min="0" max="262144" step="256" value="' + l.smem + '"></label></div>' +
      '<p class="cpu-measured"><b>' + (occ.blocks ? occ.blocks + ' block' + (occ.blocks === 1 ? '' : 's') + ' · ' + occ.activeWarps + ' of ' + s.maxWarps + ' warps · ' + Math.round(occ.occupancy * 100) + '% occupancy' : 'Does not launch') + '</b> ' +
        boardBadge(!occ.blocks ? 'fail' : occ.occupancy < 0.25 ? 'warn' : 'pass', !occ.blocks ? 'No block fits' : 'Limited by ' + occ.limiter) + '</p>' +
      (occ.blocks ? '' : '<p class="cpu-unchecked">' + esc(occ.why) + '.</p>') +
      icTable(['Resource', 'Use per block', 'Blocks per CU', ''], resRows) +
      (step ? '<p>' + esc(step.text) + '. <button type="button" id="gpuStep">Use ' + step.value + (step.field === 'smem' ? ' B' : step.field === 'regs' ? ' registers' : ' threads') + '</button></p>' : '') +
      '<p class="sch-limit-note">Registers are allocated in steps of 256 per warp and shared memory in steps of 256 bytes per block. More occupancy only helps while warps wait on latency; see Warp Scheduler.</p></section>' +
    '<section class="ic-box"><h3>Occupancy against registers per thread</h3>' +
      gpuSlot(W => gpuLineSvg({ series: [{ points: curve('regs', 16, 255, 1), cls: 'gpu-line' }], xMin: 16, xMax: 256, xLabel: 'Registers per thread', yLabel: 'Occupancy', marker: l.regs, step: true , W })) +
      '<h3>Against shared memory per block</h3>' +
      gpuSlot(W => gpuLineSvg({ series: [{ points: curve('smem', 0, smemMax, 256).map(p => ({ x: p.x / 1024, y: p.y })), cls: 'gpu-line' }], xMax: smemMax / 1024, xLabel: 'Shared memory per block (KB)', yLabel: 'Occupancy', marker: Math.min(l.smem, smemMax) / 1024, step: true , W })) +
    '</section></div>';
  const set = patch => {
    const next = { ...l, ...patch }, def = gpuKernels[s.kernel].launch;
    s.launch = { ...s.launch };
    if (next.threads === def.threads && next.regs === def.regs && next.smem === def.smem) delete s.launch[s.kernel]; else s.launch[s.kernel] = next;
    gpuSaveState(); redrawAfterEdit(renderGpu);
  };
  const int = (id, field, lo, hi) => ui(id).onchange = e => {
    const v = e.target.valueAsNumber;
    if (!Number.isInteger(v) || v < lo || v > hi) { e.target.setCustomValidity('Use a whole number from ' + lo + ' to ' + hi); e.target.reportValidity(); return; }
    e.target.setCustomValidity(''); e.target.dataset.saved = ''; set({ [field]: v });
  };
  ui('gpuThreads').onchange = e => set({ threads: +e.target.value });
  int('gpuRegs', 'regs', 16, 255); int('gpuSmem', 'smem', 0, 262144);
  if (ui('gpuStep')) ui('gpuStep').onclick = () => set({ [step.field]: step.value });
  if (ui('gpuLaunchReset')) ui('gpuLaunchReset').onclick = () => { s.launch = { ...s.launch }; delete s.launch[s.kernel]; gpuSaveState(); renderGpu(); };
}
function gpuWarpsPage(body, s, ev) {
  const run = gpuSimulate(s, { trace: 200 }), occ = ev.occ;
  if (!run.warps) { body.innerHTML = '<section class="ic-box"><h3>Warp scheduler</h3><p class="cpu-unchecked">' + esc(ev.occ.why + '. Change the launch on Occupancy.') + '</p></section>'; return; }
  const sweep = gpuWarpSweep(s);
  const est = sweep.map(p => ({ x: p.warps, y: gpuHideAt(s, ev, p.warps) }));
  const share = [['Issues', run.utilization, 'gpu-s-i'], ...Object.entries(run.stalls).map(([k, v]) => ['Waits on ' + (k === 'dependency' ? 'a result' : k === 'memory' ? 'a global load' : 'a barrier'), v, { dependency: 'gpu-s-d', memory: 'gpu-s-m', barrier: 'gpu-s-b' }[k]])];
  body.innerHTML = '<div class="pb-split"><section class="ic-box"><div class="ic-title"><h3>One compute unit running ' + esc(ev.k.name) + '</h3>' +
      '<label class="gpu-inline">Scheduler<select id="gpuPolicy">' + icOption('gto', 'Greedy then oldest', s.policy) + icOption('lrr', 'Round robin', s.policy) + '</select></label></div>' +
      '<p class="cpu-measured"><b>' + Math.round(run.utilization * 100) + '% of issue slots used</b> with ' + run.warps + ' warps · ' + gpuRate(run.gflops) + ' across ' + s.cus + ' CUs ' + cpuBasis('Measured', run.cycles + ' cycles, ' + Math.round(run.cycles / 4) + ' of warm-up').html + '</p>' +
      '<div class="gpu-share" role="img" aria-label="' + esc(share.map(([n, v]) => n + ' ' + Math.round(v * 100) + '%').join(', ')) + '">' + share.map(([n, v, c]) => v > 0.004 ? '<i class="' + c + '" style="width:' + (v * 100).toFixed(2) + '%" title="' + esc(n + ' ' + Math.round(v * 100) + '%') + '"></i>' : '').join('') + '</div>' +
      '<p class="gpu-key">' + share.map(([n, v, c]) => '<span><i class="' + c + '"></i>' + n + ' ' + Math.round(v * 100) + '%</span>').join('') + '</p>' +
      '<h4>200 cycles after warm-up' + (run.warps > 32 ? ', first 32 warps' : '') + '</h4>' + gpuSlot(W => gpuTimelineSvg(run.trace, W)) +
      '<p class="sch-limit-note">Every warp runs the same program, drawn from the kernel\'s instruction mix. Loads miss the L2 at the kernel\'s rate and queue for this CU\'s share of L2 and DRAM bandwidth. Bank conflicts, the instruction cache and caches other than the L2 are left out.</p></section>' +
    '<section class="ic-box"><h3>Latency hiding</h3><p>Issue slots used as resident warps grow. The estimate assumes warps wait independently; the measurement runs the scheduler.</p>' +
      gpuSlot(W => gpuLineSvg({ series: [{ points: est, cls: 'gpu-line-est' }, { points: sweep.map(p => ({ x: p.warps, y: p.utilization })), cls: 'gpu-line gpu-dots' }], xMax: s.maxWarps, xLabel: 'Resident warps per CU', yLabel: 'Issue slots used', marker: occ.activeWarps , W })) +
      '<p class="gpu-key"><span><i class="gpu-key-line"></i>Measured</span><span><i class="gpu-key-est-line"></i>Estimate</span><span><i class="gpu-key-mark"></i>This launch, ' + occ.activeWarps + ' warps</span></p></section></div>';
  ui('gpuPolicy').onchange = e => { s.policy = e.target.value; gpuSaveState(); renderGpu(); };
}
function gpuMemoryPage(body, s, ev) {
  const nd = ev.nd, ghz = s.targetMhz / 1000, k = ev.k, t = ev.traffic, pk = ev.pk;
  const eBit = (level, kb) => gpuSig(gpuBitPj(nd, level, kb), 2) + ' pJ';
  const rows = [
    ['Registers', icFmt(s.regKb) + ' KB × ' + s.cus, gpuSig(s.cus * s.lanes * 12 * ghz) + ' GB/s', '1 cycle', eBit('rf', s.regKb), gpuSig(ev.rfMm2, 2) + ' mm²'],
    ['Shared memory', icFmt(s.smemKb) + ' KB × ' + s.cus, gpuSig(s.cus * 128 * ghz) + ' GB/s', gpuLat.lds + ' cycles', eBit('smem', s.smemKb), gpuSig(ev.smemMm2, 2) + ' mm²'],
    ['L2', s.l2Kb >= 1024 ? icFmt(s.l2Kb / 1024) + ' MB' : icFmt(s.l2Kb) + ' KB', gpuSig(pk.l2) + ' GB/s', gpuLat.l2 + ' cycles', eBit('l2', s.l2Kb), gpuSig(ev.l2Mm2, 2) + ' mm²'],
    [ev.mem.name, s.channels + ' ' + ev.mem.unit + (s.channels === 1 ? '' : 's'), gpuSig(pk.dram) + ' GB/s (' + gpuSig(pk.dramEff) + ' usable)', Math.round(gpuLat.l2 + ev.mem.latencyNs * ghz) + ' cycles · ' + ev.mem.latencyNs + ' ns more', ev.mem.pjPerBit + ' pJ', gpuSig(ev.phyMm2, 2) + ' mm² PHY']
  ];
  const need = ev.usable / t.ai;
  body.innerHTML = '<section class="ic-box"><h3>Memory hierarchy</h3>' +
      icTable(['Level', 'Capacity', 'Bandwidth', 'Latency', 'Energy per bit', 'Area'], rows) +
      '<p class="sch-limit-note">Bandwidths are at ' + s.targetMhz + ' MHz: registers feed three operands per lane, shared memory 128 bytes and each L2 slice 64 bytes per CU per cycle. Energies are for ' + esc(nd.name) + ' and grow with the square root of each array\'s size; DRAM includes the device and its PHY.</p></section>' +
    '<section class="ic-box"><h3>' + esc(k.name) + '</h3>' +
      icTable(['Quantity', 'Value', 'Basis · notes'], [
        ['Working set held by the L2', k.wsKb ? Math.round(t.cover * 100) + '%' : 'streams, no reuse', cpuBasis('Estimate', k.wsKb ? gpuSig(k.wsKb / 1024, 2) + ' MB working set' : 'each byte is read once')],
        ['L2 hit rate', Math.round(t.hit * 100) + '%', cpuBasis('Estimate', 'share of L2 traffic that stays on chip')],
        ['L2 traffic per call', gpuSig(t.l2 / 2 ** 20) + ' MB', cpuBasis('Estimate', gpuSig(k.flop / t.l2, 2) + ' FLOP per L2 byte')],
        ['DRAM traffic per call', gpuSig(t.dram / 2 ** 20) + ' MB', cpuBasis('Estimate', gpuSig(t.ai, 2) + ' FLOP per DRAM byte')],
        ['DRAM bandwidth to run at peak', gpuSig(need) + ' GB/s', cpuBasis('Estimate', need > pk.dramEff ? gpuSig(need / pk.dramEff, 2) + '× what the memory delivers, so DRAM bound' : 'within the ' + gpuSig(pk.dramEff) + ' GB/s usable')],
        ['Average global load latency', Math.round(ev.lat.ldg) + ' cycles', cpuBasis('Estimate', 'L2 hits ' + gpuLat.l2 + ', misses ' + Math.round(gpuLat.l2 + ev.mem.latencyNs * ghz))],
        ['Loads in flight to cover it', gpuSig(pk.dramEff / s.cus / ghz * ev.lat.ldg / ev.mix.bytesPerLdg, 2) + ' per CU', cpuBasis('Estimate', ev.occ.activeWarps + ' warps keep about ' + gpuSig(ev.occ.activeWarps * ev.mlp, 2) + ' in flight')]
      ]) + '</section>';
}

// ---------- Design search ----------
// What the search may change, in the groups a designer decides together.
const gpuVaryGroups = {
  size: ['Compute units and lanes', ['cus', 'lanes']], clock: ['Clock and FMA stages', ['targetMhz', 'fmaDepth']], channels: ['Memory channels', ['channels']],
  mem: ['Memory type', ['mem']], l2: ['L2 size', ['l2Kb']], cu: ['Warps, registers and shared memory', ['maxWarps', 'regKb', 'smemKb']], matrix: ['Matrix units', ['matrix']]
};
let gpuVary = new Set(['size', 'clock', 'channels', 'l2', 'cu', 'matrix']);
let gpuFound = null, gpuFinding = null;   // the last search's result, and the one running
// Matrix units are only offered for the kernels that use them.
const gpuVaryShown = () => Object.keys(gpuVaryGroups).filter(g => g !== 'matrix' || gpuKernels[gpuState.kernel].matrix);
const gpuVaryFields = () => gpuVaryShown().filter(g => gpuVary.has(g)).flatMap(g => gpuVaryGroups[g][1]);
// A result stands for as long as the question is the same: the limits, the kernel and everything the search held.
const gpuSearchKey = s => { const free = gpuVaryFields(); return JSON.stringify([s.node, s.kernel, gpuLaunchOf(s), s.policy, s.limits, free, gpuSearchFields.filter(f => !free.includes(f)).map(f => s[f])]); };
const gpuFieldsOf = s => Object.fromEntries(gpuSearchFields.map(f => [f, s[f]]));
function gpuFind(s) {
  const run = gpuFinding = { key: gpuSearchKey(s), before: gpuFieldsOf(s), tried: 0 }, steps = gpuSearchRun(structuredClone(s), gpuVaryFields());
  const slice = () => {
    if (gpuFinding !== run) return;
    const until = performance.now() + 30;
    let x; do x = steps.next(); while (!x.done && performance.now() < until);
    if (!x.done) { run.tried = x.value; const p = ui('gpuFindStatus'); if (p) p.textContent = gpuFindText(run); setTimeout(slice); return; }
    gpuFinding = null; gpuFound = { ...x.value, key: run.key, before: run.before };
    if (state.tab === 'gpu' && gpuTask === 'search') renderGpu();
  };
  renderGpu(); setTimeout(slice);
}
const gpuFindText = run => 'Searching: ' + gpuInt(run.tried) + ' designs tried';
function gpuSearchPage(body, s, rows) {
  const goals = gpuGoalsFor(s.limits), why = !goals.length ? 'Set a throughput, power or area limit above to search for.' : !gpuVaryFields().length ? 'Choose at least one thing the search may change.' : '';
  const f = gpuFound, stale = f && f.key !== gpuSearchKey(s), same = d => gpuSearchFields.every(k => d[k] === s[k]);
  const kb = n => n >= 1024 ? icFmt(n / 1024) + ' MB' : icFmt(n) + ' KB';
  const row = (name, d, r, i) => {
    const out = [r.gflops < (s.limits.gflops ?? 0), r.powerW > (s.limits.powerW ?? Infinity), r.areaMm2 > (s.limits.areaMm2 ?? Infinity)];
    const val = (text, bad) => bad ? { html: '<span class="gpu-miss">' + esc(text) + ' · misses</span>' } : text;
    return [{ html: '<b>' + esc(name) + '</b>' }, { html: d.cus + ' CUs × ' + d.lanes + ' lanes<br><small class="u-mut">' + d.fmaDepth + ' FMA stages' + (d.matrix ? ', matrix units' : '') + '</small>' },
      val(d.targetMhz + ' MHz', d.targetMhz > r.fmaxMhz), { html: d.channels + ' × ' + gpuMems[d.mem].name + '<br><small class="u-mut">L2 ' + kb(d.l2Kb) + '</small>' },
      { html: d.maxWarps + ' warps<br><small class="u-mut">' + d.regKb + ' KB registers, ' + d.smemKb + ' KB shared</small>' },
      val(gpuRate(r.gflops), out[0]), val(gpuSig(r.powerW) + ' W', out[1]), val(gpuSig(r.areaMm2) + ' mm²', out[2]), gpuSig(r.gflopsPerW),
      { html: same(d) ? '<span class="u-mut">In use</span>' : '<button type="button" data-use="' + i + '" aria-label="Use: ' + esc(name) + '">Use</button>' }];
  };
  const list = [];
  if (f && !stale) {
    const b = { ...s, ...f.before }, ev = gpuResult(b), g = gpuMeasure(b).gflops;
    list.push(['Before the search', f.before, { ...ev, gflops: g }]);
    f.designs.forEach(d => list.push([d.goals.map((x, i) => i ? gpuSearchGoals[x].name.toLowerCase() : gpuSearchGoals[x].name).join(', '), gpuFieldsOf(d.state), d.result]));
    if (f.closest) list.push(['Closest design', gpuFieldsOf(f.closest.state), f.closest.result]);
  }
  body.innerHTML = gpuLimitsHtml(s, rows) + '<section class="ic-box" id="gpuSearch"><div class="ic-title"><h3>Design search</h3>' +
      (gpuFinding ? '<button type="button" id="gpuFind">Stop</button>' : '<button type="button" id="gpuFind" class="primary"' + (why ? ' disabled' : '') + '>Find designs</button>') + '</div>' +
    '<p>Looks for GPUs that meet the limits on ' + esc(gpuKernels[s.kernel].name) + '. The process, kernel, launch and scheduler stay as they are.</p>' +
    '<fieldset class="gpu-vary"' + (gpuFinding ? ' disabled' : '') + '><legend>May change</legend>' + gpuVaryShown().map(k =>
      '<label class="cpu-check"><input type="checkbox" id="gpuVary-' + k + '" data-vary="' + k + '"' + (gpuVary.has(k) ? ' checked' : '') + '>' + gpuVaryGroups[k][0] + '</label>').join('') + '</fieldset>' +
    '<p role="status" id="gpuFindStatus">' + esc(gpuFinding ? gpuFindText(gpuFinding) : why || (stale ? 'The limits or the fixed settings changed since the last search. Search again.' :
      !f ? '' : (f.closest ? 'No design found meets every limit. The closest one is below: relax a limit it misses, or let more change.' : 'Found designs that meet every limit.') +
        ' Tried ' + gpuInt(f.tried) + ' designs and simulated ' + gpuInt(f.simulated) + '.')) + '</p>' +
    (list.length && !gpuFinding ? icTable(['Design', 'Compute', 'Clock', 'Memory', 'Per CU', 'Throughput', 'Power', 'Area', 'GFLOP/s per W', ''], list.map((x, i) => row(...x, i))) +
      '<p class="sch-limit-note">Throughput is the warp scheduler simulation; power and area are estimates, and the clock keeps 5% below its fmax. The search is not exhaustive, so a slightly better design may exist.</p>' : '') + '</section>';
  gpuBindLimits(body, s);
  ui('gpuFind').onclick = () => { if (gpuFinding) { gpuFinding = null; renderGpu(); } else gpuFind(s); };
  body.querySelectorAll('[data-vary]').forEach(c => c.onchange = () => { if (c.checked) gpuVary.add(c.dataset.vary); else gpuVary.delete(c.dataset.vary); renderGpu(); });
  body.querySelectorAll('[data-use]').forEach(b => b.onclick = () => { Object.assign(s, list[+b.dataset.use][1]); gpuSaveState(); renderGpu(); });
}

// ---------- Review ----------
function gpuReviewKey(s) { const { meta, review, ...design } = gpuValidateState(s); return icHash(design); }
function gpuGates(s, rows = gpuLimitRows(s)) {
  const key = gpuReviewKey(s), items = [], ev = gpuEvaluate(s);
  const add = (group, id, text, ok, detail, task) => items.push({ group, id, text, ok: !!ok, detail: ok ? '' : detail, task });
  const unset = rows.filter(r => r.status === 'none').map(r => r.name.toLowerCase());
  add('Requirements', 'limits', 'Throughput, power and area limits set', !unset.length, 'No ' + cpuNameList(unset) + ' limit. Set ' + (unset.length === 1 ? 'it' : 'them') + ' on PPA & Roofline; an empty limit is not checked.', 'dashboard');
  const clock = rows[0];
  const synth = ev.clockSource === 'synthesized';
  add('Timing', 'clock', 'Clock meets its target in synthesis', synth && ev.timingPass,
    !ev.timingPass ? (synth ? 'Synthesized' : 'Estimated') + ' fmax ' + clock.valueText + ' misses the ' + s.targetMhz + ' MHz target. ' + clock.why + '. ' + clock.fix + '.' :
    'Estimated fmax ' + clock.valueText + ' for a ' + s.targetMhz + ' MHz target. ' + (gpuLaneSynth[s.node] ? 'The lane is synthesized on ' + gpuNodes[s.node].name + ', but the wider crossbar of a 64-lane CU is not; use 32 lanes to check it'
      : gpuNodes[s.node].name + ' has no cell library here, so the lane cannot be synthesized for it. Download the lane RTL from PPA & Roofline and check it in your own flow') + ', or accept this item with the result.', 'dashboard');
  add('Workload', 'launch', ev.k.name + ' launches on a CU', ev.occ.blocks > 0, ev.occ.why + '. Change the launch on Occupancy.', 'occupancy');
  for (const r of rows.slice(1)) if (r.status !== 'none')
    add('Throughput, power and area', r.id, r.name + ' within its limit', r.status !== 'fail', r.basis + ' ' + r.valueText + ' vs ' + r.limitText + '. ' + r.why + '. ' + r.fix + '.', r.id === 'gflops' && ev.bound !== 'DRAM bandwidth' ? 'warps' : 'dashboard');
  for (const it of items) {
    const note = s.review?.[it.id];
    it.state = it.ok ? 'met' : note?.key === key ? 'accepted' : 'open';
    if (!it.ok && note) { it.note = note.note; it.expired = note.key !== key; }
  }
  return items;
}
function gpuReviewMd(s, items) {
  const cell = x => String(x ?? '').replace(/\|/g, '/').replace(/[\r\n]+/g, ' ');
  return ['# GPU review: ' + cell(s.meta.name) + ' (' + cell(s.meta.rev) + ')', '',
    '- GPU: ' + gpuNodes[s.node].name + ' · ' + s.cus + ' CUs × ' + s.lanes + ' lanes · ' + s.targetMhz + ' MHz · ' + s.fmaDepth + '-stage FMA · ' + s.channels + ' × ' + gpuMems[s.mem].name + (s.matrix ? ' · matrix units' : ''),
    '- Kernel: ' + gpuKernels[s.kernel].name, '- Design fingerprint: ' + gpuReviewKey(s), '- Written: ' + new Date().toISOString(), '',
    '## Items', '', '| Group | Item | State | Detail or reason |', '|---|---|---|---|',
    ...items.map(i => '| ' + i.group + ' | ' + cell(i.text) + ' | ' + { met: 'Met', accepted: 'Accepted', open: 'OPEN' }[i.state] + ' | ' + cell(i.state === 'accepted' ? i.note + ' (' + String(s.review[i.id].at).slice(0, 10) + ')' : i.state === 'open' ? i.detail : '') + ' |'), '',
    '## Limits', '', '| Spec | Limit | Value | Basis |', '|---|---|---|---|',
    ...gpuLimitRows(s).map(r => '| ' + [r.name, r.limitText || 'none', r.valueText, r.basis + (r.note ? ' (' + r.note + ')' : '')].map(cell).join(' | ') + ' |'), '',
    gpuEvidence(s).says, ''].join('\n');
}
function gpuReview(body, s, rows) {
  const items = gpuGates(s, rows), count = k => items.filter(i => i.state === k).length, open = count('open');
  const groups = [...new Set(items.map(i => i.group))];
  body.innerHTML = '<section class="ic-box ic-review cpu-review"><div class="ic-title"><h3>Review</h3><button type="button" data-review-md>Review summary (.md) ↓</button></div>' +
    '<p role="status">' + (open ? '<b>' + open + ' open</b> · ' : '<b>Nothing open</b> · ') + count('accepted') + ' accepted with a reason · ' + count('met') + ' met</p>' +
    groups.map(g => '<h4>' + g + '</h4>' + gateListHtml(items.filter(i => i.group === g), i => i.id,
      i => '<button type="button" data-go>Fix →</button>' + (i.id === 'limits' ? '' : '<button type="button" data-accept>Accept…</button>'))).join('') +
    '<p class="sch-limit-note">' + esc(gpuEvidence(s).says) + ' Placement and sign-off happen in your own flow.</p></section>';
  const find = el => items.find(i => i.id === el.closest('[data-gate]').dataset.gate);
  const save = (id, value) => { s.review = { ...s.review }; if (value) s.review[id] = value; else delete s.review[id]; gpuSaveState(); renderGpu(); };
  body.querySelectorAll('[data-go]').forEach(b => b.onclick = () => {
    const i = find(b); gpuGo(i.task);
    if (i.id === 'limits') document.querySelector('#gpu-view [data-limit]:placeholder-shown')?.focus();
    else if (i.id === 'clock') ui('gpuMhz')?.focus();
    else if (i.id === 'launch') ui('gpuRegs')?.focus();
  });
  body.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => save(b.closest('[data-gate]').dataset.gate));
  body.querySelectorAll('[data-accept]').forEach(b => b.onclick = () => {
    const i = find(b);
    gateAcceptForm(b, i.text, note => save(i.id, { note, key: gpuReviewKey(s), at: new Date().toISOString() }));
  });
  body.querySelector('[data-review-md]').onclick = () => downloadText(s.meta.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-review.md', gpuReviewMd(s, items), 'text/markdown');
}

// ---------- Frame ----------
function renderGpu() {
  const v = ui('gpu-view'), s = gpuState;
  rememberTask('gpu', gpuTask);
  const was = v.contains(document.activeElement) ? document.activeElement : null;
  const refocus = was?.id ? '#' + CSS.escape(was.id) : was?.dataset.gputask ? '[data-gputask="' + was.dataset.gputask + '"]' : '';
  if (refocus) queueMicrotask(() => v.querySelector(refocus)?.focus({ preventScroll: true }));
  const ev = gpuResult(s), m = gpuMeasure(s), rows = gpuLimitRows(s, ev, m), open = gpuGates(s, rows).filter(i => i.state === 'open').length;
  v.innerHTML = '<div class="ic-title"><h2>GPU Workbench</h2>' + Object.entries({ tiny: 'Teaching GPU', edge: 'Edge GPU', mobile: 'Mobile GPU', server: 'Server GPU' })
      .map(([k, t]) => '<button type="button" data-gpu-preset="' + k + '">' + t + '</button>').join('') + '</div>' +
    '<nav class="ic-tabs" aria-label="GPU design views">' + Object.entries(gpuTasks).map(([k, t]) => '<button data-gputask="' + k + '" aria-pressed="' + (gpuTask === k) + '"' +
      (k === 'review' ? ' title="' + (open ? open + ' open ' + (open === 1 ? 'item' : 'items') : 'Nothing open') + '"' : '') + '>' + t.label +
      (k === 'review' ? '<span class="cpu-tab-mark"' + (open ? ' data-open' : '') + '>' + (open || '✓') + '</span>' : '') + '</button>').join('') + '</nav>' +
    gpuConfigBar(s) + '<div id="gpuBody"></div>' +
    '<p class="ic-source">Peak rates, the roofline, area and power are analytical estimates for architecture exploration; the warp scheduler is a cycle simulation of one compute unit. Verify with RTL simulation, synthesis and a performance model of your own design.</p>';
  v.querySelectorAll('[data-gpu-preset]').forEach(b => b.onclick = () => gpuPreset(b.dataset.gpuPreset));
  v.querySelectorAll('[data-gputask]').forEach(b => b.onclick = () => gpuGo(b.dataset.gputask));
  const nav = v.querySelector('.ic-tabs'), cur = nav.querySelector('[aria-pressed="true"]');
  nav.scrollLeft = cur.offsetLeft - nav.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2;
  gpuBindConfig(s);
  const body = ui('gpuBody');
  if (gpuTask === 'dashboard') gpuDashboard(body, s, ev, m, rows);
  else if (gpuTask === 'search') gpuSearchPage(body, s, rows);
  else if (gpuTask === 'kernels') gpuKernelsPage(body, s);
  else if (gpuTask === 'occupancy') gpuOccupancyPage(body, s, ev);
  else if (gpuTask === 'warps') gpuWarpsPage(body, s, ev);
  else if (gpuTask === 'memory') gpuMemoryPage(body, s, ev);
  else gpuReview(body, s, rows);
  gpuFillSlots(body);
  gpuSaveState();
}
