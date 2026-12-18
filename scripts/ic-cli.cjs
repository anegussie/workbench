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
  vm.runInContext(icCore + '\n;globalThis.icNodePresets=icNodePresets;', ctx);
  vm.runInContext(icExt + '\n;globalThis.icFabFields=icFabFields;globalThis.icStudies=icStudies;', ctx);
  return ctx;
}

function normalizeNode(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (/sky130|130/.test(s)) return 'sky130';
  if (/gf180|180/.test(s)) return 'gf180';
  if (/65/.test(s)) return 'n65';
  if (/28/.test(s)) return 'n28';
  return s;
}

// The process and spec every sizing tool starts from. A process that does not exist, or a part of the spec that was not
// understood, stops the tool: a believable answer to a different question is worse than none.
function startState(ctx, opts = {}) {
  const node = normalizeNode(opts.node);
  if (node && !ctx.icNodePresets[node]) throw new Error(`Unknown process "${opts.node}". Use ${Object.keys(ctx.icNodePresets).join(', ')}.`);
  let s = node === 'sky130' ? ctx.icSkyOtaPreset() : ctx.icDefaults(), notChecked = [], assumed = [];
  if (node && node !== 'sky130') ctx.icApplyNode(s, node);
  if (opts.spec) {
    const { state, unread: all, applied, conflicts: found } = ctx.icParseSpecPrompt(opts.spec, s);
    // Two values for one requirement are for the user to settle, so allowUnread does not pass them. A tool that compares
    // topologies may be given several.
    const conflicts = found.filter(c => !(opts.comparesTopologies && c.what === 'topology')), unread = all.filter(u => !found.some(c => c.item === u));
    if (conflicts.length) {
      const says = [...new Set(conflicts.map(c => c.what))].map(what => what + ': ' + [...new Set(conflicts.filter(c => c.what === what).flatMap(c => [c.used, c.other]))].join(' or '));
      throw Object.assign(new Error(`The spec contradicts itself (${says.join('; ')}), and nothing was run. Ask the user which one they want. Do not choose for them, and do not drop one to make this run.` +
        (unread.length ? ` Also not understood: ${unread.join('; ')}.` : '')), { conflicts: says, unread });
    }
    if (unread.length && !(opts.allowUnread || opts['allow-unread'])) {
      throw Object.assign(new Error(`Not understood in the spec: ${unread.join('; ')}. Nothing was run. Rewrite or remove it, or run with allowUnread (--allow-unread) and say that it was not checked.`), { unread });
    }
    s = state; notChecked = unread;
    // A requirement the spec left out is sized on a default. Say which, so nobody mistakes a default for their own number.
    const o = s.ota, given = label => applied.some(a => a.startsWith(label));
    for (const [label, says] of [['Node', node ? null : 'process: generic 1.8 V example, not a foundry process'], ['Gain', `gain: at least ${o.targetGain} dB`], ['GBW', `bandwidth: at least ${o.targetGbw} MHz`],
      ['PM', `phase margin: at least ${o.targetPm} deg`], ['Power', `power: at most ${o.targetPower} uW`], ['CL', `load: ${o.cl} pF`]]) if (says && !given(label)) assumed.push(says);
  }
  if (opts.ota !== undefined) {
    const { topology, ...given } = opts.ota || {};
    if (topology !== undefined && given.topo === undefined) given.topo = topology;
    const known = ctx.icDefaultOta(), bad = Object.keys(given).filter(k => !Object.hasOwn(known, k) || typeof given[k] !== typeof known[k]);
    if (bad.length) throw new Error(`Unknown or wrongly typed sizing values: ${bad.join(', ')}. Use ${Object.keys(known).join(', ')}.`);
    if (given.topo !== undefined) {
      const topo = ['folded', 'telescopic', 'miller'].find(t => given.topo.toLowerCase().includes(t));
      if (!topo) throw new Error(`Unknown topology "${given.topo}". Use miller, folded or telescopic.`);
      given.topo = topo;
    }
    Object.assign(s.ota, given);
  }
  return { state: s, notChecked, assumed };
}

function buildState(ctx, opts = {}) {
  const { state: s, notChecked, assumed } = startState(ctx, opts);
  if (opts.corners && typeof opts.corners === 'object') {
    const allowed = ctx.icDefaultCorners();
    for (const k of Object.keys(allowed)) if (opts.corners[k] !== undefined) s.corners[k] = opts.corners[k];
  }
  return { s: ctx.icValidate(s), notChecked, assumed };
}

