// GPU workbench model: an array of SIMT compute units (CUs) with registers, shared memory, an L2 and DRAM.
// It answers the early questions of a GPU design: peak and delivered throughput on real kernel shapes, how many
// warps a launch keeps resident and whether they hide latency, and the area, power and clock that buys.
// On SKY130 and GF180 the clock is the synthesized lane (gpurtl.js, before placement); everything else is an estimate
// from the process profile, except the warp scheduler, which is a cycle simulation of one CU. Nothing here touches
// the page, so the AI tools load this file in Node unchanged.

// Process profiles. The four shared with the CPU workbench keep its numbers (a test checks they match);
// 7 nm is a generic FinFET profile for the larger GPUs.
const gpuNodes = {
  sky130: { name: 'SKY130 (130 nm)', vdd: 1.8, fo4Ps: 73.5, flopPs: 413, skewPs: 120, kgePerMm2: 266, sramMbPerMm2: 1.6, cGateFf: 1.8, leakNwPerGe: 0.12,
    synthesized: 'sky130_fd_sc_hd, typical corner, 1.8 V, 25 °C' },
  gf180:  { name: 'GF180MCU (180 nm)', vdd: 3.3, fo4Ps: 147.5, flopPs: 1620, skewPs: 160, kgePerMm2: 91, sramMbPerMm2: 0.75, cGateFf: 3.2, leakNwPerGe: 0.08,
    synthesized: 'gf180mcu_fd_sc_mcu7t5v0, typical corner, 3.3 V, 25 °C' },
  n65:    { name: '65 nm LP (generic)', vdd: 1.2, fo4Ps: 28, flopPs: 110, skewPs: 65, kgePerMm2: 520, sramMbPerMm2: 6.0, cGateFf: 0.75, leakNwPerGe: 0.65 },
  n28:    { name: '28 nm HPC (generic)', vdd: 0.9, fo4Ps: 13, flopPs: 58, skewPs: 35, kgePerMm2: 2400, sramMbPerMm2: 26.0, cGateFf: 0.34, leakNwPerGe: 2.8 },
  n7:     { name: '7 nm FinFET (generic)', vdd: 0.75, fo4Ps: 9, flopPs: 28, skewPs: 18, kgePerMm2: 16000, sramMbPerMm2: 30.0, cGateFf: 0.12, leakNwPerGe: 4.5 }
};
// DRAM per channel (per stack for HBM): peak GB/s, energy per bit moved (device and interface), PHY area in mm²
// (I/O-bound, so it hardly shrinks with the process) and idle latency.
const gpuMems = {
  lpddr4x: { name: 'LPDDR4X', unit: 'x32 channel', gbps: 17.1, pjPerBit: 4.5, phyMm2: 1.1, latencyNs: 120, max: 16 },
  lpddr5:  { name: 'LPDDR5', unit: 'x32 channel', gbps: 25.6, pjPerBit: 3.6, phyMm2: 1.3, latencyNs: 115, max: 16 },
  gddr6:   { name: 'GDDR6', unit: 'x32 channel', gbps: 64, pjPerBit: 7.5, phyMm2: 2.2, latencyNs: 105, max: 16 },
  hbm3:    { name: 'HBM3', unit: 'stack', gbps: 819, pjPerBit: 3.9, phyMm2: 11, latencyNs: 110, max: 8 }
};
const gpuWarp = 32;
// The synthesized lane (gpurtl.js: operand collector and FP32 FMA) at each FMA depth: the shortest period that closes,
// the deepest stage in units of fo4Ps after the flop and skew, and the area in NAND2 equivalents. Yosys + OpenSTA at the
// typical corner, before placement, copied from scripts/gpu-calibration.json (scripts/gpu-calibrate.cjs), which
// test-gpu checks this against. Other processes take the SKY130 depth: the GF180 7-track cells map the multiplier deeper.
const gpuFmaDepths = [4, 6];
const gpuLaneSynth = {
  sky130: { 4: { periodNs: 8.225, stageFo4: 104.7, laneKge: 14.1 }, 6: { periodNs: 6.654, stageFo4: 83.3, laneKge: 15.3 } },
  gf180: { 4: { periodNs: 24.533, stageFo4: 154.3, laneKge: 15.5 }, 6: { periodNs: 20.041, stageFo4: 123.8, laneKge: 16.9 } }
};
// Logic per lane beside the synthesized FMA lane (integer ALU, load/store address), per CU (schedulers, load/store,
// special functions, instruction cache, crossbar), per matrix unit set (4 units of 64 FP16 FMAs) and per memory
// channel, in kGE. A 64-lane CU's wider crossbar adds depth to the operand stage.
const gpuGe = { laneOther: 6, cu: 250, matrix: 640, channel: 120, top: 400 };
const gpuWideFo4 = 4;
// Registers in the synthesized lane, and in the other logic at about the same density. Fitted to lane netlists that ran
// random operands (scripts/power-calibrate.cjs, checked by test-gpu): a register burns the C·V² of 10.3 gates every cycle,
// busy or not, since the RTL has no clock gating, and a busy lane switches 0.68 of its gates.
const gpuLaneFlops = { 4: 662, 6: 888 }, gpuFlopsPerKge = 45, gpuFlopGates = 10.3, gpuBusySwitch = 0.68;
// Latencies in core cycles; an FMA takes as many cycles as its pipeline has stages.
const gpuLat = { fma: 4, alu: 4, sfu: 20, lds: 28, l2: 200 };
const gpuLatOf = s => ({ ...gpuLat, fma: s.fmaDepth });
// Access energy per bit in units of one gate's C·V², at a reference size: at 28 nm about 0.12 pJ for a 128 KB
// register file, 0.3 pJ for 64 KB of shared memory and 1.5 pJ for a 1 MB L2 with its wires (Horowitz, ISSCC 2014,
// scaled from 45 nm). Larger arrays have longer wires, so the energy grows with the square root of the size.
const gpuSramE = { rf: [450, 128], smem: [1100, 64], l2: [5500, 1024] };
function gpuBitPj(nd, level, kb) { const [mult, ref] = gpuSramE[level]; return mult * Math.sqrt(kb / ref) * nd.cGateFf * nd.vdd ** 2 / 1000; }

