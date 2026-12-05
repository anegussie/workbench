const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle0' });
  await page.evaluate(() => switchTab('tools'));
  await new Promise(r => setTimeout(r, 600));
  const res = await page.evaluate(() => {
    const fns = ['formulaReport','solutionReport','gasReport','phaseReport','heatReport','activityReport','htReport','phReport','alloyReport','vpReport','galReport','subReport','partReport','wireReport','insReport','percentReport'];
    const out = {};
    for (const f of fns){
      try { const html = window[f](); out[f] = String(html).replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').slice(0, 300); }
      catch (e) { out[f] = 'THREW: ' + e.message; }
    }
    return out;
  });
  Object.entries(res).forEach(([f, v]) => console.log(f + ': ' + v));

  // sanity-check a few calculator numbers against hand calculations
  const checks = await page.evaluate(() => {
    const fe = elByZ(26);
    return {
      awg24_diameter_mm: awgDiameter(24),                // expect ~0.606 mm
      copper_24awg_resistance_per_m: 1.678e-8 / (Math.PI * Math.pow(0.606 / 2, 2) * 1e-6),
      vp_water_100C_approx: null,
      fe_molar_mass: parseFormula('Fe2O3'),
      half_life_parse: halfYears('12.3 y'),
      convert_kcal_to_J: convertUnit('energy', 1, 'kcal')
    };
  });
  console.log('checks:', JSON.stringify(checks, null, 1));
  await browser.close();
})();
