#!/usr/bin/env node
// Local OpenAI-compatible tool-calling hardware agent wired to every workbench tool in tools.cjs.
// Defaults to http://127.0.0.1:1235/v1/chat/completions (auto-detects active model via /v1/models).
// Usage: node scripts/local-agent.cjs --prompt "Design a SKY130 Miller OTA for 60 dB, 40 MHz, 60 deg, 2 pF, < 400 uW"
'use strict';

const { TOOLS, GROUPS, ALWAYS, groupsFor, groupOf, runTool, fitResult } = require('./tools.cjs');

// What every agent on these tools is told, also used by the Claude Code runs of llm-eval.cjs.
const SYSTEM_PROMPT = 'You are a grounded IC & hardware engineering agent. Always call the provided verified physics tools instead of guessing numbers. If a tool says part of the spec was not understood, rewrite it with a listed requirement or tell the user it was not checked. Never drop a requirement silently. If the request gives two values for one thing, such as two topologies, processes, gains or loads, do not pick one or drop one: ask the user which they want, name both, and give no final sizes. If a result lists assumed values, tell the user they were assumed, and ask for the missing process or load instead of sizing for a guess. Other defaults a tool filled in are no reason to withhold the verdict: say plainly whether the limits the user gave are met, then list the defaults. An estimate is enough for that verdict, as long as you call it an estimate. Every result has an evidence label: say whether its numbers are estimated or simulated, with which models and over how many PVT corners, and never call an estimate simulated or signed off. If gap is above 0, say that the spec is not met and which limit misses; never present those sizes as meeting it. Only state numbers that a tool returned or the user gave. When a design misses a limit, call explain_design and give the user its cause before proposing a change. A CPU clock from synthesis is before placement: never call it post-layout or signed off, and call a CPI measured only when simulate_cpu_program ran. A GPU clock is synthesized before placement only on SKY130 and GF180 with up to 32 lanes per compute unit, and an estimate otherwise; GPU area and power are always estimates, nothing is signed off, and GPU throughput is measured only as a cycle simulation of the warp scheduler of one compute unit. When returning a final OTA sizing, include a fenced ```json {"ota":{...}} ``` block.';