// Kernel shapes. flop and DRAM bytes are per call; "l2Bytes" is the traffic the L2 sees, of which "bytes" reach
// DRAM when the L2 holds the working set (wsKb), and all of it when it holds none. mix is the instruction mix of the
// inner loop without global loads, which follow from the bytes. dep is how many instructions later a result is used.
const gpuKernels = {
  sgemm:  { name: 'SGEMM 2048³ FP32', fp: 32, flop: 2 * 2048 ** 3, bytes: 3 * 2048 * 2048 * 4, l2Bytes: 2 * 2048 ** 3 * 4 / 64, wsKb: 2048, coalesce: 1,
    mix: { fma: 0.82, lds: 0.12, alu: 0.05, bar: 0.01 }, dep: { fma: 6, lds: 3 }, launch: { threads: 256, regs: 64, smem: 16384 },
    note: '64 × 64 output tiles staged through shared memory' },
  hgemm:  { name: 'HGEMM 4096³ FP16', fp: 16, matrix: true, flop: 2 * 4096 ** 3, bytes: 3 * 4096 * 4096 * 2, l2Bytes: 2 * 4096 ** 3 * 2 / 128, wsKb: 8192, coalesce: 1,
    mix: { fma: 0.84, lds: 0.11, alu: 0.04, bar: 0.01 }, dep: { fma: 6, lds: 3 }, launch: { threads: 256, regs: 96, smem: 32768 },
    note: '128 × 128 tiles; uses the matrix units when the CUs have them' },
  conv:   { name: 'Conv 3×3, 56×56×64, batch 8', fp: 16, matrix: true, flop: 2 * 8 * 56 * 56 * 64 * 576, bytes: 2 * 8 * 56 * 56 * 64 * 2 + 576 * 64 * 2, l2Bytes: 9 * 8 * 56 * 56 * 64 * 2, wsKb: 1536, coalesce: 0.9,
    mix: { fma: 0.78, lds: 0.15, alu: 0.06, bar: 0.01 }, dep: { fma: 5, lds: 3 }, launch: { threads: 128, regs: 80, smem: 24576 },
    note: 'implicit GEMM over the 3 × 3 window' },
  stencil:{ name: 'Stencil 5-point 4096² FP32', fp: 32, flop: 6 * 4096 * 4096, bytes: 8 * 4096 * 4096, l2Bytes: 8 * 4096 * 4096 * 1.6, wsKb: 512, coalesce: 1,
    mix: { fma: 0.30, lds: 0.40, alu: 0.28, bar: 0.02 }, dep: { fma: 4, lds: 3, alu: 3 }, launch: { threads: 256, regs: 32, smem: 5184 },
    note: '32 × 8 tiles with a one-cell halo in shared memory' },
  reduce: { name: 'Sum of 64 M floats', fp: 32, flopPerOp: 1, flop: 64 * 2 ** 20, bytes: 4 * 64 * 2 ** 20, l2Bytes: 4 * 64 * 2 ** 20, wsKb: 0, coalesce: 1,
    mix: { fma: 0.45, alu: 0.45, lds: 0.08, bar: 0.02 }, dep: { fma: 4, alu: 4, lds: 2 }, launch: { threads: 512, regs: 24, smem: 2048 },
    note: 'grid-stride loop, then a tree in shared memory' },
  spmv:   { name: 'SpMV CSR, 1 M rows × 16', fp: 32, flop: 2 * 16 * 2 ** 20, bytes: 16 * 2 ** 20 * 8 + 2 ** 20 * 8, l2Bytes: 16 * 2 ** 20 * 12, wsKb: 4096, coalesce: 0.35,
    mix: { fma: 0.30, alu: 0.70 }, dep: { fma: 2, alu: 3 }, launch: { threads: 128, regs: 32, smem: 0 },
    note: 'one row per thread; the x gathers are scattered' },
  saxpy:  { name: 'SAXPY 64 M FP32', fp: 32, flop: 2 * 64 * 2 ** 20, bytes: 12 * 64 * 2 ** 20, l2Bytes: 12 * 64 * 2 ** 20, wsKb: 0, coalesce: 1,
    mix: { fma: 0.5, alu: 0.5 }, dep: { fma: 3, alu: 4 }, launch: { threads: 256, regs: 16, smem: 0 },
    note: 'two loads and a store per FMA' }
};