function runCommand(cmd, opts = {}) {
  const ctx = loadIcRuntime();
  if (cmd === 'parse-trace') return ctx.icParseTrace(opts.text ?? fs.readFileSync(opts.file, 'utf8'));
  if (cmd === 'parse-op') return ctx.icParseOp(opts.text ?? fs.readFileSync(opts.file, 'utf8'));
  if (cmd === 'parse-pvt') return ctx.icParsePvt(opts.text ?? fs.readFileSync(opts.file, 'utf8'));
  if (cmd === 'parse-sta') return ctx.icParseSta(opts.text ?? fs.readFileSync(opts.file, 'utf8'));
  if (cmd === 'parse-parasitics') return ctx.icParseParasitics(opts.text ?? fs.readFileSync(opts.file, 'utf8'));
  if (cmd === 'parse-model') return ctx.icParseSpiceModel(opts.text ?? fs.readFileSync(opts.file, 'utf8'));

  const { s, notChecked, assumed } = buildState(ctx, opts), result = runDesignCommand(ctx, cmd, opts, s);
  return { ...(notChecked.length ? { notChecked } : {}), ...(assumed.length ? { assumed } : {}), ...result };
}

// The margin table with its columns named, so nobody reads the margin as the result.
// Offset and noise are judged at the nominal corner, so the 45-corner report does not hold them. A list of limits
// without them reads as "all met" when one of them fails.
function nominalRows(ctx, s) {
  const nom = ctx.icEvaluateOta(s), num = v => +v.toPrecision(4);
  return [['Offset', nom.sigVos3Mv, s.ota.targetOffset || 5, 'mV'], ['Noise', nom.noiseUv, s.ota.targetNoise || 100, 'µVrms']].map(([limit, v, max, unit]) => ({
    limit, target: `≤ ${max} ${unit}`, nominal: `${num(v)} ${unit}`, worst: `${num(v)} ${unit}`, margin: `${num(max - v)} ${unit}`, meets: v <= max * (1 + 1e-6), corner: 'nominal' }));
}
function marginRows(ctx, s, rep) {
  const raw = ctx.icOtaMargins(s, rep.otaCorners);
  return [...ctx.icMarginRows(s, rep, null).map(([limit, target, nominal, worst, margin, corner], i) => ({ limit, target, nominal, worst, margin, meets: raw[i].margin > -1e-6, corner })), ...nominalRows(ctx, s)];
}

