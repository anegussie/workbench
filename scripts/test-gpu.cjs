// GPU model checks: the process data matches the CPU's, the clock is the saved lane synthesis, occupancy follows the
// CUDA-style allocation rules, the warp scheduler never beats the hardware's limits, the estimate and the simulation
// agree, and bad input is refused. Given a directory (node scripts/test-gpu.cjs DIR), it also runs the lane RTL at
// every FMA depth in Icarus and checks each result bit for bit against an exact FMA.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { cpu } = require('./cpu-cli.cjs');
const { gpu, evaluateGpu, simulateGpuKernel, optimizeGpu } = require('./gpu-tools.cjs');
let n = 0;
const check = (name, fn) => { fn(); n++; console.log('  ok', name); };

check('shared processes use the CPU workbench values', () => {
  for (const [k, g] of Object.entries(gpu.gpuNodes)) {
    if (!cpu.cpuNodes[k]) continue;
    for (const f of ['vdd', 'fo4Ps', 'flopPs', 'skewPs', 'kgePerMm2', 'sramMbPerMm2', 'cGateFf', 'leakNwPerGe']) assert.equal(g[f], cpu.cpuNodes[k][f], k + ' ' + f);
  }
});

check('occupancy: registers, shared memory, warps and block slots each limit', () => {
  const s = gpu.gpuDefaults();   // 32 warps, 128 KB registers (32768), 64 KB shared memory
  const o = (threads, regs, smem) => gpu.gpuOccupancy(s, { threads, regs, smem });
  let r = o(256, 64, 16384); assert.equal(r.blocks, 2); assert.equal(r.limiter, 'registers'); assert.equal(r.occupancy, 0.5);
  r = o(256, 32, 32768); assert.equal(r.blocks, 2); assert.equal(r.limiter, 'shared memory');
  r = o(256, 16, 0); assert.equal(r.blocks, 4); assert.equal(r.limiter, 'warps'); assert.equal(r.occupancy, 1);
  r = o(32, 16, 0); assert.equal(r.blocks, 16); assert.equal(r.limiter, 'block slots'); assert.equal(r.activeWarps, 16);
  r = o(1024, 64, 0); assert.equal(r.blocks, 0); assert.match(r.why, /./);
  r = o(256, 33, 0); assert.equal(r.regsPerWarp, 1280, 'registers round up to 256 per warp');
});

check('the occupancy step adds a block and names the change', () => {
  const s = gpu.gpuDefaults(), occ = gpu.gpuOccupancy(s), step = gpu.gpuOccupancyStep(s, occ);
  assert.ok(step && step.field === 'regs');
  const next = gpu.gpuOccupancy(s, { ...occ.launch, [step.field]: step.value });
  assert.equal(next.blocks, occ.blocks + 1);
});

check('every preset and kernel: simulation stays within issue, DRAM and L2 limits, and near the estimate', () => {
  for (const p of Object.keys(gpu.gpuPresets)) for (const k of Object.keys(gpu.gpuKernels)) {
    const s = { ...gpu.gpuPresets[p](), kernel: k }, ev = gpu.gpuEvaluate(s), m = gpu.gpuSimulate(s, { cycles: 4000 });
    if (!ev.occ.blocks) { assert.equal(m.warps, 0, p + ' ' + k + ' does not launch'); assert.equal(ev.gflops, 0); continue; }
    assert.ok(m.utilization <= 1 + 1e-9, p + ' ' + k + ' issue slots');
    assert.ok(m.gflops <= ev.usable * 1.001, p + ' ' + k + ' above peak');
    assert.ok(m.gflops <= ev.memGflops * 1.05, p + ' ' + k + ' above the DRAM limit: ' + m.gflops + ' > ' + ev.memGflops);
    assert.ok(m.gflops <= ev.l2Gflops * 1.05, p + ' ' + k + ' above the L2 limit');
    const ratio = m.gflops / ev.gflops;
    assert.ok(ratio > 0.6 && ratio < 1.5, p + ' ' + k + ' estimate and simulation disagree: ' + ratio.toFixed(2));
    assert.ok(ev.powerW > 0 && Number.isFinite(ev.powerW) && ev.areaMm2 > 0, p + ' ' + k + ' power and area');
  }
});

