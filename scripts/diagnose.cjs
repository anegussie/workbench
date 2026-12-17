#!/usr/bin/env node
// Unified deterministic failure & log diagnostics for ngspice, OpenSTA, and Touchstone (.s1p/.s2p).
// Usage: node scripts/diagnose.cjs --kind ngspice|sta|touchstone --file <path>
'use strict';

const fs = require('fs');
const { loadIcRuntime } = require('./ic-cli.cjs');

function diagnoseNgspice(text) {
  const issues = [];
  if (/timestep too small/i.test(text)) {
    issues.push({
      code: 'TRAN_TIMESTEP',
      severity: 'error',
      summary: 'Transient solver stalled (timestep too small).',
      fixes: [
        'Add .options method=gear reltol=1e-3 abstol=1e-11 vntol=1e-5',
        'Increase rise/fall times on PULSE sources (avoid < 10 ps ideal edges) or add small series R / shunt C on high-Z nodes',
        'Try uic on .tran or .options gmin=1e-11'
      ]
    });
  }
  if (/singular matrix|no dc path to ground|check node/i.test(text)) {
    const node = text.match(/check node\s+(\S+)/i)?.[1] || 'floating node';
    issues.push({
      code: 'SINGULAR_MATRIX',
      severity: 'error',
      summary: `Singular matrix or floating node detected (${node}).`,
      fixes: [
        `Ensure node "${node}" has a DC path to ground (add 1 GΩ shunt resistor or check capacitor-only loops)`,
        'Verify no two ideal voltage sources or inductors are connected in parallel'
      ]
    });
  }
  if (/gmin stepping failed|source stepping failed|no convergence in dc/i.test(text)) {
    issues.push({
      code: 'DC_OP_CONVERGENCE',
      severity: 'error',
      summary: 'DC operating point failed to converge.',
      fixes: [
        'Use closed-loop DC feedback (Lfb=1e9, Cinj=1e6) instead of open-loop high-gain OTA biasing',
        'Add .nodeset v(out)=VDD/2 and .options itl1=500 gminsteps=20'
      ]
    });
  }
  if (/can't find init file|could not find library|unable to find definition of model/i.test(text)) {
    const model = text.match(/model\s+(\S+)/i)?.[1] || 'PDK model';
    issues.push({
      code: 'MISSING_MODEL',
      severity: 'error',
      summary: `Missing model or library reference (${model}).`,
      fixes: [
        'Verify $PDK_ROOT is expanded to an absolute path in .lib statements',
        'Check prefix (X for SKY130/GF180 subcircuits vs M for Level 1 MOSFET models)'
      ]
    });
  }
  return { kind: 'ngspice', healthy: issues.length === 0, issueCount: issues.length, issues };
}

function diagnoseSta(text) {
  const ctx = loadIcRuntime();
  const paths = ctx.icParseSta(text);
  const violations = paths.filter(p => p.slack < 0);
  const worst = paths[0];
  const isHold = /min|hold/i.test(worst['path type'] || '');
  const recs = violations.length ? [
    isHold
      ? `Hold violation (${worst.slack} ns on ${worst.startpoint} -> ${worst.endpoint}): insert delay buffers on data path or reduce positive clock skew.`
      : `Setup violation (${worst.slack} ns on ${worst.startpoint} -> ${worst.endpoint}): upsize critical-path cells, reduce fanout/wire RC, or relax clock period by at least ${Math.abs(worst.slack).toFixed(3)} ns.`,
    `${violations.length} of ${paths.length} paths violate timing; prioritize the top ${Math.min(5, violations.length)} paths in group "${worst['path group'] || 'default'}".`
  ] : ['All reported timing paths meet setup/hold targets with positive slack.'];
  return { kind: 'sta', healthy: violations.length === 0, totalPaths: paths.length, violations: violations.length, worstPath: worst, recommendations: recs };
}

