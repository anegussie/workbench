#!/usr/bin/env node
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { loadIcRuntime } = require('./ic-cli.cjs');

function detectPdk(node, explicitRoot) {
  const roots = explicitRoot ? [explicitRoot] : [
    process.env.PDK_ROOT,
    path.join(os.homedir(), '.volare', 'volare', node === 'gf180' ? 'gf180mcu' : 'sky130', 'versions'),
    path.join(os.homedir(), '.volare'),
    '/usr/share/pdk',
  ].filter(Boolean);
  const rel = node === 'gf180'
    ? path.join('gf180mcuD', 'libs.tech', 'ngspice', 'sm141064.ngspice')
    : path.join('sky130A', 'libs.tech', 'ngspice', 'sky130.lib.spice');
  for (const r of roots) {
    const direct = path.join(r, rel);
    if (fs.existsSync(direct)) return { root: r, lib: direct };
    if (fs.existsSync(r) && fs.statSync(r).isDirectory()) {
      for (const sub of fs.readdirSync(r)) {
        const cand = path.join(r, sub, rel);
        if (fs.existsSync(cand)) return { root: path.join(r, sub), lib: cand };
      }
    }
  }
  return null;
}

function pdkSection(lib,node,corner){
  const sections = [...fs.readFileSync(lib,'utf8').matchAll(/^\s*\.lib[ \t]+([\w.-]+)[ \t]*(?:[$*;].*)?$/gmi)].map(m=>m[1]);
  const key = corner.toLowerCase();
  const aliases = {tt:['typical','tt'],ff:['ff','fast'],ss:['ss','slow'],fs:['fs','fast_slow'],sf:['sf','slow_fast']};
  const section = (node==='gf180'?aliases[key]||[key]:[key]).map(k=>sections.find(x=>x.toLowerCase()===k)).find(Boolean);
  if (!section) throw Error('No verified '+corner+' section in '+lib);
  return section;
}

function toBsim4Deck(deck, node, libPath, corner = 'tt') {
  const isGf = node === 'gf180';
  const section = fs.existsSync(libPath) ? pdkSection(libPath,node,corner) : isGf && corner==='tt' ? 'typical' : corner;
  const nMod = isGf ? 'nfet_03v3' : 'sky130_fd_pr__nfet_01v8';
  const pMod = isGf ? 'pfet_03v3' : 'sky130_fd_pr__pfet_01v8';
  const suffix = isGf ? 'u' : '';
  const params = path.join(path.dirname(libPath), 'design.ngspice'); // GF180 models read their switches from here
  return deck
    .replace(/^(?:\.model [np]ch.*\n)+/m, `${fs.existsSync(params) ? `.include "${params}"\n` : ''}.lib "${libPath}" ${section}\n`)
    .replace(/^(M\w+) (.+?) ([np])ch\d? w=(\S+)u l=(\S+)u$/gm,
      (_, id, pins, t, w, l) => {
        const m = Math.ceil(w / 100); // foundry models stop at 100 µm, so wider devices go in parallel
        return `X${id} ${pins} ${t === 'n' ? nMod : pMod} W=${m > 1 ? +(w / m).toPrecision(6) : w}${suffix} L=${l}${suffix}${m > 1 ? ' m=' + m : ''}`;
      });
}

// The SKY130 library loads every device in the process, which takes ngspice about 10 s a run. Our decks use two
// transistors, so include only their files for the same corner. An unfamiliar layout keeps the full library.
function trimPdkLib(deck) {
  return deck.replace(/^\.lib "([^"\n]+sky130\.lib\.spice)" (\w+)$/m, (full, lib, section) => {
    const dir = path.dirname(lib), corner = path.join(dir, 'corners', section + '.spice'), lod = path.join(dir, 'parameters', 'lod.spice');
    if (!fs.existsSync(corner) || !fs.existsSync(lod)) return full;
    const files = [...fs.readFileSync(corner, 'utf8').matchAll(/^\.include "([^"]+__[np]fet_01v8__[^"]+)"/gm)].map(m => path.resolve(path.dirname(corner), m[1]));
    if (files.length !== 4 || !files.every(f => fs.existsSync(f))) return full;
    return ['.param mc_mm_switch=0 mc_pr_switch=0', '.option scale=1.0u', ...[lod, ...files].map(f => `.include "${f}"`),
      '.param sky130_fd_pr__nfet_01v8__dlc_rotweak=0 sky130_fd_pr__pfet_01v8__dlc_rotweak=0'].join('\n');
  });
}

