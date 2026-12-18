#!/usr/bin/env node
// Closed-loop ngspice-in-the-loop IC sizing agent.
// Usage: node scripts/ic-agent.cjs --spec "SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW" [--ngspice /path/to/ngspice] [--max-iter 5]
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadIcRuntime, startState, marginRows } = require('./ic-cli.cjs');
const { resizeFromSimulation } = require('./ic-opt.cjs');

function findNgspice(explicit) {
  if (explicit && fs.existsSync(explicit)) return explicit;
  try {
    return execFileSync('which', ['ngspice'], { encoding: 'utf8' }).trim();
  } catch {}
  return null;
}

const { detectPdk, toBsim4Deck, trimPdkLib } = require('./pdk-smoke.cjs');
const { createHash } = require('node:crypto');
const digest = text => createHash('sha256').update(text).digest('hex');

function findPdkRoot(explicit, node = 'sky130') {
  const root = explicit || process.env.PDK_ROOT;
  const kit = ['sky130','gf180'].includes(node) && detectPdk(node, root);
  if (!kit && root) throw Error('No '+node+' model library under '+root);
  return kit ? path.resolve(kit.root) : null;
}

function applyPdkToDeck(deck, node, pdkRoot, corner = 'TT') {
  if (!pdkRoot) return deck;
  const lib = detectPdk(node, pdkRoot)?.lib;
  if (!lib) throw Error('Missing '+node+' library for '+corner);
  const result = toBsim4Deck(deck,node,lib,corner);
  const section = result.match(/^\.lib ".+" (\S+)/m)?.[1];
  if (!result.includes('.lib "' + lib + '" ') || /^\.model [np]ch|^M\w+\s/m.test(result) || !/^XM\d+\s/m.test(result))
    throw Error('Incomplete PDK substitution for '+corner);
  return result.replace(/^\* Level 1.*$/m,'* PDK '+node+' · '+section);
}

