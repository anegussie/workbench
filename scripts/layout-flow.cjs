#!/usr/bin/env node
// Layout sign-off for the SKY130 OTA input pair: runs the exported Magic script (layout, DRC, extraction), the
// exported Netgen LVS script, then the foundry-model stability deck three times: as drawn in the schematic, with the
// pair split into the layout's fingers, and with the extracted layout (fingers plus wiring and junction capacitance).
// Only the input pair is laid out: every other device stays a schematic device.
//
//   node scripts/layout-flow.cjs --node sky130 [--spec "..."] [--pattern ABAB] [--corners full] [--out dir] [--require]
//
// Corners: the schematic and the extracted layout at 5 PVT corners (TT, FF, SS, FS, SF at their supply and
// temperature), or all 45 with --corners full, checked against the design's gain, GBW, phase margin and power.
//
// --require exits 1 unless DRC is clean, LVS matches, every simulation ran and the layout breaks no target the
// schematic meets at any corner (verify-exports.sh uses it).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');
const { loadIcRuntime, startState } = require('./ic-cli.cjs');
const { applyPdkToDeck, runNgspiceDeck, measureOta } = require('./ic-agent.cjs');
const { detectPdk } = require('./pdk-smoke.cjs');

function which(name, explicit) {
  if (explicit) return fs.existsSync(explicit) ? explicit : null;
  const r = spawnSync('which', [name], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

// The SKY130 root that holds the Magic and Netgen setup files and the ngspice models, or null.
function findSky130(explicit) {
  const hasTech = r => r && fs.existsSync(path.join(r, 'sky130A', 'libs.tech', 'magic', 'sky130A.magicrc')) &&
    fs.existsSync(path.join(r, 'sky130A', 'libs.tech', 'netgen', 'sky130A_setup.tcl'));
  if (explicit) return hasTech(explicit) ? path.resolve(explicit) : null;
  const kit = detectPdk('sky130', process.env.PDK_ROOT || undefined);
  if (kit && hasTech(kit.root)) return path.resolve(kit.root);
  const volare = path.join(os.homedir(), '.volare');
  if (fs.existsSync(volare)) for (const d of fs.readdirSync(volare).filter(d => d.startsWith('sky130')).sort())
    if (hasTech(path.join(volare, d))) return path.join(volare, d);
  return null;
}

function findLayoutTools(opts = {}) {
  return { magic: which('magic', opts.magic), netgen: which('netgen', opts.netgen), ngspice: which('ngspice', opts.ngspice),
    pdkRoot: findSky130(opts.pdkRoot) };
}

function parseDrc(text) {
  const errors = Number(text.match(/^DRC errors: (\d+)/m)?.[1]);
  const rules = [...text.matchAll(/^(.+): (\d+)$/gm)].filter(m => !/^DRC errors/.test(m[1])).map(m => ({ rule: m[1], count: +m[2] }));
  return { errors: Number.isFinite(errors) ? errors : null, rules };
}

function parseLvs(text) {
  const unique = /Circuits match uniquely/.test(text), property = /property errors/.test(text);
  const mismatch = /Netlists do not match|Final result: Circuits do not match/.test(text);
  return { match: unique && !property && !mismatch,
    detail: unique && !property ? 'Circuits match uniquely' : property ? 'Device sizes differ (property errors)' : mismatch ? 'Netlists do not match' : 'No result' };
}

// Capacitors Magic extracted between the pair's pins, largest first, and each pin's total.
function parseParasitics(text) {
  const caps = [];
  for (const m of text.matchAll(/^C\d+\s+(\S+)\s+(\S+)\s+([\d.eE+-]+)([fpa]?)\s*$/gm)) {
    const fF = +m[3] * ({ a: 1e-3, f: 1, p: 1e3, '': 1e15 })[m[4]];
    if (Number.isFinite(fF)) caps.push({ a: m[1], b: m[2], fF });
  }
  caps.sort((x, y) => y.fF - x.fF);
  const totals = {};
  for (const c of caps) for (const n of [c.a, c.b]) totals[n] = (totals[n] || 0) + c.fF;
  return { caps, totals };
}

function run(bin, args, cwd, env, timeout) {
  const r = spawnSync(bin, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), error: r.error?.message || null };
}

// Runs every stage it has tools for. A stage without its tool is 'skipped', not failed.
function runLayoutFlow(ctx, state, opts = {}) {
  const s = ctx.icValidate(state), pattern = opts.pattern === 'ABAB' ? 'ABAB' : 'ABBA';
  const tools = opts.tools || findLayoutTools(opts), p = ctx.icPairPlan(s, pattern), timeout = opts.timeout || 300000;
  const stages = [], push = (id, label, status, detail = {}) => stages.push({ id, label, status, detail });
  const result = { pattern, cell: p.cell, nf: p.nf, w: p.w, l: p.l, stages,
    tools: { magic: !!tools.magic, netgen: !!tools.netgen, ngspice: !!tools.ngspice, pdk: !!tools.pdkRoot } };
  if (!p.supported) { push('drc', 'Magic DRC', 'skipped', { error: 'Layout generation supports SKY130 only; this design uses ' + s.node }); return finish(result); }
  const dir = opts.dir ? path.resolve(opts.dir) : fs.mkdtempSync(path.join(os.tmpdir(), 'wb-layout-'));
  fs.mkdirSync(dir, { recursive: true });
  const env = tools.pdkRoot ? { PDK_ROOT: tools.pdkRoot } : {};
  const file = name => path.join(dir, name), read = name => fs.existsSync(file(name)) ? fs.readFileSync(file(name), 'utf8') : null;
  fs.writeFileSync(file(p.cell + '.tcl'), ctx.icMagicExport(s, pattern));
  fs.writeFileSync(file(p.cell + '_schematic.spice'), ctx.icPairSchematic(s, pattern));
  fs.writeFileSync(file('lvs-' + pattern.toLowerCase() + '.sh'), ctx.icLvsScript(s, pattern));
  try {
    if (!tools.magic || !tools.pdkRoot) {
      push('drc', 'Magic DRC', 'skipped', { error: !tools.magic ? 'magic not found' : 'SKY130 PDK with Magic and Netgen setup files not found' });
    } else {
      // Magic opens a file per cell it reads; the generated units need more than the macOS default of 256.
      const r = run('/bin/sh', ['-c', 'ulimit -n 1024; exec "$0" "$@"', tools.magic, '-dnull', '-noconsole', '-rcfile',
        path.join(tools.pdkRoot, 'sky130A/libs.tech/magic/sky130A.magicrc'), p.cell + '.tcl'], dir, env, timeout);
      const drc = parseDrc(read(p.cell + '_drc.txt') || '');
      if (drc.errors == null) push('drc', 'Magic DRC', 'fail', { error: r.error || r.out.split('\n').filter(Boolean).slice(-6).join('\n') });
      else push('drc', 'Magic DRC', drc.errors === 0 ? 'pass' : 'fail', drc);
    }
    const extracted = read(p.cell + '_extracted.spice'), pex = read(p.cell + '_pex.spice');
    if (!extracted) push('lvs', 'Netgen LVS', 'skipped', { error: 'No extracted netlist' });
    else if (!tools.netgen) push('lvs', 'Netgen LVS', 'skipped', { error: 'netgen not found' });
    else {
      const r = run('bash', ['lvs-' + pattern.toLowerCase() + '.sh'], dir, { ...env, PATH: path.dirname(tools.netgen) + path.delimiter + process.env.PATH }, timeout);
      const lvs = parseLvs(read(p.cell + '_lvs.out') || '');
      push('lvs', 'Netgen LVS', lvs.match && r.status === 0 ? 'pass' : 'fail', { ...lvs, devices: (extracted.match(/^X/gm) || []).length });
    }
    if (pex) {
      const par = parseParasitics(pex), t = par.totals, apart = (a, b) => 200 * Math.abs(a - b) / Math.max(1e-9, a + b);
      push('parasitics', 'Extracted capacitance', 'pass', { caps: par.caps.slice(0, 8), totals: t,
        gateFf: [t.GA || 0, t.GB || 0], drainFf: [t.DA || 0, t.DB || 0],
        gateMismatchPct: apart(t.GA || 0, t.GB || 0), drainMismatchPct: apart(t.DA || 0, t.DB || 0) });
    }
    const lib = tools.pdkRoot && detectPdk('sky130', tools.pdkRoot);
    if (!pex) push('post', 'Post-layout simulation', 'skipped', { error: 'No extracted layout' });
    else if (!tools.ngspice || !lib) push('post', 'Post-layout simulation', 'skipped', { error: !tools.ngspice ? 'ngspice not found' : 'SKY130 ngspice models not found' });
    else {
      const base = applyPdkToDeck(ctx.icOtaStbDeck(s), 'sky130', tools.pdkRoot);
      const cases = [['schematic', 'Schematic', base],
        ['fingers', 'Layout fingers, no wiring', ctx.icPostLayoutDeck(base, s, pattern, file(p.cell + '_schematic.spice'))],
        ['extracted', 'Extracted layout', ctx.icPostLayoutDeck(base, s, pattern, file(p.cell + '_pex.spice'))]];
      const sims = {};
      for (const [id, label, deck] of cases) {
        try {
          const m = measureOta(ctx, runNgspiceDeck(tools.ngspice, dir, 'post-' + id + '.cir', deck, env), s);
          sims[id] = { label, gainDb: m.gainDb, gbwMhz: m.gbwMhz, pmDeg: m.pmDeg, powerUw: m.powerUw };
        } catch (e) { sims[id] = { label, error: e.message.split('\n')[0] }; }
      }
      // The schematic and the extracted layout at each PVT corner, against the design's own targets.
      const o = s.ota, targets = { gainDb: o.targetGain, gbwMhz: o.targetGbw, pmDeg: o.targetPm, powerUw: o.targetPower };
      const meets = (m, k) => Number.isFinite(m[k]) && (k === 'powerUw' ? m[k] <= targets[k] : m[k] >= targets[k]);
      const list = opts.corners === 'full' ? ctx.icCornerList(s) : ctx.icLegacyCorners(s);
      const corners = list.map((cn, i) => {
        const cs = ctx.icApplyCorner(s, cn), deck = applyPdkToDeck(ctx.icOtaStbDeck(cs), 'sky130', tools.pdkRoot, cn.name);
        const row = { corner: cn.name, vdd: cs.values.vdd, temp: cs.values.temp };
        for (const [id, d] of [['schematic', deck], ['extracted', ctx.icPostLayoutDeck(deck, s, pattern, file(p.cell + '_pex.spice'))]]) {
          try {
            const m = measureOta(ctx, runNgspiceDeck(tools.ngspice, dir, 'corner-' + i + '-' + id + '.cir', d, env), cs);
            row[id] = { gainDb: m.gainDb, gbwMhz: m.gbwMhz, pmDeg: m.pmDeg, powerUw: m.powerUw };
          } catch (e) { row[id] = { error: e.message.split('\n')[0] }; }
        }
        // Targets the schematic meets and the layout misses: the failures layout causes.
        row.layoutMisses = Object.keys(targets).filter(k => meets(row.schematic, k) && !meets(row.extracted, k));
        row.misses = Object.keys(targets).filter(k => !meets(row.extracted, k));
        return row;
      });
      const okRow = r => Number.isFinite(r.schematic.pmDeg) && Number.isFinite(r.extracted.pmDeg) && Number.isFinite(r.schematic.gbwMhz) && Number.isFinite(r.extracted.gbwMhz);
      const ranCorners = corners.filter(okRow);
      const worstPm = ranCorners.reduce((w, r) => !w || r.extracted.pmDeg < w.extracted.pmDeg ? r : w, null);
      const pmDrop = ranCorners.reduce((w, r) => Math.max(w, r.schematic.pmDeg - r.extracted.pmDeg), -Infinity);
      const gbwDropPct = ranCorners.reduce((w, r) => Math.max(w, 100 * (1 - r.extracted.gbwMhz / r.schematic.gbwMhz)), -Infinity);
      const ran = Object.values(sims).every(x => Number.isFinite(x.gbwMhz) && Number.isFinite(x.pmDeg)) && ranCorners.length === corners.length;
      const layoutMisses = corners.flatMap(r => r.layoutMisses.map(k => ({ corner: r.corner, vdd: r.vdd, temp: r.temp, metric: k })));
      push('post', 'Post-layout simulation', ran && !layoutMisses.length ? 'pass' : 'fail', { sims, targets, corners, layoutMisses,
        worst: worstPm ? { corner: worstPm.corner, vdd: worstPm.vdd, temp: worstPm.temp, pmDeg: worstPm.extracted.pmDeg, pmDropDeg: pmDrop, gbwDropPct } : null,
        designMisses: [...new Set(corners.flatMap(r => r.misses))] });
    }
  } finally {
    if (!opts.dir) fs.rmSync(dir, { recursive: true, force: true });
  }
  if (opts.dir) result.dir = dir;
  return finish(result);
}

function finish(result) {
  const st = id => result.stages.find(x => x.id === id)?.status;
  result.ok = st('drc') === 'pass' && st('lvs') === 'pass' && st('post') === 'pass';
  const post = result.stages.find(x => x.id === 'post'), n = post?.detail.corners?.length || 0;
  result.evidence = n
    ? { source: 'foundry-model simulation', corners: n, says: 'Simulated in ngspice with the SKY130 BSIM4 models at ' + n + ' PVT corners (models, supply and temperature). ' +
        'Only the input pair is laid out and extracted (device diffusion and wiring capacitance, no wire resistance); all other devices are schematic devices.' }
    : { source: 'none', corners: 0, says: 'No post-layout simulation ran.' };
  return result;
}

const METRIC = { gainDb: 'gain', gbwMhz: 'GBW', pmDeg: 'phase margin', powerUw: 'power' };

function summary(r) {
  const lines = [], fmt = (x, d = 1) => Number.isFinite(x) ? x.toFixed(d) : '-';
  for (const st of r.stages) {
    const d = st.detail;
    if (st.id === 'drc') lines.push(`${st.status.padEnd(7)} Magic DRC: ${d.errors != null ? d.errors + ' errors' + d.rules.map(x => `, ${x.rule} x${x.count}`).join('') : d.error}`);
    if (st.id === 'lvs') lines.push(`${st.status.padEnd(7)} Netgen LVS: ${d.detail || d.error}${d.devices ? ' (' + d.devices + ' devices)' : ''}`);
    if (st.id === 'parasitics') lines.push(`${st.status.padEnd(7)} Extracted capacitance: gates A/B ${fmt(d.gateFf[0])}/${fmt(d.gateFf[1])} fF (${fmt(d.gateMismatchPct)}% apart), drains A/B ${fmt(d.drainFf[0])}/${fmt(d.drainFf[1])} fF (${fmt(d.drainMismatchPct)}% apart)`);
    if (st.id === 'post') {
      if (!d.sims) { lines.push(`${st.status.padEnd(7)} Post-layout simulation: ${d.error}`); continue; }
      lines.push(`${st.status.padEnd(7)} Post-layout simulation (SKY130 tt, 25 C):`);
      for (const x of Object.values(d.sims)) lines.push(x.error ? `          ${x.label}: ${x.error}`
        : `          ${x.label.padEnd(26)} gain ${fmt(x.gainDb)} dB, GBW ${fmt(x.gbwMhz)} MHz, PM ${fmt(x.pmDeg)} deg, ${fmt(x.powerUw, 0)} uW`);
      if (!d.corners) continue;
      const t = d.targets, m = x => x.error ? x.error : `${fmt(x.gainDb)} dB ${fmt(x.gbwMhz)} MHz ${fmt(x.pmDeg)} deg ${fmt(x.powerUw, 0)} uW`;
      lines.push(`        Corners, schematic -> extracted (targets ${t.gainDb} dB, ${t.gbwMhz} MHz, ${t.pmDeg} deg, ${t.powerUw} uW):`);
      for (const r of d.corners) lines.push(`          ${(r.corner + ' ' + fmt(r.vdd, 2) + ' V ' + fmt(r.temp, 0) + ' C').padEnd(18)} ${m(r.schematic).padEnd(30)} -> ${m(r.extracted)}` +
        (r.layoutMisses.length ? `  layout misses ${r.layoutMisses.map(k => METRIC[k]).join(', ')}` : ''));
      if (d.worst) lines.push(`        Worst phase margin ${fmt(d.worst.pmDeg)} deg at ${d.worst.corner}; the drawn pair costs ${d.worst.pmDropDeg > 0 ? 'up to ' + fmt(d.worst.pmDropDeg) + ' deg' : 'no phase margin'} and up to ${fmt(d.worst.gbwDropPct)}% GBW`);
      lines.push(d.layoutMisses.length ? `        Layout breaks ${d.layoutMisses.length} target(s) the schematic meets`
        : `        Layout breaks no target the schematic meets` + (d.designMisses.length ? `; the design itself misses ${d.designMisses.map(k => METRIC[k]).join(', ')}` : ''));
    }
  }
  return lines.join('\n');
}

module.exports = { METRIC, runLayoutFlow, findLayoutTools, findSky130, parseDrc, parseLvs, parseParasitics, summary };

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) {
    const k = args[i].slice(2);
    opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
  }
  try {
    const ctx = loadIcRuntime(), { state, notChecked } = startState(ctx, { node: opts.node || 'sky130', spec: opts.spec, allowUnread: opts['allow-unread'] });
    const r = runLayoutFlow(ctx, state, { pattern: String(opts.pattern || 'ABBA').toUpperCase(), dir: opts.out, corners: opts.corners, magic: opts.magic, netgen: opts.netgen,
      ngspice: opts.ngspice, pdkRoot: opts['pdk-root'] });
    if (notChecked?.length) r.notChecked = notChecked;
    console.log(opts.json ? JSON.stringify(r, null, 2) : `${r.cell} (${r.nf} fingers of ${r.w} x ${r.l} um per device)\n` + summary(r));
    if (opts.require && !r.ok) process.exitCode = 1;
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
