// Real op-amps for the Analog page, its tool and the Assistant. Every value is from the manufacturer's datasheet, `doc`
// with its revision. Offset, bias current, CMRR and supply current are the 25 °C limits and drift is the limit over
// temperature, so a DC error is a worst case; what a datasheet gives only as typical is named in `typ`. Noise, bandwidth,
// output resistance and input capacitance are typical values, as in every datasheet.
// gbwMhz is the bandwidth at low gain where the datasheet gives two. minGain: the lowest noise gain the part is stable at.
// cinPf: differential plus one common-mode capacitance. fcHz, the 1/f corner, is worked out from the 0.1 to 10 Hz noise or
// two spot values; `read` names what was read off a plot or worked out another way.
const opAmps = {
  LM358B:  { use: 'low cost, 3 to 36 V', doc: 'SLOS068AB', file: 'lm358', vosUv: 3000, driftUvC: 11, ibNa: 35, cmrrDb: 80, enNv: 40, inPa: 0.057, fcHz: 26, gbwMhz: 1.2, slewVus: 0.5, routOhm: 300, cinPf: 1.6, vsMin: 3, vsMax: 36, iqMa: 0.8, typ: [], read: 'current noise from the bias current' },
  TLV9062: { use: 'low cost, rail to rail, 5 V', doc: 'SBOS839N', vosUv: 1600, driftUvC: 0.53, ibNa: 0.0005, cmrrDb: 80, enNv: 10, inPa: 0.023, fcHz: 1130, gbwMhz: 10, slewVus: 6.5, routOhm: 100, cinPf: 6, vsMin: 1.8, vsMax: 5.5, iqMa: 0.75, typ: ['driftUvC', 'ibNa'] },
  OPA320:  { use: 'precise, fast, rail to rail, 5 V', doc: 'SBOS513F', vosUv: 150, driftUvC: 5, ibNa: 0.0009, cmrrDb: 100, enNv: 7, inPa: 0.0006, fcHz: 795, gbwMhz: 20, slewVus: 10, routOhm: 90, cinPf: 9, vsMin: 1.8, vsMax: 5.5, iqMa: 1.75, typ: [] },
  OPA365:  { use: 'ADC driver, rail to rail, 5 V', doc: 'SBOS365G', vosUv: 200, driftUvC: 1, ibNa: 0.01, cmrrDb: 100, enNv: 4.5, inPa: 0.004, fcHz: 6150, gbwMhz: 50, slewVus: 25, routOhm: 30, cinPf: 8, vsMin: 2.2, vsMax: 5.5, iqMa: 5, typ: ['driftUvC'] },
  OPA376:  { use: 'low noise, low power, 5 V', doc: 'SBOS406G', vosUv: 25, driftUvC: 2, ibNa: 0.01, cmrrDb: 76, enNv: 7.5, inPa: 0.002, fcHz: 55, gbwMhz: 5.5, slewVus: 2, routOhm: 150, cinPf: 19.5, vsMin: 2.2, vsMax: 5.5, iqMa: 0.95, typ: [] },
  OPA333:  { use: 'zero drift, micropower', doc: 'SBOS351E', vosUv: 10, driftUvC: 0.05, ibNa: 0.2, cmrrDb: 106, enNv: 53, inPa: 0.1, fcHz: 0, gbwMhz: 0.35, slewVus: 0.16, routOhm: 2000, cinPf: 6, vsMin: 1.8, vsMax: 5.5, iqMa: 0.025, typ: [], read: 'voltage noise from the 0.1 to 10 Hz noise' },
  OPA388:  { use: 'zero drift, rail to rail, 5 V', doc: 'SBOS777D', vosUv: 5, driftUvC: 0.05, ibNa: 0.35, cmrrDb: 124, enNv: 7, inPa: 0.1, fcHz: 0, gbwMhz: 10, slewVus: 5, routOhm: 100, cinPf: 6.5, vsMin: 2.5, vsMax: 5.5, iqMa: 2.6, typ: [] },
  OPA189:  { use: 'zero drift, 36 V', doc: 'SBOS830I', vosUv: 3, driftUvC: 0.02, ibNa: 0.3, cmrrDb: 146, enNv: 5.2, inPa: 0.165, fcHz: 0, gbwMhz: 8, slewVus: 20, routOhm: 380, cinPf: 7.2, vsMin: 4.5, vsMax: 36, iqMa: 1.7, typ: [] },
  OPA140:  { use: 'precise JFET input, 36 V', doc: 'SBOS498F', vosUv: 120, driftUvC: 1, ibNa: 0.01, cmrrDb: 126, enNv: 5.1, inPa: 0.0008, fcHz: 13, gbwMhz: 11, slewVus: 20, routOhm: 16, cinPf: 17, vsMin: 4.5, vsMax: 36, iqMa: 2, typ: [] },
  OPA827:  { use: 'low-noise JFET input, 36 V', doc: 'SBOS376I', vosUv: 150, driftUvC: 2, ibNa: 0.01, cmrrDb: 114, enNv: 3.8, inPa: 0.0022, fcHz: 19, gbwMhz: 22, slewVus: 28, routOhm: null, cinPf: 18, vsMin: 8, vsMax: 36, iqMa: 5.2, typ: [] },
  OPA211A: { use: 'lowest voltage noise, 36 V', doc: 'SBOS377L', file: 'opa211', vosUv: 125, driftUvC: 1.5, ibNa: 175, cmrrDb: 114, enNv: 1.1, inPa: 1.7, fcHz: 24, gbwMhz: 45, slewVus: 27, routOhm: 5, cinPf: 10, vsMin: 4.5, vsMax: 36, iqMa: 4.5, typ: [] },
  OPA1612: { use: 'audio, low voltage noise', doc: 'SBOS450C', vosUv: 500, driftUvC: 4, ibNa: 250, cmrrDb: 110, enNv: 1.1, inPa: 1.7, fcHz: 23, gbwMhz: 40, slewVus: 27, routOhm: null, cinPf: 10, vsMin: 4.5, vsMax: 36, iqMa: 4.5, typ: [] },
  OPA2134: { use: 'audio, JFET input', doc: 'SBOS058B', vosUv: 3500, driftUvC: 2, ibNa: 0.1, cmrrDb: 86, enNv: 8, inPa: 0.003, fcHz: 130, gbwMhz: 8, slewVus: 20, routOhm: 10, cinPf: 14, vsMin: 5, vsMax: 36, iqMa: 5, typ: ['driftUvC'], read: '1/f corner from a plot' },
  LMP7721: { use: 'femtoamp input', doc: 'SNOSAW6E', vosUv: 150, driftUvC: 4, ibNa: 0.00002, cmrrDb: 84, enNv: 5.7, inPa: 0.00001, fcHz: 285, gbwMhz: 17, slewVus: 10.43, routOhm: null, cinPf: null, vsMin: 1.8, vsMax: 5.5, iqMa: 1.7, typ: [] },
  OPA657:  { use: 'fast photodiodes, JFET input', doc: 'SBOS197F', vosUv: 1800, driftUvC: 12, ibNa: 0.02, cmrrDb: 83, enNv: 4.8, inPa: 0.0013, fcHz: 620, gbwMhz: 1600, slewVus: 700, routOhm: null, cinPf: 5.2, vsMin: 8, vsMax: 12, iqMa: 16, minGain: 7, typ: [], read: '1/f corner from a plot' },
  OPA847:  { use: 'fastest, low source resistance', doc: 'SBOS251E', vosUv: 500, driftUvC: 1.5, ibNa: 39000, cmrrDb: 95, enNv: 0.85, inPa: 2.5, fcHz: 900, gbwMhz: 3900, slewVus: 950, routOhm: null, cinPf: 3.7, vsMin: 10, vsMax: 12, iqMa: 18.4, minGain: 12, typ: [], read: '1/f corner from a plot' }
};
// What choosing a part sets on each page.
const opAmpFields = { budget: ['vosUv', 'driftUvC', 'ibNa', 'cmrrDb', 'enNv', 'inPa', 'fcHz'], filter: ['gbwMhz'], tia: ['gbwMhz', 'enNv', 'routOhm'] };
const opAmpUrl = name => 'https://www.ti.com/lit/ds/symlink/' + (opAmps[name].file || name.toLowerCase()) + '.pdf';
function opAmpOf(s, block) { const name = s[block]?.part; return name && Object.hasOwn(opAmps, name) ? opAmps[name] : null; }
// Sets a block to a part, or leaves its values for the user to edit. A value the datasheet only plots stays as it was.
function opAmpUse(s, block, name) {
  const part = Object.hasOwn(opAmps, name) ? opAmps[name] : null;
  s[block].part = part ? name : '';
  if (part) for (const k of opAmpFields[block]) if (part[k] !== null) s[block][k] = part[k];
  return s;
}
// A value changed by hand is no longer the part's.
function opAmpEdited(s, block, key) { if (opAmpFields[block]?.includes(key)) s[block].part = ''; }
// What rules the chosen part out that the single-pole equations cannot see.
function opAmpProblems(s, block, noiseGain) {
  const p = opAmpOf(s, block), out = [];
  if (!p) return out;
  if (p.minGain && noiseGain < p.minGain) out.push('The ' + s[block].part + ' is stable only at noise gains of ' + p.minGain + ' or more, and this circuit gives it ' + +noiseGain.toPrecision(3) + '. Use a unity-gain stable op-amp.');
  if (block === 'budget' && s.budget.vfsV > p.vsMax) out.push('The ' + s[block].part + ' runs from at most ' + p.vsMax + ' V, less than the ' + s.budget.vfsV + ' V full scale.');
  return out;
}
// The lowest noise gain at high frequency, where a part that is not unity-gain stable oscillates. The feedback capacitor of
// a multiple-feedback filter brings it down to 1.
function anaNoiseGain(s, block) {
  if (block === 'budget') return Math.max(1, s.budget.gain);
  if (block === 'tia') return anaEvaluateTia(s).noiseGainPeak;
  return s.filter.topo === 'mfb' || ['bpf', 'notch'].includes(s.filter.type) ? 1 : Math.max(1, s.filter.gain);
}
// Every part in this block's circuit, those that meet its checks first and then by supply current.
function opAmpCompare(s, block) {
  return Object.entries(opAmps).map(([name, p]) => {
    const t = opAmpUse(structuredClone(s), block, name), rows = anaVerificationChecks(t).filter(c => c.t === block), mv = p.ibNa * t.tia.rfKohm / 1000;
    // No check covers these two for a photodiode amplifier, and they tell the parts apart: an input current of 39 µA puts
    // 0.8 V across 20 kΩ.
    const info = block === 'tia' ? [{ name: 'Output noise', val: icFmt(anaEvaluateTia(t).rmsOutUv) + ' µVrms' }, { name: 'Error from bias current', val: mv >= 1 ? icFmt(mv) + ' mV' : mv >= 1e-5 ? icFmt(mv * 1000) + ' µV' : 'under 0.01 µV' }] : [];
    return { name, part: p, meets: rows.every(c => c.st === 'pass'), rows, info, unfit: opAmpProblems(t, block, anaNoiseGain(t, block)).join(' '), state: t };
  }).sort((a, b) => b.meets - a.meets || a.part.iqMa - b.part.iqMa);
}

