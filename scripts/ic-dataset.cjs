#!/usr/bin/env node
// Physics-verified JSONL dataset generator for fine-tuning / evaluating local IC EDA LLMs.
// Usage: node scripts/ic-dataset.cjs [--count 20] [--out dataset.jsonl]
'use strict';

const fs = require('fs');
const { loadIcRuntime, marginRows } = require('./ic-cli.cjs');
const { optimizeContinuous } = require('./ic-opt.cjs');

function generateDataset(count = 12) {
  const ctx = loadIcRuntime();
  const nodes = ['sky130', 'gf180', 'n65', 'n28'];
  const topos = ['miller', 'folded'];
  const rows = [];
  let seed = 98765;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) + 0.5) / 4294967296;

  for (let i = 0; i < count; i++) {
    const node = nodes[i % nodes.length];
    const topo = topos[i % topos.length];
    const gain = Math.round(50 + rand() * 22);
    const gbw = Math.round(15 + rand() * 65);
    const pm = 60;
    const cl = +(1 + rand() * 4).toFixed(1);
    const pwr = Math.round(node === 'gf180' ? 500 + rand() * 600 : 200 + rand() * 400);
    const spec = `${node.toUpperCase()} ${topo === 'folded' ? 'Folded' : 'Miller'} OTA ${gain} dB ${gbw} MHz ${pm} deg ${cl} pF ${pwr} uW -40 to 125 C`;
    let s = node === 'sky130' ? ctx.icSkyOtaPreset() : ctx.icDefaults();
    if (node !== 'sky130') ctx.icApplyNode(s, node);
    s = ctx.icParseSpecPrompt(spec, s).state;
    const best = optimizeContinuous(ctx, s);
    const next = { ...s, ota: best.ota };
    const rep = ctx.icCheckAll(next);
    const nom = ctx.icEvaluateOta(next);
    rows.push({
      instruction: `Size a ${spec}. Return verified transistor dimensions and 45-corner PVT margin summary.`,
      input: { node, topo, vdd: next.values.vdd, targets: { gainDb: gain, gbwMhz: gbw, pmDeg: pm, clPf: cl, powerUw: pwr } },
      output: {
        pass45Corners: best.gap === 0,
        worstGapPct: +(100 * best.gap).toFixed(2),
        ota: best.ota,
        nominal: { gainDb: +nom.gainDb.toFixed(2), gbwMhz: +nom.gbwMhz.toFixed(2), pmDeg: +nom.pmDeg.toFixed(2), powerUw: +nom.powerUw.toFixed(1), noiseUv: +nom.noiseUv.toFixed(1) },
        margins: marginRows(ctx, next, rep)
      }
    });
  }
  return rows;
}

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { const k = args[i].slice(2); opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
  }
  const rows = generateDataset(+(opts.count || 12));
  const jsonl = rows.map(r => JSON.stringify(r)).join('\n') + '\n';
  if (opts.out) {
    fs.writeFileSync(opts.out, jsonl, 'utf8');
    console.log(`Wrote ${rows.length} physics-verified examples (${rows.filter(r => r.output.pass45Corners).length} passing all 45 corners) to ${opts.out}`);
  } else {
    process.stdout.write(jsonl);
  }
}

module.exports = { generateDataset };
