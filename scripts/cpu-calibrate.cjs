#!/usr/bin/env node
// Checks the CPU dashboard estimate against synthesis and static timing of the RTL this app generates.
// For each configuration: Yosys maps the core to the foundry standard cells (ABC speed script, as OpenLane runs it),
// high-fanout nets are buffered as placement would, and OpenSTA times it under the app's own SDC (memory interfaces
// get 20% of the period each). ABC meets about whatever delay it is asked for, down to a limit, so the result is the
// shortest period that still closes: a bisection between a period that closes and one that does not, to 2%.
// Also measures each library's FO4 delay, flop clock-to-Q plus setup, and NAND2 area, the constants in cpuNodes.
// Needs yosys and sta on PATH and the SKY130 / GF180 standard-cell libraries (PDK_ROOT or ~/.volare).
// --update saves the results to scripts/cpu-calibration.json, which scripts/test-cpu.cjs holds the estimate to.
//
//   node scripts/cpu-calibrate.cjs --out NEW_DIR [--only sky130-RV32I] [--cells] [--jobs 4] [--update]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawn, spawnSync} = require('node:child_process');
const {parseArgs} = require('node:util');
const {cpu} = require('./cpu-cli.cjs');
const {findCellLibrary, libertyPins, bufferFanout} = require('./eda-flow.cjs');

const CELLS = {
  sky130: {prefix: 'sky130_fd_sc_hd__', inv: ['inv_1', 'A', 'Y'], dff: ['dfxtp_1', 'CLK', 'D', 'Q'], nand2: 'nand2_1',
    tie: 'hilomap -singleton -hicell sky130_fd_sc_hd__conb_1 HI -locell sky130_fd_sc_hd__conb_1 LO'},
  gf180: {prefix: 'gf180mcu_fd_sc_mcu7t5v0__', inv: ['inv_1', 'I', 'ZN'], dff: ['dffq_1', 'CLK', 'D', 'Q'], nand2: 'nand2_1',
    tie: 'hilomap -singleton -hicell gf180mcu_fd_sc_mcu7t5v0__tieh Z -locell gf180mcu_fd_sc_mcu7t5v0__tiel ZN'}
};
const ABC = 'abc -liberty cells.lib -D {D} -script +strash;ifraig;scorr;dc2;dretime;strash;&get,-n;&dch,-f;&nf,{D};&put;buffer,-N,10;upsize,{D};dnsize,{D};stime,-p';

const SAVED = path.join(__dirname, 'cpu-calibration.json');

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, {cwd, encoding: 'utf8', maxBuffer: 1 << 28});
  if (r.error || r.status) throw Error(cmd + ' failed in ' + cwd + ': ' + (r.error?.message || (r.stdout + r.stderr).slice(-600)));
  return r.stdout + r.stderr;
}
// The same, without blocking, so several cores can be synthesized at once. Each tool runs in its own process group,
// stopped with this script.
const running = new Set();
const stopOnSignal = () => { for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {
  for (const p of running) try { process.kill(-p.pid, 'SIGTERM'); } catch {}
  process.exit(1);
}); };
function runAsync(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, {cwd, detached: true}), out = [];
    running.add(p);
    p.stdout.on('data', d => out.push(d));
    p.stderr.on('data', d => out.push(d));
    p.on('error', e => reject(Error(cmd + ' failed in ' + cwd + ': ' + e.message)));
    p.on('close', code => {
      running.delete(p);
      const text = Buffer.concat(out).toString('utf8');
      if (code) reject(Error(cmd + ' failed in ' + cwd + ': ' + text.slice(-600))); else resolve(text);
    });
  });
}

