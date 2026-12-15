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
const { findPdkRoot, applyPdkToDeck, runNgspiceDeck, measureOta, checkOta } = require('./ic-agent.cjs');

function findNgspice(explicit) {
  if (explicit && fs.existsSync(explicit)) return explicit;
  try { return execFileSync('which', ['ngspice'], { encoding: 'utf8' }).trim(); } catch {}
  return null;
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

  const pdkRoot = findPdkRoot(opts.pdkRoot || opts['pdk-root'], s.node);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-signoff-'));
  const maxIter = Math.max(1, Math.min(5, Math.floor(Number(opts.maxIter || opts['max-iter']) || 3)));
  const corners = opts.sweep==='full' ? ctx.icCornerList(s) : ctx.icLegacyCorners(s);
  const history=[];
  let finalCorners, allPass=false;
  try {
    for (let iter=1;iter<=maxIter;iter++) {
      finalCorners=corners.map((cn,i)=>{
        const cs=ctx.icApplyCorner(s,cn);
        const deck=applyPdkToDeck(ctx.icOtaStbDeck(cs),s.node,pdkRoot,cn.name);
        const run=runNgspiceDeck(ngspiceBin,tmpDir,'iteration-'+iter+'-'+i+'.cir',deck,opts.env);
        const sim=measureOta(ctx,run,cs);
        return {corner:cn.name,vdd:cs.values.vdd,temp:cs.values.temp,...sim,...checkOta(sim,s.ota)};
      });
      allPass=finalCorners.every(c=>c.pass);
      history.push({iter,ota:{...s.ota},corners:finalCorners,allPass});
      if(allPass||iter===maxIter||finalCorners.some(c=>c.missing.length))break;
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

  return { mode: 'ngspice-pvt-signoff', allPass, iterations:history.length, ota:history.at(-1).ota, corners:finalCorners, history,
    node:s.node, model:pdkRoot?'PDK':'Level 1', coverage:corners.length, simulator:ngspiceBin };
}

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { const k = args[i].slice(2); opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
  }
  console.log(JSON.stringify(runPvtSignoffAgent(opts), null, 2));
}

module.exports = { runPvtSignoffAgent };
