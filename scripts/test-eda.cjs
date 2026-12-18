#!/usr/bin/env node
// Synthesis and timing bridge tests. Fixture binaries stand in for Yosys and OpenSTA
// so report parsing and plumbing are checked on machines without the tools.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const {spawnSync} = require('node:child_process');
const eda = require('./eda-flow.cjs');
const {createBridgeServer, createStore, icSnapshotSummary, pdnProposal, _storeTrace, _parseVcd} = require('./wb-bridge.cjs');

let passed = 0, failed = 0;
function check(label, ok, detail) {
  if (ok) { passed++; console.log('  ok   ' + label); }
  else { failed++; console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
}

// OpenSTA right-aligns values under their header columns.
const HEAD = 'Fanout     Cap    Slew   Delay    Time   Description';
const END = {fanout: 6, cap: 14, slew: 21, delay: 29, time: 37};
function row(v, edge, desc) {
  const chars = Array(38).fill(' ');
  for (const [k, x] of Object.entries(v)) {
    const s = String(x);
    for (let i = 0; i < s.length; i++) chars[END[k] - s.length + i] = s[i];
  }
  return chars.join('').replace(/\s+$/, '').padEnd(38) + ' ' + (edge || ' ') + ' ' + desc;
}
const STA_LOG = [
  'OpenSTA 2.6.0', '@@WB max',
  'Startpoint: _812_ (rising edge-triggered flip-flop clocked by clk)',
  'Endpoint: _901_ (rising edge-triggered flip-flop clocked by clk)', 'Path Group: clk', 'Path Type: max', '', HEAD, '-'.repeat(70),
  row({delay: '0.000', time: '0.000'}, '', 'clock clk (rise edge)'),
  row({delay: '0.000', time: '0.000'}, '', 'clock network delay (ideal)'),
  row({slew: '0.000', delay: '0.000', time: '0.000'}, '^', '_812_/CK (DFF_X1)'),
  row({slew: '0.160', delay: '0.320', time: '0.320'}, '^', '_812_/Q (DFF_X1)'),
  row({fanout: '6', cap: '0.012'}, '', 'ex_a[3] (net)'),
  row({slew: '0.160', delay: '0.000', time: '0.320'}, '^', '_300_/A (MUX2_X1)'),
  row({slew: '0.200', delay: '1.240', time: '1.560'}, 'v', '_300_/Y (MUX2_X1)'),
  row({fanout: '2', cap: '0.004'}, '', '_044_ (net)'),
  row({slew: '0.200', delay: '0.000', time: '1.560'}, 'v', '_410_/B (XOR2_X1)'),
  row({slew: '0.300', delay: '6.810', time: '8.370'}, '^', '_410_/Y (XOR2_X1)'),
  row({fanout: '1', cap: '0.002'}, '', 'sum[3] (net)'),
  row({slew: '0.300', delay: '0.000', time: '8.370'}, '^', '_520_/A (MUX2_X1)'),
  row({slew: '0.250', delay: '1.530', time: '9.900'}, 'v', '_520_/Y (MUX2_X1)'),
  row({fanout: '1', cap: '0.002'}, '', '_061_ (net)'),
  row({slew: '0.250', delay: '0.000', time: '9.900'}, 'v', '_901_/D (DFF_X1)'),
  row({time: '9.900'}, '', 'data arrival time'), '',
  row({delay: '10.000', time: '10.000'}, '', 'clock clk (rise edge)'),
  row({delay: '-0.200', time: '9.800'}, '', 'clock uncertainty'),
  row({time: '9.800'}, '^', '_901_/CK (DFF_X1)'),
  row({delay: '-0.110', time: '9.690'}, '', 'library setup time'),
  row({time: '9.690'}, '', 'data required time'), '-'.repeat(70),
  row({time: '9.690'}, '', 'data required time'),
  row({time: '-9.900'}, '', 'data arrival time'), '-'.repeat(70),
  row({time: '-0.210'}, '', 'slack (VIOLATED)'), '',
  '@@WB min',
  'Startpoint: imem_rdata[3] (input port clocked by clk)', 'Endpoint: _700_ (rising edge-triggered flip-flop clocked by clk)',
  'Path Group: clk', 'Path Type: min', '', '  Delay    Time   Description', '-'.repeat(40),
  '   0.000   0.000   clock clk (rise edge)', '   2.000   2.000 v input external delay',
  '   0.000   2.000 v imem_rdata[3] (in)', '   0.090   2.090 ^ _700_/D (DFF_X1)', '           2.090   data arrival time', '',
  '   0.000   0.000   clock clk (rise edge)', '           0.000 ^ _700_/CK (DFF_X1)', '   0.030   0.030   library hold time',
  '           0.030   data required time', '-'.repeat(40), '           0.030   data required time',
  '          -2.090   data arrival time', '-'.repeat(40), '           2.060   slack (MET)', '',
  '@@WB endmax', 'Endpoint                       Required    Arrival      Slack', '-'.repeat(60),
  '_901_/D (DFF_X1)                  9.690      9.900     -0.210 (VIOLATED)',
  '_902_/D (DFF_X1)                  9.690      9.750     -0.060 (VIOLATED)',
  'dmem_addr[2] (out)                8.000      5.000      3.000 (MET)',
  '@@WB endmin', '_700_/D (DFF_X1)                  0.030      2.090      2.060 (MET)',
  '@@WB wns', 'wns -0.210', '@@WB tns', 'tns -0.270', '@@WB wsmax', 'worst slack -0.210', '@@WB whs', 'worst slack 2.060',
  '@@WB setup', 'Warning: There are 2 unconstrained endpoints.', '  dbg_x3[0]', '  dbg_x3[1]',
  '@@WB limits', 'max fanout', 'pin  limit  fanout  slack', '_812_/Q 4 6 -2 (VIOLATED)',
  '@@WB power', 'Group                  Internal  Switching    Leakage      Total', '-'.repeat(60),
  'Total                  1.20e-03   4.00e-04   1.00e-08   1.60e-03 100.0%', ''
].join('\n');

const FIXTURES = {
  'coarse.json': {design: {num_cells: 120, num_memories: 1, num_memory_bits: 1024,
    num_cells_by_type: {'$alu': 3, '$mul': 1, '$pmux': 4, '$mux': 40, '$sdff': 10, '$eq': 12, '$shl': 1, '$sshr': 1, '$mem_v2': 1}}},
  'generic.json': {modules: {'\\rv32i_core': {num_cells: 1300, num_wires: 900, num_cells_by_type: {'$_AND_': 400}},
    '\\sheet_alu': {num_cells: 200, num_wires: 90, num_cells_by_type: {'$_XOR_': 200}}},
    design: {num_cells: 1500, num_wires: 990, num_cells_by_type: {'$_AND_': 400, '$_OR_': 300, '$_XOR_': 200, '$_MUX_': 250,
      '$_NOT_': 150, '$_SDFF_PP0_': 168, '$_DFFE_PP_': 32}}},
  'depth.txt': 'Longest topological path in rv32i_core (length=28):\n    0 wire \\pc\n',
  'netlist.json': {modules: {rv32i_core: {
    cells: {
      '$abc$1': {type: '$_XOR_', attributes: {src: 'design.sv:120.3-120.30'}, port_directions: {A: 'input', B: 'input', Y: 'output'}, connections: {A: [2], B: [3], Y: [4]}},
      '$abc$2': {type: '$_AND_', attributes: {src: 'design.sv:120.3-120.30|design.sv:96.1-96.9'}, port_directions: {A: 'input', B: 'input', Y: 'output'}, connections: {A: [2], B: [4], Y: [6]}},
      '$abc$3': {type: '$_MUX_', attributes: {}, port_directions: {A: 'input', B: 'input', S: 'input', Y: 'output'}, connections: {A: [2], B: ['0'], S: [3], Y: [7]}}},
    netnames: {ex_a: {hide_name: 0, bits: [2, 5], attributes: {src: 'design.sv:80.12-80.16'}}, '$auto$9': {hide_name: 1, bits: [3]}}}}},
  'generic.v': 'module rv32i_core(clk);\nendmodule\n',
  'mapped.json': {design: {num_cells: 910, area: 4321.5, num_cells_by_type: {NAND2_X1: 500, DFF_X1: 200, MUX2_X1: 90, XOR2_X1: 120}}},
  'mapped-netlist.json': {modules: {rv32i_core: {cells: {_812_: {type: 'DFF_X1', attributes: {src: 'design.sv:169.1-185.4'}}, _410_: {type: 'XOR2_X1', attributes: {}}},
    netnames: {ex_a: {bits: [2], attributes: {src: 'design.sv:80.12-80.16'}}, sum: {bits: [9, 10, 11, 12], attributes: {src: 'design.sv:120.3-120.30'}}}}}},
  'mapped.v': 'module rv32i_core(clk);\nendmodule\n'
};

function fakeTools(dir) {
  const fx = path.join(dir, 'fixtures.json'), log = path.join(dir, 'sta.log');
  fs.writeFileSync(fx, JSON.stringify(FIXTURES));
  fs.writeFileSync(log, STA_LOG);
  const yosys = path.join(dir, 'yosys'), sta = path.join(dir, 'sta');
  fs.writeFileSync(yosys, `#!/usr/bin/env node
const fs=require('fs');const a=process.argv.slice(2);
if(a[0]==='-V'){console.log('Yosys 0.99 (fixture)');process.exit(0);}
if(a[0]==='-p'){
  const src=fs.readFileSync('design.sv','utf8');
  if(src.includes('SLOW_FORMAL')){setTimeout(()=>{console.log('SUCCESS!');process.exit(0);},30000);}
  else {const nassert=(src.match(/assert\\s*\\(/g)||[]).length;
  if(src.includes('MODEL_FAIL')||(nassert===1&&src.includes('assert(rf[0]==0)'))){console.log('ERROR: Assertion failed in rv32i_core (design.sv:3:1)');console.log('Counterexample:');console.log('  0: rst_n = 0');console.log('  1: rst_n = 1 commit_valid = 1 rf0 = 7');}
  else {console.log('Executing SAT...');console.log('SUCCESS!');}
  process.exit(0);}
}
const fx=JSON.parse(fs.readFileSync(${JSON.stringify(fx)},'utf8'));
const script=fs.readFileSync(a[a.indexOf('-s')+1],'utf8');
fs.writeFileSync('script.seen',script);
if(fs.readFileSync('design.sv','utf8').includes('syntax_error')){console.log('design.sv:3: ERROR: syntax error, unexpected TOK_ID');process.exit(1);}
console.log('Warning: Replacing memory \\\\rf with list of registers. See design.sv:44.3-44.20');
console.log('Warning: Wire rv32i_core.\\\\dbg is used but has no driver. design.sv:12');
for(const m of script.matchAll(/(?:-o|write_json|write_verilog(?: -\\S+)*) (\\S+)/g)){
  const v=fx[m[1]];if(v!=null)fs.writeFileSync(m[1],typeof v==='string'?v:JSON.stringify(v));
}`);
  fs.writeFileSync(sta, `#!/usr/bin/env node
const fs=require('fs');const a=process.argv.slice(2);
if(a[0]==='-version'){console.log('2.6.0');process.exit(0);}
const tcl=fs.readFileSync(a.at(-1),'utf8');
if(!fs.existsSync('constraints.sdc')||!fs.existsSync('cells.lib')||!tcl.includes('link_design rv32i_core')||(tcl.includes('read_vcd')&&!fs.existsSync('activity.vcd'))){console.log('Error: missing inputs');process.exit(1);}
process.stdout.write(fs.readFileSync(${JSON.stringify(log)},'utf8'));`);
  fs.chmodSync(yosys, 0o755); fs.chmodSync(sta, 0o755);
  return {yosys, sta};
}

(async () => {
  console.log('eda-flow parsers');
  const lib = eda.demoLiberty(), info = eda.libertyInfo(lib);
  const depth = [...lib].reduce((d, c) => d < 0 ? d : d + (c === '{') - (c === '}'), 0);
  check('demo Liberty is balanced, labelled and has two sequential cells',
    depth === 0 && /Not a foundry library/.test(lib) && info.cells === 13 && info.sequential.size === 2 &&
    info.sequential.has('DFF_X1') && info.sequential.has('DFFR_X1') && !info.sequential.has('MUX2_X1'));
  const ys = eda.yosysScript('rv32i_core', {id: 'demo', demo: true}, {periodNs: 10});
  check('Yosys script separates generic statistics from technology mapping',
    ys.indexOf('generic.json') < ys.indexOf('dfflibmap') && /abc -liberty cells\.lib -D 10000/.test(ys) && /hilomap/.test(ys) &&
    !/hilomap/.test(eda.yosysScript('top', {id: 'lib1'}, {})) && !/dfflibmap/.test(eda.yosysScript('top', null, {})));
  check('top module prefers rv32i_core, else the last module',
    eda.topOf('module a; endmodule\nmodule rv32i_core; endmodule\nmodule z; endmodule') === 'rv32i_core' &&
    eda.topOf('module sheet_a; endmodule\nmodule top_b; endmodule') === 'top_b');
  const stat = eda.parseStat(FIXTURES['generic.json']);
  check('generic statistics count flops, muxes and modules',
    stat.cells === 1500 && stat.flops === 200 && stat.muxes === 250 && stat.modules.map(m => m.name).join() === 'rv32i_core,sheet_alu');
  const mapped = eda.parseStat(FIXTURES['mapped.json'], info.sequential);
  check('mapped statistics use Liberty sequential cells and area', mapped.flops === 200 && mapped.muxes === 90 && mapped.area === 4321.5);
  const inf = eda.inferred(eda.parseStat(FIXTURES['coarse.json']));
  check('coarse netlist reports inferred arithmetic and memory',
    inf.adders === 3 && inf.multipliers === 1 && inf.shifters === 2 && inf.comparators === 12 && inf.muxes === 44 &&
    inf.registers === 10 && inf.memories === 1 && inf.memoryBits === 1024);
  const xref = eda.crossReference(FIXTURES['netlist.json']);
  check('cross reference maps cells to every RTL source line',
    xref.lines[120].n === 2 && xref.lines[96].n === 1 && xref.lines[120].t.$_XOR_ === 1 && xref.cells.length === 3 && xref.cells[0][3] === 120);
  check('fanout prefers public net names and keeps their RTL line',
    xref.fanout[0].net === 'ex_a[0]' && xref.fanout[0].fanout === 3 && xref.fanout[0].line === 80);
  const diags = eda.diagnostics('Warning: Replacing memory. See design.sv:44.3-44.20\nWarning: Replacing memory. See design.sv:44.3-44.20\ndesign.sv:3: ERROR: syntax error\nWarning: no location');
  check('Yosys warnings and errors keep RTL line and column, without duplicates',
    diags.length === 3 && diags[0].line === 44 && diags[0].col === 3 && diags[1].kind === 'error' && diags[1].line === 3 && diags[2].line === null);

  const index = eda.nameIndex(FIXTURES['mapped-netlist.json']);
  const t = eda.parseTiming(STA_LOG, index, 10);
  const p = t.setup[0];
  check('setup summary reads worst slack, TNS and violating endpoints',
    t.wns === -0.21 && t.whs === 2.06 && t.tns === -0.27 && t.violating === 2 && t.endpoints === 3 && t.unconstrained === 2 && t.limitViolations === 1);
  check('fmax follows the clock period and worst setup slack', Math.abs(t.fmaxMhz - 1000 / 10.21) < 1e-9 && t.stage === 'pre-layout');
  check('critical path keeps pins, cells, delays and arrival in order',
    p.points.length === 9 && p.points.map(x => x.inst).join() === '_812_,_812_,_300_,_300_,_410_,_410_,_520_,_520_,_901_' &&
    p.points[5].incr === 6.81 && p.points[5].time === 8.37 && p.points[5].edge === 'rise' && p.points[3].edge === 'fall' &&
    p.arrival === 9.9 && p.required === 9.69 && p.slack === -0.21 && !p.met && p.setup === -0.11 && p.uncertainty === -0.2);
  check('net rows attach fanout, capacitance and net name to the driving pin',
    p.points[1].net === 'ex_a[3]' && p.points[1].fanout === 6 && p.points[1].cap === 0.012 && p.points[1].slew === 0.16 && p.points[2].fanout === null);
  check('path points map back to RTL through cells or nets',
    p.points[0].line === 169 && p.points[1].line === 169 && p.points[5].line === 120 && p.points[3].line === null);
  const h = t.hold[0];
  check('hold report without extra fields parses input ports',
    h.type === 'min' && h.slack === 2.06 && h.met && h.points[0].cell === 'in' && h.points[1].incr === 0.09 && h.setup === 0.03);
  check('power totals carry their activity basis', t.power.total === 1.6e-3 && /default activity/.test(t.power.basis));
  check('endpoint slack is indexed for revision comparison', t.endpointSlack['_901_/D'] === -0.21 && t.slackHistogram.length === 3);
  const sta = eda.staScript('rv32i_core', 10);
  check('STA script falls back to older report_checks options', /-group_path_count 10/.test(sta) && /-group_count 10/.test(sta) && /read_sdc constraints\.sdc/.test(sta));

  console.log('\nfanout buffering');
  {
    const pins = eda.libertyPins(eda.demoLiberty());
    check('the plain buffer is found from the library, not by name', pins.buffer && pins.buffer.cell === 'BUF_X1' && pins.buffer.in === 'A' && pins.buffer.out === 'Y' &&
      pins.outputs.get('DFF_X1').has('Q') && !pins.outputs.get('DFF_X1').has('D'));
    const sky = eda.libertyPins('library (x) { cell (sky130_fd_sc_hd__clkbuf_16) { area : 20; pin (A) { direction : input; } pin (X) { direction : output; function : "A"; } }\n' +
      'cell (sky130_fd_sc_hd__buf_4) { area : 7.5; pin (A) { direction : input; } pin (X) { direction : output; function : "A"; } }\n' +
      'cell (sky130_fd_sc_hd__buf_8) { area : 15; pin (A) { direction : input; } pin (X) { direction : output; function : "(A)"; } }\n' +
      'cell (sky130_fd_sc_hd__inv_2) { area : 3.75; pin (A) { direction : input; } pin (Y) { direction : output; function : "!A"; } } }');
    check('clock buffers and inverters are not used; drive strength 8 is preferred', sky.buffer.cell === 'sky130_fd_sc_hd__buf_8');
    // One net with 25 loads (one escaped name), one with 3.
    const loads = Array.from({length: 25}, (_, i) => '  INV_X1 u' + i + ' (\n    .A(' + (i === 7 ? '\\big[0] ' : '\\big[0] ') + '),\n    .Y(o' + i + ')\n  );').join('\n');
    const small = Array.from({length: 3}, (_, i) => '  INV_X1 s' + i + ' (\n    .A(n1),\n    .Y(p' + i + ')\n  );').join('\n');
    const net = 'module t(input clk, output y);\n  wire n1;\n  DFF_X1 f (\n    .CK(clk),\n    .D(y),\n    .Q(\\big[0] )\n  );\n' + loads + '\n' + small + '\nendmodule\n';
    const r = eda.bufferFanout(net, pins, 10);
    const fan = {}; for (const m of r.netlist.matchAll(/\.(?:A|D)\(([^()]*)\)/g)) fan[m[1].trim()] = (fan[m[1].trim()] || 0) + 1;
    check('a net with 25 loads is split under three buffers and no net keeps more than 10 loads',
      r.buffers === 3 && r.nets === 1 && fan['\\big[0]'] === 3 && fan.n1 === 3 && Object.values(fan).every(n => n <= 10) && /\.A\(\\big\[0\] \)/.test(r.netlist), JSON.stringify(fan));
    const wide = eda.bufferFanout(net.replace(/u(\d+)/g, 'u$1'), pins, 2);
    const fan2 = {}; for (const m of wide.netlist.matchAll(/\.(?:A|D)\(([^()]*)\)/g)) fan2[m[1].trim()] = (fan2[m[1].trim()] || 0) + 1;
    check('buffer trees grow levels until every net is within the limit', Object.values(fan2).every(n => n <= 2), JSON.stringify(fan2));
    check('a netlist within the limit is returned unchanged', eda.bufferFanout(net, pins, 30).netlist === net);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-pdk-'));
    try {
      const rel = 'sky130A/libs.ref/sky130_fd_sc_hd/lib/sky130_fd_sc_hd__tt_025C_1v80.lib';
      fs.mkdirSync(path.join(root, 'sky130-abc', path.dirname(rel)), {recursive: true});
      fs.writeFileSync(path.join(root, 'sky130-abc', rel), 'library (x) {}');
      check('cell libraries are found in a volare-style folder per PDK version',
        eda.findCellLibrary('sky130', [root]) === path.join(root, 'sky130-abc', rel) && eda.findCellLibrary('gf180', [root]) === null);
    } finally { fs.rmSync(root, {recursive: true, force: true}); }
  }

  console.log('\neda-flow runner with fixture tools');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-eda-test-'));
  try {
    const bins = fakeTools(dir);
    const gz = path.join(dir, 'tiny.lib.gz');
    fs.writeFileSync(gz, zlib.gzipSync('library (tiny) { cell (INVX1) { area : 1; pin (A) { direction : input; } } cell (DFFX1) { area : 4; ff (IQ,IQN) { next_state : "D"; clocked_on : "CK"; } } }'));
    const libs = eda.discoverLibraries([gz, path.join(dir, 'missing.lib')], []);
    check('library discovery keeps demo first and skips missing files', libs.length === 2 && libs[0].demo && libs[1].name === 'tiny.lib');
    const env = {...bins, libraries: libs};
    const sv = 'module rv32i_core(input clk);\nendmodule\n';
    const g = eda.runFlow({sv}, env);
    check('generic run reports cells, depth, inferred resources and diagnostics',
      g.ok && g.mapping === 'generic' && !g.library && g.generic.cells === 1500 && g.generic.logicDepth === 28 &&
      g.inferred.memoryBits === 1024 && g.diagnostics.length === 2 && g.diagnostics[0].line === 44 && !g.timing && g.reports['generic.v']);
    const m = eda.runFlow({sv, library: 'lib1', timing: true, periodNs: 10, sdc: 'create_clock -period 10 [get_ports clk]\n'}, env);
    check('technology mapping decompresses Liberty and reports area',
      m.ok && m.mapping === 'technology' && m.library.name === 'tiny' && m.mapped.areaUm2 === 4321.5 && m.mapped.cells === 910 && m.mapped.muxes === 90);
    check('timing run returns paths, summary, reports and identities',
      m.timing && m.timing.wns === -0.21 && m.timing.setup[0].points[5].line === 120 && m.reports['timing.log'] &&
      m.reports['constraints.sdc'].includes('create_clock') && m.sdcSha256.length === 64 && m.rtlSha256.length === 64 && m.tools.sta === '2.6.0');
    const noClock = eda.runFlow({sv, library: 'demo', timing: true, sdc: '# empty'}, env);
    check('timing requires a clock and keeps synthesis results', noClock.ok && noClock.mapped && /clock/.test(noClock.timingError) && !noClock.timing);
    const bad = eda.runFlow({sv: 'module syntax_error\n'}, env);
    check('Yosys errors surface the RTL line without statistics', !bad.ok && /syntax error/.test(bad.error) && bad.diagnostics.some(d => d.line === 3) && !bad.generic);
    check('missing Yosys is reported, not thrown', eda.runFlow({sv}, {libraries: libs}).error === 'Yosys not found on PATH');
    let threw = false;
    try { eda.runFlow({sv, library: 'nope'}, env); } catch { threw = true; }
    check('unknown library ids are rejected', threw);

    console.log('\nformal-flow parser and runner');
    const fsv = '`ifdef FORMAL\nalways @* if (rst_n) begin\nassert(rf[0]==0);\nassert(pc[1:0]==0);\nassert(!(commit_valid && |trap));\nend\n`endif\nmodule rv32i_core(input clk, input rst_n); endmodule\n';
    const props = eda.formalProperties(fsv);
    check('formal properties are labelled with RTL lines from the FORMAL block',
      props.length === 3 && props[0].label === 'x0 remains zero' && props[0].line === 3 && props[2].line === 5 && props[2].label.includes('trap'));
    const okLog = eda.parseFormalLog('Executing SAT...\nSUCCESS!', props);
    check('formal SUCCESS marks every property pass', okLog.success && okLog.properties.every(p => p.status === 'pass'));
    const badLog = eda.parseFormalLog('ERROR: Assertion failed in rv32i_core (design.sv:3:1)\nCounterexample:\n  0: rst_n = 0\n  2: rf0 = 7', props);
    check('formal failure identifies the property, others stay unknown, steps parse',
      !badLog.success && badLog.properties[0].status === 'fail' && badLog.properties[1].status === 'unknown' && badLog.steps.length === 2 && badLog.steps[1].cycle === 2);
    const fr = eda.runFormal({sv: fsv, depth: 4}, bins);
    check('runFormal fixture pass carries bounded depth and identity', fr.ok && fr.success && fr.bounded && fr.depth === 4 && fr.rtlSha256.length === 64 && fr.reports['formal.ys'].includes('-prove-asserts'));
    const frBad = eda.runFormal({sv: fsv + '// MODEL_FAIL x0\n'}, bins);
    check('runFormal fixture failure maps line 3 property with counterexample steps', frBad.ok && !frBad.success && frBad.properties[0].status === 'fail' && frBad.properties[1].status === 'unknown' && frBad.counterexample.length === 2);
    check('missing Yosys formal is reported, not thrown', eda.runFormal({sv: fsv}, {}).error === 'Yosys not found on PATH');

    console.log('\nactivity-based power');
    const vcdSample = '$timescale 1ns $end\n$scope module tb $end\n$scope module dut $end\n$var wire 1 ! clk $end\n$var wire 8 " result [7:0] $end\n$upscope $end\n$upscope $end\n$enddefinitions $end\n#0\n0!\n#5\n1!\nb101 "\n#10\n0!\nb111 "\n';
    const parsed = _parseVcd(vcdSample);
    check('VCD parser counts transitions per scoped signal', parsed.transitions === 5 && parsed.signals === 2 && parsed.top[0].name === 'tb.dut.clk' && parsed.top[0].transitions === 3);
    const actRun = eda.runFlow({sv, library: 'demo', timing: true, periodNs: 10, sdc: 'create_clock -period 10 [get_ports clk]\n', activityVcd: vcdSample, activityBasis: 'VCD toggle activity from Icarus simulation'}, env);
    check('timing run with VCD activity labels power basis and writes activity file',
      actRun.timing && /VCD toggle activity/.test(actRun.timing.power.basis) && actRun.activity.bytes === vcdSample.length && actRun.reports['timing.tcl'].includes('set_power_activity'));
    const noAct = eda.runFlow({sv, library: 'demo', timing: true, periodNs: 10, sdc: 'create_clock -period 10 [get_ports clk]\n'}, env);
    check('timing without activity keeps default power basis and no activity file commands',
      noAct.timing && /default activity/.test(noAct.timing.power.basis) && !noAct.reports['timing.tcl'].includes('read_vcd'));
    const fakeIcarus = path.join(dir, 'iverilog'), fakeVvp = path.join(dir, 'vvp');
    fs.writeFileSync(fakeIcarus, '#!/usr/bin/env node\nprocess.exit(0);\n');
    fs.writeFileSync(fakeVvp, '#!/usr/bin/env node\nconst fs=require("fs");\nfs.writeFileSync("rtl.vcd", ' + JSON.stringify(vcdSample) + ');\nconsole.log("PASS fixture cycles=3");\n');
    fs.chmodSync(fakeIcarus, 0o755); fs.chmodSync(fakeVvp, 0o755);
    const vsrv = createBridgeServer({iverilog: fakeIcarus, vvp: fakeVvp});
    await new Promise(r => vsrv.listen(0, '127.0.0.1', r));
    try {
      const vbase = 'http://127.0.0.1:' + vsrv.address().port;
      const vres = await (await fetch(vbase + '/verify-sv', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({sv, tb: 'module tb; endmodule', activity: true})})).json();
      const sim = vres.stages.simulation;
      check('verify-sv captures VCD activity and stores it for /synth',
        sim.status === 'pass' && sim.activityId && sim.activity.transitions === 5 && sim.activity.basis.includes('VCD') && !!vsrv._store.getVcd(sim.activityId));
    console.log('\nverify caching and signoff pipeline');
    const csrv = createBridgeServer({yosys: bins.yosys, sta: bins.sta, iverilog: fakeIcarus, vvp: fakeVvp, liberty: gz, storeDir: path.join(dir, 'cache-store')});
    await new Promise(r => csrv.listen(0, '127.0.0.1', r));
    try {
      const cbase = 'http://127.0.0.1:' + csrv.address().port;
      const uniq = '// cache-test-' + Date.now() + '\n';
      const payload = {sv: uniq + sv, tb: 'module tb; endmodule', activity: true};
      const post = async (url, body) => (await fetch(cbase + url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})).json();
      const first = await post('/verify-sv', payload);
      const second = await post('/verify-sv', payload);
      check('identical verify is served from hash-keyed stage cache',
        first.stages.simulation.status === 'pass' && !first.stages.simulation.cached &&
        second.stages.simulation.cached === true && second.stages.simulation.activityId === first.stages.simulation.activityId);
      const edited = await post('/verify-sv', {...payload, tb: 'module tb; // edited\nendmodule'});
      check('changed testbench misses the simulation cache', edited.stages.simulation.cached !== true);
      const sign = await post('/signoff-run', {sv: fsv, tb: 'module tb; endmodule', activity: true,
        programs: [{name: 'prog1', sv: fsv, tb: 'module tb; endmodule'}],
        synth: {library: 'demo', timing: true, periodNs: 10, sdc: 'create_clock -period 10 [get_ports clk]\n'},
        formal: {depth: 4}});
      const byId = Object.fromEntries(sign.stages.map(s => [s.id + ':' + s.label, s.status]));
      check('signoff-run chains verify, suite, synth and formal with summaries',
        sign.ok === true && byId['verify:Verify current program'] === 'pass' && byId['suite:prog1'] === 'pass' &&
        byId['synth:Synthesize + timing'] === 'pass' && byId['formal:Formal (bounded)'] === 'pass' &&
        sign.stages.find(s => s.id === 'synth').detail.cells === 1500);
      const signBad = await post('/signoff-run', {sv: fsv, tb: 'module tb; endmodule', programs: [{name: 'broken', sv: fsv}]});
      check('signoff-run isolates a failing suite program and reports overall failure',
        signBad.ok === false && signBad.stages.find(s => s.label === 'broken').status === 'fail');
      const snaps = await (await fetch(cbase + '/snapshots')).json();
      check('signoff-run auto-snapshots are listed', snaps.snapshots.some(s => s.id === sign.snapshotId) && snaps.snapshots.length >= 2);
      const manual = await post('/snapshot', {ok: false, rtlSha256: 'x', stages: [
        {id: 'suite', label: 'prog1', status: 'fail', detail: {traceFrames: 99}},
        {id: 'synth', label: 'Synthesize + timing', status: 'pass', detail: {cells: 1400}}]});
      const diff = await post('/diff-snapshots', {a: sign.snapshotId, b: manual.id});
      const row1 = diff.rows.find(r => r.label === 'prog1');
      check('snapshot diff reports status transitions and frame deltas',
        diff.ok !== false && row1.bStatus === 'fail' && row1.frameDelta === 99 - row1.aFrames && diff.regressions === 1);
      const shaFsv = require('node:crypto').createHash('sha256').update(fsv).digest('hex');
      const rtlRes = await (await fetch(cbase + '/rtl/' + shaFsv)).json();
      check('RTL source is retrievable by content hash', rtlRes.sv && rtlRes.sv.includes('module rv32i_core'));
      const missing = await (await fetch(cbase + '/rtl/' + '0'.repeat(64))).json();
      const jobStart = await post('/formal-job', {sv: fsv, depth: 4, perProperty: true});
      let job = null;
      for (let i = 0; i < 50 && (!job || job.status === 'running'); i++) {
        await new Promise(r => setTimeout(r, 100));
        job = await (await fetch(cbase + '/formal-job?id=' + jobStart.id)).json();
      }
      const slowStart = await post('/formal-job', {sv: fsv + '// SLOW_FORMAL\n', depth: 4});
      await new Promise(r => setTimeout(r, 300));
      const cancelRes = await post('/formal-job-cancel', {id: slowStart.id});
      let slowJob = null;
      for (let i = 0; i < 30 && (!slowJob || slowJob.status === 'running'); i++) {
        await new Promise(r => setTimeout(r, 100));
        slowJob = await (await fetch(cbase + '/formal-job?id=' + slowStart.id)).json();
      }
      check('formal job cancel terminates a running proof quickly',
        slowJob.status === 'done' && slowJob.result.success === false);
      const jobList = await (await fetch(cbase + '/jobs')).json();
      check('jobs list endpoint reports recent formal jobs', Array.isArray(jobList.jobs) && jobList.jobs.length >= 1 && jobList.jobs[0].kind === 'formal');
      check('async formal job completes and stays pollable while other endpoints respond',
        jobStart.status === 'running' && job.status === 'done' && job.result.ok && job.result.perProperty &&
        job.result.properties.map(x => x.status).join() === 'fail,pass,pass');
      const shaCur = require('node:crypto').createHash('sha256').update(uniq + sv).digest('hex');
      const review2 = await post('/review', {revision: {name: 'enriched', rtlSha256: shaFsv, cells: 1}, currentRtlSha256: shaCur});
      check('review export enriches snapshots from the bridge store', review2.markdown.includes(sign.snapshotId));
      const savedKeep = process.env.WB_STORE_KEEP;
      process.env.WB_STORE_KEEP = '2';
      const kstore = createStore(path.join(dir, 'keep-store'));
      kstore.storeTrace([{cycle: 1}]); kstore.storeTrace([{cycle: 2}]); kstore.storeTrace([{cycle: 3}]);
      if (savedKeep === undefined) delete process.env.WB_STORE_KEEP; else process.env.WB_STORE_KEEP = savedKeep;
      check('WB_STORE_KEEP bounds retention', kstore.counts().traces === 2);
      const ana = icSnapshotSummary({mode: 'analytical-only', ota: {topo: 'miller', targetGain: 60},
        margins: [{limit: 'Gain', target: '≥ 60 dB', nominal: '65 dB', worst: '62 dB', margin: '2 dB', meets: true, corner: 'TT'}, {limit: 'GBW', target: '≥ 40 MHz', nominal: '50 MHz', worst: '38 MHz', margin: '-2 MHz', meets: false, corner: 'SS'}]});
      check('IC summary parses analytical margin rows', ana.ok === false && ana.margins.length === 2 && ana.margins[0].margin === 2);
      const ng = icSnapshotSummary({mode: 'ngspice-pvt-signoff', allPass: false, ota: {topo: 'folded'},
        corners: [{corner: 'TT', pass: true, gainDb: 66, gbwMhz: 45, pmDeg: 62}, {corner: 'SS', pass: false, gainDb: 58, gbwMhz: 39, pmDeg: 55}]});
      check('IC summary extracts ngspice worst corners', ng.worstGainDb === 58 && ng.worstGbwMhz === 39 && ng.worstPmDeg === 55 && ng.cornersPass === 1 && ng.ok === false);
      const signIc = await post('/signoff', {spec: 'SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW'});
      const icList = await (await fetch(cbase + '/ic-snapshots')).json();
      check('IC signoff auto-snapshots and lists', !!signIc.icSnapshotId && icList.snapshots.some(s => s.id === signIc.icSnapshotId));
      const icDiff = await post('/ic-diff', {a: signIc.icSnapshotId, b: signIc.icSnapshotId});
      check('IC diff of identical snapshots has zero/null deltas', icDiff.a.id === signIc.icSnapshotId && icDiff.worstGainDbDelta === 0 || icDiff.worstGainDbDelta === null);
      const reviewIc = await post('/review', {revision: {name: 'x', rtlSha256: shaFsv}, currentRtlSha256: shaCur, icSnapshotId: signIc.icSnapshotId});
      check('review export embeds IC signoff section from snapshot', reviewIc.markdown.includes('## IC PVT signoff') && reviewIc.markdown.includes('mode:'));
      const pdn = pdnProposal({dynLogicMw: 60, clkMw: 15, sramDynMw: 10, leakMw: 5, vdd: 1.8, vin: 3.3});
      check('PDN proposal derives current, impedance and regulator from CPU power',
        Math.abs(pdn.avgMa - 50) < 0.01 && pdn.targetImpedanceMohm > 0 && pdn.regulator.type === 'buck' && pdn.bulkCapacitanceUf > 0);
      const pdnHttp = await post('/pdn-proposal', {totalMw: 1800, vdd: 0.9});
      check('PDN proposal endpoint answers over HTTP', pdnHttp.ok && pdnHttp.avgMa === 2000 && pdnHttp.regulator.type === 'buck');
      const {spawn: spawnAsync} = require('node:child_process');
      const cliJson = args => new Promise((resolve, reject) => {
        const ch = spawnAsync('node', ['scripts/ic-cli.cjs', ...args], {cwd: path.join(__dirname, '..')});
        let out = '', err = '';
        ch.stdout.on('data', d => out += d); ch.stderr.on('data', d => err += d);
        ch.on('error', reject); ch.on('close', code => code === 0 ? resolve(JSON.parse(out)) : reject(new Error(err || ('exit ' + code))));
      });
      const cliPdn = await cliJson(['pdn', '--totalMw', '90', '--vdd', '1.8']);
      check('ic-cli pdn verb matches bridge proposal', cliPdn.ok && cliPdn.avgMa === 50);
      const cliPort = String(csrv.address().port);
      const cliJobs = await cliJson(['jobs', '--port', cliPort]);
      const cliSnaps = await cliJson(['snapshots', '--port', cliPort]);
      const cliPrune = await cliJson(['prune', '--port', cliPort, '--keep', '2']);
      check('ic-cli jobs/snapshots/prune verbs talk to the bridge',
        Array.isArray(cliJobs.jobs) && cliJobs.jobs.length >= 1 && Array.isArray(cliSnaps.ic) && cliSnaps.ic.some(s => s.id === signIc.icSnapshotId) && cliPrune.ok === true);
      const health2 = await (await fetch(cbase + '/health')).json();
      check('health reports last STA power basis', !!health2.lastPowerBasis && /activity/.test(health2.lastPowerBasis.basis));
      const pruned = await post('/store-prune', {keep: 1});
      check('store-prune bounds retention on demand', pruned.ok && pruned.counts.vcds <= 1 && pruned.counts.snapshots >= 1);
      csrv._store.putSource(shaCur, uniq + sv);
      const review = await post('/review', {revision: {name: 'prefix adder', rtlSha256: shaFsv, cells: 900, area: 1200, depth: 20, wns: 0.5, fmax: 120},
        currentRtlSha256: shaCur,
        formal: {depth: 6, perProperty: false, properties: [{label: 'x0 remains zero', status: 'pass'}]}});
      check('review export composes metrics, formal verdicts and RTL diff',
        review.ok && review.markdown.includes('# Design review: prefix adder') && review.markdown.includes('WNS (ns) | 0.5') &&
        review.markdown.includes('X0 REMAINS ZERO: PASS'.toLowerCase()) === false && review.markdown.includes('x0 remains zero: PASS'));
      check('unknown RTL hash 404s cleanly', !!missing.error);
    } finally { csrv.close(); }
    } finally { vsrv.close(); }

    console.log('\nFSM parser and per-property formal');
    const fsmSv = 'localparam [1:0] IDLE=0, RUN=1, DONE=2, DEAD=3;\nreg [1:0] state;\nalways @(posedge clk) begin\n if (!rst_n) state <= IDLE;\n else case (state)\n  IDLE: if (start) state <= RUN;\n  RUN: if (done) state <= DONE;\n  DONE: state <= IDLE;\n  DEAD: state <= IDLE;\n endcase\nend\n';
    const machines = eda.parseFsm(fsmSv);
    check('FSM parser finds states, reset target and transitions',
      machines.length === 1 && machines[0].reg === 'state' && machines[0].initial === 'IDLE' &&
      machines[0].states.map(x => x.name).join() === 'IDLE,RUN,DONE,DEAD' &&
      machines[0].transitions.map(x => x.from + '>' + x.to).join() === 'IDLE>RUN,RUN>DONE,DONE>IDLE,DEAD>IDLE');
    check('FSM parser flags states no transition reaches as unreachable',
      machines[0].states.find(x => x.name === 'DEAD').unreachable === true && machines[0].states.find(x => x.name === 'RUN').unreachable === false);
    check('FSM parser finds nothing in a stateless module', eda.parseFsm('module m; wire x; endmodule').length === 0);
    check('FSM parser handles comma-separated localparam declarations',
      machines[0].states.find(x => x.name === 'RUN').value === '1' && machines[0].states.find(x => x.name === 'IDLE').line > 3);
    const masked = eda.maskAssertions(fsv, 1);
    check('maskAssertions keeps only the chosen assertion and preserves line count',
      masked.includes('assert(pc[1:0]==0)') && !masked.includes('assert(rf[0]==0)') && masked.split('\n').length === fsv.split('\n').length);
    const pp = eda.runFormal({sv: fsv, depth: 4, perProperty: true}, bins);
    check('per-property formal proves each assertion independently',
      pp.ok && pp.perProperty && !pp.success && pp.properties.map(x => x.status).join() === 'fail,pass,pass' && /@@PROP 0/.test(pp.reports['formal.log']));

    const storeDir = path.join(dir, 'store');
    const st1 = createStore(storeDir);
    const tid2 = st1.storeTrace([{cycle: 1, bus: ['1']}]);
    const vid2 = st1.storeVcd(vcdSample);
    const st2 = createStore(storeDir);
    check('trace/VCD store persists across bridge restarts',
      st2.getTrace(tid2)?.[0].cycle === 1 && st2.getVcd(vid2) === vcdSample && st2.counts().traces >= 1);
    check('store rejects unknown ids without path traversal', st2.getTrace('../etc/passwd') === null && st2.getVcd('..%2f') === null);

    console.log('\ndesign-space sweep');
    const sweep = eda.runDse({runs: [
      {name: 'generic', sv},
      {name: 'demo timing', sv, library: 'demo', timing: true, periodNs: 10, sdc: 'create_clock -period 10 [get_ports clk]\n'},
      {name: 'broken', sv: 'module syntax_error\n'}
    ]}, env);
    check('runDse summarizes ok runs and isolates failures',
      sweep.ok && sweep.results.length === 3 && sweep.results[0].ok && sweep.results[0].cells === 1500 &&
      sweep.results[1].ok && sweep.results[1].fmaxMhz > 0 && sweep.results[1].areaUm2 === 4321.5 &&
      !sweep.results[2].ok && /syntax error/.test(sweep.results[2].error));
    check('runDse rejects empty sweeps', (() => { try { eda.runDse({runs: []}, env); return false; } catch { return true; } })());

    const srv = createBridgeServer({yosys: bins.yosys, sta: bins.sta, liberty: gz, pdkRoots: []});
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    try {
      const base = 'http://127.0.0.1:' + srv.address().port;
      const health = await (await fetch(base + '/health')).json();
      const res = await (await fetch(base + '/synth', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({sv, library: 'demo', timing: true, periodNs: 10, sdc: 'create_clock -period 10 [get_ports clk]'})})).json();
      check('bridge advertises Yosys, OpenSTA and libraries without file paths',
        health.yosys && health.sta && health.libraries.length === 2 && !JSON.stringify(health).includes(dir));
      check('bridge /synth runs the demo library flow', res.ok && res.library.demo && res.timing.violating === 2);
      const fres = await (await fetch(base + '/formal', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({sv: fsv, depth: 6})})).json();
      check('bridge /formal returns bounded property results', fres.ok && fres.success && fres.properties.length === 3 && fres.depth === 6);
      const frames = Array.from({length: 4500}, (_, i) => ({cycle: i + 1, bus: ['1', '0']}));
      const tid = _storeTrace(frames);
      const page1 = await (await fetch(base + '/trace?id=' + tid + '&from=4000&to=9999')).json();
      const page2 = await (await fetch(base + '/trace?id=nope')).json();
      check('bridge /trace pages stored frames and follows the requested window', page1.total === 4500 && page1.frames.length === 500 && page1.frames[0].cycle === 4001 && page2.error);
      check('health advertises formal capability', health.formal === true);
      const fsmRes = await (await fetch(base + '/fsm', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({sv: fsmSv})})).json();
      check('bridge /fsm returns parsed machines without tools', fsmRes.ok && fsmRes.machines.length === 1 && fsmRes.machines[0].states.length === 4);
    } finally { srv.close(); }

    // Layout sign-off: the report parsers, and the bridge route without tools, where every stage says what it skipped.
    const lf = require('./layout-flow.cjs'), icCtx = require('./ic-cli.cjs').loadIcRuntime();
    const drc = lf.parseDrc('DRC errors: 3\nMetal2 spacing < 0.14um (met2.2): 2\nVia1 enclosure (via.4a): 1\n');
    check('layout DRC report gives the count and each rule', drc.errors === 3 && drc.rules.length === 2 && drc.rules[0].rule === 'Metal2 spacing < 0.14um (met2.2)' && drc.rules[1].count === 1);
    check('a DRC report without a count is not read as clean', lf.parseDrc('').errors === null);
    const lvsOk = lf.parseLvs('Final result: Circuits match uniquely.\n'), lvsSize = lf.parseLvs('Circuits match uniquely with property errors.\n'),
      lvsWire = lf.parseLvs('Netlists do not match.\n');
    check('LVS passes only on a unique match without property errors',
      lvsOk.match && !lvsSize.match && /property errors/.test(lvsSize.detail) && !lvsWire.match && /do not match/.test(lvsWire.detail) && !lf.parseLvs('').match);
    const par = lf.parseParasitics('.subckt p B GA GB\nC0 GA GB 1.5f\nC1 GA B 2e-15\nC2 GB B 0.002p\nX0 a b c d nfet w=1 l=1\n.ends\n');
    check('extracted capacitors convert to fF and sum per pin',
      par.caps.length === 3 && par.caps[0].fF === 2 && Math.abs(par.totals.GA - 3.5) < 1e-9 && Math.abs(par.totals.B - 4) < 1e-9);
    const lsrv = createBridgeServer({pdkRoots: [], layoutTools: {magic: null, netgen: null, ngspice: null, pdkRoot: null}});
    await new Promise(r => lsrv.listen(0, '127.0.0.1', r));
    try {
      const lbase = 'http://127.0.0.1:' + lsrv.address().port, post = body => fetch(lbase + '/layout-run', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
      const health = await (await fetch(lbase + '/health')).json();
      check('bridge health reports the layout tools', health.magic === false && health.netgen === false && health.layoutPdk === false);
      check('bridge /layout-run needs a design', (await post({})).status === 400);
      const r = await (await post({state: icCtx.icSkyOtaPreset(), pattern: 'ABBA'})).json();
      const st = id => r.stages.find(s => s.id === id);
      check('without tools every layout stage is skipped with its reason and nothing claims a simulation',
        !r.ok && st('drc').status === 'skipped' && /magic not found/.test(st('drc').detail.error) && st('lvs').status === 'skipped' &&
        st('post').status === 'skipped' && r.evidence.source === 'none' && r.nf === 12 && r.w === 2 && r.l === 0.5);
      const gf = icCtx.icSkyOtaPreset(); icCtx.icApplyNode(gf, 'gf180');
      const rg = await (await post({state: gf})).json();
      check('a GF180 design is not laid out', !rg.ok && /SKY130 only/.test(rg.stages[0].detail.error));
      const cpost = body => fetch(lbase + '/cpu-synth', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
      const noCore = await cpost({}), rv64 = await cpost({state: {node: 'sky130', isa: 'RV64GC', stages: 5}}), n28 = await cpost({state: {node: 'n28', isa: 'RV32I', stages: 5}});
      check('bridge /cpu-synth needs a core it can build on foundry cells',
        noCore.status === 400 && rv64.status === 400 && /Estimates only/.test((await rv64.json()).error) && n28.status === 400 && /sky130 or gf180/.test((await n28.json()).error));
    } finally { lsrv.close(); }
    const tools = lf.findLayoutTools();
    if (tools.magic && tools.netgen && tools.ngspice && tools.pdkRoot) {
      const r = lf.runLayoutFlow(icCtx, icCtx.icSkyOtaPreset(), {tools}), st = id => r.stages.find(s => s.id === id);
      const sims = st('post').detail.sims || {}, par = st('parasitics')?.detail;
      check('installed Magic, Netgen and ngspice sign off the SKY130 input pair',
        r.ok && st('drc').detail.errors === 0 && st('lvs').detail.devices === 26 && r.evidence.source === 'foundry-model simulation', JSON.stringify(r.stages.map(s => [s.id, s.status])));
      check('the extracted layout is slower than the schematic and its pins load the pair evenly',
        sims.extracted.gbwMhz < sims.fingers.gbwMhz && par.gateMismatchPct < 5 && par.drainMismatchPct < 5, JSON.stringify({sims, par}));
      const cs = st('post').detail.corners;
      check('post-layout runs the five PVT corners at their supply and temperature',
        cs.length === 5 && cs.map(c => c.corner).join() === 'TT,FF,SS,FS,SF' && cs.every(c => c.extracted.gbwMhz < c.schematic.gbwMhz) &&
        r.evidence.corners === 5 && st('post').detail.layoutMisses.length === 0 && st('post').detail.designMisses.includes('pmDeg'));
      // A phase-margin target between the schematic (37.3 deg at TT) and the extracted layout (36.4 deg) is one the layout breaks.
      const tight = icCtx.icSkyOtaPreset(); tight.ota.targetPm = 36.9;
      const rt = lf.runLayoutFlow(icCtx, tight, {tools}), pt = rt.stages.find(s => s.id === 'post').detail;
      check('a target the schematic meets and the layout misses fails the sign-off and names the corner',
        !rt.ok && pt.layoutMisses.some(m => m.corner === 'TT' && m.metric === 'pmDeg') && /Layout breaks \d+ target/.test(lf.summary(rt)), JSON.stringify(pt.layoutMisses));
    } else console.log('  skip real Magic/Netgen layout sign-off (needs magic, netgen, ngspice and the SKY130 PDK)');

    // Real tools, when installed, must accept the generated scripts and demo library.
    const which = n => spawnSync('which', [n], {encoding: 'utf8'}).stdout.trim();
    const realY = which('yosys'), realS = which('sta');
    if (realY) {
      const counter = 'module rv32i_core(input clk, input rst_n, input [7:0] a, b, output reg [7:0] q);\n' +
        'always @(posedge clk) if (!rst_n) q <= 0; else q <= q + a * b;\nendmodule\n';
      const r = eda.runFlow({sv: counter, library: 'demo', timing: !!realS, periodNs: 5,
        sdc: 'create_clock -name clk -period 5 [get_ports clk]\nset_input_delay 1 -clock clk [get_ports {a b rst_n}]\nset_output_delay 1 -clock clk [all_outputs]\n'},
        {yosys: realY, sta: realS || null, libraries: eda.discoverLibraries()});
      check('installed Yosys maps the demo library', r.ok && r.generic.flops >= 8 && r.inferred.multipliers >= 1 && r.mapped.areaUm2 > 0, r.error);
      if (realS) check('installed OpenSTA reports a constrained critical path', r.timing && r.timing.setup.length > 0 && r.timing.setup[0].points.length > 2, r.timingError);
    } else console.log('  skip real Yosys/OpenSTA (not on PATH)');
    // The AI synthesis tool on the real cells: it closes the five-stage RV32I near its saved period and fails well below it.
    if (realY && realS && eda.findCellLibrary('sky130')) {
      const {runTool} = require('./tools.cjs');
      const loose = runTool('synthesize_cpu', {node: 'sky130', isa: 'RV32I', stages: 5, targetMhz: 85});
      // The tight run goes through the bridge, as the browser's Synthesize button sends it.
      const bsrv = createBridgeServer({pdkRoots: []});
      await new Promise(r => bsrv.listen(0, '127.0.0.1', r));
      let tight;
      try {
        const send = () => fetch('http://127.0.0.1:' + bsrv.address().port + '/cpu-synth', {method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({state: {node: 'sky130', isa: 'RV32I', stages: 5, forwarding: true, targetMhz: 200, bpred: 'bht2', simProg: 'sum10'}})});
        const first = send();
        await new Promise(r => setTimeout(r, 500));
        const second = await send();
        check('the bridge runs one CPU synthesis at a time', second.status === 409);
        tight = await (await first).json();
      } finally { bsrv.close(); }
      check('synthesize_cpu closes RV32I at 85 MHz, misses 200 MHz through the bridge, and labels both before placement',
        loose.closes && !tight.closes && tight.worstSlackNs < 0 && loose.evidence.source === 'synthesis before placement' && /before placement/.test(loose.evidence.says) &&
        tight.evidence.source === 'synthesis before placement' &&
        /^[a-z_]+\[\d+\]$|^[a-z_]+$/.test(loose.criticalPath.from) && loose.logicKge > 15 && loose.logicKge < 30, JSON.stringify([loose, tight.worstSlackNs]));
    } else console.log('  skip synthesize_cpu on real cells (needs yosys, sta and the SKY130 PDK)');
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }

  console.log('------------------------------------------------------------');
  console.log(passed + ' passed, ' + failed + ' failed');
  if (failed) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
