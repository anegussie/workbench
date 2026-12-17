#!/usr/bin/env node
// Yosys synthesis and OpenSTA static timing for the local bridge.
// The parsers are pure functions so they can be tested without the tools installed.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const {spawnSync, spawn} = require('node:child_process');

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');
const REPORT_LIMIT = 3_000_000;

// RTL location from a Yosys src attribute such as "design.sv:42.3-42.20|design.sv:7.1-7.9".
function srcLines(src) {
  return [...String(src || '').matchAll(/design\.sv:(\d+)(?:\.(\d+))?/g)].map(m => ({line: +m[1], col: +m[2] || 1}));
}

function diagnostics(log) {
  const seen = new Set(), rows = [];
  for (const line of String(log || '').split('\n')) {
    const kind = /^Warning:/.test(line) ? 'warning' : /\bERROR:/.test(line) ? 'error' : null;
    if (!kind || seen.has(line) || rows.length >= 200) continue;
    seen.add(line);
    const at = srcLines(line)[0];
    rows.push({kind, text: line.trim(), line: at?.line ?? null, col: at?.col ?? null});
  }
  return rows;
}

// Sequential cell names from a Liberty file (ff, latch and state-table groups).
function libertyInfo(text) {
  const cells = {}, sequential = new Set();
  const name = (text.match(/^\s*library\s*\(\s*"?([^")\s]+)/m) || [])[1] || 'library';
  const parts = text.split(/\bcell\s*\(\s*/).slice(1);
  for (const part of parts) {
    const cell = (part.match(/^"?([^")\s]+)/) || [])[1];
    if (!cell) continue;
    const area = part.match(/\barea\s*:\s*([\d.eE+-]+)/);
    cells[cell] = area ? +area[1] : null;
    if (/\b(?:ff|latch|ff_bank|latch_bank|statetable)\s*\(/.test(part.split(/\bpin\s*\(/)[0] + part)) sequential.add(cell);
  }
  return {name, cells: Object.keys(cells).length, sequential};
}