function diagnoseTouchstone(text, z0 = 50) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('!'));
  const hdr = lines.find(l => l.startsWith('#')) || '# GHz S RI R 50';
  const parts = hdr.toUpperCase().split(/\s+/);
  const unitMult = { HZ: 1, KHZ: 1e3, MHZ: 1e6, GHZ: 1e9 }[parts[1]] || 1e9;
  const fmt = parts[3] || 'RI';
  const refZ = parts[5] ? +parts[5] : z0;
  const pts = [];
  for (const l of lines) {
    if (l.startsWith('#')) continue;
    const nums = l.split(/\s+/).map(Number);
    if (nums.length < 3 || !Number.isFinite(nums[0])) continue;
    const fHz = nums[0] * unitMult;
    let re, im;
    if (fmt === 'RI') { re = nums[1]; im = nums[2]; }
    else if (fmt === 'MA') { re = nums[1] * Math.cos(nums[2] * Math.PI / 180); im = nums[1] * Math.sin(nums[2] * Math.PI / 180); }
    else { const mag = 10 ** (nums[1] / 20); re = mag * Math.cos(nums[2] * Math.PI / 180); im = mag * Math.sin(nums[2] * Math.PI / 180); }
    const mag = Math.hypot(re, im), rlDb = -20 * Math.log10(Math.max(1e-9, mag));
    const vswr = mag >= 0.999 ? 999 : (1 + mag) / (1 - mag);
    const den = (1 - re) ** 2 + im ** 2;
    const rLoad = refZ * (1 - re * re - im * im) / Math.max(1e-9, den);
    const xLoad = refZ * (2 * im) / Math.max(1e-9, den);
    pts.push({ fGhz: +(fHz / 1e9).toFixed(4), s11Mag: +mag.toFixed(4), returnLossDb: +rlDb.toFixed(2), vswr: +vswr.toFixed(2), rLoad: +rLoad.toFixed(1), xLoad: +xLoad.toFixed(1) });
  }
  if (!pts.length) throw new Error('No valid Touchstone S11 samples found.');
  const worst = pts.reduce((a, b) => b.s11Mag > a.s11Mag ? b : a);
  const best = pts.reduce((a, b) => b.s11Mag < a.s11Mag ? b : a);
  const healthy = worst.returnLossDb >= 10;
  const recs = healthy
    ? [`Return loss stays ≥ 10 dB across all ${pts.length} points (worst ${worst.returnLossDb} dB, VSWR ${worst.vswr} at ${worst.fGhz} GHz).`]
    : [
        `Poor impedance match at ${worst.fGhz} GHz: RL = ${worst.returnLossDb} dB (VSWR ${worst.vswr}, Z_in ≈ ${worst.rLoad} ${worst.xLoad >= 0 ? '+' : '-'} j${Math.abs(worst.xLoad)} Ω).`,
        `Add a series ${worst.xLoad >= 0 ? 'capacitor' : 'inductor'} to cancel j${worst.xLoad} Ω reactance and an L-network matching ${worst.rLoad} Ω to ${refZ} Ω.`
      ];
  return { kind: 'touchstone', healthy, points: pts.length, refZ, bestMatch: best, worstMatch: worst, recommendations: recs };
}

function diagnoseHardwareLog({ kind, text }) {
  if (kind === 'ngspice') return diagnoseNgspice(text);
  if (kind === 'sta') return diagnoseSta(text);
  if (kind === 'touchstone') return diagnoseTouchstone(text);
  throw new Error('Unsupported kind: ' + kind + ' (use ngspice, sta, or touchstone)');
}

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { const k = args[i].slice(2); opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
  }
  const text = opts.text ?? fs.readFileSync(opts.file, 'utf8');
  console.log(JSON.stringify(require('./evidence.cjs').withEvidence('diagnose_hardware_log', {}, diagnoseHardwareLog({ kind: opts.kind || 'ngspice', text })), null, 2));
}

module.exports = { diagnoseHardwareLog };