function gpuDefaults() {
  return { version: 1, meta: { name: 'Edge GPU', rev: 'Rev A' }, node: 'n28', cus: 8, lanes: 32, maxWarps: 32, regKb: 128, smemKb: 64, l2Kb: 1024,
    mem: 'lpddr5', channels: 4, targetMhz: 600, fmaDepth: 4, matrix: false, kernel: 'sgemm', launch: {}, policy: 'gto',
    limits: { gflops: null, powerW: null, areaMm2: null }, review: {} };
}
const gpuPresets = {
  tiny:   () => ({ ...gpuDefaults(), meta: { name: 'Teaching GPU', rev: 'Rev A' }, node: 'sky130', cus: 2, lanes: 16, maxWarps: 16, regKb: 64, smemKb: 16, l2Kb: 128, mem: 'lpddr4x', channels: 1, targetMhz: 100 }),
  edge:   () => gpuDefaults(),
  mobile: () => ({ ...gpuDefaults(), meta: { name: 'Mobile GPU', rev: 'Rev A' }, node: 'n7', cus: 16, lanes: 32, maxWarps: 48, regKb: 256, smemKb: 96, l2Kb: 4096, channels: 8, targetMhz: 1200, fmaDepth: 6, matrix: true }),
  server: () => ({ ...gpuDefaults(), meta: { name: 'Server GPU', rev: 'Rev A' }, node: 'n7', cus: 96, lanes: 64, maxWarps: 64, regKb: 256, smemKb: 192, l2Kb: 40960, mem: 'hbm3', channels: 5, targetMhz: 1100, fmaDepth: 6, matrix: true, kernel: 'hgemm' })
};
// Fields with their allowed range: [min, max, integer].
const gpuRanges = { cus: [1, 256, 1], lanes: [8, 64, 1], maxWarps: [4, 64, 1], regKb: [8, 512, 1], smemKb: [0, 256, 1], l2Kb: [0, 131072, 1], channels: [1, 16, 1], targetMhz: [1, 4000, 0] };
const gpuLaneChoices = [8, 16, 32, 64];
const gpuStateKey = 'pt.gpu.state.v1';

function gpuValidateState(raw) {
  const base = gpuDefaults();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid GPU configuration.');
  const s = { ...base, ...raw };
  if (!Object.hasOwn(gpuNodes, s.node)) throw Error('Invalid GPU process ' + s.node + ': use ' + Object.keys(gpuNodes).join(', ') + '.');
  if (!Object.hasOwn(gpuMems, s.mem)) throw Error('Invalid GPU memory ' + s.mem + ': use ' + Object.keys(gpuMems).join(', ') + '.');
  if (!Object.hasOwn(gpuKernels, s.kernel)) throw Error('Invalid GPU kernel ' + s.kernel + ': use ' + Object.keys(gpuKernels).join(', ') + '.');
  if (!['gto', 'lrr'].includes(s.policy)) throw Error('Invalid GPU scheduler policy: use gto or lrr.');
  if (typeof s.matrix !== 'boolean') throw Error('Invalid GPU matrix setting: use true or false.');
  if (!gpuFmaDepths.includes(s.fmaDepth)) throw Error('Invalid GPU FMA depth: use ' + gpuFmaDepths.join(' or ') + ' stages.');
  for (const [k, [lo, hi, int]] of Object.entries(gpuRanges))
    if (!Number.isFinite(s[k]) || s[k] < lo || s[k] > hi || (int && !Number.isInteger(s[k]))) throw Error('Invalid GPU ' + k + ': use ' + (int ? 'a whole number ' : '') + 'from ' + lo + ' to ' + hi + '.');
  if (!gpuLaneChoices.includes(s.lanes)) throw Error('Invalid GPU lanes: use ' + gpuLaneChoices.join(', ') + '.');
  if (s.channels > gpuMems[s.mem].max) throw Error('Invalid GPU channels: ' + gpuMems[s.mem].name + ' allows up to ' + gpuMems[s.mem].max + '.');
  if (!s.launch || typeof s.launch !== 'object' || Array.isArray(s.launch)) throw Error('Invalid GPU launch settings.');
  for (const [k, l] of Object.entries(s.launch)) {
    if (!Object.hasOwn(gpuKernels, k) || !l || typeof l !== 'object') throw Error('Invalid GPU launch for ' + k + '.');
    const { threads, regs, smem } = l;
    if (!Number.isInteger(threads) || threads < 32 || threads > 1024 || threads % 32 || !Number.isInteger(regs) || regs < 16 || regs > 255 ||
      !Number.isInteger(smem) || smem < 0 || smem > 262144 || Object.keys(l).some(x => !['threads', 'regs', 'smem'].includes(x)))
      throw Error('Invalid GPU launch for ' + k + ': threads a multiple of 32 up to 1024, 16 to 255 registers, shared memory in bytes.');
  }
  if (!s.limits || typeof s.limits !== 'object' || Array.isArray(s.limits)) throw Error('Invalid GPU limits.');
  s.limits = { ...base.limits, ...s.limits };
  for (const [k, v] of Object.entries(s.limits))
    if (!Object.hasOwn(base.limits, k) || v !== null && !(Number.isFinite(v) && v > 0)) throw Error('Invalid GPU limit ' + k + ': use a positive number or null.');
  if (!s.review || typeof s.review !== 'object' || Array.isArray(s.review) ||
    Object.values(s.review).some(n => !n || typeof n.note !== 'string' || typeof n.key !== 'string')) throw Error('Invalid GPU review notes.');
  if (!s.meta || typeof s.meta.name !== 'string' || typeof s.meta.rev !== 'string') throw Error('Invalid GPU name or revision.');
  return Object.fromEntries(Object.keys(base).map(k => [k, s[k]]));
}