// Output pins of every cell, and the plain buffer to use for fanout repair: one input, an output whose function is
// that input, not a clock, delay, isolation or hold cell. Prefers drive strength 8, else the largest.
function libertyPins(text) {
  const outputs = new Map(), buffers = [];
  for (const part of text.split(/\bcell\s*\(\s*/).slice(1)) {
    const cell = (part.match(/^"?([^")\s]+)/) || [])[1];
    if (!cell) continue;
    const pins = [...part.matchAll(/\bpin\s*\(\s*"?(\w+)"?\s*\)\s*\{([\s\S]*?)(?=\bpin\s*\(|$)/g)].map(p => ({
      name: p[1], dir: (p[2].match(/\bdirection\s*:\s*"?(\w+)/) || [])[1], fn: (p[2].match(/\bfunction\s*:\s*"([^"]*)"/) || [])[1]}));
    outputs.set(cell, new Set(pins.filter(p => p.dir === 'output').map(p => p.name)));
    const ins = pins.filter(p => p.dir === 'input'), outs = pins.filter(p => p.dir === 'output');
    if (ins.length === 1 && outs.length === 1 && String(outs[0].fn).replace(/[\s()]/g, '') === ins[0].name &&
        !/clk|dly|lpflow|probe|hold|iso|ant/i.test(cell))
      buffers.push({cell, in: ins[0].name, out: outs[0].name, area: +(part.match(/\barea\s*:\s*([\d.eE+-]+)/) || [])[1] || 0});
  }
  const buffer = buffers.find(b => /_8$/.test(b.cell)) || buffers.sort((a, b) => b.area - a.area)[0] || null;
  return {outputs, buffer};
}

const FANOUT_LIMIT = 10;

// Split every net with more than maxFanout cell loads into a buffer tree, as placement tools do before timing.
// Synthesis leaves high-fanout nets (pipeline registers, enables, register-file selects) on one weak driver, so
// pre-layout timing without this reports delays no placed design would have. Works on Yosys `write_verilog -noexpr`.
function bufferFanout(netlist, pins, maxFanout = 10) {
  const buf = pins.buffer;
  if (!buf) return {netlist, buffers: 0, nets: 0, cell: null};
  const insts = [];
  for (const m of netlist.matchAll(/^([ \t]*)([\w$]+)\s+(\\\S+|[\w$]+)\s*\(\n([\s\S]*?)\n\s*\);/gm)) {
    const conns = [...m[4].matchAll(/\.(\w+)\(([^()]*)\)/g)].map(c => ({pin: c[1], net: c[2].trim()}));
    insts.push({start: m.index, end: m.index + m[0].length, indent: m[1], cell: m[2], name: m[3], conns});
  }
  const loads = new Map();
  insts.forEach((inst, i) => {
    const outs = pins.outputs.get(inst.cell);
    if (!outs) return;
    inst.conns.forEach((c, k) => {
      if (outs.has(c.pin) || !c.net || /^\d+'|^1'b/.test(c.net)) return;
      if (!loads.has(c.net)) loads.set(c.net, []);
      loads.get(c.net).push({i, k});
    });
  });
  const wires = [], added = [];
  let n = 0;
  const fresh = () => { const w = '_wbfo' + n + '_'; wires.push(w); return {w, b: '_wbfob' + n++ + '_'}; };
  // Each level drives at most maxFanout buffers; levels are added until the source net is within the limit.
  const split = (net, sinks, attach) => {
    if (sinks.length <= maxFanout) return;
    const level = [];
    for (let s = 0; s < sinks.length; s += maxFanout) {
      const b = fresh();
      sinks.slice(s, s + maxFanout).forEach(sink => attach(sink, b.w));
      level.push(b);
    }
    level.forEach(b => { b.in = net; added.push(b); });
    split(net, level, (b, w) => { b.in = w; });
  };
  let nets = 0;
  for (const [net, list] of loads) if (list.length > maxFanout) {
    nets++;
    split(net, list, ({i, k}, w) => { insts[i].conns[k].net = w; });
  }
  if (!added.length) return {netlist, buffers: 0, nets: 0, cell: buf.cell};
  const ref = net => net + (net.startsWith('\\') ? ' ' : '');
  let out = '', pos = 0;
  for (const inst of insts) {
    out += netlist.slice(pos, inst.start) + inst.indent + inst.cell + ' ' + inst.name + ' (\n' +
      inst.conns.map(c => '    .' + c.pin + '(' + ref(c.net) + ')').join(',\n') + '\n  );';
    pos = inst.end;
  }
  out += netlist.slice(pos);
  out = out.slice(0, insts[0].start) + wires.map(w => '  wire ' + w + ';\n').join('') + out.slice(insts[0].start);
  const cells = added.map(b => '  ' + buf.cell + ' ' + b.b + ' (\n    .' + buf.in + '(' + ref(b.in) + '),\n    .' + buf.out + '(' + b.w + ')\n  );\n').join('');
  out = out.replace(/\nendmodule\s*$/, '\n' + cells + 'endmodule\n');
  return {netlist: out, buffers: added.length, nets, cell: buf.cell, areaUm2: added.length * buf.area};
}

const GENERIC_SEQ =/^\$_(?:S?DFF|DFFE|SDFF|ALDFF|DFFSR|DLATCH|SR)|^\$(?:a?dff|sdff|dffe|adffe|sdffe|sdffce|aldff|dffsr|dlatch|ff)\b/i;
const statModule = m => m ? {cells: m.num_cells ?? 0, wires: m.num_wires ?? 0, memories: m.num_memories ?? 0,
  memoryBits: m.num_memory_bits ?? 0, area: m.area ?? null, types: m.num_cells_by_type || {}} : null;
const cleanName = n => String(n).replace(/^\\/, '');

// Summary of a Yosys `stat -json` report.
function parseStat(json, sequential) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  const design = statModule(data.design) || {cells: 0, types: {}};
  const modules = Object.entries(data.modules || {}).map(([n, m]) => ({name: cleanName(n), ...statModule(m)}));
  let flops = 0, muxes = 0;
  for (const [type, n] of Object.entries(design.types)) {
    if (sequential ? sequential.has(type) || GENERIC_SEQ.test(type) : GENERIC_SEQ.test(type)) flops += n;
    if (/mux/i.test(type)) muxes += n;
  }
  return {...design, flops, muxes, modules};
}

// Word-level resources found before fine-grained mapping.
function inferred(coarse) {
  const t = coarse.types || {}, sum = re => Object.entries(t).filter(([k]) => re.test(k)).reduce((n, [, v]) => n + v, 0);
  return {adders: sum(/^\$(?:alu|add|sub|neg)$/), multipliers: sum(/^\$(?:mul|macc|macc_v2)$/), dividers: sum(/^\$(?:div|mod|divfloor|modfloor)$/),
    shifters: sum(/^\$(?:shl|shr|sshl|sshr|shift|shiftx)$/), comparators: sum(/^\$(?:lt|le|gt|ge|eq|ne|eqx|nex)$/),
    muxes: sum(/^\$(?:mux|pmux|bmux)$/), registers: sum(GENERIC_SEQ), memories: coarse.memories || sum(/^\$mem/),
    memoryBits: coarse.memoryBits || 0};
}

function parseDepth(text) {
  const all = [...String(text || '').matchAll(/Longest topological path in (\S+) \(length=(\d+)\)/g)];
  return all.length ? Math.max(...all.map(m => +m[2])) : null;
}

// Cells per RTL line and the highest fanout nets in a Yosys JSON netlist.
function crossReference(netlist, limit = 4000) {
  const lines = {}, nets = [], cells = [];
  for (const [modName, mod] of Object.entries(netlist.modules || {})) {
    const loads = new Map();
    for (const [cellName, cell] of Object.entries(mod.cells || {})) {
      const at = srcLines(cell.attributes?.src);
      for (const {line} of at) {
        const row = lines[line] ||= {n: 0, t: {}};
        row.n++; row.t[cell.type] = (row.t[cell.type] || 0) + 1;
      }
      if (cells.length < limit) cells.push([cleanName(cellName), cleanName(cell.type), cleanName(modName), at[0]?.line ?? null]);
      for (const [port, bits] of Object.entries(cell.connections || {})) {
        if (cell.port_directions?.[port] === 'output') continue;
        for (const b of bits) if (typeof b === 'number') loads.set(b, (loads.get(b) || 0) + 1);
      }
    }
    const named = new Map();
    for (const [n, net] of Object.entries(mod.netnames || {})) {
      net.bits.forEach((b, i) => {
        const prev = named.get(b);
        if (typeof b === 'number' && (!prev || prev.hidden && !net.hide_name))
          named.set(b, {name: cleanName(n) + (net.bits.length > 1 ? '[' + i + ']' : ''), hidden: !!net.hide_name, line: srcLines(net.attributes?.src)[0]?.line ?? null});
      });
    }
    for (const [bit, n] of loads) {
      const net = named.get(bit);
      nets.push({net: net?.name || 'bit ' + bit, module: cleanName(modName), fanout: n, line: net?.line ?? null});
    }
  }
  nets.sort((a, b) => b.fanout - a.fanout);
  return {lines, fanout: nets.slice(0, 15), cells, cellsTruncated: cells.length >= limit};
}

// Map instance and net names in a flattened netlist to RTL lines.
function nameIndex(netlist) {
  const cells = {}, nets = {};
  for (const mod of Object.values(netlist.modules || {})) {
    for (const [n, c] of Object.entries(mod.cells || {})) { const l = srcLines(c.attributes?.src)[0]; if (l) cells[cleanName(n)] = l.line; }
    for (const [n, w] of Object.entries(mod.netnames || {})) { const l = srcLines(w.attributes?.src)[0]; if (l) nets[cleanName(n)] = l.line; }
  }
  return {cells, nets};
}

const num = s => s == null || /^-?inf$/i.test(s) ? null : Number(s);

// OpenSTA full path reports, with or without -fields columns.
function parsePaths(text, index) {
  const paths = [];
  const src = String(text || '');
  // Zero-width lookahead splits are version-fragile (Node 26 no longer splits at
  // the string start), so locate block boundaries with exec instead.
  const starts = [];
  const re = /^Startpoint: /gm;
  for (let m; (m = re.exec(src)); ) starts.push(m.index);
  for (let i = 0; i < starts.length; i++) {
    const block = src.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : undefined);
    const field = re => (block.match(re) || [])[1];
    const p = {start: field(/^Startpoint: (\S+)/m), startKind: field(/^Startpoint: \S+ \((.*)\)/m) || '',
      end: field(/^Endpoint: (\S+)/m), endKind: field(/^Endpoint: \S+ \((.*)\)/m) || '',
      group: field(/^Path Group: (\S+)/m) || '', type: field(/^Path Type: (\S+)/m) || 'max', points: [],
      arrival: null, required: null, slack: null, met: true, clockSkew: null, setup: null, uncertainty: null};
    const lines = block.split('\n');
    const h = lines.findIndex(l => /\bTime\b/.test(l) && /Description/.test(l));
    if (h < 0) continue;
    const head = lines[h], descAt = head.indexOf('Description');
    const cols = [...head.slice(0, descAt).matchAll(/\S+/g)].map(m => ({name: m[0].toLowerCase(), end: m.index + m[0].length}));
    let inData = true;
    for (const line of lines.slice(h + 1)) {
      if (/^-+$/.test(line.trim()) || !line.trim()) continue;
      const m = line.match(/^((?:\s+-?[\d.]+(?:e[-+]?\d+)?)*)\s+(?:([\^v])\s+)?(\S.*)$/i) || line.match(/^()\s*(?:([\^v])\s+)?(\S.*)$/);
      if (!m) continue;
      const values = {};
      for (const t of m[1].matchAll(/-?[\d.]+(?:e[-+]?\d+)?/gi)) {
        const end = t.index + t[0].length;
        const col = cols.reduce((a, c) => Math.abs(c.end - end) < Math.abs(a.end - end) ? c : a, cols[0] || {name: 'time', end});
        values[col.name] = +t[0];
      }
      const desc = m[3].trim();
      if (/^data arrival time/.test(desc)) { p.arrival ??= values.time ?? null; inData = false; continue; }
      if (/^data required time/.test(desc)) { p.required ??= values.time ?? null; continue; }
      const slack = desc.match(/^slack \((MET|VIOLATED)/);
      if (slack) { p.slack = values.time ?? null; p.met = slack[1] === 'MET'; continue; }
      if (/^library (?:setup|hold) time/.test(desc)) { p.setup = values.delay ?? null; continue; }
      if (/^clock uncertainty/.test(desc)) { p.uncertainty = values.delay ?? null; continue; }
      if (!inData) continue;
      const net = desc.match(/^(\S+) \(net\)$/);
      if (net) {
        const last = p.points.at(-1);
        if (last) Object.assign(last, {net: net[1], fanout: values.fanout ?? null, cap: values.cap ?? last.cap ?? null});
        continue;
      }
      const pin = desc.match(/^(\S+) \(([^)]+)\)$/);
      if (!pin) continue;
      const inst = pin[1].includes('/') ? pin[1].slice(0, pin[1].lastIndexOf('/')) : pin[1];
      p.points.push({pin: pin[1], inst, cell: pin[2], edge: m[2] === 'v' ? 'fall' : m[2] ? 'rise' : null,
        incr: values.delay ?? null, time: values.time ?? null, slew: values.slew ?? null, cap: values.cap ?? null, fanout: null, net: null});
    }
    if (index) for (const pt of p.points) {
      const bare = n => n && n.replace(/\[\d+\]$/, '');
      pt.line = index.cells[pt.inst] ?? index.nets[bare(pt.net)] ?? index.nets[bare(pt.inst)] ?? null;
    }
    if (p.slack == null && p.required != null && p.arrival != null)
      p.slack = p.type === 'min' ? p.arrival - p.required : p.required - p.arrival;
    paths.push(p);
  }
  return paths;
}

