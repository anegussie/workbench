// GPU design for the AI tools: the GPU page's estimate of clock, peak rates, the roofline, occupancy, area and power,
// and the warp scheduler's cycle simulation of one compute unit. The model is workbench/gpu.js and the design search
// workbench/gpusearch.js, the files the page runs.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const gpu = vm.runInNewContext(['gpu.js', 'gpusearch.js'].map(f => fs.readFileSync(path.join(__dirname, '..', 'workbench', f), 'utf8')).join('\n') +
  '\n({gpuNodes,gpuMems,gpuKernels,gpuPresets,gpuDefaults,gpuValidateState,gpuEvaluate,gpuPowerAt,gpuSimulate,gpuMeasure,gpuWarpSweep,gpuOccupancy,gpuOccupancyStep,gpuEvidence,gpuLaunchOf,gpuRanges,gpuLaneChoices,gpuFmaDepths,gpuLaneSynth,gpuResult,gpuSearch,gpuSearchSteps,gpuSearchFields,gpuSearchDefault,gpuSearchGoals})');

// The fields a tool may set, checked by the page's own validator: anything out of range is an error, never a silent default.
const FIELDS = ['node', 'cus', 'lanes', 'maxWarps', 'regKb', 'smemKb', 'l2Kb', 'mem', 'channels', 'targetMhz', 'fmaDepth', 'matrix', 'kernel', 'policy'];
function gpuState(args = {}) {
  if (args.preset !== undefined && !Object.hasOwn(gpu.gpuPresets, args.preset)) throw Error('Unknown preset ' + args.preset + '. Use ' + Object.keys(gpu.gpuPresets).join(', '));
  const s = args.preset ? gpu.gpuPresets[args.preset]() : gpu.gpuDefaults();
  for (const k of FIELDS) if (args[k] !== undefined) s[k] = args[k];
  if (args.launch) s.launch = { [s.kernel]: { ...gpu.gpuKernels[s.kernel]?.launch, ...args.launch } };
  if (args.limits) s.limits = { ...s.limits, ...args.limits };
  return gpu.gpuValidateState(s);
}
const r = (x, d = 3) => Number.isFinite(x) ? +x.toPrecision(d) : null;
const config = s => ({ node: gpu.gpuNodes[s.node].name, computeUnits: s.cus, lanesPerCu: s.lanes, warpsPerCu: s.maxWarps, registerKbPerCu: s.regKb,
  sharedKbPerCu: s.smemKb, l2Kb: s.l2Kb, memory: s.channels + ' x ' + gpu.gpuMems[s.mem].name, targetMhz: s.targetMhz, fmaStages: s.fmaDepth, matrixUnits: s.matrix, scheduler: s.policy });
const launchOf = (s, occ) => ({ kernel: gpu.gpuKernels[s.kernel].name, threadsPerBlock: occ.launch.threads, registersPerThread: occ.launch.regs, sharedBytesPerBlock: occ.launch.smem,
  blocksPerCu: occ.blocks, residentWarps: occ.activeWarps, occupancy: r(occ.occupancy, 2), limitedBy: occ.limiter, ...(occ.blocks ? {} : { why: occ.why }) });

function evaluateGpu(args) {
  const s = gpuState(args), ev = gpu.gpuResult(s), m = gpu.gpuMeasure(s), pk = ev.pk, step = gpu.gpuOccupancyStep(s, ev.occ);
  const g = m.warps ? m.gflops : ev.gflops;
  const limit = (value, lim, atLeast) => lim == null ? null : { limit: lim, value: r(value), meets: atLeast ? value >= lim : value <= lim };
  return {
    config: config(s),
    clock: { fmaxMhz: r(ev.fmaxMhz, 4), targetMhz: s.targetMhz, meetsTarget: ev.timingPass, stageFo4: ev.stageFo4,
      source: ev.clockSource === 'synthesized' ? 'synthesis before placement' : 'estimate' },
    peaks: { fp32Gflops: r(pk.fp32), fp16Gflops: r(pk.fp16), dramGBs: r(pk.dram), dramUsableGBs: r(pk.dramEff), l2GBs: r(pk.l2), ridgeFlopPerByte: r(pk.ridge32, 2) },
    kernel: { name: ev.k.name, launch: launchOf(s, ev.occ), flopPerDramByte: r(ev.traffic.ai, 2), l2HitRate: r(ev.traffic.hit, 2), boundBy: ev.bound,
      estimateGflops: r(ev.gflops), measuredGflops: m.warps ? r(m.gflops) : null, issueSlotsUsed: m.warps ? r(m.utilization, 2) : null,
      ofPeak: r(g / ev.usable, 2), timePerCallUs: r(ev.timeUs), energyPerCallMj: r(ev.energyMj) },
    ...(step ? { occupancyStep: step.text } : {}),
    area: { totalMm2: r(ev.areaMm2), cuLogicMm2: r(ev.logicMm2), laneKge: r(ev.laneKge), registerFilesMm2: r(ev.rfMm2), sharedMemoryMm2: r(ev.smemMm2), l2Mm2: r(ev.l2Mm2), memoryPhysMm2: r(ev.phyMm2), source: 'estimate' },
    power: { totalW: r(ev.powerW), ...Object.fromEntries(Object.entries(ev.power).map(([k, v]) => [k + 'W', r(v, 2)])), gflopsPerW: r(ev.gflopsPerW), source: 'estimate' },
    limits: Object.fromEntries(Object.entries({ gflops: limit(g, s.limits.gflops, true), powerW: limit(ev.powerW, s.limits.powerW, false),
      areaMm2: limit(ev.areaMm2, s.limits.areaMm2, false) }).filter(([, v]) => v)),
    otherKernels: Object.keys(gpu.gpuKernels).filter(k => k !== s.kernel).map(k => {
      const e = gpu.gpuEvaluate({ ...s, kernel: k });
      return { kernel: k, name: e.k.name, estimateGflops: r(e.gflops), boundBy: e.bound, occupancy: r(e.occ.occupancy, 2) };
    })
  };
}

