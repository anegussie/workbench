#!/usr/bin/env node
// Local Model Context Protocol (MCP) stdio server exposing verified IC Design Workbench tools.
// Usage: node scripts/ic-mcp.cjs
'use strict';

const readline = require('readline');
const { TOOLS, runTool } = require('./tools.cjs');

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function handle(req) {
  const { id, method, params } = req;
  if (method === 'initialize') {
    return send({
      jsonrpc: '2.0', id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'ic-design-workbench', version: '1.0.0' }
      }
    });
  }
  if (method === 'notifications/initialized') return;
  if (method === 'tools/list') {
    return send({ jsonrpc: '2.0', id, result: { tools: TOOLS.map(({ name, description, parameters }) => ({ name, description, inputSchema: parameters })) } });
  }
  if (method === 'tools/call') {
    try {
      const result = runTool(params?.name, params?.arguments ?? {});
      return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] } });
    } catch (err) {
      return send({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: err.message }] } });
    }
  }
  if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + method } });
}

process.stdout.on('error', () => process.exit(0));
const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', line => {
  if (!line.trim()) return;
  try { handle(JSON.parse(line)); }
  catch (err) { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } }); }
});
