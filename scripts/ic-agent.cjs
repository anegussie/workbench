#!/usr/bin/env node
// Closed-loop ngspice-in-the-loop IC sizing agent.
// Usage: node scripts/ic-agent.cjs --spec "SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW" [--ngspice /path/to/ngspice] [--max-iter 5]
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadIcRuntime } = require('./ic-cli.cjs');

function findNgspice(explicit) {
  if (explicit && fs.existsSync(explicit)) return explicit;
  try {
    return execFileSync('which', ['ngspice'], { encoding: 'utf8' }).trim();
  } catch {}
  return null;
}

function findPdkRoot(explicit) {
  const candidates = [
    explicit,
    process.env.PDK_ROOT,
    path.join(os.homedir(), '.volare', 'volare', 'sky130', 'versions'),
    path.join(os.homedir(), '.volare')
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return null;
}

function applyPdkToDeck(deck, node, pdkRoot) {
  if (!pdkRoot) return deck;
  const skyLib = path.join(pdkRoot, 'sky130A', 'libs.tech', 'ngspice', 'sky130.lib.spice');
  const gfLib = path.join(pdkRoot, 'gf180mcuD', 'libs.tech', 'ngspice', 'sm141064.ngspice');
  if (node === 'sky130' && fs.existsSync(skyLib)) {
    return deck
      .replace(/^\.model nch.*\n\.model pch.*$/m, `.lib "${skyLib}" tt`)
      .replace(/^(M\d+) (.+?) ([np])ch w=(\S+)u l=(\S+)u$/gm, (_, id, pins, t, w, l) =>
        `X${id} ${pins} ${t === 'p' ? 'sky130_fd_pr__pfet_01v8' : 'sky130_fd_pr__nfet_01v8'} W=${w} L=${l}`);
  }
  if (node === 'gf180' && fs.existsSync(gfLib)) {
    return deck
      .replace(/^\.model nch.*\n\.model pch.*$/m, `.lib "${gfLib}" typical`)
      .replace(/^(M\d+) (.+?) ([np])ch w=(\S+)u l=(\S+)u$/gm, (_, id, pins, t, w, l) =>
        `X${id} ${pins} ${t === 'p' ? 'pfet_03v3' : 'nfet_03v3'} W=${w}u L=${l}u`);
  }
  return deck;
}

function runNgspiceDeck(ngspiceBin, dir, name, deck, extraEnv = {}) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, deck, 'utf8');
  for (const out of ['ic-wave.txt', 'ic-noise.txt']) {
    const p = path.join(dir, out);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  const env = { ...process.env, ...extraEnv };
  const log = execFileSync(ngspiceBin, ['-b', file], { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return {
    log,
    wave: fs.existsSync(path.join(dir, 'ic-wave.txt')) ? fs.readFileSync(path.join(dir, 'ic-wave.txt'), 'utf8') : null,
    noise: fs.existsSync(path.join(dir, 'ic-noise.txt')) ? fs.readFileSync(path.join(dir, 'ic-noise.txt'), 'utf8') : null
  };
}

function closedLoopDesign(opts = {}) {
  const ctx = loadIcRuntime();
  let s = opts.node === 'sky130' ? ctx.icSkyOtaPreset() : ctx.icDefaults();
  if (opts.node && opts.node !== 'sky130' && ctx.icNodePresets[opts.node]) ctx.icApplyNode(s, opts.node);
  if (opts.spec) s = ctx.icParseSpecPrompt(opts.spec, s).state;
  if (opts.ota) Object.assign(s.ota, opts.ota);
  s = ctx.icValidate(s);

  // Step 1: Analytical 45-corner optimization as starting point
  const initOpt = ctx.icOptimize(s);
  s.ota = { ...initOpt.ota };

  const ngspiceBin = findNgspice(opts.ngspice);
  if (!ngspiceBin) {
    const rep = ctx.icCheckAll(s);
    return {
      mode: 'analytical-only',
      note: 'ngspice not found; pass --ngspice /path/to/ngspice for closed-loop SPICE verification.',
      ota: s.ota,
      analytical: ctx.icEvaluateOta(s),
      margins: ctx.icMarginRows(s, rep)
    };
  }

  const maxIter = Math.max(1, Math.min(10, +(opts.maxIter || opts['max-iter'] || 5)));
  const pdkRoot = findPdkRoot(opts.pdkRoot || opts['pdk-root']);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-agent-'));
  const history = [];
  let converged = false;

  try {
    for (let iter = 1; iter <= maxIter; iter++) {
      const an = ctx.icEvaluateOta(s);
      const stbRun = runNgspiceDeck(ngspiceBin, tmpDir, `iter${iter}_stb.cir`, applyPdkToDeck(ctx.icOtaStbDeck(s), s.node, pdkRoot), opts.env);
      const stepRun = runNgspiceDeck(ngspiceBin, tmpDir, `iter${iter}_step.cir`, applyPdkToDeck(ctx.icOtaStepDeck(s), s.node, pdkRoot), opts.env);
      const stb = stbRun.wave ? ctx.icParseTrace(stbRun.wave) : null;
      const step = stepRun.wave ? ctx.icParseTrace(stepRun.wave) : null;
      const sim = {
        gainDb: stb?.rows?.[0]?.[1] ?? null,
        gbwMhz: stb?.unity ? stb.unity / 1e6 : null,
        pmDeg: stb?.pm ?? null,
        powerUw: an.powerUw,
        slewVus: step?.stepMetrics?.slewVus ?? null,
        overshootPct: step?.stepMetrics?.overshootPct ?? null,
        settleNs: step?.stepMetrics?.settleNs ?? null
      };
      const pass = sim.gainDb !== null && sim.gainDb >= s.ota.targetGain &&
        sim.gbwMhz !== null && sim.gbwMhz >= s.ota.targetGbw &&
        sim.pmDeg !== null && sim.pmDeg >= s.ota.targetPm &&
        sim.powerUw <= s.ota.targetPower;
      history.push({ iter, ota: { ...s.ota }, analytical: { gainDb: an.gainDb, gbwMhz: an.gbwMhz, pmDeg: an.pmDeg, powerUw: an.powerUw }, simulated: sim, pass });
      if (pass) { converged = true; break; }

      // Closed-loop physical correction based on simulated ngspice discrepancy
      const o = s.ota;
      if (sim.pmDeg !== null && sim.pmDeg < o.targetPm) {
        if (o.topo === 'miller') {
          const deficit = o.targetPm - sim.pmDeg;
          o.rz = +(o.rz * (1 + Math.min(0.6, deficit / 45))).toPrecision(4);
          o.cc = +(o.cc * (1 + Math.min(0.4, deficit / 80))).toPrecision(4);
        } else {
          o.w2 = +(o.w2 * 1.25).toPrecision(4);
        }
      }
      if (sim.gbwMhz !== null && sim.gbwMhz < o.targetGbw) {
        const ratio = Math.min(1.6, o.targetGbw / Math.max(1, sim.gbwMhz));
        o.w1 = +(o.w1 * ratio).toPrecision(4);
        if (an.powerUw * 1.15 <= o.targetPower) o.itail = +(o.itail * Math.min(1.25, ratio)).toPrecision(4);
      }
      if (sim.gainDb !== null && sim.gainDb < o.targetGain) {
        o.l1 = +(Math.min(2.0, o.l1 * 1.25)).toPrecision(3);
      }
      if (sim.powerUw > o.targetPower) {
        const scale = Math.max(0.7, (o.targetPower * 0.95) / sim.powerUw);
        o.itail = +(Math.max(10, o.itail * scale)).toPrecision(4);
        o.i2 = +(Math.max(10, o.i2 * scale)).toPrecision(4);
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return {
    mode: 'closed-loop-ngspice',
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
    process.stdout.write(JSON.stringify(closedLoopDesign(opts), null, 2) + '\n');
  } catch (err) {
    process.stderr.write(err.message + '\n');
    process.exit(1);
  }
}

module.exports = { closedLoopDesign, findPdkRoot, applyPdkToDeck };
