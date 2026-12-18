#!/usr/bin/env node
// Deterministic 10-problem IC AI Sizing Benchmark Suite.
// Usage: node scripts/ic-bench.cjs [--ngspice /path/to/ngspice]
'use strict';

const { closedLoopDesign } = require('./ic-agent.cjs');
const { runCommand } = require('./ic-cli.cjs');

const BENCHMARKS = [
  { id: 'sky-miller-std', spec: 'SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 450 uW -40 to 125 C' },
  { id: 'sky-miller-lp', spec: 'SKY130 Miller OTA 60 dB 20 MHz 60 deg 2 pF 250 uW -40 to 125 C' },
  { id: 'sky-miller-cap', spec: 'SKY130 Miller OTA 60 dB 30 MHz 60 deg 5 pF 600 uW -40 to 125 C' },
  { id: 'sky-folded-bw', spec: 'SKY130 Folded OTA 55 dB 40 MHz 60 deg 2 pF 600 uW 10 mV offset -40 to 125 C' },
  { id: 'sky-folded-lp', spec: 'SKY130 Folded OTA 55 dB 25 MHz 60 deg 2 pF 400 uW 10 mV offset -40 to 125 C' },
  { id: 'gf180-miller-3v3', spec: 'GF180 Miller OTA 65 dB 30 MHz 60 deg 3 pF 800 uW -40 to 125 C' },
  { id: 'gf180-folded-3v3', spec: 'GF180 Folded OTA 60 dB 35 MHz 60 deg 2 pF 900 uW 10 mV offset -40 to 125 C' },
  { id: 'n65-miller-1v2', spec: '65 nm Miller OTA 55 dB 80 MHz 60 deg 1 pF 300 uW -40 to 125 C' },
  { id: 'n28-miller-0v9', spec: '28 nm Miller OTA 50 dB 100 MHz 60 deg 1 pF 250 uW -40 to 125 C' },
  { id: 'sky-high-gain', spec: 'SKY130 Miller OTA 70 dB 25 MHz 60 deg 2 pF 500 uW -40 to 125 C' }
];

const ngIdx = process.argv.indexOf('--ngspice');
const ngspice = ngIdx >= 0 ? process.argv[ngIdx + 1] : null;

let passed = 0;
const results = BENCHMARKS.map(b => {
  const opt = runCommand('optimize', { spec: b.spec });
  const ok = opt.gap === 0;
  if (ok) passed++;
  let sim = null;
  if (ngspice) {
    const cl = closedLoopDesign({ spec: b.spec, ngspice, maxIter: 3 });
    sim = { converged: cl.converged, iters: cl.iterations, pm: cl.finalSimulated?.pmDeg, gbw: cl.finalSimulated?.gbwMhz };
  }
  return { id: b.id, pass45: ok, gapPct: +(100 * opt.gap).toFixed(2), powerUw: +opt.powerUw.toFixed(1), paretoPts: opt.pareto.length, ...(sim ? { sim } : {}) };
});

console.log(JSON.stringify({ total: BENCHMARKS.length, passed45Corners: passed, passRatePct: +(100 * passed / BENCHMARKS.length).toFixed(1), results }, null, 2));