const ngspiceTimeoutMs = 60000;
function runNgspiceDeck(ngspiceBin, dir, name, deck, extraEnv = {}) {
  const file = path.join(dir, name);
  const env = { ...process.env, ...extraEnv };
  const invoke = text => {
    fs.writeFileSync(file, trimPdkLib(text), 'utf8');
    const run = () => execFileSync(ngspiceBin, ['-b', file], {cwd:dir,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:128*1024*1024,timeout:ngspiceTimeoutMs});
    // A computer that sleeps mid-run wakes to an expired timeout, so one timeout is not yet a hang.
    try { return run(); } catch (e) { if (e.code !== 'ETIMEDOUT') throw e; return run(); }
  };
  // The listing repeats the model bins for every device, so an extracted layout lists tens of megabytes.
  // Subcircuit instance names vary across libraries. Inspect the expanded
  // topology before probing; ambiguous wrappers leave the check incomplete.
  if (/^XM\d+\s/m.test(deck) && deck.includes('OP_BEGIN')) {
    const listing = invoke(deck.replace(/\.control[\s\S]*?\.endc/,'.control\nlisting expand\nquit\n.endc'));
    const paths = [...listing.matchAll(/^\s*\d+\s*:\s*(m\.(xm\d+)\.[\w.]+)\s/gmi)];
    deck = deck.replace(/^print @(m\d+)\[id\].*$/gmi,(line,id)=>{
      const hits = paths.filter(m=>m[2].toLowerCase()==='x'+id.toLowerCase());
      return hits.length===1 ? line.replaceAll('@'+id,'@'+hits[0][1]) : '* Missing unique operating point for '+id;
    });
    // The input range probe reads the same devices. An unmapped one fails its measurement, so the range stays unknown.
    deck = deck.replace(/^(?:save|let) .*@m\d+\[.*$/gm,line=>line.replace(/@(m\d+)(?=\[)/g,(at,id)=>{
      const hits = paths.filter(m=>m[2].toLowerCase()==='x'+id);
      return hits.length===1 ? '@'+hits[0][1] : at;
    }));
  }
  const output = deck.match(/^wrdata (ic-(?:ac|wave|stb|step)\.txt) /m)?.[1];
  const read = f => f && fs.existsSync(path.join(dir,f)) ? fs.readFileSync(path.join(dir,f),'utf8') : null;
  for (const f of [output,'ic-noise.txt']) if (f) fs.rmSync(path.join(dir,f),{force:true});
  const log = invoke(deck);
  const lib = deck.match(/^\.lib "([^"]+)" (\S+)/mi);
  return {log, wave:read(output), noise:read('ic-noise.txt'), provenance:{
    deckSha256:digest(deck),model:lib?'PDK':'Level 1',section:lib?.[2]??null,
    library:lib?.[1]??null,librarySha256:lib?digest(fs.readFileSync(lib[1])):null,
    powerSource:'ngspice DC supply current'
  }};
}

function measureOta(ctx, run, state) {
  const stb=run.wave?ctx.icParseTrace(run.wave):null;
  let devices=[];
  try { devices=ctx.icParseOp(run.log); } catch { /* Missing probes cannot pass. */ }
  const expected=[...ctx.icReferenceDeck(state,'ota').matchAll(/^(M\d+)\s/gm)].map(m=>m[1]);
  const margins=expected.map(name=>{
    const d=devices.find(row=>row.name===name);
    return {name,mv:d && Number.isFinite(d.vds) && Number.isFinite(d.vdsat)?(Math.abs(d.vds)-Math.abs(d.vdsat))*1000:null};
  });
  const missingDevices=margins.filter(d=>d.mv==null).map(d=>d.name);
  // The simulated transistors match perfectly, so the estimated 3-sigma mismatch is added to what was simulated.
  const nom=ctx.icMeasuredRejection(run.log), est=ctx.icEvaluateOta(state), level=db=>10**(-db/20);
  const withMismatch=(sim,k)=>sim==null?null:-20*Math.log10(level(sim)+level(est[k+'Db'])-level(est[k+'NomDb']));
  return {gainDb:stb?.rows[0][1]??null,gbwMhz:stb?.unity?stb.unity/1e6:null,pmDeg:stb?.pm??null,
    powerUw:ctx.icMeasuredPower(run.log),swingV:ctx.icMeasuredSwing(run.log),cmV:ctx.icMeasuredCm(run.log),
    psrrDb:withMismatch(nom.psrr,'psrr'),cmrrDb:withMismatch(nom.cmrr,'cmrr'),psrrNomDb:nom.psrr,cmrrNomDb:nom.cmrr,minSatMv:missingDevices.length?null:Math.min(...margins.map(d=>d.mv)),
    triodeDevices:margins.filter(d=>d.mv!=null&&d.mv<0).map(d=>d.name),missingDevices,devices,provenance:run.provenance};
}

function checkOta(sim, o) {
  const checks=[['gainDb',o.targetGain],['gbwMhz',o.targetGbw],['pmDeg',o.targetPm],['powerUw',o.targetPower],['swingV',o.targetSwing],['cmV',o.targetCm],['psrrDb',o.targetPsrr],['cmrrDb',o.targetCmrr],['minSatMv',0]];
  const missing=checks.filter(([k])=>!Number.isFinite(sim[k])).map(([k])=>k);
  const failed=checks.filter(([k,v])=>Number.isFinite(sim[k])&&(k==='powerUw'?sim[k]>v:sim[k]<v)).map(([k])=>k);
  return {pass:!missing.length&&!failed.length,missing,failed};
}

function closedLoopDesign(opts = {}) {
  const ctx = loadIcRuntime();
  let { state: s, notChecked, assumed } = startState(ctx, opts);
  s = ctx.icValidate(s);

  // Step 1: Analytical 45-corner optimization as starting point
  const initOpt = ctx.icOptimize(s);
  s.ota = { ...initOpt.ota };

  const ngspiceBin = findNgspice(opts.ngspice);
  if (!ngspiceBin) {
    const rep = ctx.icCheckAll(s);
    return {
      mode: 'analytical-only', ...(notChecked.length ? { notChecked } : {}), ...(assumed.length ? { assumed } : {}),
      note: 'ngspice not found; pass --ngspice /path/to/ngspice for closed-loop SPICE verification.',
      ota: s.ota,
      analytical: ctx.icEvaluateOta(s),
      margins: marginRows(ctx, s, rep)
    };
  }

  const maxIter = Math.max(1, Math.min(10, Math.floor(Number(opts.maxIter || opts['max-iter']) || 5)));
  const pdkRoot = findPdkRoot(opts.pdkRoot || opts['pdk-root'], s.node);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-agent-'));
  const history = [];
  let converged = false, aim;

  try {
    for (let iter = 1; iter <= maxIter; iter++) {
      const an = ctx.icEvaluateOta(s);
      const stbRun = runNgspiceDeck(ngspiceBin, tmpDir, `iter${iter}_stb.cir`, applyPdkToDeck(ctx.icOtaStbDeck(s), s.node, pdkRoot), opts.env);
      const stepRun = runNgspiceDeck(ngspiceBin, tmpDir, `iter${iter}_step.cir`, applyPdkToDeck(ctx.icOtaStepDeck(s), s.node, pdkRoot), opts.env);
      const step = stepRun.wave ? ctx.icParseTrace(stepRun.wave) : null;
      const sim = {...measureOta(ctx,stbRun,s),stepProvenance:stepRun.provenance,
        slewVus:step?.stepMetrics?.slewVus??null,overshootPct:step?.stepMetrics?.overshootPct??null,
        settleNs:step?.stepMetrics?.settleNs??null};
      const {pass,missing,failed} = checkOta(sim,s.ota);
      history.push({ iter, ota: { ...s.ota }, analytical: { gainDb: an.gainDb, gbwMhz: an.gbwMhz, pmDeg: an.pmDeg, powerUw: an.powerUw, swingV: an.swingV, cmV: an.cmV, psrrDb: an.psrrDb, cmrrDb: an.cmrrDb }, simulated: sim, pass, missing, failed });
      if (pass) { converged = true; break; }
      if (iter===maxIter || missing.length) break;

      ({ ota: s.ota, aim } = resizeFromSimulation(ctx, s, [sim], aim));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return {
    mode: 'closed-loop-ngspice', ...(notChecked.length ? { notChecked } : {}), ...(assumed.length ? { assumed } : {}),
    converged,
    iterations: history.length,
    finalOta: s.ota,
    finalSimulated: history.at(-1).simulated,
    finalAnalytical: history.at(-1).analytical,
    history
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const k = args[i].slice(2);
      opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
    }
  }
  try {
    process.stdout.write(JSON.stringify(require('./evidence.cjs').withEvidence('closed_loop_simulate_and_size', opts, closedLoopDesign(opts)), null, 2) + '\n');
  } catch (err) {
    process.stderr.write(err.message + '\n');
    process.exit(1);
  }
}

module.exports = { closedLoopDesign, findPdkRoot, applyPdkToDeck, runNgspiceDeck, measureOta, checkOta };