function gpuLaunchOf(s, key = s.kernel) { return { ...gpuKernels[key].launch, ...s.launch?.[key] }; }

// Resident blocks per CU and what limits them. Registers are allocated per warp in steps of 256, shared memory per
// block in steps of 256 bytes, and a CU holds at most 16 blocks.
function gpuOccupancy(s, launch = gpuLaunchOf(s)) {
  const warpsPerBlock = Math.ceil(launch.threads / gpuWarp);
  const regsPerWarp = Math.ceil(launch.regs * gpuWarp / 256) * 256, regFile = s.regKb * 1024 / 4;
  const smemPerBlock = Math.ceil(launch.smem / 256) * 256, smemCu = s.smemKb * 1024;
  const by = {
    warps: Math.floor(s.maxWarps / warpsPerBlock),
    registers: Math.floor(Math.floor(regFile / regsPerWarp) / warpsPerBlock),
    'shared memory': smemPerBlock ? Math.floor(smemCu / smemPerBlock) : Infinity,
    'block slots': 16
  };
  const blocks = Math.min(...Object.values(by)), limiter = Object.keys(by).find(k => by[k] === blocks);
  const activeWarps = blocks * warpsPerBlock;
  const why = blocks ? '' : limiter === 'warps' ? 'A block of ' + launch.threads + ' threads needs ' + warpsPerBlock + ' warps; a CU holds ' + s.maxWarps :
    limiter === 'registers' ? 'A block needs ' + regsPerWarp * warpsPerBlock + ' registers; the register file holds ' + regFile :
    'A block needs ' + smemPerBlock + ' bytes of shared memory; a CU has ' + smemCu;
  return { launch, warpsPerBlock, regsPerWarp, regFile, smemPerBlock, by, blocks, limiter, activeWarps, occupancy: activeWarps / s.maxWarps, why };
}

// The closest launch change that adds a resident block, so a fix names a number.
function gpuOccupancyStep(s, occ = gpuOccupancy(s)) {
  const l = occ.launch;
  if (occ.limiter === 'registers') for (let r = l.regs - 1; r >= 16; r--) {
    const o = gpuOccupancy(s, { ...l, regs: r });
    if (o.blocks > occ.blocks) return { field: 'regs', value: r, text: 'Use ' + r + ' registers per thread or fewer for ' + o.blocks + ' blocks (' + Math.round(o.occupancy * 100) + '% occupancy)' };
  }
  if (occ.limiter === 'shared memory' && occ.blocks + 1 <= 16) {
    const smem = Math.floor(s.smemKb * 1024 / (occ.blocks + 1) / 256) * 256, o = gpuOccupancy(s, { ...l, smem });
    if (smem > 0 && o.blocks > occ.blocks) return { field: 'smem', value: smem, text: 'Use ' + smem + ' bytes of shared memory per block or less for ' + o.blocks + ' blocks' };
  }
  if (occ.limiter === 'warps' && l.threads > 64) return { field: 'threads', value: l.threads / 2, text: 'Use ' + l.threads / 2 + ' threads per block so whole blocks fill the ' + s.maxWarps + ' warp slots' };
  return null;
}

// Peak rates. FP16 runs two operations per lane; the matrix units add 4 × 64 FP16 FMAs per CU per cycle.
function gpuPeaks(s) {
  const ghz = s.targetMhz / 1000;
  const fp32 = s.cus * s.lanes * 2 * ghz;   // GFLOP/s
  const fp16 = fp32 * 2 + (s.matrix ? s.cus * 4 * 64 * 2 * ghz : 0);
  const mem = gpuMems[s.mem], dram = mem.gbps * s.channels;
  return { fp32, fp16, dram, dramEff: dram * 0.85, ridge32: fp32 / (dram * 0.85), ridge16: fp16 / (dram * 0.85), l2: s.cus * 64 * ghz };
}