// Written in steps around the two tool runs, so the script runs cores in parallel and the AI tool runs one in place.
function mapScript(s, T, dir, lib) {
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'core.sv'), cpu.cpuRtl(s));
  fs.copyFileSync(lib, path.join(dir, 'cells.lib'));
  fs.writeFileSync(path.join(dir, 'map.ys'), ['read_verilog -sv core.sv', 'synth -top rv32i_core -flatten', 'dfflibmap -liberty cells.lib',
    ABC.replaceAll('{D}', String(Math.round(T * 600))), 'setundef -zero', 'splitnets', 'opt_clean -purge', CELLS[s.node].tie, 'opt_clean -purge',
    'tee -q -o stat.txt stat -liberty cells.lib', 'write_verilog -noattr -noexpr mapped.v'].join('\n') + '\n');
}
function timingScript(s, T, dir, pins) {
  const b = bufferFanout(fs.readFileSync(path.join(dir, 'mapped.v'), 'utf8'), pins, 10);
  fs.writeFileSync(path.join(dir, 'buffered.v'), b.netlist);
  fs.writeFileSync(path.join(dir, 'core.sdc'), cpu.cpuExportCode({...s, targetMhz: 1000 / T}, 'sdc'));
  fs.writeFileSync(path.join(dir, 'sta.tcl'), ['read_liberty cells.lib', 'read_verilog buffered.v', 'link_design rv32i_core', 'read_sdc core.sdc',
    'report_checks -path_delay max -digits 3', 'report_worst_slack -max -digits 3', 'exit'].join('\n') + '\n');
  return b;
}
function timingResult(T, dir, log, b) {
  fs.writeFileSync(path.join(dir, 'sta.log'), log);
  const wns = +(log.match(/worst slack max (-?[\d.]+)/) || [])[1];
  if (!Number.isFinite(wns)) throw Error('No slack in ' + path.join(dir, 'sta.log'));
  const area = +(fs.readFileSync(path.join(dir, 'stat.txt'), 'utf8').match(/Chip area for (?:top )?module '\\?\w+': ([\d.]+)/) || [])[1];
  // A path end is a port or a flop instance; a flop is named by the register its output drives (mul_b[16], my[31]).
  const netlist = fs.readFileSync(path.join(dir, 'buffered.v'), 'utf8');
  const name = point => {
    if (!point) return null;
    const at = netlist.indexOf(' ' + point + ' (');
    const q = at < 0 ? null : netlist.slice(at, at + 400).match(/\.Q\(\\?([^ )]+)\s*\)/);
    return q ? q[1] : point;
  };
  return {T, wns, areaUm2: Math.round(area), buffers: b.buffers, dir: path.basename(dir),
    start: name((log.match(/Startpoint:\s*(\S+)/) || [])[1]), end: name((log.match(/Endpoint:\s*(\S+)/) || [])[1])};
}
// One core: map for a target period, buffer, time. Returns the worst slack at that period.
async function closeAt(s, T, dir, lib, pins) {
  mapScript(s, T, dir, lib);
  await runAsync('yosys', ['-q', 'map.ys'], dir);
  const b = timingScript(s, T, dir, pins);
  return timingResult(T, dir, await runAsync('sta', ['-no_splash', '-exit', 'sta.tcl'], dir), b);
}
function closeAtSync(s, T, dir, lib, pins) {
  mapScript(s, T, dir, lib);
  run('yosys', ['-q', 'map.ys'], dir);
  const b = timingScript(s, T, dir, pins);
  return timingResult(T, dir, run('sta', ['-no_splash', '-exit', 'sta.tcl'], dir), b);
}

// The shortest period that closes, starting from the app's estimate. Each try keeps its files in its own folder.
async function calibrate(cfg, dir, lib, pins) {
  // The generated RTL has no branch predictor or caches; compare with an estimate that has none either.
  const s = Object.assign(cpu.cpuDefaults(), {bpred: 'none'}, cfg);
  cpu.cpuExecutable(s);
  fs.mkdirSync(dir);
  let T = cpu.cpuEvaluate(s).critNs, pass = null, fail = null, tries = 0;
  while (tries < 14 && !(pass && fail && pass.T - fail.T < 0.02 * pass.T)) {
    const r = await closeAt(s, T, path.join(dir, 'try' + ++tries + '-' + T.toFixed(3) + 'ns'), lib, pins);
    if (r.wns >= 0) pass = r; else fail = r;
    T = pass && fail ? (pass.T + fail.T) / 2 : pass ? T * 0.8 : T * 1.25;
  }
  if (!pass) throw Error('No period closed for ' + dir);
  const ev = cpu.cpuEvaluate(s), periodNs = +pass.T.toFixed(3);
  return {...cfg, periodNs, fmaxMhz: +(1000 / periodNs).toFixed(1), areaUm2: pass.areaUm2, buffers: pass.buffers,
    synthKge: +(pass.areaUm2 / 1000 / cellsOf(cfg.node).nand2Um2).toFixed(1), start: pass.start, end: pass.end,
    closedIn: pass.dir, tries, failedAtNs: fail ? +fail.T.toFixed(3) : null,
    estimateNs: +ev.critNs.toFixed(3), timingErrorPct: +((ev.critNs / periodNs - 1) * 100).toFixed(1), estimateKge: +ev.logicKge.toFixed(1)};
}

