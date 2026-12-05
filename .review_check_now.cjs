const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({headless: 'new'});
  const page = await browser.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  // 1. tab through everything, look for 'undefined', 'NaN', 'null' in rendered text
  const tabs = await page.$$eval('.tab', ts => ts.map(t => t.dataset.tab));
  const bad = {};
  for (const t of tabs) {
    await page.evaluate(tab => document.querySelector('.tab[data-tab="' + tab + '"]').click(), t);
    const text = await page.evaluate(() => document.body.innerText);
    const hits = (text.match(/undefined|NaN|\bnull\b/g) || []).length;
    if (hits) bad[t] = hits;
  }
  console.log('tabs:', tabs.join(','));
  console.log('undefined/NaN/null occurrences per tab:', JSON.stringify(bad));

  // 2. shared-link compare state
  await page.goto('file:///Users/mymac/tt/periodic-table.html#q=mp%3E1500&c=en&cp=26-78', {waitUntil: 'networkidle0'});
  const cpState = await page.evaluate(() => ({
    active: document.getElementById('cp').classList.contains('active'),
    content: document.getElementById('cc').innerText.slice(0, 120),
    count: document.getElementById('count').textContent,
    compareLen: state.compare.length
  }));
  console.log('hash restore:', JSON.stringify(cpState));

  // 3. sanity: element cell count + grid layout
  const layout = await page.evaluate(() => {
    const cells = document.querySelectorAll('#pt .cell');
    const pt = document.getElementById('pt');
    const r = pt.getBoundingClientRect();
    return {cells: cells.length, tableWidth: Math.round(r.width), viewport: window.innerWidth};
  });
  console.log('layout:', JSON.stringify(layout));

  // 4. tooltips: hover a cell
  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});
  await page.hover('.cell[data-z="26"]');
  await new Promise(r => setTimeout(r, 300));
  const tt = await page.evaluate(() => document.getElementById('tt').innerText);
  console.log('tooltip:', tt.replace(/\n/g, ' | '));

  // 5. search behaviour checks
  const searches = ['cu', 'mp>1500', 'bandgap>1, ferromagnetic', 'scarce', 'refractory', 'risk>=6', 'recycle=high', 'density<5', 'iron'];
  for (const q of searches) {
    const res = await page.evaluate(q => {
      document.getElementById('search').value = q;
      document.getElementById('search').dispatchEvent(new Event('input'));
      return document.getElementById('count').textContent;
    }, q);
    console.log('search "' + q + '" ->', res);
  }

  // 6. calculators: check every report renders without errors and check a couple of numbers
  await page.evaluate(() => { document.querySelector('.tab[data-tab="tools"]').click(); });
  const outs = await page.evaluate(() => [...document.querySelectorAll('.calc')].map(c => ({
    h: c.querySelector('h4').textContent,
    txt: c.querySelector('#' + (c.querySelectorAll('div[id$="Out"]')[0] ? c.querySelectorAll('div[id$="Out"]')[0].id : '')) ? c.querySelectorAll('div[id$="Out"]')[0].innerText.slice(0, 140) : ''
  })));
  for (const o of outs) console.log(o.h + ' :: ' + o.txt.replace(/\n/g, ' | '));

  console.log('console errors:', errors.length ? errors : 'none');
  await browser.close();
})();
