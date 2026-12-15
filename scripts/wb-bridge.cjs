#!/usr/bin/env node
// Strictly loopback-only (127.0.0.1) Local-EDA HTTP bridge for periodic-table.html.
// Lets the offline browser app run local ngspice, 5-corner PVT sign-off, or system co-design on demand.
// Usage: node scripts/wb-bridge.cjs [--port 8765] [--ngspice /path/to/ngspice] [--yosys bin] [--sta bin] [--liberty a.lib,b.lib.gz]
'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { runPvtSignoffAgent } = require('./ic-signoff-agent.cjs');
const { codesignSystem } = require('./sys-agent.cjs');
const { runFlow, discoverLibraries } = require('./eda-flow.cjs');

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
  const iverilogBin = findBin('iverilog'), vvpBin = findBin('vvp'), verilatorBin = findBin('verilator');
  const yosysBin = findBin('yosys', opts.yosys), staBin = findBin('sta', opts.sta);
  const libraries = discoverLibraries(typeof opts.liberty === 'string' ? opts.liberty.split(',') : []);
  return http.createServer(async (req, res) => {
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
          yosys: !!yosysBin, sta: !!staBin, libraries: libraries.map(({ id, name, demo }) => ({ id, name, demo: !!demo })) });
      }
      if (req.method === 'POST' && req.url === '/synth') {
        const body = await readJson(req);
        return send(200, runFlow(body, { yosys: yosysBin, sta: staBin, libraries, timeout: opts.timeout }));
      }
      if (req.method === 'POST' && req.url === '/verify-sv') {
        const { sv, tb } = await readJson(req);
        if (typeof sv !== 'string' || !sv.trim()) return send(400, { error: 'Missing SystemVerilog source' });
        if(tb!=null&&typeof tb!=='string')return send(400,{error:'Invalid testbench'});
        const simulation=!!(iverilogBin&&vvpBin&&tb);
        const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wb-sv-'));
        const sha=text=>require('node:crypto').createHash('sha256').update(text).digest('hex');
        const stages={};
        function check(id,bin,commands,required){
          const opts={cwd:dir,encoding:'utf8',timeout:30000,maxBuffer:1024*1024};
          const stage=stages[id]={status:'skipped',tool:id==='lint'?'Verilator':'Icarus Verilog'};
          if(!bin)return;
          const version=spawnSync(bin,[id==='lint'?'--version':'-V'],opts);
          stage.version=version.stdout?.split('\n')[0]||'unknown';
          let log='';
          for(const [file,args] of commands){
            const r=spawnSync(file,args,opts);
            log+=(r.stdout||'')+(r.stderr||'')+(r.error?.message||'');
            stage.log=log.slice(-16000);
            if(r.status!==0){stage.status='fail';return;}
            if(file===vvpBin&&required&&!/^PASS\s+\S+/m.test(r.stdout)){
              stage.status='fail';stage.log+='\nMissing testbench PASS marker';return;
            }
          }
          stage.status=id==='lint'&&/^%Warning/m.test(log)?'warnings':'pass';
        }
        try{
          fs.writeFileSync(path.join(dir,'design.sv'),sv);
          if(tb)fs.writeFileSync(path.join(dir,'bench.sv'),tb);
          check('lint',verilatorBin,[[verilatorBin,['--lint-only','-Wall','-Wno-fatal','-Wno-DECLFILENAME','design.sv']]]);
          check('simulation',simulation&&iverilogBin,[
            [iverilogBin,['-g2012','-o','sim.vvp','design.sv','bench.sv']],[vvpBin,['sim.vvp']]
          ],true);
          return send(200,{ok:stages.simulation.status==='pass'&&stages.lint.status!=='fail',stages,
            rtlSha256:sha(sv),benchSha256:tb?sha(tb):null,time:new Date().toISOString()});
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
      if (req.method === 'POST' && req.url === '/run-ngspice') {
        const { deck } = await readJson(req);
        if (typeof deck !== 'string' || !deck.trim()) return send(400, { error: 'Missing SPICE deck' });
        if (!ngspiceBin) return send(503, { error: 'ngspice not found on PATH; pass --ngspice /path/to/ngspice' });
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-bridge-'));
        try {
          const f = path.join(dir, 'design.cir');
          fs.writeFileSync(f, deck, 'utf8');
          const log = execFileSync(ngspiceBin, ['-b', f], { cwd: dir, env: { ...process.env, ...(opts.env || {}) }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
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
        return send(200, runPvtSignoffAgent({ ...body, ngspice: ngspiceBin, env: opts.env }));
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

module.exports = { createBridgeServer };