// FO4 (an inverter driving four copies of itself), flop clock-to-Q + setup, and NAND2 area of one library.
const cellCache = {};
function cellsOf(node, lib = findCellLibrary(node), scratch) {
  if (cellCache[node]) return cellCache[node];
  const c = CELLS[node], p = c.prefix, n = 12;
  const text = fs.readFileSync(lib, 'utf8');
  const nandAt = text.search(new RegExp('cell\\s*\\(\\s*"?' + p + c.nand2 + '"?\\s*\\)'));
  const nand2Um2 = +text.slice(nandAt, nandAt + 4000).match(/area\s*:\s*([\d.]+)/)[1];
  if (!scratch) return {nand2Um2};
  const [inv, a, y] = c.inv, [dff, clk, d, q] = c.dff;
  let v = 'module fo4(input clk, input a, output y);\n' + Array.from({length: n + 1}, (_, i) => 'wire n' + i + ';\n').join('');
  v += p + dff + ' f0 (.' + clk + '(clk), .' + d + '(a), .' + q + '(n0));\n';
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) v += p + inv + ' s' + i + '_' + k + ' (.' + a + '(n' + i + '), .' + y + '(' + (k ? '' : 'n' + (i + 1)) + '));\n';
  v += p + dff + ' f1 (.' + clk + '(clk), .' + d + '(n' + n + '), .' + q + '(y));\nendmodule\n';
  fs.mkdirSync(scratch);
  fs.writeFileSync(path.join(scratch, 'fo4.v'), v);
  fs.copyFileSync(lib, path.join(scratch, 'cells.lib'));
  fs.writeFileSync(path.join(scratch, 'fo4.tcl'), ['read_liberty cells.lib', 'read_verilog fo4.v', 'link_design fo4', 'create_clock -name clk -period 100 [get_ports clk]',
    'report_checks -path_delay max -digits 4', 'exit'].join('\n') + '\n');
  const log = run('sta', ['-no_splash', '-exit', 'fo4.tcl'], scratch);
  const rows = [...log.matchAll(/^\s+([\d.]+)\s+[\d.]+\s+[v^] (\S+) \((\S+)\)/gm)].map(m => ({ps: +m[1] * 1000, pin: m[2], cell: m[3]}));
  const stages = rows.filter(r => r.cell.endsWith(inv)).slice(4, n - 2);
  return cellCache[node] = {nand2Um2, fo4Ps: Math.round(stages.reduce((s, r) => s + r.ps, 0) / stages.length),
    flopPs: Math.round(rows.find(r => r.pin.endsWith('/' + q)).ps + 1000 * Math.abs(+log.match(/(-?[\d.]+)\s+[\d.]+\s+library setup time/)[1]))};
}

// Keeps the measurements only: the estimate columns would go stale at the next change to the estimate.
// With merge, the new cores replace saved cores of the same configuration and the rest stay, which needs the same
// tools, libraries and cells as the saved run.
const coreKey = c => [c.node, c.isa, c.stages, c.forwarding ? 'fwd' : 'nofwd', c.multiplier || 'native'].join('-');
function save(report, merge = false) {
  let cores = report.cores.map(({estimateNs, timingErrorPct, estimateKge, ...measured}) => measured);
  if (merge) {
    const old = JSON.parse(fs.readFileSync(SAVED, 'utf8'));
    // Without --cells only the NAND2 area is measured: every value measured must match, and the saved ones stay.
    const cellsAgree = Object.entries(report.cells).every(([node, c]) => old.cells[node] && Object.entries(c).every(([k, v]) => old.cells[node][k] === v));
    for (const k of ['tools', 'libraries']) if (JSON.stringify(old[k]) !== JSON.stringify(report[k]))
      throw Error('Cannot merge: ' + k + ' differ from ' + SAVED + '. Rerun every core with --update and no --only.');
    if (!cellsAgree) throw Error('Cannot merge: cell measurements differ from ' + SAVED + '. Rerun every core with --update and no --only.');
    report = {...report, cells: old.cells};
    const fresh = new Set(cores.map(coreKey));
    cores = [...old.cores.filter(c => !fresh.has(coreKey(c))), ...cores];
  }
  fs.writeFileSync(SAVED, JSON.stringify({...report, cores}, null, 2) + '\n');
}