// What one kernel needs from the memory system on this GPU: the L2 share of its working set, the DRAM and L2
// traffic per call, and the bytes each global-load instruction moves.
function gpuTraffic(s, k) {
  const cover = k.wsKb ? Math.min(1, s.l2Kb / k.wsKb) : 1;
  const dram = k.bytes + Math.max(0, k.l2Bytes - k.bytes) * (1 - cover);
  return { cover, dram, l2: Math.max(k.l2Bytes, dram), hit: k.l2Bytes > 0 ? Math.max(0, 1 - dram / Math.max(k.l2Bytes, dram)) : 0, ai: k.flop / dram };
}

// Issue slots: each scheduler drives 32 lanes and issues one warp instruction every 32 / lanes cycles.
function gpuIssue(s) { return { schedulers: Math.max(1, s.lanes / gpuWarp), every: Math.max(1, gpuWarp / s.lanes) }; }
// The FLOP/s a kernel can use: matrix kernels the matrix units and lanes together, FP16 two operations per lane.
function gpuUsable(s, k, pk = gpuPeaks(s)) { return k.matrix && s.matrix ? pk.fp16 : k.fp === 16 ? pk.fp32 * 2 : pk.fp32; }
// The instruction mix one warp runs, global loads included at the rate the kernel's L2 traffic needs, and the FLOPs
// one issued "fma" instruction does, so that every slot issuing one reaches the usable peak.
function gpuMix(s, k, t = gpuTraffic(s, k)) {
  const is = gpuIssue(s), ghz = s.targetMhz / 1000;
  const flopsPerFma = gpuUsable(s, k) / (s.cus * ghz) * is.every / is.schedulers * (k.flopPerOp || 2) / 2;
  const bytesPerLdg = gpuWarp * 4 / k.coalesce;
  const ldgPerFma = (t.l2 / k.flop) * flopsPerFma / bytesPerLdg;
  const mix = { ...k.mix, ldg: k.mix.fma * ldgPerFma };
  const sum = Object.values(mix).reduce((a, b) => a + b, 0);
  for (const key of Object.keys(mix)) mix[key] /= sum;
  return { mix, flopsPerFma, bytesPerLdg };
}

function gpuEvaluate(s) {
  const nd = gpuNodes[s.node], mem = gpuMems[s.mem], k = gpuKernels[s.kernel], pk = gpuPeaks(s);
  const ghz = s.targetMhz / 1000;
  // Clock: the synthesized lane where there is one, with the wider crossbar of a 64-lane CU estimated on top.
  const synth = gpuLaneSynth[s.node]?.[s.fmaDepth], fit = gpuLaneSynth.sky130[s.fmaDepth], wide = s.lanes > 32 ? gpuWideFo4 : 0;
  const clockSource = synth && !wide ? 'synthesized' : 'estimate';
  const stageFo4 = (synth || fit).stageFo4 + wide;
  const periodPs = synth && !wide ? synth.periodNs * 1000 : stageFo4 * nd.fo4Ps + nd.flopPs + nd.skewPs, fmaxMhz = 1e6 / periodPs;
  // Area
  const laneKge = (synth || fit).laneKge + gpuGe.laneOther;
  const kgeCu = gpuGe.cu + s.lanes * laneKge + (s.matrix ? gpuGe.matrix : 0);
  const logicKge = s.cus * kgeCu + s.channels * gpuGe.channel + gpuGe.top;
  const logicMm2 = logicKge / nd.kgePerMm2 / 0.7;
  const mb = kb => kb * 8 / 1024;
  const rfMm2 = mb(s.regKb * s.cus) / nd.sramMbPerMm2 * 2.0, smemMm2 = mb(s.smemKb * s.cus) / nd.sramMbPerMm2 * 1.3, l2Mm2 = mb(s.l2Kb) / nd.sramMbPerMm2 * 1.25;
  const phyMm2 = mem.phyMm2 * s.channels;
  const areaMm2 = (logicMm2 + rfMm2 + smemMm2 + l2Mm2 + phyMm2) * 1.12;
  // Kernel estimate: the roofline, with compute derated by how well the resident warps hide latency.
  const occ = gpuOccupancy(s), t = gpuTraffic(s, k), mx = gpuMix(s, k, t);
  const dramLat = gpuLat.l2 + mem.latencyNs * ghz;
  const ldgLat = t.hit * gpuLat.l2 + (1 - t.hit) * dramLat;
  const lat = { ...gpuLatOf(s), ldg: ldgLat };
  const is = gpuIssue(s), issue = is.every;
  // A warp issues, then waits for the result its next instruction needs: the mean producer latency spread over the
  // mean dependency distance. Barriers cost a few cycles of their own.
  const ops = Object.entries(mx.mix);
  const avgLat = ops.reduce((a, [op, f]) => a + f * (op === 'bar' ? 8 : lat[op] || 4), 0);
  const avgDep = ops.reduce((a, [op, f]) => a + f * (k.dep[op] || 1), 0);
  const stall = Math.max(0, avgLat / avgDep - issue);
  const schedulers = is.schedulers, perSched = occ.activeWarps / schedulers;
  // A barrier stops a whole block until its slowest warp's loads return; other resident blocks fill that gap.
  const fBar = mx.mix.bar || 0, ldgShare = Math.min(1, occ.warpsPerBlock * (mx.mix.ldg || 0) / Math.max(fBar, 1e-9));
  const barBusy = fBar ? occ.warpsPerBlock / schedulers * issue / fBar : Infinity, barWait = fBar ? (ldgShare * ldgLat + gpuLat.lds) / Math.max(1, occ.blocks) : 0;
  const barFactor = fBar ? barBusy / (barBusy + barWait) : 1;
  const hide = occ.blocks ? Math.min(1, perSched * issue / (issue + stall)) * barFactor : 0;
  // Loads in flight: each warp keeps those that fall inside its dependency window, so a CU moves at most
  // warps × loads × bytes per load in one load latency (Little's law).
  const mlp = 1 + avgDep * (mx.mix.ldg || 0);
  const latGflops = occ.activeWarps * mlp * mx.bytesPerLdg / ldgLat * s.cus * ghz * (k.flop / t.l2);
  const peak = k.fp === 16 ? pk.fp16 : pk.fp32, usable = gpuUsable(s, k, pk);
  const computeGflops = usable * mx.mix.fma * hide * (k.flopPerOp || 2) / 2;
  const memGflops = pk.dramEff * t.ai, l2Gflops = pk.l2 * (k.flop / t.l2);
  const gflops = occ.blocks ? Math.min(computeGflops, memGflops, l2Gflops, latGflops) : 0;
  const bound = !occ.blocks ? 'launch' : gflops === memGflops ? 'DRAM bandwidth' : gflops === l2Gflops ? 'L2 bandwidth' : gflops === latGflops ? 'memory latency' : hide < 0.85 ? 'latency' : 'compute';
  const ev = { nd, mem, k, pk, occ, traffic: t, mix: mx, lat, hide, stall, schedulers, fmaxMhz, periodPs, stageFo4, clockSource, laneKge, timingPass: fmaxMhz >= s.targetMhz,
    logicKge, logicMm2, rfMm2, smemMm2, l2Mm2, phyMm2, areaMm2, peak, usable, computeGflops, memGflops, l2Gflops, latGflops, mlp, barFactor, gflops, bound };
  return { ...ev, ...gpuPowerAt(s, ev, gflops) };
}

