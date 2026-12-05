const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless: 'new'});
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  // advertised shortcuts p, u, c
  await p.evaluate(() => document.body.focus());
  for (const k of ['p','u','c']) {
    await p.keyboard.press(k);
    const st = await p.evaluate(() => ({temp: state.tempUnit, units: state.units, cp: document.getElementById('cp').classList.contains('active')}));
    console.log('press ' + k + ' ->', JSON.stringify(st));
  }

  // compare panel from hash
  await p.goto('file:///Users/mymac/tt/periodic-table.html#cp=26-78', {waitUntil: 'networkidle0'});
  const b1 = await p.evaluate(() => ({cpActive: document.getElementById('cp').classList.contains('active'),
      cc: document.getElementById('cc').innerText.slice(0, 80), selCells: document.querySelectorAll('#pt .cell.sel').length}));
  console.log('hash cp:', JSON.stringify(b1));

  // does clicking a cell in compare mode actually render?
  await p.evaluate(() => { const c = document.querySelector('.cell[data-z="26"]'); toggleCompare(); c.click(); });
  console.log('after manual compare:', JSON.stringify(await p.evaluate(() => ({cc: document.getElementById('cc').innerText.slice(0,80), n: state.compare.length}))));

  // null in materials table
  await p.evaluate(() => document.querySelector('.tab[data-tab="mats"]').click());
  const nulls = await p.evaluate(() => [...document.querySelectorAll('#mats-out td')].filter(t => t.textContent === 'null').map(t => t.textContent));
  console.log('materials null cells:', nulls.length);

  // print layout check: does print media hide nav? simulate by checking CSS rules
  const rules = await p.evaluate(() => {
    const out = [];
    for (const s of document.styleSheets) { try { for (const r of s.cssRules) out.push(r.cssText.slice(0,120)); } catch(e){} }
    return out.filter(r => r.includes('@media'));
  });
  console.log('media rules:', rules);

  // detail card: open a superheavy element (Og) and a lanthanide
  for (const z of [118, 58, 43, 8]) {
    await p.evaluate(z => { state.selected = z; showDetail(elByZ(z)); }, z);
    const txt = await p.evaluate(() => document.getElementById('dp').innerText);
    const bad = (txt.match(/undefined|NaN|null/g) || []);
    console.log('detail ' + z + ' len=' + txt.length + ' bad tokens: ' + JSON.stringify(bad.slice(0,6)));
  }
  console.log('errors:', errs.length ? errs : 'none');
  await b.close();
})();