function simulateGpuKernel(args) {
  const { warps, cycles = 6000, sweep = false, ...rest } = args;
  const s = gpuState(rest), ev = gpu.gpuEvaluate(s);
  if (warps !== undefined && (!Number.isInteger(warps) || warps < 1 || warps > s.maxWarps)) throw Error('warps must be a whole number from 1 to ' + s.maxWarps + ' (warpsPerCu)');
  if (!Number.isInteger(cycles) || cycles < 1000 || cycles > 50000) throw Error('cycles must be a whole number from 1000 to 50000');
  const run = gpu.gpuSimulate(s, { warps, cycles });
  if (!run.warps) return { config: config(s), launch: launchOf(s, ev.occ), simulated: false, why: run.why };
  return {
    config: config(s), launch: launchOf(s, ev.occ), simulated: true,
    run: { residentWarps: run.warps, cycles: run.cycles, warmUpCycles: Math.round(run.cycles / 4), issueSlotsUsed: r(run.utilization, 3),
      idleSlots: Object.fromEntries(Object.entries(run.stalls).map(([k, v]) => ['waitingOn' + k[0].toUpperCase() + k.slice(1), r(v, 2)])) },
    throughput: { measuredGflops: r(run.gflops), estimateGflops: r(ev.gflops), boundBy: ev.bound, note: 'Measured on one CU and scaled to ' + s.cus + ' CUs' },
    ...(sweep ? { latencyHiding: gpu.gpuWarpSweep(s).map(p => ({ warps: p.warps, issueSlotsUsed: r(p.utilization, 2) })) } : {})
  };
}

// The design search of the GPU page. A field the caller gives stays as given; the rest may change.
function optimizeGpu(args) {
  const { anyMemory = false, ...rest } = args, s = gpuState(rest);
  const vary = (anyMemory ? [...gpu.gpuSearchDefault(s), 'mem'] : gpu.gpuSearchDefault(s)).filter(f => rest[f] === undefined);
  const found = gpu.gpuSearch(s, vary), lim = s.limits;
  const show = d => ({
    design: { node: s.node, kernel: s.kernel, ...Object.fromEntries(gpu.gpuSearchFields.map(f => [f, d.state[f]])) },
    clock: { targetMhz: d.state.targetMhz, fmaxMhz: r(d.result.fmaxMhz, 4), source: d.result.clockSource === 'synthesized' ? 'synthesis before placement' : 'estimate' },
    measuredGflops: r(d.result.gflops), powerW: r(d.result.powerW), areaMm2: r(d.result.areaMm2), gflopsPerW: r(d.result.gflopsPerW)
  });
  const c = found.closest;
  return {
    meets: !c, kernel: gpu.gpuKernels[s.kernel].name, limits: Object.fromEntries(Object.entries(lim).filter(([, v]) => v != null)),
    changed: vary, kept: gpu.gpuSearchFields.filter(f => !vary.includes(f)),
    designs: found.designs.map(d => ({ best: d.goals.map(g => gpu.gpuSearchGoals[g].name), ...show(d) })),
    ...(c ? { closest: { ...show(c), misses: [
      ...(c.result.blocks ? [] : ['the kernel does not launch']), ...(c.result.targetMhz > c.result.fmaxMhz ? ['clock'] : []), ...(lim.gflops != null && c.result.gflops < lim.gflops ? ['throughput'] : []),
      ...(lim.powerW != null && c.result.powerW > lim.powerW ? ['power'] : []), ...(lim.areaMm2 != null && c.result.areaMm2 > lim.areaMm2 ? ['area'] : [])] } } : {}),
    estimated: found.tried, simulated: found.simulated
  };
}

const gpuEvidenceOf = a => gpu.gpuEvidence(gpuState(a));
module.exports = { gpu, gpuState, evaluateGpu, simulateGpuKernel, optimizeGpu, gpuEvidenceOf };
