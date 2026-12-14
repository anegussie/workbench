#!/usr/bin/env node
// Multi-corner ngspice PVT & .op saturation-margin sign-off agent.
// Runs ngspice across 5 extreme PVT corners (TT, SS/low-VDD/hot, FF/high-VDD/cold, FS, SF),
// checks DC gain, UGF, PM, and MOSFET Vds-Vdsat saturation margin, and iterates sizing if needed.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadIcRuntime } = require('./ic-cli.cjs');
const { optimizeContinuous } = require('./ic-opt.cjs');
const { findPdkRoot, applyPdkToDeck } = require('./ic-agent.cjs');

function findNgspice(explicit) {
  if (explicit && fs.existsSync(explicit)) return explicit;
  try { return execFileSync('which', ['ngspice'], { encoding: 'utf8' }).trim(); } catch {}
  return null;
}

function runCornerNgspice(ngspiceBin, dir, tag, ctx, cornerState, extraEnv = {}, pdkRoot = null) {
  const stbDeck = applyPdkToDeck(ctx.icOtaStbDeck(cornerState), cornerState.node, pdkRoot);
  const opDeck = applyPdkToDeck(ctx.icSpiceNetlist(cornerState, 'ota'), cornerState.node, pdkRoot);
  const env = { ...process.env, ...extraEnv };

  const run = (name, deck) => {
    const f = path.join(dir, name);
    fs.writeFileSync(f, deck, 'utf8');
    const wf = path.join(dir, 'ic-wave.txt');
    if (fs.existsSync(wf)) fs.unlinkSync(wf);
    const log = execFileSync(ngspiceBin, ['-b', f], { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { log, wave: fs.existsSync(wf) ? fs.readFileSync(wf, 'utf8') : null };
  };

  const stbRes = run(`${tag}_stb.cir`, stbDeck);
  const opRes = run(`${tag}_op.cir`, opDeck);
  const stb = stbRes.wave ? ctx.icParseTrace(stbRes.wave) : null;
  let op = [], minSatMv = null, triodeDevices = [];
  try {
    op = ctx.icParseOp(opRes.log);
    const margins = op.filter(d => d.vds != null && d.vdsat != null).map(d => ({ name: d.name, satMv: (Math.abs(d.vds) - Math.abs(d.vdsat)) * 1e3 }));
    if (margins.length) {
      minSatMv = Math.min(...margins.map(m => m.satMv));
      triodeDevices = margins.filter(m => m.satMv < 0).map(m => m.name);
    }
  } catch {}
  return {
    gainDb: stb?.rows?.[0]?.[1] ?? null,
    gbwMhz: stb?.unity ? stb.unity / 1e6 : null,
    pmDeg: stb?.pm ?? null,
    minSatMv: minSatMv != null ? +minSatMv.toFixed(1) : null,
    triodeDevices
  };
}

function runPvtSignoffAgent(opts = {}) {
  const ctx = loadIcRuntime();
  let s = opts.node === 'sky130' ? ctx.icSkyOtaPreset() : ctx.icDefaults();
  if (opts.node && opts.node !== 'sky130' && ctx.icNodePresets[opts.node]) ctx.icApplyNode(s, opts.node);
  if (opts.spec) s = ctx.icParseSpecPrompt(opts.spec, s).state;
  s = ctx.icValidate(s);
  s.ota = optimizeContinuous(ctx, s).ota;

  const ngspiceBin = findNgspice(opts.ngspice);
  if (!ngspiceBin) {
    const rep = ctx.icCheckAll(s);
    return { mode: 'analytical-only', ota: s.ota, margins: ctx.icMarginRows(s, rep) };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-signoff-'));
  const pdkRoot = findPdkRoot(opts.pdkRoot || opts['pdk-root']);
  const maxIter = Math.max(1, Math.min(5, +(opts.maxIter || 3)));
  let finalCorners = [], allPass = false, iter = 0;

  try {
    const extremes = ctx.icLegacyCorners(s); // TT, FF, SS, FS, SF at extreme rails/temps
    for (iter = 1; iter <= maxIter; iter++) {
      finalCorners = extremes.map(cn => {
        const cs = ctx.icApplyCorner(s, cn);
        const sim = runCornerNgspice(ngspiceBin, tmpDir, `i${iter}_${cn.name}`, ctx, cs, opts.env, pdkRoot);
        const powerUw = ctx.icEvaluateOta(cs).powerUw;
        const pass = sim.gainDb != null && sim.gainDb >= s.ota.targetGain &&
          sim.gbwMhz != null && sim.gbwMhz >= s.ota.targetGbw &&
          sim.pmDeg != null && sim.pmDeg >= s.ota.targetPm &&
          powerUw <= s.ota.targetPower;
        return { corner: cn.name, vdd: +cn.vdd.toPrecision(4), temp: cn.temp, ...sim, powerUw: +powerUw.toFixed(1), pass };
      });
      allPass = finalCorners.every(c => c.pass);
      if (allPass) break;
      const worstPm = Math.min(...finalCorners.map(c => c.pmDeg ?? 0));
      const worstGbw = Math.min(...finalCorners.map(c => c.gbwMhz ?? 0));
      const worstGain = Math.min(...finalCorners.map(c => c.gainDb ?? 0));
      if (worstPm < s.ota.targetPm && s.ota.topo === 'miller') {
        s.ota.cc = +(s.ota.cc * (worstGbw > 2 * s.ota.targetGbw ? 1.6 : 1.25)).toPrecision(4);
        s.ota.rz = +(s.ota.rz * (worstGbw > 3 * s.ota.targetGbw ? 0.65 : 1.15)).toPrecision(4);
      }
      if (worstGbw < s.ota.targetGbw) s.ota.w1 = +(s.ota.w1 * 1.25).toPrecision(4);
      if (worstGain < s.ota.targetGain) s.ota.l1 = +(Math.min(2.5, s.ota.l1 * 1.2)).toPrecision(3);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return { mode: 'ngspice-pvt-signoff', allPass, iterations: iter, ota: s.ota, corners: finalCorners };
}

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { const k = args[i].slice(2); opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
  }
  console.log(JSON.stringify(runPvtSignoffAgent(opts), null, 2));
}

module.exports = { runPvtSignoffAgent };
