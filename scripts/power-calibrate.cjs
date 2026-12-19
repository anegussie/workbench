#!/usr/bin/env node
// Measures what the generated RTL burns on real gates, for the power models in workbench/cpu.js and workbench/gpu.js.
// Each CPU core and each GPU lane is synthesized onto the SKY130 and GF180 cells, the netlist runs a program (or random
// operands) in Icarus with its results checked, and OpenSTA turns every net's toggles into power at the typical corner.
// Before placement: no clock tree, no wire capacitance and no glitches, so a laid-out chip burns more.
// --update saves the results to scripts/power-calibration.json, which test-cpu and test-gpu hold the models to.
//   node scripts/power-calibrate.cjs --out NEW_DIR [--update]
// Needs yosys, sta, iverilog and the cell libraries with their Verilog models (PDK_ROOT or ~/.volare).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { cpu } = require('./cpu-cli.cjs');
const { findCellLibrary, libertyPins, bufferFanout } = require('./eda-flow.cjs');
const cores = require('./cpu-calibrate.cjs');
const lanes = require('./gpu-calibrate.cjs');

const SAVED = path.join(__dirname, 'power-calibration.json');
const FLOP = { sky130: /^\s*sky130_fd_sc_hd__(?:df|edf)\w*/gm, gf180: /^\s*gf180mcu_fd_sc_mcu7t5v0__(?:dff|sdff)\w*/gm };
const CORES = [['RV32I', 1], ['RV32I', 5], ['RV32IM', 1, 'twocycle'], ['RV32IM', 5, 'twocycle']];
const PROGRAMS = { RV32I: ['sum10', 'fib8', 'hazard'], RV32IM: ['dot', 'sum10', 'hazard'] };

// Runs the bench on the gates and returns the power of each group in pJ per clock cycle.
async function gatePower(dir, { top, netlist, bench, files = {}, periodNs, lib, sdc }) {
  const models = path.join(path.dirname(lib), '..', 'verilog'), cells = fs.readdirSync(models).find(f => /^(?:sky130_fd_sc_hd|gf180mcu_fd_sc_mcu7t5v0)\.v$/.test(f));
  fs.mkdirSync(dir);
  for (const [name, text] of Object.entries({ ...files, 'tb.sv': bench, 'core.sdc': sdc })) fs.writeFileSync(path.join(dir, name), text);
  await cores.runAsync('iverilog', ['-g2012', '-DFUNCTIONAL', '-DUNIT_DELAY=#0', '-o', 'gates.vvp', path.join(models, 'primitives.v'), path.join(models, cells), netlist, 'tb.sv'], dir);
  const log = await cores.runAsync('vvp', ['gates.vvp', '+vcd'], dir);
  if (!/\bPASS\b/.test(log)) throw Error('The gates gave a wrong result in ' + dir + ': ' + log.slice(-300));
  const scope = [...fs.readFileSync(path.join(dir, 'rtl.vcd'), 'utf8').split('$enddefinitions')[0].matchAll(/\$scope module (\S+)/g)].slice(0, 2).map(m => m[1]).join('/');
  fs.writeFileSync(path.join(dir, 'power.tcl'), [`read_liberty ${lib}`, `read_verilog ${netlist}`, 'link_design ' + top, 'read_sdc core.sdc', `read_vcd -scope ${scope} rtl.vcd`, 'report_power -digits 6', 'exit'].join('\n') + '\n');
  const out = await cores.runAsync('sta', ['-no_splash', '-exit', 'power.tcl'], dir);
  fs.writeFileSync(path.join(dir, 'power.log'), out);
  const group = name => +(out.match(new RegExp('^' + name + '\\s+\\S+\\s+\\S+\\s+\\S+\\s+(\\S+)', 'm')) || [])[1] * periodNs * 1000;
  const pj = { registers: group('Sequential') + group('Clock'), logic: group('Combinational') };
  if (!(pj.registers > 0 && pj.logic >= 0)) throw Error('No power in ' + path.join(dir, 'power.log'));
  return { registersPj: +pj.registers.toFixed(2), logicPj: +pj.logic.toFixed(2) };
}