// A library path without the user's home directory: from the PDK version directory on.
const libraryName = lib => (lib.match(/(?:[\w.-]+\/)?(?:sky130A|gf180mcuD)\/.*$/) || [path.basename(lib)])[0];

async function main() {
  stopOnSignal();
  const {values: a} = parseArgs({options: {out: {type: 'string'}, only: {type: 'string'}, cells: {type: 'boolean'},
    jobs: {type: 'string'}, update: {type: 'boolean'}, help: {type: 'boolean'}}});
  if (a.help || !a.out) return console.log('node scripts/cpu-calibrate.cjs --out NEW_DIR [--only sky130-RV32IM-5-fwd-twocycle] [--cells] [--jobs 4] [--update]\n' +
    '  --update saves every core; with --only it replaces just those cores in the saved results.');
  const jobs = Math.max(1, +a.jobs || Math.ceil(os.availableParallelism() / 2));
  const out = path.resolve(a.out);
  fs.mkdirSync(out);
  const report = {tools: {yosys: run('yosys', ['-V']).trim(), sta: run('sta', ['-version']).trim()}, libraries: {}, cells: {}, cores: []};
  const todo = [];
  for (const node of Object.keys(CELLS)) {
    const lib = findCellLibrary(node);
    if (!lib) { console.log('skip ' + node + ': no standard-cell library in PDK_ROOT or ~/.volare'); continue; }
    report.libraries[node] = libraryName(lib);
    report.cells[node] = cellsOf(node, lib, a.cells ? path.join(out, node + '-cells') : null);
    const pins = libertyPins(fs.readFileSync(lib, 'utf8'));
    for (const [isa, multiplier] of [['RV32I'], ['RV32IM'], ['RV32IM', 'twocycle']]) for (const [stages, forwarding] of [[1, true], [5, true], [5, false]]) {
      const name = [node, isa, stages, forwarding ? 'fwd' : 'nofwd', ...(multiplier ? [multiplier] : [])].join('-');
      if (a.only && !a.only.split(',').some(o => name === o || name.startsWith(o + '-'))) continue;
      todo.push({name, cfg: {node, isa, stages, forwarding, ...(multiplier ? {multiplier} : {})}, lib, pins});
    }
  }
  if (a.update && Object.keys(report.libraries).length < Object.keys(CELLS).length) throw Error('--update needs both cell libraries');
  const results = new Array(todo.length);
  let next = 0;
  await Promise.all(Array.from({length: Math.min(jobs, todo.length)}, async () => {
    while (next < todo.length) {
      const i = next++, {name, cfg, lib, pins} = todo[i], t = Date.now();
      const r = results[i] = await calibrate(cfg, path.join(out, name), lib, pins);
      console.log(name.padEnd(24) + ' synthesized ' + (r.periodNs + ' ns').padEnd(11) + ' estimate ' + (r.estimateNs + ' ns').padEnd(11) +
        (r.timingErrorPct > 0 ? '+' : '') + r.timingErrorPct + '%   area ' + r.synthKge + ' kGE, estimate ' + r.estimateKge + ' kGE   ' + ((Date.now() - t) / 1000).toFixed(0) + ' s');
    }
  }));
  report.cores = results;
  const text = JSON.stringify(report, null, 2) + '\n';
  fs.writeFileSync(path.join(out, 'calibration.json'), text);
  console.log(path.join(out, 'calibration.json'));
  if (a.update) { save(report, !!a.only); console.log('saved ' + SAVED); }
}
if (require.main === module) {
  main().catch(e => { console.error(e.message); process.exitCode = 1; });
}
module.exports = {calibrate, closeAt, closeAtSync, cellsOf, save, SAVED, CELLS, ABC, run, runAsync, stopOnSignal, libraryName};
