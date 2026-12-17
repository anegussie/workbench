#!/usr/bin/env node
// Local LLM Hallucination & Pass@1 Eval Harness against the IC Sizing Benchmark.
// Evaluates any Ollama (/api/chat) or OpenAI-compatible (/v1/chat/completions) model on real 45-corner PVT physics.
// Usage: node scripts/llm-eval.cjs --url http://localhost:11434/api/chat --model qwen2.5-coder:7b [--limit 5]
//        node scripts/llm-eval.cjs --dry-run  (validates harness offline using deterministic baseline)
'use strict';

const { loadIcRuntime } = require('./ic-cli.cjs');
const { optimizeContinuous } = require('./ic-opt.cjs');
const { runLocalAgent } = require('./local-agent.cjs');

const EVAL_SPECS = [
  'SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 450 uW -40 to 125 C',
  'SKY130 Folded OTA 55 dB 50 MHz 60 deg 2 pF 600 uW 8 mV offset -40 to 125 C',
  'GF180 Miller OTA 65 dB 30 MHz 60 deg 3 pF 800 uW -40 to 125 C',
  '65 nm Miller OTA 55 dB 80 MHz 60 deg 1 pF 300 uW -40 to 125 C',
  '28 nm Miller OTA 50 dB 100 MHz 60 deg 1 pF 250 uW -40 to 125 C'
];

async function queryModel(url, model, prompt, apiKey, effort = 'low') {
  const isOllama = /\/api\/chat/i.test(url);
  const headers = { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}) };
  const messages = [
    { role: 'system', content: 'Return ONLY a fenced ```json {"ota":{"w1":...,"l1":...,"w2":...,"l2":...,"itail":...,"i2":...,"cc":...,"rz":...}} ``` block with numeric values.' },
    { role: 'user', content: `Size an OTA for: ${prompt}` }
  ];
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(isOllama ? { model, messages, stream: false } : { model, messages, reasoning_effort: effort, max_tokens: 1536, temperature: 0.1 }) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  return data.message?.content || data.choices?.[0]?.message?.content || '';
}

async function runEval(opts = {}) {
  const ctx = loadIcRuntime();
  const specs = EVAL_SPECS.slice(0, +(opts.limit || EVAL_SPECS.length));
  const results = [];
  let validJson = 0, passed45 = 0, usedModel = opts.dryRun || opts['dry-run'] ? 'dry-run-baseline' : (opts.model || 'auto-detected');

  for (const spec of specs) {
    let s = ctx.icParseSpecPrompt(spec, /sky130/i.test(spec) ? ctx.icSkyOtaPreset() : ctx.icDefaults()).state;
    let reply = '';
    if (opts.dryRun || opts['dry-run']) {
      const opt = optimizeContinuous(ctx, s);
      reply = '```json\n' + JSON.stringify({ ota: opt.ota }) + '\n```';
    } else if (opts.withTools || opts['with-tools']) {
      const agentRes = await runLocalAgent({
        url: opts.url || 'http://127.0.0.1:1235/v1/chat/completions',
        model: opts.model,
        effort: opts.effort || 'low',
        prompt: `Use optimize_ota to size an OTA for: ${spec}. Then return ONLY a fenced \`\`\`json {"ota": ...} \`\`\` block with the optimized sizing.`
      });
      usedModel = agentRes.model;
      reply = agentRes.reply;
    } else {
      reply = await queryModel(opts.url || 'http://127.0.0.1:1235/v1/chat/completions', opts.model || 'qwen4-35b-a3b-gsq-iq2-s-splash', spec, opts.key);
      usedModel = opts.model || 'qwen4-35b-a3b-gsq-iq2-s-splash';
    }
    const m = reply.match(/```json\s*([\s\S]*?)```/i) || reply.match(/(\{[\s\S]*\})/);
    let valid = false, pass = false, gapPct = 100, powerUw = null, error = null;
    try {
      if (!m) throw new Error('No JSON block in reply');
      const raw = JSON.parse(m[1]);
      const cand = ctx.icValidate({ ...structuredClone(s), ota: { ...s.ota, ...(raw.ota || raw) } });
      valid = true; validJson++;
      const cases = ctx.icCornerList(cand).map(c => ctx.icApplyCorner(cand, c));
      let gap = 0;
      for (const cs of cases) {
        const r = ctx.icEvaluateOta(cs);
        for (const [, k, t, , d = 1] of ctx.icSpecs(cand)) gap = Math.max(gap, d * (t - r[k]) / Math.max(0.1, t));
      }
      gapPct = +(100 * gap).toFixed(2);
      powerUw = +ctx.icEvaluateOta(cand).powerUw.toFixed(1);
      pass = gap < 5e-4;
      if (pass) passed45++;
    } catch (e) {
      error = e.message;
    }
    results.push({ spec, validJson: valid, pass45: pass, gapPct, powerUw, ...(error ? { error } : {}) });
  }

  return {
    model: usedModel,
    total: specs.length,
    jsonValidRatePct: +(100 * validJson / specs.length).toFixed(1),
    passAt1Pct: +(100 * passed45 / specs.length).toFixed(1),
    results
  };
}

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { const k = args[i].slice(2); opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
  }
  runEval(opts).then(r => console.log(JSON.stringify(r, null, 2))).catch(e => { console.error(e.message); process.exit(1); });
}

module.exports = { runEval };
