const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({headless: 'new'});
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });

  await page.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil: 'networkidle0'});

  // A. keyboard shortcuts fire while typing in the search box?
  await page.click('#search');
  await page.type('#search', 'mp>1500');
  const kb = await page.evaluate(() => ({tempUnit: state.tempUnit, compareOn: state.compare.length > 0 || document.getElementById('cp').classList.contains('active'), search: state.search}));
  console.log('A. after typing "mp>1500":', JSON.stringify(kb));

  // B. hash-restored compare panel content
  await page.goto('file:///Users/mymac/tt/periodic-table.html#q=refractory&c=risk&cp=26-78&t=table&sel=26', {waitUntil: 'networkidle0'});
  const b = await page.evaluate(() => ({
    hash: location.hash, cpActive: document.getElementById('cp').classList.contains('active'),
    ccText: document.getElementById('cc').innerText.slice(0, 120),
    count: document.getElementById('count').textContent,
    selActive: document.getElementById('dp').classList.contains('active'),
    selTitle: document.getElementById('dc').querySelector('h2').textContent
  }));
  console.log('B. restored state:', JSON.stringify(b));

  // C. sort data table by a column with nulls
  await page.evaluate(() => document.querySelector('.tab[data-tab="data"]').click());
  const before = await page.evaluate(() => document.querySelector('#dataTable tbody tr').dataset.z);
  await page.evaluate(() => document.querySelector('#dataTable th[data-col="mohs"]').click());
  const after = await page.evaluate(() => [...document.querySelectorAll('#dataTable tbody tr')].slice(0,3).map(r => r.dataset.z + ':' + r.children[document.querySelector('#dataTable th[data-col="mohs"]').dataset.col ? 0 : 0]));
  const colIdx = await page.evaluate(() => [...document.querySelectorAll('#dataTable th')].findIndex(t => t.dataset.col === 'mohs'));
  const colVals = await page.evaluate(i => [...document.querySelectorAll('#dataTable tbody tr')].slice(0,4).map(r => r.children[i].textContent), colIdx);
  console.log('C. data sort mohs:', JSON.stringify({firstRowZ: before, topVals: colVals}));

  // D. cell with value 'none' + dim cells clickable
  await page.evaluate(() => { document.getElementById('cellValue').value = 'none'; document.getElementById('cellValue').dispatchEvent(new Event('change')); });
  const noVal = await page.evaluate(() => document.querySelector('#pt .cell').innerText.trim());
  console.log('D. cellValue=none first cell:', JSON.stringify(noVal));

  // E. trend view with a null-heavy prop
  await page.evaluate(() => document.querySelector('.tab[data-tab="trends"]').click());
  await page.evaluate(() => { document.getElementById('trendSelect').value = 'vp25'; document.getElementById('trendSelect').dispatchEvent(new Event('change')); });
  const trend = await page.evaluate(() => document.getElementById('trend-body').innerText.slice(0, 300));
  console.log('E. trend vp25:', JSON.stringify(trend));

  // F. compare 4 elements max, and check the panel with a shared link renders
  await page.evaluate(() => { state.compare = [1, 8, 26, 79, 92]; renderCompare(); });
  const cmp = await page.evaluate(() => document.getElementById('cc').innerText.slice(0, 200));
  console.log('F. compare panel:', JSON.stringify(cmp));

  // G. responsive: check no clipping at small widths
  for (const w of [1271, 1000, 720, 480]) {
    await page.setViewport({width: w, height: 900});
    await page.evaluate(() => document.querySelector('.tab[data-tab="table"]').click());
    const g = await page.evaluate(() => {
      const pt = document.getElementById('pt');
      const wrap = document.querySelector('.table-wrap');
      const cells = [...document.querySelectorAll('#pt .cell')];
      const rect = pt.getBoundingClientRect();
      const maxRight = Math.max(...cells.map(c => c.getBoundingClientRect().right));
      const overlap = [];
      for (let i = 0; i < cells.length; i++) for (let j = i+1; j < cells.length; j++) {
        const a = cells[i].getBoundingClientRect(), b = cells[j].getBoundingClientRect();
        if (a.right > b.left && b.right > a.left && a.bottom > b.top && b.bottom > a.top) overlap.push([cells[i].dataset.z, cells[j].dataset.z]);
      }
      return {ptWidth: Math.round(rect.width), maxRight: Math.round(maxRight), wrapWidth: Math.round(wrap.getBoundingClientRect().width), overlaps: overlap.length, cell: getComputedStyle(cells[0]).width};
    });
    console.log('G. width ' + w + ':', JSON.stringify(g));
  }

  console.log('errors:', errs.length ? errs : 'none');
  await browser.close();
})();