check('more resident warps never hide less latency', () => {
  const sweep = gpu.gpuWarpSweep({ ...gpu.gpuDefaults(), kernel: 'stencil' }, 2000);
  for (let i = 1; i < sweep.length; i++) assert.ok(sweep[i].utilization >= sweep[i - 1].utilization - 0.03, 'warps ' + sweep[i].warps);
});

check('energy efficiency is in the published range for each process', () => {
  const eff = p => gpu.gpuEvaluate(gpu.gpuPresets[p]()).gflopsPerW;
  assert.ok(eff('edge') > 30 && eff('edge') < 150, '28 nm SGEMM ' + eff('edge'));
  assert.ok(eff('mobile') > 100 && eff('mobile') < 400, '7 nm SGEMM ' + eff('mobile'));
});

check('a busy and an idle lane burn what its synthesized gates do', () => {
  const s = gpu.gpuDefaults();
  for (const l of require('./power-calibration.json').lanes) {
    const at = gflops => { const x = { ...s, node: l.node, fmaDepth: l.depth, kernel: 'sgemm' }, ev = gpu.gpuEvaluate(x); return gpu.gpuPowerAt(x, { ...ev, logicKge: x.cus * x.lanes * l.kge }, gflops * ev.usable); };
    const pj = w => w / (s.cus * s.lanes * s.targetMhz * 1e6) * 1e12, sum = r => r.registersPj + r.logicPj, full = at(1), idle = at(1e-9);
    const near = (got, want, what) => assert.ok(Math.abs(got / want - 1) < 0.08, l.node + ' ' + l.depth + ' ' + what + ': ' + got.toFixed(1) + ' pJ, gates ' + want);
    near(pj(idle.power.clock), sum(l.runs.idle), 'idle'); near(pj(full.power.clock + full.power.logic - idle.power.logic), sum(l.runs.busy), 'busy');
  }
});
check('the clock is the saved lane synthesis, and every example GPU meets its target', () => {
  const saved = require('./gpu-calibration.json').lanes;
  assert.equal(saved.length, Object.keys(gpu.gpuLaneSynth).length * gpu.gpuFmaDepths.length, 'every process and depth synthesized');
  for (const l of saved) assert.deepEqual({ ...gpu.gpuLaneSynth[l.node][l.depth] }, { periodNs: l.periodNs, stageFo4: l.stageFo4, laneKge: l.laneKge }, l.node + ' ' + l.depth);
  for (const node of Object.keys(gpu.gpuLaneSynth)) for (const fmaDepth of gpu.gpuFmaDepths) {
    const s = { ...gpu.gpuDefaults(), node, fmaDepth }, ev = gpu.gpuEvaluate(s);
    assert.equal(ev.periodPs, gpu.gpuLaneSynth[node][fmaDepth].periodNs * 1000);
    assert.equal(ev.clockSource, 'synthesized'); assert.equal(gpu.gpuEvidence(s).source, 'synthesized');
    assert.equal(evaluateGpu(s).clock.source, 'synthesis before placement');
    const wide = { ...s, lanes: 64 };
    assert.ok(gpu.gpuEvaluate(wide).fmaxMhz < ev.fmaxMhz && gpu.gpuEvidence(wide).source === 'estimate', 'a 64-lane crossbar is estimated');
  }
  // A deeper FMA clocks faster everywhere and costs two more cycles of FMA latency.
  for (const node of Object.keys(gpu.gpuNodes)) {
    const at = fmaDepth => gpu.gpuEvaluate({ ...gpu.gpuDefaults(), node, fmaDepth });
    assert.ok(at(6).fmaxMhz > at(4).fmaxMhz && at(6).lat.fma === 6 && at(4).lat.fma === 4, node);
  }
  assert.equal(gpu.gpuEvidence({ ...gpu.gpuDefaults(), node: 'n7' }).source, 'estimate');
  for (const p of Object.keys(gpu.gpuPresets)) assert.ok(gpu.gpuEvaluate(gpu.gpuPresets[p]()).timingPass, p);
});

