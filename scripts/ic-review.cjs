#!/usr/bin/env node
// Automated IC Topology Selector & Feasibility Critic across 45 PVT corners.
// Compares Miller vs Folded-Cascode (and checks Telescopic headroom feasibility) for a given spec.
'use strict';

const { loadIcRuntime, startState, marginRows } = require('./ic-cli.cjs');
const { optimizeContinuous } = require('./ic-opt.cjs');

function selectTopology(opts = {}) {
  const ctx = loadIcRuntime();
  let { state: base, notChecked, assumed } = startState(ctx, { ...opts, comparesTopologies: true });
  base = ctx.icValidate(base);

  const vMin = base.values.vdd * (1 - base.corners.vddTol / 100);
  const telescopicHeadroomV = vMin - (base.values.vtn + base.values.vtp + 0.75);
  const warnings = [];
  if (telescopicHeadroomV < 0.25) {
    warnings.push(`Telescopic cascode is headroom-limited at low rail (${vMin.toFixed(2)} V; estimated swing ${Math.max(0, telescopicHeadroomV).toFixed(2)} V).`);
  }

  const candidates = ['miller', 'folded'].map(topo => {
    const s = ctx.icValidate({ ...structuredClone(base), ota: { ...base.ota, topo } });
    const best = optimizeContinuous(ctx, s);
    const next = { ...s, ota: best.ota };
    const rep = ctx.icCheckAll(next);
    const nom = ctx.icEvaluateOta(next);
    const fom = (nom.gbwMhz * next.ota.cl) / Math.max(1e-3, nom.powerUw / 1000); // MHz*pF/mW
    return {
      topology: topo,
      passAll45Corners: best.gap === 0,
      worstGapPct: +(100 * best.gap).toFixed(2),
      nominalPowerUw: +best.power.toFixed(1),
      fomMhzPfPerMw: +fom.toFixed(1),
      noiseUv: +nom.noiseUv.toFixed(1),
      ota: best.ota,
      margins: marginRows(ctx, next, rep)
    };
  });

  candidates.sort((a, b) => (a.worstGapPct - b.worstGapPct) || (a.nominalPowerUw - b.nominalPowerUw));
  return {
    ...(notChecked.length ? { notChecked } : {}), ...(assumed.length ? { assumed } : {}),
    node: base.node || 'custom',
    vddNomV: base.values.vdd,
    vddMinV: +vMin.toPrecision(4),
    recommended: candidates[0].topology,
    warnings,
    candidates
  };
}

if (require.main === module) {
  const args = process.argv.slice(2), opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { const k = args[i].slice(2); opts[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; }
  }
  console.log(JSON.stringify(require('./evidence.cjs').withEvidence('select_topology', opts, selectTopology(opts)), null, 2));
}

module.exports = { selectTopology };
