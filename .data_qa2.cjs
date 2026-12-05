const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 400));
  const out = await page.evaluate(() => {
    const chk = [];
    const N = x => typeof x === 'number' && isFinite(x);
    ELEMENTS.forEach(e => {
      const shells = Array.isArray(e.shells) ? e.shells.reduce((a, b) => a + b, 0) : null;
      if(shells !== null && shells !== e.z) chk.push(`${e.s}: electron shells sum ${shells} != Z ${e.z}`);
      if(N(e.mp) && N(e.bp) && e.bp <= e.mp) chk.push(`${e.s}: bp ${e.bp} K <= mp ${e.mp} K`);
      if(e.phase === 'gas' && N(e.bp) && e.bp > 320) chk.push(`${e.s}: phase gas but bp ${e.bp} K`);
      if(e.phase === 'liquid' && N(e.mp) && e.mp > 320) chk.push(`${e.s}: liquid at RT but mp ${e.mp} K`);
      if(e.phase === 'solid' && N(e.mp) && e.mp < 250) chk.push(`${e.s}: solid at RT but mp ${e.mp} K`);
      const ies = [e.i1, e.i2, e.i3].filter(N);
      for(let i = 1; i < ies.length; i++) if(ies[i] <= ies[i - 1]) chk.push(`${e.s}: i${i+1}=${ies[i]} <= i${i}=${ies[i-1]} eV`);
      if(N(e.tc) && N(e.rho) && N(e.cp_g)){
        const td = e.tc / (e.rho * 1000 * e.cp_g * 1000) * 1e6;                    // mm2/s
        if(isNum(e.tdiff) && Math.abs(e.tdiff - td) / td > 0.15) chk.push(`${e.s}: tdiff ${e.tdiff} vs computed ${td.toFixed(1)} mm2/s`);
        const eff = Math.sqrt(e.tc * e.rho * 1000 * e.cp_g * 1000);
        if(isNum(e.effus) && Math.abs(e.effus - eff) / eff > 0.15) chk.push(`${e.s}: effusivity ${e.effus} vs computed ${Math.round(eff)}`);
      }
      if(N(e.m) && N(e.rho) && e.rho > 0.01){
        const mv = e.m / e.rho;
        if(isNum(e.mvol) && Math.abs(e.mvol - mv) / mv > 0.15) chk.push(`${e.s}: molar volume ${e.mvol} vs m/rho ${mv.toFixed(1)} cm3/mol`);
      }
      if(N(e.res) && N(e.skin1k)){
        const d = Math.sqrt(2 * e.res / (1.25663706212e-6 * 2 * Math.PI * 1000)) * 1e6;
        if(Math.abs(d - e.skin1k) / d > 0.25) chk.push(`${e.s}: skin depth ${e.skin1k} um vs computed ${d.toFixed(1)} um`);
      }
      if(N(e.kalpha)){
        const mos = 10.2 * (e.z - 1) * (e.z - 1) / 1000;
        if(Math.abs(mos - e.kalpha) / mos > 0.08) chk.push(`${e.s}: K-alpha ${e.kalpha} keV vs Moseley ${mos.toFixed(2)}`);
      }
      if(N(e.superconducting) && N(e.mp) && e.superconducting > e.mp) chk.push(`${e.s}: Tc ${e.superconducting} K above melting ${e.mp} K`);
      if(N(e.curie) && N(e.mp) && e.curie > e.mp) chk.push(`${e.s}: Curie ${e.curie} K above melting ${e.mp} K`);
      if(N(e.triple_k) && N(e.mp) && e.triple_k > e.mp + 300) chk.push(`${e.s}: triple point ${e.triple_k} K far above mp ${e.mp} K (check units)`);
      if(!e.cs) chk.push(`${e.s}: missing crystal structure`);
      if(N(e.dt) && N(e.mp) && N(e.bp) && Math.abs(e.dt - (e.bp - e.mp)) > 2) chk.push(`${e.s}: liquid range ${e.dt} vs bp-mp ${e.bp - e.mp}`);
      if(isNum(e.density_gas)) {}
    });
    return chk;
  });
  console.log(out.length + ' potential data issues');
  out.forEach(i => console.log(' -', i));
  await browser.close();
})();