check('validation refuses bad state and the tools refuse bad arguments', () => {
  const bad = [{ lanes: 12 }, { cus: 0 }, { node: 'n3' }, { mem: 'x' }, { channels: 99 }, { kernel: 'fft' }, { matrix: 1 }, { policy: 'rr' },
    { launch: { sgemm: { threads: 48, regs: 32, smem: 0 } } }, { limits: { gflops: -1 } }, { limits: { speed: 1 } }];
  for (const b of bad) assert.throws(() => gpu.gpuValidateState({ ...gpu.gpuDefaults(), ...b }), /Invalid GPU/, JSON.stringify(b));
  assert.throws(() => evaluateGpu({ preset: 'huge' }), /Unknown preset/);
  assert.throws(() => simulateGpuKernel({ warps: 999 }), /warps/);
  assert.throws(() => simulateGpuKernel({ cycles: 10 }), /cycles/);
});

check('tool results carry limits and the measured throughput', () => {
  const e = evaluateGpu({ preset: 'edge', limits: { gflops: 1000, areaMm2: 50 } });
  assert.equal(e.limits.gflops.meets, false); assert.equal(e.limits.areaMm2.meets, true);
  assert.ok(e.kernel.measuredGflops > 0 && e.otherKernels.length === Object.keys(gpu.gpuKernels).length - 1);
  const sim = simulateGpuKernel({ kernel: 'saxpy', sweep: true });
  assert.ok(sim.simulated && sim.run.idleSlots.waitingOnMemory > 0.5 && sim.latencyHiding.length > 3);
});

check('power is at the measured throughput, and equals the estimate when the two agree', () => {
  for (const p of Object.keys(gpu.gpuPresets)) {
    const s = gpu.gpuPresets[p](), ev = gpu.gpuEvaluate(s), m = gpu.gpuMeasure(s), at = gpu.gpuResult(s);
    assert.equal(Math.sign(at.powerW - ev.powerW), Math.sign(Math.min(m.gflops, ev.usable) - ev.gflops), p);
    assert.ok(Math.abs(at.gflopsPerW * at.powerW / m.gflops - 1) < 1e-9, p);
  }
});

check('the design search matches an exhaustive one, keeps what is held, and names what cannot be met', () => {
  const limits = { gflops: 250, powerW: 8, areaMm2: 30 }, s = { ...gpu.gpuDefaults(), limits };
  const steps = gpu.gpuSearchSteps, better = gpu.gpuSearchGoals;
  const result = x => { const ev = gpu.gpuResult(x), m = gpu.gpuSimulate(x); return { gflops: m.gflops, powerW: ev.powerW, areaMm2: ev.areaMm2, gflopsPerW: m.gflops / ev.powerW, ok: ev.timingPass }; };
  const meets = r => r.ok && r.gflops >= limits.gflops && r.powerW <= limits.powerW && r.areaMm2 <= limits.areaMm2;
  const spaces = { 'cus,targetMhz': steps.cus.flatMap(cus => steps.targetMhz.map(share => ({ cus, targetMhz: Math.floor(gpu.gpuEvaluate(s).fmaxMhz / 1.05 * share / 10) * 10 }))),
    'cus,channels': steps.cus.flatMap(cus => [1, 2, 3, 4, 5, 6].map(channels => ({ cus, channels }))) };
  for (const [vary, space] of Object.entries(spaces)) {
    const all = space.map(x => result({ ...s, ...x })).filter(meets), found = gpu.gpuSearch(s, vary.split(','));
    assert.equal(found.closest, null); assert.ok(all.length > 3);
    for (const d of found.designs) {
      for (const f of gpu.gpuSearchFields) if (!vary.split(',').includes(f)) assert.equal(d.state[f], s[f], 'held ' + f);
      const r = result(d.state); assert.ok(meets(r), vary);
      for (const k of ['gflops', 'powerW', 'areaMm2', 'gflopsPerW']) assert.ok(Math.abs(r[k] - d.result[k]) < 1e-9, 'reported ' + k);
      for (const g of d.goals) assert.ok(all.every(x => better[g].better(x, r) <= Math.abs(r[g]) * 0.01), vary + ' ' + g + ' within 1% of the best of ' + all.length);
    }
    assert.equal(found.designs.flatMap(d => d.goals).length, 4);
  }
  const no = optimizeGpu({ limits: { gflops: 1000, powerW: 2 } });
  assert.ok(!no.meets && !no.designs.length && no.closest.misses.length);
  const t = optimizeGpu({ node: 'sky130', lanes: 16, channels: 1, limits: { gflops: 5, areaMm2: 25 } });
  assert.ok(t.meets && t.designs.every(d => d.design.lanes === 16 && d.design.channels === 1 && d.design.mem === 'lpddr5' && d.areaMm2 <= 25 && d.measuredGflops >= 5 && d.clock.fmaxMhz >= 1.05 * d.clock.targetMhz));
  const again = evaluateGpu(t.designs[0].design);
  assert.equal(again.kernel.measuredGflops, t.designs[0].measuredGflops); assert.equal(again.power.totalW, t.designs[0].powerW);
  assert.throws(() => optimizeGpu({}), /Set a throughput, power or area limit/);
});