// `report_checks -format end` endpoint table.
function parseEndpoints(text) {
  const rows = [];
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*(\S+)(?:\s+\([^)]*\))?\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*(?:\((MET|VIOLATED)\))?\s*$/);
    if (m && !/^-+$/.test(m[1])) rows.push({end: m[1], required: +m[2], arrival: +m[3], slack: +m[4]});
  }
  return rows;
}

function sections(text) {
  const out = {};
  let key = '_';
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^@@WB (\w+)/);
    if (m) { key = m[1]; out[key] = ''; continue; }
    out[key] = (out[key] || '') + line + '\n';
  }
  return out;
}

function parseTiming(log, index, periodNs, powerBasis) {
  const s = sections(log);
  const value = (key, re) => { const m = (s[key] || '').match(re); return m ? num(m[1]) : null; };
  const setup = parsePaths(s.max, index), hold = parsePaths(s.min, index);
  const endMax = parseEndpoints(s.endmax), endMin = parseEndpoints(s.endmin);
  const issues = [...(s.setup || '').matchAll(/^Warning: (There (?:is|are) (\d+) .*)$/gm)].map(m => ({text: m[1], count: +m[2]}));
  const unconstrained = issues.filter(i => /unconstrained endpoint/.test(i.text)).reduce((n, i) => n + i.count, 0);
  const wns = value('wns', /wns(?:\s+max)?\s+(-?[\d.]+|-?INF)/i) ?? (setup[0]?.slack ?? null);
  const whs = value('whs', /worst slack(?:\s+min)?\s+(-?[\d.]+|-?INF)/i) ?? (hold[0]?.slack ?? null);
  const tns = value('tns', /tns(?:\s+max)?\s+(-?[\d.]+|-?INF)/i) ?? endMax.filter(e => e.slack < 0).reduce((n, e) => n + e.slack, 0);
  const power = (s.power || '').match(/^Total\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)/m);
  const limits = (s.limits || '').match(/VIOLATED/g)?.length || 0;
  const worst = value('wsmax', /worst slack(?:\s+max)?\s+(-?[\d.]+|-?INF)/i) ?? setup[0]?.slack ?? wns;
  return {stage: 'pre-layout', periodNs, wns: worst, whs, tns: Math.min(0, tns ?? 0),
    violating: endMax.filter(e => e.slack < 0).length, holdViolating: endMin.filter(e => e.slack < 0).length,
    unconstrained, issues, limitViolations: limits, endpoints: endMax.length,
    fmaxMhz: periodNs && worst != null ? 1000 / (periodNs - worst) : null,
    power: power ? {internal: +power[1], switching: +power[2], leakage: +power[3], total: +power[4], basis: powerBasis || 'OpenSTA default activity'} : null,
    setup, hold, slackHistogram: endMax.map(e => e.slack), endpointSlack: Object.fromEntries(endMax.slice(0, 2000).map(e => [e.end, e.slack]))};
}