// Time, power and energy of the kernel at a throughput: the estimate's, or the one the warp scheduler measured.
function gpuPowerAt(s, ev, gflops) {
  const { nd, mem, k, occ, traffic: t, logicKge, usable } = ev;
  const timeUs = occ.blocks ? k.flop / (gflops * 1e3) + 5 : Infinity;
  // Power while running the kernel: switching in proportion to how busy the lanes are, the registers' clock, SRAM
  // accesses, DRAM transfers and leakage.
  const util = occ.blocks ? gflops / usable : 0;
  const ce = logicKge * 1e3 * nd.cGateFf * 1e-15 * nd.vdd ** 2;   // J per cycle at activity 1
  const dynW = ce * (0.05 + gpuBusySwitch * Math.min(1, util)) * s.targetMhz * 1e6;   // with fetch, decode and operand delivery
  const lanes = s.cus * s.lanes, laneKge = (gpuLaneSynth[s.node]?.[s.fmaDepth] || gpuLaneSynth.sky130[s.fmaDepth]).laneKge;
  const registers = lanes * gpuLaneFlops[s.fmaDepth] + Math.max(0, logicKge - lanes * laneKge) * gpuFlopsPerKge;
  const clkW = registers * gpuFlopGates * nd.cGateFf * 1e-15 * nd.vdd ** 2 * s.targetMhz * 1e6;
  const fmaRate = gflops * 1e9 / (k.flopPerOp || 2);   // lane operations per second
  const eBit = level => gpuBitPj(nd, level, { rf: s.regKb, smem: s.smemKb, l2: s.l2Kb }[level]) * 1e-12;  // J per bit
  const bytesPerS = timeUs < Infinity ? 1e6 / timeUs : 0;
  const rfW = fmaRate * 4 * 32 * eBit('rf') / (k.matrix && s.matrix ? 8 : 1);
  const l2W = t.l2 * bytesPerS * 8 * eBit('l2'), smemW = fmaRate * ((k.mix.lds || 0) / k.mix.fma) * 32 * eBit('smem');
  const dramW = t.dram * bytesPerS * 8 * mem.pjPerBit * 1e-12;
  const sramBits = (s.regKb * s.cus + s.smemKb * s.cus + s.l2Kb) * 8192;
  const leakW = (logicKge * 1e3 * nd.leakNwPerGe + sramBits * nd.leakNwPerGe * 0.05) * 1e-9;
  const powerW = dynW + clkW + rfW + l2W + smemW + dramW + leakW;
  return { timeUs, util,
    power: { logic: dynW, clock: clkW, rf: rfW, smem: smemW, l2: l2W, dram: dramW, leak: leakW }, powerW,
    energyMj: timeUs < Infinity ? powerW * timeUs * 1e-3 : Infinity, gflopsPerW: powerW ? gflops / powerW : 0 };
}

// The estimated share of issue slots used with a given number of resident warps: the latency hiding curve.
function gpuHideAt(s, ev, warps) { const issue = gpuIssue(s).every; return Math.min(1, warps / ev.schedulers * issue / (issue + ev.stall)) * ev.barFactor; }

