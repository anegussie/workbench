#!/usr/bin/env node
// Strictly loopback-only (127.0.0.1) Local-EDA HTTP bridge for periodic-table.html.
// Lets the offline browser app run local ngspice, 5-corner PVT sign-off, or system co-design on demand.
// Usage: node scripts/wb-bridge.cjs [--port 8765] [--ngspice /path/to/ngspice] [--yosys bin] [--sta bin] [--liberty a.lib,b.lib.gz]
//        [--magic bin] [--netgen bin] [--pdkRoot dir]   (layout DRC, LVS and post-layout simulation of the SKY130 input pair)
'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn, spawnSync } = require('child_process');
const { runPvtSignoffAgent } = require('./ic-signoff-agent.cjs');
const { codesignSystem } = require('./sys-agent.cjs');
const { runFlow, runDse, runFormal, runFormalAsync, parseFsm, pdnProposal, discoverLibraries, findCellLibrary } = require('./eda-flow.cjs');
const { runLayoutFlow, findLayoutTools } = require('./layout-flow.cjs');
const { loadIcRuntime } = require('./ic-cli.cjs');
// Full simulation traces and VCD captures are kept server-side, paged by the
// browser, and persisted on disk so a bridge restart does not lose them.
// Diagnostic logs stay capped and never carry WBTRACE frames.
function createStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const traces = new Map(), vcds = new Map(), snaps = new Map(), sources = new Map(), icSnaps = new Map();
  const keep = Math.max(0, parseInt(process.env.WB_STORE_KEEP || '0', 10) || 0);
  let seq = 0;
  const seed = (map, kind, ext) => {
    const files = fs.readdirSync(dir).filter(f => f.startsWith(kind + '-') && f.endsWith(ext))
      .map(f => ({ f, mtime: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.mtime - a.mtime).slice(0, kind === 'snap' ? (keep || 20) : kind === 'src' ? (keep || 50) : (keep || 8));
    for (const { f } of files.reverse()) map.set(f.slice(kind.length + 1, -ext.length), path.join(dir, f));
  };
  try { seed(traces, 'trace', '.json'); seed(vcds, 'vcd', '.vcd'); seed(snaps, 'snap', '.json'); seed(sources, 'src', '.sv'); seed(icSnaps, 'ic', '.json'); } catch {}
  const capFor = d => keep || d;
  const prune = (map, cap = 8) => {
    while (map.size > cap) {
      const [id, file] = map.entries().next().value;
      map.delete(id);
      try { fs.rmSync(file, { force: true }); } catch {}
    }
  };
  const put = (map, kind, prefix, ext, content) => {
    const id = prefix + (++seq) + '-' + Date.now().toString(36);
    const file = path.join(dir, kind + '-' + id + ext);
    fs.writeFileSync(file, content);
    map.set(id, file); prune(map, capFor(8));
    return id;
  };
  return {
    dir,
    storeTrace: frames => put(traces, 'trace', 't', '.json', JSON.stringify(frames)),
    getTrace: id => { const f = traces.get(id); if (!f) return null; try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } },
    storeVcd: text => put(vcds, 'vcd', 'v', '.vcd', text),
    getVcd: id => { const f = vcds.get(id); if (!f) return null; try { return fs.readFileSync(f, 'utf8'); } catch { return null; } },
    putSnapshot: snap => {
      const id = 's' + (++seq) + '-' + Date.now().toString(36);
      const file = path.join(dir, 'snap-' + id + '.json');
      fs.writeFileSync(file, JSON.stringify(snap));
      snaps.set(id, file); prune(snaps, capFor(20));
      return id;
    },
    getSnapshot: id => { const f = snaps.get(id); if (!f) return null; try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } },
    listSnapshots: () => [...snaps.entries()].reverse().map(([id, f]) => {
      try { const s = JSON.parse(fs.readFileSync(f, 'utf8')); return {id, time: s.time || null, ok: !!s.ok, rtlSha256: s.rtlSha256 || null, stages: (s.stages || []).length}; }
      catch { return {id, time: null, ok: false, rtlSha256: null, stages: 0}; }
    }),
    putSource: (sha, text) => {
      if (!/^[0-9a-f]{64}$/.test(sha || '')) return;
      if (sources.has(sha)) return;
      const file = path.join(dir, 'src-' + sha + '.sv');
      try { fs.writeFileSync(file, text); sources.set(sha, file); prune(sources, capFor(50)); } catch {}
    },
    getSource: sha => { const f = sources.get(sha); if (!f) return null; try { return fs.readFileSync(f, 'utf8'); } catch { return null; } },
    putIcSnapshot: snap => {
      const id = 'ic' + (++seq) + '-' + Date.now().toString(36);
      const file = path.join(dir, 'ic-' + id + '.json');
      fs.writeFileSync(file, JSON.stringify(snap));
      icSnaps.set(id, file); prune(icSnaps, capFor(20));
      return id;
    },
    getIcSnapshot: id => { const f = icSnaps.get(id); if (!f) return null; try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } },
    listIcSnapshots: () => [...icSnaps.entries()].reverse().map(([id, f]) => {
      try { const s = JSON.parse(fs.readFileSync(f, 'utf8')); return {id, time: s.time || null, mode: s.mode || null, ok: !!s.ok, worstGainDb: s.worstGainDb ?? null, worstGbwMhz: s.worstGbwMhz ?? null, worstPmDeg: s.worstPmDeg ?? null, cornersPass: s.cornersPass ?? null, cornersTotal: s.cornersTotal ?? null}; }
      catch { return {id, time: null, ok: false}; }
    }),
