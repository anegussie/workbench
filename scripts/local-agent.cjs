#!/usr/bin/env node
// Local OpenAI-compatible tool-calling hardware agent wired to all 16 verified workbench tools.
// Defaults to http://127.0.0.1:1235/v1/chat/completions (auto-detects active model via /v1/models).
// Usage: node scripts/local-agent.cjs --prompt "Design a SKY130 Miller OTA for 60 dB, 40 MHz, 60 deg, 2 pF, < 400 uW"
'use strict';

const { runCommand } = require('./ic-cli.cjs');
const { closedLoopDesign } = require('./ic-agent.cjs');
const { runPvtSignoffAgent } = require('./ic-signoff-agent.cjs');
const { selectTopology } = require('./ic-review.cjs');
const { diagnoseHardwareLog } = require('./diagnose.cjs');
const { synthesizeCircuit } = require('./studio-ai.cjs');
const { codesignSystem } = require('./sys-agent.cjs');

const TOOL_DEFS = [
  { name: 'evaluate_ota', description: 'Evaluate nominal OTA gain, GBW, PM, power, offset, and noise.', parameters: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, ota: { type: 'object' } } } },
  { name: 'run_pvt_45', description: 'Evaluate 45 PVT corners and return worst-case margins + sensitivity fix suggestions.', parameters: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, ota: { type: 'object' } } } },
  { name: 'optimize_ota', description: 'Optimize 8 continuous OTA variables across 45 PVT corners and return sizing + Pareto front.', parameters: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, ota: { type: 'object' } } } },
  { name: 'select_topology', description: 'Compare Miller vs Folded-Cascode across 45 PVT corners and check Telescopic headroom.', parameters: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' } } } },
  { name: 'run_monte_carlo', description: 'Run PVT + Pelgrom mismatch Monte Carlo yield analysis.', parameters: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, trials: { type: 'number' } } } },
  { name: 'export_spice', description: 'Export ngspice (.cir), STB, step settling, 45-corner PVT, Xschem (.sch), or Magic (.tcl).', parameters: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, circuit: { type: 'string' } } } },
  { name: 'closed_loop_simulate_and_size', description: 'Run closed-loop ngspice STB/step sizing agent.', parameters: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, ngspice: { type: 'string' } } } },
  { name: 'run_ngspice_pvt_signoff', description: 'Run 5-corner ngspice PVT + .op saturation sign-off agent.', parameters: { type: 'object', properties: { node: { type: 'string' }, spec: { type: 'string' }, ngspice: { type: 'string' } } } },
  { name: 'lookup_element', description: 'Look up verified periodic-table element properties by symbol or name.', parameters: { type: 'object', required: ['symbol'], properties: { symbol: { type: 'string' } } } },
  { name: 'silicon_and_interconnects', description: 'Compute Si bandgap, Caughey-Thomas mobility, MOS Vth, and thin-film Cu/Al/Co/Ru interconnects.', parameters: { type: 'object', properties: { node: { type: 'string' } } } },
  { name: 'pcb_microstrip_z0', description: 'Calculate PCB microstrip Z0 and effective permittivity.', parameters: { type: 'object', properties: { w: { type: 'number' }, h: { type: 'number' }, er: { type: 'number' } } } },
  { name: 'rf_patch_antenna', description: 'Calculate microstrip patch antenna dimensions for target fGhz and substrate.', parameters: { type: 'object', properties: { fGhz: { type: 'number' }, er: { type: 'number' }, hMm: { type: 'number' } } } },
  { name: 'diagnose_hardware_log', description: 'Diagnose ngspice, OpenSTA, or Touchstone S11 failure logs.', parameters: { type: 'object', required: ['kind', 'text'], properties: { kind: { type: 'string', enum: ['ngspice', 'sta', 'touchstone'] }, text: { type: 'string' } } } },
  { name: 'synthesize_circuit', description: 'Synthesize and MNA-verify a Schematic Studio circuit (filter, LDO, mirror, OTA).', parameters: { type: 'object', required: ['spec'], properties: { spec: { type: 'string' } } } },
  { name: 'codesign_system', description: 'Co-design coupled IC AFE + ADC + AAF + PCB + RF patch system.', parameters: { type: 'object', required: ['spec'], properties: { spec: { type: 'string' } } } }
];

const CMD_MAP = {
  evaluate_ota: 'evaluate', run_pvt_45: 'pvt', optimize_ota: 'optimize', run_monte_carlo: 'mc',
  export_spice: 'spice', lookup_element: 'element', silicon_and_interconnects: 'silicon',
  pcb_microstrip_z0: 'pcb-z0', rf_patch_antenna: 'rf-patch'
};