// ---------- Warp scheduler simulation ----------
// One CU for a fixed number of cycles. Each warp runs the kernel's instruction mix from its own seeded stream; an
// instruction waits for the result it depends on, global loads queue for the CU's share of L2 and DRAM bandwidth,
// and a barrier holds a warp until every warp of its block arrives. Each scheduler issues one warp instruction
// every 32 / lanes cycles, chosen greedy-then-oldest (GTO) or round robin (LRR).
function gpuSimulate(s, opts = {}) {
  const ev = gpuEvaluate(s), k = ev.k, occ = ev.occ;
  // Counted after a warm-up, so the empty memory queues of the first cycles do not flatter the result.
  const warps = opts.warps ?? occ.activeWarps, cycles = opts.cycles ?? 6000, warm = Math.round(cycles / 4), trace = opts.trace ?? 0;
  if (!warps) return { warps: 0, cycles, issued: 0, fma: 0, utilization: 0, gflops: 0, slots: 0, stalls: {}, trace: [], why: occ.why };
  const policy = opts.policy || s.policy, mix = Object.entries(ev.mix.mix), is = gpuIssue(s);
  const perBlock = Math.min(occ.warpsPerBlock || 1, warps), hit = ev.traffic.hit;
  const dramLat = gpuLat.l2 + s.targetMhz / 1000 * ev.mem.latencyNs, lats = gpuLatOf(s);
  // Bytes per cycle this CU gets from the L2 and from DRAM.
  const dramPerCycle = ev.pk.dramEff / s.cus / (s.targetMhz / 1000), l2PerCycle = 64;
  // Every warp runs the same kernel program; warps differ only in which of their loads miss.
  // Each slot takes the instruction furthest behind its share, so every stretch of the program holds the mix:
  // a warp gets through only a few hundred instructions in a run.
  const program = [], placed = Object.fromEntries(mix.map(([o]) => [o, 0]));
  for (let i = 1; i <= 2048; i++) {
    const [o] = mix.reduce((a, b) => b[1] * i - placed[b[0]] > a[1] * i - placed[a[0]] ? b : a);
    placed[o]++; program.push(o);
  }
  const W = Array.from({ length: warps }, (_, i) => ({ id: i, sched: i % is.schedulers, block: Math.floor(i / perBlock),
    done: new Float64Array(16), op: new Array(16).fill('alu'), n: 0, next: program[0], atBar: false }));
  const pick = w => program[w.n % program.length];
  const blockSize = new Map();
  for (const w of W) blockSize.set(w.block, (blockSize.get(w.block) || 0) + 1);
  let dramFree = 0, l2Free = 0, missOwed = 0;
  const arrived = new Map(), bySched = Array.from({ length: is.schedulers }, (_, sc) => W.filter(w => w.sched === sc));
  // What a warp waits on now: nothing ('r'eady), a 'b'arrier, a global load ('m'emory) or another result ('d').
  const state = (w, c) => {
    if (w.atBar) return 'b';
    // A global load waits while the memory queues are full: a quarter of the load latency deep.
    if (w.next === 'ldg' && (dramFree - c > dramLat / 4 || l2Free - c > dramLat / 4)) return 'm';
    const src = w.n - (k.dep[w.next] || 1);
    if (src < 0 || w.done[src & 15] <= c) return 'r';
    return w.op[src & 15] === 'ldg' ? 'm' : 'd';
  };
  let issued = 0, fma = 0, slots = 0;
  const stalls = { dependency: 0, memory: 0, barrier: 0 }, name = { d: 'dependency', m: 'memory', b: 'barrier' };
  const last = new Array(is.schedulers).fill(null), shown = trace ? Math.min(warps, 32) : 0, rows = Array.from({ length: shown }, () => []);
  for (let c = 0; c < cycles; c++) {
    const issuedNow = new Set();
    if (c % is.every === 0) for (let sc = 0; sc < is.schedulers; sc++) {
      if (c >= warm) slots++;
      const mine = bySched[sc];
      let w = policy === 'gto' && last[sc] && state(last[sc], c) === 'r' ? last[sc] : null;
      if (!w) {
        // GTO falls back to the oldest ready warp; LRR takes the next ready warp after the last one issued.
        const from = policy === 'lrr' && last[sc] ? mine.indexOf(last[sc]) + 1 : 0;
        for (let i = 0; i < mine.length && !w; i++) { const x = mine[(from + i) % mine.length]; if (state(x, c) === 'r') w = x; }
      }
      if (!w) {
        // Charge the empty slot to what most of this scheduler's warps wait on.
        const why = { d: 0, m: 0, b: 0 };
        for (const x of mine) { const st = state(x, c); if (st !== 'r') why[st]++; }
        if (c >= warm) stalls[name[Object.keys(why).reduce((a, b) => why[b] > why[a] ? b : a)]]++;
        continue;
      }
      const op = w.next;
      let lat = op === 'bar' ? 1 : lats[op] || 4;
      if (op === 'ldg') {
        // Misses come at exactly the kernel's miss rate; each request also waits for its bytes to pass the L2 and,
        // on a miss, DRAM.
        missOwed += 1 - hit;
        const miss = missOwed >= 1, bytes = ev.mix.bytesPerLdg;
        if (miss) missOwed -= 1;
        l2Free = Math.max(l2Free, c) + bytes / l2PerCycle;
        let ready = l2Free;
        if (miss) { dramFree = Math.max(dramFree, c) + bytes / dramPerCycle; ready = Math.max(ready, dramFree); }
        lat = (miss ? dramLat : gpuLat.l2) + (ready - c);
      }
      w.done[w.n & 15] = c + lat; w.op[w.n & 15] = op;
      w.n++;
      if (c >= warm) { issued++; if (op === 'fma') fma++; }
      if (op === 'bar') {
        w.atBar = true;
        const n = (arrived.get(w.block) || 0) + 1;
        if (n >= blockSize.get(w.block)) { for (const x of W) if (x.block === w.block) x.atBar = false; arrived.set(w.block, 0); }
        else arrived.set(w.block, n);
      }
      w.next = pick(w);
      last[sc] = w;
      issuedNow.add(w.id);
    }
    if (c >= warm && c < warm + trace) for (let i = 0; i < shown; i++) rows[i].push(issuedNow.has(i) ? 'i' : state(W[i], c));   // steady state, after warm-up
  }
  const utilization = issued / Math.max(1, slots), empty = Math.max(1, slots - issued);
  const gflops = fma / (cycles - warm) * ev.mix.flopsPerFma * s.cus * s.targetMhz / 1000;
  return { warps, cycles, policy, issued, fma, slots, utilization, gflops,
    // Each cause's share of all issue slots, so the shares and the utilization add up to 1.
    stalls: Object.fromEntries(Object.entries(stalls).map(([key, n]) => [key, n / empty * (1 - utilization)])),
    trace: rows.map(r => r.join('')) };
}
// The latency hiding curve: utilization as resident warps grow, measured, for the chart on the warp page.
function gpuWarpSweep(s, cycles = 2500) {
  const max = gpuOccupancy(s).blocks ? s.maxWarps : 0, out = [];
  const step = Math.max(1, Math.round(max / 16));
  for (let w = 1; w <= max; w += step) out.push({ warps: w, utilization: gpuSimulate(s, { warps: w, cycles }).utilization });
  if (max && out.at(-1).warps !== max) out.push({ warps: max, utilization: gpuSimulate(s, { warps: max, cycles }).utilization });
  return out;
}
// The simulated throughput of the selected kernel, cached by everything it depends on.
const gpuSimCache = new Map();
function gpuMeasure(s) {
  const key = JSON.stringify([s.node, s.cus, s.lanes, s.maxWarps, s.regKb, s.smemKb, s.l2Kb, s.mem, s.channels, s.targetMhz, s.fmaDepth, s.matrix, s.kernel, gpuLaunchOf(s), s.policy]);
  if (!gpuSimCache.has(key)) { if (gpuSimCache.size > 64) gpuSimCache.clear(); gpuSimCache.set(key, gpuSimulate(s)); }
  return gpuSimCache.get(key);
}