function runDesignCommand(ctx, cmd, opts, s) {
  if (cmd === 'evaluate') return { node: s.node, ota: s.ota, metrics: ctx.icEvaluateOta(s) };
  if (cmd === 'pvt') {
    const rep = ctx.icCheckAll(s);
    return {
      node: s.node, ota: s.ota, summary: rep.summary,
      margins: marginRows(ctx, s, rep),
      // Each fix says what it changes and where every limit ends up, not the estimator's raw numbers at each corner.
      fixes: ctx.icFixAdvisor(s, rep).map(f => {
        const rows = [...f.margins.map(m => [m.label, +m.worst.r[m.key].toPrecision(4) + ' ' + m.unit, m.margin > -1e-6]), ...nominalRows(ctx, { ...s, ota: f.ota }).map(r => [r.limit, r.worst, r.meets])];
        return { change: f.label, param: f.param, from: f.from, to: f.to, unit: f.pUnit, limitsStillMissed: rows.filter(r => !r[2]).length,
          worst: Object.fromEntries(rows.map(([limit, worst, meets]) => [limit, worst + (meets ? '' : ' (misses)')])) };
      })
    };
  }
  if (cmd === 'optimize') {
    const { optimizeContinuous } = require('./ic-opt.cjs');
    const best = optimizeContinuous(ctx, s);
    const next = { ...s, ota: best.ota };
    const rep = ctx.icCheckAll(next);
    const pareto = ctx.icParetoOta(next).front.map(({ ota, ...rest }) => rest);
    return { gap: best.gap, powerUw: best.power, ota: best.ota, margins: marginRows(ctx, next, rep), pareto };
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
    if (c === 'pair-schematic') return { format: 'spice', deck: ctx.icPairSchematic(s, opts.pattern || 'ABBA') };
    if (c === 'lvs') return { format: 'sh', deck: ctx.icLvsScript(s, opts.pattern || 'ABBA') };
    if (c === 'post-layout') return { format: 'cir', deck: ctx.icPostLayoutDeck(ctx.icPdkSpiceTb(s, 'stb'), s, opts.pattern || 'ABBA') };
    return { format: 'cir', deck: ctx.icSpiceNetlist(s, c) };
  }
  if (cmd === 'explain') return { node: s.node, ota: s.ota, ...ctx.icExplainOta(s) };
  if (cmd === 'brief') return { brief: ctx.icAiBrief(s) };
  if (cmd === 'element') {
    const q = String(opts.symbol || opts.query || opts.file || 'Si').trim().toLowerCase();
    const el = ctx.ELEMENTS.find(e => e.s.toLowerCase() === q || e.n.toLowerCase() === q || String(e.z) === q);
    if (!el) throw new Error('Element not found: ' + q);
    return el;
  }
  if (cmd === 'silicon') {
    const fab = ctx.icStudyDefaults(ctx.icFabFields, opts.fab || {});
    const si = ctx.icSilicon(s, fab);
    const metals = ['Cu', 'Al', 'Co', 'Ru'].map(sym => {
      const e = ctx.ELEMENTS.find(x => x.s === sym);
      return { symbol: sym, name: e.n, bulkRhoNm: e.res * 1e9, ...ctx.icThinFilmRes(sym, e.res, s.values.width, fab.thick, s.values.length, fab.liner) };
    });
    return { tempC: s.values.temp, silicon: si, interconnects: metals };
  }
  if (cmd === 'pcb-z0') {
    const w = +(opts.w || 0.2), h = +(opts.h || 0.1), t = +(opts.t || 0.035), er = +(opts.er || 4.2);
    const weff = w + (t / Math.PI) * (1 + Math.log(2 * h / Math.max(1e-6, t)));
    const u = weff / h;
    const ereff = (er + 1) / 2 + ((er - 1) / 2) / Math.sqrt(1 + 12 / Math.max(1e-6, u));
    const z0 = u <= 1 ? (60 / Math.sqrt(ereff)) * Math.log(8 / u + u / 4) : 120 * Math.PI / (Math.sqrt(ereff) * (u + 1.393 + 0.667 * Math.log(u + 1.444)));
    return { wMm: w, hMm: h, tMm: t, er, erEff: ereff, z0Ohm: z0 };
  }
  if (cmd === 'rf-patch') {
    const fGhz = +(opts.fGhz || 2.45), er = +(opts.er || 4.4), hMm = +(opts.hMm || 1.6);
    const c = 299792458, f = fGhz * 1e9;
    const wMm = (c / (2 * f)) * Math.sqrt(2 / (er + 1)) * 1e3;
    const ereff = (er + 1) / 2 + ((er - 1) / 2) / Math.sqrt(1 + 12 * hMm / wMm);
    const dL = 0.412 * hMm * ((ereff + 0.3) * (wMm / hMm + 0.264)) / ((ereff - 0.258) * (wMm / hMm + 0.8));
    const lMm = (c / (2 * f * Math.sqrt(ereff))) * 1e3 - 2 * dL;
    return { fGhz, er, hMm, erEff: ereff, widthMm: wMm, lengthMm: lMm };
  }
  if (cmd === 'pdn') {
    const {pdnProposal} = require('./eda-flow.cjs');
    return pdnProposal({totalMw:+(opts.totalMw || 0), dynLogicMw:+(opts.dynMw || 0), clkMw:+(opts.clkMw || 0),
      sramDynMw:+(opts.sramMw || 0), leakMw:+(opts.leakMw || 0), vdd:+(opts.vdd || 1.8), vin:opts.vin ? +opts.vin : null,
      ripplePct: opts.ripplePct ? +opts.ripplePct : undefined});
  }
  throw new Error('Unknown command: ' + cmd);
}

const BRIDGE_CMDS = ['jobs', 'prune', 'snapshots'];
async function runBridgeCommand(cmd, opts) {
  const base = 'http://127.0.0.1:' + (opts.port || 8765);
  const call = async (url, body) => {
    const r = await fetch(base + url, body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : undefined);
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || ('bridge HTTP ' + r.status));
    return data;
  };
  if (cmd === 'jobs') return call('/jobs');
  if (cmd === 'prune') return call('/store-prune', {keep: +(opts.keep || 0)});
  if (cmd === 'snapshots') {
    const [digital, ic] = await Promise.all([call('/snapshots'), call('/ic-snapshots')]);
    return {digital: digital.snapshots, ic: ic.snapshots};
  }
  throw new Error('Unknown bridge command: ' + cmd);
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
  (async () => {
    try {
      const res = BRIDGE_CMDS.includes(cmd)
        ? await runBridgeCommand(cmd, opts).catch(e => { throw new Error(e.message + ' · start the bridge with: node scripts/wb-bridge.cjs'); })
        : require('./evidence.cjs').withEvidence(require('./evidence.cjs').CLI_TOOLS[cmd], opts, runCommand(cmd, opts));
      process.stdout.write(typeof res.deck === 'string' && opts.raw ? res.deck : JSON.stringify(res, null, 2) + '\n');
    } catch (err) {
      process.stderr.write(err.message + '\n');
      process.exit(1);
    }
  })();
}

module.exports = { runCommand, loadIcRuntime, startState, marginRows, runBridgeCommand };