function executeTool(name, args = {}) {
  if (name === 'closed_loop_simulate_and_size') return closedLoopDesign(args);
  if (name === 'run_ngspice_pvt_signoff') return runPvtSignoffAgent(args);
  if (name === 'select_topology') return selectTopology(args);
  if (name === 'diagnose_hardware_log') return diagnoseHardwareLog(args);
  if (name === 'synthesize_circuit') return synthesizeCircuit(args.spec);
  if (name === 'codesign_system') return codesignSystem(args.spec);
  const cmd = CMD_MAP[name];
  if (!cmd) throw new Error('Unknown tool: ' + name);
  return runCommand(cmd, args);
}

async function detectModel(baseUrl = 'http://127.0.0.1:1235') {
  const root = baseUrl.replace(/\/v1\/chat\/completions\/?$/, '').replace(/\/$/, '');
  const res = await fetch(`${root}/v1/models`);
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${root}/v1/models`);
  const data = await res.json();
  return data.data?.[0]?.id || data.models?.[0]?.name || 'default';
}

async function runLocalAgent(opts = {}) {
  const url = opts.url || 'http://127.0.0.1:1235/v1/chat/completions';
  const model = opts.model || await detectModel(url);
  const effort = opts.effort || 'low';
  const maxTurns = Math.max(1, Math.min(8, +(opts.maxTurns || 5)));
  const tools = TOOL_DEFS.map(t => ({ type: 'function', function: t }));
  const messages = [
    { role: 'system', content: 'You are a grounded IC & hardware engineering agent. Always call the provided verified physics tools instead of guessing numbers. When returning a final OTA sizing, include a fenced ```json {"ota":{...}} ``` block.' },
    { role: 'user', content: opts.prompt || 'Optimize a SKY130 Miller OTA for 60 dB, 40 MHz, 60 deg, 2 pF, under 400 uW.' }
  ];
  const toolCallsLog = [];
  let finalReply = '', lastOptOta = null, lastOptGap = Infinity;

  for (let turn = 0; turn < maxTurns; turn++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(opts.key ? { Authorization: 'Bearer ' + opts.key } : {}) },
      body: JSON.stringify({ model, messages, tools, tool_choice: 'auto', reasoning_effort: effort, temperature: 0.1 })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    const data = await res.json();
    const msg = data.choices?.[0]?.message;
    if (!msg) throw new Error('Empty model response');
    messages.push(msg);

    if (Array.isArray(msg.tool_calls) && msg.tool_calls.length) {
      for (const tc of msg.tool_calls) {
        const fnName = tc.function?.name;
        let args = {};
        try { args = JSON.parse(tc.function?.arguments || '{}'); } catch {}
        if (fnName === 'optimize_ota') {
          if (!args.spec && opts.prompt) args.spec = opts.prompt;
          else if (opts.prompt && /folded/i.test(opts.prompt) && !/folded/i.test(args.spec || '')) args.spec = 'Folded ' + args.spec;
        }
        let out;
        try { out = executeTool(fnName, args); } catch (e) { out = { error: e.message }; }
        if (fnName === 'optimize_ota' && out?.ota && out.gap <= lastOptGap) { lastOptOta = out.ota; lastOptGap = out.gap; }
        const text = JSON.stringify(out);
        toolCallsLog.push({ turn: turn + 1, tool: fnName, args, ok: !out.error });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: text.slice(0, 12000) });
      }
      continue;
    }
    finalReply = msg.content || '';
    break;
  }

  // Deterministic post-check: preserve the exact verified optimize_ota JSON even if the model
  // re-rounded parameters or exhausted maxTurns before emitting a final fenced block.
  if (lastOptOta) {
    const m = finalReply.match(/```json\s*([\s\S]*?)```/i);
    let mismatch = !m;
    if (m) {
      try {
        const parsed = JSON.parse(m[1]);
        const o = parsed.ota || parsed;
        mismatch = ['w1', 'l1', 'w2', 'l2', 'itail', 'i2'].some(k => Math.abs((+o[k] || 0) - lastOptOta[k]) > 1e-3);
      } catch { mismatch = true; }
    }
    if (mismatch) {
      finalReply = (finalReply.replace(/```json[\s\S]*?```/gi, '').trim() + '\n\n```json\n' + JSON.stringify({ ota: lastOptOta }, null, 2) + '\n```').trim();
    }
  }

  return { model, url, turns: toolCallsLog.length + 1, toolCalls: toolCallsLog, reply: finalReply };
}

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { const k = args[i].slice(2); opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
  }
  runLocalAgent(opts).then(r => console.log(JSON.stringify(r, null, 2))).catch(e => { console.error(e.message); process.exit(1); });
}

module.exports = { runLocalAgent, detectModel, executeTool, TOOL_DEFS };
