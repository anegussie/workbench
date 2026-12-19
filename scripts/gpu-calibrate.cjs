#!/usr/bin/env node
// Synthesizes one GPU lane (workbench/gpurtl.js: operand collector and FP32 FMA, at each FMA depth) with Yosys and times it with OpenSTA
// on the SKY130 and GF180 standard cells at the typical corner, before placement. Finds the shortest clock period that
// closes, and saves it with the area and the stage depth in FO4 to scripts/gpu-calibration.json, which the GPU page
// uses for its clock and lane area.
//   node scripts/gpu-calibrate.cjs --out NEW_DIR [--update]
// Needs yosys and sta on PATH and the cell libraries (PDK_ROOT or ~/.volare), like scripts/cpu-calibrate.cjs.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseArgs } = require('node:util');
const { findCellLibrary, libertyPins, bufferFanout } = require('./eda-flow.cjs');
const { CELLS, run, runAsync, stopOnSignal, libraryName, SAVED: CPU_SAVED } = require('./cpu-calibrate.cjs');

const root = path.join(__dirname, '..');
const gpu = vm.runInNewContext(['gpu.js', 'gpurtl.js'].map(f => fs.readFileSync(path.join(root, 'workbench', f), 'utf8')).join('\n') + '\n({gpuNodes, gpuLaneRtl, gpuFmaDepths})');
const SAVED = path.join(__dirname, 'gpu-calibration.json');
// ABC mapping that keeps the adders' parallel-prefix structure. The CPU flow's script starts with area rewriting
// (dc2, ifraig, scorr), which folds a prefix adder back into a ripple carry chain: on the 4-stage lane it left 39
// majority gates in a row and 15 ns, where this script closes at 8.2 ns.
const ABC = 'abc -liberty cells.lib -D {D} -script +strash;&get,-n;&st;&dch;&nf,{D};&put;buffer,-N,10;upsize,{D};dnsize,{D};stime,-p';

// The library's own FO4, flop clock-to-Q plus setup and NAND2 area, as measured for the CPU on the same libraries.
function cellsFor(node, lib) {
  const cpu = JSON.parse(fs.readFileSync(CPU_SAVED, 'utf8'));
  if (cpu.libraries[node] !== libraryName(lib)) throw Error('The ' + node + ' cells in ' + CPU_SAVED + ' were measured on ' + cpu.libraries[node] + ', not ' + libraryName(lib) + '. Run scripts/cpu-calibrate.cjs --cells first.');
  return cpu.cells[node];
}

// Map for a target period with Booth multipliers, Kogge-Stone adders and no shared adders, as a GPU datapath uses (Yosys maps adders
// ripple-carry by default, and ABC cannot rebuild a carry chain), let ABC size gates for it, buffer high fanout, then
// time with the clock uncertainty the GPU model uses for skew. Every input is registered on entry and the result leaves a flop, so the paths are internal.
async function closeAt(node, depth, T, dir, lib, pins) {
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'lane.sv'), gpu.gpuLaneRtl(depth));
  fs.copyFileSync(lib, path.join(dir, 'cells.lib'));
  fs.writeFileSync(path.join(dir, 'map.ys'), ['read_verilog -sv lane.sv', 'synth -top gpu_lane -flatten -booth -noshare -extra-map +/choices/kogge-stone.v', 'dfflibmap -liberty cells.lib',
    ABC.replaceAll('{D}', String(Math.round(T * 600))), 'setundef -zero', 'splitnets', 'opt_clean -purge', CELLS[node].tie, 'opt_clean -purge',
    'tee -q -o stat.txt stat -liberty cells.lib', 'write_verilog -noattr -noexpr mapped.v'].join('\n') + '\n');
  await runAsync('yosys', ['-q', 'map.ys'], dir);
  const b = bufferFanout(fs.readFileSync(path.join(dir, 'mapped.v'), 'utf8'), pins, 10);
  fs.writeFileSync(path.join(dir, 'buffered.v'), b.netlist);
  fs.writeFileSync(path.join(dir, 'lane.sdc'), ['create_clock -name clk -period ' + T.toFixed(3) + ' [get_ports clk]',
    'set_clock_uncertainty ' + (gpu.gpuNodes[node].skewPs / 1000).toFixed(3) + ' [get_clocks clk]',
    'set_input_delay -clock clk 0 [delete_from_list [all_inputs] [get_ports clk]]', 'set_output_delay -clock clk 0 [all_outputs]'].join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'sta.tcl'), ['read_liberty cells.lib', 'read_verilog buffered.v', 'link_design gpu_lane', 'read_sdc lane.sdc',
    'report_checks -path_delay max -digits 3', 'report_worst_slack -max -digits 3', 'exit'].join('\n') + '\n');
  const log = await runAsync('sta', ['-no_splash', '-exit', 'sta.tcl'], dir);
  fs.writeFileSync(path.join(dir, 'sta.log'), log);
  const wns = +(log.match(/worst slack max (-?[\d.]+)/) || [])[1];
  if (!Number.isFinite(wns)) throw Error('No slack in ' + path.join(dir, 'sta.log'));
  const stat = fs.readFileSync(path.join(dir, 'stat.txt'), 'utf8');
  const area = +(stat.match(/Chip area for (?:top )?module '\\?\w+': ([\d.]+)/) || [])[1];
  const flops = [...stat.matchAll(/^\s+(\d+)\s+\S+\s+\S*(?:dfxtp|dffq)\S*/gm)].reduce((s, m) => s + +m[1], 0);
  const netlist = fs.readFileSync(path.join(dir, 'buffered.v'), 'utf8');
  const name = point => {
    if (!point) return null;
    const at = netlist.indexOf(' ' + point + ' (');
    const q = at < 0 ? null : netlist.slice(at, at + 400).match(/\.Q\(\\?([^ )]+)\s*\)/);
    return q ? q[1] : point;
  };
  return { T, wns, areaUm2: Math.round(area), flops, buffers: b.buffers, dir: path.basename(dir),
    start: name((log.match(/Startpoint:\s*(\S+)/) || [])[1]), end: name((log.match(/Endpoint:\s*(\S+)/) || [])[1]) };
}

