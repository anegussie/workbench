#!/usr/bin/env node
// Headless IC Design Workbench CLI (pure Node, zero browser needed).
// Usage: node scripts/ic-cli.cjs <cmd> [--node sky130] [--spec "..."] [--circuit ota|stb|step|pvt|pdk] [--file path]
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

function loadIcRuntime() {
  const html = fs.readFileSync(path.join(ROOT, 'periodic-table.html'), 'utf8');
  const script = html.split('<script>')[1].split('</script>')[0];
  const icStart = script.indexOf('const icAnalogFields =');
  const icEnd = script.indexOf('function exportWorkbenchArchive()');
  if (icStart < 0 || icEnd < 0) throw new Error('Could not locate IC engine section in periodic-table.html');
  const icCore = script.slice(icStart, icEnd);
  const icExt = fs.readFileSync(path.join(ROOT, 'workbench', 'ic.js'), 'utf8');
  const elSrc = fs.readFileSync(path.join(ROOT, 'elements.js'), 'utf8');

  const ctx = {
    Math, Number, Object, Array, Map, Set, RegExp, Date, Error, JSON, String, Boolean,
    isFinite, parseFloat, parseInt, structuredClone,
    KB: 1.380649e-23, QE: 1.602176634e-19,
    icFields: {}, icPinned: null,
    esc: s => String(s ?? ''),
    ui: () => null,
    downloadText: () => {},
    console
  };
  vm.createContext(ctx);
  vm.runInContext(elSrc + '\n;globalThis.ELEMENTS = ELEMENTS;', ctx);
  // Extract icFields base definition before icAnalogFields
  const fStart = script.indexOf('const icFields = {');
  const fEnd = script.indexOf('};', fStart) + 2;
  if (fStart >= 0) vm.runInContext(script.slice(fStart, fEnd).replace('const icFields =', 'globalThis.icFields ='), ctx);
  vm.runInContext(icCore, ctx);
  vm.runInContext(icExt, ctx);
  return ctx;
}

function buildState(ctx, opts = {}) {
  let s = opts.node === 'sky130' ? ctx.icSkyOtaPreset() : ctx.icDefaults();
  if (opts.node && opts.node !== 'sky130' && ctx.icNodePresets[opts.node]) ctx.icApplyNode(s, opts.node);
  if (opts.spec) s = ctx.icParseSpecPrompt(opts.spec, s).state;
  if (opts.ota && typeof opts.ota === 'object') Object.assign(s.ota, opts.ota);
  if (opts.corners && typeof opts.corners === 'object') Object.assign(s.corners, opts.corners);
  return ctx.icValidate(s);
}

function runCommand(cmd, opts = {}) {
  const ctx = loadIcRuntime();
  if (cmd === 'parse-trace') return ctx.icParseTrace(opts.text ?? fs.readFileSync(opts.file, 'utf8'));
  if (cmd === 'parse-op') return ctx.icParseOp(opts.text ?? fs.readFileSync(opts.file, 'utf8'));
  if (cmd === 'parse-pvt') return ctx.icParsePvt(opts.text ?? fs.readFileSync(opts.file, 'utf8'));
  if (cmd === 'parse-sta') return ctx.icParseSta(opts.text ?? fs.readFileSync(opts.file, 'utf8'));
  if (cmd === 'parse-parasitics') return ctx.icParseParasitics(opts.text ?? fs.readFileSync(opts.file, 'utf8'));
  if (cmd === 'parse-model') return ctx.icParseSpiceModel(opts.text ?? fs.readFileSync(opts.file, 'utf8'));

  const s = buildState(ctx, opts);
  if (cmd === 'evaluate') return { node: s.node, ota: s.ota, metrics: ctx.icEvaluateOta(s) };
  if (cmd === 'pvt') {
    const rep = ctx.icCheckAll(s);
    return {
      node: s.node, ota: s.ota, summary: rep.summary,
      margins: ctx.icMarginRows(s, rep),
      fixes: ctx.icFixAdvisor(s, rep).map(({ ota, ...rest }) => rest)
    };
  }
  if (cmd === 'optimize') {
    const best = ctx.icOptimize(s);
    const next = { ...s, ota: best.ota };
    const rep = ctx.icCheckAll(next);
    const pareto = ctx.icParetoOta(next).front.map(({ ota, ...rest }) => rest);
    return { gap: best.gap, powerUw: best.power, ota: best.ota, margins: ctx.icMarginRows(next, rep), pareto };
  }
  if (cmd === 'mc') {
    if (opts.trials) s.corners.trials = +opts.trials;
    return { trials: s.corners.trials, variation: s.corners.variation, ...ctx.icRunMonteCarlo(s) };
  }
  if (cmd === 'spice') {
    const c = opts.circuit || 'ota';
    if (c === 'stb') return { format: 'cir', deck: ctx.icOtaStbDeck(s) };
    if (c === 'step') return { format: 'cir', deck: ctx.icOtaStepDeck(s) };
    if (c === 'pvt') return { format: 'cir', deck: ctx.icPvtSpiceTb(s, 'ota') };
    if (c === 'pdk') return { format: 'cir', deck: ctx.icPdkSpiceTb(s, 'ota') };
    if (c === 'xschem') return { format: 'sch', deck: ctx.icXschemExport(s, 'ota', !!opts.pdk) };
    if (c === 'magic') return { format: 'tcl', deck: ctx.icMagicExport(s, opts.pattern || 'ABBA') };
    return { format: 'cir', deck: ctx.icSpiceNetlist(s, c) };
  }
  if (cmd === 'brief') return { brief: ctx.icAiBrief(s) };
  throw new Error('Unknown command: ' + cmd);
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const cmd = args.shift() || 'evaluate';
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const k = args[i].slice(2);
      opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
    } else if (!opts.file) opts.file = args[i];
  }
  try {
    const res = runCommand(cmd, opts);
    process.stdout.write(typeof res.deck === 'string' && opts.raw ? res.deck : JSON.stringify(res, null, 2) + '\n');
  } catch (err) {
    process.stderr.write(err.message + '\n');
    process.exit(1);
  }
}

module.exports = { runCommand, loadIcRuntime };
