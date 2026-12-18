// GPU model checks: the process data matches the CPU's, occupancy follows the CUDA-style allocation rules, the warp
// scheduler never beats the hardware's limits, the estimate and the simulation agree, and bad input is refused.
'use strict';
const assert = require('node:assert/strict');
const { cpu } = require('./cpu-cli.cjs');
const { gpu, evaluateGpu, simulateGpuKernel } = require('./gpu-tools.cjs');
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
  const f = p => gpu.gpuEvaluate(gpu.gpuPresets[p]()).fmaxMhz;
  assert.ok(f('edge') > 900 && f('edge') < 1500 && f('mobile') > 1400 && f('mobile') < 2300, 'clocks');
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

console.log(n + ' GPU checks passed');