// The shortest period that closes, starting from the model's estimate, to within 2%.
async function calibrate(node, depth, dir, lib, pins) {
  const nd = gpu.gpuNodes[node], cells = cellsFor(node, lib);
  fs.mkdirSync(dir);
  let T = (560 / depth * nd.fo4Ps + nd.flopPs + nd.skewPs) / 1000, pass = null, fail = null, tries = 0;
  while (tries < 14 && !(pass && fail && pass.T - fail.T < 0.02 * pass.T)) {
    const r = await closeAt(node, depth, T, path.join(dir, 'try' + ++tries + '-' + T.toFixed(3) + 'ns'), lib, pins);
    if (r.wns >= 0) pass = r; else fail = r;
    T = pass && fail ? (pass.T + fail.T) / 2 : pass ? T * 0.8 : T * 1.25;
  }
  if (!pass) throw Error('No period closed for ' + dir);
  const periodNs = +pass.T.toFixed(3);
  return { node, depth, periodNs, fmaxMhz: +(1000 / periodNs).toFixed(1),
    // The deepest stage in the model's units of logic depth (gpu.js fo4Ps, fitted to the CPU's synthesized stages),
    // after the flop and the clock uncertainty, so the model can carry it to processes with no cell library.
    stageFo4: +((periodNs * 1000 - nd.flopPs - nd.skewPs) / nd.fo4Ps).toFixed(1), libraryFo4Ps: cells.fo4Ps,
    areaUm2: pass.areaUm2, laneKge: +(pass.areaUm2 / 1000 / cells.nand2Um2).toFixed(1), flops: pass.flops, buffers: pass.buffers,
    start: pass.start, end: pass.end, closedIn: pass.dir, tries, failedAtNs: fail ? +fail.T.toFixed(3) : null };
}

async function main() {
  stopOnSignal();
  const { values: a } = parseArgs({ options: { out: { type: 'string' }, update: { type: 'boolean' }, help: { type: 'boolean' } } });
  if (a.help || !a.out) return console.log('node scripts/gpu-calibrate.cjs --out NEW_DIR [--update]\n  --update saves the result to ' + path.relative(root, SAVED));
  const out = path.resolve(a.out);
  fs.mkdirSync(out);
  const report = { tools: { yosys: run('yosys', ['-V']).trim(), sta: run('sta', ['-version']).trim() }, libraries: {}, lanes: [] };
  const todo = [];
  for (const node of Object.keys(CELLS)) {
    const lib = findCellLibrary(node);
    if (!lib) { console.log('skip ' + node + ': no standard-cell library in PDK_ROOT or ~/.volare'); continue; }
    report.libraries[node] = libraryName(lib);
    const pins = libertyPins(fs.readFileSync(lib, 'utf8'));
    for (const depth of gpu.gpuFmaDepths) todo.push({ node, depth, lib, pins });
  }
  if (a.update && todo.length < Object.keys(CELLS).length) throw Error('--update needs both cell libraries');
  report.lanes = await Promise.all(todo.map(async ({ node, depth, lib, pins }) => {
    const t = Date.now(), r = await calibrate(node, depth, path.join(out, node + '-fma' + depth), lib, pins);
    console.log((node + ' FMA ' + depth).padEnd(14) + ' ' + r.periodNs + ' ns (' + r.fmaxMhz + ' MHz), ' + r.stageFo4 + ' FO4, ' + r.laneKge + ' kGE, ' + r.flops + ' flops, ' +
      r.start + ' -> ' + r.end + '   ' + ((Date.now() - t) / 1000).toFixed(0) + ' s');
    return r;
  }));
  const text = JSON.stringify(report, null, 2) + '\n';
  fs.writeFileSync(path.join(out, 'calibration.json'), text);
  console.log(path.join(out, 'calibration.json'));
  if (a.update) { fs.writeFileSync(SAVED, text); console.log('saved ' + SAVED); }
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
module.exports = { calibrate, closeAt, gpu, SAVED };