// Small illustrative library so the flow runs without a foundry PDK installed.
function demoLiberty() {
  // Two-dimensional tables (input slew x output load): ABC rejects one-dimensional delay tables.
  const t = (d, k) => '("' + d + ', ' + (d + k * 0.1).toFixed(4) + '", "' + (d + 0.03).toFixed(4) + ', ' + (d + k * 0.1 + 0.03).toFixed(4) + '")';
  const arc = (pin, sense, d, k, type = '', edges = ['rise', 'fall']) => 'timing () { related_pin : "' + pin + '"; ' + (sense ? 'timing_sense : ' + sense + '; ' : '') + type +
    edges.map(e => 'cell_' + e + ' (load) { values ' + t(d, k) + '; } ' + e + '_transition (load) { values ' + t(0.02, k * 1.4) + '; }').join(' ') + ' }';
  const comb = (name, area, ins, fn, sense, d, k) => 'cell (' + name + ') { area : ' + area + ';\n' +
    ins.map(i => '  pin (' + i + ') { direction : input; capacitance : 0.0018; }\n').join('') +
    '  pin (Y) { direction : output; function : "' + fn + '"; max_capacitance : 0.12;\n' +
    ins.map(i => '    ' + arc(i, sense, d, k) + '\n').join('') + '  }\n}\n';
  const check = (type, v) => 'timing () { related_pin : "CK"; timing_type : ' + type + '; rise_constraint (check) { values ("' + v + ', ' + v + '"); } fall_constraint (check) { values ("' + v + ', ' + v + '"); } }';
  const flop = (name, area, reset) => 'cell (' + name + ') { area : ' + area + ';\n  ff (IQ, IQN) { next_state : "D"; clocked_on : "CK";' + (reset ? ' clear : "!RN";' : '') + ' }\n' +
    '  pin (CK) { direction : input; clock : true; capacitance : 0.0020; }\n' +
    '  pin (D) { direction : input; capacitance : 0.0018; ' + check('setup_rising', 0.11) + ' ' + check('hold_rising', 0.03) + ' }\n' +
    (reset ? '  pin (RN) { direction : input; capacitance : 0.0018; }\n' : '') +
    '  pin (Q) { direction : output; function : "IQ"; max_capacitance : 0.12; ' + arc('CK', null, 0.21, 2.2, 'timing_type : rising_edge; ') +
    (reset ? ' ' + arc('RN', 'positive_unate', 0.18, 2.2, 'timing_type : clear; ', ['fall']) : '') + ' }\n}\n';
  return '/* Illustrative demo library: synthetic delays for workflow checks only. Not a foundry library. */\n' +
    'library (wb_demo) {\n  delay_model : table_lookup; time_unit : "1ns"; voltage_unit : "1V"; current_unit : "1mA";\n' +
    '  capacitive_load_unit (1, pf); pulling_resistance_unit : "1kohm"; leakage_power_unit : "1nW";\n' +
    '  nom_process : 1; nom_voltage : 1.8; nom_temperature : 25; default_max_transition : 1.5;\n' +
    '  input_threshold_pct_rise : 50; input_threshold_pct_fall : 50; output_threshold_pct_rise : 50; output_threshold_pct_fall : 50;\n' +
    '  slew_lower_threshold_pct_rise : 20; slew_lower_threshold_pct_fall : 20; slew_upper_threshold_pct_rise : 80; slew_upper_threshold_pct_fall : 80;\n' +
    '  lu_table_template (load) { variable_1 : input_net_transition; variable_2 : total_output_net_capacitance; index_1 ("0.01, 0.5"); index_2 ("0.0, 0.1"); }\n' +
    '  lu_table_template (check) { variable_1 : related_pin_transition; index_1 ("0.01, 0.5"); }\n' +
    comb('INV_X1', 1.25, ['A'], '!A', 'negative_unate', 0.025, 1.6) +
    comb('BUF_X1', 1.75, ['A'], 'A', 'positive_unate', 0.05, 1.2) +
    comb('NAND2_X1', 1.75, ['A', 'B'], '!(A&B)', 'negative_unate', 0.035, 2.0) +
    comb('NOR2_X1', 1.75, ['A', 'B'], '!(A|B)', 'negative_unate', 0.045, 2.6) +
    comb('AND2_X1', 2.5, ['A', 'B'], 'A&B', 'positive_unate', 0.07, 1.4) +
    comb('OR2_X1', 2.5, ['A', 'B'], 'A|B', 'positive_unate', 0.08, 1.5) +
    comb('XOR2_X1', 3.75, ['A', 'B'], 'A^B', 'non_unate', 0.09, 2.2) +
    comb('XNOR2_X1', 3.75, ['A', 'B'], '!(A^B)', 'non_unate', 0.09, 2.2) +
    comb('MUX2_X1', 4.5, ['A', 'B', 'S'], '(A&!S)|(B&S)', 'non_unate', 0.1, 1.8) +
    comb('TIEHI_X1', 1.25, [], '1', null, 0, 0) + comb('TIELO_X1', 1.25, [], '0', null, 0, 0) +
    flop('DFF_X1', 5.0, false) + flop('DFFR_X1', 6.25, true) + '}\n';
}

// Typical-corner standard-cell libraries of the open PDKs, in PDK_ROOT or a volare/ciel download (~/.volare, one
// folder per PDK version). GF180 at 3.3 V, the supply the CPU model uses.
const CELL_LIBRARIES = {
  sky130: ['sky130A/libs.ref/sky130_fd_sc_hd/lib/sky130_fd_sc_hd__tt_025C_1v80.lib'],
  gf180: ['gf180mcuD/libs.ref/gf180mcu_fd_sc_mcu7t5v0/lib/gf180mcu_fd_sc_mcu7t5v0__tt_025C_3v30.lib',
    'gf180mcuD/libs.ref/gf180mcu_fd_sc_mcu7t5v0/liberty/gf180mcu_fd_sc_mcu7t5v0__tt_025C_3v30.lib.gz']
};
function findCellLibrary(node, roots = [process.env.PDK_ROOT, path.join(os.homedir(), '.volare')]) {
  for (const root of roots.filter(Boolean)) {
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) continue;
    const dirs = [root, ...fs.readdirSync(root).filter(d => d.startsWith(node === 'gf180' ? 'gf180' : node)).sort().reverse().map(d => path.join(root, d))];
    for (const dir of dirs) for (const rel of CELL_LIBRARIES[node] || []) if (fs.existsSync(path.join(dir, rel))) return path.join(dir, rel);
  }
  return null;
}

// Libraries the bridge may use. Paths stay on this machine; the browser selects by id.
function discoverLibraries(extra = [], roots) {
  const libs = [{id: 'demo', name: 'Illustrative demo library (synthetic delays)', path: null, demo: true}];
  const candidates = [...extra, ...String(process.env.WB_LIBERTY || '').split(path.delimiter)].filter(Boolean);
  for (const node of Object.keys(CELL_LIBRARIES)) { const file = findCellLibrary(node, roots); if (file) candidates.push(file); }
  for (const file of new Set(candidates))
    if (fs.existsSync(file)) libs.push({id: 'lib' + libs.length, name: path.basename(file).replace(/\.gz$/, ''), path: path.resolve(file)});
  return libs;
}

function topOf(sv) {
  if (/^\s*module\s+rv32i_core\b/m.test(sv)) return 'rv32i_core';
  return [...sv.matchAll(/^\s*module\s+([A-Za-z_]\w*)/gm)].at(-1)?.[1] || null;
}

