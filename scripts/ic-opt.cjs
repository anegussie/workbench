#!/usr/bin/env node
// Continuous 8-variable surrogate-assisted + Nelder-Mead OTA optimizer across 45 PVT corners.
// Optimizes [w1, l1, w2, l2, itail, i2, cc, rz] jointly with process min-L and power/noise/offset constraints.
'use strict';

function optimizeContinuous(ctx, s) {
  const o = s.ota, fold = o.topo === 'folded' || o.topo === 'telescopic';
  const specs = ctx.icSpecs(s);
  const cases = ctx.icCornerList(s).map(c => ctx.icApplyCorner(s, c));
  const minL = Math.max(0.06, Math.min(0.5, s.values.l || 0.18));

  // Bounds in log-space for [w1, l1, w2, l2, itail, i2, cc, rz]
  const keys = fold ? ['w1', 'l1', 'w2', 'l2', 'itail', 'i2'] : ['w1', 'l1', 'w2', 'l2', 'itail', 'i2', 'cc', 'rz'];
  const bounds = {
    w1: [1, 300], l1: [minL, 2.5], w2: [1, 300], l2: [minL, 2.5],
    itail: [20, 450], i2: [20, 450], cc: [0.4, 8], rz: [0.1, 6]
  };
  const clamp = (k, v) => Math.max(bounds[k][0], Math.min(bounds[k][1], v));
  const toVec = ota => keys.map(k => Math.log(clamp(k, ota[k] || bounds[k][0])));
  const fromVec = vec => {
    const out = { ...o };
    keys.forEach((k, i) => { out[k] = +clamp(k, Math.exp(vec[i])).toPrecision(4); });
    return out;
  };

  // A caller that only asks whether a candidate beats `limit` gets null as soon as it cannot. A miss only grows from
  // corner to corner, so this never changes the answer, and the corner that showed it goes first for the next one.
  const cost = misses => misses.reduce((a, m) => a + ctx.icMissCost(m), 0);
  const dropped = limit => limit * (1 + 1e-12);
  function score(ota, limit = Infinity) {
    const nom = ctx.icEvaluateOta({ ...s, ota }), worst = specs.map(() => 0);
    const offset = Math.max(0, nom.sigVos3Mv / (o.targetOffset || 5) - 1);
    if (limit < 1e6 && (nom.powerUw > dropped(limit) || offset > 0)) return null;
    for (let c = 0; c < cases.length; c++) {
      const r = ctx.icEvaluateOta({ ...cases[c], ota });
      specs.forEach(([, k, t, , d = 1], i) => { worst[i] = Math.max(worst[i], d * (t - r[k]) / Math.max(0.1, t)); });
      const so = cost(worst) + ctx.icMissCost(offset);
      if (so > 0 && 1e6 * (1 + so) > dropped(limit)) { cases.unshift(...cases.splice(c, 1)); return null; }
    }
    worst.push(Math.max(0, nom.noiseUv / (o.targetNoise || 100) - 1), offset); // noise takes longest, so it comes last
    const totalGap = Math.max(...worst), miss = cost(worst);
    // Objective: remove every spec miss (summed, so progress on one counts while another is worse), then minimize power.
    const obj = miss > 0 ? 1e6 * (1 + miss) : nom.powerUw; // any miss ranks below every passing design
    return { ota, gap: totalGap, power: nom.powerUw, obj };
  }

  // Stage 1: Seed with analytical grid + 320 deterministic quasi-random global samples
  let best = score(o);
  const grid = ctx.icOptimize(s);
  const gScore = score(grid.ota);
  if (gScore.obj < best.obj) best = gScore;

  let seed = 20261214;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) + 0.5) / 4294967296;
  const LAST = 12, pool = [best]; // the polish starts from places 0, 4 and 12, so only the best 13 are kept
  for (let i = 0; i < 320; i++) {
    const vec = keys.map(k => {
      const [lo, hi] = bounds[k].map(Math.log);
      // Mix global exploration (60%) and local around best (40%)
      if (i % 5 < 3) return lo + rand() * (hi - lo);
      const b = Math.log(clamp(k, best.ota[k]));
      return Math.max(lo, Math.min(hi, b + (rand() - 0.5) * 1.4));
    });
    const cand = score(fromVec(vec), pool[LAST]?.obj);
    if (!cand) continue;
    pool.push(cand);
    pool.sort((a, b) => a.obj - b.obj);
    pool.length = Math.min(pool.length, LAST + 1);
    if (cand.obj < best.obj) best = cand;
  }

  // Stage 2: Nelder-Mead simplex polish from top 3 distinct seeds
  const starts = [pool[0], pool[Math.min(4, pool.length - 1)], pool[Math.min(LAST, pool.length - 1)]];
  const n = keys.length;

  for (const st of starts) {
    const x0 = toVec(st.ota);
    let simplex = [{ x: x0, ...score(fromVec(x0)) }];
    for (let i = 0; i < n; i++) {
      const xi = x0.slice();
      xi[i] += 0.25;
      simplex.push({ x: xi, ...score(fromVec(xi)) });
    }
    for (let iter = 0; iter < 85; iter++) {
      simplex.sort((a, b) => a.obj - b.obj);
      if (simplex[0].obj < best.obj) best = { ota: simplex[0].ota, gap: simplex[0].gap, power: simplex[0].power, obj: simplex[0].obj };
      const centroid = Array(n).fill(0);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) centroid[j] += simplex[i].x[j] / n;
      const worst = simplex[n];
      const reflect = centroid.map((c, j) => c + (c - worst.x[j]));
      const tryAt = (x, limit) => { const r = score(fromVec(x), limit); return r ? { x, ...r } : { obj: Infinity }; };
      const rEval = tryAt(reflect, simplex[n - 1].obj);
      if (rEval.obj < simplex[0].obj) {
        const expand = centroid.map((c, j) => c + 2 * (reflect[j] - c));
        const eEval = tryAt(expand, rEval.obj);
        simplex[n] = eEval.obj < rEval.obj ? eEval : rEval;
      } else if (rEval.obj < simplex[n - 1].obj) {
        simplex[n] = rEval;
      } else {
        const contract = centroid.map((c, j) => c + 0.5 * (worst.x[j] - c));
        const cEval = tryAt(contract, worst.obj);
        if (cEval.obj < worst.obj) simplex[n] = cEval;
        else {
          for (let i = 1; i <= n; i++) {
            const xs = simplex[0].x.map((b, j) => b + 0.5 * (simplex[i].x[j] - b));
            simplex[i] = { x: xs, ...score(fromVec(xs)) };
          }
        }
      }
    }
  }
  return { ota: best.ota, gap: best.gap, power: best.power };
}