async function core(node, [isa, stages, multiplier], out, lib, pins) {
  const s = Object.assign(cpu.cpuDefaults(), { node, isa, stages, forwarding: stages === 5, bpred: 'none', icacheKb: 0, dcacheKb: 0 }, multiplier ? { multiplier } : {});
  const key = [node, isa, stages, 'fwd', multiplier || 'native'].join('-');
  const saved = JSON.parse(fs.readFileSync(cores.SAVED, 'utf8')).cores.find(c => [c.node, c.isa, c.stages, c.forwarding ? 'fwd' : 'nofwd', c.multiplier || 'native'].join('-') === key);
  const periodNs = Math.ceil(saved.periodNs * 1.2), dir = path.join(out, key);
  s.targetMhz = 1000 / periodNs;
  await cores.closeAt(s, periodNs, dir, lib, pins);
  const netlist = path.join(dir, 'buffered.v'), flops = fs.readFileSync(netlist, 'utf8').match(FLOP[node]).length, runs = {};
  for (const p of PROGRAMS[isa]) {
    const q = { ...s, simProg: p, asm: cpu.cpuSimPrograms[p].asm };
    // Every commit is compared with the reference. The final look into the register array is dropped: it is gone from a flat netlist.
    const bench = cpu.cpuExportCode(q, 'sv_tb').replace(/^if\(dut\.rf\[.*\n/gm, '').replace('$dumpvars(0,dut)', '$dumpvars(1,dut)');
    runs[p] = await gatePower(path.join(dir, p), { top: 'rv32i_core', netlist, bench, periodNs, lib, sdc: cpu.cpuExportCode(q, 'sdc') });
  }
  return { node, isa, stages, ...(multiplier ? { multiplier } : {}), periodNs, flops, kge: saved.synthKge, runs };
}

const laneBench = (depth, periodNs) => `\`timescale 1ns/1ps
module tb; reg clk=0; reg [31:0] b0=0,b1=0,b2=0,b3=0; wire [31:0] q; reg busy=1; integer i, known=0;
gpu_lane dut(.clk(clk),.bank0(b0),.bank1(b1),.bank2(b2),.bank3(b3),.sel_a(3'd0),.sel_b(3'd1),.sel_c(3'd2),.result(q));
always #${(periodNs / 2).toFixed(3)} clk=~clk;
function [31:0] f(input integer x); f={$urandom} & 32'h807fffff | ((120+({$urandom}%16))<<23); endfunction
initial begin $dumpfile("rtl.vcd"); if($test$plusargs("idle")) busy=0;
 for(i=0;i<${200 + 20};i=i+1) begin @(negedge clk); if(i==20) $dumpvars(1,dut); if(busy||i<2) begin b0=f(0); b1=f(1); b2=f(2); b3=f(3); end if(i>20&&^q!==1'bx) known=known+1; end
 if(known<190) $fatal(1,"unknown results"); $display("PASS"); $finish; end
endmodule
`;
async function lane(node, depth, out, lib, pins) {
  const saved = JSON.parse(fs.readFileSync(lanes.SAVED, 'utf8')).lanes.find(l => l.node === node && l.depth === depth);
  const periodNs = Math.ceil(saved.periodNs * 1.2), dir = path.join(out, node + '-fma' + depth);
  const r = await lanes.closeAt(node, depth, periodNs, dir, lib, pins), netlist = path.join(dir, 'buffered.v');
  const base = { top: 'gpu_lane', netlist, periodNs, lib, sdc: fs.readFileSync(path.join(dir, 'lane.sdc'), 'utf8') }, bench = laneBench(depth, periodNs);
  return { node, depth, periodNs, flops: r.flops, kge: saved.laneKge, runs: {
    busy: await gatePower(path.join(dir, 'busy'), { ...base, bench }), idle: await gatePower(path.join(dir, 'idle'), { ...base, bench: bench.replace('reg busy=1', 'reg busy=0') }) } };
}

async function main() {
  cores.stopOnSignal();
  const { values: a } = parseArgs({ options: { out: { type: 'string' }, update: { type: 'boolean' }, help: { type: 'boolean' } } });
  if (a.help || !a.out) return console.log('node scripts/power-calibrate.cjs --out NEW_DIR [--update]');
  const out = path.resolve(a.out), report = { libraries: {}, cores: [], lanes: [] }, jobs = [];
  fs.mkdirSync(out);
  for (const node of Object.keys(cores.CELLS)) {
    const lib = findCellLibrary(node);
    if (!lib) { if (a.update) throw Error('--update needs both cell libraries'); console.log('skip ' + node + ': no standard-cell library'); continue; }
    report.libraries[node] = cores.libraryName(lib);
    const pins = libertyPins(fs.readFileSync(lib, 'utf8'));
    for (const c of CORES) jobs.push(() => core(node, c, out, lib, pins).then(r => { report.cores.push(r); return r; }));
    for (const d of lanes.gpu.gpuFmaDepths) jobs.push(() => lane(node, d, out, lib, pins).then(r => { report.lanes.push(r); return r; }));
  }
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (next < jobs.length) { const r = await jobs[next++](); console.log(JSON.stringify(r)); } }));
  const order = r => [r.node, r.isa || '', r.stages || r.depth].join();
  for (const k of ['cores', 'lanes']) report[k].sort((x, y) => order(x) < order(y) ? -1 : 1);
  const text = JSON.stringify(report, null, 1) + '\n';
  fs.writeFileSync(path.join(out, 'power.json'), text);
  if (a.update) { fs.writeFileSync(SAVED, text); console.log('saved ' + SAVED); }
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
module.exports = { SAVED };