function yosysScript(top, lib, opts) {
  const s = ['read_verilog -sv design.sv', 'hierarchy -check -top ' + top, 'synth -top ' + top + ' -run :fine',
    'tee -q -o coarse.json stat -json', 'synth -top ' + top + ' -run fine:check', 'check',
    'tee -q -o generic.json stat -json', 'design -save hier', 'flatten', 'tee -q -o depth.txt ltp -noff',
    'design -load hier', 'write_json netlist.json', 'write_verilog -noattr generic.v'];
  if (lib) s.push('flatten', 'dfflibmap -liberty cells.lib', 'abc -liberty cells.lib' + (opts.periodNs ? ' -D ' + Math.round(opts.periodNs * 1000) : ''),
    'opt_clean', 'setundef -zero', ...(lib.demo ? ['hilomap -singleton -hicell TIEHI_X1 Y -locell TIELO_X1 Y'] : []),
    'opt_clean -purge', 'rename -enumerate', 'tee -q -o mapped.json stat -liberty cells.lib -json',
    'write_json mapped-netlist.json', 'write_verilog -noattr -noexpr mapped.v');
  return s.join('\n') + '\n';
}

function staScript(top, paths, activity) {
  const checks = (n, args) => 'if {[catch {report_checks -group_path_count ' + n + ' ' + args + '}]} {report_checks -group_count ' + n + ' ' + args + '}';
  return ['read_liberty cells.lib', 'read_verilog mapped.v', 'link_design ' + top, 'read_sdc constraints.sdc', 'set_cmd_units -time ns',
    ...(activity ? ['catch {read_vcd activity.vcd}', 'catch {set_power_activity -input activity.vcd}'] : []),
    'puts "@@WB max"', checks(paths, '-path_delay max -endpoint_path_count 1 -fields {slew capacitance input_pins nets fanout} -digits 3'),
    'puts "@@WB min"', checks(5, '-path_delay min -endpoint_path_count 1 -fields {slew capacitance input_pins nets fanout} -digits 3'),
    'puts "@@WB endmax"', checks(2000, '-path_delay max -endpoint_path_count 1 -format end -digits 3'),
    'puts "@@WB endmin"', checks(2000, '-path_delay min -endpoint_path_count 1 -format end -digits 3'),
    'puts "@@WB wns"', 'catch {report_wns -digits 3}', 'puts "@@WB tns"', 'catch {report_tns -digits 3}',
    'puts "@@WB wsmax"', 'catch {report_worst_slack -max -digits 3}', 'puts "@@WB whs"', 'catch {report_worst_slack -min -digits 3}',
    'puts "@@WB setup"', 'catch {check_setup -verbose}',
    'puts "@@WB limits"', 'catch {report_check_types -max_slew -max_capacitance -max_fanout -violators}',
    'puts "@@WB power"', 'catch {report_power -digits 4}', 'exit'].join('\n') + '\n';
}

function version(bin, args) {
  const r = spawnSync(bin, args, {encoding: 'utf8', timeout: 10000});
  return ((r.stdout || '') + (r.stderr || '')).split('\n').find(Boolean)?.trim() || 'unknown';
}

// Run Yosys (and optionally OpenSTA) on one design. Returns a JSON-safe report.
function runFlow(req, env) {
  const {sv, sdc} = req;
  if (typeof sv !== 'string' || !sv.trim()) throw Error('Missing SystemVerilog source');
  if (!env.yosys) return {ok: false, error: 'Yosys not found on PATH', tools: {yosys: null, sta: env.sta ? 'available' : null}};
  const top = req.top && /^[A-Za-z_]\w*$/.test(req.top) ? req.top : topOf(sv);
  if (!top) throw Error('No module found');
  const lib = req.library ? env.libraries.find(l => l.id === req.library) : null;
  if (req.library && !lib) throw Error('Unknown library ' + req.library);
  const periodNs = Number(req.periodNs) > 0 ? Number(req.periodNs) : null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-synth-'));
  const read = (f, limit = REPORT_LIMIT) => {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) return null;
    const text = fs.readFileSync(p, 'utf8');
    return text.length > limit ? text.slice(0, limit) + '\n… truncated at ' + limit + ' bytes' : text;
  };
  const opts = {cwd: dir, encoding: 'utf8', timeout: env.timeout || 300000, maxBuffer: 64 * 1024 * 1024};
  try {
    fs.writeFileSync(path.join(dir, 'design.sv'), sv);
    let liberty = null, libertySha256;
    if (lib) {
      const raw = lib.demo ? Buffer.from(demoLiberty()) : fs.readFileSync(lib.path);
      const text = (lib.path || '').endsWith('.gz') ? zlib.gunzipSync(raw).toString() : raw.toString();
      fs.writeFileSync(path.join(dir, 'cells.lib'), text);
      liberty = libertyInfo(text);
      liberty.pins = libertyPins(text);
      libertySha256 = sha256(text);
    }
    const script = yosysScript(top, lib, {periodNs});
    fs.writeFileSync(path.join(dir, 'synth.ys'), script);
    const y = spawnSync(env.yosys, ['-s', 'synth.ys'], opts);
    const log = (y.stdout || '') + (y.stderr || '') + (y.error ? '\n' + y.error.message : '');
    const out = {ok: y.status === 0, top, mapping: lib ? 'technology' : 'generic', rtlSha256: sha256(sv),
      library: lib ? {id: lib.id, name: liberty.name, file: lib.name, demo: !!lib.demo, cells: liberty.cells, sha256: libertySha256} : null,
      tools: {yosys: version(env.yosys, ['-V']), sta: null}, time: new Date().toISOString(), periodNs,
      diagnostics: diagnostics(log), reports: {'synthesis.log': log.slice(-REPORT_LIMIT), 'synth.ys': script}};
    if (y.status !== 0) { out.error = (log.match(/ERROR:.*$/m) || ['Yosys failed'])[0]; return out; }
    const coarse = parseStat(read('coarse.json', Infinity)), generic = parseStat(read('generic.json', Infinity));
    out.generic = {cells: generic.cells, flops: generic.flops, muxes: generic.muxes, wires: generic.wires,
      logicDepth: parseDepth(read('depth.txt')), types: generic.types, modules: generic.modules};
    out.inferred = inferred(coarse);
    out.xref = crossReference(JSON.parse(read('netlist.json', Infinity)));
    out.reports['generic.v'] = read('generic.v');
    out.reports['stat-generic.json'] = read('generic.json');
    if (lib) {
      const mapped = parseStat(read('mapped.json', Infinity), liberty.sequential);
      out.mapped = {cells: mapped.cells, flops: mapped.flops, muxes: mapped.muxes, areaUm2: mapped.area, types: mapped.types};
      // Timing reads the netlist with high-fanout nets buffered, as a placed design would have them.
      const fo = bufferFanout(fs.readFileSync(path.join(dir, 'mapped.v'), 'utf8'), liberty.pins, FANOUT_LIMIT);
      if (fo.buffers) {
        fs.writeFileSync(path.join(dir, 'mapped.v'), fo.netlist);
        out.mapped.fanoutBuffers = {count: fo.buffers, nets: fo.nets, cell: fo.cell, maxFanout: FANOUT_LIMIT, areaUm2: fo.areaUm2};
      }
      out.reports['mapped.v'] = read('mapped.v');
      out.reports['stat-mapped.json'] = read('mapped.json');
    }
    if (lib && req.timing) {
      if (!env.sta) { out.timingError = 'OpenSTA (sta) not found on PATH'; return out; }
      if (typeof sdc !== 'string' || !/create_clock/.test(sdc)) { out.timingError = 'SDC must define a clock'; return out; }
      fs.writeFileSync(path.join(dir, 'constraints.sdc'), sdc);
      const activityVcd = typeof req.activityVcd === 'string' && req.activityVcd ? req.activityVcd : null;
      if (activityVcd) fs.writeFileSync(path.join(dir, 'activity.vcd'), activityVcd);
      const tcl = staScript(top, Math.max(1, Math.min(50, req.paths | 0 || 10)), activityVcd);
      fs.writeFileSync(path.join(dir, 'timing.tcl'), tcl);
      const r = spawnSync(env.sta, ['-no_splash', '-exit', 'timing.tcl'], opts);
      const staLog = (r.stdout || '') + (r.stderr || '');
      out.tools.sta = version(env.sta, ['-version']);
      out.reports['timing.log'] = staLog.slice(0, REPORT_LIMIT);
      out.reports['constraints.sdc'] = sdc;
      out.reports['timing.tcl'] = tcl;
      out.sdcSha256 = sha256(sdc);
      const errors = staLog.split('\n').filter(l => /^Error\b/.test(l));
      if (r.status !== 0 || errors.length) { out.timingError = errors[0] || 'OpenSTA failed'; return out; }
      out.timing = parseTiming(staLog, nameIndex(JSON.parse(read('mapped-netlist.json', Infinity))), periodNs,
        activityVcd ? (req.activityBasis || 'VCD toggle activity from Icarus simulation') : null);
      if (activityVcd) out.activity = {basis: req.activityBasis || 'VCD toggle activity from Icarus simulation', bytes: activityVcd.length};
      else if (req.activityId) out.activityError = 'Activity id unknown or expired (bridge keeps the last 8 VCD captures)';
    }
    return out;
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
}

