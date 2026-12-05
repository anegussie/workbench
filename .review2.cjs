const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new' });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  await page.goto('file:///Users/mymac/tt/periodic-table.html', { waitUntil: 'networkidle2' });

  console.log('errors:', errors.length);
  errors.slice(0,10).forEach(e => console.log(' ', e));

  // 1. basic state
  const base = await page.evaluate(() => ({
    count: document.getElementById('count').textContent,
    elements: ELEMENTS.length, props: Object.keys(PROPS).length,
    legendItems: document.querySelectorAll('.legend-item').length,
    cells: document.querySelectorAll('#pt .cell').length,
    headers: document.querySelectorAll('.group-header').length,
    periodHeaders: document.querySelectorAll('.period-header').length
  }));
  console.log('base:', JSON.stringify(base));

  // 2. every tab renders, scan for NaN/undefined
  for (const tab of ['table','trends','chem','eng','phys','tools','data']) {
    await page.evaluate(t => switchTab(t), tab);
    const t = await page.evaluate(() => document.body.innerText);
    const hits = t.match(/[^\n]{0,60}(undefined|NaN|Infinity)[^\n]{0,60}/g);
    if (hits) console.log('TAB ' + tab + ' issues:', hits.slice(0, 10));
  }

  // 3. every element dossier
  let dossierIssues = [];
  for (const z of await page.evaluate(() => ELEMENTS.map(e => e.z))) {
    const html = await page.evaluate(z => { showDetail(ELEMENTS.find(e => e.z === z)); return document.getElementById('db').innerHTML; }, z);
    const hits = html.match(/[^<>]{0,40}(undefined|NaN|Infinity)[^<>]{0,40}/g);
    if (hits) dossierIssues.push([z, hits.slice(0,3)]);
  }
  console.log('dossier issues:', dossierIssues.length);
  dossierIssues.slice(0,20).forEach(i => console.log('  z'+i[0], JSON.stringify(i[1])));

  // 4. search / preset probes
  const probes = await page.evaluate(() => {
    const out = {};
    const tryQ = q => { state.search = q; renderTable(); out[q] = document.getElementById('count').textContent; };
    ['mp>1500','rho<5','bandgap>1','ferromagnetic','cu','cas 7440-34-4','cond>10','tdiff>40','scarce','liquid','mp<400','kalpha>8','paramagnetic','dt>2000','superconducting>0.1','refractory','melting point>1000'].forEach(tryQ);
    ['x','mp>','>100','=','density abc'].forEach(tryQ);
    state.search=''; renderTable();
    return out;
  });
  console.log('search probes:', JSON.stringify(probes));

  // 5. colorBy + cellValue all options
  const selErr = await page.evaluate(() => {
    const errs = [];
    const sel = document.getElementById('colorBy');
    for (const opt of sel.querySelectorAll('option')) {
      try { state.colorBy = opt.value; renderTable(); } catch(e){ errs.push('colorBy '+opt.value+': '+e.message); }
    }
    const cv = document.getElementById('cellValue');
    for (const opt of cv.querySelectorAll('option')) {
      try { state.cellValue = opt.value; renderTable(); } catch(e){ errs.push('cellValue '+opt.value+': '+e.message); }
    }
    state.colorBy='category'; state.cellValue='en'; renderTable();
    return errs;
  });
  console.log('select errors:', selErr.length, selErr.slice(0,5));

  // 6. calculators edge cases
  const calc = await page.evaluate(() => {
    switchTab('tools');
    const res = {};
    // formula edge cases
    const f = s => { tools.formula = s; formulaReport(); return document.getElementById('formulaOut').innerText.slice(0,80); };
    res.formula = { H2O: f('H2O'), bad: f('Xyz'), empty: f(''), nested: f('Al2(SO4)3'), bracket: f('Ca[OH]2'), hydrate: f('CuSO4.5H2O'), dotdot: f('CuSO4..5H2O') };
    // pH extremes
    tools.phSpecies='HCl'; tools.phC=0; tools.phBase=0; phReport(); res.ph_zero = document.getElementById('phOut').innerText.slice(0,60);
    tools.phSpecies='HCl'; tools.phC=1; tools.phBase=0; phReport(); res.ph_strong = document.getElementById('phOut').innerText.slice(0,60);
    // gas with no mass
    tools.gMass=''; gasReport(); res.gas_nomass = document.getElementById('gasOut').innerText.slice(0,80);
    // cell pairs
    for (const p of CELL_PAIRS) { tools.cellCat=p[1]; tools.cellAn=p[2]; cellReport(); res['cell_'+p[0]] = document.getElementById('cellOut').innerText.includes('NaN') ? 'NaN!' : 'ok'; }
    // unit converter
    tools.uGroup='temperature'; tools.uValue=100; tools.uFrom='C'; unitReport(); res.temp = document.getElementById('unitOut').innerText.slice(0,80);
    // selector empty result
    tools.sel={cat:'noble', minMp:'10000', maxRho:'', minYoung:'', minTc:'', sort:'young'}; selectorReport(); res.sel_empty = document.getElementById('selOut').innerText.slice(0,60);
    return res;
  });
  console.log('calc:', JSON.stringify(calc, null, 1));

  await browser.close();
})().catch(e => { console.error('SCRIPT FAIL', e); process.exit(1); });