function runPdkSmoke(opts = {}) {
  const node = (opts.node || 'sky130').toLowerCase();
  const topo = (opts.topo || 'miller').toLowerCase();
  const corner = opts.corner || (node==='gf180'?'typical':'tt');
  const ngspice = opts.ngspice || 'ngspice';
  const ctx = loadIcRuntime();
  const s = ctx.icSkyOtaPreset();
  if (node === 'gf180') ctx.icApplyNode(s,node);
  s.ota.topo = topo;
  const analytical = ctx.icEvaluateOta(s);
  const pdk = detectPdk(node, opts.pdkRoot);
  const rawDeck = ctx.icOtaStbDeck(s);
  if (opts.pdkRoot && !pdk) throw Error('Missing '+node+' library under '+opts.pdkRoot);
  const deck = pdk ? toBsim4Deck(rawDeck, node, pdk.lib, corner).replace(/^print @m\d+.*$/gmi,'') : rawDeck;

  const probe = spawnSync(ngspice, ['-v'], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0) {
    return {
      ok: true,
      node,
      topo,
      corner,
      pdkFound: Boolean(pdk),
      pdkLib: pdk ? pdk.lib : null,
      ngspiceAvailable: false,
      installHint: pdk ? null : `volare enable --pdk ${node === 'gf180' ? 'gf180mcu' : 'sky130'}`,
      analytical: {
        gainDb: +analytical.gainDb.toFixed(2),
        gbwMhz: +analytical.gbwMhz.toFixed(2),
        pmDeg: +analytical.pmDeg.toFixed(1),
      },
    };
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pdk-smoke-'));
  try {
    const cir = path.join(tmp, 'ota_stb.cir');
    fs.writeFileSync(cir, deck, 'utf8');
    const sim = spawnSync(ngspice, ['-b', 'ota_stb.cir'], { cwd: tmp, encoding: 'utf8', timeout: 60000 });
    const wavePath = path.join(tmp, 'ic-stb.txt');
    if (sim.status !== 0 || !fs.existsSync(wavePath)) {
      return {
        ok: false,
        node,
        topo,
        mode: pdk ? 'bsim4' : 'level1',
        pdkFound: Boolean(pdk),
        error: (sim.stderr || sim.stdout || 'ngspice failed').slice(-400),
      };
    }
    const tr = ctx.icParseTrace(fs.readFileSync(wavePath, 'utf8'), 'ota_stb');
    const simGain = tr.rows[0][1];
    const simUgf = tr.unity ? tr.unity / 1e6 : 0;
    const simPm = tr.pm;
    return {
      ok: true,
      node,
      topo,
      corner,
      mode: pdk ? 'bsim4' : 'level1',
      pdkFound: Boolean(pdk),
      pdkLib: pdk ? pdk.lib : null,
      ngspiceAvailable: true,
      analytical: {
        gainDb: +analytical.gainDb.toFixed(2),
        gbwMhz: +analytical.gbwMhz.toFixed(2),
        pmDeg: +analytical.pmDeg.toFixed(1),
      },
      simulated: {
        gainDb: +simGain.toFixed(2),
        gbwMhz: +simUgf.toFixed(2),
        pmDeg: simPm != null ? +simPm.toFixed(1) : null,
      },
      delta: {
        gainDb: +(simGain - analytical.gainDb).toFixed(2),
        gbwMhz: +(simUgf - analytical.gbwMhz).toFixed(2),
        pmDeg: simPm != null ? +(simPm - analytical.pmDeg).toFixed(1) : null,
      },
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--node') opts.node = args[++i];
    else if (args[i] === '--topo') opts.topo = args[++i];
    else if (args[i] === '--corner') opts.corner = args[++i];
    else if (args[i] === '--pdk-root') opts.pdkRoot = args[++i];
    else if (args[i] === '--ngspice') opts.ngspice = args[++i];
  }
  const res = runPdkSmoke(opts);
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
  if (!res.ok) process.exit(1);
}

module.exports = { detectPdk, toBsim4Deck, trimPdkLib, runPdkSmoke };
