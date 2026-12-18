#!/usr/bin/env node
// Asks one question to a headless Claude Code session that has the workbench tools and nothing else: no files, no shell,
// no settings, and an empty folder to run in. Needs the claude command, signed in. The question goes to Anthropic.
// Usage: node scripts/claude-agent.cjs --prompt "Size a SKY130 Miller OTA for 60 dB, 40 MHz, 60 deg, 2 pF, under 450 uW"
'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runTool } = require('./tools.cjs');
const { SYSTEM_PROMPT } = require('./local-agent.cjs');

const SERVER = 'ic-design-workbench', PREFIX = `mcp__${SERVER}__`;

// Reads the event stream of one session: the tools it called with their results, and its answer.
function readSession(lines) {
  const calls = new Map(), out = { model: null, reply: '', costUsd: 0, error: null, servers: [] };
  for (const line of lines) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === 'system' && e.subtype === 'init') { out.model = e.model; out.servers = e.mcp_servers || []; }
    for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
      if (b.type === 'tool_use') calls.set(b.id, { tool: b.name.replace(PREFIX, ''), args: b.input || {}, ok: false });
      const call = b.type === 'tool_result' && calls.get(b.tool_use_id);
      if (!call) continue;
      const text = typeof b.content === 'string' ? b.content : (b.content || []).map(x => x.text || '').join('');
      if (b.is_error) { call.result = { error: text }; continue; }
      call.ok = true;
      // A result too long for the session is cut; the tools always answer the same, so run it again for the whole one.
      try { call.result = JSON.parse(text); } catch { call.result = runTool(call.tool, call.args); }
    }
    if (e.type === 'result') { out.reply = e.result || ''; out.costUsd = e.total_cost_usd || 0; if (e.is_error || e.subtype !== 'success') out.error = e.result || e.subtype; }
  }
  const toolCalls = [...calls.values()];
  return { ...out, toolCalls: toolCalls.map(({ tool, args, ok }) => ({ tool, args, ok })), results: toolCalls.map(c => c.result).filter(Boolean) };
}

function runClaudeAgent(opts = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-claude-'));
  const config = { mcpServers: { [SERVER]: { command: process.execPath, args: [path.join(__dirname, 'ic-mcp.cjs')] } } };
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--disable-slash-commands',
    '--setting-sources', '', '--strict-mcp-config', '--mcp-config', JSON.stringify(config), '--tools', '', '--allowedTools', `mcp__${SERVER}`,
    '--model', opts.model || 'sonnet', ...(opts.effort ? ['--effort', opts.effort] : []), '--max-budget-usd', String(opts.maxUsd || 1), '--system-prompt', SYSTEM_PROMPT];
  // A session started from inside Claude Code must not take itself for part of that one.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'CLAUDECODE' && !k.startsWith('CLAUDE_CODE_')));
  return new Promise((resolve, reject) => {
    const child = spawn(opts.bin || 'claude', args, { cwd, env: { ...env, ENABLE_TOOL_SEARCH: 'false' }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill(), opts.timeoutMs || 300000);
    const end = fn => { clearTimeout(timer); fs.rmSync(cwd, { recursive: true, force: true }); fn(); };
    child.stdout.setEncoding('utf8').on('data', d => { out += d; });
    child.stderr.setEncoding('utf8').on('data', d => { err += d; });
    child.on('error', e => end(() => reject(new Error(e.code === 'ENOENT' ? 'The claude command was not found. Install Claude Code and sign in.' : e.message))));
    child.on('close', (code, signal) => end(() => {
      try {
        const s = readSession(out.split('\n')), server = s.servers.find(x => x.name === SERVER);
        if (signal) throw new Error('The session took too long and was stopped.');
        if (s.error || code) throw new Error(s.error || err.trim().slice(-300) || 'claude exited with code ' + code);
        if (server && server.status === 'failed') throw new Error('The workbench tools did not start.');
        resolve(s);
      } catch (e) { reject(e); }
    }));
    child.stdin.on('error', () => {});
    child.stdin.end(opts.prompt || '');
  });
}

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) opts[args[i].slice(2)] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
  runClaudeAgent(opts).then(r => console.log(JSON.stringify(r, null, 2))).catch(e => { console.error(e.message); process.exit(1); });
}
module.exports = { runClaudeAgent, readSession };