// An exact FP32 fused multiply-add: denormals flushed to zero, one rounding to nearest even, the canonical NaN.
function fmaRef(a, b, c) {
  const dec = x => ({ s: x >>> 31, e: (x >>> 23) & 255, f: x & 0x7fffff });
  const A = dec(a), B = dec(b), C = dec(c), sp = A.s ^ B.s;
  const isNan = d => d.e === 255 && d.f !== 0, isInf = d => d.e === 255 && d.f === 0, isZero = d => d.e === 0;
  if (isNan(A) || isNan(B) || isNan(C) || (isInf(A) && isZero(B)) || (isInf(B) && isZero(A)) || ((isInf(A) || isInf(B)) && isInf(C) && sp !== C.s)) return 0x7fc00000;
  if (isInf(A) || isInf(B)) return ((sp << 31) | 0x7f800000) >>> 0;
  if (isInf(C)) return ((C.s << 31) | 0x7f800000) >>> 0;
  const terms = [];
  if (!isZero(A) && !isZero(B)) terms.push({ s: sp, m: BigInt((1 << 23) | A.f) * BigInt((1 << 23) | B.f), e: A.e + B.e - 300 });
  if (!isZero(C)) terms.push({ s: C.s, m: BigInt((1 << 23) | C.f), e: C.e - 150 });
  if (!terms.length) return ((sp & C.s) << 31) >>> 0;
  const emin = Math.min(...terms.map(x => x.e));
  let N = 0n;
  for (const x of terms) N += (x.s ? -1n : 1n) * (x.m << BigInt(x.e - emin));
  if (N === 0n) return 0;
  const s = N < 0n ? 1 : 0; if (s) N = -N;
  const L = N.toString(2).length;
  let q, e = L - 1 + emin + 127;
  if (L > 24) {
    const sh = BigInt(L - 24), rem = N & ((1n << sh) - 1n), half = 1n << (sh - 1n);
    q = N >> sh;
    if (rem > half || (rem === half && (q & 1n))) q += 1n;
    if (q === 1n << 24n) { q >>= 1n; e++; }
  } else q = N << BigInt(24 - L);
  if (e >= 255) return ((s << 31) | 0x7f800000) >>> 0;
  if (e <= 0) return (s << 31) >>> 0;
  return ((s << 31) | (e << 23) | Number(q & 0x7fffffn)) >>> 0;
}

