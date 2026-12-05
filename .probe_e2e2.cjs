const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({headless: 'new', args: ['--no-sandbox']});
  const page = await browser.newPage();
  const errors = [];
  page.on('console', m => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push('CONSOLE ' + m.text());
  });
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  // 1. basic sanity
  const basic = await page.evaluate(() => ({
    elements: typeof ELEMENTS === 'undefined' ? -1 : ELEMENTS.length,
    props: typeof PROPS === 'undefined' ? -1 : Object.keys(PROPS).length,
    cells: document.querySelectorAll('#pt .cell').length,
    count: document.getElementById('count').textContent,
    legend: document.querySelectorAll('.legend-item').length
  }));
  console.log('BASIC', JSON.stringify(basic));

  // 2. every tab renders
  for (const tab of ['table','trends','chem','eng','phys','tools','data']) {
    await page.click(`.tab[data-tab="${tab}"]`);
    await new Promise(r=>setTimeout(r,150));
    const info = await page.evaluate(t => ({
      tab: t,
      visible: document.getElementById(t + '-view').style.display,
      chars: document.getElementById(t + '-view').textContent.length,
      undef: /undefined|NaN/.test(document.getElementById(t + '-view').textContent)
    }), tab);
    console.log('TAB', JSON.stringify(info));
  }

  // 3. search presets
  const presetResults = await page.evaluate(() => {
    const out = [];
    for (const p of PRESETS) {
      state.search = p[1];
      const n = ELEMENTS.filter(e => matches(e)).length;
      out.push(p[0] + ' [' + p[1] + '] = ' + n);
    }
    state.search = '';
    return out;
  });
  console.log('PRESETS', presetResults.join('\n'));

  // 4. derived value spot checks
  const derived = await page.evaluate(() => {
    const g = s => ELEMENTS.find(e => e.s === s);
    return {
      Cu: {wfk: g('Cu').wfk, tc: g('Cu').tc, fermi: g('Cu').fermi, edens: g('Cu').edens, rich: g('Cu').rich, photo_l: g('Cu').photo_l},
      W: {dt: g('W').dt, spec: g('W').spec, effus: g('W').effus, kalpha: g('W').kalpha, kalpha_a: g('W').kalpha_a},
      Fe: {unpaired: g('Fe').unpaired, ve: g('Fe').ve, mu_eff: g('Fe').mu_eff, nneu: g('Fe').nneu},
      U: {specact: g('U').specact, half_y: g('U').half_y},
      H: {rich: g('H').rich, skin1k: g('H').skin1k}
    };
  });
  console.log('DERIVED', JSON.stringify(derived, null, 1));

  // 5. open a few dossiers and look for undefined/NaN
  for (const sym of ['H','Fe','U','Os','Og','He','C','Hg','Tc','Pu','La','Lu','Ac','No','Fl']) {
    const r = await page.evaluate(s => {
      const el = ELEMENTS.find(e => e.s === s);
      showDetail(el);
      const txt = document.getElementById('db').textContent;
      return {sym: s, bad: /undefined|NaN/.test(txt), len: txt.length};
    });
    console.log('DOSSIER', JSON.stringify(r));
  }

  // 6. cell value + colour by every property
  const colorCheck = await page.evaluate(() => {
    const bad = [];
    for (const k of numProps()) {
      state.colorBy = k;
      try { renderTable(); } catch (e) { bad.push('color ' + k + ': ' + e.message); }
      state.cellValue = k;
      try { renderTable(); } catch (e) { bad.push('cell ' + k + ': ' + e.message); }
    }
    state.colorBy = 'category'; state.cellValue = 'en'; renderTable();
    return bad;
  });
  console.log('COLOR/CELL ISSUES', colorCheck.length ? colorCheck.join('\n') : 'none');

  // 7. compare toggle behaviour
  await page.evaluate(() => {
    state.tab = 'table'; switchTab('table');
    state.compare = [26, 29];
    renderCompare(); renderTable();
  });
  await page.click('#compareBtn');
  const cmp = await page.evaluate(() => ({compare: state.compare.slice(), text: document.getElementById('cc').textContent.slice(0,60)}));
  console.log('COMPARE after button', JSON.stringify(cmp));

  // 8. tool reports for NaN/undefined
  await page.click('.tab[data-tab="tools"]');
  await new Promise(r=>setTimeout(r,200));
  const toolText = await page.evaluate(() => {
    const ids = ['formulaOut','solOut','gasOut','phaseOut','heatOut','actOut','phOut','pctOut','unitOut','cellOut','selOut'];
    return ids.map(i => ({id: i, t: (document.getElementById(i).textContent || '').replace(/\s+/g,' ').slice(0,200)}));
  });
  toolText.forEach(t => console.log('TOOL', t.id, '|', t.t));

  // screenshots
  await page.click('.tab[data-tab="table"]');
  await page.screenshot({path: 'probe-table.png', fullPage: false});
  await page.evaluate(() => { state.colorBy='rho'; renderTable(); });
  await page.screenshot({path: 'probe-table-rho.png'});
  for (const tab of ['trends','chem','eng','phys','tools','data']) {
    await page.click(`.tab[data-tab="${tab}"]`);
    await new Promise(r=>setTimeout(r,200));
    await page.screenshot({path: 'probe-' + tab + '.png', fullPage: false});
  }

  console.log('ERRORS (' + errors.length + '):');
  errors.slice(0, 40).forEach(e => console.log('  ' + e));
  await browser.close();
})();
