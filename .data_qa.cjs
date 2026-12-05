const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 500));
  const out = await page.evaluate(() => {
    const chk = [];
    const N = x => typeof x === 'number' && isFinite(x);
    ELEMENTS.forEach(e => {
      // shells must add up to Z
      const valenceSum = Array.isArray(e.shells) ? e.shells.reduce((a, b) => a + b, 0) : null;
      if(valenceSum !== null && valenceSum !== e.z) chk.push(`${e.s}: shells sum ${valenceSum} != Z ${e.z}`);
      // phase vs melting/boiling
      if(N(e.mp) && N(e.bp) && e.bp <= e.mp) chk.push(`${e.s}: bp ${e.bp} <= mp ${e.mp}`);
      if(e.phase === 'gas' && N(e.bp) && e.bp > 300) chk.push(`${e.s}: gas but bp ${e.bp}K`);
      if(e.phase === 'liquid' && (N(e.mp) ? e.mp > 300 : false)) chk.push(`${e.s}: liquid but mp ${e.mp}K`);
      if(e.phase === 'solid' && N(e.mp) && e.mp < 273) chk.push(`${e.s}: solid at RT but mp ${e.mp}K`);
      if(N(e.rho) && (e.rho < 0.05 || e.rho > 30)) chk.push(`${e.s}: density ${e.rho} implausible`);
      // ionisation energies monotonic
      const ies = [e.i1, e.i2, e.i3].filter(N);
      for(let i = 1; i < ies.length; i++) if(ies[i] <= ies[i-1]) chk.push(`${e.s}: i${i+1}=${ies[i]} <= i${i}=${ies[i-1]}`);
      if(N(e.i1) && (e.i1 < 3 || e.i1 > 25)) chk.push(`${e.s}: i1 ${e.i1} eV out of range`);
      // stability flags
      if(!e.stable && !N(e.longest_half_y) && !N(e.half_y)) chk.push(`${e.s}: flagged unstable but no half-life data`);
      if(e.synthetic && e.natural) chk.push(`${e.s}: synthetic yet natural`);
      // Trouton: hvap/bp ~ 80-95 J/mol/K
      if(N(e.hvap) && N(e.bp) && e.bp > 0){
        const s = e.hvap / e.bp;
        if(s < 40 || s > 140) chk.push(`${e.s}: ΔSvap ${s.toFixed(0)} J/mol/K odd (hvap ${e.hvap}, bp ${e.bp})`);
      }
      // derived quantities recomputed from first principles
      if(N(e.tc) && N(e.rho) && N(e.cp_g)){
        const td = e.tc / (e.rho * e.cp_g);
        if(isNum(e.tdiff) && Math.abs(e.tdiff - td) / td > 0.25) chk.push(`${e.s}: tdiff stored ${e.tdiff} vs computed ${td.toFixed(5)}`);
        const eff = Math.sqrt(e.tc * e.rho * e.cp_g);
        if(isNum(e.effus) && Math.abs(e.effus - eff) / eff > 0.25) chk.push(`${e.s}: effusivity stored ${e.effus} vs computed ${eff.toFixed(0)}`);
      }
      if(N(e.m) && N(e.rho)){
        const mv = e.m / e.rho;   // cm3/mol since m in g/mol and rho in g/cm3
        if(isNum(e.mvol) && Math.abs(e.mvol - mv) / mv > 0.2) chk.push(`${e.s}: molar volume ${e.mvol} vs m/rho ${mv.toFixed(1)}`);
      }
      if(N(e.res) && N(e.skin1k)){
        const mu0 = 1.25663706212e-6, sigma = 1 / e.res, w = 2 * Math.PI * 1000;
        const delta = Math.sqrt(2 * sigma / (mu0 * w)) * 1e6;   // µm
        if(Math.abs(delta - e.skin1k) / delta > 0.3) chk.push(`${e.s}: skin depth ${e.skin1k} µm vs computed ${delta.toFixed(1)}`);
      }
      if(N(e.kalpha)){
        const mos = 10.2 * (e.z - 1) * (e.z - 1) / 1000;  // keV
        if(Math.abs(mos - e.kalpha) / mos > 0.05) chk.push(`${e.s}: Kα ${e.kalpha} keV vs Moseley ${mos.toFixed(2)}`);
      }
      if(N(e.superconducting) && N(e.mp) && e.superconducting > e.mp) chk.push(`${e.s}: Tc ${e.superconducting} above mp ${e.mp}`);
      if(N(e.curie) && N(e.mp) && e.curie > e.mp) chk.push(`${e.s}: Curie ${e.curie} above mp ${e.mp}`);
      if(N(e.neel) && N(e.mp) && e.neel > e.mp) chk.push(`${e.s}: Neel ${e.neel} above mp ${e.mp}`);
      if(N(e.triple_k) && N(e.mp) && e.triple_k > e.mp + 200) chk.push(`${e.s}: triple point ${e.triple_k} far above mp ${e.mp}`);
      if(!e.cs) chk.push(`${e.s}: no crystal structure`);
      if(!e.cas) chk.push(`${e.s}: no CAS number`);
    });
    return { count: chk.length, items: chk };
  });
  console.log(out.count + ' issues');
  out.items.slice(0, 80).forEach(i => console.log(' -', i));
  await browser.close();
})();
