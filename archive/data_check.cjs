/* Data hygiene + plausibility checks across all 118 elements. */
const fs = require('fs');
const els = new Function(fs.readFileSync('elements.js', 'utf8') + '; return ELEMENTS;')();
const N = x => typeof x === 'number' && isFinite(x);
const problems = [];
const flag = (s, msg) => problems.push(`${s}: ${msg}`);

for (const e of els) {
  if (!N(e.z) || e.z < 1 || e.z > 118) flag(e.s, 'bad atomic number');
  if (!N(e.m) || e.m <= 0 || e.m > 300) flag(e.s, 'implausible atomic mass ' + e.m);
  if (e.blk && !'sdfp'.includes(e.blk)) flag(e.s, 'block "' + e.blk + '" invalid');
  if (!N(e.grp) || e.grp < 1 || e.grp > 18) flag(e.s, 'group ' + e.grp);
  if (!N(e.per) || e.per < 1 || e.per > 7) flag(e.s, 'period ' + e.per);
  if (e.en !== null && (e.en < 0.5 || e.en > 4.2)) flag(e.s, 'electronegativity ' + e.en);
  if (e.ea !== null && (e.ea < -3 || e.ea > 4)) flag(e.s, 'electron affinity ' + e.ea);
  [e.i1, e.i2, e.i3, e.i4].forEach((v, i) => { if (v !== null && (v <= 0 || v > 30000)) flag(e.s, 'ionisation ' + (i + 1) + ' = ' + v); });
  if (N(e.i1) && N(e.i2) && e.i2 <= e.i1) flag(e.s, 'IE2 (' + e.i2 + ') < IE1 (' + e.i1 + ')');
  if (N(e.i3) && N(e.i2) && e.i3 < e.i2) flag(e.s, 'IE3 < IE2');
  if (N(e.mp) && N(e.bp) && e.bp <= e.mp) flag(e.s, 'bp ' + e.bp + ' <= mp ' + e.mp);
  if (N(e.mp) && e.mp < 1) flag(e.s, 'melting point ' + e.mp + ' K too low');
  if (N(e.mp) && e.mp > 4000) flag(e.s, 'melting point ' + e.mp + ' K above any known element');
  if (N(e.triple_k) && N(e.mp) && e.triple_k > e.mp + 5) flag(e.s, 'triple point ' + e.triple_k + ' > mp ' + e.mp);
  if (N(e.crit_k) && N(e.bp) && e.crit_k < e.bp) flag(e.s, 'critical temp ' + e.crit_k + ' below bp ' + e.bp);
  if (N(e.rho) && (e.rho <= 0 || e.rho > 25)) flag(e.s, 'density ' + e.rho);
  if (N(e.rho_gas) && N(e.rho) && e.rho_gas > e.rho) flag(e.s, 'gas density exceeds solid density');
  if (N(e.res) && (e.res <= 0 || e.res > 1e16)) flag(e.s, 'resistivity ' + e.res);
  if (N(e.tc) && (e.tc <= 0 || e.tc > 500)) flag(e.s, 'thermal conductivity ' + e.tc);
  if (N(e.young) && (e.young <= 0 || e.young > 1300)) flag(e.s, 'Young modulus ' + e.young);
  if (N(e.mohs) && (e.mohs <= 0 || e.mohs > 10)) flag(e.s, 'Mohs ' + e.mohs);
  if (N(e.vickers) && (e.vickers <= 0 || e.vickers > 30000)) flag(e.s, 'Vickers ' + e.vickers);
  if (N(e.brinell) && e.brinell > 3000) flag(e.s, 'Brinell ' + e.brinell);
  if (N(e.sound) && (e.sound < 0 || e.sound > 18000)) flag(e.s, 'sound speed ' + e.sound);
  if (N(e.poisson) && (e.poisson < -0.5 || e.poisson > 0.55)) flag(e.s, 'Poisson ratio ' + e.poisson);
  if (N(e.curie) && e.curie > 1300) flag(e.s, 'Curie temperature ' + e.curie);
  if (N(e.superconducting) && e.superconducting > 40) flag(e.s, 'Tc ' + e.superconducting + ' K implausible for elemental SC');
  if (N(e.wf) && (e.wf < 1 || e.wf > 7)) flag(e.s, 'work function ' + e.wf);
  if (N(e.bandgap) && (e.bandgap <= 0 || e.bandgap > 12)) flag(e.s, 'band gap ' + e.bandgap);
  if (N(e.hf) && e.hf > 30) flag(e.s, 'heat of fusion ' + e.hf);
  if (N(e.hv) && (e.hv <= 0 || e.hv > 500)) flag(e.s, 'heat of vapourisation ' + e.hv);
  if (e.mag && !['diamagnetic', 'paramagnetic', 'ferromagnetic', 'antiferromagnetic', 'ferrimagnetic'].includes(e.mag)) flag(e.s, 'magnetism "' + e.mag + '"');
  if (e.phase && !['solid', 'liquid', 'gas'].includes(e.phase)) flag(e.s, 'phase "' + e.phase + '"');
  if (typeof e.cas === 'string' && e.cas && !/\d{2,5}-\d{2}-\d{1,2}/.test(e.cas)) flag(e.s, 'CAS "' + e.cas + '" malformed');
  if (typeof e.cas === 'string' && /[:a-zA-Z]/.test(e.cas)) flag(e.s, 'CAS field contains junk: "' + e.cas + '"');
  for (const key of ['uses', 'app', 'compounds', 'material', 'reactivity', 'summary', 'safety', 'supply', 'recycle', 'gold', 'processes']) {
    const v = e[key];
    if (typeof v === 'string') {
      if (/  +/.test(v)) flag(e.s, key + ' has double spaces');
      if (/[^\x00-\x7F\u2000-\u2600]/.test(v)) flag(e.s, key + ' has unusual characters: ' + JSON.stringify(v.slice(0, 40)));
    }
  }
  if (Array.isArray(e.ov) && e.ov.some(x => !N(x))) flag(e.s, 'oxidation state list contains non-numbers: ' + e.ov.join(','));
  if (Array.isArray(e.redox) && e.redox.some(r => !(Array.isArray(r) && r.length >= 2))) flag(e.s, 'malformed redox entries');
}

console.log(problems.length ? problems.join('\n') : 'no data-plausibility problems found');
console.log('\ncounts: elements=' + els.length + ', problems=' + problems.length);
const missing = {};
for (const k of Object.keys(els[0])) missing[k] = els.filter(e => e[k] === null || e[k] === '' || e[k] === undefined).length;
console.log('\nfields with missing values:', Object.entries(missing).filter(([k, v]) => v > 0).map(([k, v]) => k + '=' + v).join(', '));
