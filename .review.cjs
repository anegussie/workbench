const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new' });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle2' });

  // A. derived property sanity
  const derived = await page.evaluate(() => {
    const g = k => ELEMENTS.filter(e => isNum(e[k])).slice(0, 3).map(e => [e.s, e[k]]);
    return { dt: ELEMENTS.filter(e => isNum(e.dt)).length, meltfrac: ELEMENTS.filter(e => isNum(e.meltfrac)).length,
      H: ELEMENTS.find(e => e.s === 'H'), Cu: ELEMENTS.find(e => e.s === 'Cu'),
      dt_missing: ELEMENTS.filter(e => isNum(e.mp) && isNum(e.bp) && !isNum(e.dt)).length,
      keys: PROPS ? Object.keys(PROPS).length : 0 };
  });
  console.log('derived:', JSON.stringify({ dt: derived.dt, meltfrac: derived.meltfrac, props: derived.keys, H: { cp_g: derived.H.cp_g, dt: derived.H.dt, tdiff: derived.H.tdiff }, Cu: { cp_g: derived.H.cp_g, tdiff: derived.Cu.tdiff, fermi: derived.Cu.fermi } }));

  // B. dossier scan for every element
  let issues = [];
  for (const z of await page.evaluate(() => ELEMENTS.map(e => e.z))) {
    const html = await page.evaluate(z => { showDetail(ELEMENTS.find(e => e.z === z)); return document.getElementById('db').innerHTML; }, z);
    const hits = html.match(/[^<>]{0,30}(undefined|NaN|Infinity|null)[^<>]{0,30}/g);
    if (hits) issues.push([z, hits.slice(0, 4)]);
  }
  console.log('dossier issues:', issues.length);
  issues.slice(0, 30).forEach(i => console.log('  z' + i[0], JSON.stringify(i[1])));

  // C. all tabs, all widths: text scan
  for (const tab of ['table', 'trends', 'chem', 'eng', 'phys', 'tools', 'data']) {
    await page.evaluate(t => switchTab(t), tab);
    const t = await page.evaluate(() => document.body.innerText);
    const hits = t.match(/[^\n]{0,40}(undefined|NaN|Infinity)[^\n]{0,40}/g);
    if (hits) console.log('TAB ' + tab + ':', hits.slice(0, 8));
  }

  // D. calculators with edge cases
  const toolChecks = await page.evaluate(() => {
    switchTab('tools');
    const out = [];
    const scan = (id, label) => { const t = document.getElementById(id).innerText; const h = t.match(/[^\n]{0,40}(undefined|NaN|Infinity|null)[^\n]{0,40}/g); if (h) out.push([label, h.slice(0, 3)]); };
    const set = (id, v) => document.getElementById(id).value = v;
    const cases = [
      ['formulaIn', 'Ca(OH)2', formulaReport, 'formulaOut'],
      ['formulaIn', 'Fe2O3', formulaReport, 'formulaOut'],
      ['formulaIn', 'CuSO4.5H2O', formulaReport, 'formulaOut'],
      ['formulaIn', 'Na4[Fe(CN)6]', formulaReport, 'formulaOut'],
      ['formulaIn', 'H2SO4', formulaReport, 'formulaOut'],
      ['formulaIn', 'Xyz', formulaReport, 'formulaOut'],
      ['formulaIn', '', formulaReport, 'formulaOut'],
      ['solFormula', 'NaCl', solutionReport, 'solOut'],
      ['solFormula', 'H2SO4', solutionReport, 'solOut'],
      ['solM', '0', solutionReport, 'solOut'],
      ['solV', '0', solutionReport, 'solOut'],
      ['gasFormula', 'N2', gasReport, 'gasOut'],
      ['gasMass', '0', gasReport, 'gasOut'],
      ['gasP', '0', gasReport, 'gasOut'],
      ['gasT', '-300', gasReport, 'gasOut'],
      ['phaseEl', 'Og', phaseReport, 'phaseOut'],
      ['phaseEl', 'Xe', phaseReport, 'phaseOut'],
      ['phaseT', '5000', phaseReport, 'phaseOut'],
      ['phaseP', '0', phaseReport, 'phaseOut'],
      ['heatEl', 'W', heatReport, 'heatOut'],
      ['heatT1', '9000', heatReport, 'heatOut'],
      ['heatEl', 'Rn', heatReport, 'heatOut'],
      ['heatEl', 'Cn', heatReport, 'heatOut'],
      ['actMass', '0', activityReport, 'actOut'],
      ['actTime', '0', activityReport, 'actOut'],
      ['phSpecies', 'base', phReport, 'phOut'],
      ['phC', '0', phReport, 'phOut'],
      ['pctIn', 'Fe2O3', percentReport, 'pctOut'],
      ['pctIn', 'bogus', percentReport, 'pctOut'],
      ['uA', '0', unitReport, 'uOut'],
      ['selCat', 'refractory', selectorReport, 'selOut'],
      ['selCat', 'conductors', selectorReport, 'selOut'],
      ['cellAn', 'Al', cellReport, 'cellOut'],
      ['cellAn', 'Pu', cellReport, 'cellOut'],
    ];
    for (const [id, v, fn, outId] of cases) { set(id, v); try { fn(); } catch (e) { out.push([labelish(id), 'THROW ' + e.message]); } scan(outId, id + '=' + v); }
    return out;
  });
  function labelish(x) { return x; }
  console.log('tool issues:', toolChecks.length);
  toolChecks.forEach(t => console.log('  ', t[0], JSON.stringify(t[1])));

  // E. trends for every property
  await page.evaluate(() => switchTab('trends'));
  const props = await page.evaluate(() => numProps());
  let trendBad = [];
  for (const p of props) {
    const bad = await page.evaluate(k => { state.trendProp = k; renderTrends(); return document.getElementById('trends-view').innerText.match(/[^\n]{0,40}(undefined|NaN)[^\n]{0,40}/g); }, p);
    if (bad) trendBad.push([p, bad.slice(0, 2)]);
  }
  console.log('trend issues:', trendBad.length, trendBad.slice(0, 10));

  // F. filters + search
  const filters = await page.evaluate(() => [...document.getElementById('filter').options].map(o => o.value));
  const counts = await page.evaluate(fs => fs.map(f => { state.filter = f; state.search = ''; renderTable(); return document.getElementById('count').textContent; }), filters);
  console.log('filters:', filters.map((f, i) => f + ':' + counts[i]).join(' | '));
  const searches = await page.evaluate(qs => qs.map(q => { state.search = q; renderTable(); return [q, document.getElementById('count').textContent]; }), ['refractory', 'mp>1500', 'density<5', 'gas', 'Cu', 'z=26', 'ferromagnetic', 'CAS 7732-18-5', 'steel', 'alkali', 'noble', 'radioactive', 'xyzzy', 'Fe Cr Ni', 'bandgap']);
  console.log('search:', JSON.stringify(searches));

  // G. temp units
  const units = await page.evaluate(() => { state.tempUnit = 'C'; renderTable(); renderCompare(); const t = document.getElementById('pt').innerText; state.tempUnit = 'F'; renderTable(); const f = document.getElementById('pt').innerText; state.tempUnit = 'K'; renderTable(); return { C: t.match(/\d+(\.\d+)?°C/g) ? 1 : 0, F: f.match(/°F/g) ? 1 : 0 }; });
  console.log('units:', JSON.stringify(units));

  // H. export CSV
  const csv = await page.evaluate(() => { const s = exportCSV(); return { lines: s.split('\n').length, header: s.split('\n')[0].split(',').length }; });
  console.log('csv:', JSON.stringify(csv));

  console.log('ERRORS:', errors.length ? errors.slice(0, 10) : 'none');
  await browser.close();
})();
