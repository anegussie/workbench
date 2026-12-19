// Board-level analog design for the AI tools: the checks of the Analog page's dashboard, each with its limit and the cause of
// a miss, and the numbers of one block. The equations are the page's own, read from periodic-table.html.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadIcRuntime } = require('./ic-cli.cjs');

const page = fs.readFileSync(path.join(__dirname, '..', 'periodic-table.html'), 'utf8');
const from = page.indexOf('// ─── Analog Circuit Design Workbench'), to = page.indexOf('function renderAnaSchematics(');
if (from < 0 || to < from) throw Error('Could not locate the analog section in periodic-table.html');
const parts = fs.readFileSync(path.join(__dirname, '..', 'workbench', 'opamps.js'), 'utf8');
const ana = vm.runInContext(parts + '\n' + page.slice(from, to) + '\n;({anaDefaults,anaTiaPreset,anaValidate,anaVerificationChecks,anaLimitingPart,anaEvaluateBudget,anaEvaluateFilter,anaEvaluateTia,anaEvaluateInamp,anaEvaluateSmps,anaEvaluateAdc,anaChainEvaluate,opAmps,opAmpFields,opAmpUse,opAmpEdited,opAmpOf,opAmpCompare,opAmpProblems,opAmpUrl,anaNoiseGain})', loadIcRuntime());

// What each block is set by: [name, unit, least, most], or [name, choices]. The tool's schema and the panel's names come from here.
const PART = ['Op-amp', ['', ...Object.keys(ana.opAmps)]];
const FIELDS = {
  budget: { part: PART, gain: ['Gain', 'V/V', 1, 1e6], rsOhm: ['Source resistance', 'Ω', 0, 1e9], rfOhm: ['Feedback resistor', 'Ω', 1, 1e9], vosUv: ['Op-amp offset', 'µV', 0, 1e6], driftUvC: ['Offset drift', 'µV/°C', 0, 1e4], deltaTC: ['Temperature change', '°C', -300, 300],
    ibNa: ['Bias current', 'nA', 0, 1e6], resTolPct: ['Resistor tolerance', '%', 0, 50], cmrrDb: ['CMRR', 'dB', 0, 200], enNv: ['Op-amp voltage noise', 'nV/√Hz', 0, 1e4], inPa: ['Op-amp current noise', 'pA/√Hz', 0, 1e6], fcHz: ['1/f corner', 'Hz', 0, 1e7],
    bwHz: ['Bandwidth', 'Hz', 1, 1e10], vfsV: ['ADC full scale', 'V', 0.01, 1000], adcBits: ['ADC resolution', 'bits', 4, 32] },
  filter: { part: PART, topo: ['Topology', ['sallen_key', 'mfb']], type: ['Response', ['lpf', 'hpf', 'bpf', 'notch']], align: ['Alignment', ['butterworth', 'bessel', 'cheby05', 'cheby1']], order: ['Order', '2 or 4', 2, 4], f0Hz: ['Cutoff or center', 'Hz', 0.01, 1e9], gain: ['Gain', 'V/V', 1, 1e4],
    cNf: ['Base capacitor', 'nF', 1e-3, 1e6], gbwMhz: ['Op-amp gain-bandwidth', 'MHz', 1e-3, 1e5], qTarget: ['Band-pass or notch Q', '', 0.5, 200] },
  tia: { part: PART, rfKohm: ['Feedback resistor Rf', 'kΩ', 0.1, 1e7], cinPf: ['Input capacitance, diode plus op-amp', 'pF', 0.5, 1e6], cfPf: ['Fitted Cf, 0 for the calculated one', 'pF', 0, 1e6], gbwMhz: ['Op-amp gain-bandwidth', 'MHz', 0.1, 1e5], pmTarget: ['Target phase margin', '45 or 65 deg', 45, 65],
    enNv: ['Op-amp voltage noise', 'nV/√Hz', 0, 1e4], routOhm: ['Op-amp output resistance', 'Ω', 1, 1e5], cloadPf: ['Load capacitance', 'pF', 1, 1e9], acl: ['Closed-loop gain of the load driver', 'V/V', 1, 1e5] },
  inamp: { vpV: ['Positive supply', 'V', -100, 100], vnV: ['Negative supply', 'V', -100, 100], gain: ['Gain', 'V/V', 1.01, 1e5], r1Kohm: ['Internal feedback R1', 'kΩ', 0.01, 1e5], vcmV: ['Input common mode', 'V', -100, 100], vdiffMv: ['Differential input', 'mV', -1e5, 1e5],
    vrefV: ['Reference pin', 'V', -100, 100], headroomV: ['Output headroom to each rail', 'V', 0, 10], mismatchPct: ['Resistor mismatch', '%', 0, 50], vexcV: ['Bridge excitation', 'V', 0, 100], rbOhm: ['Bridge resistance', 'Ω', 1, 1e6], sensMvV: ['Bridge sensitivity', 'mV/V', 0, 1000] },
  smps: { topo: ['Topology', ['buck', 'boost']], vinV: ['Input', 'V', 0.1, 1000], voutV: ['Output', 'V', 0.1, 1000], ioutA: ['Load current', 'A', 1e-4, 1000], fswKhz: ['Switching frequency', 'kHz', 1, 1e5], rippleRatio: ['Ripple over average inductor current', '', 0.01, 2], coutUf: ['Output capacitor', 'µF', 0.01, 1e6],
    esrMohm: ['Output capacitor ESR', 'mΩ', 0.01, 1e5], rdsOnMohm: ['Switch on-resistance', 'mΩ', 0.01, 1e5], tswNs: ['Switching time', 'ns', 0.1, 1e5], fcKhz: ['Target loop crossover', 'kHz', 0.01, 1e4],
    comp: ['Compensator', ['type2', 'type3']], vrampV: ['PWM ramp, peak to peak (Type-III)', 'V', 0.01, 100] },
  adc: { bits: ['Resolution', 'bits', 4, 24], tacqNs: ['Acquisition time', 'ns', 1, 1e9], cshPf: ['Sampling capacitor', 'pF', 0.01, 1e4], cfltMult: ['Filter capacitor over sampling capacitor', '', 1, 1e4], vrefV: ['Reference', 'V', 0.1, 100],
    vccV: ['Comparator supply', 'V', 0.1, 100], vthV: ['Comparator upper threshold', 'V', 0, 100], vtlV: ['Comparator lower threshold', 'V', 0, 100], r1Kohm: ['Comparator input resistor', 'kΩ', 0.01, 1e5] },
  chain: { vinMv: ['Source level, or µA into a photodiode amplifier', 'mV', 0, 1e6], loadOhm: ['Load, when the chain ends in one', 'Ω', 1, 1e9] }
};
const isChoice = spec => Array.isArray(spec[1]);
const nameOf = ([name, unit]) => name + (unit && !Array.isArray(unit) ? ` (${unit})` : '');
const STAGES = ['source', 'tia', 'inamp', 'filter', 'adc', 'load'];