pruneAll: keepOverride => {
      const k = keepOverride > 0 ? keepOverride : 0;
      prune(traces, k || capFor(8)); prune(vcds, k || capFor(8));
      prune(snaps, k || capFor(20)); prune(icSnaps, k || capFor(20));
      prune(sources, k ? k * 6 : capFor(50));
      return {traces: traces.size, vcds: vcds.size, snapshots: snaps.size, sources: sources.size, icSnapshots: icSnaps.size};
    },
    counts: () => ({ traces: traces.size, vcds: vcds.size, snapshots: snaps.size, sources: sources.size, icSnapshots: icSnaps.size })
  };
}
const defaultStoreDir = () => process.env.WB_STORE_DIR || path.join(os.tmpdir(), 'wb-bridge-store');
const defaultStore = createStore(defaultStoreDir());
const storeTrace = frames => defaultStore.storeTrace(frames);
const storeVcd = text => defaultStore.storeVcd(text);
const numOrNull = v => (typeof v === 'number' && Number.isFinite(v)) ? v : null;
// Compact numeric summary of an IC PVT signoff result, for trending/diffing.
function icSnapshotSummary(result) {
  const ota = result.ota || {};
  const base = {time: new Date().toISOString(), mode: result.mode || null,
    ota: {topo: ota.topo || null, targetGainDb: numOrNull(ota.targetGain), targetGbwMhz: numOrNull(ota.targetGbw), targetPmDeg: numOrNull(ota.targetPm), powerUw: numOrNull(ota.powerUw ?? ota.power)}};
  if (Array.isArray(result.corners) && result.corners.length) {
    const min = k => { const vs = result.corners.map(c => numOrNull(c[k])).filter(v => v != null); return vs.length ? Math.min(...vs) : null; };
    return {...base, ok: !!result.allPass, worstGainDb: min('gainDb'), worstGbwMhz: min('gbwMhz'), worstPmDeg: min('pmDeg'),
      cornersPass: result.corners.filter(c => c.pass).length, cornersTotal: result.corners.length,
      corners: result.corners.map(c => ({corner: c.corner, pass: !!c.pass, gainDb: numOrNull(c.gainDb), gbwMhz: numOrNull(c.gbwMhz), pmDeg: numOrNull(c.pmDeg)}))};
  }
  const margins = (result.margins || []).map(row => ({metric: row.limit, worst: row.worst, margin: numOrNull(parseFloat(String(row.margin).replace(/,/g, ''))), corner: row.corner}));
  const byLabel = l => margins.find(m => String(m.metric).includes(l))?.margin ?? null;
  return {...base, ok: margins.every(m => m.margin == null || m.margin >= 0),
    worstGainDb: null, worstGbwMhz: null, worstPmDeg: null, cornersPass: null, cornersTotal: null, margins};
}
function parseVcd(text) {
  const names = new Map(), counts = new Map(); let scope = '', inValues = false, transitions = 0;
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (!inValues) {
      if (line.startsWith('$scope')) scope = (scope ? scope + '.' : '') + line.split(/\s+/)[2];
      else if (line.startsWith('$upscope')) scope = scope.split('.').slice(0, -1).join('.');
      else if (line.startsWith('$var')) { const p = line.split(/\s+/); names.set(p[3], (scope ? scope + '.' : '') + p[4]); }
      else if (line.startsWith('$enddefinitions')) inValues = true;
      continue;
    }
    const m = line.match(/^[01xz](\S+)$/i) || line.match(/^b[01xz]+\s+(\S+)$/i) || line.match(/^r[\d.e+-]+\s+(\S+)$/i);
    if (m) { transitions++; counts.set(m[1], (counts.get(m[1]) || 0) + 1); }
  }
  const signals = [...counts.entries()].map(([code, n]) => ({name: names.get(code) || code, transitions: n})).sort((a, b) => b.transitions - a.transitions);
  return {transitions, signals: signals.length, top: signals.slice(0, 8)};
}

function findBin(name, explicit) {
  if (explicit && fs.existsSync(explicit)) return explicit;
  try { return execFileSync('which', [name], { encoding: 'utf8' }).trim(); } catch {}
  return null;
}

