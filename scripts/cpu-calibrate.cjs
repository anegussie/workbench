#!/usr/bin/env node
// Checks the CPU dashboard estimate against synthesis and static timing of the RTL this app generates.
// For each configuration: Yosys maps the core to the foundry standard cells (ABC speed script, as OpenLane runs it),
// high-fanout nets are buffered as placement would, and OpenSTA times it under the app's own SDC (memory interfaces
// get 20% of the period each). The clock period is searched until the worst slack is about zero.
// Also measures each library's FO4 delay, flop clock-to-Q plus setup, and NAND2 area, the constants in cpuNodes.
// Needs yosys and sta on PATH and the SKY130 / GF180 standard-cell libraries (PDK_ROOT or ~/.volare).
//
//   node scripts/cpu-calibrate.cjs --out NEW_DIR [--only sky130-RV32I] [--cells]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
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

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, {cwd, encoding: 'utf8', maxBuffer: 1 << 28});
  if (r.error || r.status) throw Error(cmd + ' failed in ' + cwd + ': ' + (r.error?.message || (r.stdout + r.stderr).slice(-600)));
  return r.stdout + r.stderr;
}

// One core: map, buffer, time; repeat with the period that would just close until the slack is within 2%.
function calibrate(cfg, dir, lib, pins) {
  // The generated RTL has no branch predictor or caches; compare with an estimate that has none either.
  const s = Object.assign(cpu.cpuDefaults(), {bpred: 'none'}, cfg);
  cpu.cpuExecutable(s);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'core.sv'), cpu.cpuRtl(s));
  fs.copyFileSync(lib, path.join(dir, 'cells.lib'));
  let T = cfg.startNs || (cfg.node === 'gf180' ? 30 : 12), result = null;
  for (let it = 0; it < 6; it++) {
    fs.writeFileSync(path.join(dir, 'map.ys'), ['read_verilog -sv core.sv', 'synth -top rv32i_core -flatten', 'dfflibmap -liberty cells.lib',
      ABC.replaceAll('{D}', String(Math.round(T * 600))), 'setundef -zero', 'splitnets', 'opt_clean -purge', CELLS[cfg.node].tie, 'opt_clean -purge',
      'tee -q -o stat.txt stat -liberty cells.lib', 'write_verilog -noattr -noexpr mapped.v'].join('\n') + '\n');
    run('yosys', ['-q', 'map.ys'], dir);
    const b = bufferFanout(fs.readFileSync(path.join(dir, 'mapped.v'), 'utf8'), pins, 10);
    fs.writeFileSync(path.join(dir, 'buffered.v'), b.netlist);
    fs.writeFileSync(path.join(dir, 'core.sdc'), cpu.cpuExportCode({...s, targetMhz: 1000 / T}, 'sdc'));
    fs.writeFileSync(path.join(dir, 'sta.tcl'), ['read_liberty cells.lib', 'read_verilog buffered.v', 'link_design rv32i_core', 'read_sdc core.sdc',
      'report_checks -path_delay max -digits 3', 'report_worst_slack -max -digits 3', 'exit'].join('\n') + '\n');
    const log = run('sta', ['-no_splash', '-exit', 'sta.tcl'], dir);
    fs.writeFileSync(path.join(dir, 'sta.log'), log);
    const wns = +(log.match(/worst slack max (-?[\d.]+)/) || [])[1];
    if (!Number.isFinite(wns)) throw Error('No slack in ' + path.join(dir, 'sta.log'));
    const area = +(fs.readFileSync(path.join(dir, 'stat.txt'), 'utf8').match(/Chip area for (?:top )?module '\\?\w+': ([\d.]+)/) || [])[1];
    result = {periodNs: +(T - wns).toFixed(3), areaUm2: Math.round(area), buffers: b.buffers,
      start: (log.match(/Startpoint:\s*(\S+)/) || [])[1], end: (log.match(/Endpoint:\s*(\S+)/) || [])[1]};
    if (Math.abs(wns) < 0.02 * T) break;
    T -= wns;
  }
  const ev = cpu.cpuEvaluate(s);
  return {...cfg, ...result, fmaxMhz: +(1000 / result.periodNs).toFixed(1),
    estimateNs: +ev.critNs.toFixed(3), timingErrorPct: +((ev.critNs / result.periodNs - 1) * 100).toFixed(1),
    estimateKge: +ev.logicKge.toFixed(1), synthKge: +(result.areaUm2 / 1000 / cellsOf(cfg.node).nand2Um2).toFixed(1)};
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
    flopPs: Math.round(rows.find(r => r.pin.endsWith('/' + q)).ps + 1000 * +log.match(/-?([\d.]+)\s+library setup time/)[1])};
}

function main() {
  const {values: a} = parseArgs({options: {out: {type: 'string'}, only: {type: 'string'}, cells: {type: 'boolean'}, help: {type: 'boolean'}}});
  if (a.help || !a.out) return console.log('node scripts/cpu-calibrate.cjs --out NEW_DIR [--only sky130-RV32I-5] [--cells]');
  const out = path.resolve(a.out);
  fs.mkdirSync(out);
  const report = {tools: {yosys: run('yosys', ['-V']).trim(), sta: run('sta', ['-version']).trim()}, libraries: {}, cells: {}, cores: []};
  for (const node of Object.keys(CELLS)) {
    const lib = findCellLibrary(node);
    if (!lib) { console.log('skip ' + node + ': no standard-cell library in PDK_ROOT or ~/.volare'); continue; }
    report.libraries[node] = lib;
    report.cells[node] = cellsOf(node, lib, a.cells ? path.join(out, node + '-cells') : null);
    const pins = libertyPins(fs.readFileSync(lib, 'utf8'));
    for (const isa of ['RV32I', 'RV32IM']) for (const [stages, forwarding] of [[1, true], [5, true], [5, false]]) {
      const cfg = {node, isa, stages, forwarding};
      const name = [node, isa, stages, forwarding ? 'fwd' : 'nofwd'].join('-');
      if (a.only && name !== a.only && !name.startsWith(a.only + '-')) continue;
      // The single-cycle divide of RV32IM is slow to map: start near its answer.
      if (isa === 'RV32IM') cfg.startNs = node === 'gf180' ? 400 : 140;
      const t = Date.now(), r = calibrate(cfg, path.join(out, name), lib, pins);
      delete r.startNs;
      report.cores.push(r);
      console.log(name.padEnd(24) + ' synthesized ' + (r.periodNs + ' ns').padEnd(11) + ' estimate ' + (r.estimateNs + ' ns').padEnd(11) +
        (r.timingErrorPct > 0 ? '+' : '') + r.timingErrorPct + '%   area ' + r.synthKge + ' kGE, estimate ' + r.estimateKge + ' kGE   ' + ((Date.now() - t) / 1000).toFixed(0) + ' s');
    }
  }
  fs.writeFileSync(path.join(out, 'calibration.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(path.join(out, 'calibration.json'));
}
if (require.main === module) {
  try { main(); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = {calibrate, cellsOf};