// The evaluation with power, energy and time at the measured throughput, so they belong to the number the limits judge.
function gpuResult(s, m = gpuMeasure(s)) { const ev = gpuEvaluate(s); return m.warps ? { ...ev, ...gpuPowerAt(s, ev, m.gflops) } : ev; }

// What the core supply delivers while the kernel runs: [target MHz, V, mW, A]. DRAM transfers draw from the memory's
// own supply, so they are left out.
function gpuSupply(s) { const ev = gpuResult(s), w = ev.powerW - ev.power.dram; return [s.targetMhz, ev.nd.vdd, w * 1000, w / ev.nd.vdd]; }

// What the numbers rest on, in the terms the other workbenches use.
function gpuEvidence(s) {
  const nd = gpuNodes[s.node], synth = gpuLaneSynth[s.node]?.[s.fmaDepth], rest = ' Area and power are estimates; throughput comes from the roofline, ' +
    'and the warp scheduler is a cycle simulation of one CU that leaves out caches beyond the L2 hit rate, bank conflicts and the instruction cache.';
  if (synth && s.lanes <= 32) return { source: 'synthesized', checked: true,
    says: 'The clock is a Yosys + OpenSTA result for the generated lane (operand collector and ' + s.fmaDepth + '-stage FP32 FMA) on ' + nd.synthesized +
      ', before placement. The schedulers, the crossbar between lanes and the wiring are not synthesized, and placement slows a real layout further.' + rest };
  return { source: 'estimate', checked: synth ? true : false,
    says: 'Estimate only, not checked against synthesis: ' + (synth ? 'the lane was synthesized on ' + nd.synthesized + ', and the wider crossbar of a 64-lane CU adds an estimated ' + gpuWideFo4 + ' FO4'
      : nd.name + ' is a generic process with no cell library, so its stage depth comes from the lane synthesized on SKY130 (' + gpuLaneSynth.sky130[s.fmaDepth].stageFo4 + ' FO4 at ' + s.fmaDepth + ' FMA stages)') + '.' + rest };
}
