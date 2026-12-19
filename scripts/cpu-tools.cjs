// CPU design for the AI tools: the dashboard's estimate (or synthesis result), a program run on the pipeline
// simulator with measured CPI, and one Yosys + OpenSTA synthesis of the generated RTL. Each result says what it rests on.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { cpu, simulate } = require('./cpu-cli.cjs');

// The fields a tool may set, checked by the dashboard's own validator. Anything else is an error, never a silent default.
const FIELDS = ['node', 'isa', 'stages', 'forwarding', 'bpred', 'targetMhz', 'icacheKb', 'dcacheKb', 'ways', 'lineBytes', 'missPenalty',
  'busBytes', 'replacement', 'adder', 'shifter', 'multiplier'];
function cpuState(args = {}) {
  const s = { ...cpu.cpuDefaults() };
  for (const k of FIELDS) if (args[k] !== undefined) s[k] = args[k];
  if (s.stages === 1) s.forwarding = false;
  return cpu.cpuValidateState(s);
}
const config = s => ({ node: s.node, isa: s.isa, stages: s.stages, forwarding: s.stages === 5 && s.forwarding, bpred: s.bpred,
  targetMhz: s.targetMhz, adder: s.adder, shifter: s.shifter, multiplier: s.multiplier,
  caches: { icacheKb: s.icacheKb, dcacheKb: s.dcacheKb, ways: s.ways, lineBytes: s.lineBytes, missPenaltyCycles: s.missPenalty } });
const r = (x, d = 3) => Number.isFinite(x) ? +x.toPrecision(d) : null;

function evaluateCpu(args) {
  const s = cpuState(args), ev = cpu.cpuEvaluate(s), proof = cpu.cpuEvidence(s);
  return {
    basis: { source: proof.source, says: proof.says },
    config: config(s),
    timing: { criticalPathNs: r(ev.critNs, 4), fmaxMhz: r(ev.fmaxMhz, 4), targetMhz: s.targetMhz, slackNs: r(ev.slackNs), meetsTarget: ev.timingPass,
      criticalStage: ev.critStage.name, source: ev.synthesis ? 'synthesized' : 'estimate' },
    performance: { cpiEstimate: r(ev.cpi), ipc: r(ev.ipc), mips: r(ev.mips), coremarkPerMhz: r(ev.coremarkPerMhz),
      stalls: { loadUse: r(ev.loadUseStall, 2), branch: r(ev.branchStall, 2), memory: r(ev.memStall, 2) } },
    area: { logicKge: r(ev.logicKge), logicMm2: r(ev.logicAreaMm2), sramMm2: r(ev.sramAreaMm2), totalMm2: r(ev.totalAreaMm2), source: ev.synthesis ? 'synthesized' : 'estimate' },
    power: { totalMw: r(ev.totalMw), dynamicMw: r(ev.dynLogicMw), registersAndClockMw: r(ev.clkMw), sramMw: r(ev.sramDynMw), leakageMw: r(ev.leakMw, 2), pjPerInstruction: r(ev.pjPerInstr) }
  };
}

function programOf(args, s) {
  if (args.asm !== undefined && args.program !== undefined) throw Error('Give program or asm, not both');
  if (args.asm !== undefined) return { name: 'your program', asm: args.asm };
  const key = args.program || (s.isa === 'RV32IM' ? 'dot' : 'sum10'), p = cpu.cpuSimPrograms[key];
  if (!p) throw Error('Unknown program ' + key + '. Use ' + Object.keys(cpu.cpuSimPrograms).join(', ') + ', or pass asm');
  return { name: key + ' (' + p.name + ')', asm: p.asm };
}

