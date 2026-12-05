const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const out = await p.evaluate(() => {
    const bad = [];
    const rel = (a, c) => Math.abs(a - c) / Math.max(Math.abs(a), Math.abs(c), 1e-9);
    for (const e of ELEMENTS) {
      if (isNum(e.mvol) && isNum(e.rho) && e.rho > 0) {
        const calc = (typeof stdMass === 'function' ? stdMass(e) : e.m) / e.rho;
        if (rel(calc, e.mvol) > 0.03) bad.push([e.s, 'mvol', e.mvol, +calc.toFixed(2)]);
      }
      if (isNum(e.ndens) && isNum(e.rho) && isNum(e.m)) {
        const calc = e.rho * 6.02214076e23 / e.m / 1e22;
        if (rel(calc, e.ndens) > 0.03) bad.push([e.s, 'ndens', e.ndens, +calc.toFixed(2)]);
      }
      if (isNum(e.accimp) && isNum(e.rho) && isNum(e.sound)) {
        const calc = e.rho * 1000 * e.sound / 1e6;
        if (rel(calc, e.accimp) > 0.03) bad.push([e.s, 'accimp', e.accimp, +calc.toFixed(2)]);
      }
      if (isNum(e.skin1k) && isNum(e.res) && e.res > 0) {
        const calc = Math.sqrt(2 * e.res / (2 * Math.PI * 1000 * 1.25663706212e-6)) * 1e6;
        if (rel(calc, e.skin1k) > 0.05) bad.push([e.s, 'skin1k', e.skin1k, +calc.toFixed(1)]);
      }
      if (isNum(e.dt) && isNum(e.mp) && isNum(e.bp)) {
        const d = e.bp - e.mp;
        if (Math.abs(d - e.dt) > 0.5) bad.push([e.s, 'dt', e.dt, +d.toFixed(2)]);
      }
      if (isNum(e.nneu) && isNum(e.m)) {
        const n = Math.round(e.m) - e.z;
        if (Math.abs(n - e.nneu) > 2) bad.push([e.s, 'nneu', e.nneu, n]);
      }
      if (isNum(e.kalpha) && e.z >= 11) {
        const est = 13.6057 * Math.pow(e.z - 1, 2) * 0.75 / 1000;
        if (rel(est, e.kalpha) > 0.08) bad.push([e.s, 'kalpha', e.kalpha, +est.toFixed(3)]);
      }
      if (isNum(e.spec) && isNum(e.young) && isNum(e.rho) && e.rho > 0) {
        const calc = e.young / e.rho;
        if (rel(calc, e.spec) > 0.03) bad.push([e.s, 'spec', e.spec, +calc.toFixed(2)]);
      }
      if (isNum(e.cond) && isNum(e.res) && e.res > 0) {
        const calc = 1 / e.res / 1e6;
        if (rel(calc, e.cond) > 0.03) bad.push([e.s, 'cond', e.cond, +calc.toFixed(1)]);
      }
    }
    return bad;
  });
  console.log(out.length, 'mismatches');
  out.slice(0, 40).forEach(r => console.log(r.join(' | ')));
  await b.close();
})().catch(e => console.error(e.message));
