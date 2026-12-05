const puppeteer = require('/Users/mymac/node_modules/puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  /* print view: verified through an actual PDF (Chrome applies print media when printing) */
  await p.pdf({path: '/Users/mymac/tt/qa_print.pdf', format: 'A4', printBackground: true});

  /* hand-typed deep link fires the hashchange listener */
  await p.evaluate(() => { location.hash = '#cp=26-79&t=data'; });
  const cmp = await p.evaluate(() => ({compare: state.compare, panelActive: document.getElementById('cp').classList.contains('active'), ccText: document.getElementById('cc').textContent.slice(0, 120)}));
  console.log('deep-link compare:', JSON.stringify(cmp));

  /* saved filter delete + persistence after reload */
  await p.evaluate(() => { state.search = 'refractory'; document.getElementById('search').value = 'refractory'; renderTable(); document.getElementById('saveName').value = 'my preset'; document.getElementById('saveFilter').click(); });
  const p2 = await b.newPage();
  await p2.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});
  const saved = await p2.evaluate(() => ({chips: [...document.querySelectorAll('#savedChips .chip')].map(c => c.textContent), stored: localStorage.getItem('ptSavedFilters')}));
  console.log('saved filters survive reload:', JSON.stringify(saved));
  const del = await p2.evaluate(() => {
    const chip = document.querySelector('#savedChips .chip[data-i="0"]');
    chip.click();
    const x = document.querySelector('#savedChips .chip-delete, #savedChips .chip .x');
    if (x) x.click();
    return {remaining: [...document.querySelectorAll('#savedChips .chip')].map(c => c.textContent), ls: localStorage.getItem('ptSavedFilters')};
  });
  console.log('delete saved filter:', JSON.stringify(del));
  await p2.close();

  /* search behaviour matrix */
  const queries = ['wire', 'wires', 'wiring', 'battery', 'batteries', 'conductivity', 'conductor', 'semiconductor', 'alloy', 'catalyst', 'protective coating', 'strong', 'strength', 'stiff', 'lightweight', 'recyclable', 'recycled', 'recycle=high', 'phase=liquid', 'mag=ferromagnetic', 'cs=fcc', 'lat=fcc', 'natural=true', 'stable', 'radioactive', 'group 15', 'period 6', 'block p', 'cas 7440-44-0', 'CAS:1332-10-1', 'mp between 500 and 1000', 'density < 2', 'en>2 AND res<1e-6', 'name=copper', 'Fe OR Cu', 'NOT gas', 'work function', 'ionisation', 'abundance', 'discovered', '1766', 'Lockyer', '-5', '1e-8'];
  const hits = await p.evaluate(qs => qs.map(q => { state.search = q; document.getElementById('search').value = q; const r = parseQuery(q); return [q, ELEMENTS.filter(matches).length, r.conds.length]; }), queries);
  hits.forEach(([q, n, c]) => console.log(`  "${q}" -> ${n} hits (${c} conds)`));

  /* calculator edge cases: bad input handling */
  const calcEdges = await p.evaluate(() => {
    switchTab('tools');
    const out = [];
    const run = (assign, fn, label) => { Object.assign(tools, assign); try { fn(); } catch (e) { out.push(label + ' THREW: ' + e.message); } const id = fn.id || null; return null; };
    const cases = [
      ['formula bad', () => { tools.formula = 'Ca(OH'; formulaReport(); }, 'formulaOut'],
      ['formula empty', () => { tools.formula = ''; formulaReport(); }, 'formulaOut'],
      ['formula unknown elem', () => { tools.formula = 'Xy2'; formulaReport(); }, 'formulaOut'],
      ['gas negative T', () => { tools.gFormula = 'O2'; tools.gMass = 32; tools.gT = -5; tools.gP = 1; gasReport(); }, 'gasOut'],
      ['phase unknown element', () => { tools.pEl = 'zzz'; phaseReport(); }, 'phaseOut'],
      ['heat missing mass', () => { tools.hEl = 'Cu'; tools.hMass = 0; tools.hT1 = 300; tools.hT2 = 500; heatReport(); }, 'heatOut'],
      ['activity unknown isotope', () => { tools.aIso = 'Fe-56'; activityReport(); }, 'actOut'],
      ['vp bad temp', () => { tools.vpEl = 'Fe'; tools.vpT = -10; vpReport(); }, 'vpOut'],
      ['galvanic empty', () => { tools.galA = ''; tools.galB = ''; galvanicReport(); }, 'galOut'],
      ['substitution none', () => { tools.subEl = 'Zzz'; subReport(); }, 'subOut'],
      ['part zero dims', () => { tools.partM = 'Al'; partReport(); }, 'partOut'],
      ['unit nonsense', () => { tools.uValue = 5; tools.uFrom = 'banana'; uReport ? uReport() : convertReport(); }, 'unitOut'],
      ['goal empty', () => { goalReport && goalReport(); }, 'goalOut'],
      ['cell one electrode', () => { tools.cellCat = 'Cu2+ + 2e = Cu'; tools.cellAn = ''; cellReport(); }, 'cellOut'],
      ['alloy bad parse', () => { tools.alloy = 'Fe 60, Ni 40'; alloyReport && alloyReport(); }, 'alloyOut'],
      ['solubility zero vol', () => { tools.solFormula = 'NaCl'; tools.solM = 1; tools.solV = 0; solReport(); }, 'solOut'],
      ['selector nothing', () => { tools.sel = {cat: '', minMp: '', maxRho: '', minYoung: '', minTc: '', sort: 'young'}; selReport && selReport(); }, 'selOut']
    ];
    for (const [label, fn, id] of cases) {
      try { fn(); } catch (e) { out.push(label + ' threw ' + e.message); continue; }
      const t = document.getElementById(id);
      const txt = t ? t.textContent.replace(/\s+/g, ' ').slice(0, 100) : 'MISSING ELEMENT ' + id;
      if (/NaN|undefined|Infinity/.test(txt)) out.push(label + ' => ' + txt);
    }
    return out;
  });
  console.log('calculator edge-case problems:', calcEdges.length ? '\n  ' + calcEdges.join('\n  ') : 'none');

  /* keyboard: does Escape close compare panel? Does '/' work while dossier open? */
  await p.evaluate(() => { switchTab('table'); state.compare = [26, 79]; document.getElementById('cp').classList.add('active'); renderCompare(); positionCompare(); });
  await p.keyboard.press('Escape');
  console.log('Escape clears compare:', await p.evaluate(() => ({cpActive: document.getElementById('cp').classList.contains('active'), compare: state.compare, bodyClass: document.body.className})));

  console.log('errors:', errs.length ? errs.join('; ') : 'none');
  await b.close();
})();