// After a failed simulation: raise (or lower) each missed design target past what the estimate already claims,
// by the simulated miss plus a guard, and size again. `aim` carries the design targets between rounds.
// The specs the result is judged against never change.
function resizeFromSimulation(ctx, s, sims, aim = {}) {
  const o = s.ota, cases = ctx.icCornerList(s).map(c => ctx.icEvaluateOta(ctx.icApplyCorner(s, c)));
  const next = { ...aim };
  for (const [key, est, sim, guard, sign] of [
    ['targetGain', 'gainDb', 'gainDb', 0.5, 1], ['targetGbw', 'gbwMhz', 'gbwMhz', 0.02 * o.targetGbw, 1],
    ['targetPm', 'pmDeg', 'pmDeg', 1, 1], ['targetPower', 'powerUw', 'powerUw', 0.01 * o.targetPower, -1],
    ['targetSwing', 'swingV', 'swingV', 0.02, 1], ['targetCm', 'cmV', 'cmV', 0.02, 1],
    ['targetPsrr', 'psrrDb', 'psrrDb', 0.5, 1], ['targetCmrr', 'cmrrDb', 'cmrrDb', 0.5, 1], ['targetHead', 'headMargin', 'minSatMv', 0.01, 1]]) {
    const scale = sim === 'minSatMv' ? 1e-3 : 1, limit = sim === 'minSatMv' ? 0 : o[key];
    const seen = sims.map(r => r[sim]).filter(Number.isFinite).map(x => sign * (limit - x * scale));
    const miss = Math.max(...seen);
    if (!(miss > 0)) continue;
    const claimed = Math.min(...cases.map(r => sign * r[est]));
    next[key] = +(sign * (Math.max(claimed, sign * (aim[key] ?? o[key])) + miss + guard)).toPrecision(5);
  }
  const { ota } = optimizeContinuous(ctx, { ...s, ota: { ...o, ...next } });
  for (const k of Object.keys(o)) if (k.startsWith('target')) ota[k] = o[k];
  return { ota, aim: next };
}

module.exports = { optimizeContinuous, resizeFromSimulation };
