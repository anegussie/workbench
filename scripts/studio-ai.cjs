#!/usr/bin/env node
// Verified NL-to-Schematic circuit synthesizer backed by Schematic Studio's MNA solver & exporters.
// Usage: node scripts/studio-ai.cjs --spec "2nd-order Sallen-Key low-pass filter at 10 kHz"
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadIcRuntime } = require('./ic-cli.cjs');

const ROOT = path.resolve(__dirname, '..');

function loadStudioRuntime() {
  const ctx = loadIcRuntime();
  ctx.crypto = require('crypto');
  const files = ['studio/parts.js', 'studio/drawing.js', 'studio/solver.js', 'studio/bench.js', 'studio/export.js'];
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx);
  }
  vm.runInContext('globalThis.StudioParts=StudioParts;globalThis.StudioMath=StudioMath;globalThis.StudioExport=StudioExport;', ctx);
  return ctx;
}

// Numbers in a request that nothing used, so the caller can say they were not checked.
function unusedNumbers(text, used) {
  let rest = text;
  for (const m of used) rest = rest.replace(m, '|');
  return [...rest.matchAll(/(?:[a-z][a-z-]*\s+)?\d+(?:\.\d+)?\s*-?\s*[a-zµμω%°/]*/g)].map(m => m[0].trim());
}

function synthesizeCircuit(spec = 'RC low-pass filter at 10 kHz') {
  const ctx = loadStudioRuntime();
  const t = String(spec).toLowerCase();
  const used = [];
  const num = (re, scale = 1) => { const m = t.match(re); if (m) used.push(m[0]); return m ? +m[1] * scale : null; };
  const fHz = num(/(\d+(?:\.\d+)?)\s*mhz/, 1e6) || num(/(\d+(?:\.\d+)?)\s*khz/, 1e3) || num(/(\d+(?:\.\d+)?)\s*hz/) || 10000;
  let proj, kind, notChecked = [];
  if (/miller|two[- ]?stage.*ota/.test(t)) {
    kind = 'ota_miller_mos';
    let s = ctx.icSkyOtaPreset();
    try { const parsed = ctx.icParseSpecPrompt(spec, s); s = parsed.state; notChecked = parsed.unread; } catch {}
    proj = ctx.StudioExport.buildFromIc(s, 'ota_miller_mos');
  } else if (/5t|ota/.test(t)) {
    kind = 'ota_5t';
    let s = ctx.icSkyOtaPreset();
    try { const parsed = ctx.icParseSpecPrompt(spec, s); s = parsed.state; notChecked = parsed.unread; } catch {}
    proj = ctx.StudioExport.buildFromIc(s, 'ota_5t');
  } else if (/mirror/.test(t)) {
    kind = 'mirror'; used.length = 0;
    proj = ctx.StudioExport.buildFromIc(ctx.icSkyOtaPreset(), 'mirror');
  } else if (/ldo|regulator/.test(t)) {
    kind = 'ldo';
    const s = ctx.icDefaults();
    used.length = 0; // a frequency means nothing to a regulator
    s.ldo.vin = Math.max(1.8, num(/(\d+(?:\.\d+)?)\s*v\b/) || 5);
    const vout = num(/to\s*(\d+(?:\.\d+)?)\s*v/) || +(s.ldo.vin * 0.65).toFixed(2);
    s.ldo.vout = Math.min(s.ldo.vin - 0.2, vout);
    proj = ctx.StudioExport.buildFromIc(s, 'ldo');
  } else if (/sallen|active|butterworth|aaf/.test(t)) {
    kind = 'sallen_key_lpf';
    proj = ctx.StudioExport.buildFromDspAaf({ fs: fHz * 8, fir: { fp: fHz } });
  } else {
    // Default: 1st-order RC low-pass filter synthesized directly for target cutoff frequency
    kind = 'rc_lpf';
    const vIn = num(/(\d+(?:\.\d+)?)\s*v\b/) || 5, r = 1000, c = 1 / (2 * Math.PI * r * fHz);
    proj = {
      name: `RC Low-Pass (${(fHz >= 1e3 ? (fHz / 1e3).toFixed(2) + ' kHz' : fHz + ' Hz')})`,
      mode: 'ac', start: Math.max(1, fHz / 50), end: fHz * 50, points: 61, drive: 'V1',
      duration: 5 / fHz, tol: 1e-3, trigger: 'Free', active: 0, threshold: 0, layer: 'off',
      probes: ['v:J1.a', '', '', ''], targets: [],
      parts: [
        { id: 'V1', t: 'V', x: 120, y: 216, v: vIn, r: 1, ac: 1 },
        { id: 'R1', t: 'R', x: 240, y: 168, v: r, r: 0 },
        { id: 'C1', t: 'C', x: 348, y: 240, v: c, r: 1 },
        { id: 'G1', t: 'G', x: 120, y: 288, v: 0, r: 0 },
        { id: 'G2', t: 'G', x: 348, y: 312, v: 0, r: 0 },
        { id: 'J1', t: 'J', x: 432, y: 168, v: 0, r: 0, label: 'OUT' }
      ],
      wires: [['V1.b', 'G1.a'], ['C1.b', 'G2.a'], ['V1.a', 'R1.a'], ['R1.b', 'C1.a'], ['R1.b', 'J1.a']]
    };
  }

  if (!kind.startsWith('ota')) notChecked = unusedNumbers(t, [...used, ...(kind === 'rc_lpf' ? [/\b1st\b/] : kind === 'sallen_key_lpf' ? [/\b2nd\b/] : [])]);
  const conn = ctx.StudioParts.connect(proj);
  const sol = ctx.StudioMath.calculate(proj, conn);
  const outIdx = conn.names['J1.a'];
  let dcOutV = null, acFcHz = null;
  if (sol?.bias?.v && outIdx != null) dcOutV = +sol.bias.v[outIdx][0].toFixed(4);
  if (sol?.ac?.f && outIdx != null) {
    const mags = sol.ac.v[outIdx].map(([re, im]) => 20 * Math.log10(Math.max(1e-12, Math.hypot(re, im))));
    const dcDb = mags[0];
    const i3 = mags.findIndex(db => db <= dcDb - 3);
    if (i3 > 0) acFcHz = +sol.ac.f[i3].toFixed(1);
  }
  return {
    kind, ...(notChecked.length ? { notChecked } : {}),
    name: proj.name,
    ercFaults: conn.faults,
    partCount: proj.parts.length,
    wireCount: proj.wires.length,
    verified: { dcOutV, acFcHz },
    spice: ctx.StudioExport.spice(proj, conn),
    kicadSchPreview: ctx.StudioExport.kicadSch(proj, conn).slice(0, 260) + '...'
  };
}

if (require.main === module) {
  const i = process.argv.indexOf('--spec');
  const spec = i >= 0 ? process.argv[i + 1] : '2nd-order Sallen-Key low-pass filter at 10 kHz';
  console.log(JSON.stringify(require('./evidence.cjs').withEvidence('synthesize_circuit', {}, synthesizeCircuit(spec)), null, 2));
}

module.exports = { synthesizeCircuit, unusedNumbers };
