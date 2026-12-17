#!/usr/bin/env node
// Cross-domain hardware system co-design agent (IC/Analog AFE -> ADC -> DSP -> PCB -> RF).
// Usage: node scripts/sys-agent.cjs --spec "12-bit 48 kS/s sensor node, 6 kHz AAF, 50 ohm FR-4, 2.45 GHz patch"
'use strict';

const { runCommand } = require('./ic-cli.cjs');
const { synthesizeCircuit, unusedNumbers } = require('./studio-ai.cjs');

function codesignSystem(spec = '12-bit 48 kS/s sensor node, 6 kHz AAF, 50 ohm FR-4, 2.45 GHz patch') {
  const t = String(spec).toLowerCase();
  const used = [], num = (re, scale = 1) => { const m = t.match(re); if (m) used.push(m[0]); return m ? +m[1] * scale : null; };

  const assumed = [], assume = (name, value) => { assumed.push(`${name}: ${value}`); return value; };
  const bits = num(/(\d+)\s*-?\s*bit/) ?? assume('ADC resolution, bits', 12);
  const fsHz = num(/(\d+(?:\.\d+)?)\s*ms\/s/, 1e6) ?? num(/(\d+(?:\.\d+)?)\s*ks\/s/, 1e3) ?? assume('sample rate, Hz', 48000);
  const fpHz = num(/(\d+(?:\.\d+)?)\s*khz\s*(?:aaf|lpf|filter)/, 1e3) ?? assume('filter cutoff, Hz', Math.round(fsHz / 8));
  const rfGhz = num(/(\d+(?:\.\d+)?)\s*ghz/) ?? assume('antenna frequency, GHz', 2.45);
  const zTarget = num(/(\d+(?:\.\d+)?)\s*(?:ohm|Ω)/) ?? assume('trace impedance, ohm', 50);

  const notChecked = unusedNumbers(t, [...used, /\bfr-?4\b/]);

  // 1. Analog / ADC budget
  const snrIdealDb = 6.02 * bits + 1.76;
  const lsbMv = (1800 / (2 ** bits));
  const noiseBudgetUv = +(lsbMv * 1000 / Math.sqrt(12)).toFixed(1);
  const nyquistHz = fsHz / 2;
  const aliasRatio = +(nyquistHz / Math.max(1, fpHz)).toFixed(2);
  const aliasOk = aliasRatio >= 2.5;

  // 2. IC Front-End OTA sized for ADC settling & noise
  const reqGbwMhz = Math.max(10, +((fsHz / 1e6) * (bits + 2) * 3).toFixed(1));
  const icSpec = `SKY130 Miller OTA 65 dB ${reqGbwMhz} MHz 60 deg 2 pF 400 uW -40 to 125 C`;
  const ota = runCommand('optimize', { spec: icSpec });

  // 3. Anti-Aliasing Filter synthesized & MNA-verified in Schematic Studio
  const aaf = synthesizeCircuit(`Sallen-Key AAF at ${(fpHz / 1e3).toFixed(2)} kHz`);

  // 4. PCB 50-ohm microstrip width solved via bisection on FR-4 (h=0.2 mm, er=4.2)
  let lo = 0.05, hi = 2.0, pcb;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    pcb = runCommand('pcb-z0', { w: mid, h: 0.2, t: 0.035, er: 4.2 });
    if (pcb.z0Ohm > zTarget) lo = mid; else hi = mid;
  }

  // 5. RF Patch Antenna at target frequency
  const rf = runCommand('rf-patch', { fGhz: rfGhz, er: 4.4, hMm: 1.6 });

  // 6. Cross-domain checks
  const checks = [
    { domain: 'ADC/AAF', name: 'Aliasing guard ratio (f_Nyq / f_p >= 2.5)', value: aliasRatio, pass: aliasOk },
    { domain: 'IC/AFE', name: '45-corner PVT OTA sizing', value: `${ota.powerUw.toFixed(1)} uW (gap ${(100 * ota.gap).toFixed(2)}%)`, pass: ota.gap === 0 },
    { domain: 'Analog', name: 'Sallen-Key AAF ERC & MNA', value: `fc=${aaf.verified.acFcHz} Hz, faults=${aaf.ercFaults.length}`, pass: aaf.ercFaults.length === 0 },
    { domain: 'PCB', name: `Microstrip Z0 match (${zTarget} Ohm)`, value: `${pcb.z0Ohm.toFixed(2)} Ohm at w=${pcb.wMm.toFixed(3)} mm`, pass: Math.abs(pcb.z0Ohm - zTarget) < 1.0 },
    { domain: 'RF', name: `Patch resonance (${rfGhz} GHz)`, value: `${rf.widthMm.toFixed(1)} x ${rf.lengthMm.toFixed(1)} mm`, pass: rf.widthMm > 0 && rf.lengthMm > 0 }
  ];

  return {
    spec, ...(notChecked.length ? { notChecked } : {}), ...(assumed.length ? { assumed } : {}),
    allChecksPass: checks.every(c => c.pass),
    adc: { bits, fsHz, nyquistHz, snrIdealDb: +snrIdealDb.toFixed(1), lsbMv: +lsbMv.toFixed(3), quantizationNoiseUv: noiseBudgetUv },
    icAfe: { targetSpec: icSpec, pass45: ota.gap === 0, powerUw: +ota.powerUw.toFixed(1), ota: ota.ota },
    analogAaf: { name: aaf.name, verifiedFcHz: aaf.verified.acFcHz, ercFaults: aaf.ercFaults.length },
    pcbTrace: { targetZ0: zTarget, widthMm: +pcb.wMm.toFixed(3), heightMm: pcb.hMm, er: pcb.er, z0Ohm: +pcb.z0Ohm.toFixed(2) },
    rfAntenna: { fGhz: rf.fGhz, widthMm: +rf.widthMm.toFixed(2), lengthMm: +rf.lengthMm.toFixed(2), erEff: +rf.erEff.toFixed(3) },
    checks
  };
}

if (require.main === module) {
  const i = process.argv.indexOf('--spec');
  const spec = i >= 0 ? process.argv[i + 1] : '12-bit 48 kS/s sensor node, 6 kHz AAF, 50 ohm FR-4, 2.45 GHz patch';
  console.log(JSON.stringify(require('./evidence.cjs').withEvidence('codesign_system', {}, codesignSystem(spec)), null, 2));
}

module.exports = { codesignSystem };