function analogState(args = {}) {
  const s = ana.anaValidate(args.preset === 'photodiode' ? ana.anaTiaPreset() : ana.anaDefaults()), bad = [];
  // A part sets its values first, so any the caller also gives replace the datasheet's.
  for (const b of Object.keys(ana.opAmpFields)) if (args[b]?.part && FIELDS[b].part[1].includes(args[b].part)) ana.opAmpUse(s, b, args[b].part);
  for (const [block, fields] of Object.entries(FIELDS)) for (const [k, spec] of Object.entries(fields)) {
    const v = args[block]?.[k];
    if (v === undefined) continue;
    const ok = isChoice(spec) ? spec[1].includes(v) : Number.isFinite(v) && v >= spec[2] && v <= spec[3];
    if (!ok) bad.push(`${block}.${k} must be ${isChoice(spec) ? 'one of ' + spec[1].join(', ') : `from ${spec[2]} to ${spec[3]}${spec[1] && ' ' + spec[1]}`}`);
    s[block][k] = v;
  }
  if (![2, 4].includes(s.filter.order)) bad.push('filter.order must be 2 or 4');
  if (![45, 65].includes(s.tia.pmTarget)) bad.push('tia.pmTarget must be 45 or 65');
  if (s.inamp.vpV <= s.inamp.vnV) bad.push('inamp.vpV must be above inamp.vnV');
  if (args.stages !== undefined) {
    const list = String(args.stages).split(/[\s,>]+/).filter(Boolean);
    if (!list.length || list.some(x => !STAGES.includes(x)) || new Set(list).size < list.length) bad.push('stages must list each of ' + STAGES.join(', ') + ' at most once, in order');
    s.chain.stages = list;
  }
  if (bad.length) throw Error(bad.join('; '));
  return s;
}