// CPU-power -> PDN/PMIC proposal: regulator class, PDN impedance target and
// bulk capacitance from the CPU dashboard power breakdown.
function pdnProposal(body = {}) {
  const vdd = Number(body.vdd) > 0 ? Number(body.vdd) : 1.8;
  const dyn = Number(body.dynLogicMw) || 0, clk = Number(body.clkMw) || 0, sram = Number(body.sramDynMw) || 0, leak = Number(body.leakMw) || 0;
  const totalMw = (dyn + clk + sram + leak) > 0 ? dyn + clk + sram + leak : (Number(body.totalMw) || 0);
  if (!(totalMw > 0)) throw Error('Power estimate required (totalMw or dyn/clk/sram/leak breakdown)');
  const dynMw = (dyn + clk + sram) || totalMw * 0.7;
  const peakMw = dynMw * 1.8 + leak + totalMw * 0.1;
  const avgMa = totalMw / vdd, peakMa = peakMw / vdd;
  const ripplePct = Math.min(10, Math.max(0.5, Number(body.ripplePct) || 3));
  const dV = vdd * ripplePct / 100, dI = Math.max(peakMa - avgMa, peakMa * 0.3) / 1000;
  const zMohm = dV / dI * 1000;
  const bulkUf = dI * 10e-6 / dV * 1e6;
  const vin = Number(body.vin) > 0 ? Number(body.vin) : null;
  const ldoEff = vin ? Math.round(vdd / vin * 1000) / 10 : null;
  const buck = avgMa >= 1000 || (ldoEff != null && ldoEff < 70);
  return {ok: true, vdd, totalMw: +totalMw.toFixed(2), avgMa: +avgMa.toFixed(1), peakMa: +peakMa.toFixed(1),
    ripplePct, targetImpedanceMohm: +zMohm.toFixed(2), bulkCapacitanceUf: +bulkUf.toFixed(1),
    bulkBasis: 'ΔI × 10 µs response / ΔV',
    regulator: {type: buck ? 'buck' : 'LDO or buck', estEfficiencyPct: buck ? 85 : ldoEff,
      reason: buck ? (avgMa >= 1000 ? 'average current >= 1 A favors switching regulation' : 'LDO efficiency would be below 70% at this vin/vout')
                   : 'sub-ampere load with adequate LDO efficiency assumed; buck if vin is much higher than vdd'},
    notes: ['Estimates from the analytical CPU power breakdown; confirm with workload traces.',
            'Impedance target uses a 30-50% load step against the ripple budget.']};
}
// ---- Bounded formal verification (Yosys SAT over `ifdef FORMAL assertions) ----
const FORMAL_LABELS = [
  [/rf\[0\]==0/, 'x0 remains zero'], [/pc\[1:0\]==0/, 'PC stays aligned'],
  [/commit_valid && \|trap/, 'No commit on a trap cycle'], [/dmem_we/, 'Store only from MEM, in range, no trap'],
];
function formalProperties(sv) {
  const block = (sv.match(/`ifdef FORMAL[\s\S]*?`endif/) || [sv])[0];
  const rows = [];
  for (const m of block.matchAll(/assert\s*\(([^;]*?)\)\s*;/g)) {
    const expr = m[1].trim().replace(/\s+/g, ' ');
    const offset = block === sv ? m.index : sv.indexOf(block) + m.index;
    rows.push({label: (FORMAL_LABELS.find(([re]) => re.test(expr)) || [,'Assertion ' + (rows.length + 1)])[1], expr,
      line: sv.slice(0, offset).split('\n').length});
  }
  return rows;
}
function parseFormalLog(log, props) {
  const text = String(log || '');
  const success = /SUCCESS/.test(text);
  const failLines = [...text.matchAll(/design\.sv:(\d+)/g)].map(m => +m[1]);
  const failedLines = new Set(failLines);
  const properties = props.map(p => ({...p, status: success ? 'pass' : (failedLines.has(p.line) ? 'fail' : 'unknown')}));
  const steps = [];
  const cexAt = text.search(/counterexample/i);
  if (cexAt >= 0) for (const line of text.slice(cexAt).split('\n')) {
    const m = line.match(/^\s*(\d+)\s*:\s*(.+)$/);
    if (m) steps.push({cycle: +m[1], text: m[2].trim()});
  }
  const errorLine = (text.match(/^(?:ERROR:.*)$/m) || [])[0] || null;
  return {success, properties, steps, errorLine,
    summary: success ? 'SUCCESS - all assertions proved within the bound' : (errorLine || 'Assertion failure (see log)')};
}
// Blank out every assertion except the keep-th inside the FORMAL block
// (newlines preserved so line numbers still match the original source).
function maskAssertions(sv, keep) {
  const blockMatch = sv.match(/`ifdef FORMAL[\s\S]*?`endif/);
  const start = blockMatch ? sv.indexOf(blockMatch[0]) : 0;
  const end = blockMatch ? start + blockMatch[0].length : sv.length;
  let seen = -1;
  const masked = sv.slice(0, start) + sv.slice(start, end).replace(/assert\s*\([^;]*?\)\s*;/g, m => {
    seen++;
    return seen === keep ? m : m.replace(/[^\n]/g, ' ');
  }) + sv.slice(end);
  return masked;
}

