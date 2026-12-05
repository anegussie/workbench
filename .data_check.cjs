const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  const res = await page.evaluate(() => {
    const isNum = x => typeof x === 'number' && isFinite(x);
    const out = [];
    for (const e of ELEMENTS) {
      if (Array.isArray(e.shells) && e.shells.reduce((a,b)=>a+b,0) !== e.z) out.push(`${e.s}: shell sum ${e.shells.reduce((a,b)=>a+b,0)} != Z ${e.z}`);
      if (isNum(e.mp) && isNum(e.bp) && e.bp < e.mp) out.push(`${e.s}: bp ${e.bp} below mp ${e.mp}`);
      if (isNum(e.triple_k) && isNum(e.mp) && e.triple_k > e.mp + 300) out.push(`${e.s}: triple point ${e.triple_k} K far above mp ${e.mp} K`);
      if (e.phase === 'solid' && isNum(e.mp) && e.mp < 273) out.push(`${e.s}: labelled solid but mp ${e.mp} K`);
      if (e.phase === 'gas' && isNum(e.bp) && e.bp > 273) out.push(`${e.s}: labelled gas but bp ${e.bp} K`);
      if (e.phase === 'liquid' && (!isNum(e.mp) || e.mp > 298)) out.push(`${e.s}: labelled liquid but mp ${e.mp}`);
      if (isNum(e.rho) && e.phase !== 'gas' && e.rho > 23) out.push(`${e.s}: density ${e.rho} g/cm3 implausible`);
      if (isNum(e.rho) && e.phase !== 'gas' && e.rho < 0.5) out.push(`${e.s}: non-gas density ${e.rho} suspiciously low`);
      const ies = [e.i1,e.i2,e.i3,e.i4].filter(isNum);
      for (let i=1;i<ies.length;i++) if (ies[i] <= ies[i-1]) out.push(`${e.s}: ionisation energies not increasing (${ies.join(', ')})`);
      if (isNum(e.en) && (e.en < 0.5 || e.en > 4.2)) out.push(`${e.s}: electronegativity ${e.en}`);
      if (e.stable && isNum(e.half_y)) out.push(`${e.s}: marked stable but has half-life ${e.half_y}`);
      if (!e.stable && !isNum(e.half_y) && !(e.isotopes && e.isotopes.length)) out.push(`${e.s}: radioactive with no half-life given`);
      if (isNum(e.ar) && (e.ar < 40 || e.ar > 340)) out.push(`${e.s}: atomic radius ${e.ar} pm`);
      if (isNum(e.superconducting) && e.superconducting > 200) out.push(`${e.s}: Tc ${e.superconducting} K looks wrong`);
      if (e.cs && !e.pearson) out.push(`${e.s}: crystal structure without Pearson symbol`);
      if (e.cas && !/^\d+-\d+-\d+$/.test(e.cas)) out.push(`${e.s}: bad CAS "${e.cas}"`);
      if (isNum(e.hf) && isNum(e.hv) && e.hv < e.hf) out.push(`${e.s}: vapour enthalpy ${e.hv} < fusion ${e.hf}`);
      if (e.grp > 18 || e.per > 7) out.push(`${e.s}: group ${e.grp} period ${e.per}`);
    }
    return {
      issues: out,
      missingCs: ELEMENTS.filter(e => !e.cs).map(e => e.s),
      missingAr: ELEMENTS.filter(e => !isNum(e.ar)).map(e => e.s),
      gasesMissingGasDensity: ELEMENTS.filter(e => e.phase === 'gas' && !isNum(e.rho_gas)).map(e => e.s),
      dupSymbols: ELEMENTS.map(e => e.s).filter((s,i,a) => a.indexOf(s) !== i),
      casDupes: ELEMENTS.map(e => e.cas).filter((c,i,a) => c && a.indexOf(c) !== i)
    };
  });
  console.log(res.issues.length + ' data issues');
  res.issues.forEach(i => console.log('  ' + i));
  console.log('missing crystal structures:', res.missingCs.join(', '));
  console.log('missing atomic radii:', res.missingAr.join(', '));
  console.log('gases w/o gas density:', res.gasesMissingGasDensity.join(', '));
  console.log('duplicate symbols/CAS:', res.dupSymbols.join(','), '|', res.casDupes.join(','));
  await browser.close();
})();