async function detectModel(baseUrl = 'http://127.0.0.1:1235') {
  const root = baseUrl.replace(/\/v1\/chat\/completions\/?$/, '').replace(/\/$/, '');
  const res = await fetch(`${root}/v1/models`);
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${root}/v1/models`);
  const data = await res.json();
  return data.data?.[0]?.id || data.models?.[0]?.name || 'default';
}

const MORE = 'more_tools';

async function runLocalAgent(opts = {}) {
  const url = opts.url || 'http://127.0.0.1:1235/v1/chat/completions';
  const model = opts.model || await detectModel(url);
  const effort = opts.effort || 'low';
  const maxTurns = Math.max(1, Math.min(8, +(opts.maxTurns || 5)));
  // Sends the tools this question is about, and more_tools to fetch the rest. `tools: 'all'` sends every one.
  const groups = new Set(opts.tools === 'all' ? Object.keys(GROUPS) : groupsFor(String(opts.prompt || 'OTA'), { history: opts.history, open: opts.open }));
  const toolsNow = () => {
    const left = Object.keys(GROUPS).filter(k => !groups.has(k)), names = [...ALWAYS, ...[...groups].flatMap(k => GROUPS[k].tools)];
    return [...TOOLS.filter(t => names.includes(t.name)), ...(left.length ? [{ name: MORE, description: 'Get tools that are not listed here. ' + left.map(k => k + ': ' + GROUPS[k].says).join('. ') + '.',
      parameters: { type: 'object', properties: { group: { type: 'string', enum: left } }, required: ['group'], additionalProperties: false } }] : [])]
      .map(({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } }));
  };
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT + (opts.context ? '\n\n' + opts.context : '') },
    ...(opts.history || []),
    { role: 'user', content: opts.prompt || 'Optimize a SKY130 Miller OTA for 60 dB, 40 MHz, 60 deg, 2 pF, under 400 uW.' }
  ];
  const toolCallsLog = [], notChecked = new Set(), assumed = new Set(), refused = new Set(), conflicts = new Set();
  let finalReply = '', lastOptOta = null, lastOptGap = Infinity;

  const sentFirst = [...groups];

  for (let turn = 0; turn < maxTurns; turn++) {
    let fetched = 0;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(opts.key ? { Authorization: 'Bearer ' + opts.key } : {}) },
      body: JSON.stringify({ model, messages, tools: toolsNow(), tool_choice: 'auto', reasoning_effort: effort, temperature: 0.1 })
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
        if (fnName === MORE) {
          const had = groups.has(args?.group), known = !broken && args && Object.hasOwn(GROUPS, args.group);
          if (known) { groups.add(args.group); if (!had) fetched++; }
          messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(known ? { ready: GROUPS[args.group].tools } : { error: broken || 'group must be one of ' + Object.keys(GROUPS).join(', ') }) });
          continue;
        }
        // A tool named without fetching it still runs, and its group stays listed.
        if (groupOf(fnName)) groups.add(groupOf(fnName));
        // A small model often drops the topology from the spec. Put it back only when the request names just that one.
        if (fnName === 'optimize_ota' && !broken && args && typeof args === 'object' && typeof args.spec === 'string' && opts.prompt &&
          /folded/i.test(opts.prompt) && !/miller|two[- ]?stage|telescop/i.test(opts.prompt) && !/folded/i.test(args.spec)) args.spec = 'Folded ' + args.spec.replace(/\b(?:miller|two[- ]?stage|telescop\w*)\b/gi, '');
        let out;
        try {
          if (broken) throw new Error(broken);
          // A caller may complete the arguments, from a design the user has open for example; the model is told which.
          const ready = opts.prepare ? opts.prepare(fnName, args) : { args, filled: [] };
          args = ready.args;
          opts.onCall?.(fnName, args);
          out = runTool(fnName, args);
          if (ready.filled.length) out = { filledFromOpenDesign: ready.filled, ...out };
        } catch (e) { out = { error: e.message }; for (const item of e.unread || []) refused.add(item); for (const item of e.conflicts || []) conflicts.add(item); }
        opts.onResult?.(fnName, args, out);
        if (fnName === 'optimize_ota' && out?.ota && out.gap <= lastOptGap) { lastOptOta = out.ota; lastOptGap = out.gap; }
        for (const item of out?.notChecked || []) notChecked.add(item);
        for (const item of out?.assumed || []) assumed.add(item);
        toolCallsLog.push({ turn: turn + 1, tool: fnName, args, ok: !out.error });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: fitResult(out) });
      }
      if (fetched && fetched === msg.tool_calls.length) turn--; // only fetching tools costs no turn, and each group is fetched once
      continue;
    }
    finalReply = msg.content || '';
    break;
  }
  const modelReply = finalReply;

  // Deterministic post-check: preserve the exact verified optimize_ota JSON even if the model
  // re-rounded parameters or exhausted maxTurns before emitting a final fenced block.
  if (lastOptOta) {
    const m = finalReply.match(/```json\s*([\s\S]*?)```/i);
    let block = null, mismatch = !m;
    if (m) {
      try {
        block = JSON.parse(m[1]);
        const o = block.ota || block;
        // An answer that offers no sizes on purpose, such as one asking for a missing value, keeps its block.
        mismatch = (block.ota !== undefined || block.status === undefined) && ['w1', 'l1', 'w2', 'l2', 'itail', 'i2'].some(k => Math.abs((+o[k] || 0) - lastOptOta[k]) > 1e-3);
      } catch { mismatch = true; block = null; }
    }
    if (mismatch) {
      const fixed = block && typeof block === 'object' && block.status !== undefined ? { ...block, ota: lastOptOta } : { ota: lastOptOta };
      finalReply = (finalReply.replace(/```json[\s\S]*?```/gi, '').trim() + '\n\n```json\n' + JSON.stringify(fixed, null, 2) + '\n```').trim();
    }
    if (lastOptGap > 0) finalReply += `\n\nThese sizes do not meet the spec: the worst limit misses by ${+(100 * lastOptGap).toFixed(1)}% in the 45-corner estimate.`;
  }

  // Said here as well, because a model can leave it out of its answer.
  if (notChecked.size) finalReply = (finalReply + '\n\nNot checked: ' + [...notChecked].join('; ') + '.').trim();
  if (conflicts.size) finalReply = (finalReply + '\n\nThe request gives two values for one thing, so please say which you want: ' + [...conflicts].join('; ') + '.').trim();
  const unreadLater = [...refused].filter(item => !notChecked.has(item));
  if (unreadLater.length) finalReply = (finalReply + '\n\nThe tools could not read these as written, so check how the answer treats them: ' + unreadLater.join('; ') + '.').trim();
  if (assumed.size) finalReply = (finalReply + '\n\nAssumed, because the request did not say: ' + [...assumed].join('; ') + '.').trim();

  return { model, url, ...(notChecked.size ? { notChecked: [...notChecked] } : {}), ...(assumed.size ? { assumed: [...assumed] } : {}),
    toolGroups: { first: sentFirst, all: [...groups] }, turns: toolCallsLog.length + 1, toolCalls: toolCallsLog, modelReply, reply: finalReply };
}

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { const k = args[i].slice(2); opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
  }
  runLocalAgent(opts).then(r => console.log(JSON.stringify(r, null, 2))).catch(e => { console.error(e.message); process.exit(1); });
}

module.exports = { runLocalAgent, detectModel, SYSTEM_PROMPT };