const r = (x, d = 4) => Number.isFinite(x) ? +x.toPrecision(d) : null;
const rounded = (o, keys) => Object.fromEntries(Object.entries(keys).map(([name, k]) => [name, typeof o[k] === 'number' ? r(o[k]) : o[k]]));
const DETAIL = {
  budget: s => rounded(ana.anaEvaluateBudget(s), { enobBits: 'enob', noiseFreeBits: 'nfb', snrDb: 'snrDb', totalNoiseNvRtHz: 'enTotNv', resistorNoiseNvRtHz: 'enR', currentNoiseNvRtHz: 'enI', inputNoiseUvrms: 'rmsRtiUv', dcErrorUv: 'dcRtiUv',
    offsetAndDriftUv: 'vosTotUv', biasErrorUv: 'ibErrUv', commonModeErrorUv: 'cmrrErrUv', lsbUv: 'lsbUv', gainErrorPct: 'gainErrPct' }),
  filter: s => { const f = ana.anaEvaluateFilter(s); return { neededGbwMhz: r(f.reqGbwMhz), gbwMargin: r(f.gbwMargin), bandwidthHz: r(f.bwHz), stages: f.stages.map(x => ({ frequencyHz: r(x.fs), q: r(x.Q), r1Ohm: r(x.r1), r2Ohm: r(x.r2), ...(x.r3 ? { r3Ohm: r(x.r3) } : {}), c1Nf: r(x.c1Nf), c2Nf: r(x.c2Nf) })) }; },
  tia: s => rounded(ana.anaEvaluateTia(s), { cfPf: 'cfPf', calculatedCfPf: 'cfOptPf', phaseMarginDeg: 'pmEstDeg', bandwidthKhz: 'bwKhz', noiseGainPeak: 'noiseGainPeak', outputNoiseUvrms: 'rmsOutUv', loadStable: 'cloadStable', loadPoleKhz: 'fpLoadKhz', isolationOhm: 'risoOptOhm' }),
  inamp: s => rounded(ana.anaEvaluateInamp(s), { gainResistorOhm: 'rgSnapOhm', nodeA1V: 'vA1', nodeA2V: 'vA2', outputV: 'vOut', lowestV: 'vMin', highestV: 'vMax', cmrrDb: 'cmrrDb', bridgeOutputMv: 'bridgeOutMv', bridgePowerMw: 'bridgePmw' }),
  smps: s => { const p = ana.anaEvaluateSmps(s); return { ...(p.message ? { note: p.message } : {}), ...(p.lUh ? rounded(p, { dutyCycle: 'D', inductorUh: 'lUh', peakCurrentA: 'iPk', rippleCurrentA: 'dIl', outputRippleMv: 'vRipTotMv', efficiencyPct: 'effPct', lossW: 'pLossW',
    phaseMarginDeg: 'pmDeg', crossoverKhz: 'fcKhz', lcPoleKhz: 'fLcKhz', esrZeroKhz: 'fEsrKhz', compensatorRKohm: 'rcKohm', compensatorCNf: 'ccNf', compensatorCpPf: 'ccpPf' }) : {}),
    ...(p.type3 ? { type3: { r1Kohm: r(p.type3.r1 / 1e3), r2Kohm: r(p.type3.r2 / 1e3), r3Kohm: r(p.type3.r3 / 1e3), c1Nf: r(p.type3.c1 * 1e9), c2Nf: r(p.type3.c2 * 1e9), c3Nf: r(p.type3.c3 * 1e9) } } : {}) }; },
  adc: s => rounded(ana.anaEvaluateAdc(s), { filterCPf: 'cfltPf', largestROhm: 'rfltMaxOhm', filterROhm: 'rfltSnap', driverGbwMhz: 'reqGbwMhz', comparatorHysteresisMv: 'vHysMv', comparatorFeedbackKohm: 'r2SnapKohm', ktcNoiseUvrms: 'ktcUv', lsbUv: 'lsbUv' }),
  chain: s => { const c = ana.anaChainEvaluate(s); return { stages: c.rows.map(x => ({ stage: x.label, gain: r(x.gain), levelMv: r(x.levelMv), noiseUvrms: r(x.noiseUv), bandwidthHz: r(x.stageBw), meets: x.status === 'pass' })), totalNoiseUvrms: r(c.totalNoiseUv), bandwidthHz: r(c.bwHz), enobBits: r(c.enob) }; }
};
const BLOCKS = Object.keys(DETAIL);