function simulateCpuProgram(args) {
  const s = cpuState(args);
  cpu.cpuExecutable(s);
  const prog = programOf(args, s);
  // simulate() checks every commit against a single-cycle reference; cpuMeasure adds the branch predictor and caches.
  const run = simulate({ ...s, asm: prog.asm });
  const m = cpu.cpuMeasure(s, prog.asm), ev = cpu.cpuEvaluate(s);
  const b = m.breakdown;
  return {
    config: config(s), program: prog.name, instructions: m.retired, trap: m.trap,
    cycles: { total: m.cycles, core: m.coreCycles, cacheWait: m.cycles - m.coreCycles },
    cpi: { measured: r(m.cpi), withoutCacheWaits: r(m.coreCpi), estimate: r(ev.cpi),
      breakdown: Object.fromEntries(Object.entries({ instructions: 1, pipelineFillAndBranchFlushes: b.fillAndFlush, dataHazards: b.hazard,
        divides: b.divide, multiplies: b.multiply, instructionCache: b.icache, dataCache: b.dcache }).map(([k, v]) => [k, r(v)])) },
    branches: { flushes: m.flushes, predicted: m.branches, mispredicted: m.mispredicts },
    caches: m.cache,
    timeUs: r(m.cycles / s.targetMhz), referenceCheck: run.sequentialComparison,
    registers: Object.fromEntries(run.regs.map((v, i) => ['x' + i, v]).filter(([, v]) => v)),
    memory: run.memory,
    ...(m.retired < 200 ? { note: 'Only ' + m.retired + ' instructions ran, so cold cache misses dominate the measured CPI. Compare withoutCacheWaits with the estimate, or run a longer program.' } : {})
  };
}

// One synthesis at the target clock. It says whether this netlist closes at that clock and how long its critical path
// is; the fastest clock the core can reach needs a search (scripts/cpu-calibrate.cjs).
// Checks and paths for one synthesis run, or the reason it cannot run.
function synthesisPlan(args) {
  const s = cpuState(args);
  cpu.cpuExecutable(s);
  if (!['sky130', 'gf180'].includes(s.node)) throw Error('Synthesis needs a foundry cell library: use node sky130 or gf180');
  const { findCellLibrary, libertyPins } = require('./eda-flow.cjs');
  const lib = findCellLibrary(s.node);
  if (!lib) return { s, error: 'No ' + s.node + ' standard-cell library found in PDK_ROOT or ~/.volare' };
  const which = n => require('node:child_process').spawnSync('which', [n], { encoding: 'utf8' }).stdout.trim();
  if (!which('yosys') || !which('sta')) return { s, error: 'Yosys and OpenSTA (sta) must be on PATH' };
  return { s, lib, pins: libertyPins(fs.readFileSync(lib, 'utf8')), T: 1000 / s.targetMhz, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'wb-cpu-synth-')) };
}
function synthesisResult(p, res) {
  const { s, lib, T } = p, ev = cpu.cpuEvaluate({ ...s, estimateOnly: true });
  const nand2 = require('./cpu-calibrate.cjs').cellsOf(s.node, lib).nand2Um2;
  return {
    config: config(s), synthesized: true, library: cpu.cpuNodes[s.node].synthesized,
    targetNs: r(T, 4), worstSlackNs: r(res.wns, 4), closes: res.wns >= 0, criticalPathNs: r(T - res.wns, 4),
    criticalPath: { from: res.start, to: res.end }, areaUm2: res.areaUm2, logicKge: r(res.areaUm2 / 1000 / nand2), fanoutBuffers: res.buffers,
    estimate: { criticalPathNs: r(ev.critNs, 4), logicKge: r(ev.logicKge) },
    note: 'The synthesizer works to the target clock, so a looser target gives a slower netlist: criticalPathNs is this netlist, not the fastest the core can reach.'
  };
}
function synthesizeCpu(args) {
  const p = synthesisPlan(args);
  if (p.error) return { config: config(p.s), synthesized: false, error: p.error };
  try { return synthesisResult(p, require('./cpu-calibrate.cjs').closeAtSync(p.s, p.T, path.join(p.dir, 'run'), p.lib, p.pins)); }
  finally { fs.rmSync(p.dir, { recursive: true, force: true }); }
}
// The same run without blocking, for the browser bridge: RV32IM with a one-cycle multiplier takes up to 20 minutes.
async function synthesizeCpuAsync(args) {
  const p = synthesisPlan(args);
  if (p.error) return { config: config(p.s), synthesized: false, error: p.error };
  try { return synthesisResult(p, await require('./cpu-calibrate.cjs').closeAt(p.s, p.T, path.join(p.dir, 'run'), p.lib, p.pins)); }
  finally { fs.rmSync(p.dir, { recursive: true, force: true }); }
}

module.exports = { cpuState, evaluateCpu, simulateCpuProgram, synthesizeCpu, synthesizeCpuAsync };