// Operands that reach every path: any bits, products near overflow and underflow, cancellation to a few bits or
// zero, the special values, addends far above and below the product, and small integers.
function fmaVectors(count) {
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32, u32 = () => (rnd() * 2 ** 32) >>> 0;
  const bits = x => { const d = new DataView(new ArrayBuffer(4)); d.setFloat32(0, x); return d.getUint32(0); };
  const near = e => ((u32() & 0x807fffff) | ((Math.max(0, Math.min(255, e)) & 255) << 23)) >>> 0;
  const special = [0, 0x80000000, 0x7f800000, 0xff800000, 0x7fc00000, 0x7f800001, 0x00000001, 0x007fffff, 0x00800000, 0x7f7fffff, 0x3f800000, 0xbf800000];
  const pick = () => special[rnd() * special.length | 0], out = [];
  for (let i = 0; i < count; i++) {
    let a, b, c;
    switch (i % 8) {
      case 0: a = u32(); b = u32(); c = u32(); break;
      case 1: { const e = 100 + (rnd() * 56 | 0); a = near(e); b = near(254 - e + (rnd() * 6 | 0) - 3); c = near(127 + (rnd() * 60 | 0) - 30); break; }
      case 2: a = near(117 + (rnd() * 20 | 0)); b = near(117 + (rnd() * 20 | 0)); c = (((fmaRef(a, b, 0) ^ 0x80000000) >>> 0) + (rnd() * 5 | 0) - 2) >>> 0; break;
      case 3: a = pick(); b = rnd() < 0.5 ? pick() : u32(); c = rnd() < 0.5 ? pick() : u32(); break;
      case 4: a = near(1 + (rnd() * 80 | 0)); b = near(1 + (rnd() * 80 | 0)); c = near(rnd() * 40 | 0); break;
      case 5: a = near(200 + (rnd() * 54 | 0)); b = near(150 + (rnd() * 60 | 0)); c = u32(); break;
      case 6: { const e = 107 + (rnd() * 40 | 0); a = near(e); b = near(127); c = near(e + (rnd() * 60 | 0) - 30); break; }
      default: a = bits((rnd() - 0.5) * 64); b = bits((rnd() - 0.5) * 64); c = bits((rnd() - 0.5) * 4096);
    }
    out.push([a, b, c, fmaRef(a, b, c)]);
  }
  return out;
}

const rtlDir = process.argv[2];
if (rtlDir) check('the lane RTL computes the exact FMA at every depth (Icarus)', () => {
  const rtl = vm.runInNewContext(['gpu.js', 'gpurtl.js'].map(f => fs.readFileSync(path.join(__dirname, '..', 'workbench', f), 'utf8')).join('\n') + '\n({gpuLaneRtl, gpuFmaDepths})');
  const cwd = path.resolve(rtlDir), vec = fmaVectors(16000), hex = x => x.toString(16).padStart(8, '0');
  fs.writeFileSync(path.join(cwd, 'gpu_vec.hex'), vec.map(v => hex(v[0]) + hex(v[1]) + hex(v[2])).join('\n') + '\n');
  for (const depth of rtl.gpuFmaDepths) {
    const lat = depth + 2;
    // Banks 0-2 carry a, b and c; the selects stay put, so one result comes out each cycle, depth + 2 cycles later.
    fs.writeFileSync(path.join(cwd, 'gpu_lane_tb.sv'), `module tb;
  logic clk = 0; always #1 clk = ~clk;
  logic [95:0] mem [0:${vec.length - 1}];
  logic [31:0] bank0, bank1, bank2, bank3 = 0; logic [2:0] sel_a = 0, sel_b = 1, sel_c = 2; wire [31:0] result;
  gpu_lane dut(.*);
  integer i;
  initial begin
    $readmemh("gpu_vec.hex", mem);
    for (i = 0; i < ${vec.length + lat}; i = i + 1) begin
      {bank0, bank1, bank2} = i < ${vec.length} ? mem[i] : 96'd0;
      @(posedge clk); #0.1;
      if (i >= ${lat}) $display("%h", result);
    end
    $finish;
  end
endmodule
`);
    fs.writeFileSync(path.join(cwd, 'gpu_lane.sv'), rtl.gpuLaneRtl(depth));
    const log = execFileSync('iverilog', ['-g2012', '-o', 'gpu_lane.vvp', 'gpu_lane.sv', 'gpu_lane_tb.sv'], { cwd, encoding: 'utf8', stdio: 'pipe' });
    assert.equal(log, '', 'compiles without warnings');
    const got = execFileSync('vvp', ['-n', 'gpu_lane.vvp'], { cwd, encoding: 'utf8', maxBuffer: 1 << 26 }).trim().split('\n').filter(l => /^[0-9a-f]{8}$/.test(l));
    assert.equal(got.length, vec.length, depth + '-stage FMA results');
    vec.forEach((v, i) => assert.equal(got[i], hex(v[3]), `${depth}-stage FMA: ${hex(v[0])} * ${hex(v[1])} + ${hex(v[2])}`));
  }
});

console.log(n + ' GPU checks passed' + (rtlDir ? ', the lane RTL bit for bit at FMA depths ' + gpu.gpuFmaDepths.join(' and ') : ''));
