#!/usr/bin/env node
// Local OpenAI-compatible tool-calling hardware agent wired to every workbench tool in tools.cjs.
// Defaults to http://127.0.0.1:1235/v1/chat/completions (auto-detects active model via /v1/models).
// Usage: node scripts/local-agent.cjs --prompt "Design a SKY130 Miller OTA for 60 dB, 40 MHz, 60 deg, 2 pF, < 400 uW"
'use strict';

const { TOOLS, runTool, fitResult } = require('./tools.cjs');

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
  const tools = TOOLS.map(({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } }));
  const messages = [
    { role: 'system', content: 'You are a grounded IC & hardware engineering agent. Always call the provided verified physics tools instead of guessing numbers. If a tool says part of the spec was not understood, rewrite it with a listed requirement or tell the user it was not checked. Never drop a requirement silently. When returning a final OTA sizing, include a fenced ```json {"ota":{...}} ``` block.' },
    { role: 'user', content: opts.prompt || 'Optimize a SKY130 Miller OTA for 60 dB, 40 MHz, 60 deg, 2 pF, under 400 uW.' }
  ];
  const toolCallsLog = [], notChecked = new Set();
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
        let args = {}, broken = null;
        try { args = JSON.parse(tc.function?.arguments || '{}'); } catch (e) { broken = `${fnName} did not run: its arguments are not valid JSON (${e.message}). Send them again.`; }
        if (fnName === 'optimize_ota' && !broken && args && typeof args === 'object') {
          if (!args.spec && opts.prompt) args.spec = opts.prompt;
          else if (opts.prompt && /folded/i.test(opts.prompt) && !/folded/i.test(args.spec || '')) args.spec = 'Folded ' + args.spec.replace(/\b(?:miller|two[- ]?stage|telescop\w*)\b/gi, '');
        }
        let out;
        try { if (broken) throw new Error(broken); out = runTool(fnName, args); } catch (e) { out = { error: e.message }; }
        if (fnName === 'optimize_ota' && out?.ota && out.gap <= lastOptGap) { lastOptOta = out.ota; lastOptGap = out.gap; }
        for (const item of out?.notChecked || []) notChecked.add(item);
        toolCallsLog.push({ turn: turn + 1, tool: fnName, args, ok: !out.error });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: fitResult(out) });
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

  // Said here as well, because a model can leave it out of its answer.
  if (notChecked.size) finalReply = (finalReply + '\n\nNot checked: ' + [...notChecked].join('; ') + '.').trim();

  return { model, url, ...(notChecked.size ? { notChecked: [...notChecked] } : {}), turns: toolCallsLog.length + 1, toolCalls: toolCallsLog, reply: finalReply };
}

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { const k = args[i].slice(2); opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
  }
  runLocalAgent(opts).then(r => console.log(JSON.stringify(r, null, 2))).catch(e => { console.error(e.message); process.exit(1); });
}

module.exports = { runLocalAgent, detectModel };
