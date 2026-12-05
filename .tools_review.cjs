const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new' });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle2' });
  await page.evaluate(() => switchTab('tools'));

  const cases = [
    ['formulaIn', 'Ca(OH)2', 'formulaReport', 'formulaOut'],
    ['formulaIn', 'Fe2O3', 'formulaReport', 'formulaOut'],
    ['formulaIn', 'CuSO4.5H2O', 'formulaReport', 'formulaOut'],
    ['formulaIn', 'Na4[Fe(CN)6]', 'formulaReport', 'formulaOut'],
    ['formulaIn', 'H2SO4', 'formulaReport', 'formulaOut'],
    ['formulaIn', 'Xyz', 'formulaReport', 'formulaOut'],
    ['formulaIn', '', 'formulaReport', 'formulaOut'],
    ['formulaGrams', '0', 'formulaReport', 'formulaOut'],
    ['solFormula', 'H2SO4', 'solutionReport', 'solOut'],
    ['solM', '0', 'solutionReport', 'solOut'],
    ['solV', '0', 'solutionReport', 'solOut'],
    ['dM1', '0', 'solutionReport', 'solOut'],
    ['gasFormula', 'N2', 'gasReport', 'gasOut'],
    ['gasMass', '0', 'gasReport', 'gasOut'],
    ['gasP', '0', 'gasReport', 'gasOut'],
    ['gasT', '-300', 'gasReport', 'gasOut'],
    ['phaseEl', 'Og', 'phaseReport', 'phaseOut'],
    ['phaseEl', 'Xe', 'phaseReport', 'phaseOut'],
    ['phaseT', '5000', 'phaseReport', 'phaseOut'],
    ['phaseP', '0', 'phaseReport', 'phaseOut'],
    ['heatEl', 'W', 'heatReport', 'heatOut'],
    ['heatT1', '9000', 'heatReport', 'heatOut'],
    ['heatEl', 'Rn', 'heatReport', 'heatOut'],
    ['heatEl', 'Cn', 'heatReport', 'heatOut'],
    ['heatMass', '0', 'heatReport', 'heatOut'],
    ['actIso', 'Co-60', 'activityReport', 'actOut'],
    ['actMass', '0', 'activityReport', 'actOut'],
    ['actTime', '0', 'activityReport', 'actOut'],
    ['phSpecies', 'NH4+', 'phReport', 'phOut'],
    ['phC', '0', 'phReport', 'phOut'],
    ['phBase', '0', 'phReport', 'phOut'],
    ['pctIn', 'Fe2O3', 'percentReport', 'pctOut'],
    ['pctIn', 'bogus', 'percentReport', 'pctOut'],
    ['unitVal', '0', 'unitReport', null],
    ['selCat', 'refractory', 'selectorReport', 'selOut'],
    ['selCat', 'conductors', 'selectorReport', 'selOut'],
    ['cellAn', 'Zn2+ + 2 e- = Zn(s)', 'cellReport', 'cellOut'],
    ['cellCat', 'nonsense', 'cellReport', 'cellOut'],
  ];
  const out = [];
  for (const [id, val, fn, outId] of cases) {
    const res = await page.evaluate(([id, val, fn, outId]) => {
      const el = document.getElementById(id);
      if (!el) return 'MISSING INPUT ' + id;
      el.value = val;
      try { window[fn](); } catch (e) { return 'THROW ' + fn + ': ' + e.message; }
      if (!outId) return 'ok';
      const t = document.getElementById(outId).innerText;
      const h = t.match(/[^\n]{0,40}(undefined|NaN|Infinity|null)[^\n]{0,40}/g);
      return h ? h.slice(0, 3) : 'ok';
    }, [id, val, fn, outId]);
    if (res !== 'ok') out.push([id + '=' + val, res]);
  }
  console.log('tool issues:', out.length);
  out.forEach(o => console.log('  ', o[0], JSON.stringify(o[1])));
  console.log('ERRORS:', errors.length ? errors.slice(0, 10) : 'none');
  await browser.close();
})();
