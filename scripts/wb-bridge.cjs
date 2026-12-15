#!/usr/bin/env node
// Strictly loopback-only (127.0.0.1) Local-EDA HTTP bridge for periodic-table.html.
// Lets the offline browser app run local ngspice, 5-corner PVT sign-off, or system co-design on demand.
// Usage: node scripts/wb-bridge.cjs [--port 8765] [--ngspice /path/to/ngspice]
'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { runPvtSignoffAgent } = require('./ic-signoff-agent.cjs');
const { codesignSystem } = require('./sys-agent.cjs');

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
        return send(200, { ok: true, service: 'wb-bridge', ngspice: !!ngspiceBin, iverilog: !!(iverilogBin && vvpBin), verilator: !!verilatorBin });
      }
      if (req.method === 'POST' && req.url === '/verify-sv') {
        const { sv, tb } = await readJson(req);
        if (typeof sv !== 'string' || !sv.trim()) return send(400, { error: 'Missing SystemVerilog source' });
        if (!(iverilogBin && vvpBin) && !verilatorBin) {
          return send(503, { ok: false, tool: 'none', error: 'Install iverilog or verilator on PATH for local RTL verification' });
        }
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-sv-'));
        try {
          fs.writeFileSync(path.join(dir, 'design.sv'), sv + '\n' + (tb || ''), 'utf8');
          if (iverilogBin && vvpBin && tb) {
            execFileSync(iverilogBin, ['-g2012', '-o', 'sim.vvp', 'design.sv'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
            const out = execFileSync(vvpBin, ['sim.vvp'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
            return send(200, { ok: /PASS/.test(out), tool: 'iverilog', summary: out.split('\n').pop() || 'OK', log: out });
          }
          const out = execFileSync(verilatorBin, ['--lint-only', '-Wall', 'design.sv'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
          return send(200, { ok: true, tool: 'verilator', summary: out || 'Lint clean', log: out });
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
          const wave = fs.existsSync(path.join(dir, 'ic-wave.txt')) ? fs.readFileSync(path.join(dir, 'ic-wave.txt'), 'utf8') : null;
          const noise = fs.existsSync(path.join(dir, 'ic-noise.txt')) ? fs.readFileSync(path.join(dir, 'ic-noise.txt'), 'utf8') : null;
          return send(200, { ok: true, wave, noise, log });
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