// Explicit state machines in one SV source: localparam states, case arms and
// next-state assignments. Purely textual - no tool required.
function parseFsm(sv) {
  const text = String(sv || '');
  const lineOf = idx => text.slice(0, idx).split('\n').length;
  const params = new Map();
  for (const m of text.matchAll(/localparam\s+(?:\[[^\]]*\]\s*)?([^;\n]+);/g))
    for (const decl of m[1].split(',')) {
      const d = decl.match(/^\s*([A-Za-z_]\w*)\s*(?:=\s*(.+))?$/);
      if (d) params.set(d[1], {value: (d[2] || '').trim(), line: lineOf(m.index)});
    }
  const machines = [];
  for (const cm of text.matchAll(/case\s*\(\s*([A-Za-z_]\w*)\s*\)([\s\S]*?)endcase/g)) {
    const reg = cm[1];
    const body = cm[2], bodyStart = cm.index + cm[0].indexOf(cm[2]);
    const states = [], transitions = [];
    const armRe = /(?:^|\n)(\s*)([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*|[0-9][0-9a-fA-F'_xXzZ]*)\s*:/g;
    const arms = [...body.matchAll(armRe)].filter(a => a[2] !== 'default');
    for (let i = 0; i < arms.length; i++) {
      const arm = arms[i];
      const segStart = arm.index + arm[0].length;
      const seg = body.slice(segStart, i + 1 < arms.length ? arms[i + 1].index : undefined);
      for (const name of arm[2].split(',').map(x => x.trim()).filter(Boolean)) {
        const at = bodyStart + arm.index + arm[0].indexOf(name);
        states.push({...(params.get(name) || {}), name, line: lineOf(at)});
        for (const am of seg.matchAll(new RegExp('\\b' + reg + '\\s*(?:<=|=)\\s*([A-Za-z_]\\w*)', 'g')))
          transitions.push({from: name, to: am[1], line: lineOf(bodyStart + segStart + am.index)});
      }
    }
    if (!states.length) continue;
    // Reset/initial target: first assignment to the state reg outside the case.
    let initial = null;
    const outside = text.slice(0, cm.index) + text.slice(cm.index + cm[0].length);
    const im = outside.match(new RegExp('\\b' + reg + '\\s*(?:<=|=)\\s*([A-Za-z_]\\w*)'));
    if (im) initial = im[1];
    const targeted = new Set(transitions.map(t => t.to));
    for (const s2 of states) s2.unreachable = s2.name !== initial && !targeted.has(s2.name);
    machines.push({reg, line: lineOf(cm.index), initial, states, transitions});
  }
  return machines;
}

function runFormal(req, env) {
  const {sv} = req;
  if (typeof sv !== 'string' || !sv.trim()) throw Error('Missing SystemVerilog source');
  if (!env.yosys) return {ok: false, error: 'Yosys not found on PATH', tools: {yosys: null}};
  const top = req.top && /^[A-Za-z_]\w*$/.test(req.top) ? req.top : topOf(sv);
  if (!top) throw Error('No module found');
  const depth = Math.max(1, Math.min(12, req.depth | 0 || 6));
  const props = formalProperties(sv);
  const reset = /rst_n/.test(sv) ? ' -set-at 1 rst_n 0 -set rst_n 1' : '';
  const mkScript = () => 'read_verilog -formal -sv design.sv; prep -top ' + top + ' -flatten; memory_map; opt; chformal -lower; sat -verify -seq ' + depth + reset + ' -prove-asserts';
  const runOnce = (source, dir) => {
    fs.writeFileSync(path.join(dir, 'design.sv'), source);
    const r = spawnSync(env.yosys, ['-p', mkScript()], {cwd: dir, encoding: 'utf8', timeout: env.timeout || 300000, maxBuffer: 64 * 1024 * 1024});
    return (r.stdout || '') + (r.stderr || '') + (r.error ? '\n' + r.error.message : '');
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-formal-'));
  try {
    if (req.perProperty && props.length) {
      const logs = [], properties = [];
      let steps = [], firstError = null;
      props.forEach((p, i) => {
        const log = runOnce(maskAssertions(sv, i), dir);
        const parsed = parseFormalLog(log, [p]);
        const status = parsed.success ? 'pass' : (parsed.properties[0].status === 'fail' ? 'fail' : 'unknown');
        properties.push({...p, status});
        if (status === 'fail' && !steps.length) steps = parsed.steps;
        if (status === 'fail' && !firstError) firstError = parsed.errorLine || ('Assertion failed: ' + p.label);
        logs.push('@@PROP ' + i + ' ' + p.label + '\n' + log.slice(-20000));
      });
      const success = properties.every(p => p.status === 'pass');
      return {ok: true, top, bounded: true, depth, perProperty: true, properties, success,
        summary: success ? 'SUCCESS - all assertions proved within the bound (proved individually)' : firstError,
        counterexample: steps, rtlSha256: sha256(sv), tools: {yosys: version(env.yosys, ['-V'])},
        time: new Date().toISOString(), reports: {'formal.log': logs.join('\n').slice(-REPORT_LIMIT), 'formal.ys': mkScript()}};
    }
    const log = runOnce(sv, dir);
    const parsed = parseFormalLog(log, props);
    return {ok: true, top, bounded: true, depth, properties: parsed.properties, success: parsed.success,
      summary: parsed.summary, counterexample: parsed.steps, rtlSha256: sha256(sv),
      tools: {yosys: version(env.yosys, ['-V'])}, time: new Date().toISOString(),
      reports: {'formal.log': log.slice(-REPORT_LIMIT), 'formal.ys': mkScript()}};
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
}

// Design-space sweep: run several configurations through runFlow and keep
// only comparable summaries (full reports stay with single-run /synth).
function runDse(req, env) {
  const runs = Array.isArray(req.runs) ? req.runs.slice(0, 12) : [];
  if (!runs.length) throw Error('Missing sweep runs');
  const results = runs.map(run => {
    const name = String(run.name || 'run');
    try {
      const r = runFlow(run, env);
      if (!r.ok) return {name, ok: false, error: r.error || 'Synthesis failed', rtlSha256: r.rtlSha256 || null};
      return {name, ok: true, top: r.top, mapping: r.mapping, library: r.library?.name || null, demo: !!r.library?.demo,
        librarySha256: r.library?.sha256, sdcSha256: r.sdcSha256, periodNs: r.periodNs, tools: r.tools,
        rtlSha256: r.rtlSha256, cells: r.generic?.cells ?? null, flops: r.generic?.flops ?? null, muxes: r.generic?.muxes ?? null,
        depth: r.generic?.logicDepth ?? null, areaUm2: r.mapped?.areaUm2 ?? null,
        wns: r.timing?.wns ?? null, whs: r.timing?.whs ?? null, fmaxMhz: r.timing?.fmaxMhz ?? null,
        violating: r.timing?.violating ?? null, diagnostics: (r.diagnostics || []).length,
        inferred: r.inferred || null};
    } catch (e) {
      return {name, ok: false, error: e.message};
    }
  });
  return {ok: results.some(r => r.ok), results, time: new Date().toISOString()};
}

// Async formal runs for bridge job control: the event loop stays free so
// polling (and every other endpoint) keeps responding during long proofs.
function spawnText(bin, args, opts) {
  return new Promise(resolve => {
    const child = spawn(bin, args, opts);
    let out = '', err = '', done = false;
    const timer = setTimeout(() => { if (!done) { done = true; try { child.kill('SIGKILL'); } catch {} resolve({stdout: out, stderr: err + '\nTIMEOUT', status: -1}); } }, opts.timeout || 300000);
    const onAbort = () => { if (!done) { done = true; clearTimeout(timer); try { child.kill('SIGKILL'); } catch {} resolve({stdout: out, stderr: err + '\nABORTED', status: -1}); } };
    if (opts.signal) { if (opts.signal.aborted) onAbort(); else opts.signal.addEventListener('abort', onAbort, {once: true}); }
    child.stdout.on('data', d => { out += d; if (out.length > 64 * 1024 * 1024) out = out.slice(-64 * 1024 * 1024); });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { if (!done) { done = true; clearTimeout(timer); resolve({stdout: out, stderr: err + '\n' + e.message, status: -1}); } });
    child.on('close', code => { if (!done) { done = true; clearTimeout(timer); resolve({stdout: out, stderr: err, status: code}); } });
  });
}
async function runFormalAsync(req, env) {
  const {sv} = req;
  if (typeof sv !== 'string' || !sv.trim()) throw Error('Missing SystemVerilog source');
  if (!env.yosys) return {ok: false, error: 'Yosys not found on PATH', tools: {yosys: null}};
  const top = req.top && /^[A-Za-z_]\w*$/.test(req.top) ? req.top : topOf(sv);
  if (!top) throw Error('No module found');
  const depth = Math.max(1, Math.min(12, req.depth | 0 || 6));
  const props = formalProperties(sv);
  const reset = /rst_n/.test(sv) ? ' -set-at 1 rst_n 0 -set rst_n 1' : '';
  const script = 'read_verilog -formal -sv design.sv; prep -top ' + top + ' -flatten; memory_map; opt; chformal -lower; sat -verify -seq ' + depth + reset + ' -prove-asserts';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-formal-'));
  try {
    const runOnce = async source => {
      fs.writeFileSync(path.join(dir, 'design.sv'), source);
      const r = await spawnText(env.yosys, ['-p', script], {cwd: dir, timeout: env.timeout || 300000, signal: env.signal});
      return r.stdout + r.stderr;
    };
    if (req.perProperty && props.length) {
      const logs = [], properties = [];
      let steps = [], firstError = null;
      for (let i = 0; i < props.length; i++) {
        const log = await runOnce(maskAssertions(sv, i));
        const parsed = parseFormalLog(log, [props[i]]);
        const status = parsed.success ? 'pass' : (parsed.properties[0].status === 'fail' ? 'fail' : 'unknown');
        properties.push({...props[i], status});
        if (status === 'fail' && !steps.length) steps = parsed.steps;
        if (status === 'fail' && !firstError) firstError = parsed.errorLine || ('Assertion failed: ' + props[i].label);
        logs.push('@@PROP ' + i + ' ' + props[i].label + '\n' + log.slice(-20000));
      }
      const success = properties.every(p2 => p2.status === 'pass');
      return {ok: true, top, bounded: true, depth, perProperty: true, properties, success,
        summary: success ? 'SUCCESS - all assertions proved within the bound (proved individually)' : firstError,
        counterexample: steps, rtlSha256: sha256(sv), tools: {yosys: version(env.yosys, ['-V'])},
        time: new Date().toISOString(), reports: {'formal.log': logs.join('\n').slice(-REPORT_LIMIT), 'formal.ys': script}};
    }
    const log = await runOnce(sv);
    const parsed = parseFormalLog(log, props);
    return {ok: true, top, bounded: true, depth, properties: parsed.properties, success: parsed.success,
      summary: parsed.summary, counterexample: parsed.steps, rtlSha256: sha256(sv),
      tools: {yosys: version(env.yosys, ['-V'])}, time: new Date().toISOString(),
      reports: {'formal.log': log.slice(-REPORT_LIMIT), 'formal.ys': script}};
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
}

module.exports = {runFlow, libertyPins, bufferFanout, findCellLibrary, runDse, pdnProposal, runFormal, runFormalAsync, formalProperties, parseFormalLog, maskAssertions, parseFsm, discoverLibraries, demoLiberty, libertyInfo, parseStat, inferred, parseDepth, crossReference,
  nameIndex, parsePaths, parseEndpoints, parseTiming, diagnostics, srcLines, yosysScript, staScript, topOf};