function readJson(req, maxBytes = 2_000_000) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > maxBytes) { req.destroy(); reject(new Error('Request too large')); }
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch (e) { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function createBridgeServer(opts = {}) {
  const ngspiceBin = findBin('ngspice', opts.ngspice);
  const iverilogBin = findBin('iverilog', opts.iverilog), vvpBin = findBin('vvp', opts.vvp), verilatorBin = findBin('verilator', opts.verilator);
  const yosysBin = findBin('yosys', opts.yosys), staBin = findBin('sta', opts.sta);
  const libraries = discoverLibraries(typeof opts.liberty === 'string' ? opts.liberty.split(',') : [], opts.pdkRoots);
  // The foundry cells the CPU synthesis (/cpu-synth) maps to, found once like the tools above.
  const cpuCells = opts.cpuCells || { sky130: !!findCellLibrary('sky130'), gf180: !!findCellLibrary('gf180') };
  // Layout sign-off tools; tests pass their own. The IC runtime loads on the first layout run.
  const layoutTools = opts.layoutTools || findLayoutTools({ magic: opts.magic, netgen: opts.netgen, ngspice: ngspiceBin || undefined, pdkRoot: opts.pdkRoot });
  let icRuntime = null, cpuSynthBusy = false;
  const store = opts.storeDir || process.env.WB_STORE_DIR ? createStore(opts.storeDir || process.env.WB_STORE_DIR) : defaultStore;

  const shaOf = text => require('node:crypto').createHash('sha256').update(text).digest('hex');
  function verifySv(sv, tb, activity) {
    const simulation = !!(iverilogBin && vvpBin && tb);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-sv-'));
    const rtlSha = shaOf(sv), benchSha = tb ? shaOf(tb) : null;
    const stages = {};
    const cacheFile = id => path.join(store.dir, 'cache-' + id + '-' + (id === 'lint' ? rtlSha : rtlSha + '-' + benchSha) + '.json');
    function readCache(id, version) {
      try {
        const e = JSON.parse(fs.readFileSync(cacheFile(id), 'utf8'));
        if (e.version !== version) return null;
        if (e.traceId && !store.getTrace(e.traceId)) return null;
        if (e.activityId && !store.getVcd(e.activityId)) return null;
        if (id === 'simulation' && activity && !e.activityId && !e.activityNote) return null;
        return e;
      } catch { return null; }
    }
    function writeCache(id) {
      const s = stages[id];
      try { fs.writeFileSync(cacheFile(id), JSON.stringify({status: s.status, tool: s.tool, version: s.version, log: s.log, traceId: s.traceId, traceFrames: s.traceFrames, activityId: s.activityId, activity: s.activity, activityNote: s.activityNote})); } catch {}
    }
    function check(id, bin, commands, required) {
      const copts = {cwd: dir, encoding: 'utf8', timeout: 30000, maxBuffer: id === 'simulation' ? 64 * 1024 * 1024 : 1024 * 1024};
      const stage = stages[id] = {status: 'skipped', tool: id === 'lint' ? 'Verilator' : 'Icarus Verilog'};
      if (!bin) return;
      const version = spawnSync(bin, [id === 'lint' ? '--version' : '-V'], copts);
      stage.version = version.stdout?.split('\n')[0] || 'unknown';
      const hit = readCache(id, stage.version);
      if (hit) { Object.assign(stage, hit, {cached: true}); return; }
      let log = '';
      for (const [file, args] of commands) {
        const r = spawnSync(file, args, copts);
        log += (r.stdout || '') + (r.stderr || '') + (r.error?.message || '');
        if (file === vvpBin) {
          const frames = [];
          for (const line of log.split('\n')) { if (line.startsWith('WBTRACE ')) { const [, c, ...bus] = line.trim().split(/\s+/); frames.push({cycle: +c, bus}); } }
          if (frames.length) { stage.traceId = store.storeTrace(frames); stage.traceFrames = frames.length; }
          log = log.replace(/^WBTRACE .*\n?/gm, '');
        }
        stage.log = log.slice(-16000);
        if (r.status !== 0) { stage.status = 'fail'; writeCache(id); return; }
        if (file === vvpBin && required && !/^PASS\s+\S+/m.test(r.stdout)) {
          stage.status = 'fail'; stage.log += '\nMissing testbench PASS marker'; writeCache(id); return;
        }
      }
      stage.status = id === 'lint' && /^%Warning/m.test(log) ? 'warnings' : 'pass';
      writeCache(id);
    }
    try {
      store.putSource(rtlSha, sv);
      fs.writeFileSync(path.join(dir, 'design.sv'), sv);
      if (tb) fs.writeFileSync(path.join(dir, 'bench.sv'), tb);
      check('lint', verilatorBin, [[verilatorBin, ['--lint-only', '-Wall', '-Wno-fatal', '-Wno-DECLFILENAME', 'design.sv']]]);
      check('simulation', simulation && iverilogBin, [
        [iverilogBin, ['-g2012', '-o', 'sim.vvp', 'design.sv', 'bench.sv']], [vvpBin, activity ? ['sim.vvp', '+vcd'] : ['sim.vvp']]
      ], true);
      if (activity && stages.simulation.status !== 'skipped' && !stages.simulation.cached) {
        try {
          const text = fs.readFileSync(path.join(dir, 'rtl.vcd'), 'utf8');
          stages.simulation.activity = {...parseVcd(text), bytes: text.length, basis: 'VCD toggle activity from Icarus simulation'};
          if (text.length <= 16 * 1024 * 1024) stages.simulation.activityId = store.storeVcd(text);
          else stages.simulation.activityNote = 'VCD exceeds 16 MB bridge capture limit';
        } catch {}
        writeCache('simulation');
      }
      return {ok: stages.simulation.status === 'pass' && stages.lint.status !== 'fail', stages, rtlSha256: rtlSha, benchSha256: benchSha, time: new Date().toISOString()};
    } finally {
      fs.rmSync(dir, {recursive: true, force: true});
    }
  }
  const jobs = new Map(); let jobSeq = 0, assistantBusy = false;
  let lastPowerBasis = null;
  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

    const send = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    };

    try {
      if (req.method === 'GET' && req.url === '/health') {
        return send(200, { ok: true, service: 'wb-bridge', ngspice: !!ngspiceBin, iverilog: !!(iverilogBin && vvpBin), verilator: !!verilatorBin,
          yosys: !!yosysBin, sta: !!staBin, formal: !!yosysBin, cpuCells, magic: !!layoutTools.magic, netgen: !!layoutTools.netgen, layoutPdk: !!layoutTools.pdkRoot, jobs: jobs.size, lastPowerBasis, store: store.counts(), storeDir: store.dir,
          libraries: libraries.map(({ id, name, demo }) => ({ id, name, demo: !!demo })) });
      }
      if (req.method === 'GET' && req.url.startsWith('/trace')) {
        const q = new URL(req.url, 'http://127.0.0.1').searchParams;
        const frames = store.getTrace(q.get('id') || '');
        if (!frames) return send(404, { error: 'Unknown or expired trace id (bridge keeps the last 8 runs)' });
        const from = Math.max(0, q.get('from') | 0), to = Math.min(frames.length, Math.max(from, q.get('to') | 0 || from + 1000), from + 2000);
        return send(200, { id: q.get('id'), from, to, total: frames.length, frames: frames.slice(from, to) });
      }
      if (req.method === 'POST' && req.url === '/fsm') {
        const body = await readJson(req);
        if (typeof body.sv !== 'string' || !body.sv.trim()) return send(400, { error: 'Missing SystemVerilog source' });
        return send(200, {ok: true, machines: parseFsm(body.sv), time: new Date().toISOString()});
      }
      if (req.method === 'POST' && req.url === '/dse') {
        const body = await readJson(req);
        if (Array.isArray(body.runs)) for (const r of body.runs) if (r && typeof r.sv === 'string') store.putSource(shaOf(r.sv), r.sv);
        return send(200, runDse(body, { yosys: yosysBin, sta: staBin, libraries, timeout: opts.timeout }));
      }
      if (req.method === 'GET' && req.url === '/jobs') {
        return send(200, {jobs: [...jobs.values()].reverse().map(j => ({id: j.id, kind: j.kind, status: j.status, started: j.started, finished: j.finished || null,
          success: j.result?.success ?? null, error: j.error}))});
      }
      if (req.method === 'POST' && req.url === '/formal-job') {
        const body = await readJson(req);
        if (typeof body.sv !== 'string' || !body.sv.trim()) return send(400, {error: 'Missing SystemVerilog source'});
        store.putSource(shaOf(body.sv), body.sv);
        const id = 'job' + (++jobSeq) + '-' + Date.now().toString(36);
        const job = {id, kind: 'formal', status: 'running', started: new Date().toISOString(), result: null, error: null, controller: new AbortController()};
        jobs.set(id, job);
        while (jobs.size > 20) jobs.delete(jobs.keys().next().value);
        runFormalAsync(body, {yosys: yosysBin, timeout: opts.timeout, signal: job.controller.signal})
          .then(r => { job.status = 'done'; job.result = r; job.finished = new Date().toISOString(); })
          .catch(e => { job.status = 'error'; job.error = e.message; job.finished = new Date().toISOString(); });
        return send(200, {id, status: job.status, started: job.started});
      }
      if (req.method === 'POST' && req.url === '/formal-job-cancel') {
        const body = await readJson(req);
        const job = jobs.get(body.id || '');
        if (!job) return send(404, {error: 'Unknown or expired job id'});
        if (job.status === 'running') job.controller.abort();
        return send(200, {id: job.id, status: job.status, cancelling: job.status === 'running'});
      }
      if (req.method === 'GET' && req.url.startsWith('/formal-job')) {
        const q = new URL(req.url, 'http://127.0.0.1').searchParams;
        const job = jobs.get(q.get('id') || '');
        if (!job) return send(404, {error: 'Unknown or expired job id (bridge keeps the last 20)'});
        return send(200, {...job, controller: undefined});
      }
      if (req.method === 'POST' && req.url === '/formal') {
        const body = await readJson(req);
        if (typeof body.sv === 'string') store.putSource(shaOf(body.sv), body.sv);
        return send(200, runFormal(body, { yosys: yosysBin, timeout: opts.timeout }));
      }
      if (req.method === 'POST' && req.url === '/synth') {
        const body = await readJson(req);
        if (typeof body.sv === 'string') store.putSource(shaOf(body.sv), body.sv);
        if (body.activityId) {
          const vcd = store.getVcd(body.activityId);
          if (vcd) { body.activityVcd = vcd; body.activityBasis = 'VCD toggle activity from Icarus simulation'; }
        }
        const flowResult = runFlow(body, { yosys: yosysBin, sta: staBin, libraries, timeout: opts.timeout });
        if (flowResult.timing?.power?.basis) lastPowerBasis = {basis: flowResult.timing.power.basis, time: new Date().toISOString()};
        return send(200, flowResult);
      }
      if (req.method === 'GET' && req.url === '/snapshots') {
        return send(200, {snapshots: store.listSnapshots()});
      }
      if (req.method === 'POST' && req.url === '/snapshot') {
        const body = await readJson(req);
        if (!Array.isArray(body.stages)) return send(400, {error: 'Snapshot needs a stages array'});
        const snap = {time: body.time || new Date().toISOString(), ok: !!body.ok, rtlSha256: body.rtlSha256 || null, stages: body.stages.slice(0, 64)};
        return send(200, {ok: true, id: store.putSnapshot(snap)});
      }
      if (req.method === 'POST' && req.url === '/diff-snapshots') {
        const body = await readJson(req);
        const a = store.getSnapshot(body.a || ''), b = store.getSnapshot(body.b || '');
        if (!a || !b) return send(404, {error: 'Unknown snapshot id (bridge keeps the last 20)'});
        const byLabel = s => new Map((s.stages || []).map(st => [st.label, st]));
        const am = byLabel(a), bm = byLabel(b);
        const labels = [...new Set([...bm.keys(), ...am.keys()])];
        const rows = labels.map(label => {
          const sa = am.get(label), sb = bm.get(label);
          const fa = sa?.detail?.traceFrames ?? null, fb = sb?.detail?.traceFrames ?? null;
          return {label, aStatus: sa?.status || 'absent', bStatus: sb?.status || 'absent',
            aFrames: fa, bFrames: fb, frameDelta: fa != null && fb != null ? fb - fa : null};
        });
        return send(200, {a: {id: body.a, time: a.time, ok: a.ok}, b: {id: body.b, time: b.time, ok: b.ok}, rows,
          regressions: rows.filter(r => r.aStatus === 'pass' && r.bStatus === 'fail').length,
          improvements: rows.filter(r => r.aStatus === 'fail' && r.bStatus === 'pass').length});
      }
      if (req.method === 'GET' && req.url.startsWith('/rtl/')) {
        const sha = decodeURIComponent(req.url.slice(5));
        const sv = store.getSource(sha);
        if (!sv) return send(404, {error: 'Unknown RTL hash (bridge keeps the last 50 sources)'});
        return send(200, {sha256: sha, sv});
      }
      if (req.method === 'POST' && req.url === '/verify-sv') {
        const { sv, tb, activity } = await readJson(req);
        if (typeof sv !== 'string' || !sv.trim()) return send(400, { error: 'Missing SystemVerilog source' });
        if (tb != null && typeof tb !== 'string') return send(400, { error: 'Invalid testbench' });
        return send(200, verifySv(sv, tb, activity));
      }
      if (req.method === 'POST' && req.url === '/signoff-run') {
        const body = await readJson(req);
        if (typeof body.sv !== 'string' || !body.sv.trim()) return send(400, { error: 'Missing SystemVerilog source' });
        const stages = [];
        const push = (id, label, status, detail) => stages.push({id, label, status, detail: detail || {}});
        const summarizeVerify = v => ({lint: v.stages.lint.status, simulation: v.stages.simulation.status,
          lintCached: !!v.stages.lint.cached, simCached: !!v.stages.simulation.cached,
          traceFrames: v.stages.simulation.traceFrames || 0, rtlSha256: v.rtlSha256, benchSha256: v.benchSha256});
        const verifyStatus = v => v.stages.simulation.status === 'skipped' ? 'skipped' : (v.ok ? 'pass' : 'fail');
        const cur = verifySv(body.sv, body.tb || null, body.activity !== false);
        push('verify', 'Verify current program', verifyStatus(cur), summarizeVerify(cur));
        for (const prog of (Array.isArray(body.programs) ? body.programs.slice(0, 24) : [])) {
          if (typeof prog.sv !== 'string' || typeof prog.tb !== 'string') { push('suite', prog.name || 'suite', 'fail', {error: 'Missing sv/tb'}); continue; }
          const v = verifySv(prog.sv, prog.tb, false);
          push('suite', prog.name || 'suite', verifyStatus(v), summarizeVerify(v));
        }
        if (body.synth) {
          try {
            const synthReq = {...body.synth, sv: body.sv};
            if (synthReq.activityId) {
              const vcd = store.getVcd(synthReq.activityId);
              if (vcd) { synthReq.activityVcd = vcd; synthReq.activityBasis = 'VCD toggle activity from Icarus simulation'; }
            }
            const r = runFlow(synthReq, {yosys: yosysBin, sta: staBin, libraries, timeout: opts.timeout});
            if (!r.ok && /Yosys not found/.test(r.error || '')) push('synth', 'Synthesize + timing', 'skipped', {error: r.error});
            else if (!r.ok) push('synth', 'Synthesize + timing', 'fail', {error: r.error});
            else { if (r.timing?.power?.basis) lastPowerBasis = {basis: r.timing.power.basis, time: new Date().toISOString()};
              push('synth', 'Synthesize + timing', r.timingError ? 'fail' : 'pass',
              {cells: r.generic?.cells, areaUm2: r.mapped?.areaUm2 ?? null, wns: r.timing?.wns ?? null, fmaxMhz: r.timing?.fmaxMhz ?? null,
               powerBasis: r.timing?.power?.basis || null, error: r.timingError || null}); }
          } catch (e) { push('synth', 'Synthesize + timing', 'fail', {error: e.message}); }
        }
        if (body.formal) {
          try {
            const r = runFormal({sv: body.sv, ...body.formal}, {yosys: yosysBin, timeout: opts.timeout});
            if (!r.ok) push('formal', 'Formal (bounded)', /Yosys not found/.test(r.error || '') ? 'skipped' : 'fail', {error: r.error});
            else push('formal', 'Formal (bounded)', r.success ? 'pass' : 'fail',
              {depth: r.depth, perProperty: !!r.perProperty, passed: (r.properties || []).filter(p => p.status === 'pass').length,
               total: (r.properties || []).length, summary: r.summary});
          } catch (e) { push('formal', 'Formal (bounded)', 'fail', {error: e.message}); }
        }
        const required = stages.filter(s => s.id === 'verify' || s.id === 'suite');
        const ok = required.every(s => s.status === 'pass') && stages.every(s => s.status !== 'fail');
        const snapTime = new Date().toISOString();
        const snapshotId = store.putSnapshot({time: snapTime, ok, rtlSha256: shaOf(body.sv), stages});
        return send(200, {ok, stages, time: snapTime, snapshotId, rtlSha256: shaOf(body.sv)});
      }
      if (req.method === 'POST' && req.url === '/review') {
        const body = await readJson(req);
        const rev = body.revision || {};
        const srcOf = sha => (sha && /^[0-9a-f]{64}$/.test(sha)) ? store.getSource(sha) : null;
        const aText = srcOf(rev.rtlSha256), bText = srcOf(body.currentRtlSha256);
        const diffLines = (a, b) => {
          const A = String(a).split('\n'), B = String(b).split('\n');
          if (A.length * B.length > 4_000_000) return ['(diff skipped: source too large)'];
          const dp = Array.from({length: A.length + 1}, () => new Uint32Array(B.length + 1));
          for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--)
            dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
          const out = []; let i = 0, j = 0;
          while (i < A.length && j < B.length) {
            if (A[i] === B[j]) { i++; j++; }
            else if (dp[i + 1][j] >= dp[i][j + 1]) out.push('- ' + A[i++]);
            else out.push('+ ' + B[j++]);
          }
          while (i < A.length) out.push('- ' + A[i++]);
          while (j < B.length) out.push('+ ' + B[j++]);
          return out;
        };
        const diff = aText && bText ? diffLines(aText, bText) : null;
        const formal = body.formal || null;
        const lines = [
          '# Design review: ' + (body.title || rev.name || 'Unnamed revision'),
          '',
          'Generated: ' + new Date().toISOString(),
          '',
          '## Revision metrics',
          '| Metric | Value |',
          '|---|---|',
          '| RTL SHA-256 | ' + (rev.rtlSha256 || '—') + ' |',
          '| Cells (generic) | ' + (rev.cells ?? '—') + ' |',
          '| Mapped area (µm²) | ' + (rev.area ?? '—') + ' |',
          '| Logic depth | ' + (rev.depth ?? '—') + ' |',
          '| WNS (ns) | ' + (rev.wns ?? '—') + ' |',
          '| Fmax (MHz) | ' + (rev.fmax ?? '—') + ' |',
          '',
          '## Formal (' + (formal ? (formal.perProperty ? 'per-property' : 'combined') + ' bounded, depth ' + formal.depth : 'not run') + ')',
          ...(formal ? (formal.properties || []).map(pr => '- ' + pr.label + ': ' + String(pr.status).toUpperCase()) : ['- not run for this revision']),
          '',
          '## Signoff snapshots',
          ...((body.snapshots && body.snapshots.length ? body.snapshots : store.listSnapshots().slice(0, 5)).map(s => '- ' + (s.time || '') + ' · ' + (s.ok ? 'PASS' : 'FAIL') + ' · ' + (s.id || ''))),
          '',
          '## IC PVT signoff',
          ...(() => {
            const ic = body.icSnapshotId ? store.getIcSnapshot(body.icSnapshotId) : body.ic;
            if (!ic) return ['- not run / no IC snapshot referenced'];
            return ['- mode: ' + (ic.mode || '—') + ' · ok: ' + (ic.ok ? 'PASS' : 'FAIL'),
              '- worst gain: ' + (ic.worstGainDb ?? '—') + ' dB · worst GBW: ' + (ic.worstGbwMhz ?? '—') + ' MHz · worst PM: ' + (ic.worstPmDeg ?? '—') + '°',
              '- corners passing: ' + (ic.cornersPass ?? '—') + '/' + (ic.cornersTotal ?? '—')];
          })(),
          '',
          '## RTL diff (revision → current)',
          diff ? '```diff\n' + diff.join('\n').slice(0, 60000) + '\n```' : '(source snapshot unavailable for one side)'
        ];
        return send(200, {ok: true, markdown: lines.join('\n'), diffLines: diff ? diff.length : null});
      }
      if (req.method === 'POST' && req.url === '/pdn-proposal') {
        const body = await readJson(req);
        return send(200, pdnProposal(body));
      }
      if (req.method === 'POST' && req.url === '/store-prune') {
        const body = await readJson(req);
        const keepN = Math.max(0, Math.floor(Number(body.keep) || 0));
        return send(200, {ok: true, counts: store.pruneAll(keepN)});
      }
      // The generated CPU core on the foundry cells at its target clock, as the synthesize_cpu tool runs it. One at a
      // time: an RV32IM core with a one-cycle multiplier takes up to 20 minutes and the bridge keeps serving meanwhile.
      // The Assistant panel. It drives the user's own model, so unlike the calculators it answers only this computer's
      // pages (a file has the origin "null") and talks only to a model server on this computer.
      if (req.method === 'POST' && (req.url === '/assistant' || req.url === '/assistant-model')) {
        const from = req.headers.origin;
        if (from && from !== 'null' && !/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(from)) return send(403, { error: 'The assistant answers only pages opened on this computer.' });
        const body = await readJson(req);
        let host = '';
        try { const u = new URL(body.url); if (/^https?:$/.test(u.protocol)) host = u.hostname; } catch {}
        if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return send(400, { error: 'Use a model server on this computer, such as http://127.0.0.1:1235/v1/chat/completions.' });
        if (req.url === '/assistant-model') {
          try { return send(200, { model: await require('./local-agent.cjs').detectModel(body.url) }); }
          catch (e) { return send(200, { error: e.cause?.code === 'ECONNREFUSED' ? 'No model server is running at that address.' : e.message }); }
        }
        if (typeof body.prompt !== 'string' || !body.prompt.trim()) return send(400, { error: 'Ask a question first.' });
        if (assistantBusy) return send(409, { error: 'The assistant is still answering another question.' });
        assistantBusy = true;
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' });
        res.flushHeaders();   // the page learns at once that the question was accepted
        const child = spawn(process.execPath, [path.join(__dirname, 'assistant.cjs')], { stdio: ['pipe', 'pipe', 'ignore'] });
        const stop = () => child.kill();
        res.on('close', stop);
        child.stdin.on('error', () => {});
        child.stdout.pipe(res);
        child.on('error', () => { assistantBusy = false; res.end(); });
        child.on('close', () => { assistantBusy = false; res.off('close', stop); });
        return child.stdin.end(JSON.stringify(body));
      }
      if (req.method === 'POST' && req.url === '/cpu-synth') {
        const body = await readJson(req);
        if (!body.state || typeof body.state !== 'object') return send(400, { error: 'Missing CPU design state' });
        if (cpuSynthBusy) return send(409, { error: 'A CPU synthesis is already running. Wait for it to finish.' });
        cpuSynthBusy = true;
        try {
          const { synthesizeCpuAsync } = require('./cpu-tools.cjs'), { withEvidence } = require('./evidence.cjs');
          const keys = ['node', 'isa', 'stages', 'forwarding', 'bpred', 'targetMhz', 'adder', 'shifter', 'multiplier'];
          const args = Object.fromEntries(keys.filter(k => body.state[k] !== undefined).map(k => [k, body.state[k]]));
          return send(200, withEvidence('synthesize_cpu', args, await synthesizeCpuAsync(args)));
        } catch (e) { return send(400, { error: e.message }); }
        finally { cpuSynthBusy = false; }
      }
      if (req.method === 'POST' && req.url === '/layout-run') {
        const body = await readJson(req);
        if (!body.state || typeof body.state !== 'object') return send(400, { error: 'Missing IC design state' });
        icRuntime ||= loadIcRuntime();
        return send(200, runLayoutFlow(icRuntime, body.state, { pattern: body.pattern, corners: body.corners === 'full' ? 'full' : 'pvt5', tools: layoutTools, timeout: opts.timeout }));
      }
      if (req.method === 'POST' && req.url === '/run-ngspice') {
        const { deck } = await readJson(req);
        if (typeof deck !== 'string' || !deck.trim()) return send(400, { error: 'Missing SPICE deck' });
        if (!ngspiceBin) return send(503, { error: 'ngspice not found on PATH; pass --ngspice /path/to/ngspice' });
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-bridge-'));
        try {
          const f = path.join(dir, 'design.cir');
          fs.writeFileSync(f, deck, 'utf8');
          const log = execFileSync(ngspiceBin, ['-b', f], { cwd: dir, env: { ...process.env, ...(opts.env || {}) }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000, killSignal: 'SIGKILL' });
          const file = deck.match(/^wrdata (ic-(?:ac|wave|stb|step)\.txt) /m)?.[1] || 'ic-wave.txt';
          const wave = fs.existsSync(path.join(dir,file)) ? fs.readFileSync(path.join(dir,file),'utf8') : null;
          const version = execFileSync(ngspiceBin,['-v'],{encoding:'utf8'}).match(/ngspice-\S+/i)?.[0] || 'ngspice';
          const sha256 = require('node:crypto').createHash('sha256').update(deck).digest('hex');
          const noise = fs.existsSync(path.join(dir, 'ic-noise.txt')) ? fs.readFileSync(path.join(dir, 'ic-noise.txt'), 'utf8') : null;
          return send(200, { ok: true, file, version, sha256, wave, noise, log });
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
      if (req.method === 'POST' && req.url === '/signoff') {
        const body = await readJson(req);
        const result = runPvtSignoffAgent({ ...body, ngspice: ngspiceBin, env: opts.env });
        const summary = icSnapshotSummary(result);
        const snapshotId = store.putIcSnapshot(summary);
        return send(200, {...result, icSnapshotId: snapshotId, icSummary: summary});
      }
      if (req.method === 'GET' && req.url === '/ic-snapshots') {
        return send(200, {snapshots: store.listIcSnapshots()});
      }
      if (req.method === 'POST' && req.url === '/ic-diff') {
        const body = await readJson(req);
        const a = store.getIcSnapshot(body.a || ''), b = store.getIcSnapshot(body.b || '');
        if (!a || !b) return send(404, {error: 'Unknown IC snapshot id (bridge keeps the last 20)'});
        const delta = k => (a[k] != null && b[k] != null) ? +(b[k] - a[k]).toFixed(4) : null;
        const cornerRows = (b.corners && a.corners) ? b.corners.map(c => {
          const ca = a.corners.find(x => x.corner === c.corner);
          return {corner: c.corner, aPass: ca?.pass ?? null, bPass: c.pass,
            gainDelta: ca && c.gainDb != null && ca.gainDb != null ? +(c.gainDb - ca.gainDb).toFixed(3) : null};
        }) : [];
        return send(200, {a: {id: body.a, time: a.time, mode: a.mode}, b: {id: body.b, time: b.time, mode: b.mode},
          worstGainDbDelta: delta('worstGainDb'), worstGbwMhzDelta: delta('worstGbwMhz'), worstPmDegDelta: delta('worstPmDeg'),
          cornersPassDelta: (a.cornersPass != null && b.cornersPass != null) ? b.cornersPass - a.cornersPass : null,
          cornerRows});
      }
      if (req.method === 'POST' && req.url === '/codesign') {
        const { spec } = await readJson(req);
        return send(200, codesignSystem(spec));
      }
      return send(404, { error: 'Not found' });
    } catch (err) {
      return send(500, { error: err.message });
    }
  });
  server._store = store;
  return server;
}

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { const k = args[i].slice(2); opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
  }
  const port = +(opts.port || 8765);
  const server = createBridgeServer(opts);
  server.listen(port, '127.0.0.1', () => {
    console.log(`wb-bridge listening on http://127.0.0.1:${port} (loopback only)`);
  });
}

module.exports = { createBridgeServer, createStore, icSnapshotSummary, pdnProposal, _storeTrace: storeTrace, _storeVcd: storeVcd, _parseVcd: parseVcd };