// The chosen part, its datasheet, and any of its values the caller replaced.
function partOf(s, block) {
  const p = ana.opAmpOf(s, block);
  if (!p) return {};
  const changed = ana.opAmpFields[block].filter(k => p[k] !== null && p[k] !== s[block][k]);
  return { opAmp: { part: s[block].part, use: p.use, supplyV: p.vsMin + ' to ' + p.vsMax, supplyCurrentMa: p.iqMa, ...(p.minGain ? { stableFromNoiseGain: p.minGain } : {}), ...(p.cinPf ? { inputCapacitancePf: p.cinPf } : {}), slewVus: p.slewVus,
    datasheet: p.doc + ', ' + ana.opAmpUrl(s[block].part), ...(p.typ.length ? { typicalNotLimit: p.typ } : {}), ...(changed.length ? { replacedByCaller: changed } : {}) } };
}

// Every op-amp of the library in the same circuit: those that meet the block's checks, lowest supply current first, then the rest.
function compareOpAmps(args = {}) {
  const { block } = args, s = analogState(args), assumed = args.preset ? [] : Object.keys(FIELDS[block]).filter(k => k !== 'part' && k !== 'cfPf' && !ana.opAmpFields[block].includes(k) && args[block]?.[k] === undefined);
  const rows = ana.opAmpCompare(s, block).map(c => ({ part: c.name, use: c.part.use, meets: c.meets, results: Object.fromEntries([...c.rows, ...c.info].map(r => [r.name, r.val])), supplyV: c.part.vsMin + ' to ' + c.part.vsMax, supplyCurrentMa: c.part.iqMa,
    ...(block === 'tia' && c.part.cinPf ? { inputCapacitancePf: c.part.cinPf } : {}), ...(c.unfit ? { unfit: c.unfit } : {}) }));
  return { block, ...(assumed.length ? { assumed } : {}), settings: Object.fromEntries(Object.keys(FIELDS[block]).filter(k => k !== 'part' && !ana.opAmpFields[block].includes(k)).map(k => [k, s[block][k]])),
    limits: Object.fromEntries(ana.anaVerificationChecks(s).filter(c => c.t === block).map(c => [c.name, c.tgt])), meeting: rows.filter(x => x.meets), missing: rows.filter(x => !x.meets),
    notChecked: ['price and stock', 'supply rails of the circuit', ...(block === 'tia' ? ['each part\'s own input capacitance (cinPf is the same for all)', 'whether the noise and the error from bias current are small enough'] : []), 'slew rate', 'output swing'] };
}

// Every check of the dashboard, or those of one block, with the block's numbers. A check that is open (a light-load
// converter, for example) is neither met nor missed, and says why.
function evaluateAnalog(args = {}) {
  const s = analogState(args), all = ana.anaVerificationChecks(s), mine = args.block ? all.filter(c => c.t === args.block) : all;
  const checks = mine.map(c => ({ block: c.t, check: c.name, value: c.val, limit: c.tgt, meets: c.st === 'unverified' ? null : c.st === 'pass' }));
  const causes = Object.fromEntries([...new Set(checks.filter(c => c.meets !== true).map(c => c.block))].map(b => [b, ana.anaLimitingPart(b, s).why]).filter(([, why]) => why));
  // Settings the caller left out, so the answer can say which values were not the user's.
  const assumed = args.block && !args.preset ? Object.keys(FIELDS[args.block]).filter(k => args[args.block]?.[k] === undefined && !(args.block === 'tia' && k === 'cfPf') && k !== 'part' && !(args[args.block]?.part && ana.opAmpFields[args.block]?.includes(k) && ana.opAmps[args[args.block].part][k] !== null)) : [];
  return { ...(args.block ? { block: args.block, ...(assumed.length ? { assumed } : {}), ...(ana.opAmpFields[args.block] ? partOf(s, args.block) : {}), settings: args.block === 'chain' ? s.chain : Object.fromEntries(Object.keys(FIELDS[args.block]).map(k => [k, s[args.block][k]])) } : {}), checks, ...(Object.keys(causes).length ? { causes } : {}),
    ...(args.block ? { results: DETAIL[args.block](s), otherChecksMissed: all.filter(c => c.t !== args.block && c.st !== 'pass').map(c => c.name) } : {}) };
}

// Every setting under one flat name, as the panel compares and applies them.
const flat = s => ({ ...Object.fromEntries(Object.entries(FIELDS).flatMap(([b, f]) => Object.keys(f).map(k => [b + '.' + k, s[b][k]]))), 'chain.stages': s.chain.stages.join(',') });
const nameOfField = id => { const [b, k] = id.split('.'); return k === 'stages' ? 'Chain stages' : nameOf(FIELDS[b][k]); };

module.exports = { ana, FIELDS, STAGES, BLOCKS, isChoice, nameOf, nameOfField, flat, analogState, evaluateAnalog, compareOpAmps };
