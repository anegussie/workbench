const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const out = await p.evaluate(() => {
    const bad = [];
    const rel = (a, c) => a === 0 || c === 0 ? Math.abs(a - c) : Math.abs(a - c) / Math.max(Math.abs(a), Math.abs(c));
    for (const e of ELEMENTS) {
      // thermal diffusivity mm2/s = k(W/mK)/(rho_kg_m3 * cp_J_kgK) * 1e6
      if (isNum(e.tc) && isNum(e.rho) && isNum(e.cp_g) && isNum(e.tdiff)) {
        const calc = e.tc / (e.rho * 1000 * e.cp_g) * 1e6;
        if (rel(calc, e.tdiff) > 0.02) bad.push([e.s, 'tdiff', e.tdiff, calc.toFixed(2)]);
      }
      // effusivity sqrt(k*rho*cp)
      if (isNum(e.tc) && isNum(e.rho) && isNum(e.cp_g) && isNum(e.effus)) {
        const calc = Math.sqrt(e.tc * e.rho * 1000 * e.cp_g);
        if (rel(calc, e.effus) > 0.02) bad.push([e.s, 'effus', e.effus, calc.toFixed(0)]);
      }
      // molar volume cm3/mol = m(g/mol)/rho(g/cm3)
      if (isNum(e.mvol) && isNum(e.rho) && isNum(e.m) && e.phase !== 'gas') {
        const calc = e.m / e.rho;
        if (rel(calc, e.mvol) > 0.06) bad.push([e.s, 'mvol', e.mvol, calc.toFixed(2)]);
      }
      // number density atoms/cm3 = rho(g/cm3)/m * Avogadro /1e22
      if (isNum(e.ndens) && isNum(e.rho) && isNum(e.m)) {
        const calc = (e.rho / e.m) * 6.02214076e23 / 1e22;
        if (rel(calc, e.ndens) > 0.02) bad.push([e.s, 'ndens', e.ndens, calc.toFixed(2)]);
      }
      // skin depth um at 1 kHz = sqrt(2*rho_res/(2pi*1000*mu0))*1e6
      if (isNum(e.skin1k) && isNum(e.res)) {
        const calc = Math.sqrt(2 * e.res / (2 * Math.PI * 1000 * 1.25663706212e-6)) * 1e6;
        if (rel(calc, e.skin1k) > 0.02) bad.push([e.s, 'skin1k', e.skin1k, calc.toFixed(1)]);
      }
      // meltfrac, dt
      if (isNum(e.dt) && isNum(e.mp) && isNum(e.bp)) { const d = e.bp - e.mp; if (Math.abs(d - e.dt) > 0.5) bad.push([e.s, 'dt', e.dt, d.toFixed(2)]); }
      // k-alpha Moseley: E(keV) approx 13.6057*(Z-1)^2*3/4 /1000
      if (isNum(e.kalpha) && e.z > 10) {
        const est = 13.6057 * Math.pow(e.z - 1, 2) * 0.75 / 1000;
        if (rel(est, e.kalpha) > 0.06) bad.push([e.s, 'kalpha', e.kalpha, est.toFixed(3)]);
      }
      // neutrons
      if (isNum(e.nneu) && isNum(e.m)) {
        const n = Math.round(e.m) - e.z;
        if (Math.abs(n - e.nneu) > 2) bad.push([e.s, 'nneu', e.nneu, n]);
      }
    }
    return bad;
  });
  console.log(out.length, 'derived mismatches');
  out.slice(0, 40).forEach(r => console.log(r.join(' | ')));
  await b.close();
})().catch(e => console.error(e.message));
