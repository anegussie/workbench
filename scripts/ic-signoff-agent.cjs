#!/usr/bin/env node
// Multi-corner ngspice PVT & .op saturation-margin sign-off agent.
// Runs ngspice across 5 extreme PVT corners (TT, SS/low-VDD/hot, FF/high-VDD/cold, FS, SF),
// checks DC gain, UGF, PM, and MOSFET Vds-Vdsat saturation margin, and iterates sizing if needed.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadIcRuntime, startState, marginRows } = require('./ic-cli.cjs');
const { optimizeContinuous, resizeFromSimulation } = require('./ic-opt.cjs');
const { findPdkRoot, applyPdkToDeck, runNgspiceDeck, measureOta, checkOta } = require('./ic-agent.cjs');

function findNgspice(explicit) {
  if (explicit && fs.existsSync(explicit)) return explicit;
  try { return execFileSync('which', ['ngspice'], { encoding: 'utf8' }).trim(); } catch {}
  return null;
}

function runPvtSignoffAgent(opts = {}) {
  const ctx = loadIcRuntime();
  let { state: s, notChecked, assumed } = startState(ctx, opts);
  s = ctx.icValidate(s);
  s.ota = optimizeContinuous(ctx, s).ota;

  const ngspiceBin = findNgspice(opts.ngspice);
  if (!ngspiceBin) {
    const rep = ctx.icCheckAll(s);
    return { mode: 'analytical-only', ...(notChecked.length ? { notChecked } : {}), ...(assumed.length ? { assumed } : {}), ota: s.ota, margins: marginRows(ctx, s, rep) };
  }

  const pdkRoot = findPdkRoot(opts.pdkRoot || opts['pdk-root'], s.node);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-signoff-'));
  const maxIter = Math.max(1, Math.min(5, Math.floor(Number(opts.maxIter || opts['max-iter']) || 3)));
  const corners = opts.sweep==='full' ? ctx.icCornerList(s) : ctx.icLegacyCorners(s);
  const history=[];
  let finalCorners, allPass=false, aim;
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
      ({ota:s.ota,aim}=resizeFromSimulation(ctx,s,finalCorners,aim));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return { mode: 'ngspice-pvt-signoff', ...(notChecked.length ? { notChecked } : {}), ...(assumed.length ? { assumed } : {}), allPass, iterations:history.length, ota:history.at(-1).ota, corners:finalCorners, history,
    node:s.node, model:pdkRoot?'PDK':'Level 1', coverage:corners.length, simulator:ngspiceBin };
}

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { const k = args[i].slice(2); opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
  }
  console.log(JSON.stringify(require('./evidence.cjs').withEvidence('run_ngspice_pvt_signoff', opts, runPvtSignoffAgent(opts)), null, 2));
}

module.exports = { runPvtSignoffAgent };
