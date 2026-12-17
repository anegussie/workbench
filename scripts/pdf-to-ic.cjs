#!/usr/bin/env node
// Multimodal datasheet PDF / schematic image extractor for local vision-capable AI servers (e.g. 127.0.0.1:1235).
// Extracts validated IC target specs or process.json device parameters from a PDF or PNG/JPG image.
// Usage: node scripts/pdf-to-ic.cjs --file datasheet.pdf [--mode spec|process] [--url http://127.0.0.1:1235/v1/chat/completions]
'use strict';

const fs = require('fs');
const path = require('path');
const { loadIcRuntime } = require('./ic-cli.cjs');
const { detectModel } = require('./local-agent.cjs');

function mimeFor(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  throw new Error('Unsupported file type: ' + ext + ' (use .pdf, .png, .jpg, or .webp)');
}

async function extractFromDocument(opts = {}) {
  if (!opts.file || !fs.existsSync(opts.file)) throw new Error('File not found: ' + opts.file);
  const url = opts.url || 'http://127.0.0.1:1235/v1/chat/completions';
  const model = opts.model || await detectModel(url);
  const mime = mimeFor(opts.file);
  const b64 = fs.readFileSync(opts.file).toString('base64');
  const mode = opts.mode || 'spec';

  const prompt = mode === 'process'
    ? 'Extract MOS process parameters from this document and return ONLY a fenced ```json {"name":"...","maxV":1.8,"device":{"vdd":1.8,"vtn":0.45,"vtp":0.48,"kn":260,"kp":95,"lambda":0.08,"l":0.5}} ``` block.'
    : 'Extract op-amp / OTA target specifications from this document and return ONLY a fenced ```json {"spec":"SKY130 Miller OTA <gain> dB <gbw> MHz <pm> deg <cl> pF <power> uW","ota":{"targetGain":60,"targetGbw":40,"targetPm":60,"cl":2,"targetPower":400}} ``` block.';

  const content = [
    { type: 'text', text: prompt },
    mime === 'application/pdf'
      ? { type: 'file', file: { filename: path.basename(opts.file), file_data: `data:${mime};base64,${b64}` } }
      : { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } }
  ];

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'user', content }], temperature: 0.1, reasoning_effort: opts.effort || 'low' })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const reply = data.choices?.[0]?.message?.content || '';
  const m = reply.match(/```json\s*([\s\S]*?)```/i) || reply.match(/(\{[\s\S]*\})/);
  if (!m) throw new Error('Model did not return a JSON block');
  const extracted = JSON.parse(m[1]);

  // Validate extracted parameters against the workbench physics engine
  const ctx = loadIcRuntime();
  let validated = null, notChecked = [];
  if (mode === 'spec') {
    let s = ctx.icSkyOtaPreset();
    if (extracted.spec) try { const parsed = ctx.icParseSpecPrompt(extracted.spec, s); s = parsed.state; notChecked = parsed.unread; } catch (e) { notChecked = [extracted.spec]; }
    if (extracted.ota) Object.assign(s.ota, extracted.ota);
    validated = ctx.icValidate(s).ota;
  } else {
    const tpl = ctx.icKitTemplate(ctx.icDefaults());
    validated = { ...tpl, ...extracted, device: { ...tpl.device, ...(extracted.device || {}) } };
  }
  return { file: opts.file, mime, model, mode, ...(notChecked.length ? { notChecked } : {}), extracted, validated };
}

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { const k = args[i].slice(2); opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
  }
  extractFromDocument(opts).then(r => console.log(JSON.stringify(r, null, 2))).catch(e => { console.error(e.message); process.exit(1); });
}

module.exports = { extractFromDocument, mimeFor };
