/* Data-consistency audit of elements.js. Run: node audit_data.js */
const fs = require('fs');
const vm = require('vm');
const ctx = {};
vm.runInNewContext(fs.readFileSync('elements.js', 'utf8') + '\n;globalThis.E=ELEMENTS;globalThis.PR=PROPS;globalThis.PO=POS;', ctx);
const E = ctx.E, PROPS = ctx.PR;
const num = v => typeof v === 'number' && isFinite(v);
const out = [];
function issue(cat, msg){ out.push([cat, msg]); }

for (const e of E){
  const s = e.s;

  /* --- phase vs mp/bp --- */
  if(num(e.mp) && num(e.bp) && e.bp < e.mp) issue('mp/bp', `${s}: bp ${e.bp} < mp ${e.mp}`);
  if(num(e.sub) && num(e.bp) && e.sub > e.bp + 1) issue('sublimation', `${s}: sub ${e.sub} > bp ${e.bp}`);
  if(num(e.triple_k) && num(e.mp) && e.triple_k > e.mp + 30) issue('triple', `${s}: triple ${e.triple_k} K vs mp ${e.mp} K`);
  if(e.phase === 'gas' && num(e.mp) && e.mp > 298) issue('phase', `${s}: phase gas but mp ${e.mp} K`);
  if(e.phase === 'liquid' && num(e.bp) && e.bp < 298) issue('phase', `${s}: liquid but bp ${e.bp} K`);
  if(e.phase === 'solid' && num(e.mp) && e.mp < 298) issue('phase', `${s}: solid but mp ${e.mp} K`);

  /* --- vapour pressure consistency --- */
  if(num(e.vp25)){
    if(num(e.mp) && e.mp > 298 && e.vp25 > 101325) issue('vp25', `${s}: vp25 ${e.vp25} Pa but solid at 25C (mp ${e.mp})`);
    if(num(e.bp) && e.bp < 298 && e.vp25 < 101325) issue('vp25', `${s}: vp25 ${e.vp25} Pa but boils at ${e.bp} K`);
  }
  if(Array.isArray(e.vp) && e.vp.length > 1){
    const pts = e.vp.slice().sort((a,b) => a[1]-b[1]);
    for(let i=1;i<pts.length;i++) if(pts[i][0] < pts[i-1][0]) issue('vp table', `${s}: pressure decreases with T (${pts[i-1][0]} Pa @ ${pts[i-1][1]} K -> ${pts[i][0]} Pa @ ${pts[i][1]} K)`);
  }

  /* --- sound speed vs elastic moduli --- */
  if(num(e.sound) && num(e.young) && num(e.rho)){
    const pred = Math.sqrt(e.young*1e9/(e.rho*1000));
    if(e.sound > pred*1.35) issue('sound', `${s}: sound ${e.sound} m/s vs sqrt(E/rho) ${pred.toFixed(0)} m/s`);
  }

  /* --- elasticity: E = 2G(1+nu) --- */
  if(num(e.young) && num(e.shear) && num(e.poisson)){
    const nu = e.young/(2*e.shear) - 1;
    if(Math.abs(nu - e.poisson) > 0.15) issue('elasticity', `${s}: E=${e.young}, G=${e.shear}, nu=${e.poisson} imply nu=${nu.toFixed(2)}`);
  }
  if(num(e.shear) && num(e.bulk) && num(e.young) && e.young < e.shear) issue('elasticity', `${s}: E ${e.young} < G ${e.shear}`);

  /* --- radii --- */
  if(num(e.vdw) && num(e.cov) && e.vdw < e.cov) issue('radius', `${s}: vdw ${e.vdw} pm < covalent ${e.cov} pm`);
  if(num(e.cov) && e.cov > 250) issue('radius', `${s}: covalent radius ${e.cov} pm`);

  /* --- lattice constants --- */
  if(num(e.lat)){
    if(e.lat < 200 || e.lat > 1500) issue('lattice', `${s}: lattice ${e.lat} pm (crystal structure: ${e.cs})`);
  }

  /* --- stability vs half-life --- */
  if(e.stable && num(e.half_y) && e.half_y < 1e8) issue('isotope', `${s}: flagged stable but longest half-life ${e.half_y} y`);
  if(!e.stable && num(e.half_y) && e.half_y > 1e9) issue('isotope', `${s}: not stable but half-life ${e.half_y} y`);

  /* --- ionisation energies --- */
  if(num(e.i2) && num(e.i1) && e.i2 < e.i1) issue('ionisation', `${s}: IE2 ${e.i2} < IE1 ${e.i1}`);
  if(num(e.i3) && num(e.i2) && e.i3 < e.i2) issue('ionisation', `${s}: IE3 ${e.i3} < IE2 ${e.i2}`);

  /* --- hardness --- */
  if(num(e.mohs) && (e.mohs < 0.5 || e.mohs > 11)) issue('hardness', `${s}: Mohs ${e.mohs}`);
  if(num(e.vickers) && e.vickers > 15000) issue('hardness', `${s}: Vickers ${e.vickers} MPa`);

  /* --- text quality --- */
  for(const k of ['appearance','summary','material','compounds','safety','reactivity','processes','iso_notes','cs','mag']){
    const v = e[k];
    if(typeof v === 'string'){
      if(/''|{{|}}|\{\{|\|\|/.test(v)) issue('text', `${s} ${k}: ${v.slice(0,60)}`);
      if(/\bundefined\b|\bnull\b|\bNaN\b/.test(v)) issue('text', `${s} ${k}: ${v.slice(0,60)}`);
    }
  }

  /* --- unitless numbers that should carry units --- */
  if(num(e.half_y)) issue('units', `${s}: half_y = ${e.half_y} stored without units (years?)`);
  if(num(e.prod)) issue('units', `${s}: prod = ${e.prod} without units`);

  /* --- PROPS declared range vs data --- */
  for(const k of Object.keys(PROPS)){
    const p = PROPS[k];
    if(!num(p.min) || !num(p.max)) continue;
    const v = e[k];
    if(num(v) && (v < p.min - 1e-9 || v > p.max + 1e-9)) issue('props range', `${s}: ${k} = ${v} outside declared [${p.min}, ${p.max}]`);
  }
}

const byCat = {};
for(const [c,m] of out) (byCat[c] = byCat[c] || []).push(m);
for(const c of Object.keys(byCat)){
  console.log('=== ' + c + ' (' + byCat[c].length + ') ===');
  byCat[c].slice(0, 40).forEach(m => console.log('  ' + m));
  if(byCat[c].length > 40) console.log('  ... +' + (byCat[c].length-40) + ' more');
}
console.log('\nTOTAL ISSUES:', out.length);