// ---- The picker on the page ----
const opAmpPick = (s, block) => '<label class="opamp-pick">Op-amp<select aria-label="Op-amp part" data-opamp="' + block + '">' + icOption('', 'Custom values', s[block].part || '') +
  Object.entries(opAmps).map(([n, p]) => icOption(n, n + ' · ' + p.use, s[block].part)).join('') + '</select></label>';
function opAmpNote(s, block) {
  const name = s[block].part, p = opAmpOf(s, block);
  if (!p) return '';
  const fmt = x => icFmt(x), typ = { driftUvC: 'drift', ibNa: 'bias current' };
  const about = { budget: 'Offset, drift, bias current and CMRR are datasheet limits' + (p.typ.length ? ', except ' + p.typ.map(k => typ[k]).join(' and ') + ', which ' + (p.typ.length > 1 ? 'are' : 'is') + ' typical' : '') + '. Noise is typical' + (p.read ? ', with the ' + p.read : '') + '.',
    filter: 'Typical bandwidth. Slew rate ' + fmt(p.slewVus) + ' V/µs.',
    tia: (p.cinPf === null ? 'The datasheet does not give its input capacitance.' : 'Its own input capacitance is ' + fmt(p.cinPf) + ' pF. Cin must include it.') + (p.routOhm === null ? ' Its output resistance is only plotted, so the value here is kept.' : '') }[block];
  return '<p class="opamp-note"><b>' + name + '</b> · ' + p.vsMin + ' to ' + p.vsMax + ' V · at most ' + fmt(p.iqMa) + ' mA · <a href="' + opAmpUrl(name) + '" target="_blank" rel="noopener">datasheet ' + p.doc + '</a><br>' + about + '</p>' +
    opAmpProblems(s, block, anaNoiseGain(s, block)).map(t => '<div class="pb-warn-list"><div class="pb-warn-item fail">' + esc(t) + '</div></div>').join('');
}
const opAmpOpen = {};
function opAmpTable(s, block) {
  const cols = opAmpCompare(s, block), heads = { budget: ['ENOB', 'DC error'], filter: ['GBW margin'], tia: ['Bandwidth / phase margin', 'Output noise', 'Bias error'] }[block];
  return '<details class="ic-box opamp-compare" data-opamp-compare="' + block + '"' + (opAmpOpen[block] ? ' open' : '') + '><summary>Compare ' + cols.length + ' op-amps in this circuit · ' + cols.filter(c => c.meets).length + ' meet its checks</summary>' +
    '<div class="scroll-x"><table class="pb-table"><thead><tr><th>Op-amp</th><th></th>' + heads.map(h => '<th class="num">' + h + '</th>').join('') + '<th class="num">Supply</th><th class="num">Current</th></tr></thead><tbody>' +
    cols.map(c => '<tr' + (c.name === s[block].part ? ' aria-current="true"' : '') + '><td><b>' + c.name + '</b><br><small>' + c.part.use + '</small></td><td>' + (c.name === s[block].part ? 'In use' : '<button data-opamp-use="' + c.name + '" aria-label="Use the ' + c.name + '">Use</button>') + '</td>' +
      c.rows.map(r => '<td class="num ' + (r.st === 'pass' ? 'ok' : 'miss') + '">' + esc(r.val) + (r.st === 'pass' ? '' : '<br><small' + (c.unfit ? ' title="' + esc(c.unfit) + '">' + (/stable/.test(c.unfit) ? 'unstable here' : 'supply too low') : '>misses') + '</small>') + '</td>').join('') + c.info.map(i => '<td class="num">' + i.val + '</td>').join('') +
      '<td class="num">' + c.part.vsMin + ' to ' + c.part.vsMax + ' V</td><td class="num">' + icFmt(c.part.iqMa) + ' mA</td></tr>').join('') +
    '</tbody></table></div><p>Those that meet the checks come first, lowest supply current first.' + (block === 'tia' ? ' Cin is the same for all, so allow for each part\'s own input capacitance. The bias error is the input current through Rf, and no check limits it.' : '') + '</p></details>';
}
function opAmpWire(box, s, block, redraw) {
  const use = name => { opAmpUse(s, block, name); anaSaveStorage(); redraw(); };
  const pick = box.querySelector('[data-opamp]');
  pick.onchange = () => { use(pick.value); box.querySelector('[data-opamp]').focus(); };
  box.querySelector('[data-opamp-compare]').ontoggle = e => { opAmpOpen[block] = e.target.open; };
  box.querySelectorAll('[data-opamp-use]').forEach(b => b.onclick = () => { use(b.dataset.opampUse); box.querySelector('[data-opamp]').focus(); });
}
